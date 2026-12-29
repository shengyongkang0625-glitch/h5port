// Share the hub's checked services and account-scoped observations. Never treat
// an older successful request as today's response or persist estimates as sales.
import { assert, channels } from './core.mjs'
import { easyProject } from './easy.mjs'
import { readPortfolio, cached } from './hub-connect.mjs'
import { features, readiness } from './hub-sources.mjs'
import { reportProfile } from './report-profile.mjs'
import { staleRead } from './hub-evidence.mjs'
import { ingest } from './store.mjs'

export function forReports(p) {
  const cfg = structuredClone(p.cfg)
  // Resolve existing credentials first. No writes to the developer's config.
  for (const c of p.targets.filter((c) => ['wechat', 'toutiao'].includes(c))) {
    const profile = reportProfile(p, c)
    if (profile.invalid || profile.app.reportTool) continue
    if (c === 'toutiao' && !process.env.H5PORT_REPORT_KEYS) cfg.channels[c].reportTool = 'dymg'
    if (c === 'wechat' && !profile.reason) cfg.channels[c].reportTool = 'wxgame'
  }
  return { ...p, cfg }
}
const keys = (p, c) =>
  c === 'taptap'
    ? [
        'service',
        'device',
        'store',
        'conversion',
        'retention',
        'duration',
        'favorites',
        'launcher',
        'iap',
        'marketing',
        'rep',
      ]
    : Object.keys(features(p, c))
export async function refresh(p, range, opts, reader) {
  if (!opts.online) return
  const game = p.cfg.id
  const channelsToRead = p.targets.filter((c) => opts.to || readiness(p, c).bound)
  if (!channelsToRead.length) return []
  const getProject = () => {
    const latest = forReports(easyProject({ root: p.root, to: p.targets.join(',') }))
    assert(JSON.stringify(latest.cfg) === JSON.stringify(p.cfg), '渠道绑定已改变，请重试')
    return latest
  }
  const run = readPortfolio(
    new Map([[game, p.root]]),
    {
      getProject,
      inflight: new Set(),
      audit: () => {},
      selectKeys: keys,
    },
    reader,
  )
  if (!opts.json)
    process.stderr.write(
      '只读核验 ' +
        channelsToRead.map((c) => channels[c].label).join('、') +
        ' · ' +
        range.priorStart +
        ' 至 ' +
        range.end +
        '，包含对比期。\n',
    )
  return (
    await run('read-many', {
      jobs: [{ game, channels: channelsToRead }],
      end: range.end,
      days: 2 * range.days,
    })
  ).items
}

function getBatch(p, db, c, range, online) {
  const labels = features(p, c)
  if (range.source === 'preview') return { reads: [], bound: false }
  const selection = keys(p, c)
  const setup = readiness(p, c)
  const actual = online?.find((x) => x.channel === c)
  const blocked = actual?.error || actual?.reason
  const all = (online ? actual?.reads || [] : cached(p, db, c)).filter((r) => selection.includes(r.key))
  const last = all
    .filter((r) => r.end >= range.priorStart && r.from <= range.end)
    .sort((a, b) => b.at.localeCompare(a.at))[0]
  // One batch per channel, including failures. No stitching across dates or profiles.
  const group = last ? all.filter((r) => r.at === last.at && r.from === last.from && r.end === last.end) : []
  const proofType = {
    taptap: ['application'],
    wechat: ['inventory', 'issued'],
    toutiao: ['authorized'],
    bilibili: ['owner'],
  }
  const targetVerified = group.some(
    (r) => !r.profileChanged && ['read', 'empty'].includes(r.status) && proofType[c].includes(r.proof),
  )
  const reads = group.map((r) => {
    const state = r.profileChanged ? 'failed' : r.status
    const value = state === 'read' && r.valueSource === 'current' ? r.value : null
    const reason = r.profileChanged
      ? '报表授权已变化，需重新核验'
      : r.failure?.reason ||
        (state === 'empty'
          ? '平台无逐日记录，未补零'
          : r.key === 'service'
            ? value?.issues?.join('，') || '已读取广告条件'
            : null)
    return { key: r.key, label: labels[r.key], state, reason, value }
  })
  return { reads, at: last?.at, blocked, bound: setup.bound, skipped: !!online && !actual, targetVerified }
}
const fields = ['users', 'newDevices', 'visits', 'impressions', 'revenueFen']
const fromOfficial = new Set([
  ...fields,
  'shareViews',
  'shareOpens',
  'toyD1',
  'storePv',
  'newUsers',
  'opens',
  'gameVisits',
  'registrations',
  'regNextRaw',
  'regSevenRaw',
  'd1',
  'd3',
  'd7',
  'startRate',
  'launchRate',
  'durationRaw',
  'favorites',
  'iapFee',
  'iapRefund',
  'iapNet',
  'rep',
  'adImpression',
  'adClick',
  'adConversion',
])
export function addSnapshot(p, db, c, range, online) {
  const batch = getBatch(p, db, c, range, online)
  const points = new Map(),
    reads = []
  let conflicts = 0,
    split = 0
  let unverified = false,
    incomplete = false
  const seen = new Set()
  let iapMismatch = false
  for (const { key, label, state, reason, value } of batch.reads) {
    const rows = (value?.rows || []).filter((v) => v.day >= range.priorStart && v.day <= range.end)
    reads.push({ key, label, state, count: rows.length, reason })
    if (state !== 'read') continue
    if (key === 'service') continue
    if (!batch.targetVerified && rows.length) {
      reads.at(-1).reason = '归属待核，未并入经营数据'
      unverified = true
      continue
    }
    if (
      ['device', 'toy', 'behavior', 'ads', 'wxTrend', 'iap'].includes(key) &&
      rows.length !== 2 * range.days
    )
      incomplete = true
    for (const v of rows) {
      if (v.channel && v.channel !== c) throw Error('平台快照渠道不符')
      const item = points.get(v.day) || { day: v.day }
      for (const [k, n] of Object.entries(v))
        if (fromOfficial.has(k) && Number.isFinite(n)) {
          item[k] = n
        }
      if (
        key === 'iap' &&
        [v.iapFee, v.iapRefund, v.iapNet].every(Number.isFinite) &&
        Math.abs(v.iapFee - Math.abs(v.iapRefund) - v.iapNet) > 0.00001
      )
        iapMismatch = true
      points.set(v.day, item)
    }
  }
  // Transient overlay in the caller's savepoint. Only fill absent, compatible
  // ledger columns. A conflict blocks the entire field family for the period.
  const locals = db
    .prepare('SELECT day,version,body FROM daily WHERE channel=? AND source=? AND day BETWEEN ? AND ?')
    .all(c, range.source, range.priorStart, range.end)
  const old = new Map()
  for (const row of locals) {
    const body = JSON.parse(row.body)
    if (row.version !== 'unknown') seen.add(row.day)
    old.set(row.day, body)
  }
  const rejected = new Set()
  for (const [date, v] of points)
    for (const k of fields)
      if (v[k] != null) {
        if (seen.has(date)) {
          split++
          rejected.add(k)
        } else if (old.get(date)?.[k] != null && old.get(date)[k] !== v[k]) {
          conflicts++
          rejected.add(k)
        }
      }
  if (rejected.has('impressions') || rejected.has('revenueFen')) {
    rejected.add('impressions')
    rejected.add('revenueFen')
  }
  const patch = []
  for (const [date, v] of points) {
    const row = { channel: c, version: 'unknown', day: date }
    let added = false
    for (const k of fields) {
      if (v[k] != null && !rejected.has(k) && old.get(date)?.[k] == null) {
        row[k] = v[k]
        added = true
      }
      delete v[k]
    }
    if (added) patch.push(row)
  }
  if (patch.length) ingest(db, p, patch, true)
  const failed = reads.filter((r) => r.state === 'failed')
  const stale = batch.at && staleRead(batch.at)
  const noWindow =
    batch.at && points.size && !points.has(range.end) && ![...points.keys()].some((d) => d >= range.start)
  const state =
    batch.blocked || (failed.length && failed.length === reads.length)
      ? 'blocked'
      : conflicts || split || failed.length || noWindow || unverified || incomplete
        ? 'partial'
        : stale
          ? 'stale'
          : points.size
            ? online
              ? 'fresh'
              : 'cached'
            : locals.length
              ? 'local'
              : 'empty'
  const origin =
    range.source === 'preview'
      ? '本机试玩记录'
      : points.size
        ? (online ? '官方只读查询' : '官方历史快照') + (locals.length ? ' + 本机账本' : '')
        : '本机账本'
  const note = [
    unverified ? '归属未核实，已隔离平台读数。' : '',
    incomplete ? '官方日报未覆盖完整的两期。' : '',
    batch.blocked || failed[0]?.reason,
    conflicts ? '平台与账本有 ' + conflicts + ' 个差异，冲突列保留本机原值。' : '',
    split ? '全版本与分版本口径冲突，未混合。' : '',
    stale ? '快照已超过 24 小时。' : '',
    batch.skipped ? '未绑定，已跳过联网。' : '',
    noWindow ? '所选本期未命中官方快照，请按本期日期重新核验。' : '',
    !online && points.size ? '本次未联网。' : '',
    batch.at && points.size ? '仅按所选日期读取，未改动账本。' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return {
    points,
    reads,
    bound: batch.bound,
    fetchedAt: batch.at || null,
    state,
    origin,
    note,
    conflicts,
    split,
    rejected: [...rejected],
    iapMismatch,
    targetVerified: !!batch.targetVerified,
    unverified,
  }
}
