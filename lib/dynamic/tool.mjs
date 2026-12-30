import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cachedNative } from '../official-tools.mjs'
import { parseJson } from '../provider-tools.mjs'

import { fail } from './primitives.mjs'
export { fail }

// Resolve only a fixed native binary. Never search the source game, working
// directory, or relative PATH entries for an executable or its interpreter.
export function resolveTool(tool, root, cache) {
  const forbidden = [root, process.cwd()]
    .filter(Boolean)
    .map((p) => fs.realpathSync(p))
    .filter((p) => p !== os.homedir() && p !== path.parse(p).root)
  const safe = (file) => !forbidden.some((p) => file === p || file.startsWith(p + path.sep))
  const dirs = []
  let file
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue
    try {
      const real = fs.realpathSync(dir)
      if (!safe(real)) continue
      dirs.push(real)
      if (file) continue
      const candidate = fs.realpathSync(path.join(real, tool))
      fs.accessSync(candidate, fs.constants.X_OK)
      if (safe(candidate) && fs.statSync(candidate).isFile()) file = path.join(real, tool)
    } catch {}
  }
  if (!file && cache) {
    const candidate = cachedNative(cache, tool === '233' ? '233' : path.join('node_modules', '.bin', tool))
    if (candidate && safe(candidate)) {
      try {
        fs.accessSync(candidate, fs.constants.X_OK)
        file = candidate
      } catch {}
    }
  }
  if (!file) fail('MISSING_TOOL', '未在工程外的 PATH 找到官方工具 ' + tool)
  const env = {
    PATH: dirs.join(path.delimiter),
    TAPTAP_CLI_REMOTE_META: 'off',
    TAPTAP_CLI_NO_UPDATE_NOTIFIER: '1',
    TOY_NO_UPDATE_CHECK: '1',
    DOUYIN_INTERACT_BRIDGE_NO_UPDATE_CHECK: '1',
  }
  for (const key of [
    'HOME',
    'USER',
    'LANG',
    'LC_ALL',
    'TMPDIR',
    'SystemRoot',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'XDG_CONFIG_HOME',
    'XDG_CACHE_HOME',
    'XDG_STATE_HOME',
    'TOY_HOME',
    'DOUYIN_INTERACT_BRIDGE_HOME',
    'TAPTAP_CLI_CONFIG_DIR',
    'SSL_CERT_FILE',
    'SSL_CERT_DIR',
  ])
    if (process.env[key]) env[key] = process.env[key]
  if (tool === 'taptap-cli' && process.env.TAPTAP_CLI_PROFILE)
    env.TAPTAP_CLI_PROFILE = process.env.TAPTAP_CLI_PROFILE
  return { file, env, tool }
}

// Arbitrary diagnostic strings, argv, access URLs and stderr never cross the
// boundary. Preserve a platform code when it is a short machine identifier.
function rejected(tool, status, result) {
  const raw = result?.error?.code ?? result?.code ?? result?.exit_code
  const code =
    (typeof raw === 'string' || Number.isSafeInteger(raw)) &&
    /^-?\d{1,12}$|^[A-Z][A-Z0-9_]{1,55}$/.test(String(raw))
      ? raw
      : undefined
  const msg = [code, result?.error?.message, result?.message, result?.error]
    .filter((v) => typeof v === 'string')
    .join(' ')
  const auth =
    (tool === 'douyin-interact-bridge-cli' && [4, 7].includes(status)) ||
    [307001, 307029].includes(Number(code)) ||
    /未登录|登录态已失效|尚未登录|login required|unauthenticated|auth_required|not_logged_in/i.test(msg)
  throw Object.assign(new Error(tool + (auth ? ' 需要在官方工具完成登录或授权' : ' 未返回成功的只读结果')), {
    code: auth ? 'AUTH_REQUIRED' : 'PROVIDER_FAILED',
    providerCode: code,
    providerExit: Number.isInteger(status) ? status : undefined,
  })
}

export function runJson({ file, env, tool }, args, metadata = false) {
  return new Promise((resolve, reject) => {
    const proc = execFile(
      file,
      args,
      {
        env,
        cwd: os.homedir(),
        timeout: metadata ? 15000 : 45000,
        killSignal: 'SIGKILL',
        maxBuffer: 8 * 1024 ** 2,
        windowsHide: true,
      },
      (err, out, stderr) => {
        try {
          if (err?.killed) fail('PROVIDER_TIMEOUT', tool + ' 调用超时')
          if (
            err &&
            tool === 'toy' &&
            /(?:尚未登录|未登录|登录态已失效|login required)/i.test(stderr || '')
          ) {
            rejected(tool, err.code, { code: 'AUTH_REQUIRED' })
          }
          let result
          try {
            result = parseJson(out)
          } catch {}
          if (
            err ||
            !result ||
            typeof result !== 'object' ||
            result.ok === false ||
            result.success === false ||
            result.error ||
            result.errors?.length ||
            result.exit_code ||
            (tool === 'toy' && result.code !== undefined && result.code !== 0)
          )
            rejected(tool, err?.code, result)
          resolve(result)
        } catch (e) {
          reject(e)
        }
      },
    )
    proc.stdin?.end()
  })
}
