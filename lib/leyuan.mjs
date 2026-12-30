import { setting } from './compat.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

// Resolve the official Node runtime only. No installation, update, or interactive auth.
export function leyuanCheck(root) {
  for (const base of [root, homedir()]) {
    const file = path.resolve(base, '.233-agent', '233')
    try {
      if (fs.lstatSync(path.dirname(file)).isDirectory() && fs.lstatSync(file).isFile()) return file
    } catch {}
  }
  return null
}

export async function leyuanUpload(root, dir, app, version, mark, checkOnly = false) {
  const tool = (checkOnly && setting('233_CHECK')) || leyuanCheck(root)
  if (!tool) throw Error('未找到官方 233 Node 工具 .233-agent/233')
  const zip = path.resolve(dir, 'package.zip')
  const cwd = path.resolve(dir, 'game')
  const bytes = fs.readFileSync(zip)
  const sha256 = digest(bytes)
  // 0.2.38 is an extensionless CommonJS script. Staging a .cjs copy avoids accidental
  // ESM loading under projects with type=module and keeps the official tool out of the ZIP.
  const scratch = fs.mkdtempSync(path.resolve(dir, 'leyuan-'))
  const runner = path.join(scratch, '233.cjs')
  const manifest = path.join(scratch, 'publish.json')
  const env = { ARK_PROJECT_STATE_DIR: scratch, ARK_MANIFEST: manifest }
  for (const key of ['PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'SYSTEMROOT', 'TMPDIR', 'ARK_AUTH_DIR']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  if (checkOnly) env.ARK_AUTH_DIR = path.join(scratch, 'unused')
  async function run(...args) {
    try {
      return (
        await exec(process.execPath, [runner, ...args], {
          cwd,
          env,
          timeout: 750000,
          maxBuffer: 1048576,
          killSignal: 'SIGKILL',
        })
      ).stdout
    } catch (e) {
      // The native CLI prints private upload and authorization URLs. Never forward them.
      if (args[0] === 'bundle-check') {
        const reason = String(e.stderr || '').match(
          /^(Missing root index\.html|Chinese filename is not allowed|Unsafe zip path|Forbidden files|File types not allowed)/m,
        )?.[1]
        throw Error('233 ZIP 结构检查失败' + (reason ? ' · ' + reason : '，请核对官方工具和包体'))
      }
      if (args[0] === 'status') throw Error('无法读取 233 工具状态')
      throw Error('233 资源上传未收到成功回执，请核对授权和上传记录')
    }
  }
  try {
    fs.copyFileSync(tool, runner, fs.constants.COPYFILE_EXCL)
    const check = await run('bundle-check', zip)
    if (!/^bundle=ok\r?$/m.test(check) || !/^bundle-engine=h5\r?$/m.test(check))
      throw Error('233 H5 包体检查无有效回执')
    if (checkOnly) return { check: '233 bundle-check，仅检查 ZIP 结构', entry: 'index.html', sha256 }
    if (app?.reviewedSha256 !== sha256)
      throw Error(
        '233 上传前请复核此包的 Android Chrome / WebView 80、iOS Safari / WKWebView 15 兼容性，填写 reviewedSha256',
      )
    if (!/^grant=present\r?$/m.test(await run('status'))) throw Error('请先用 233 官方工具完成 auth 授权')
    if (digest(fs.readFileSync(zip)) !== sha256) throw Error('233 包体已改变，请重新检查')
    mark()
    const output = await run('upload-build', zip, '--compatibility-reviewed')
    if (!/^upload-build=ok\r?$/m.test(output)) throw Error('233 未返回上传成功标记，请核对平台状态')
    let data
    try {
      data = JSON.parse(fs.readFileSync(manifest, 'utf8'))
    } catch {}
    if (
      data?.packageType !== 1024 ||
      data.bundleEntry !== 'index.html' ||
      data.bundleSize !== bytes.length ||
      typeof data.bundleUrl !== 'string' ||
      !/^https?:\/\//i.test(data.bundleUrl)
    )
      throw Error('233 上传资料不完整，请核对平台状态')
    // stage() uses a disposable subdirectory of the private per-game state folder.
    const saved = path.join(
      path.dirname(path.resolve(dir)),
      'leyuan-' + sha256 + '-' + randomUUID() + '.json',
    )
    fs.writeFileSync(saved, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    return {
      step: '资源上传',
      version,
      sha256,
      manifest: path.relative(root, saved),
      next: '在 233 官方工具中补齐作品资料，尚未创建、更新或提审',
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true })
  }
}
