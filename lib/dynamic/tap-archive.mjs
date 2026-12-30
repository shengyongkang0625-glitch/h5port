import path from 'node:path'
import { stagedNode } from './local-cli.mjs'
import { fail, resolveTool } from './tool.mjs'
import { matchesShortcut } from './write-cli.mjs'
import { fingerprint } from './write-files.mjs'

const command = 'upload-h5-package'

function diagnose(stderr, stdout) {
  let error
  try { error = JSON.parse(stdout || stderr).error } catch {}
  if (error?.type !== 'validation' || error.subtype !== 'invalid_argument') return
  // Never reflect untrusted archive names or arbitrary native diagnostics.
  const root = /ZIP 根目录应只有一个游戏文件夹|H5 ZIP root must contain exactly one game directory/.test(error.message)
  throw Object.assign(new Error(root
    ? 'TapTap 要求 ZIP 根目录仅包含一个游戏文件夹，入口为 <folder>/index.html'
    : 'TapTap 未通过 ZIP 检查，请核对包结构和入口文件'), {
    code: 'PREFLIGHT_FAILED', fields: ['file'], providerCode: root ? 'INVALID_ARCHIVE_ROOT' : 'INVALID_ARCHIVE',
  })
}

export function archiveReport(raw) {
  const data = raw?.data
  const a = data?.archive_preflight
  const top = a?.top_level_entries
  if (raw?.ok !== true || raw.dry_run !== true || raw.error || data?.operation !== command ||
      data.status !== 'preview' || data.filePath !== 'package.zip' || data.networkRequests !== 0 || !a || a.failure ||
      !Number.isSafeInteger(a.entry_count) || a.entry_count < 1 ||
      !Array.isArray(top) || top.length !== 1 || typeof top[0] !== 'string' || !top[0] ||
      /^(?:\.|\.\.)$|[/\\\p{Cc}]/u.test(top[0]) || a.entrypoint !== top[0] + '/index.html' ||
      !Array.isArray(a.violations) || a.violations.length || !Array.isArray(a.warnings) ||
      !a.warnings.every((v) => typeof v?.code === 'string' && /^[a-z0-9_-]{1,64}$/i.test(v.code)))
    fail('INVALID_RESPONSE', '未取得可信的 TapTap 离线 ZIP 预检结果')
  return {
    scope: 'zip-structure-only', entrypoint: a.entrypoint, entryCount: a.entry_count,
    violations: [], warnings: a.warnings.map(({ code }) => ({ code })), networkRequests: 0,
  }
}

export function checkTapZip(m, file) {
  return stagedNode(async (cwd, env, run) => {
    const zip = fingerprint(file, m.accepts.maxBytes, 'file', undefined, path.join(cwd, 'package.zip'))
    const tool = resolveTool(m.tool, path.dirname(file))
    env.TAPTAP_CLI_NO_UPDATE_NOTIFIER = '1'
    env.TAPTAP_CLI_REMOTE_META = 'off'
    const version = await run(tool.file, ['--version'])
    const toolVersion = /^taptap-cli version ([0-9.]+)$/.exec(version)?.[1]
    if (toolVersion !== '2026.12.25' || !matchesShortcut(command, await run(tool.file, [command, '--help'])))
      fail('SCHEMA_CHANGED', 'TapTap 预检帮助或版本格式发生变化，未执行检查')
    // The offline parser requires both IDs even before reading the ZIP. These
    // fixed placeholders never select a real account or enter a write plan.
    const out = await run(tool.file, [
      command, 'package.zip', '--dry-run', '--json', '--dev-id', '1', '--app-id', '1',
    ], { diagnose })
    let raw
    try { raw = JSON.parse(out) } catch {}
    return { ...zip, ...archiveReport(raw), toolVersion }
  })
}
