import { dateBefore, day, hash } from './core.mjs'
import { period } from './hub-insights.mjs'
import { importable } from './hub-connect.mjs'
const sum = (rows, k) => rows.reduce((s, r) => s + r[k], 0)
const money = (n) => '¥' + (n / 100).toFixed(2)
const span = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
const rate = (a, b) => (b > 0 ? Math.round((a * 10000) / b) / 100 : null)
const track = { users: '活跃', visits: '访问', newDevices: '新增设备', revenueFen: '广告收入' }
const seq = (end, n) => Array.from({ length: n }, (_, i) => dateBefore(n - 1 - i, end))
const median = (a) => {
  const s = a.slice().sort((x, y) => x - y)
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.floor(s.length / 2)]) / 2
}
const tail = (list, fn) => {
  let n = 0
  for (let i = list.length - 1; i >= 0 && fn(list[i]); i--) n++
  return n
}
const fmt = (k, v) => (k === 'revenueFen' ? money(v) : String(v))
const evidenceKey = (a) => [a.role, a.code, a.topic || ''].join('/')
export const ranking = (a, b) =>
  b.score - a.score ||
  (b.impact || 0) - (a.impact || 0) ||
  (b.wait || 0) - (a.wait || 0) ||
  Number(a.state === 'continuing') - Number(b.state === 'continuing') ||
  a.game.localeCompare(b.game, 'en') ||
  a.channel.localeCompare(b.channel, 'en') ||
  a.id.localeCompare(b.id, 'en')
export function queue(findings) {
  const queues = { publisher: [], ops: [], finance: [] }
  for (const role of Object.keys(queues)) {
    const groups = new Map()
    for (const a of findings.filter((a) => a.role === role).sort(ranking)) {
      const id = a.game + '/' + a.channel
      if (!groups.has(id)) groups.set(id, { ...a, also: [] })
      else groups.get(id).also.push({ title: a.title, evidence: a.evidence, next: a.next })
    }
    queues[role] = [...groups.values()].slice(0, 3)
  }
  return queues
}
function prepare(g, c, end, version) {
  const rows = [...g.previousRows, ...g.rows].filter((r) => r.channel === c.id).map((x) => ({ ...x }))
  const conflicts = []
  let fresh = 0
  const link = c.connection
  const reads = link.stale ? [] : link.reads.filter((r) => r.status === 'read' && r.end === end)
  if (!version || version === 'unknown') {
    for (const item of importable(reads)) {
      if (item.day > end || item.day < dateBefore(13, end)) continue
      const same = rows.filter(
        (r) =>
          r.day === item.day &&
          ['users', 'visits', 'newDevices', 'revenueFen', 'spendFen', 'installs', 'otherFen'].some(
            (k) => r[k] != null,
          ),
      )
      const old = rows.find((r) => r.day === item.day && r.version === 'unknown')
      if (
        same.some((r) => r.version !== 'unknown') ||
        (old && Object.keys(item).some((k) => old[k] != null && old[k] !== item[k]))
      ) {
        conflicts.push(item.day)
        continue
      }
      if (old) Object.assign(old, item)
      else rows.push({ ...item })
      fresh++
    }
  }
  const series = seq(end, 14).map((d) => {
    const entries = rows.filter((r) => r.day === d)
    const p = period(entries, 1, { evidence: rows })
    const miss = (k) => p.gaps.some((g) => g.metrics.includes(k))
    const obj = { day: d, gaps: p.gaps }
    for (const k of Object.keys(track)) obj[k] = miss(k) ? null : p[k]
    if (p.fullRoas != null || (!p.roasPartial && p.pairedRows)) {
      obj.income = p.pairedIncomeFen
      obj.cost = p.pairedSpendFen
      obj.other = entries.filter((r) => r.spendFen != null).every((r) => r.otherFen != null)
        ? p.otherFen
        : null
      obj.diff = obj.income - obj.cost
    }
    obj.reported = entries.some((r) =>
      ['users', 'visits', 'newDevices', 'revenueFen', 'installs', 'spendFen', 'otherFen', 'cohortSize'].some(
        (k) => r[k] != null,
      ),
    )
    obj.unmatched = p.unmatchedSpendFen
    obj.partialPair =
      p.pairedRows && p.roasPartial
        ? '。另有已配对版本广告收入 ' +
          money(p.pairedIncomeFen) +
          '、支出 ' +
          money(p.pairedSpendFen) +
          '，当日整体不计入完整配对日'
        : ''
    obj.spent = p.spendFen
    obj.installs = p.installs
    return obj
  })
  return { c, series, reads, fresh, conflicts }
}
function account(series, emit) {
  const last = series.at(-1),
    recent = series.slice(-7),
    pairs = recent.filter((d) => d.diff != null)
  const income = sum(pairs, 'income'),
    cost = sum(pairs, 'cost'),
    delta = income - cost
  const streak = tail(recent, (d) => d.diff < 0)
  const other = pairs.length && pairs.every((r) => r.other != null) ? sum(pairs, 'other') : null
  const summary = {
    pairedDays: pairs.length,
    days: 7,
    incomeFen: pairs.length ? income : null,
    costFen: pairs.length ? cost : null,
    adDifferenceFen: pairs.length ? delta : null,
    pairedRoas: rate(income, cost),
    fullRoas: pairs.length === 7 ? rate(income, cost) : null,
    reportedRecovery: other == null ? null : rate(income + other, cost),
    streak,
  }
  if (last.spent > 0 && (last.installs === 0 || last.newDevices === 0)) {
    const zero = [last.installs === 0 ? '安装' : '', last.newDevices === 0 ? '新增设备' : '']
      .filter(Boolean)
      .join('和')
    emit(
      'finance',
      'zero',
      97,
      '有投放但' + zero + '为零',
      '当日支出 ' + money(last.spent) + '，' + zero + '为 0',
      '核查归因回传和结算延迟。分母为零，不能据此加量',
      { impact: last.spent },
    )
  }
  const unpaired = recent.filter((d) => d.unmatched > 0)
  if (unpaired.length) {
    const gaps = unpaired.flatMap((d) =>
      d.gaps.filter((g) => g.metrics.includes('revenueFen')).map((g) => g.note + d.partialPair),
    )
    const outstanding = sum(unpaired, 'unmatched')
    emit(
      'finance',
      'unpaired',
      100,
      last.unmatched > 0 ? '投放有支出，收入缺报' : '历史投放仍缺收入',
      gaps.length
        ? gaps.join('，')
        : unpaired.map((d) => d.day).join('、') + ' 未配对支出 ' + money(outstanding),
      '按版本补报收入和计费展示，暂停完整回收比较',
      { impact: outstanding, dates: unpaired.map((d) => d.day) },
    )
  }
  if (delta < 0 || last.diff < 0) {
    const recovery = last.other != null && last.cost > 0 ? rate(last.income + last.other, last.cost) : null
    const today =
      last.cost > 0
        ? '当日广告回收 ' +
          rate(last.income, last.cost) +
          '%，广告减投放 ' +
          money(last.diff) +
          (recovery == null ? '，其他收入未核齐' : '，含其他收入的已报回收 ' + recovery + '%')
        : last.spent === 0
          ? '当日支出为零，不计算单日回收率'
          : '当日未形成可比回收'
    const sample = pairs.length === 7 ? '近 7 天完整配对' : '近 7 天仅配对 ' + pairs.length + '/7 天'
    const ev =
      today +
      '。' +
      sample +
      '，广告回收 ' +
      summary.pairedRoas +
      '%，广告减投放 ' +
      money(delta) +
      (summary.reportedRecovery != null
        ? '，同期含其他收入的已报回收 ' + summary.reportedRecovery + '%'
        : '，同期其他收入未核齐') +
      (streak ? '，连续 ' + streak + ' 天广告收入低于支出' : '')
    const offset = recovery >= 100 && last.diff < 0
    const coveredWeek = summary.reportedRecovery >= 100 && delta < 0
    emit(
      'finance',
      'ad-cost',
      offset || coveredWeek ? 65 : 93,
      offset
        ? '广告未覆盖投放，其他收入补足'
        : last.cost === 0
          ? '当日零支出，近七天配对累计仍有缺口'
          : last.diff == null
            ? '当日回收待核，历史配对仍有缺口'
            : last.diff >= 0
              ? '单日已覆盖，近七天配对累计仍有缺口'
              : '广告收入低于投放支出',
      ev,
      offset
        ? '核实其他收入来源与归因，避免仅按广告回收停投'
        : coveredWeek
          ? (pairs.length === 7 ? '同期' : '已配对样本') +
            '含其他收入已覆盖支出。先核对归因与到账，不宜仅因广告回收停投'
          : '暂缓追加预算。先核对归因、迟报和其他净收入，待七天完整且已报回收覆盖支出后复评。差额不代表利润',
      { impact: Math.max(0, -delta, -(last.diff || 0)), streak },
    )
  }
  return summary
}
function observeTraffic(series, emit, prior, peers) {
  const losses = {}
  for (const [metric, label] of Object.entries(track)) {
    const vals = series.map((d) => d[metric]),
      last = vals.at(-1)
    const first = vals.findIndex((v) => v != null)
    if (first < 0) continue
    const role = metric === 'revenueFen' ? 'finance' : 'ops'
    const missing = series.slice(Math.max(7, first + 1)).filter((d) => d[metric] == null)
    const consecutive = tail(vals, (v) => v == null)
    if (missing.length) {
      const since = missing[0].day
      const fields = missing.flatMap((d) =>
        d.gaps.filter((x) => x.metrics.includes(metric)).map((g) => g.note),
      )
      const split = missing.some((d) => d.gaps.some((x) => x.version != null && x.metrics.includes(metric)))
      const evidence =
        (consecutive
          ? '最近有值 ' + series[13 - consecutive].day + '，连续缺报 ' + consecutive + ' 天'
          : '今日恢复供数，历史仍缺 ' + missing.length + ' 天') +
        ' · ' +
        (fields.length && fields.length === missing.length
          ? fields.join('，')
          : missing.map((d) => d.day).join('、') +
            (fields.length ? ' · ' + fields.slice(0, 3).join('，') : ''))
      const more = { topic: metric, metric, dates: missing.map((d) => d.day), streak: consecutive }
      emit(
        role,
        'gap',
        consecutive ? 98 : 82,
        label + (split ? ' · 分版本缺报' : consecutive ? '连续缺报' : '仍待补报'),
        evidence,
        '从 ' + since + ' 核对版本、同步和原始日报，未返回不能填零',
        more,
      )
      if (role === 'finance') emit('ops', 'gap', 90, label + '缺报', evidence, '检查采集与商业化报表', more)
    }
    if (last == null) continue
    const base = vals.slice(-8, -1).filter((v) => v != null)
    const active = prior?.signals?.find((s) => s.code === 'baseline' && s.metric === metric && s.baseline > 0)
    if (base.length < 3 && !active) continue
    const mid = active?.baseline ?? median(base)
    const standard = metric === 'revenueFen' ? Math.round(mid) : mid
    const down = (v) => v != null && standard > 0 && v <= standard * 0.8
    const dropped = active && down(last) ? active.streak + 1 : tail(vals, down)
    if (!dropped && active) {
      emit(
        role,
        'rebound',
        standard < 10 ? 43 : 91,
        label + '恢复至基准附近',
        fmt(metric, vals.at(-2)) + ' → ' + fmt(metric, last) + '，沿用首次触发基准 ' + fmt(metric, standard),
        '再查一天与来源结构后决定是否结案',
        { topic: metric, metric, impact: last - vals.at(-2) },
      )
    }
    if (dropped) {
      const impact = standard - last
      const note =
        label +
        '基准 ' +
        fmt(metric, standard) +
        ' → ' +
        fmt(metric, last) +
        '，少 ' +
        fmt(metric, impact) +
        '，连续 ' +
        dropped +
        ' 天低于基准至少 20%（' +
        (active ? '沿用首次触发基准' : '前 7 天中位数，' + base.length + ' 天有值') +
        '）'
      losses[metric] = impact
      emit(
        role,
        'baseline',
        impact < 10 ? 52 : metric === 'users' ? 96 : metric === 'revenueFen' ? 81 : 85,
        label + '低于近期基准',
        note,
        standard < 10 && metric !== 'revenueFen'
          ? '样本不足，先积累有值日，不据此调整活动或预算'
          : metric === 'users'
            ? diagnoseTraffic(series, peers) +
              '。活跃恢复到 ' +
              (Math.floor(standard * 0.8) + 1) +
              ' 或更高再复核'
            : metric === 'revenueFen'
              ? '分开核对计费展示和千次展示收入，排除迟报后再判断是否调整广告位'
              : metric === 'newDevices'
                ? '分渠道核对获客入口、归因和投放变动，恢复到基准 80% 以上再复核'
                : '对照活跃和人均访问，核查版本入口及访问上报，恢复至基准 80% 以上再复核',
        { metric, topic: metric, impact, baseline: standard, streak: dropped },
      )
    }
  }
  return losses
}
function priorValue(series, k) {
  const values = series
    .slice(-8, -1)
    .map((x) => x[k])
    .filter((x) => x != null)
  return values.length >= 3 ? median(values) : null
}
function relative(series, k, base = priorValue(series, k)) {
  const now = series.at(-1)[k]
  return base > 0 && now != null ? now / base : null
}
function rising(series, anchor) {
  const ratio = relative(series, 'users', anchor?.value)
  const now = series.at(-1)
  return ratio != null && ratio >= 1.25 && now.users / ratio >= 30 && now.users - now.users / ratio >= 30
}
function diagnoseTraffic(series, peers) {
  const newRate = relative(series, 'newDevices'),
    visits = relative(series, 'visits')
  const others = peers
    .filter((x) => x.series.at(-1).users != null && x.series.at(-1).users >= 30)
    .map((x) => relative(x.series, 'users', x.reference?.value))
    .filter((x) => x != null)
  const context = others.length
    ? others.every((x) => x <= 0.8)
      ? '同游戏其他可比渠道也下跌，先核对共用服务和全渠道活动。'
      : others.every((x) => x > 0.8)
        ? '其他可比渠道未同步大跌，先定位本渠道。'
        : ''
    : ''
  if (newRate != null && newRate <= 0.8 && visits != null && visits <= 0.8)
    return context + '活跃、访问和新增同步下降，先核查入口曝光、可玩状态与统计链路，再查获客投放'
  if (newRate != null && newRate >= 0.95 && newRate <= 1.05)
    return context + '新增持平，优先查回访玩家、版本更新和活动触达'
  if (visits == null && newRate == null)
    return context + '目前只有活跃可比，先补访问与新增，暂不推断获客或留存原因'
  return context + '对照流量入口和版本切换，再拆新增与回访'
}
function growth(series, peers, emit, reference) {
  const now = series.at(-1),
    ratio = relative(series, 'users', reference?.value)
  if (!rising(series, reference)) return
  const more = peers.filter((p) => rising(p.series, p.reference) && !p.recovering)
  const newRate = relative(series, 'newDevices', reference ? (reference.newBase ?? null) : undefined)
  const info =
    newRate == null
      ? '新增不可比'
      : newRate <= 1.05 && newRate >= 0.95
        ? '新增持平'
        : '新增变化 ' + Math.round((newRate - 1) * 100) + '%'
  emit(
    'ops',
    'growth',
    55,
    more.length ? '多渠道活跃同步上升' : '活跃增长待验证',
    '活跃 ' +
      now.users +
      '，较' +
      (reference ? '首次波动前基准' : '前七天有值日中位数') +
      '增加 ' +
      Math.round((ratio - 1) * 100) +
      '%，' +
      info +
      (more.length ? '，同期上升渠道含 ' + more.map((x) => x.c.label).join('、') : ''),
    '先核对回访、活动触达和次日留存，排除重复上报。不能直接归因或据此扩大投放',
    { baseline: Math.round((now.users / ratio) * 100) / 100 },
  )
}
function approvals(g, c, asOf, emit) {
  const log = c.connection.log.filter((r) => day(Date.parse(r.at)) <= asOf)
  const local = log.find((r) => r.version === g.version)
  // A newer submission can supersede a rejection. It never proves that an
  // offline build was restored. A replacement must have a live receipt.
  const newer = (v, base) => {
    const a = v.split('.').map(Number),
      b = base.split('.').map(Number)
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
    return false
  }
  const candidate = log.find(
    (r) => newer(r.version, g.version) && (!local || Date.parse(r.at) > Date.parse(local.at)),
  )
  const here = candidate || local
  const seen = new Set(),
    latest = log.filter((r) => {
      if (seen.has(r.version)) return false
      seen.add(r.version)
      return true
    })
  const live = latest.find((r) => r.status === 'live')
  const a = c.release.assignment
  if (a && !a.done) {
    const days = span(a.due, asOf)
    if (days >= -1)
      emit(
        'publisher',
        'handoff',
        days > 0 ? 83 : 60,
        days > 0 ? '交接逾期' : days === 0 ? '交接今日到期' : '交接明日到期',
        a.owner + ' · ' + a.due + (days > 0 ? '，逾期 ' + days + ' 天' : ''),
        '核实是否已交付，更新负责人或回填本机交接',
        { topic: g.version },
      )
  }
  if (!here && !live) return
  if (candidate && local?.status === 'offline' && (!live || Date.parse(live.at) <= Date.parse(local.at))) {
    emit(
      'publisher',
      'offline',
      110,
      '当前版本登记下线，待核实在营状态',
      'v' + local.version + ' #' + local.ref + ' 下线。新版 v' + candidate.version + ' 尚无更新的在营凭证',
      '立即核查可玩版本及恢复进度，提审不代表已恢复',
      { topic: local.version + '/' + hash(local.ref).slice(0, 14) },
    )
  }
  const note = here
    ? '登记 v' +
      here.version +
      ' · ' +
      day(Date.parse(here.at)) +
      ' · ' +
      (here.note || here.status) +
      ' #' +
      here.ref
    : ''
  const topic = here ? here.version + '/' + hash(here.ref || here.at).slice(0, 14) : g.version
  if (here?.status === 'offline' && (!live || Date.parse(live.at) < Date.parse(here.at))) {
    emit(
      'publisher',
      'offline',
      110,
      '当前版本登记下线，待核实在营状态',
      note + (live ? '。仅有更早的 v' + live.version + ' 在营记录，未证实回滚' : ''),
      '立即核实平台可玩版本及下线原因，确认影响范围后安排恢复',
      { topic },
    )
  } else if (here?.status === 'rejected')
    emit('publisher', 'reject', 105, '本版有驳回记录', note, '核对驳回原因、责任人和修正期限', { topic })
  else if (here?.status === 'approved')
    emit(
      'publisher',
      'approved',
      91,
      '审核通过，待核上线',
      note + '，已等 ' + span(day(Date.parse(here.at)), asOf) + ' 天',
      '确认发布窗口和在营回执，不能以过审代替上线',
      { topic, wait: span(day(Date.parse(here.at)), asOf) },
    )
  else if (here?.status === 'revised')
    emit('publisher', 'revised', 86, '已修改，待核重新提交', note, '确认提交状态并补登记最新回执', {
      topic,
    })
  else if (['submitted', 'reviewing'].includes(here?.status)) {
    const own = log.filter((r) => r.version === here.version)
    const first = here.status === 'reviewing' && own[1]?.status === 'submitted' ? own[1] : here
    const wait = span(day(Date.parse(first.at)), asOf)
    emit(
      'publisher',
      'review',
      wait >= 2 ? 88 : 48,
      wait >= 2 ? '审核持续两天以上' : '已提交，待审核结果',
      note +
        '，本轮自 ' +
        day(Date.parse(first.at)) +
        ' 起，已 ' +
        wait +
        ' 天' +
        (live ? '，另有 v' + live.version + ' 在营登记' : ''),
      '核实平台最新状态。两天为本机提醒阈值，非平台承诺',
      { topic: here.version + '/' + hash(first.ref + '|' + first.at).slice(0, 14), wait },
    )
  }
  if (live && live.version !== g.version && (!local || Date.parse(live.at) > Date.parse(local.at))) {
    emit(
      'publisher',
      'version',
      94,
      '在营记录与本地版本不同',
      '较新在营回执 v' +
        live.version +
        ' #' +
        live.ref +
        ' · 本地 v' +
        g.version +
        (local?.status === 'offline' ? '，本地版本已登记下线' : ''),
      '核对工程版本和平台在营包，避免误判停服或覆盖新版本',
      { topic: live.version },
    )
  }
  return {
    current: here && {
      version: here.version,
      ref: here.ref,
      status: here.status,
      day: day(Date.parse(here.at)),
    },
    live: live && { version: live.version, ref: live.ref, day: day(Date.parse(live.at)) },
  }
}
export function analyzeGame(g, { end, version, asOf, source, prior }) {
  const contexts = g.channels.map((c) => {
    const prev = prior?.get(c.id)
    return {
      ...prepare(g, c, end, version),
      reference: prev?.anchor?.until >= end ? prev.anchor : null,
      recovering: prev?.signals?.some((s) => s.code === 'baseline' && s.metric === 'users'),
    }
  })
  return contexts.map(({ c, series, reads, fresh, conflicts }) => {
    const signals = []
    const emit = (role, code, score, title, evidence, next, more = {}) => {
      const a = {
        game: g.id,
        name: g.name,
        channel: c.id,
        label: c.label,
        role,
        code,
        score,
        category: { publisher: 'release', ops: 'data', finance: 'money' }[role],
        level: score >= 80 ? 1 : score >= 40 ? 2 : 3,
        title,
        evidence,
        next,
        ...more,
      }
      a.id = hash(JSON.stringify([source, g.id, c.id, evidenceKey(a)])).slice(0, 24)
      signals.push(a)
    }
    const release = approvals(g, c, asOf, emit)
    const peers = contexts.filter((p) => p.c.id !== c.id)
    const previous = prior?.get(c.id)
    observeTraffic(series, emit, previous, peers)
    const down = signals.find((s) => s.code === 'baseline' && s.metric === 'users')
    const anchor = previous?.anchor
    // Keep a trough from lowering the denominator on the first days back.
    const newBase = priorValue(series, 'newDevices')
    let reference = down
      ? {
          value: down.baseline,
          newBase: down.streak > 1 && anchor ? anchor.newBase : newBase,
          until: dateBefore(-7, end),
        }
      : anchor?.until >= end
        ? anchor
        : null
    if (!signals.some((s) => ['rebound', 'baseline'].includes(s.code) && s.metric === 'users'))
      growth(series, peers, emit, reference)
    const rise = signals.find((s) => s.code === 'growth')
    if (rise && !reference) reference = { value: rise.baseline, newBase, until: dateBefore(-6, end) }
    if (fresh >= 7) {
      const recent = series.slice(-7)
      const n = sum(recent, 'users')
      if (recent.every((v) => v.users != null) && n < 30)
        emit(
          'ops',
          'small',
          32,
          '活跃样本偏少',
          '近七天合计 ' + n + ' 个活跃设备日或人日，不能当作跨日独立玩家',
          '先核对商店入口与真实启动，补足样本后再评估投放和留存',
        )
    }
    const advertising = account(series, emit)
    const balances = []
    const books = new Map([...c.insight.receivables.bills, ...c.insight.carry].map((b) => [b.id, b]))
    for (const bill of books.values()) {
      const { expectedFen, paidFen, shortFen, overFen, verified } = bill
      balances.push({
        topic: hash(bill.id).slice(0, 14),
        expectedFen,
        paidFen,
        shortFen,
        overFen,
        verified,
      })
      if (verified && !shortFen && !overFen) continue
      const status = !verified
        ? '缺到账凭证'
        : shortFen
          ? '尚差 ' + money(shortFen)
          : '超收 ' + money(overFen)
      emit(
        'finance',
        'bill',
        102,
        '账款待核 · ' + status,
        '出账 ' +
          bill.day +
          '，净应收 ' +
          money(expectedFen) +
          (verified ? '，已收 ' + money(paidFen) : '，缺流水不能判欠款') +
          '，' +
          status,
        '核实分笔凭证，跨账单和游戏不得相抵',
        { topic: hash(bill.id).slice(0, 14), impact: shortFen || overFen || expectedFen },
      )
    }
    if (conflicts.length)
      emit(
        'ops',
        'conflict',
        103,
        '渠道读数和本机账本待对齐',
        conflicts.join('、'),
        '核对维度和修订，未覆盖本机账本',
      )
    if (c.connection.stale || ['partial', 'failed'].includes(c.connection.state)) {
      const unpublished = c.id === 'toutiao' && !c.connection.stale &&
        /小游戏尚未发布/.test(c.connection.failedReason || '')
      emit(
        'ops',
        'connector',
        101,
        unpublished ? '抖音未发布，行为数据暂不可用' : '渠道核验未更新',
        c.connection.failedReason ||
          (c.connection.stale
            ? '上次读取已超过 24 小时'
            : c.connection.reads
                .filter((r) => r.status !== 'read')
                .map((r) => r.name)
                .join('、')),
        unpublished
          ? '首次发布后再查打开次数和活跃用户。已返回的广告日报单独保留，缺失的行为数据不按零计算'
          : c.id === 'toutiao' && /授权|令牌/.test(c.connection.failedReason || '')
          ? '先用 lightfold hub dy-auth status 核对报表授权，恢复后重跑值班。未将缺报记为零'
          : '复核凭据与报表日期，旧缓存未加到当日样本',
      )
    }
    for (const a of c.insight.alerts) {
      if (
        a.title === '本版有驳回记录' ||
        a.title === '交接日期已过' ||
        a.title.includes('跨期账单') ||
        a.title.includes('应收尚未') ||
        a.title.includes('高于应收') ||
        a.title.includes('缺少到账') ||
        a.title.includes('可比广告') ||
        a.title.includes('有支出但')
      )
        continue
      const role = a.category === 'money' ? 'finance' : a.category === 'release' ? 'publisher' : 'ops'
      if (
        a.level === 3 ||
        (a.period && a.gaps) ||
        (a.metric && a.title.includes('下降') && a.metric in track)
      )
        continue
      const score =
        a.title === '运营配置待核包'
          ? 28
          : a.title.includes('发奖') || a.title.includes('含失败信息')
            ? 106
            : a.title.includes('广告条件')
              ? 88
              : a.level === 1
                ? 64
                : 32
      const prev = c.insight.compare.previous,
        now = c.insight.compare.now
      const impact = a.metric ? Math.max(0, (prev[a.metric] || 0) - (now[a.metric] || 0)) : 0
      emit(role, 'check', score, a.title, a.evidence, a.next, { topic: a.title, impact })
    }
    const retention = retentionFor(g, c, end, reads)
    if (retention.missing.length)
      emit(
        'ops',
        'cohort',
        68,
        '已成熟分群仍缺数据',
        retention.missing.join('，'),
        '先核对首日、人数和回访窗口，只比较覆盖相同的群组',
      )
    const activities = activityFor(c, series, contexts, end, emit)
    return {
      game: g.id,
      name: g.name,
      channel: c.id,
      label: c.label,
      signals,
      balances,
      advertising,
      retention,
      activities,
      release,
      anchor: reference,
      reported: series.at(-1).reported,
      platformSummary: Object.fromEntries(
        reads.flatMap((r) => {
          if (r.key === 'versions')
            return [
              ['versionCount', r.value.total],
              ['releasedInList', r.value.list.filter((x) => x.release === true).length],
            ]
          if (r.key === 'listing') return [['listedVersion', r.value.version]]
          if (r.key === 'status')
            return [
              ['stage', r.value.stage],
              ['publish', r.value.publish],
            ]
          if (r.key === 'service') return [['adEligible', !r.value.issues?.length]]
          const today = r.value?.rows?.find((x) => x.day === end)
          return today ? Object.entries(today).filter(([key]) => ['storePv', 'iapNet'].includes(key)) : []
        }),
      ),
      observedDays: fresh,
      conflicts,
      today: Object.fromEntries(Object.keys(track).map((k) => [k, series.at(-1)[k]])),
      platform: reads.map((r) => ({ key: r.key, days: r.value?.rows?.length })),
      coverage: series.slice(-7).map((d) => ({
        day: d.day,
        users: d.users,
        visits: d.visits,
        newDevices: d.newDevices,
        revenueFen: d.revenueFen,
        paired: d.diff != null,
      })),
    }
  })
}
function retentionFor(g, c, end, reads) {
  const samples = [...g.previousRows, ...g.rows].filter(
    (r) => r.channel === c.id && r.cohortSize > 0 && r.day <= end,
  )
  const result = { cohorts: [], platform: [], events: [], missing: [] }
  for (const n of [1, 3, 7]) {
    const eligible = samples.filter((r) => span(r.day, end) >= n)
    const measured = eligible.filter((r) => r['returnedD' + n] != null)
    const base = sum(measured, 'cohortSize'),
      returned = sum(measured, 'returnedD' + n)
    if (eligible.length > measured.length)
      result.missing.push(
        'D' +
          n +
          ' 缺 ' +
          (eligible.length - measured.length) +
          ' 组，共 ' +
          (sum(eligible, 'cohortSize') - base) +
          ' 台',
      )
    result.cohorts.push({
      n,
      eligibleDevices: sum(eligible, 'cohortSize'),
      eligible: eligible.length,
      measured: measured.length,
      devices: base,
      returned,
      rate: rate(returned, base),
    })
  }
  const aged = samples.filter((r) => span(r.day, end) >= 7 && r.cohortNetD7Fen != null)
  result.observedD7Devices = sum(aged, 'cohortSize')
  result.eligibleD7Devices = result.cohorts[2].eligibleDevices
  if (result.observedD7Devices && result.eligibleD7Devices > result.observedD7Devices)
    result.missing.push('D7 净额只覆盖 ' + result.observedD7Devices + '/' + result.eligibleD7Devices + ' 台')
  result.observedD7PerDeviceFen = aged.length
    ? Math.round(sum(aged, 'cohortNetD7Fen') / sum(aged, 'cohortSize'))
    : null
  result.platform = (reads.find((r) => r.key === 'retention')?.value.rows || [])
    .filter((r) => r.day <= end)
    .slice(-14)
  result.events = g.cohorts
    .filter((r) => r.channel === c.id && r.day < end)
    .map((r) => ({ ...r, d1: rate(r.returned, r.newDevices) }))
  return result
}
function activityFor(c, series, contexts, end, emit) {
  const compare = (rows, before, after) => {
    const total = (ds) => {
      const selected = rows.filter((r) => ds.includes(r.day) && r.users != null)
      return selected.length === ds.length ? sum(selected, 'users') : null
    }
    const a = total(before),
      b = total(after)
    return a > 0 && b != null ? rate(b - a, a) : null
  }
  const result = []
  for (const x of c.insight.campaigns.filter(
    (x) => !x.disabled && x.day <= end && x.end >= dateBefore(6, end),
  )) {
    const until = x.end < end ? x.end : end
    const n = span(x.day, until) + 1
    if (n < 1 || n > 7) continue
    const after = seq(until, n),
      before = seq(dateBefore(1, x.day), n)
    const change = compare(series, before, after)
    const peers = contexts
      .filter(
        (y) =>
          y.c.id !== c.id &&
          !y.c.insight.campaigns.some((z) => !z.disabled && z.end >= before[0] && z.day <= until),
      )
      .map((y) => ({ channel: y.c.id, label: y.c.label, change: compare(y.series, before, after) }))
      .filter((y) => y.change != null)
    const late = x.registered ? Date.parse(x.registered) > Date.parse(x.from) : null
    const note =
      (late ? '开始后补录。' : late === null ? '录入时点未知。' : '') +
      '活动 ' +
      x.day +
      ' 至 ' +
      until +
      ' 对照前 ' +
      n +
      ' 日，活跃变化 ' +
      (change == null ? '不可比' : change + '%') +
      '，' +
      (peers.length ? peers.map((y) => y.label + ' ' + y.change + '%').join('、') : '缺同期参照')
    result.push({ from: x.day, until, change, peers, late, note })
    emit(
      'ops',
      'activity',
      change == null ? 37 : 78,
      '活动同期对照 · 不能归因',
      note,
      '同游戏其他渠道仅供参照，先补实际触达和对照组，再评估是否扩大活动',
      { topic: String(x.id) },
    )
  }
  return result
}
