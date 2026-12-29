import { assert, channels, day, validDay } from './core.mjs'
import { report } from './store.mjs'
import { incomeProof } from './income-proof.mjs'

function period({ from, toDate = day(), days }) {
  assert(validDay(toDate) && toDate <= day(), '截止日需为 YYYY-MM-DD，且不能晚于今天')
  if (from !== undefined) {
    assert(days === undefined, '起始日期和天数只能指定一项')
    assert(validDay(from) && from <= toDate, '起始日需为 YYYY-MM-DD，且不能晚于截止日')
    days = (Date.parse(toDate) - Date.parse(from)) / 86400000 + 1
  }
  if (days === undefined) days = 14
  assert(/^\d+$/.test(String(days)) && days >= 1 && days <= 366, '天数需为 1~366 的整数')
  return { end: toDate, days: Number(days) }
}

const safe = (value) => (Number.isSafeInteger(value) ? value : null)
const funnel = (item) => (item.funnel?.attempts ? item.funnel : null)

// Aggregate only days with complete reports. An all-version report can cover
// multiple event versions. Never count event-only rows as report rows.
function dailyReport(item, rows) {
  if (!item.daily) return null
  const { coverage, impressions, revenueFen } = item.daily
  const missing = new Set(
    item.gaps.filter((g) => ['MISSING_DAILY', 'MISSING_VERSION'].includes(g.code)).flatMap((g) => g.dates),
  )
  const paired = rows.filter(
    (r) => r.channel === item.channel && !missing.has(r.day) && r.impressions != null && r.revenueFen != null,
  )
  // Current imports forbid a version breakdown alongside an all-version total.
  // Fail closed if an older database contains both for the same date.
  const all = new Set(paired.filter((r) => r.version === 'unknown').map((r) => r.day))
  const overlap = new Set(paired.filter((r) => r.version !== 'unknown' && all.has(r.day)).map((r) => r.day))
  if (overlap.size) {
    item.status = 'attention'
    item.gaps.push({
      stage: 'daily',
      code: 'MIXED_VERSIONS',
      dates: [...overlap],
      message: '同日混用全版本与分版本日报，已排除这些日期',
    })
  }
  const reported = paired.filter((r) => !overlap.has(r.day))
  const subtotal = (key) => safe(reported.reduce((sum, r) => sum + r[key], 0))
  return {
    coverage: { ...coverage, complete: coverage.complete - overlap.size },
    impressions: overlap.size ? null : impressions,
    revenueFen: overlap.size ? null : revenueFen,
    ecpm:
      !overlap.size && impressions && revenueFen != null
        ? Math.round((revenueFen * 1000) / impressions) / 100
        : null,
    reported: reported.length
      ? { impressions: subtotal('impressions'), revenueFen: subtotal('revenueFen') }
      : null,
  }
}

function summarize(item, simulation, metrics, rows) {
  const daily = dailyReport(item, rows)
  const { channel, status } = item
  const live = { funnel: funnel(item) }
  for (const key of [
    'visits',
    'newDevices',
    'installs',
    'devices',
    'sessions',
    'plays',
    'spendFen',
    'otherFen',
    'settledFen',
  ])
    live[key] = safe(metrics[key])
  // Platform daily users can repeat across dates and versions.
  live.reportedUserSum = safe(metrics.users)
  return {
    channel,
    label: channels[channel].label,
    status,
    live,
    preview: { funnel: funnel(simulation) },
    daily,
    settlement: item.bills?.length
      ? {
          bills: item.bills.length,
          receipts: item.bills.reduce((sum, b) => sum + b.receiptCount, 0),
          ...item.wholeBillTotals,
        }
      : null,
    // No order numbers, device IDs, account details or preview finances in this view.
    gaps: item.gaps.map(({ billId, ...gap }) => gap),
  }
}

export function adsIncome(p, db, opts = {}) {
  assert(
    !opts.online && !opts.version && (!opts.source || opts.source === 'live'),
    '仅支持本机查询，按全部版本查看线上收入和模拟漏斗',
  )
  const range = period(opts)
  db.exec('SAVEPOINT ads_income')
  try {
    const proof = incomeProof(p, db, { ...range, source: 'live' })
    const preview = incomeProof(p, db, { ...range, source: 'preview' })
    const stats = report(db, p, { ...range, source: 'live', channel: p.targets.join(',') })
    return {
      start: proof.start,
      end: proof.end,
      days: proof.days,
      asOf: proof.asOf,
      currency: 'CNY',
      items: proof.items.map((item, i) => summarize(item, preview.items[i], stats.channels[i], stats.rows)),
      note: `北京时间，仅查看本机已有记录。模拟广告不计收入。日报收入与整张账单分开核算，到账按截至 ${proof.asOf} 的流水统计。单据真实性及服务端发奖需另行核实。`,
    }
  } finally {
    db.exec('RELEASE ads_income')
  }
}

const fen = (n) => (n == null ? '未知' : n + ' 分')
function funnelText(f) {
  return f
    ? `请求 ${f.requests} → 展示 ${f.shows} → 完播 ${f.rewards} → 发奖 ${f.grants}（完整匹配 ${f.matchedGrants}），跳过 ${f.skips}，错误 ${f.errors}`
    : '无广告事件记录'
}

export function incomeText(result) {
  const lines = [`广告收益  ${result.start} 至 ${result.end}（${result.days} 天） · 人民币`]
  for (const { label, live, preview, daily, settlement, gaps } of result.items) {
    const activity = [
      ['访问', live.visits],
      ['活跃人数（未跨日、跨版本去重）', live.reportedUserSum],
      ['新增设备', live.newDevices],
      ['安装', live.installs],
      ['会话', live.sessions],
      ['开局', live.plays],
    ]
      .filter(([, value]) => value != null)
      .map(([title, value]) => title + ' ' + value)
    lines.push('', label + (activity.length ? '  ·  ' + activity.join('，') : ''))
    if (live.settledFen != null) lines.push('  日报已结算合计 ' + fen(live.settledFen) + '，到账另查流水')
    if (!daily) {
      lines.push('  此渠道未适配激励广告。')
      continue
    }
    const { coverage, reported } = daily
    const prefix = `  广告日报 ${coverage.complete}/${coverage.requested} 天`
    if (daily.revenueFen == null) {
      lines.push(
        prefix +
          '，区间收入未知' +
          (reported
            ? `，完整日报小计 ${fen(reported.revenueFen)}（计费展示 ${reported.impressions ?? '未知'}）`
            : ''),
      )
    } else {
      lines.push(
        prefix +
          `，计费展示 ${daily.impressions ?? '未知'}，广告收入 ${fen(daily.revenueFen)}` +
          (daily.ecpm == null ? '' : `，eCPM ${daily.ecpm.toFixed(2)} 元`),
      )
    }
    lines.push('  线上  ' + funnelText(live.funnel), '  模拟  ' + funnelText(preview.funnel))
    lines.push(
      settlement
        ? `  关联账单 ${settlement.bills} 张，整期应收 ${fen(settlement.expectedFen)}，到账 ${fen(settlement.paidFen)}，差额 ${fen(settlement.gapFen)}`
        : '  未录入关联账单，到账未知',
    )
    const alerts = gaps.filter(
      (g) =>
        g.code !== 'NO_MATCHED_GRANT' &&
        g.code !== 'MISSING_DAILY' &&
        (g.code !== 'MISSING_BILL' || settlement),
    )
    for (const message of new Set(alerts.map((g) => g.message))) lines.push('  提醒  ' + message)
  }
  lines.push('', result.note)
  return lines.join('\n')
}
