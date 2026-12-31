// Snapshot command for local monthly ledgers and the explicit TapTap online
// path. The offline path reads only local data; --online delegates to the
// existing dataCommand read-only query. Both write only an offline HTML report
// inside the project's excluded state directory, with exclusive permissions.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { assert, local, project } from './core.mjs'
import { dataCommand } from './data.mjs'
import { renderDashboardHtml } from './dashboard-render.mjs'
import { onlineTapTapReport } from './dashboard-online.mjs'

export const dashboardHelp = [
  '  lightfold dashboard [--root 目录] [--source live|preview] [--to 渠道]',
  '  lightfold dashboard --root 目录 --online --to taptap [--days N] [--end YYYY-MM-DD]',
  '  --no-open 只生成本机 HTML，不打开浏览器；--json 返回路径与范围。',
  '  离线默认使用当前工程已配置的渠道；正式数据默认最近 7 天（截至昨天），预览数据截至今天。日期用 --days 和 --end 调整。',
  '  --online 仅支持 --to taptap 单渠道，复用 data 的只读查询，不写库；只映射设备、商店浏览与内购净收入。',
  '  报告只写入工程状态目录下的 dashboard/，权限 600，不进入发布包；每次新建文件，不覆盖已有文件。',
  '  报告只含白名单汇总，不含凭据、事件或用户标识；缺记录不补零，不累加去重人数。',
].join('\n')

export function openReport(file, { platform = process.platform, spawnImpl = spawn } = {}) {
  const command = platform === 'darwin' ? 'open' : platform === 'win32' ? 'explorer.exe' : platform === 'linux' ? 'xdg-open' : null
  if (!command) return false
  try {
    const child = spawnImpl(command, [file], { detached: true, stdio: 'ignore' })
    child.on?.('error', () => {})
    child.unref?.()
    return true
  } catch {
    return false
  }
}

function ensureReportDir(p) {
  const dir = local(p.root, path.relative(p.root, path.join(p.state, 'dashboard')))
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const stat = fs.lstatSync(dir)
  assert(stat.isDirectory() && !stat.isSymbolicLink(), '报告目录不是安全的普通目录，已停止写入')
  fs.chmodSync(dir, 0o700)
  return dir
}

function writeReport(dir, report, html) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const name = 'dashboard-' + report.source + '-' + report.end + '-' + Date.now().toString(36) + '-' + randomBytes(4).toString('hex') + '.html'
    const file = path.join(dir, name)
    try {
      fs.writeFileSync(file, html, { flag: 'wx', mode: 0o600 })
      fs.chmodSync(file, 0o600)
      return file
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  throw Error('无法在工程状态目录中创建唯一的报告文件')
}

const invalid = (message, fields) => {
  throw Object.assign(Error(message), { code: 'INVALID_ARGUMENT', fields })
}

export async function dashboardCommand(opts = {}, services = {}) {
  const root = path.resolve(opts.root ?? '.')
  const online = opts.online === true
  if (online) {
    if (opts.to !== 'taptap')
      invalid('dashboard --online 目前仅支持 --to taptap 单渠道', ['online', 'to'])
    if ((opts.source ?? 'live') !== 'live')
      invalid('dashboard --online 仅支持 --source live', ['online', 'source'])
  }
  const p = project(root, opts.to, { initState: false })
  let report
  if (online) {
    const read = services.dataCommand ?? dataCommand
    const result = await read([], {
      root,
      online: true,
      to: 'taptap',
      source: 'live',
      days: opts.days ?? 7,
      ...(opts.end !== undefined ? { end: opts.end } : {}),
    }, services.data)
    if (result?.game !== p.cfg.id)
      throw Object.assign(Error('TapTap 线上回执与当前工程不匹配，已停止生成'), { code: 'ONLINE_GAME' })
    // Pure display mapping of the read-only result; no extra request or ledger write.
    report = onlineTapTapReport(result)
  } else {
    // Pass the current project's channels explicitly. store.report only filters
    // by channel when channel is supplied; relying on its no-channel default
    // would include rows from channels already removed from this project.
    report = await dataCommand([], {
      root,
      to: p.targets.join(','),
      source: opts.source ?? 'live',
      days: opts.days ?? 7,
      ...(opts.end !== undefined ? { end: opts.end } : {}),
    }, services.data)
  }
  const html = renderDashboardHtml({ name: p.cfg.name, report })
  const dir = ensureReportDir(p)
  const file = writeReport(dir, report, html)
  if (opts['no-open'] !== true) (services.open ?? openReport)(file)
  // Only the local file and the effective scope; never the report rows.
  return {
    path: file,
    source: online ? 'live' : report.source,
    start: report.start,
    end: report.end,
    days: report.days,
    channels: report.channels.map((channel) => channel.channel),
  }
}
