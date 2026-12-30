import path from 'node:path'
import { assert, dateBefore, day, project, validDay } from './core.mjs'
import { open, report } from './store.mjs'
import { checkProfileLocation, profileRevision } from './report-profile.mjs'
import { features, forReports, observe, readiness } from './data-sources.mjs'
import { checkOwners, importData } from './data-import.mjs'
import { failure } from './data-errors.mjs'
import { checkPlacement } from './ads-channel.mjs'

export const dataHelp = [
  '  lightfold data tools [--to 渠道]                     离线查看工程绑定和官方查询能力',
  '  lightfold data --online --to taptap,wechat --days 7  只读查询平台数据，不写入本机日报',
  '  lightfold data placements --online --to toutiao      核对已有广告位或权限，支持 taptap、wechat、toutiao',
  '  lightfold data import 文件.json --source live        导入日报 rows、匿名事件 events 和账单 settlements，文件需含 game 和 source',
  '  lightfold data [--source live|preview]               查看本机日报和事件汇总',
  '通用选项 --root 目录、--to 渠道列表、--json。日期范围用 --days 天数和 --end YYYY-MM-DD。',
  '默认 7 天，按北京时间计算。live 截至昨天，preview 截至今天。比对时请指定相同的 --end 和 --days。联网仅查已结束的 1 至 90 天，缺失日期不补零。',
].join('\n')

// One request batch per channel. Never mix applications, cache responses or fill gaps.
async function query(p, channel, range, services, check) {
  const reads = []
  let trend
  for (const [key, label] of Object.entries(features(p, channel))) {
    check()
    try {
      const gameTrend = trend?.api === 'getGameAnalysisData'
      const value = await observe(p, channel, key, { ...range, gameTrend }, services)
      if (key === 'wxTrend') trend = value
      if (key === 'wxRetain' && value.bases) {
        const { bases } = value
        delete value.bases
        if (trend?.rows.some((r) => Object.hasOwn(bases, r.day) && r.newUsers !== bases[r.day]))
          throw Object.assign(Error('微信留存基数与新用户数不一致'), { code: 'WX_BASE' })
        value.noCohort = (trend?.rows || []).filter((r) => bases[r.day] === 0).map((r) => r.day)
      }
      reads.push({ key, label, status: value.rows?.length === 0 ? 'empty' : 'read', value })
    } catch (error) {
      const issue = failure(error)
      // An explicit mismatched AppID invalidates even earlier successful reads.
      if (['TAP_TARGET', 'WX_APP_MISMATCH', 'TARGET'].includes(issue.code))
        return { channel, ok: false, failure: issue, reads: [] }
      reads.push({ key, label, status: 'failed', failure: issue })
      if (['WX_TOKEN_INVALID', 'WX_TOKEN_EXPIRED', 'WX_RATE_LIMIT', 'WX_IP',
        'TOKEN_INVALID', 'TOKEN_EXPIRED', 'LIMIT', 'UNPUBLISHED'].includes(issue.code)) break
    }
  }
  return { channel, ok: reads.every((r) => r.status !== 'failed'), reads }
}

async function online(original, action, range, opts, services) {
  checkProfileLocation([original.root])
  const revision = profileRevision()
  const p = forReports(original)
  const check = () => assert(profileRevision() === revision, '报表清单已变化，请重新查询')
  const items = []
  for (const channel of p.targets) {
    check()
    if (action === 'placements') {
      items.push(await checkPlacement(original, channel, services))
      continue
    }
    const setup = readiness(p, channel, services)
    if (!opts.to && !setup.bound) continue
    items.push(setup.ready
      ? await query(p, channel, range, services, check)
      : { channel, ok: false, reason: setup.reason, reads: [] })
  }
  check()
  const latest = project(p.root, opts.to, { initState: false })
  assert(JSON.stringify(original.cfg) === JSON.stringify(latest.cfg), '查询期间工程绑定已变化，请重新查询')
  assert(items.length, '未找到已绑定的可查询渠道，请先用 data tools 查看绑定')
  return { command: 'data', action, readOnly: true, game: p.cfg.id, ...range,
    ok: items.every((x) => action === 'placements' ? x.ready : x.ok), items }
}

export async function dataCommand(args, opts = {}, services = {}) {
  const [action = 'show', file] = args
  const options = {
    show: ['days', 'end', 'online', 'source'],
    tools: [],
    placements: ['online'],
    import: ['source'],
  }
  assert(Object.hasOwn(options, action) && (action === 'import' ? args.length === 2 : args.length <= 1),
    '请用 lightfold data --help 查看用法')
  const flags = ['to', 'json', 'root', ...options[action]]
  assert(Object.keys(opts).every((k) => flags.includes(k)), '当前操作不支持该选项，请查看 data --help')
  const root = path.resolve(opts.root ?? '.')
  const p = project(root, opts.to, { initState: !opts.online && action !== 'tools' })
  if (action === 'tools') {
    const target = forReports(p)
    return { command: 'data', action, readOnly: true, game: p.cfg.id,
      items: p.targets.map((channel) => ({
        channel, ...readiness(target, channel, services), features: features(target, channel),
      })) }
  }
  if (action === 'placements') {
    assert(opts.online && opts.to, '请明确指定 --online 和 --to 渠道')
    return online(p, action, {}, opts, services)
  }
  const source = opts.source ?? (action === 'show' ? 'live' : undefined)
  assert(['live', 'preview'].includes(source), '请指定 --source live 或 preview')
  const days = Number(opts.days ?? 7)
  const end = opts.end ?? (source === 'preview' ? day() : dateBefore(1))
  assert(Number.isInteger(days) && days >= 1 && days <= (opts.online ? 90 : 366) &&
    validDay(end) && end >= '2017-01-01' && end <= (source === 'preview' ? day() : dateBefore(1)),
    '请检查天数和截止日，联网仅查询已结束的 1 至 90 天')
  if (opts.online) {
    assert(source === 'live', '联网仅查询正式数据')
    return online(p, action, { start: dateBefore(days - 1, end), end, days }, opts, services)
  }
  const db = open(p)
  try {
    if (action === 'import') return importData(p, db, { source, file })
    checkOwners(p, db, false, source)
    return report(db, p, { source, days, end, channel: opts.to })
  } finally {
    db.close()
  }
}
