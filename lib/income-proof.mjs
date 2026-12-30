import { assert, channels, day, dateBefore, validDay } from './core.mjs'
import { current } from './store.mjs'
import { settle } from './settle.mjs'
import { reconciliation } from './reconciliation.mjs'
import { inspectIncome } from './reconcile.mjs'

const counters = {
  ad_request: 'requests',
  ad_show: 'shows',
  ad_reward: 'rewards',
  reward_grant: 'grants',
  ad_skip: 'skips',
  ad_error: 'errors',
}
const faults = {
  IDENTITY_MISMATCH: '同一会话和请求的设备或版本不一致',
  MISSING_REQUEST: '缺请求记录，请核对采集范围及跨日边界',
  MISSING_SHOW: '缺展示记录，不能核实播放',
  MISSING_RESULT: '缺完播、跳过或错误回调',
  MISSING_GRANT: '有完播但缺发奖记录，请核查服务端发货和采集日志',
  UNEXPECTED_GRANT: '未完播却有发奖记录，请排查发奖条件',
  OUT_OF_ORDER: '事件入库顺序异常，请核查上报延迟与回调顺序',
}
const success = 'ad_request ad_show ad_reward reward_grant'
const stopped = new Set([
  'ad_request ad_error',
  'ad_request ad_show ad_error',
  'ad_request ad_show ad_skip',
])

// The collector deduplicates by source/channel/session/attempt/name. Only rowid
// records arrival order. The client clock and rejected duplicates are unavailable.
function collect(db, source, channel, start, end, gaps, version) {
  const counts = { attempts: 0, matchedGrants: 0, invalidAttempts: 0 }
  for (const key of Object.values(counters)) counts[key] = 0
  const issues = new Map(),
    shows = new Map()
  let batch = []
  function finish() {
    if (!batch.length) return
    // Filter at attempt level. Filtering rows in SQL could hide a conflicting
    // version in the same attempt and make a broken sequence look complete.
    if (version && !batch.some((row) => row.version === version)) {
      batch = []
      return
    }
    counts.attempts++
    const first = batch[0]
    const names = batch.map((e) => e.name)
    const sequence = names.join(' ')
    const bad = new Set()
    if (batch.some((e) => e.version !== first.version || e.uid !== first.uid))
      bad.add('IDENTITY_MISMATCH')
    if (!names.includes('ad_request')) bad.add('MISSING_REQUEST')
    if (!names.includes('ad_show') && !names.includes('ad_error')) bad.add('MISSING_SHOW')
    if (!names.some((n) => ['ad_reward', 'ad_skip', 'ad_error'].includes(n))) bad.add('MISSING_RESULT')
    if (names.includes('ad_reward') && !names.includes('reward_grant')) bad.add('MISSING_GRANT')
    if (!names.includes('ad_reward') && names.includes('reward_grant')) bad.add('UNEXPECTED_GRANT')
    if (
      batch.some((e, i) => i && e.day < batch[i - 1].day) ||
      (!bad.size && sequence !== success && !stopped.has(sequence))
    )
      bad.add('OUT_OF_ORDER')
    if (bad.size) {
      counts.invalidAttempts++
      for (const code of bad) issues.set(code, (issues.get(code) || 0) + 1)
    } else if (sequence === success) {
      counts.matchedGrants++
      shows.get(batch[1].day + '/' + first.version).matched++
    }
    batch = []
  }
  const rows = db.prepare(`SELECT day,version,uid,sid,name,attempt FROM events
    WHERE source=? AND channel=? AND day BETWEEN ? AND ? AND attempt IS NOT NULL
    ORDER BY sid,attempt,rowid`)
  for (const row of rows.iterate(source, channel, start, end)) {
    if (batch.length && (row.sid !== batch[0].sid || row.attempt !== batch[0].attempt)) finish()
    if (!version || row.version === version) counts[counters[row.name]]++
    if (row.name === 'ad_show') {
      const key = row.day + '/' + row.version
      if (!shows.has(key)) shows.set(key, { day: row.day, version: row.version, matched: 0 })
    }
    batch.push(row)
  }
  finish()
  for (const [code, count] of issues) gaps.push({ stage: 'events', code, count, message: faults[code] })
  if (!counts.matchedGrants)
    gaps.push({
      stage: 'events',
      code: 'NO_MATCHED_GRANT',
      message: '未找到依次请求、展示、完播、发奖的记录',
    })
  return { counts, shows }
}

export function liveRewardEvents(db, channel, version, start, end) {
  const gaps = []
  const { counts } = collect(db, 'live', channel, start, end, gaps, version)
  const row = db.prepare(`SELECT count(*) AS records, sum(name='reward_offer') AS offers,
      sum(name='reward_unavailable') AS unavailable, sum(name='reward_click') AS clicks
    FROM events WHERE source='live' AND channel=? AND version=? AND day BETWEEN ? AND ?`
  ).get(channel, version, start, end)
  return { source: 'live', ...row, funnel: counts.attempts ? counts : null, gaps }
}

function check(p, db, channel, source, dates, bills, asOf) {
  const spec = channels[channel]
  if (spec.ad === '禁用')
    return {
      channel,
      source,
      status: 'unsupported',
      recordsMatched: false,
      gaps: [{ stage: 'adapter', code: 'UNSUPPORTED', message: '该渠道未适配激励广告' }],
    }
  const gaps = []
  const start = dates[0],
    end = dates.at(-1)
  const { counts: funnel, shows } = collect(db, source, channel, start, end, gaps)
  const audit = inspectIncome(db, channel, dates, source, bills)
  const { coverage, impressions, revenueFen, wholeBillTotals } = audit
  const daily = { coverage, impressions, revenueFen }
  // A daily report can cover all versions or just one version. Never use
  // another day's or another version's income as evidence of this play.
  const rows = db.prepare(`SELECT day,version,body FROM daily
    WHERE source=? AND channel=? AND day BETWEEN ? AND ?`)
  const reports = new Map()
  for (const row of rows.iterate(source, channel, start, end))
    reports.set(row.day + '/' + row.version, JSON.parse(row.body))
  const missing = new Set(),
    positiveDays = new Set()
  const alreadyMissing = new Set(audit.alerts.find((a) => a.code === 'MISSING_DAILY')?.dates)
  let withPositiveDaily = 0
  for (const [key, show] of shows) {
    const report = reports.get(key) || reports.get(show.day + '/unknown')
    if (!report && !alreadyMissing.has(show.day)) missing.add(show.day)
    if (show.matched && report?.impressions > 0 && report.revenueFen > 0) {
      withPositiveDaily += show.matched
      positiveDays.add(show.day)
    }
  }
  if (missing.size) {
    coverage.complete -= missing.size
    daily.revenueFen = daily.impressions = null
    gaps.push({
      stage: 'daily',
      code: 'MISSING_VERSION',
      dates: [...missing].sort(),
      message: '展示所属版本缺广告日报，请补对应版本或核对全版本报表',
    })
  }
  if (funnel.matchedGrants && !withPositiveDaily && daily.revenueFen > 0)
    gaps.push({
      stage: 'daily',
      code: 'UNRELATED_DAILY',
      message: '有收入的日报未覆盖完整发奖链路的展示日与版本',
    })

  if (wholeBillTotals.expectedFen === 0)
    gaps.push({
      stage: 'receipt',
      code: 'NO_NET_PAYMENT',
      message: '账单扣费后无正应收，无法核实正向收款',
    })
  for (const alert of audit.alerts) {
    const stage = ['MISSING_RECEIPT', 'UNDERPAID', 'OVERPAID'].includes(alert.code)
      ? 'receipt'
      : ['MISSING_BILL', 'OVERLAP', 'INCOMPLETE_PERIOD', 'BILL_MISMATCH'].includes(alert.code)
        ? 'bill'
        : 'daily'
    gaps.push({ stage, ...alert })
  }
  if (
    !gaps.length &&
    !audit.bills.some((b) => b.paidFen > 0 && [...positiveDays].some((d) => b.start <= d && d <= b.end))
  )
    gaps.push({
      stage: 'receipt',
      code: 'UNRELATED_PAYMENT',
      message: '正向收款仅覆盖其他账期，请核对发奖对应的账单',
    })

  const app = p.cfg.channels[channel]
  const unit = (s) => typeof s === 'string' && !!s.trim() && s !== 'local-test'
  const result = {
    channel,
    source,
    status: source === 'preview' ? 'preview' : gaps.length ? 'attention' : 'matched',
    recordsMatched: !gaps.length,
    localConfig: {
      ads: current(db, channel).ads,
      adUnitPresent:
        spec.format === 'mini'
          ? channel === 'quickgame'
            ? Object.values(app.adUnits || {}).some(unit)
            : unit(app.adUnitId)
          : null,
    },
    unverified: [
      'platformEligibility',
      'releaseReview',
      'physicalDevice',
      'serverReward',
      'documentAuthenticity',
    ],
    funnel,
    withPositiveDaily,
    daily,
    bills: audit.bills,
    wholeBillTotals,
    gaps,
  }
  // Settled amounts on daily exports may include non-ad income. Keep the
  // reported subtotal independent of billed ads and actual bank receipts.
  const settled = [...reports.values()].map((r) => r.settledFen).filter(Number.isSafeInteger)
  const subtotal = settled.length ? settled.reduce((a, b) => a + b, 0) : null
  result.finance = reconciliation(result, bills, start, end, asOf,
    Number.isSafeInteger(subtotal) && !gaps.some((g) => g.code === 'MIXED_VERSIONS') ? subtotal : null)
  return result
}

export function incomeProof(p, db, opts = {}) {
  const asOf = day()
  const { source = 'live', end = asOf } = opts
  const days = Number(opts.days ?? 7)
  assert(['live', 'preview'].includes(source), '来源仅支持 live 或 preview')
  assert(
    !opts.online && !opts.version && !opts.file && !opts.merge && !opts.replace,
    '仅支持本地只读、全版本核对',
  )
  assert(
    Number.isInteger(days) &&
      days >= 1 &&
      days <= 366 &&
      validDay(end) &&
      end >= '0002-01-01' &&
      end <= asOf,
    '天数需为 1~366 的整数，截止日不能晚于今天',
  )
  const dates = Array.from({ length: days }, (_, i) => dateBefore(days - i - 1, end))
  const targets = opts.to?.split(',') || p.targets
  assert(
    targets.length &&
      new Set(targets).size === targets.length &&
      targets.every((c) => p.targets.includes(c)),
    '渠道不存在或重复',
  )
  // Use one read snapshot, also when called inside a caller-owned transaction.
  db.exec('SAVEPOINT income_proof')
  try {
    const { bills } = settle({ ...p, targets }, db, 'show', undefined, { source, end: asOf })
    const items = targets.map((c) => check(p, db, c, source, dates, bills, asOf))
    const recordsMatched = items.every((item) => item.recordsMatched)
    return {
      ok: source === 'live' && recordsMatched,
      source,
      recordsMatched,
      start: dates[0],
      end,
      days,
      asOf,
      items,
      note:
        (source === 'preview' ? '演练记录和金额仅供模拟，不计入实账。' : '仅核对本地业务记录。') +
        '北京时间，人民币分。客户端事件按入库顺序核对，日报无法逐次归因。整张账单与窗口收入不可相加。开通、审核、真机、服务端发奖和单据真实性均需独立核实。',
    }
  } finally {
    db.exec('RELEASE income_proof')
  }
}
