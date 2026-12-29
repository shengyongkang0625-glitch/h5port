import { assert, validDay, dateBefore, day, channels } from './core.mjs'
import { open } from './store.mjs'
import { connection } from './hub-connect.mjs'
import { capabilities, readiness, features } from './hub-sources.mjs'
import { reportProfile, writeTemplate } from './report-profile.mjs'
import { dymgAccess, dymgReady } from './dy-report.mjs'
import { toySession } from './toy-account.mjs'
import { failure } from './hub-evidence.mjs'

function method(p, c) {
  if (c === 'wechat') {
    const tool = reportProfile(p, c).app.reportTool
    if (tool === 'wxgame') return '微信数据分析与流量主接口'
    if (tool === 'wxstats') return '微信数据分析接口'
  }
  if (c === 'toutiao') return reportProfile(p, c).app.reportTool === 'dymg' ? 'dymg' : '流量主 OpenAPI'
  return (
    {
      wechat: '流量主接口',
      bilibili: 'Toy CLI',
      douyin: '小站任务',
      leyuan: '233 CLI',
      taptap: 'TapTap CLI',
    }[c] || '人工报表'
  )
}
async function session(p, c) {
  try {
    if (c === 'bilibili') {
      await toySession(p)
      return { state: 'logged_in', reason: 'Toy 已登录，仍需作品归属核验' }
    }
    const s = await dymgAccess(p.root)
    return {
      state: s.state,
      reason: s.localOnly
        ? 'dymg 本机授权尚未初始化'
        : {
            logged_in: 'dymg 已登录，仍需授权列表核验',
            logged_out: 'dymg 未登录',
            expired: 'dymg 授权失效',
          }[s.state],
    }
  } catch (error) {
    const problem = failure(error)
    return { state: problem.code === 'TOY_AUTH' ? 'logged_out' : 'unknown', ...problem }
  }
}
export async function accounts(roots, opts, { getProject, handle }) {
  const selected = opts.to?.split(',')
  assert(!opts.pull || selected?.length, '联网核验必须用 --to 指定渠道')
  assert(!opts.out || !opts.pull, '生成模板不能同时联网')
  assert(opts.pull || (!opts.days && !opts.end), '日期筛选仅用于 --pull，离线查看最近一次记录')
  const entries = []
  for (const game of roots.keys()) {
    const p = getProject(roots, game)
    for (const c of p.all) if (!selected || selected.includes(c)) entries.push({ game, p, c })
  }
  assert(
    !selected ||
      (new Set(selected).size === selected.length && selected.every((c) => entries.some((t) => t.c === c))),
    '所选渠道重复或未接入',
  )
  if (opts.out) return writeTemplate(roots, entries, opts.out)
  const end = opts.end || dateBefore(1),
    days = Number(opts.days ?? 7)
  assert(
    validDay(end) && end < day() && Number.isInteger(days) && days > 0 && days <= 90,
    '请使用截至昨日的 1 至 90 天',
  )
  const attempts = new Map(),
    sessions = new Map()
  if (opts.pull) {
    const jobs = [...roots.keys()]
      .map((game) => ({ game, channels: entries.filter((e) => e.game === game).map((e) => e.c) }))
      .filter((j) => j.channels.length)
    for (let i = 0; i < jobs.length; i += 32) {
      const result = await handle('read-many', { jobs: jobs.slice(i, i + 32), days, end })
      for (const row of result.items) attempts.set(row.game + '/' + row.channel, row)
    }
  }
  const items = []
  for (const { game, p, c } of entries) {
    const attempt = attempts.get(game + '/' + c)
    const setup = readiness(p, c)
    if (
      opts.pull &&
      !setup.bound &&
      !sessions.has(c) &&
      (c === 'bilibili' || (c === 'toutiao' && dymgReady()))
    )
      sessions.set(c, await session(p, c))
    const db = open(p)
    try {
      const link = connection(p, db, c, 'live')
      const current = !!attempt?.at && link.at === attempt.at
      const skip = opts.pull && !current
      const detail = skip
        ? {
            status: 'blocked',
            label: '本次未核验',
            next: attempt?.error || attempt?.reason || '核验记录已变动，请重试',
            proof: '本次无证据',
            verified: false,
            targetVerified: false,
          }
        : link.account
      const read = skip ? [] : link.reads
      const status = Object.hasOwn(capabilities, c) ? detail.status : 'manual'
      if (status === 'manual') Object.assign(detail, { label: '仅人工核对', next: setup.reason })
      items.push({
        game,
        channel: c,
        label: channels[c].label,
        method: method(p, c),
        ...setup,
        session: !setup.bound ? sessions.get(c) : undefined,
        evidence: current ? 'current' : !opts.pull && link.at ? 'cached' : 'none',
        account: { ...detail, status },
        interfaces: Object.entries(features(p, c)).map(([key, name]) => {
          const r = read.find((t) => t.key === key)
          return {
            key,
            name: r?.name || name,
            ...(r?.api ? { api: r.api, pending: r.pending } : {}),
            status: r?.status || 'unchecked',
            reason: r?.failure?.reason || r?.emptyReason,
            from: r?.from,
            end: r?.end,
            days: r?.status === 'read' ? r.value?.rows?.length : undefined,
          }
        }),
      })
    } finally {
      db.close()
    }
  }
  const summary = {
    total: items.length,
    configured: items.filter((i) => i.ready).length,
    queried: items.filter((i) => i.evidence === 'current').length,
    verifiedTargets: items.filter((i) => i.evidence === 'current' && i.account.targetVerified).length,
    complete: items.filter((i) => i.evidence === 'current' && i.account.status === 'verified').length,
    expiryAlerts: items.filter((i) => ['soon', 'expired'].includes(i.expiry)).length,
  }
  return {
    command: 'hub accounts',
    ok: !opts.pull || summary.complete === summary.total,
    readOnly: true,
    ledgerChanged: false,
    mode: opts.pull ? 'pull' : 'offline',
    ...(opts.pull ? { end, days } : {}),
    summary,
    items,
    note: opts.pull
      ? '按本次结果计算，缺报与 0 分开，未自动入账。'
      : '离线检查配置和历史记录，不证明当前授权。',
  }
}
export function accountText(result) {
  const s = result.summary
  const lines = [
    'Lightfold · 渠道账号    ' +
      (result.mode === 'pull'
        ? '只读核验 · 截至 ' + result.end + ' 的 ' + result.days + ' 天'
        : '本机配置与上次记录'),
    '配置就绪 ' +
      s.configured +
      '/' +
      s.total +
      '    本次核实目标 ' +
      s.verifiedTargets +
      '    目标与数据齐备 ' +
      s.complete +
      '    授权提醒 ' +
      s.expiryAlerts,
  ]
  for (const item of result.items) {
    const { account: a } = item
    lines.push(
      '',
      item.game +
        ' · ' +
        item.label +
        '   ' +
        item.method +
        '   ' +
        (item.evidence === 'cached' ? '上次 · ' : '') +
        a.label,
      '  ' + a.proof + '  /  ' + a.next,
    )
    if (item.session) lines.push('  ' + item.session.reason)
    for (const f of a.failures || []) lines.push('  ' + f.key + ' · ' + f.reason)
    for (const r of item.interfaces || [])
      if (r.status === 'empty' && r.reason) lines.push('  ' + r.name + ' · ' + r.reason)
    if (item.expiresAt)
      lines.push(
        '  声明到期 ' +
          item.expiresAt +
          '  ' +
          { soon: '一天内到期', expired: '已过期', valid: '未到期' }[item.expiry],
      )
    for (const k of a.checks || [])
      lines.push(
        '  ' +
          k.metric +
          '  ' +
          k.present +
          '/' +
          k.expected +
          ' 天 · 零值 ' +
          k.zeros +
          ' 天' +
          (k.noCohort?.length ? ' · 无新增样本 ' + k.noCohort.length + ' 天' : '') +
          (k.missing.length ? ' · 缺 ' + k.missing.join('、') : ''),
      )
    if (a.ledger?.diffs.length)
      for (const t of a.ledger.diffs)
        lines.push(
          '  ' +
            t.day +
            ' ' +
            t.metric +
            '  平台 ' +
            t.platform +
            ' / 账本 ' +
            t.ledger +
            ' / 差额 ' +
            t.delta,
        )
  }
  if (result.dashboard) {
    const label = result.items[0].channel === 'toutiao' ? '抖音小游戏' : '微信'
    lines.push('', label + '经营快照  ' + result.dashboard)
  }
  return lines.concat('', result.note).join('\n')
}
