const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)]
const esc = (x) =>
  String(x ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const n = (x) => (Number.isFinite(x) ? x.toLocaleString('zh-CN') : '—')
const money = (x) =>
  Number.isFinite(x)
    ? '¥' + (x / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '—'
const rate = (x) => (Number.isFinite(x) ? x.toFixed(1) + '%' : '—')
const percent = (v, b) => (b && v != null ? rate((v * 100) / b) : '—')
const tag = (t, c = '') => '<span class="tag ' + c + '">' + esc(t) + '</span>'
const paths = [
  'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  'M3 6h18v14H3z M3 6l14-3v3 M15 11h6v5h-6a2.5 2.5 0 0 1 0-5z',
  'M5 13 3 5l8 2 3-3 7-1-1 7-3 3 2 8-8-3-4-4 8-8 M3 21l4-4',
  'M4 6h5m4 0h7 M4 12h10m4 0h2 M4 18h2m4 0h10 M9 4h4v4H9z M14 10h4v4h-4z M6 16h4v4H6z',
  'M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h4',
  'M20 10a8 8 0 1 0 0 5 M20 4v6h-6',
  'M5 4v16l15-8z',
  'M3 17l6-6 4 4 8-10 M15 5h6v6',
  'M12 2v20 M18 7c0-5-12-5-12 0s12 5 12 10-12 5-12 0',
]
const icon = (i, size = 17) =>
  '<svg width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[i] +
  '"/></svg>'
const tabs = ['发行概览', '变现分析', '渠道发布', '运营配置', '统计口径']
const palette = [
  '#5855dc',
  '#20ad94',
  '#ed985a',
  '#5287e4',
  '#b271d5',
  '#508da0',
  '#d97898',
  '#96ad57',
  '#536484',
]
const badges = {
  taptap: ['T', '#10b9b3'],
  bilibili: ['B', '#ed7aa4'],
  douyin: ['抖', '#2d3549'],
  wechat: ['微', '#14b668'],
  leyuan: ['233', '#f39b30'],
  toutiao: ['抖', '#2d3549'],
  alipay: ['支', '#217aff'],
  kuaishou: ['快', '#fc6632'],
  game4399: ['游', '#ed9330'],
  quickgame: ['快', '#5874ef'],
  web: ['H', '#3b7fbc'],
  crazygames: ['C', '#884ce6'],
  poki: ['P', '#17babb'],
  qq: ['Q', '#4baaf3'],
}
const map = Object.fromEntries(initial.channels.map((c) => [c.key, c]))
const label = (c) => esc(map[c]?.label || c)
const name = (c) =>
  '<div class="name"><i style="background:' +
  (badges[c]?.[1] || palette[0]) +
  '">' +
  esc(badges[c]?.[0] || '•') +
  '</i>' +
  label(c) +
  '</div>'
const graphMetrics = {
  revenueFen: '广告收入',
  plays: '开局',
  spendFen: '投放',
  finishes: '结束',
  users: '活跃人次',
  rewards: '完播',
}
let data = initial,
  tab = 0,
  metric =
    initial.stats.source === 'preview'
      ? initial.stats.totals.rewards && !initial.stats.totals.plays ? 'rewards' : 'plays'
      : initial.stats.totals.revenueFen == null && initial.stats.totals.users != null
        ? 'users'
        : 'revenueFen',
  request = 0
const online = !!initial.preview
const selections = {
  source: initial.stats.source,
  days: initial.stats.days,
  end: initial.stats.end,
  channel: initial.stats.channel || '',
  version: initial.stats.version || '',
}
$('#game').textContent = initial.game
$('#id').textContent = 'v' + initial.version
$('#mode').textContent = online ? '本地工作台' : '离线快照'
$('#source').value = selections.source
if (!online) {
  $('#source').disabled = true
  $('#refresh').style.display = 'none'
}
$('#refresh').innerHTML = icon(5, 16)
$('#refresh').title = '刷新'
$('#refresh').setAttribute('aria-label', '刷新')
function options(id, items, v) {
  $(id).innerHTML = items.map(([k, t]) => '<option value="' + esc(k) + '">' + esc(t) + '</option>').join('')
  $(id).value = v
}
function table(title, heads, rows, extra = '') {
  return (
    '<div class="box tablebox"><div class="bar"><h2>' +
    title +
    '</h2><small>' +
    extra +
    '</small></div><div class="scroll"><table><thead><tr>' +
    heads.map((t) => '<th>' + t + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (row) =>
          '<tr>' +
          row
            .map((x) => '<td' + (String(x).startsWith('<wbr>') ? ' class="wrap"' : '') + '>' + x + '</td>')
            .join('') +
          '</tr>',
      )
      .join('') +
    '</tbody></table></div>' +
    (!rows.length ? '<div class="blank">当前没有记录</div>' : '') +
    '</div>'
  )
}
const panel = (title, lines) =>
  '<div class="box panel"><h2>' +
  title +
  '</h2><ul class="explain">' +
  (lines.length ? lines : ['当前筛选范围暂无额外提示。']).map((t) => '<li>' + t + '</li>').join('') +
  '</ul></div>'
function plot(key, spark = false, col = palette[0]) {
  const values = data.stats.trend.map((r) => r[key]),
    nums = values.filter(Number.isFinite)
  if (!nums.length) return spark ? '' : '<div class="blank">此范围暂无' + graphMetrics[key] + '数据</div>'
  const w = spark
    ? 100
    : Math.max(
        270,
        Math.round(
          innerWidth <= 800 ? $('#content').clientWidth - 28 : ($('#content').clientWidth - 17) * 0.63 - 48,
        ),
      )
  const h = spark ? 38 : 234,
    l = spark ? 0 : 43,
    r = w - (spark ? 0 : 16),
    t = spark ? 3 : 10,
    b = h - (spark ? 3 : 27)
  const max = Math.max(1, ...nums) * 1.08,
    unit = 10 ** Math.floor(Math.log10(max)),
    top = (Math.ceil((max / unit) * 2) * unit) / 2
  const floor = spark ? Math.min(...nums) * 0.83 : 0
  const x = (i) => l + (r - l) * (values.length === 1 ? 0.5 : i / (values.length - 1)),
    y = (v) => b - ((v - floor) / (top - floor)) * (b - t)
  let grid = '',
    paths = '',
    points = [],
    dots = ''
  function flush() {
    if (points.length) {
      const d = 'M' + points.join(' L')
      paths +=
        '<path d="' +
        d +
        ' L' +
        points.at(-1).split(',')[0] +
        ',' +
        b +
        ' L' +
        points[0].split(',')[0] +
        ',' +
        b +
        ' Z" fill="url(#g' +
        key +
        Number(spark) +
        ')"/><path d="' +
        d +
        '" fill="none" stroke="' +
        col +
        '" stroke-width="' +
        (spark ? 2.2 : 2.7) +
        '" stroke-linejoin="round" stroke-linecap="round"/>'
      points = []
    }
  }
  if (!spark) {
    for (let i = 0; i <= 4; i++) {
      const v = (top * i) / 4,
        y0 = y(v),
        shown = key.endsWith('Fen') ? v / 100 : v
      grid +=
        '<path d="M' +
        l +
        ' ' +
        y0 +
        'H' +
        r +
        '" stroke="#e7ebf1" stroke-dasharray="4,4"/><text x="' +
        (l - 8) +
        '" y="' +
        (y0 + 4) +
        '" text-anchor="end">' +
        n(+shown.toFixed(1)) +
        '</text>'
    }
    const step = Math.max(1, Math.ceil(values.length / Math.max(3, Math.floor(w / 69))))
    values.forEach((v, i) => {
      if (i % step === 0)
        grid +=
          '<text x="' +
          x(i) +
          '" y="' +
          (b + 22) +
          '" text-anchor="middle">' +
          data.stats.trend[i].day.slice(5).replace('-', '/') +
          '</text>'
    })
  }
  values.forEach((v, i) => {
    if (v == null) {
      flush()
      return
    }
    points.push(x(i) + ',' + y(v))
    if (!spark && values.length < 45)
      dots +=
        '<circle cx="' +
        x(i) +
        '" cy="' +
        y(v) +
        '" r="3.5" fill="white" stroke="' +
        col +
        '" stroke-width="2"/>'
  })
  flush()
  return (
    '<svg class="' +
    (spark ? 'spark' : 'mainplot') +
    '" aria-label="' +
    esc(graphMetrics[key] || key) +
    '趋势" data-left="' +
    l +
    '" data-right="' +
    r +
    '" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" preserveAspectRatio="none"><defs><linearGradient id="g' +
    key +
    Number(spark) +
    '" x2="0" y2="1"><stop stop-color="' +
    col +
    '" stop-opacity=".19"/><stop offset="1" stop-color="' +
    col +
    '" stop-opacity=".015"/></linearGradient></defs><g fill="#8390a3" font-size="11">' +
    grid +
    '</g>' +
    paths +
    dots +
    '</svg>'
  )
}
function kpi(k, title, fmt, hint, i, ic) {
  return (
    '<div class="box metric" style="--fg:' +
    palette[i] +
    ';--bg:' +
    palette[i] +
    '17"><div class="flex"><span class="ico">' +
    icon(ic, 16) +
    '</span>' +
    title +
    '</div><b>' +
    fmt(data.stats.totals[k]) +
    '</b><small>' +
    hint +
    '</small>' +
    plot(k, true, palette[i]) +
    '</div>'
  )
}
function donut() {
  const key = metric,
    rows = data.stats.channels.filter((r) => r[key] > 0).sort((a, b) => b[key] - a[key])
  const total = data.stats.totals[key]
  if (!total) return '<div class="blank">暂无可比较的渠道</div>'
  const series = rows.slice(0, 4)
  if (rows.length > 4)
    series.push({ [key]: rows.slice(4).reduce((s, r) => s + r[key], 0), channel: '其他' })
  let a = 0
  const gradient = series
    .map((row, i) => {
      const b = a
      a += (row[key] / total) * 100
      return palette[i] + ' ' + b + '% ' + a + '%'
    })
    .join(',')
  return (
    '<div class="ring"><div class="circle" style="background:conic-gradient(' +
    gradient +
    ')"><div><small>有数据渠道</small><b>' +
    rows.length +
    ' 个</b></div></div></div><div class="legend">' +
    series
      .map(
        (row, i) =>
          '<div><i class="dot" style="background:' +
          palette[i] +
          '"></i>' +
          label(row.channel) +
          '<b>' +
          (key.endsWith('Fen') ? money : n)(row[key]) +
          '</b><small>' +
          percent(row[key], total) +
          '</small></div>',
      )
      .join('') +
    '</div>'
  )
}
const signed = (x) =>
  '<span class="' + (x < 0 ? 'minus' : x > 0 ? 'plus' : '') + '">' + money(x) + '</span>'
function trialSteps(t) {
  const steps = [
    ['开局', t.plays],
    ['结束', t.finishes],
    ['请求激励', t.requests],
    ['视频展示', t.shows],
    ['确认完播', t.rewards],
    ['匹配发奖', t.matchedGrants],
  ]
  const maximum = Math.max(1, ...steps.map(([, v]) => v || 0))
  return (
    '<div class="steps">' +
    steps
      .map(
        ([name, count], idx) =>
          '<div><span>' +
          name +
          '</span><i><b style="background:' +
          palette[idx < 2 ? 0 : idx < 4 ? 3 : 1] +
          ';width:' +
          Math.round(((count || 0) * 1000) / maximum) / 10 +
          '%"></b></i><strong>' +
          n(count) +
          '</strong></div>',
      )
      .join('') +
    '</div>'
  )
}
function overview() {
  const s = data.stats,
    t = s.totals
  const ads = s.channels.filter((c) => c.monetizedRows).length
  const isTrial = s.source === 'preview',
    audience = !isTrial && t.revenueFen == null && t.users != null
  const cards = isTrial
    ? (!t.plays && !t.finishes && t.requests
        ? kpi('requests', '模拟请求', n, '会话 ' + n(t.sessions), 0, 6) +
          kpi('shows', '模拟展示', n, '展示率 ' + percent(t.shows, t.requests), 1, 7)
        : kpi('plays', '开局次数', n, '会话 ' + n(t.sessions), 0, 6) +
          kpi('finishes', '结束局数', n, '结束率 ' + percent(t.finishes, t.plays), 1, 7)) +
      kpi('rewards', '模拟完播', n, '跳过 ' + n(t.skips) + ' · 异常 ' + n(t.errors), 3, 6) +
      kpi('matchedGrants', '已匹配发奖', n, '匹配率 ' + percent(t.matchedGrants, t.rewards), 2, 4)
    : audience
      ? kpi('users', '活跃人次', n, '按日报相加', 0, 7) +
        kpi('newDevices', '新增设备', n, '平台日报', 1, 6) +
        kpi('plays', '开局次数', n, '游戏埋点', 3, 7) +
        kpi('revenueFen', '广告收入', money, '等待计费日报', 2, 8)
      : kpi('revenueFen', '广告收入', money, ads + ' 个渠道有报表', 0, 8) +
        kpi('plays', '开局次数', n, '结束率 ' + percent(t.finishes, t.plays), 1, 6) +
        kpi('impressions', '计费展示', n, 'eCPM ' + money(t.ecpm == null ? null : t.ecpm * 100), 3, 7) +
        kpi('contributionFen', '配对贡献', money, '回收比 ' + rate(t.recovery), 2, 1)
  const sorted = [...s.channels].sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1))
  const table1 = isTrial
    ? funnel(s)
    : audience
      ? table(
          '平台日报',
          ['日期', '渠道', '版本', '活跃', '新增设备', '广告收入'],
          s.rows
            .filter((r) => r.users != null || r.newDevices != null)
            .slice()
            .reverse()
            .map((r) => [
              esc(r.day),
              name(r.channel),
              r.version === 'unknown' ? '未分版本' : esc(r.version),
              n(r.users),
              n(r.newDevices),
              money(r.revenueFen),
            ]),
          '多日活跃按日累加，未跨日去重',
        )
      : table(
          '渠道表现',
          [
            '发行渠道',
            '开局次数',
            '结束率',
            '广告请求',
            '完播 / 展示',
            '计费展示',
            'eCPM',
            '广告收入',
            '配对贡献',
          ],
          sorted.map((r) => [
            name(r.channel),
            n(r.plays),
            percent(r.finishes, r.plays),
            n(r.requests),
            percent(r.rewards, r.shows),
            n(r.impressions),
            money(r.ecpm == null ? null : r.ecpm * 100),
            money(r.revenueFen),
            signed(r.contributionFen),
          ]),
          '按' + graphMetrics[metric] + '排序',
        )
  const showSteps = isTrial && (t.plays || t.requests) && s.trend.filter((r) => r.plays || r.requests).length < 2
  const gap = t.unpairedRows
    ? '<div class="notice">仅计算收支配对的行。未计入贡献及回收比的支出 ' +
      money(t.unpairedSpendFen) +
      '，收入 ' +
      money(t.unpairedIncomeFen) +
      '</div>'
    : ''
  return (
    (isTrial && t.requests && !t.plays && !t.finishes ? '<div class="notice">仅收到模拟广告事件。没有开局和结束记录，无法计算结束率。演练账单与本机事件分开统计。</div>' : '') +
    gap +
    '<div class="metrics">' +
    cards +
    '</div><div class="graphs"><div class="box"><div class="bar"><h2>' +
    (showSteps
      ? '试玩事件计数</h2><small>本机模拟 · 次</small><div>'
      : graphMetrics[metric] + '趋势</h2><div class="seg">') +
    (showSteps
      ? ''
      : Object.entries(graphMetrics)
          .filter(
            ([k]) =>
              (isTrial
                ? ['plays', 'finishes', 'rewards']
                : audience
                  ? ['users', 'plays', 'finishes']
                  : ['revenueFen', 'plays', 'spendFen', 'finishes', 'users']
              ).includes(k) || k === metric,
          )
          .map(
            ([k, v]) =>
              '<button data-metric="' +
              k +
              '" class="' +
              (metric === k ? 'on' : '') +
              '">' +
              v +
              '</button>',
          )
          .join('')) +
    '</div></div><div class="chart">' +
    (showSteps ? trialSteps(t) : plot(metric)) +
    '<div class="tip" hidden></div></div></div><div class="box"><div class="bar"><h2>渠道占比</h2><small>' +
    graphMetrics[metric] +
    '</small></div>' +
    donut() +
    '</div></div>' +
    table1
  )
}
function funnel(s) {
  const rows = s.channels.filter(
    (r) => r.gameErrors || r.sessions || r.entries || r.plays || r.requests || r.grants || r.errors,
  )
  return table(
    s.source === 'preview' ? '本机试玩记录' : '激励视频回调',
    [
      '渠道',
      '进入游戏',
      '开局',
      '结束',
      '脚本异常',
      '请求',
      '展示',
      '跳过',
      '广告异常',
      '完播',
      '匹配发奖',
    ],
    rows.map((r) => [
      name(r.channel),
      n(r.entries),
      n(r.plays),
      n(r.finishes),
      n(r.gameErrors),
      n(r.requests),
      n(r.shows),
      n(r.skips),
      n(r.errors),
      n(r.rewards),
      n(r.matchedGrants),
    ]),
    s.source === 'preview' ? '使用模拟视频，不产生广告收入' : '按请求编号核对完播与发奖',
  )
}
function monetization() {
  const s = data.stats,
    t = s.totals
  return (
    '<div class="metrics">' +
    kpi('revenueFen', '广告收入', money, '平台广告日报', 0, 8) +
    kpi('otherFen', '其他净收入', money, '内购或其他分成', 1, 7) +
    kpi('spendFen', '投放支出', money, t.pairedRows + ' 行已配对', 2, 1) +
    kpi('settledFen', '已结算', money, '差额 ' + money(t.gapFen), 3, 4) +
    '</div>' +
    (s.source === 'demo'
      ? ''
      : funnel(s) +
        table(
          '广告账单与实际到账 · ' + (s.source === 'preview' ? '演练' : '业务导入'),
          ['渠道', '账单数', '扣费后应收', '到账', '差额', '未对平'],
          data.ledger
            .filter((r) => !selections.channel || r.channel === selections.channel)
            .map((r) => [
              name(r.channel),
              n(r.bills),
              money(r.expectedFen),
              money(r.paidFen),
              signed(r.gapFen),
              n(r.unmatched),
            ]),
          '截至今日的全部版本和账期，独立核算，不与日报相加',
        )) +
    table(
      '分渠道对账',
      ['渠道', '广告收入', '其他净收入', '投放支出', '回收比', '配对贡献', '结算差额', '设备次留'],
      data.notes.map((r) => [
        name(r.channel),
        money(r.revenueFen),
        money(r.otherFen),
        money(r.spendFen),
        rate(r.recovery),
        signed(r.contributionFen),
        signed(r.gapFen),
        rate(r.d1),
      ]),
    ) +
    panel(
      '核对建议',
      data.notes
        .filter((x) => x.actions.length)
        .map((x) => '<strong>' + label(x.channel) + '</strong>　' + x.actions.map(esc).join('。')),
    ) +
    panel('阅读这些数字', [
      '回收比只比较同一渠道、日期、版本内同时有支出和收入的行。未做买量用户归因。',
      '结算差额是已结算行的结算金额减已录收入。税、分账和结算时间差都可能造成偏差。',
      '演示报表按假设生成，诊断阈值仅供排查。',
    ])
  )
}
function publish() {
  const rows = data.history.filter((h) => !selections.channel || h.channel === selections.channel)
  return (
    table(
      '审核回执 · ' + (data.stats.source === 'preview' ? '本机演练' : '手工登记'),
      ['渠道', '版本', '状态', '回执', '说明', '时间'],
      data.reviews.records
        .filter((r) => !selections.channel || r.channel === selections.channel)
        .map((r) => [
          name(r.channel),
          esc(r.version),
          tag(
            {
              submitted: '已提交',
              reviewing: '审核中',
              rejected: '驳回',
              approved: '已通过',
              live: '上线',
              revised: '已修订',
              offline: '已下线',
            }[r.status],
            r.status === 'rejected' ? 'warn' : '',
          ),
          esc(r.ref),
          esc(r.note),
          esc(r.at),
        ]),
      '独立于经营统计区间，每渠道最近 100 条',
    ) +
    (data.stats.source === 'live'
      ? table(
          '平台最近读数',
          ['渠道', '结果', '读数', '变化字段', '读取时间'],
          data.reviews.platform
            .filter((r) => !selections.channel || r.channel === selections.channel)
            .map((r) => [
              name(r.channel),
              esc(r.status),
              esc(JSON.stringify(r.values)),
              esc(r.changed.join(' · ')),
              esc(r.at),
            ]),
          '读数来自 reviews sync。标记不代表审核通过或已上线',
        )
      : '') +
    table(
      '接入清单',
      ['渠道', '产物 / 上传阶段', '广告', '工具与账号准备', '文档'],
      data.channels
        .filter((c) => !selections.channel || c.key === selections.channel)
        .map((c) => [
          name(c.key),
          esc(c.output),
          tag(
            c.ad === '禁用' ? '不可用' : c.ops.ads ? '待核验' : '未启用',
            c.ad === '禁用' || !c.ops.ads ? 'dim' : 'warn',
          ),
          '<wbr>' + esc(c.issues.join(' · ') || '本地条件满足，账号待核验'),
          c.url
            ? '<a target="_blank" rel="noopener noreferrer" href="' + esc(c.url) + '">官方入口 ↗</a>'
            : '自有服务',
        ]),
    ) +
    '<div class="panel">' +
    table(
      '上传记录',
      ['渠道', '方式', '版本', '结果', '摘要', '北京时间'],
      rows.map((r) => [
        name(r.channel),
        tag(r.mode === 'sandbox' ? '本地模拟' : '外部调用', r.mode === 'sandbox' ? 'dim' : 'warn'),
        esc(r.version),
        esc(r.step || r.status),
        esc(r.sha256?.slice(0, 12)),
        new Date(r.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }),
      ]),
      '最近 100 条，独立于经营统计区间',
    ) +
    '</div>'
  )
}
function operations() {
  return (
    table(
      '当前运营配置',
      ['渠道', '修订号', '游戏公告', '积分倍率', '激励开关', '平台查询', '本机 H5'],
      data.channels
        .filter((c) => !selections.channel || c.key === selections.channel)
        .map((c) => [
          name(c.key),
          'r' + c.ops.rev,
          '<wbr>' + esc(c.ops.announcement || '—'),
          '×' + c.ops.multiplier,
          tag(c.ad === '禁用' ? '不可用' : c.ops.ads ? '本地开启' : '关闭', c.ops.ads ? 'good' : 'dim'),
          c.native.join(' · ') || '—',
          online
            ? '<a href="' +
              data.preview +
              '/play/' +
              c.key +
              '/" target="_blank" rel="noopener">试玩 ↗</a>'
            : '—',
        ]),
    ) +
    panel(
      '活动排期',
      data.channels
        .filter((c) => !selections.channel || c.key === selections.channel)
        .flatMap((c) =>
          c.campaigns.map(
            (e) =>
              label(c.key) +
              ' · ' +
              esc(e.note) +
              ' · ×' +
              e.multiplier +
              '　' +
              new Date(e.starts).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) +
              ' 至 ' +
              new Date(e.ends).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }),
          ),
        ),
    ) +
    panel('更改配置', [
      '例如 <code>lightfold ops set taptap --announcement "周末双倍积分" --multiplier 2</code>',
      '用 <code>lightfold ops history</code> 核对修订号，用 <code>lightfold ops rollback taptap 0</code> 恢复默认。',
      '未配置远程服务时，公告和倍率需随新包分发。试玩是浏览器模拟，不能证明平台端运行或广告获批。',
    ])
  )
}
function draw() {
  const s = data.stats
  $('#title').textContent = tabs[tab]
  $('#sub').textContent =
    initial.game +
    '　/　' +
    (s.source === 'demo'
      ? '模拟样本，不代表实际收益'
      : s.source === 'preview'
        ? '本机试玩，独立计数'
        : '业务库，含采集事件及导入数据') +
    '　·　' +
    new Date(data.time).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) +
    ' 更新'
  $('#nav').innerHTML = tabs
    .map(
      (t, i) =>
        '<button data-tab="' +
        i +
        '" class="' +
        (i === tab ? 'on' : '') +
        '">' +
        icon(i, 18) +
        t +
        '</button>',
    )
    .join('')
  options(
    '#channel',
    [
      ['', '全部渠道'],
      ...initial.channels
        .filter((c) => online || !initial.stats.channel || initial.stats.channel === c.key)
        .map((c) => [c.key, c.label]),
    ],
    selections.channel,
  )
  options(
    '#version',
    [['', '全部版本'], ...s.versions.map((v) => [v, v === 'unknown' ? '未分版本' : 'v' + v])],
    selections.version,
  )
  $('#filters').style.display = tab === 4 ? 'none' : 'flex'
  $('#range').textContent = tab > 1 ? '' : s.start + '  至  ' + s.end
  $('#version').hidden = tab > 1
  $('#period').style.display = tab > 1 ? 'none' : 'inline-flex'
  $('#period').innerHTML = [...new Set([7, 14, 30, initial.stats.days])]
    .filter((d) => online || d <= initial.stats.days)
    .map(
      (d) =>
        '<button class="' + (s.days === d ? 'on' : '') + '" data-days="' + d + '">' + d + ' 天</button>',
    )
    .join('')
  $('#content').innerHTML =
    tab === 0
      ? overview()
      : tab === 1
        ? monetization()
        : tab === 2
          ? publish()
          : tab === 3
            ? operations()
            : panel('访问、游戏与广告', [
                '会话和设备按匿名标识统计。同一设备在多个渠道独立计算。平台日报中的 users 是逐日逐版本平台用户量，不代表区间独立人数。',
                '次留按首次 session_start 的渠道设备分组，同一设备第二自然日再次启动才计入。当日及昨日新增不参与，缺报可能使结果偏低。',
                '结束含失败和正常结局。开局、结束和广告请求来自游戏事件。完播 / 展示使用客户端回调计数，跨日截断可能导致比例偏差。',
                '匹配发奖要求同版本、渠道、会话与请求均一致。未匹配时检查游戏是否上报 reward_grant，再核对发奖流程。',
                '计费展示与收入来自平台日报，eCPM = 广告收入元 × 1000 / 计费展示。缺报或分母为零显示 —。',
              ]) +
              panel('来源与限制', [
                '演示样本、浏览器试玩、业务数据独立保存。平台接入清单与运营配置显示本项目当前状态。',
                '外部报表用人民币分记录。收入与其他净收入只加已报项目，扣投放后贡献未扣研发、税费和其他成本。',
                '应用日志是客户端自报数据。仅用于观测，请以平台对账单为结算依据。',
                '导出明细遵循当前统计区间和筛选条件，不包含设备标识。',
              ])
  const chart = $('.mainplot')
  if (chart) {
    const tip = $('.tip')
    chart.onpointermove = (e) => {
      const r = chart.getBoundingClientRect(),
        v = (chart.viewBox.baseVal.width * (e.clientX - r.left)) / r.width
      const k = Math.min(
        s.days - 1,
        Math.max(
          0,
          Math.round(
            ((v - chart.dataset.left) / (chart.dataset.right - chart.dataset.left)) * (s.days - 1),
          ),
        ),
      )
      const row = s.trend[k]
      tip.textContent = row.day + '  ·  ' + (metric.endsWith('Fen') ? money : n)(row[metric])
      tip.hidden = false
      tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, e.clientX - r.left - 50)) + 'px'
    }
    chart.onpointerleave = () => (tip.hidden = true)
  }
}
function recalc() {
  const s = initial.stats,
    { days, channel, version } = selections
  if (days === s.days && channel === (s.channel || '') && version === (s.version || '')) {
    data = initial
    return
  }
  const ds = s.trend.slice(-days).map((x) => x.day)
  const rows = s.rows.filter(
    (r) => ds.includes(r.day) && (!channel || r.channel === channel) && (!version || r.version === version),
  )
  function totals(a) {
    const out = {}
    for (const key of [
      'sessions',
      'visits',
      'users',
      'newDevices',
      'gameErrors',
      'entries',
      'plays',
      'finishes',
      'shows',
      'requests',
      'rewards',
      'skips',
      'errors',
      'grants',
      'matchedGrants',
      'impressions',
      'revenueFen',
      'otherFen',
      'spendFen',
      'settledFen',
    ]) {
      const values = a.map((r) => r[key]).filter(Number.isFinite)
      out[key] = values.length ? values.reduce((u, v) => u + v, 0) : null
    }
    out.ecpm = out.impressions ? Math.round((1000 * out.revenueFen) / out.impressions) / 100 : null
    out.monetizedRows = a.filter((r) => r.impressions != null).length
    const paired = a.filter((r) => r.spendFen != null && (r.otherFen != null || r.revenueFen != null))
    const spent = paired.reduce((sum, r) => sum + r.spendFen, 0)
    const rev = paired.reduce((sum, r) => sum + (r.revenueFen || 0) + (r.otherFen || 0), 0)
    const missing = a.filter((r) => r.spendFen != null && r.revenueFen == null && r.otherFen == null)
    const incomeOnly = a.filter((r) => r.spendFen == null && (r.revenueFen != null || r.otherFen != null))
    out.unpairedRows = missing.length + incomeOnly.length
    out.unpairedIncomeFen = incomeOnly.length
      ? incomeOnly.reduce((v, r) => v + (r.revenueFen || 0) + (r.otherFen || 0), 0)
      : null
    out.unpairedSpendFen = missing.length ? missing.reduce((v, r) => v + r.spendFen, 0) : null
    out.pairedRows = paired.length
    out.contributionFen = paired.length ? rev - spent : null
    out.recovery = spent ? (rev * 100) / spent : null
    const settled = a.filter((r) => r.settledFen != null && (r.revenueFen != null || r.otherFen != null))
    out.gapFen = settled.length
      ? settled.reduce((sum, r) => sum + r.settledFen - (r.revenueFen || 0) - (r.otherFen || 0), 0)
      : null
    return out
  }
  const cs = s.channels
    .filter((c) => !channel || c.channel === channel)
    .map((c) => ({ channel: c.channel, ...totals(rows.filter((r) => r.channel === c.channel)) }))
  data = {
    ...initial,
    stats: {
      ...s,
      days,
      start: ds[0],
      rows,
      totals: totals(rows),
      channels: cs,
      trend: ds.map((day) => ({ day, ...totals(rows.filter((r) => r.day === day)) })),
    },
    notes: cs.map((c) => ({
      ...c,
      actions: [
        ...(c.contributionFen < 0 ? ['已录收入低于投放支出'] : []),
        ...(c.gapFen < 0 ? ['已结算行低于对应预估，复核平台账单'] : []),
        ...(c.unpairedRows ? ['有 ' + c.unpairedRows + ' 行缺对应收支，未纳入回收比'] : []),
      ],
    })),
  }
}
async function reload() {
  if (!online) {
    recalc()
    draw()
    return
  }
  const id = ++request
  try {
    const result = await (await fetch('/data?' + new URLSearchParams(selections))).json()
    if (id !== request) return
    data = result
    if (metric === 'revenueFen' && data.stats.totals.revenueFen == null && data.stats.totals.users != null)
      metric = 'users'
    draw()
  } catch {
    $('#sub').textContent = '未能更新，请检查本地服务。当前保留上次数据。'
  }
}
document.addEventListener('click', (e) => {
  const button = e.target.closest('button')
  if (!button) return
  const a = button.dataset
  if (a.tab) {
    tab = +a.tab
    draw()
  }
  if (a.metric) {
    metric = a.metric
    draw()
  }
  if (a.days) {
    selections.days = +a.days
    reload()
  }
})
for (const k of ['version', 'channel', 'source'])
  $('#' + k).onchange = (e) => {
    selections[k] = e.target.value
    if (k === 'source') {
      selections.version = ''
      metric = selections.source === 'preview' ? 'plays' : 'revenueFen'
    }
    reload()
  }
$('#refresh').onclick = reload
$('#export').onclick = () => {
  const keys = [
    'day',
    'channel',
    'version',
    'visits',
    'users',
    'newDevices',
    'sessions',
    'gameErrors',
    'entries',
    'plays',
    'finishes',
    'requests',
    'shows',
    'rewards',
    'skips',
    'errors',
    'grants',
    'matchedGrants',
    'impressions',
    'revenueFen',
    'otherFen',
    'spendFen',
    'settledFen',
  ]
  const content =
    keys.join(',') + '\n' + data.stats.rows.map((r) => keys.map((k) => r[k] ?? '').join(',')).join('\n')
  const link = document.createElement('a')
  link.download = initial.id + '-' + selections.source + '-' + data.stats.end + '.csv'
  link.href = URL.createObjectURL(new Blob(['\uFEFF' + content], { type: 'text/csv' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
draw()

let redraw
window.addEventListener('resize', () => {
  clearTimeout(redraw)
  redraw = setTimeout(draw, 100)
})
