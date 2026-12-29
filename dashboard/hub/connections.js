const approvalNames = {
  submitted: '已提交',
  reviewing: '审核中',
  approved: '已通过',
  rejected: '被驳回',
  revised: '已修改',
  live: '在营',
  offline: '已下线',
}
const linkStates = {
  read: '已读',
  partial: '部分可读',
  failed: '未读到',
  ready: '待核验',
  missing: '缺配置',
  manual: '人工核对',
}
let queueScope = ''
function tickCN(offset = 0) {
  return new Date(Date.now() + 28800000 + offset * 86400000).toISOString().slice(0, 10)
}
function quickBrief(cs) {
  const reports = cs.filter((x) => x.ad !== '禁用')
  const present = reports.filter(
    (x) => x.insight.compare.now.revenueDays === data.days && !x.insight.compare.now.revenuePartial,
  )
  const open = group().flatMap((g) =>
    g.tasks.filter((t) => t.status !== 'done' && (!channel || t.channel === channel)),
  )
  const blockers = cs.filter((x) => x.connection.current?.status === 'rejected')
  const bad = cs.filter((x) => x.insight.alerts.some((a) => a.level === 1))
  const known = cs.filter((x) => x.connection.ready && x.connection.state === 'read' && !x.connection.stale)
  const btns = [
    [6, '优先核对', bad.length + ' 组'],
    [2, '收入日报齐备', present.length + ' / ' + reports.length],
    [7, '当前版本驳回', blockers.length + ' 组'],
    [7, '渠道全项可读', data.source === 'live' ? known.length + ' / ' + cs.length : '演练隔离'],
    [
      8,
      '未结跟进',
      local ? open.length + ' 项 · 逾期 ' + open.filter((t) => t.due < tickCN()).length : '仅本机可见',
    ],
  ]
  return (
    '<div class="morning">' +
    btns
      .map(
        ([n, txt, value]) =>
          '<button data-do="' +
          (txt === '当前版本驳回' ? 'reject-card' : txt === '未结跟进' && local ? 'task-pending' : 'nav') +
          '" data-v="' +
          n +
          '"><small>' +
          txt +
          ' ↗</small><strong>' +
          esc(value) +
          '</strong></button>',
      )
      .join('') +
    '</div>'
  )
}
function reviewLabel(rec) {
  return rec
    ? badge(
        'v' + rec.version + ' ' + approvalNames[rec.status],
        rec.status === 'rejected' ? 'bad' : rec.status === 'live' ? 'ok' : 'info',
      ) +
        '<br><small>' +
        date(rec.at) +
        '</small>' +
        (rec.note ? '<span class="wrap">' + esc(rec.note) + '</span>' : '')
    : '—'
}
function connectionSummary(x) {
  const l = x.connection
  const first = l.reads.find((r) => r.key === 'versions' || r.key === 'status' || r.key === 'listing')
  if (!first?.value) return '未验证'
  const v = first.value
  if (first.key === 'listing')
    return (
      esc('平台版本 ' + (v.version || '—') + ' · 更新版本 ' + (v.upgradeVersion || '—')) +
      (first.status === 'read' ? '' : ' · 上次成功')
    )
  const result =
    first.key === 'versions'
      ? 'H5 列表 ' +
        v.list.length +
        ' 条，发布标记 ' +
        v.list.filter((i) => i.release === true).length +
        ' 条'
      : [v.stage, v.publish, v.failed ? '含失败信息' : ''].filter(Boolean).join(' · ')
  return esc(result) + (first.status !== 'read' ? ' · 上次成功' : '')
}
function visibleLink(x, scope = queueScope) {
  const l = x.connection
  return (
    !scope ||
    (scope === 'expiry' && ['expired', 'soon'].includes(l.expiry)) ||
    (scope === 'gaps' && l.account.gaps > 0) ||
    (scope === 'diff' && l.account.ledger.diffs.length > 0) ||
    (scope === 'reject' && l.current?.status === 'rejected') ||
    (scope === 'pending' && ['submitted', 'reviewing'].includes(l.current?.status)) ||
    (scope === 'missing' && (!l.ready || l.state === 'failed')) ||
    (scope === 'unknown' && !l.current) ||
    (scope === 'ready' && l.ready) ||
    (scope === 'stale' && (l.stale || l.state === 'partial')) ||
    (scope === 'late' &&
      x.release.assignment &&
      !x.release.assignment.done &&
      x.release.assignment.due < tickCN())
  )
}
const accountGuides = {
  wechat: [
    '微信小游戏',
    '访问与留存 · 广告曝光与收入',
    '在管理 → 开发管理核对小游戏 AppID，使用该应用服务端已有的接口调用凭据。网页登录不能代替服务端授权。清单的 reportTool 填 wxstats 可单独读取访问与留存，填 wxgame 可同时核对流量主广告。留空时仅核验广告。尚未确认归属的读数仅作预览。',
  ],
  toutiao: [
    '抖音小游戏',
    '授权游戏 · 广告分成与行为',
    '用 dymg 核对当前账号的授权游戏，再读广告和行为。只提供 OpenAPI 令牌时可读广告报表，仍需独立核实归属。',
  ],
  bilibili: [
    'B 站 Toy',
    '本人作品 · 访问与访客',
    '使用已登录的官方 Toy 工具并填写作品编号。先核对本人作品列表，查询后复核账号。公开广场独立统计。',
  ],
  taptap: [
    'TapTap',
    '应用标识 · 版本、广告与留存',
    '在项目中填写 devId 和 appId，使用已有开发者授权。广告开通条件与广告收入分开核对。',
  ],
}
function channelCards(cs, live) {
  const cards = Object.entries(accountGuides)
    .map(([id, [title, description]]) => {
      const group = cs.filter((x) => x.id === id).map((x) => x.connection)
      if (!group.length) return ''
      const ready = group.filter((l) => l.ready).length,
        verified = group.filter((l) => l.account.targetVerified).length
      const full = group.filter((l) => l.account.verified).length
      const alerts = group.filter((l) => ['expired', 'soon'].includes(l.expiry)).length
      const info = alerts
        ? alerts + ' 组授权需更新'
        : !ready
          ? '等待配置'
          : !live
            ? '未联网核验'
            : full === group.length
              ? '数据齐备'
              : group.some((l) => l.account.gaps)
                ? '日报有缺项'
                : group.some((l) => l.account.ledger.diffs.length)
                  ? '有账本差异'
                  : verified
                    ? '已核实部分目标'
                    : '待核验'
      return (
        '<article data-account="' +
        id +
        '"><div><b>' +
        title +
        '</b>' +
        badge(info, alerts ? 'warn' : full === group.length ? 'ok' : 'info') +
        '</div><small>' +
        description +
        '</small><p><strong>' +
        (live ? verified : ready) +
        '</strong> / ' +
        group.length +
        ' ' +
        (live ? '目标已核实' : '配置就绪') +
        '</p><div>' +
        btn('account-guide', '接入步骤', 'link', id) +
        btn('account-focus', '查看游戏 ↘', 'link', id) +
        '</div></article>'
      )
    })
    .join('')
  return cards ? '<section class="accountCards">' + cards + '</section>' : ''
}
function accountGuide(id) {
  const [title, description, how] = accountGuides[id]
  const selected = lines().filter((x) => x.id === id)
  modal(
    title + ' · 只读接入',
    '<p>' +
      description +
      '</p><p>' +
      how +
      '</p>' +
      (id === 'taptap'
        ? ''
        : '<h3>准备本机清单</h3><p>在包含 games 目录的终端执行下列命令。清单放在全部工程外，只在本机填写，不要发送给他人。</p><pre class="accountCmd">lightfold hub accounts ./games --to ' +
          id +
          ' --out "$HOME/lightfold-' +
          id +
          '.json"\nexport H5PORT_REPORT_KEYS="$HOME/lightfold-' +
          id +
          '.json"</pre><p>若你已有清单，直接指定其路径。在同一终端重启工作台，环境变量生效后可继续使用。多渠道共用一份清单。配置详见 docs/accounts.md。</p>') +
      '<h3>核验目标和日报</h3><pre class="accountCmd">lightfold hub accounts ./games --to ' +
      id +
      ' --pull --days ' + (id === 'toutiao' ? '14' : '7') +
      '</pre><p>选择正式记录，在渠道台账查看结果。缺失日期和零值分别显示，读取不会自动记账。</p>' +
      table(
        ['当前项目', '配置', '核验依据'],
        selected.map((x) => [
          esc(x.g.name),
          esc(x.connection.ready ? '就绪' : x.connection.reason),
          esc(x.connection.account.proof),
        ]),
      ),
  )
}
function accountDetail(l, labels = metricLabels) {
  const a = l.account
  if (!l.capabilities.length) return ''
  const bills = a.ledger
  const render = (t, n) => (t === 'revenueFen' ? yuan(n) : fmt(n))
  return (
    '<h3 class="section">账号和数据核验</h3><p>' +
    badge(a.label, a.verified ? 'ok' : 'warn') +
    ' ' +
    esc(a.proof) +
    ' · ' +
    esc(a.next) +
    '</p>' +
    (l.expiresAt
      ? '<p>令牌声明到期时间 ' + date(l.expiresAt) + ' 北京时间</p>'
      : l.expiry === 'unknown' && l.bound
        ? '<p>未提供令牌到期时间</p>'
        : '') +
    (a.checks.length
      ? table(
          ['指标', '有值 / 应报天数', '明确为零', '缺失日期'],
          a.checks.map((t) => [
            esc(labels[t.metric] || t.metric),
            t.present +
              ' / ' +
              t.expected +
              (t.noCohort?.length ? ' · 无新增样本 ' + t.noCohort.length + ' 天' : ''),
            t.zeros + ' 天',
            '<span class="wrap">' + esc(t.missing.join('、') || '—') + '</span>',
          ]),
        ) +
        '<p class="hint">与正式账本逐项核对　相同 ' +
        bills.matched +
        ' · 尚未入账 ' +
        bills.unrecorded +
        ' · 版本口径不同 ' +
        bills.split +
        ' · 有差异 ' +
        bills.diffs.length +
        '。仅比较同日、同渠道、全版本的可入账指标。</p>'
      : '') +
    (bills.diffs.length
      ? table(
          ['日期', '指标', '平台', '账本', '平台减账本'],
          bills.diffs.map((t) => [
            esc(t.day),
            esc(labels[t.metric] || t.metric),
            render(t.metric, t.platform),
            render(t.metric, t.ledger),
            render(t.metric, t.delta),
          ]),
        )
      : '')
  )
}
function wxEnabled(x) {
  return x.id === 'wechat' && x.connection.capabilities?.includes('每日访问与新用户')
}
const wxTrendFields = { users: '日活人数', newUsers: '新用户数', opens: '打开次数', visits: '访问次数' }
const wxGameTrend = { users: '日活人数', gameVisits: '访问次数', registrations: '注册用户数' }
const wxRetainFields = { d1: '新增 D1', d3: '新增 D3', d7: '新增 D7' }
const wxGameRetain = { regNextRaw: '注册次日留存原值', regSevenRaw: '注册七日留存原值' }
function wxGameRead(r) {
  // An empty response may carry the last successful value from a different API.
  const api = r?.api || (r?.status === 'read' && r.valueSource === 'current' && r.value?.api)
  return api === 'getGameAnalysisData' && (r.key === 'wxTrend' || r.key === 'wxRetain')
}
function wxRaw(n) {
  return Number.isFinite(n) ? String(n) : '—'
}
function wxMetricNote(reads) {
  const trend = reads.find((r) => r.key === 'wxTrend')
  const retain = reads.find((r) => r.key === 'wxRetain')
  const visits = wxGameRead(trend)
    ? '日活人数按天去重，注册用户数按首次登录统计。小游戏访问次数仅供核对。'
    : '日活人数按天去重，打开和访问次数均不能推算开局次数。'
  const retention = wxGameRead(retain)
    ? '注册留存按微信统计日展示原值，不换算为百分比。'
    : '新增留存按新用户首次访问日期统计。'
  return (trend || !wxGameRead(retain) ? visits : '') + (retain || !wxGameRead(trend) ? retention : '')
}
function batchExpired(l) {
  const age = (local ? Date.now() : Date.parse(data.at)) - Date.parse(l.at)
  return (
    l.stale ||
    l.account.stale ||
    l.account.status === 'stale' ||
    !Number.isFinite(age) ||
    age < -60000 ||
    age > 86400000
  )
}
function currentRows(r) {
  return r.status === 'read' &&
    r.valueSource === 'current' &&
    (!r.successAt || r.successAt === r.at) &&
    Array.isArray(r.value?.rows) &&
    r.value.rows.length <= 90
}
// The query window is distinct from successStart / successEnd, which may have gaps.
function wxBatch(l) {
  if (
    data.source !== 'live' ||
    !l.ready ||
    !l.at ||
    batchExpired(l) ||
    l.profileChanged ||
    l.account.status === 'changed' ||
    l.reads.some((r) => r.profileChanged || r.failure?.code === 'WX_APP_MISMATCH')
  )
    return []
  return l.reads.filter(
    (r) =>
      ['wxTrend', 'wxRetain', 'ads'].includes(r.key) &&
      r.at === l.at &&
      !r.stale &&
      r.from <= data.start &&
      r.end >= data.end &&
      ((r.status === 'empty' && wxGameRead(r)) || currentRows(r)),
  )
}
function reportDays() {
  return Array.from({ length: data.days }, (_, i) => ({
    day: new Date(Date.parse(data.start) + i * 86400000).toISOString().slice(0, 10),
  }))
}
function wxDays(reads) {
  const rows = reportDays()
  const byDay = new Map(rows.map((row) => [row.day, row]))
  for (const r of reads) {
    if (r.status !== 'read') continue
    const game = wxGameRead(r)
    const fields =
      r.key === 'ads'
        ? ['impressions', 'revenueFen']
        : r.key === 'wxTrend'
          ? Object.keys(game ? wxGameTrend : wxTrendFields)
          : Object.keys(game ? wxGameRetain : wxRetainFields)
    for (const src of r.value.rows) {
      const row = byDay.get(src.day)
      if (!row) continue
      for (const k of fields) {
        const n = src[k]
        if (!Number.isFinite(n) || n < 0) continue
        if (r.key === 'wxRetain') {
          const elapsed = (Date.parse(data.end) - Date.parse(row.day)) / 86400000
          if (n > 100 || (!game && elapsed < Number(k.slice(1)))) continue
        } else if (!Number.isSafeInteger(n)) continue
        row[k] = n
      }
    }
  }
  return rows
}
function dailyBars(rows, field, title) {
  const label = field === 'revenueFen' ? yuan : fmt
  const values = rows.map((r) => r[field]).filter(Number.isFinite)
  if (!values.length) return ''
  const max = Math.max(...values)
  const bars = rows.map((row) => {
    const n = row[field]
    const tip = row.day + '　' + title + ' ' + (n == null ? '缺报' : label(n))
    const mark =
      n == null
        ? '<i>—</i>'
        : n === 0
          ? '<b class="wxZero"></b>'
          : '<b style="height:' + ((n / max) * 100).toFixed(2) + '%"></b>'
    return '<span title="' + esc(tip) + '">' + mark + '</span>'
  })
  return (
    '<figure class="wxBars ' +
    field +
    '"><figcaption><b>' +
    title +
    '</b><small>最高 ' +
    label(max) +
    ' · 有值 ' +
    values.length +
    ' / ' +
    rows.length +
    ' 天</small></figcaption>' +
    '<div aria-hidden="true">' +
    bars.join('') +
    '</div><small>' +
    rows[0].day.slice(5) +
    (rows.length > 1 ? '<span>' + rows.at(-1).day.slice(5) + '</span>' : '') +
    '</small></figure>'
  )
}
function wxCoverage(reads, rows, hasData) {
  const states = {
    empty: badge('缺数值', 'info'),
    omitted: badge('空列表'),
    pending: badge('未就绪', 'warn'),
    value: badge('有值', 'ok'),
  }
  const days = new Map(rows.map((row) => [row.day, { row, cells: new Map() }]))
  const fields = { ...wxGameTrend, ...wxGameRetain }
  const seen = new Set()
  for (const r of reads) {
    if (r.api !== 'getGameAnalysisData' || !Array.isArray(r.coverage)) continue
    const allowed = r.key === 'wxTrend' ? wxGameTrend : r.key === 'wxRetain' ? wxGameRetain : null
    if (!allowed) continue
    for (const item of r.coverage) {
      const day = days.get(item?.day)
      if (!day || !Object.hasOwn(allowed, item.field) || !Object.hasOwn(states, item.state)) continue
      if (item.state === 'value' && (r.status !== 'read' || day.row[item.field] == null)) continue
      day.cells.set(item.field, states[item.state])
      seen.add(item.field)
    }
  }
  if (!seen.size) return ''
  const keys = Object.keys(fields).filter((k) => seen.has(k))
  const records = [...days.values()]
    .filter(({ cells }) => cells.size)
    .reverse()
    .map(({ row, cells }) => [row.day, ...keys.map((k) => cells.get(k) || '—')])
  return (
    '<details class="wxDays"' +
    (hasData ? '' : ' open') +
    '><summary>微信已响应 · 逐日核验记录（' +
    records.length +
    ' 天）</summary><p class="muted">“缺数值”表示微信只返回了日期，“空列表”表示没有日期记录。“未就绪”的指标请稍后再查。— 表示无核验记录。</p>' +
    table(['统计日', ...keys.map((k) => fields[k])], records) +
    '</details>'
  )
}
function wxBoard(x) {
  const l = x.connection
  const reads = wxBatch(l)
  const trend = reads.find((r) => r.key === 'wxTrend')
  const retain = reads.find((r) => r.key === 'wxRetain')
  const gameTrend = wxGameRead(trend)
  const gameRetain = wxGameRead(retain)
  const game = gameTrend || gameRetain
  const counts = gameTrend ? wxGameTrend : game && !trend ? {} : wxTrendFields
  const rates = gameRetain ? wxGameRetain : game && !retain ? {} : wxRetainFields
  const hasAds = l.capabilities.includes('流量主曝光与收入') || l.reads.some((r) => r.key === 'ads')
  const rows = wxDays(reads)
  const hasData = rows.some((r) => Object.keys(r).length > 1)
  const verified = l.account.targetVerified && reads.length > 0
  const daily = verified && game ? wxCoverage(reads, rows, hasData) : ''
  const banner =
    badge(verified ? '已核实应用归属' : '应用归属未核验', verified ? 'ok' : 'warn') +
    '　只读预览 · 不自动入账'
  const dates = esc(data.start) + ' 至 ' + esc(data.end) + ' · 北京时间'
  const stamp = hasData || game ? '　' + (local ? '核验于 ' : '快照内核验于 ') + date(l.at) : ''
  const title = '微信经营数据 · ' + x.g.name
  let header = '<small>' + dates + stamp + '</small>'
  if (game) {
    const coverage = (read, label, fields) => {
      if (!read) return label + '未读到'
      const days = rows.filter((row) => Object.keys(fields).some((k) => row[k] != null)).length
      const source = wxGameRead(read) ? '' : '（通用分析）'
      const status =
        read.pending > 0 ? '（本次查询有指标尚未就绪）' : read.status === 'empty' ? '（平台空报）' : ''
      return label + source + '有值 ' + days + ' / ' + rows.length + ' 天' + status
    }
    header +=
      '<p>' +
      badge('小游戏专用分析', 'info') +
      '　' +
      coverage(trend, '访问', counts) +
      ' · ' +
      coverage(retain, '留存', rates) +
      '</p>'
  }
  const missingAds = hasAds && !rows.some((r) => r.impressions != null || r.revenueFen != null)
  const adsIssue = l.reads.find((r) => r.at === l.at && r.key === 'ads')?.failure?.reason
  if (missingAds && (hasData || game))
    header += '<p class="notice">当前范围无广告读数。' + esc(adsIssue || '请核对流量主权限及查询日期。') + '</p>'
  if (!hasData) {
    if (daily)
      return panel(
        title,
        header +
          '<p class="hint">应用归属已核实，所选日期未返回经营数值。缺失数据不能按零计算。可切换到更早的日期，或稍后重新核验。</p>' +
          daily,
        banner,
      )
    const narrow = l.reads.some((r) => r.at === l.at && (r.from > data.start || r.end < data.end))
    const issue = !l.ready
      ? l.reason
      : (l.at && batchExpired(l)) || l.reads.some((r) => r.profileChanged)
        ? '上次核验已超时或授权清单已变更，请重新核验。'
        : narrow
          ? '最新查询未覆盖所选日期，请调整日期或重新核验。'
          : l.account.next
    const empty = game
      ? (verified ? '应用归属已核实，' : '') + '所选日期未返回经营数值。请核对查询日期和微信统计延迟。'
      : '当前范围暂无可展示的微信日报。' + esc(issue)
    return panel(
      title,
      header +
        '<p class="hint">' +
        empty +
        '</p>' +
        '<p class="muted">待核对　' +
        (game
          ? [...Object.values(counts), ...Object.values(rates)].join(' · ')
          : Object.values(counts).join(' · ') + ' · 新增留存 D1 / D3 / D7') +
        (hasAds ? ' · 广告曝光 · 广告收入 · eCPM' : '') +
        '</p>',
      banner,
    )
  }
  const last = rows.at(-1)
  const ecpm = (r) =>
    r.impressions > 0 && Number.isFinite(r.revenueFen)
      ? yuan(Math.round((1000 * r.revenueFen) / r.impressions))
      : '—'
  const rate = (v) => (Number.isFinite(v) ? fmt(v) + '%' : '—')
  const tile = (label, value) => '<div><small>' + label + '</small><strong>' + value + '</strong></div>'
  const cards = Object.entries(counts).map(([k, label]) => tile(label, fmt(last[k])))
  if (hasAds)
    cards.push(
      tile('广告曝光', fmt(last.impressions)),
      tile('广告收入', yuan(last.revenueFen)),
      tile('eCPM', ecpm(last)),
    )
  const columns = [
    '日期',
    ...Object.values(counts),
    ...(hasAds ? ['广告曝光', '广告收入', 'eCPM'] : []),
    ...Object.values(rates),
  ]
  const detail = rows
    .slice()
    .reverse()
    .map((r) => [
      r.day,
      ...Object.keys(counts).map((k) => fmt(r[k])),
      ...(hasAds ? [fmt(r.impressions), yuan(r.revenueFen), ecpm(r)] : []),
      ...Object.keys(rates).map((k) => (gameRetain ? wxRaw(r[k]) : rate(r[k]))),
    ])
  const plots =
    dailyBars(rows, 'users', '日活人数') +
    ((hasAds && dailyBars(rows, 'revenueFen', '广告收入')) ||
      (gameTrend ? dailyBars(rows, 'registrations', '注册用户数') : dailyBars(rows, 'newUsers', '新用户数')))
  return panel(
    title,
    header +
      (cards.length
        ? '<div class="wxDaily' +
          (gameTrend ? ' gameTrend' : '') +
          (hasAds ? ' withAds' : '') +
          '"><b>' +
          last.day.slice(5) +
          ' 当日</b>' +
          cards.join('') +
          '</div>'
        : '') +
      (plots ? '<div class="wxPlots">' + plots + '</div>' : '') +
      '<div class="wxDays">' +
      table(columns, detail) +
      '</div>' +
      daily +
      '<p class="muted">' +
      wxMetricNote(reads) +
      (hasAds ? 'eCPM 按收入和曝光计算，曝光为零时不计算。' : '当前仅核验访问与留存。') +
      (gameRetain || (game && !retain)
        ? '缺报显示为 —，明确零值显示为 0。'
        : '无新增样本、缺报或留存未到统计日显示为 —，明确零值显示为 0。') +
      '</p>',
    banner,
  )
}
function wxBoards(items) {
  if (data.source !== 'live') return ''
  const games = items.filter(wxEnabled)
  return (
    games.slice(0, 4).map(wxBoard).join('') +
    (games.length > 4 ? '<p class="hint">当前展示前 4 款微信小游戏，请用游戏筛选查看其余项目。</p>' : '')
  )
}
const dyLabels = {
  users: '日活人数',
  visits: '打开次数',
  impressions: '广告展示次数',
  revenueFen: '分成后税前收入',
  ecpm: 'eCPM',
}
const dyNote = '广告收入为分成后税前金额，非到账金额。eCPM 按每千次广告展示的分成后税前收入计算，展示为零时不计算。'
const dyPreview = () => dySnapshot && data.douyinPreview === true
const dyDates = () => esc(data.start) + ' 至 ' + esc(data.end) + ' · 共 ' + data.days + ' 天 · 北京时间'
function dyWaiting() {
  const access = data.douyinAccess || {}
  const state = {
    logged_out: '本机 dymg 未登录',
    no_identity: '网页已登录，暂无开发者身份',
    selection: '待选择游戏',
    expired: '抖音授权已过期',
    logged_in: '未找到可读取的授权游戏',
    empty: '未找到可读取的授权游戏',
  }[access.state] || '抖音账号待接入'
  return (
    panel(
      state,
      '<div class="dyAccess"><p>' + esc(access.reason || '本次未能核对账号和授权游戏。') +
        '</p><p>' + esc(access.next || '请检查抖音账号授权后重新核验。') + '</p></div>',
      badge('待接入', 'warn'),
    ) +
    grid(Object.values(dyLabels).slice(0, 4).map((label) => [label, '—', '暂无读数'])) +
    '<p class="muted">所选日期尚无可核对的日报。缺报不计为零。' + dyNote + '</p>'
  )
}
// Single-channel snapshots contain only the account evidence and the original query window.
function renderDySnapshot() {
  const preview = dyPreview()
  const items = lines().filter((x) => x.id === 'toutiao')
  const waiting = !items.length
  const heading = '抖音小游戏经营大盘'
  document.title = heading + ' · Lightfold'
  document.body.classList.add('dySnapshot')
  $('title').textContent = heading
  $('state').textContent = preview ? '离线模拟' : '只读快照'
  $('reload').hidden = true
  $('crumb').textContent = 'Lightfold　/　抖音小游戏　/　' + (preview ? '模拟演示' : waiting ? '待接入' : '经营日报')
  $('game').innerHTML =
    option('', '全部游戏', !game) + data.games.map((g) => option(g.id, g.name, game === g.id)).join('')
  const periods = [...new Set([1, 4, 7, 14, 30, 90, STATE.data.days, data.days])]
  $('days').innerHTML = periods.filter((n) => n <= STATE.data.days).sort((a, b) => a - b)
    .map((n) => option(n, n + ' 天', n === data.days)).join('')
  $('end').min = STATE.data.start
  $('end').max = STATE.data.end
  $('end').value = data.end
  for (const id of ['game', 'channel', 'source', 'days', 'end', 'version'])
    $(id).parentElement.style.display = !waiting && ['game', 'days', 'end'].includes(id) ? '' : 'none'
  $('actions').innerHTML =
    (data.days !== STATE.data.days ? btn('dy-reset', '全部日期') : '') +
    (dyExports(items).length ? btn('dy-export', '导出抖音日报 CSV') : '')
  $('scope').innerHTML =
    (preview ? '<strong class="dyPreview">离线模拟 · 非真实经营数据</strong>' : '') +
    dyDates() + '　未限定宿主　快照生成于 ' + date(data.at)
  $('errors').innerHTML = (data.errors || []).map((e) => '<p class="notice">' + esc(e.error) + '</p>').join('')
  $('content').innerHTML = waiting ? dyWaiting() : dyBoards(items)
}
function dySelectWindow(changed) {
  const source = STATE.data
  const days = Number($('days').value)
  let end = $('end').value
  if (!(end >= source.start && end <= source.end && Number.isInteger(days) && days > 0 && days <= source.days))
    throw Error('请选择快照范围内的日期')
  // Keep the chosen end when moving it earlier, and the chosen period when expanding it.
  const distance = (days - 1) * 86400000
  let start = new Date(Date.parse(end) - distance).toISOString().slice(0, 10)
  if (start < source.start) {
    start = source.start
    if (changed === 'days') end = new Date(Date.parse(start) + distance).toISOString().slice(0, 10)
  }
  data = { ...source, start, end, days: (Date.parse(end) - Date.parse(start)) / 86400000 + 1 }
  render()
}
const dyFields = { behavior: ['users', 'visits'], ads: ['impressions', 'revenueFen'] }
// A skipped or interrupted read-many may leave the previous batch in the local store.
const dyReplaced = new Map()
function dyBatch(x) {
  const l = x.connection
  const a = l.account
  const failed = (issue) => ({ reads: [], issue })
  if (data.source !== 'live' && !dyPreview()) return failed('当前分区不展示抖音平台读数。')
  if (l.bound === false)
    return failed([l.session?.reason, '未绑定有效的小游戏 AppID，请先核对目标游戏。'].filter(Boolean).join('。'))
  if (!l.ready || a.status === 'blocked') return failed(a.next || l.reason || '请先核对抖音报表配置。')
  if (l.profileChanged || a.status === 'changed' || l.reads.some((r) => r.profileChanged))
    return failed('报表清单已更新，请重新核验目标游戏。')
  if (!l.at || (a.at && a.at !== l.at) || !l.reads.length)
    return failed('尚无本次核验结果，请对目标游戏执行只读核验。')
  if (dyReplaced.get(x.g.id) === l.at)
    return failed('本次核验未返回新结果，已隐藏上次读数。请核对授权后重试。')
  if (batchExpired(l)) return failed('上次核验已超过有效时间，请重新核验。')
  const current = l.reads.filter((r) => Object.hasOwn(dyFields, r.key) && r.at === l.at)
  const failures = [...current.map((r) => r.failure), ...(a.failures || [])].filter(Boolean)
  if (failures.some((f) => f.code === 'TARGET'))
    return failed('授权游戏或报表返回的 AppID 与目标不符，本批读数已拦截。请核对账号和游戏绑定。')
  const auth = failures.find((f) => ['TOKEN_INVALID', 'TOKEN_EXPIRED'].includes(f.code))
  if (auth) return failed(auth.reason || '抖音未登录或报表授权已失效，请重新核对授权。')
  const reads = current.filter((r) => !r.stale && r.from <= data.start && r.end >= data.end)
  if (!reads.length) return failed('最新核验未覆盖所选日期，请缩小日期范围或重新核验。')
  const verified = a.targetVerified && reads.some((r) => currentRows(r) || r.status === 'empty')
  // OpenAPI ad reports can be previewed without an independent ownership proof.
  const previewAds = !l.reads.some((r) => r.key === 'behavior') &&
    reads.every((r) => r.proof === 'request' || r.status === 'failed')
  if (!verified && !previewAds && reads.some(currentRows))
    return failed('应用归属未核实，请核对账号授权列表中的小游戏 AppID。')
  return { reads, verified, previewAds }
}
function dyDays(reads) {
  const rows = reportDays()
  const byDay = new Map(rows.map((row) => [row.day, row]))
  for (const r of reads) {
    if (!currentRows(r)) continue
    for (const src of r.value.rows) {
      const row = byDay.get(src?.day)
      if (!row || (src.channel != null && src.channel !== 'toutiao')) continue
      for (const k of dyFields[r.key])
        if (Number.isSafeInteger(src[k]) && src[k] >= 0) row[k] = src[k]
    }
  }
  for (const row of rows)
    if (row.impressions > 0 && row.revenueFen != null)
      row.ecpm = Math.round((1000 * row.revenueFen) / row.impressions)
  return rows
}
function dyAcceptance(events) {
  const { version, adsEnabled, unitConfigured, analytics, preview, ide, verification } = events
  const metrics = [
    ['ad_request', '请求'], ['ad_show', '展示'], ['ad_reward', '完播'],
    ['matchedGrants', '匹配发奖'], ['ad_skip', '跳过'], ['ad_error', '失败'],
  ]
  const source = (name, counts, start) => {
    const count = (k) => Number.isSafeInteger(counts?.[k]) && counts[k] >= 0 ? fmt(counts[k]) : '—'
    const more = [
      start, ['serve', '发球'], ['match_win', '胜'], ['match_loss', '负'],
      ['reward_offer', '入口展示'], ['reward_unavailable','入口不可用'], ['reward_click', '点击'], ['reward_grant', '发奖记录'],
    ]
    if (![...metrics, ...more, ['game_start'], ['game_finish']].some(([k]) => count(k) !== '—'))
      return '<div><b>' + name + '</b><p>暂无验收数据</p></div>'
    return '<div><div class="row"><b>' + name + '</b><small>开局 ' + count('game_start') +
      '　完成 ' + count('game_finish') + '</small></div><dl>' +
      metrics.map(([k, label]) => '<div><dt>' + label + '</dt><dd>' + count(k) + '</dd></div>').join('') +
      '</dl><div class="dyEventDetail">' +
      more.map(([k, label]) => '<span>' + label + ' ' + count(k) + '</span>').join('') + '</div></div>'
  }
  const flag = (value) => value === true ? '已开启' : value === false ? '已关闭' : '—'
  const receipt = (key) => {
    const result = verification?.[key]
    if (result === 'confirmed') return badge('已收到', 'ok')
    if (result === 'failed') return badge('核对失败', 'bad')
    return result === 'pending' ? badge('待核对', 'warn') : badge('无数据')
  }
  const unit = unitConfigured === false
    ? badge('未配置广告位，无法投放真实广告', 'warn')
    : unitConfigured === true ? '已配置广告位' : '广告位 —'
  return '<section class="dyAcceptance" aria-label="开发版验收">' +
    '<div class="row"><h3>开发版验收　' + (version ? 'v' + esc(version) : '—') + '</h3>' +
    '<div class="dyEventDetail"><span>埋点' + flag(analytics) + '</span><span>激励广告' + flag(adsEnabled) +
    '</span>' + unit + '</div></div>' +
    '<p>当前版本全期记录，不随经营日期筛选，不计入官方收入。匹配发奖只统计同一次广告的完播和发奖记录。</p>' +
    '<div class="dyEventSources">' +
    source('本机模拟', preview, ['session_start', '会话']) +
    source('抖音模拟器', ide, ['game_ready', '就绪']) + '</div>' +
    '<div class="dyEventDetail"><b>人工核对</b><span>对局事件 hp_gameplay ' + receipt('hp_gameplay') +
    '</span><span>激励事件 hp_rewarded ' + receipt('hp_rewarded') + '</span>' +
    (Number.isFinite(Date.parse(verification?.at)) ? '<span>' + date(verification.at) + ' 北京时间</span>' : '') +
    '<span>“已收到”仅确认事件接收，不代表广告结算。</span></div></section>'
}
function dyBoard(x) {
  const l = x.connection
  const { reads, issue, verified, previewAds } = dyBatch(x)
  const title = '抖音经营数据 · ' + x.g.name
  const banner = dyPreview()
    ? badge('离线模拟', 'warn')
    : badge(verified ? '已核实应用归属' : '应用归属未核实', verified ? 'ok' : 'warn') + '　只读预览 · 不自动入账'
  const header =
    (dySnapshot ? '' : dyDates() + ' · 未限定宿主　') +
    (reads.length && !dyPreview() ? (local ? '核验于 ' : '快照内核验于 ') + date(l.at) : '')
  const rows = dyDays(reads)
  const hasData = rows.some((r) => Object.keys(r).length > 1)
  const fields = Object.keys(dyLabels).filter((k) => !previewAds || !dyFields.behavior.includes(k))
  const value = (r, k) => k === 'revenueFen' || k === 'ecpm' ? yuan(r[k]) : fmt(r[k])
  const last = rows.at(-1)
  const notes = []
  if (issue) notes.push(issue)
  else {
    const unpublished = reads.some(r => r.failure?.code === 'UNPUBLISHED')
    if (unpublished && verified && !dyPreview()) {
      notes.push('抖音已确认该游戏尚未发布。未返回的指标显示为 —，广告接口返回的零值单独保留。')
    }
    if (previewAds) notes.push('OpenAPI 仅预览广告，应用归属需独立核对。')
    for (const [key, name] of [['behavior', '行为'], ['ads', '广告']]) {
      if (previewAds && key === 'behavior') continue
      const r = reads.find((i) => i.key === key)
      if (rows.some((row) => dyFields[key].some((k) => row[k] != null))) continue
      if (unpublished && verified && !dyPreview() && r?.failure?.code === 'UNPUBLISHED') continue
      const reason = r?.status === 'empty'
        ? r.emptyReason || '所选日期无平台读数。'
        : r && currentRows(r)
          ? '所选日期无平台读数。'
          : r?.failure?.reason || '本次未读到，请核对权限和查询范围。'
      notes.push(name + '　' + reason)
    }
  }
  const cards = fields.map((k) => {
    const count = rows.filter((r) => r[k] != null).length
    const coverage = hasData ? (k === 'ecpm' ? '可计算 ' : '有值 ') + count + ' / ' + rows.length + ' 天' : '暂无读数'
    return '<div><small>' + dyLabels[k] + '</small><strong>' + value(last, k) +
      '</strong><small>' + coverage + '</small></div>'
  })
  const plots =
    (dailyBars(rows, 'users', dyLabels.users) || dailyBars(rows, 'visits', dyLabels.visits)) +
    (dailyBars(rows, 'revenueFen', dyLabels.revenueFen) || dailyBars(rows, 'impressions', dyLabels.impressions))
  return panel(
    title,
    (header ? '<small>' + header + '</small>' : '') +
      (notes.length ? '<p class="notice">' + notes.map(esc).join('<br>') + '</p>' : '') +
      '<h3 class="section">' + last.day + ' 当日</h3><div class="wxDaily dyDaily">' + cards.join('') + '</div>' +
      (plots ? '<div class="wxPlots">' + plots + '</div>' : '') +
      (dySnapshot && x.g.dyEvents ? dyAcceptance(x.g.dyEvents) : '') +
      (hasData ? '<div class="wxDays">' + table(
        ['日期', ...fields.map((k) => dyLabels[k])],
        rows.reverse().map((r) => [r.day, ...fields.map((k) => value(r, k))]),
      ) + '</div>' : '') +
      '<p class="muted">' + dyNote + '缺报显示为 —，明确零值显示为 0。</p>',
    banner,
  )
}
function dyBoards(items) {
  if (data.source !== 'live' && !dyPreview()) return ''
  const games = items.filter((x) => x.id === 'toutiao')
  return games.slice(0, 4).map(dyBoard).join('') +
    (games.length > 4 ? '<p class="hint">当前展示前 4 款抖音小游戏，请用游戏筛选查看其余项目。</p>' : '')
}
function dyExports(items) {
  if (data.source !== 'live' || data.douyinPreview) return []
  return items.filter((x) => x.id === 'toutiao' && visibleLink(x)).flatMap((x) => {
    const { reads, verified } = dyBatch(x)
    const rows = dyDays(reads)
    if (!rows.some((r) => Object.keys(r).length > 1)) return []
    return rows.map((r) => [
      x.g.id, x.g.name, x.id, '未限定宿主', verified ? '已核实应用归属' : '应用归属未核实', x.connection.at,
      r.day, r.users, r.visits, r.impressions, r.revenueFen, r.ecpm,
    ])
  })
}
function connectionView(cs) {
  const live = data.source === 'live',
    items = cs.filter((x) => visibleLink(x))
  const filters = [
    ['', '全部'],
    ['expiry', '授权到期'],
    ['gaps', '日报缺项'],
    ['diff', '账本差异'],
    ['reject', '本版驳回'],
    ['pending', '已提交或审核中'],
    ['unknown', '无本版回执'],
    ['late', '交接日期已过'],
    ['ready', '配置可查询'],
    ['missing', '需人工处理'],
    ['stale', '超时或部分可读'],
  ]
  const latest = items.flatMap((x) => {
    const wx = wxEnabled(x)
    const dy = x.id === 'toutiao'
    const reads = wx ? wxBatch(x.connection) : dy ? dyBatch(x).reads : x.connection.reads
    return reads.flatMap((r) => {
      const rows = wx || dy
        ? (wx ? wxDays([r]) : dyDays([r])).filter((row) => Object.keys(row).length > 1)
        : r.value?.rows
      return rows?.length ? [{ x, r, rows }] : []
    })
  })
  return (
    grid([
      ['游戏与渠道', cs.length, '按当前接入的项目加载'],
      ['查询配置就绪', cs.filter((x) => x.connection.ready).length, '仍需平台核验权限'],
      [
        '已读全部接口',
        live
          ? cs.filter((x) => x.connection.ready && x.connection.state === 'read' && !x.connection.stale)
              .length
          : '—',
        '最近 24 小时内',
      ],
      [
        '有本版回执',
        cs.filter((x) => x.connection.current).length,
        cs.filter((x) => x.connection.current?.status === 'rejected').length + ' 组登记驳回',
      ],
    ]) +
    channelCards(cs, live) +
    wxBoards(items) +
    dyBoards(items) +
    panel(
      '渠道台账',
      '<div class="chips">' +
        filters
          .map(([k, n]) =>
            btn(
              'link-filter',
              n + ' ' + cs.filter((x) => visibleLink(x, k)).length,
              k === queueScope ? 'primary' : '',
              k,
            ),
          )
          .join('') +
        '</div><div class="hint">' +
        (live
          ? '核验结果存入本机，报表需另行预览才能记入正式分区。版本列表与人工回执互相独立。'
          : '当前分区不读取线上缓存。切到正式记录后可以核验平台。') +
        ' 在营与审核列仅显示人工登记，按各版本最近回执判断。未记录不代表下线。</div>' +
        table(
          [
            '游戏 / 渠道',
            '本地版本',
            '平台查询',
            '最近核验 · 北京时间',
            '人工登记在营',
            '本版人工回执',
            '本地交接',
            '操作',
          ],
          items.map((x) => {
            const l = x.connection
            return [
              link(x.g) + '<br>' + esc(x.label),
              esc(x.g.version) +
                '<br><small>' +
                (x.release.sandbox ? '已本机收包' : '收包未验证') +
                '</small>',
              badge(
                l.capabilities.length ? l.account.label : linkStates[l.state],
                l.account.verified ? 'ok' : l.state === 'ready' ? 'info' : 'warn',
              ) +
                '<br><span class="wrap">' +
                esc(
                  l.reads.length
                    ? l.reads.filter((r) => r.status === 'read').length +
                        ' / ' +
                        l.reads.length +
                        ' 个接口 · ' +
                        (l.ready ? l.account.next : l.reason)
                    : l.reason,
                ) +
                '</span>',
              (l.at ? date(l.at) + (l.stale ? ' ' + badge('超过一天', 'warn') : '') : '—') +
                '<br><small>' +
                connectionSummary(x) +
                '</small>',
              reviewLabel(l.live),
              reviewLabel(l.current),
              assignmentInfo(x.release),
              btn('link-detail', '查看依据', '', key(x)) +
                (local && data.source !== 'demo'
                  ? ' ' +
                    btn('review-one', '登记', 'link', key(x)) +
                    ' ' +
                    taskButton(
                      x,
                      reviewRef(x),
                      (l.current ? approvalNames[l.current.status] + ' · ' : '') + '审核跟进 v' + x.g.version,
                      l.current ? approvalNames[l.current.status] + ' ' + (l.current.note || '') : l.reason,
                      x.g.version,
                    )
                  : ''),
            ]
          }),
        ),
      '<span class="inline">' + btn('link-export', '导出台账 CSV') + '</span>',
    ) +
    (live && latest.length
      ? panel(
          '平台日报 · 最新核验批次',
          table(
            ['范围', '指标', '最新有值日', '有值天数', '截止日', '查询状态', ''],
            latest.map(({ x, r, rows }) => [
              esc(x.g.name) + ' · ' + esc(x.label),
              esc(r.name),
              esc(rows.at(-1).day),
              rows.length,
              esc(wxEnabled(x) || x.id === 'toutiao' ? data.end : r.successEnd),
              r.status === 'read' ? '本次已读' : '上次成功',
              btn('link-detail', '逐日查看', 'link', key(x)),
            ]),
          ),
        )
      : '')
  )
}
const metricLabels = {
  users: '活跃 / UV',
  gameVisits: '小游戏访问次数',
  registrations: '注册用户数',
  ...wxGameRetain,
  newUsers: '新增用户',
  opens: '打开次数',
  newDevices: '新增设备',
  visits: 'PV',
  d1: '次留 %',
  d3: '3 留 %',
  d7: '7 留 %',
  startRate: '启动率 %',
  storePv: '商店 PV',
  durationRaw: '时长原值',
  favorites: '收藏',
  launchRate: '启动按钮完成率 %',
  impressions: '计费展示',
  revenueFen: '广告收入',
}
function linkDetail(x) {
  const l = x.connection
  const daily = new Map()
  const dy = x.id === 'toutiao' ? dyBatch(x) : null
  const labels = dy ? dyLabels : metricLabels
  const reads = dy ? dy.reads.map((r) =>
    currentRows(r) ? r : { ...r, value: null, successAt: null },
  ) : l.reads
  const wxReads = wxEnabled(x) ? wxBatch(l) : []
  const gameReads = wxReads.filter(wxGameRead)
  const features = gameReads.length ? l.reads.map((r) => r.name) : l.capabilities
  if (dy || wxEnabled(x)) {
    const rows = dy ? dyDays(reads) : wxDays(wxReads)
    for (const row of rows) if (Object.keys(row).length > 1) daily.set(row.day, row)
  } else {
    for (const r of l.reads)
      if (r.status === 'read')
        for (const row of r.value?.rows || []) daily.set(row.day, { ...daily.get(row.day), ...row })
  }
  const metrics = Object.keys(labels).filter((k) => [...daily.values()].some((r) => r[k] != null))
  const v = l.reads.find((r) => r.key === 'versions')?.value
  const desc = (r) => {
    if (dy && r.status === 'empty' && r.emptyReason) return esc(r.emptyReason)
    if (!r.value)
      return r.status === 'empty' ? '无数据，请检查范围和统计延迟' : '未读到，请核对工具、账号和权限'
    const value = r.value
    if (value.rows)
      return value.rows.length + ' 个有值日 · ' + esc(r.successStart) + ' 至 ' + esc(r.successEnd)
    if (r.key === 'service') return esc(value.issues.join('、') || '未发现配置阻断，填充待核验')
    if (r.key === 'status' || r.key === 'versions') return connectionSummary(x)
    return value.total != null ? '共 ' + fmt(value.total) + ' 条' : '本页 ' + fmt(value.shown) + ' 条'
  }
  modal(
    x.g.name + ' · ' + x.label,
    '<div class="hint">' +
      esc(l.reason) +
      ' · ' +
      esc(features.join('、') || '暂无自动查询') +
      '</div>' +
      (dy && (dy.issue || reads.length !== l.reads.length) ? '' : accountDetail(l, labels)) +
      '<h3 class="section">平台只读结果</h3>' +
      (dy?.issue ? '<p class="notice">' + esc(dy.issue) + '</p>' : reads.length
        ? table(
            ['接口', '本次', '最近成功', '核验依据'],
            reads.map((r) => [
              esc(r.name),
              badge(
                { read: '已读', empty: '无数据', failed: '失败' }[r.status],
                r.status === 'read' ? 'ok' : 'warn',
              ) + (r.changed ? ' ' + badge('变化', 'warn') : ''),
              r.successAt ? date(r.successAt) : '—',
              '<span class="wrap">' +
                (r.failure ? esc(r.failure.reason) + ' · ' : '') +
                (r.status !== 'read' && r.value ? '上次成功 · ' : '') +
                desc(r) +
                '</span>',
            ]),
          )
        : '<p>本分区没有平台读数。' +
          (l.ready ? '选择正式记录后执行批量核验。' : '请按上方提示补齐配置或登记人工回执。') +
          '</p>') +
      (v
        ? '<h3 class="section">H5 版本 · 平台第一页</h3>' +
          table(
            ['平台包编号', '字节数', '发布标记', '风险审核字段'],
            v.list.map((t) => [
              esc(t.versionId || '—'),
              fmt(t.bytes),
              t.release === null ? '未知' : t.release ? '有' : '无',
              esc(t.risk ?? '—'),
            ]),
          ) +
          '<p class="hint">单独的标记或文件大小不能证明本地包已上线。</p>'
        : '') +
      (daily.size
        ? '<h3 class="section">最近一批逐日读数</h3>' +
          table(
            ['日期', ...metrics.map((k) => labels[k])],
            [...daily.keys()]
              .sort()
              .reverse()
              .map((d) => [
                esc(d),
                ...metrics.map((k) => {
                  const format = k === 'revenueFen' || k === 'ecpm'
                    ? yuan
                    : Object.hasOwn(wxGameRetain, k) ? wxRaw : fmt
                  return format(daily.get(d)[k])
                }),
              ]),
          ) +
          (dy ? '<p class="hint">未限定宿主。' + dyNote + '</p>' : gameReads.length
            ? '<p class="hint">' + wxMetricNote(wxReads) + '缺报显示为 —。</p>'
            : '<p class="hint">缺报和未成熟的留存显示为空。时长取接口原值，未转换单位。设备指标与商店浏览量分开保留。</p>')
        : '') +
      '<h3 class="section">人工回执 · ' +
      esc(sources[data.source]) +
      '</h3>' +
      table(
        ['时间', '版本', '状态', '内部编号', '依据或驳回原因'],
        l.log.map((r) => [
          date(r.at),
          esc(r.version),
          esc(approvalNames[r.status]),
          esc(r.ref || '—'),
          '<span class="wrap">' + esc(r.note) + '</span>',
        ]),
      ),
  )
}
function reviewForm(x) {
  modal(
    '登记回执 · ' + x.g.name + ' · ' + x.label,
    '<form id="reviewOne"><p class="hint">按实际发生顺序登记到本机的' +
      esc(sources[data.source]) +
      '。人工回执不会修改平台状态。</p><label>版本<input name="version" value="' +
      esc(x.g.version) +
      '" required></label><label>状态<select name="status">' +
      Object.entries(approvalNames)
        .map(([k, t]) => option(k, t))
        .join('') +
      '</select></label><label>发生时间（北京时间）<input type="datetime-local" step="1" name="at" value="' +
      new Date(Date.now() + 28800000).toISOString().slice(0, 19) +
      '" required></label><label>脱敏回执编号<input name="ref" maxlength="96" placeholder="字母、数字、下划线、点、斜线、短横线" required></label><label>说明或驳回原因<input name="note" maxlength="200"></label><div class="actions"><button class="primary">预览登记</button></div></form>',
  )
  $('reviewOne').onsubmit = (e) => {
    e.preventDefault()
    guard(async () => {
      const row = Object.fromEntries(new FormData(e.target))
      row.at += (row.at.length === 16 ? ':00' : '') + '+08:00'
      await previewReview([{ ...row, game: x.g.id, channel: x.id, source: data.source }], e.target)
    })
  }
}
async function previewReview(rows, form) {
  if (!Array.isArray(rows) || !rows.length) throw Error('请选择 JSON 数组')
  const groups = new Map()
  for (const r of rows) {
    if (!r || !asGame(r.game) || r.source !== data.source) throw Error('游戏或分区与当前工作台不一致')
    if (!groups.has(r.game)) groups.set(r.game, [])
    groups.get(r.game).push(r)
  }
  await previewPortfolio(
    [...groups].map(([game, dataRows]) => ({
      game,
      input: { kind: 'review', source: data.source, data: dataRows },
    })),
    form,
  )
}
function linkJobs() {
  return group()
    .map((g) => ({
      game: g.id,
      channels: lines()
        .filter((x) => x.g.id === g.id && visibleLink(x))
        .map((x) => x.id),
    }))
    .filter((j) => j.channels.length)
}
function queryForm() {
  const jobs = linkJobs()
  if (!jobs.length) throw Error('当前筛选没有匹配的目标')
  modal(
    '批量只读核验',
    '<form id="queryLinks"><p>共 ' +
      jobs.length +
      ' 款游戏。只查询已配置的渠道。查询结果保留在本机，不自动合入日报，不发送游戏或更改账号。</p><label>截至日期<input name="end" type="date" value="' +
      esc(data.end < tickCN() ? data.end : tickCN(-1)) +
      '" max="' +
      tickCN(-1) +
      '" required></label><label>回看天数<input name="days" type="number" min="1" max="90" value="' +
      esc(Math.min(data.days, 90)) +
      '" required></label>' +
      table(
        ['游戏', '渠道'],
        jobs.map((j) => [esc(asGame(j.game).name), j.channels.map(label).join('、')]),
      ) +
      '<div class="actions"><button type="submit" class="primary">开始只读核验</button></div></form>',
  )
  $('queryLinks').onsubmit = (e) => {
    e.preventDefault()
    guard(async () => {
      const f = new FormData(e.target)
      $('warn').textContent = '逐项读取中，请稍候…'
      const dyJobs = jobs.filter((j) => j.channels.includes('toutiao'))
      for (const j of dyJobs) dyReplaced.set(j.game, getLine(j.game + '/toutiao')?.connection.at)
      let res
      try {
        const days = Number(f.get('days')), end = f.get('end')
        res = await api('read-many', { jobs, days, end })
        if (dyJobs.length) {
          if (!$('days').querySelector('option[value="' + days + '"]'))
            $('days').innerHTML += option(days, days + ' 天', true)
          $('days').value = days
          $('end').value = end
        }
        await refresh()
      } catch (error) {
        if (dyJobs.length) render()
        throw error
      }
      modal(
        '核验结果 · ' + res.items.length + ' 组',
        table(
          ['游戏', '渠道', '结果'],
          res.items.map((i) => [
            esc(asGame(i.game).name),
            label(i.channel),
            esc(
              i.reason ||
                i.error ||
                (i.account ? i.account.label + ' · ' + i.account.next : '') ||
                i.reads.filter((r) => r.status === 'read').length + ' / ' + i.reads.length + ' 项已读',
            ),
          ]),
        ) + '<p class="hint">平台读数与人工登记分列。需要计入日报时，关闭弹窗后预览合入。</p>',
      )
    })
  }
}
function exportLinks() {
  const rows = lines()
    .filter((x) => visibleLink(x))
    .map((x) => {
      const l = x.connection
      return [
        data.source,
        x.g.id,
        x.id,
        x.g.version,
        x.release.plan,
        x.release.sandbox ? '通过' : '—',
        linkStates[l.state],
        l.reason,
        l.account.label,
        l.account.proof,
        l.expiresAt,
        l.account.gaps,
        l.account.ledger.diffs.length,
        l.account.next,
        l.at,
        connectionSummary(x),
        l.live?.version,
        l.current?.status,
        l.current?.ref,
        l.current?.at,
        l.current?.note,
        x.release.assignment?.owner,
        x.release.assignment?.due,
        x.release.assignment
          ? x.release.assignment.stale
            ? '需重核'
            : x.release.assignment.done
              ? '已回填'
              : '待回填'
          : '',
        l.stale ? '超时' : l.at ? '24 小时内' : '',
      ]
    })
  downloadLinkCsv('渠道台账-' + data.source + '.csv', [
    [
      '来源',
      '游戏',
      '渠道',
      '本地版本',
      '本地计划',
      '本机收包',
      '读取状态',
      '查询条件',
      '账号状态',
      '目标依据',
      '声明到期 UTC',
      '缺失指标日',
      '差异项',
      '建议',
      '核验时间',
      '平台记录',
      '人工在营版本',
      '本版人工回执',
      '人工回执编号',
      '登记事件时间',
      '说明',
      '交接负责人',
      '交接日',
      '交接状态',
      '核验时效',
    ],
    ...rows,
  ])
}
function downloadLinkCsv(name, rows) {
  const csv = rows
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            String(v ?? '')
              .replace(/^\s*[=+\-@\t\r]/, (a) => "'" + a)
              .replaceAll('"', '""') +
            '"',
        )
        .join(','),
    )
    .join('\r\n')
  download(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }), name)
}
async function linkClick(k, v) {
  if (k === 'dy-reset' && dySnapshot) {
    data = STATE.data
    render()
    return true
  }
  if (k === 'dy-recent' && local) {
    $('days').value = '14'
    $('end').value = tickCN(-1)
    await refresh()
    return true
  }
  if (k === 'dy-export') {
    const rows = dyExports(lines())
    if (rows.length)
      downloadLinkCsv('抖音小游戏-' + data.start + '-' + data.end + '.csv', [
        ['游戏 ID', '游戏名', '渠道', '宿主', '归属', '核验时间 UTC', '统计日（北京时间）',
          '日活人数', '打开次数', '广告展示次数', '分成后税前收入（分，非到账）', 'eCPM（分）'],
        ...rows,
      ])
    return true
  }
  if (k === 'reject-card') {
    tab = 7
    queueScope = 'reject'
    render()
    return true
  }
  if (k === 'signout') {
    await api('logout', {})
    sessionStorage.removeItem('yougang-team')
    history.replaceState(null, '')
    location.reload()
    return true
  }
  if (k === 'account-guide') {
    accountGuide(v)
    return true
  }
  if (k === 'account-focus') {
    channel = v
    queueScope = ''
    render()
    return true
  }
  if (k === 'link-filter') {
    queueScope = v
    render()
  } else if (k === 'link-export') exportLinks()
  else if (k === 'link-detail') linkDetail(getLine(v))
  else if (k === 'review-one') reviewForm(getLine(v))
  else if (k === 'review-many') {
    modal(
      '导入人工回执 · ' + sources[data.source],
      '<form id="reviewMany"><p>支持多款游戏合并的 reviews JSON 数组。各行需含 game、source、channel、version、status、at、ref。驳回需填写 note。时间须带时区，按发生顺序登记。</p><label>选择回执 JSON<input type="file" accept=".json" required name="receipts"></label><div class="actions"><button class="primary">预览登记</button></div></form>',
    )
    $('reviewMany').onsubmit = (e) => {
      e.preventDefault()
      guard(async () => {
        const f = new FormData(e.target).get('receipts')
        if (f.size > 1800000) throw Error('文件过大，请分批')
        await previewReview(JSON.parse(await f.text()), e.target)
      })
    }
  } else if (k === 'read-many') queryForm()
  else if (k === 'preview-read') {
    const jobs = linkJobs()
    const res = await api('preview-read', { jobs })
    modal(
      '将平台读数合入正式日报',
      '<p>仅合入最近一次成功的 TapTap 设备、微信或抖音广告、抖音日活人数和打开次数、B 站 Toy 访问数据，以及已核实归属的微信日活人数和通用分析的访问次数。微信小游戏专用分析的访问次数、注册用户数，以及微信新用户、打开次数和留存只供核对。已返回 ' +
        res.items.length +
        ' 款，共选中 ' +
        jobs.length +
        ' 款。</p>' +
        res.items
          .map(
            (x) =>
              '<h3>' +
              esc(x.name) +
              '</h3>' +
              (x.error ? '<p class="alert">' + esc(x.error) + '</p>' : resultTable(x.result)),
          )
          .join('') +
        (res.ok
          ? '<div class="actions">' + btn('applyMany', '确认合入本地日报', 'primary', res.ticket) + '</div>'
          : '<p>整批未写入。请先处理冲突或缩小范围。</p>'),
    )
  } else if (k === 'yesterday') {
    $('end').value = tickCN(-1)
    $('days').value = '1'
    $('version').value = ''
    await refresh()
  } else {
    if (['nav', 'game', 'channel'].includes(k)) queueScope = ''
    return false
  }
  return true
}
