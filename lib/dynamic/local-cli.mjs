import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fail } from './tool.mjs'

const execute = promisify(execFile)

const profile = `(version 1)(allow default)
(deny network*)
(deny file-write* (require-not (subpath (param "BOX"))))
(deny file-read-data (require-not (require-any
  (subpath (param "BOX")) (subpath (param "MODULES")) (literal (param "NODE"))
  (literal (param "COMPILER")) (subpath "/System") (subpath "/usr") (subpath "/dev")
  (literal "/") (subpath "/private/etc") (subpath "/Library/Apple"))))
(deny process-exec (require-not (require-any (literal (param "NODE")) (literal (param "COMPILER")))))`

export function macCompilerProfile(cwd, modules, node, compiler = node) {
  return [
    '-D',
    'BOX=' + cwd,
    '-D',
    'NODE=' + node,
    '-D',
    'MODULES=' + modules,
    '-D',
    'COMPILER=' + compiler,
    '-p',
    profile,
  ]
}

// Only the known Node entrypoint and fixed arguments run, in a fresh directory.
// Never inherit NODE_OPTIONS, platform endpoint overrides, proxies or project hooks.
export async function stagedNode(fn) {
  const cwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-native-')))
  try {
    const env = {
      HOME: cwd,
      USERPROFILE: cwd,
      TMPDIR: cwd,
      CI: '1',
      NO_UPDATE_NOTIFIER: '1',
      PATH: [path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter),
    }
    async function run(entry, args, { online = false, modules, preload, diagnose } = {}) {
      let sandbox = online ? [] : (await import('../official-mini.mjs')).isolationCommand()
      if (!sandbox) fail('NO_OFFLINE_COMPILER', '本机缺少禁网隔离，未运行官方工具')
      if (modules && process.platform === 'darwin')
        sandbox.splice(1, 2, ...macCompilerProfile(cwd, modules, fs.realpathSync(process.execPath)))
      // A native compiler may write worker stubs or run loaders. A network-only
      // namespace is insufficient for building a user-supplied project.
      if (modules && process.platform === 'linux') {
        const box = '/usr/bin/bwrap'
        if (!fs.existsSync(box)) fail('NO_OFFLINE_COMPILER', '运行此工具需要 bubblewrap 隔离文件和网络')
        const ro = ['/usr', '/bin', '/lib', '/lib64', process.execPath, modules].filter(fs.existsSync)
        sandbox = [
          box,
          '--die-with-parent',
          '--unshare-net',
          '--unshare-pid',
          '--proc',
          '/proc',
          '--dev',
          '/dev',
          ...ro.flatMap((p) => ['--ro-bind', p, p]),
          '--bind',
          cwd,
          cwd,
          '--chdir',
          cwd,
          '--',
        ]
      }
      const [file, ...argv] = [
        ...sandbox,
        process.execPath,
        ...(preload ? ['--import', preload] : []),
        entry,
        ...args,
      ]
      try {
        const { stdout } = await execute(file, argv, {
          cwd,
          env,
          timeout: online ? 25000 : 120000,
          killSignal: 'SIGKILL',
          maxBuffer: 4194304,
        })
        return stdout.trim()
      } catch (error) {
        if (/unshare failed|unshare:|sandbox-exec:|bwrap:/.test(error.stderr ?? ''))
          fail('NO_OFFLINE_COMPILER', '系统未允许禁网隔离')
        if (online && /No valid saved refresh token|34100101|unauthorized|HTTP 401/i.test(error.stderr ?? ''))
          fail('AUTH_REQUIRED', '官方授权失效，未尝试登录或刷新')
        if (!online) diagnose?.(error.stderr ?? '', error.stdout ?? '')
        fail(
          online ? 'UPSTREAM_ERROR' : 'PREFLIGHT_FAILED',
          online ? '官方只读查询失败，请核对授权和目标' : '官方离线检查未通过，请核对输入与工具环境',
        )
      }
    }
    return await fn(cwd, env, run)
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true })
  }
}
