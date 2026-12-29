import { calendar, report } from './store.mjs'
import { day, dateBefore } from './core.mjs'
import { settle } from './settle.mjs'

function sum(rows, key) {
  const values = rows.map((r) => r[key]).filter(Number.isFinite)
  const n = values.reduce((a, b) => a + b, 0)
  return values.length && Number.isSafeInteger(n) ? n : null
}
const pct = (a, b) => (b > 0 && Number.isFinite(a) ? Math.round((10000 * a) / b) / 100 : null)
const coverage = (rows, k) => new Set(rows.filter((x) => Number.isFinite(x[k])).map((x) => x.day)).size
const price = (n) => '¥' + (n / 100).toFixed(2)
const traffic = {
  users: '平台活跃',
  newDevices: '新增设备',
  visits: '访问量',
  installs: '安装量',
  plays: '开局次数',
}
const labels = { revenueFen: '广告收入', impressions: '计费展示', spendFen: '投放支出', ...traffic }
const present = (row, k) => Number.isSafeInteger(row[k])
const platform = ['revenueFen', 'spendFen', 'users', 'newDevices', 'visits', 'installs', 'otherFen']
const hasPlatform = (r) => platform.some((k) => present(r, k))

// Scope the evidence to the same game, source, channel and version filter. An event-only
// build is not a missing split of an unversioned platform report. Never assume a retired
// build still runs on a day with no trace of it.
function gapsFor(rows, days, { start, version, evidence = rows }) {
  const observed = new Map()
  const available = new Set()
  const recorded = new Map()
  for (const r of evidence) {
    if (!observed.has(r.version)) observed.set(r.version, new Set())
    for (const k of Object.keys(labels))
      if (present(r, k)) {
        observed.get(r.version).add(k)
        available.add(k)
      }
  }
  const gaps = []
  function missing(day, version, metrics, r = {}) {
    if (!metrics.length) return
    const { spendFen = null, revenueFen = null } = r
    const scope = version == null ? '版本未报' : version === 'unknown' ? '未区分版本' : version
    const amount =
      metrics.includes('revenueFen') && spendFen != null
        ? '，未配对支出 ' + price(spendFen)
        : metrics.includes('spendFen') && revenueFen != null
          ? '，未配对广告收入 ' + price(revenueFen)
          : ''
    const note = day + ' · ' + scope + ' 缺' + metrics.map((k) => labels[k]).join('、') + amount
    gaps.push({ day, version: version ?? null, metrics, spendFen, revenueFen, note })
  }
  for (const r of rows) {
    const known = observed.get(r.version)
    const metrics = []
    if (hasPlatform(r)) {
      // A spend-only split on an ad reporting channel is an unmatched cost even if
      // this is its first day. Other-income-only channels need no ad report.
      if (
        !present(r, 'revenueFen') &&
        (known.has('revenueFen') ||
          (available.has('revenueFen') && present(r, 'spendFen') && !present(r, 'otherFen')))
      )
        metrics.push('revenueFen', 'impressions')
      if (present(r, 'revenueFen') && !present(r, 'spendFen')) metrics.push('spendFen')
      for (const k of Object.keys(traffic))
        if (k !== 'plays' && known.has(k) && !present(r, k)) metrics.push(k)
    }
    missing(r.day, r.version, metrics, r)
    if (!recorded.has(r.day)) recorded.set(r.day, new Set())
    const seen = recorded.get(r.day)
    for (const k of Object.keys(labels)) if (present(r, k) || metrics.includes(k)) seen.add(k)
  }
  if (start && available.size) {
    for (let i = 0; i < days; i++) {
      const d = dateBefore(-i, start)
      const metrics = [...available].filter((k) => k !== 'spendFen' && !recorded.get(d)?.has(k))
      missing(d, version, metrics)
    }
  }
  return gaps.sort((a, b) => a.day.localeCompare(b.day))
}

function unitCost(rows, k) {
  const pairs = rows.filter((r) => present(r, 'spendFen') && present(r, k))
  const count = sum(pairs, k),
    spendFen = sum(pairs, 'spendFen')
  return {
    rows: pairs.length,
    days: coverage(pairs, k),
    eligibleRows: rows.filter((r) => present(r, 'spendFen') || present(r, k)).length,
    count,
    spendFen,
    costFen: count > 0 && spendFen != null ? Math.round(spendFen / count) : null,
  }
}
export function period(rows, days, scope = {}) {
  const paired = rows.filter((r) => present(r, 'spendFen') && present(r, 'revenueFen'))
  const income = sum(paired, 'revenueFen'),
    cost = sum(paired, 'spendFen')
  // Keep reported income (including other net income) aligned with the single-game
  // money command. Neither settlement receipts nor unpaired amounts count twice.
  const gross = rows
    .filter((r) => present(r, 'revenueFen') || present(r, 'otherFen'))
    .map((r) => ({ ...r, grossFen: (r.revenueFen ?? 0) + (r.otherFen ?? 0) }))
  const reported = gross.filter((r) => present(r, 'spendFen'))
  const reportedIncome = sum(reported, 'grossFen'),
    reportedSpend = sum(reported, 'spendFen')
  const installsCost = unitCost(rows, 'installs'),
    devicesCost = unitCost(rows, 'newDevices')
  const gaps = gapsFor(rows, days, scope)
  const metrics = {
    days,
    gaps,
    revenueFen: sum(rows, 'revenueFen'),
    revenueDays: coverage(rows, 'revenueFen'),
    spendFen: sum(rows, 'spendFen'),
    spendDays: coverage(rows, 'spendFen'),
    otherFen: sum(rows, 'otherFen'),
    grossFen: sum(gross, 'grossFen'),
    recovery: pct(reportedIncome, reportedSpend),
    recoveryRows: reported.length,
    recoveryDays: coverage(reported, 'spendFen'),
    recoveryIncomeFen: reportedIncome,
    recoverySpendFen: reportedSpend,
    recoveryContributionFen:
      reportedIncome != null && reportedSpend != null ? reportedIncome - reportedSpend : null,
    installsCost,
    devicesCost,
    cpiFen: installsCost.costFen,
    newDeviceCostFen: devicesCost.costFen,
    requests: sum(rows, 'requests'),
    shows: sum(rows, 'shows'),
    rewards: sum(rows, 'rewards'),
    eventDays: coverage(rows, 'requests'),
    impressions: sum(rows, 'impressions'),
    pairedRows: paired.length,
    pairedDays: coverage(paired, 'spendFen'),
    pairedIncomeFen: income,
    pairedSpendFen: cost,
    // Backward-compatible sample. Only fullRoas is eligible for a period comparison.
    roas: pct(income, cost),
    contributionFen: income !== null && cost !== null ? income - cost : null,
    unmatchedRevenue: rows
      .filter((r) => r.revenueFen != null && r.spendFen == null)
      .map((r) => [r.day, r.version, r.revenueFen]),
    unmatchedSpend: rows
      .filter((r) => r.spendFen != null && r.revenueFen == null)
      .map((r) => [r.day, r.version, r.spendFen]),
  }
  for (const k of Object.keys(traffic)) {
    metrics[k] = sum(rows, k)
    metrics[k === 'plays' ? 'playDays' : k + 'Days'] = coverage(rows, k)
  }
  metrics.unmatchedRevenueFen = sum(metrics.unmatchedRevenue, 2)
  metrics.unmatchedSpendFen = sum(metrics.unmatchedSpend, 2)
  metrics.revenuePartial =
    gaps.some((g) => g.metrics.includes('revenueFen')) ||
    (metrics.revenueDays > 0 && metrics.revenueDays < days)
  metrics.roasPartial =
    metrics.revenuePartial ||
    !!(metrics.unmatchedRevenue.length || metrics.unmatchedSpend.length) ||
    metrics.pairedDays < days
  metrics.fullRoas = metrics.roasPartial ? null : metrics.roas
  metrics.recoveryPartial =
    metrics.revenuePartial ||
    metrics.recoveryDays < days ||
    reported.length !== gross.length ||
    reported.some((r) => !present(r, 'otherFen')) ||
    rows.some((r) => present(r, 'spendFen') && !present(r, 'revenueFen') && !present(r, 'otherFen'))
  metrics.fullRecovery = metrics.recoveryPartial ? null : metrics.recovery
  metrics.finishRate = pct(sum(rows, 'finishes'), metrics.plays)
  metrics.ecpm =
    metrics.impressions > 0 && metrics.revenueFen != null
      ? Math.round((metrics.revenueFen * 1000) / metrics.impressions) / 100
      : null
  return metrics
}
export function comparison(now, previous) {
  const delta = (key, cover, metric = key) =>
    now[cover] === now.days &&
    previous[cover] === previous.days &&
    now.days === previous.days &&
    ![now, previous].some((p) => p.gaps.some((g) => g.metrics.includes(metric))) &&
    previous[key] > 0 &&
    now[key] != null
      ? pct(now[key] - previous[key], previous[key])
      : null
  return {
    now,
    previous,
    revenueChange: delta('revenueFen', 'revenueDays'),
    playChange: delta('plays', 'playDays'),
    usersChange: delta('users', 'usersDays'),
    visitsChange: delta('visits', 'visitsDays'),
    newDevicesChange: delta('newDevices', 'newDevicesDays'),
    installsChange: delta('installs', 'installsDays'),
    impressionsChange: delta('impressions', 'revenueDays', 'revenueFen'),
    ecpmChange: delta('ecpm', 'revenueDays', 'revenueFen'),
    roasComparable: now.fullRoas != null && previous.fullRoas != null && now.days === previous.days,
  }
}
export function review(p, db, filter, data, ledger, releases, previous) {
  const { days, source, version, end } = filter
  previous ??= report(db, p, { ...filter, end: dateBefore(days, end), channel: p.all.join(',') })
  const bills = version || source === 'demo' ? [] : settle(p, db, 'show', undefined, { source, end }).bills
  return p.all.map((c) => {
    const r = releases.find((r) => r.channel === c),
      m = ledger.find((r) => r.channel === c)
    const book = bills
      .filter((b) => b.channel === c)
      .map((b) => {
        const full = b.start >= data.start && b.end <= end
        const known = !!b.receipts.length || b.expectedFen === 0
        const outstanding = known ? Math.max(0, -b.gapFen) : null
        return {
          id: b.id,
          day: b.day,
          start: b.start,
          end: b.end,
          expectedFen: b.expectedFen,
          feeFen: b.feeFen,
          paidFen: known ? b.paidFen : null,
          shortFen: outstanding,
          overFen: known ? Math.max(0, b.gapFen) : null,
          verified: known,
          full,
          age: Math.floor((Date.parse(end) - Date.parse(b.day)) / 86400000),
          receipts: b.receipts,
          deltaFen: b.dailyGapFen,
          status: !full ? '账期不完整' : known ? b.status : '缺到账流水',
        }
      })
    const scoped = book.filter((b) => b.end >= data.start && b.start <= end)
    const carry = book
      .filter(
        (b) =>
          !b.full &&
          (!b.verified ||
            b.shortFen ||
            b.overFen ||
            b.day >= data.start ||
            b.receipts.some((r) => r.day >= data.start)),
      )
      .map((b) => ({
        ...b,
        status: !b.verified ? '缺到账流水' : b.shortFen ? '部分到账' : b.overFen ? '超收' : '已对平',
      }))
    const valid = scoped.filter((b) => b.full).sort((a, b) => a.start.localeCompare(b.start))
    const overlap = valid.some((b, i) => i && b.start <= valid[i - 1].end)
    const usable = overlap ? [] : valid
    const receivables = {
      bills: scoped,
      overlap,
      known: usable.filter((b) => b.verified).length,
      missing: usable.filter((b) => !b.verified).length,
      receivedFen: sum(usable, 'paidFen'),
      shortFen: sum(usable, 'shortFen'),
      unknownFen: sum(
        usable.filter((b) => !b.verified),
        'expectedFen',
      ),
      overFen: sum(usable, 'overFen'),
    }
    const slice = (d) => d.rows.filter((x) => x.channel === c)
    const currentRows = slice(data),
      previousRows = slice(previous)
    const scope = { version, evidence: [...previousRows, ...currentRows] }
    const compare = comparison(
      period(currentRows, days, { ...scope, start: data.start }),
      period(previousRows, days, { ...scope, start: previous.start }),
    )
    const { now, revenueChange, ecpmChange } = compare
    const alerts = []
    function issue(category, level, title, evidence, next, context = {}) {
      alerts.push({ category, level, title, evidence, next, ...context })
    }
    for (const [period, label, p] of [
      ['current', '本期', now],
      ['previous', '前期', compare.previous],
    ]) {
      const explain = (gaps) =>
        gaps
          .slice(0, 3)
          .map((g) => g.note)
          .join('；') + (gaps.length > 3 ? ' 等 ' + gaps.length + ' 处，详见逐日明细' : '')
      const revenue = p.gaps.filter((g) => g.metrics.includes('revenueFen'))
      if (revenue.length)
        issue(
          'data',
          period === 'current' || p.revenueDays ? 1 : 2,
          label + (p.revenueDays ? '广告收入缺报' : '广告收入日报中断'),
          explain(revenue),
          '先核实同步与版本范围，再补报收入及计费展示。已报金额仅供核对，暂停收入环比和完整回收判断',
          { period, metric: 'revenueFen', gaps: revenue },
        )
      const trafficGaps = p.gaps.filter(
        (g) => !g.metrics.includes('revenueFen') && g.metrics.some((k) => k in traffic),
      )
      if (trafficGaps.length)
        issue(
          'data',
          2,
          label + '流量记录不齐',
          explain(trafficGaps),
          '按日期和版本核对平台日报或事件采集，缺失项不作涨跌判断',
          { period, gaps: trafficGaps },
        )
      if (p.unmatchedRevenue.length || p.unmatchedSpend.length) {
        const gaps = p.gaps.filter(
          (g) => g.metrics.includes('spendFen') || (g.metrics.includes('revenueFen') && g.spendFen != null),
        )
        const amounts = [
          p.unmatchedRevenueFen != null ? '未配对广告收入 ' + price(p.unmatchedRevenueFen) : '',
          p.unmatchedSpendFen != null ? '未配对支出 ' + price(p.unmatchedSpendFen) : '',
        ].filter(Boolean)
        issue(
          'money',
          2,
          label + '广告收支维度不齐',
          amounts.join('，') + (gaps.length ? '。' + explain(gaps) : ''),
          '打开成本明细核对日期、版本与收入类型。配对样本不能代表完整回收',
          { period, gaps },
        )
      }
    }
    if (revenueChange !== null && revenueChange <= -20)
      issue(
        'money',
        1,
        '广告收入下降',
        price(compare.previous.revenueFen) + ' → ' + price(now.revenueFen) + '，环比 ' + revenueChange + '%',
        '按计费展示量与 eCPM 拆解，核对漏报与广告位变化',
        { metric: 'revenueFen' },
      )
    if (ecpmChange !== null && ecpmChange <= -20)
      issue('money', 2, 'eCPM 下滑', '较前期 ' + ecpmChange + '%', '核对广告位、平台出价和流量结构', {
        metric: 'ecpm',
      })
    for (const [metric, label] of Object.entries({ ...traffic, impressions: '计费展示' })) {
      const change = compare[metric === 'plays' ? 'playChange' : metric + 'Change']
      if (change == null || change > -20) continue
      const ad = metric === 'impressions'
      issue(
        ad ? 'money' : 'data',
        1,
        label + '下降',
        compare.previous[metric] +
          ' → ' +
          now[metric] +
          '，环比 ' +
          change +
          '%' +
          (ad && ecpmChange != null
            ? '，eCPM ' + (ecpmChange === 0 ? '持平' : '环比 ' + ecpmChange + '%')
            : ''),
        ad
          ? '核对流量来源、广告位和计费转化，再评估投放'
          : '按渠道和版本检查流量来源、统计口径与启动异常，不能据此推断留存或活动效果',
        { metric },
      )
    }
    if (now.fullRoas != null && now.contributionFen < 0)
      issue(
        'money',
        1,
        '可比广告收入低于投放支出',
        '同日同版本 ' +
          now.pairedRows +
          ' 行，广告 ROAS ' +
          now.roas +
          '%' +
          (now.fullRecovery != null
            ? '，含其他收入的已报总回收 ' + now.recovery + '%' + (now.recoveryPartial ? '（仅配对样本）' : '')
            : '，同期其他收入或配对数据未核齐'),
        '分开核对其他收入与投放归因，回收比不能说明利润，不自动调整预算',
        { metric: 'roas' },
      )
    for (const [metric, sample] of [
      ['installs', now.installsCost],
      ['newDevices', now.devicesCost],
    ])
      if (sample.spendFen > 0 && sample.count === 0)
        issue(
          'money',
          1,
          '有支出但' + labels[metric] + '为零',
          '配对支出 ' + price(sample.spendFen) + '，' + labels[metric] + ' 0，单位成本无法计算',
          '先核对投放归因和统计延迟，切勿按零成本加量',
          { metric },
        )
    if (m.matchedGrants != null && (m.matchedGrants !== m.grants || m.matchedGrants !== m.rewards))
      issue(
        'money',
        1,
        '发奖记录不匹配',
        '完播 ' + m.rewards + '，发奖 ' + m.grants + '，匹配 ' + m.matchedGrants,
        '按请求核对回调与发奖状态，不自动补发',
      )
    if (receivables.shortFen > 0)
      issue(
        'money',
        1,
        '已知应收尚未结清',
        price(receivables.shortFen) + ' 有待核对',
        '先查分笔流水与出账日，再确认剩余款项',
      )
    if (receivables.missing)
      issue(
        'money',
        1,
        '缺少到账凭证',
        receivables.missing + ' 张，涉及应收 ' + price(receivables.unknownFen),
        '按账单编号核对凭证，暂不判定是否欠款',
      )
    if (receivables.overFen > 0)
      issue(
        'money',
        1,
        '到账高于应收',
        price(receivables.overFen) + ' 超出应收',
        '核对流水是否重复，单独处理超收',
      )
    if (carry.some((b) => !b.verified || b.shortFen || b.overFen))
      issue(
        'money',
        1,
        '跨期账单仍待核对',
        carry.filter((b) => !b.verified || b.shortFen || b.overFen).length + ' 张未纳入本期完整账款',
        '检查商业化页的跨期账单，按出账与流水日期跟进',
      )
    if (overlap) issue('money', 1, '账期重叠', '已排除受影响渠道的账单', '核对重叠账期后再汇总')
    if (r.assignment?.stale)
      issue('release', 1, '交接包有变化', '交接以来版本、包或工作区已改变', '核对新版本后重新安排交接')
    else if (!r.assignment?.done && r.assignment?.due < day())
      issue(
        'release',
        2,
        '交接日期已过',
        r.assignment.due + ' 到期，待核实进度',
        '检查平台进度，更新交接安排',
      )
    if (usable.some((b) => b.deltaFen))
      issue('money', 2, '账单与日报不一致', '存在非零差额', '检查日表覆盖、费用与平台调整')
    if (r.opsDrift || r.scheduleReview)
      issue(
        'ops',
        1,
        '运营配置待核包',
        r.opsDrift ? '当前生效值与交付快照不同' : '无法确认静态包已包含当前排期',
        '重新生成本地计划，核对新摘要',
      )
    if (r.plan === 'failed' || r.error)
      issue('release', 1, '发行检查失败', r.error || r.issues[0], '检查资源与配置后单独重试')
    else if (['blocked', 'handoff', 'unchecked'].includes(r.plan) || r.listing !== 'local-checked')
      issue('release', 3, '发行待办', r.issues[0] || '尚需人工核对', '打开发行中心查看清单，核对资质及账号')
    const campaigns = calendar(db, c, true).map((w) => ({
      id: w.id,
      from: new Date(w.starts).toISOString(),
      until: new Date(w.ends).toISOString(),
      day: day(w.starts),
      end: day(w.ends - 1),
      announcement: w.note,
      registered: w.registered,
      multiplier: w.multiplier,
      disabled: !!w.disabled,
    }))
    return { channel: c, compare, receivables, alerts, campaigns, carry }
  })
}
export function brief(snapshot) {
  const findings = snapshot.games.flatMap((g) =>
    g.channels.flatMap((c) =>
      c.insight.alerts.map((a) => ({ game: g.id, name: g.name, channel: c.id, label: c.label, ...a })),
    ),
  )
  const rows = snapshot.games.flatMap((g) => g.channels)
  const counts = (field) =>
    Object.fromEntries(
      [...new Set(rows.map(field))].map((k) => [k, rows.filter((c) => field(c) === k).length]),
    )
  const accounts = rows.map((c) => c.insight.receivables)
  const candidates = rows.filter((c) => c.ad !== '禁用')
  const totals = {
    routes: rows.length,
    reporting: {
      eligible: candidates.length,
      complete: candidates.filter(
        (c) => c.insight.compare.now.revenueDays === snapshot.days && !c.insight.compare.now.revenuePartial,
      ).length,
      noRows: candidates.filter((c) => !c.insight.compare.now.revenueDays).length,
    },
    revenuePartial:
      rows.some((c) => c.insight.compare.now.revenuePartial) ||
      candidates.some((c) => !c.insight.compare.now.revenueDays),
    revenueGapRoutes: rows.filter((c) => c.insight.compare.now.revenuePartial).length,
    plans: counts((c) => c.release.plan),
    localReceipts: rows.filter((c) => c.release.sandbox).length,
    revenueFen: sum(
      rows.map((c) => c.insight.compare.now),
      'revenueFen',
    ),
    ...Object.fromEntries(
      ['known', 'missing', 'receivedFen', 'shortFen', 'unknownFen', 'overFen'].map((k) => [
        k,
        sum(accounts, k),
      ]),
    ),
  }
  const ordered = findings.sort((a, b) => a.level - b.level)
  return {
    source: snapshot.source,
    start: snapshot.start,
    end: snapshot.end,
    version: snapshot.version,
    gameCount: snapshot.games.length,
    errors: snapshot.errors,
    totals,
    findings: ordered,
    note: '规则初筛。优先级 1 先核对，2 为数据质量，3 为发行准备。广告收入按已报金额汇总，revenuePartial 为真时仅为已报部分。两期每日有记录且对应指标无已知版本缺口才计算涨跌。配对样本不能代表完整回收。仅有客户端事件不能证明收益。所有建议均未执行。',
  }
}
export function morningQueues(findings) {
  const queues = { publisher: [], ops: [], finance: [] }
  const seen = new Map(Object.keys(queues).map((role) => [role, new Set()]))
  for (const a of findings) {
    const roles =
      a.category === 'release'
        ? ['publisher']
        : a.category === 'money'
          ? ['finance']
          : a.metric === 'revenueFen'
            ? ['ops', 'finance']
            : ['ops']
    for (const role of roles) {
      const key = JSON.stringify([a.game, a.channel])
      if (seen.get(role).has(key)) continue
      seen.get(role).add(key)
      if (queues[role].length < 3)
        queues[role].push({
          game: a.game,
          channel: a.channel,
          level: a.level,
          title: a.title,
          evidence: a.evidence,
          next: a.next,
        })
    }
  }
  return queues
}
