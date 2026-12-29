'use strict'
const $ = (id) => document.getElementById(id),
  local = !!STATE.nonce
let data = STATE.data,
  tab = (typeof location !== 'undefined' && location.hash === '#accounts') || data.openAccounts ? 7 : 0,
  game = '',
  channel = '',
  chart = 'plays',
  timer,
  loading = false
const dySnapshot = !local && data.openAccounts && Object.keys(data.catalog || {}).length === 1 &&
  Object.hasOwn(data.catalog, 'toutiao')
const sources = { live: '正式记录', preview: '本机演练', demo: '演示数据' }
const title = [
  '经营总览',
  '发行中心',
  '数据分析',
  '运营活动',
  '商业化',
  '操作记录',
  '运营助手',
  '渠道连接',
  '团队跟进',
  '经营值班',
]
const actions = {
  observed: '平台核验',
  review: '人工回执',
  task: '跟进修订',
  platform: '平台日报',
  handoff: '安排交接',
  delivered: '回填交接',
  reschedule: '活动改期',
  set: '常驻公告',
  schedule: '活动排期',
  undo: '整批撤销',
  sync: '同步日报',
  daily: '导入日报',
  settlement: '导入账单',
  plan: '生成计划',
  sandbox: '模拟收包',
}
const icons = [
  'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',
  'M3 3v18h18M7 15l5-6 4 3 5-8',
  'M4 6h16v15H4zM8 3v6m8-6v6M4 11h16M8 15h3v2H8z',
  'M3 6h17v14H3z M3 7V5l14-3v4M21 11h-6v5h6z',
  'M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v6l3 2',
  'M5 4h14v12H9l-4 4z M8 8h8m-8 4h5',
  'M7 13l-2 2a4 4 0 1 0 5 5l3-3m4-6 2-2a4 4 0 1 0-5-5l-3 3M8 16l8-8',
  'M5 4h15v17H5zM8 9l2 2 3-4M9 16h7',
  'M12 3a9 9 0 1 1-.01 0M12 7v5l4 3',
]
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const date = (t) => new Date(t).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '—')
const yuan = (n) =>
  Number.isFinite(n)
    ? '¥' + (n / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '—'
const pct = (x, y) => (Number.isFinite(x) && y ? ((x * 100) / y).toFixed(1) + '%' : '—')
const sum = (a, k) => {
  const ns = a.map((x) => x[k]).filter(Number.isFinite)
  return ns.length ? ns.reduce((s, n) => s + n, 0) : null
}
const badge = (s, cls = '') => '<span class="badge ' + cls + '">' + esc(s) + '</span>'
function visibleAction(key) {
  const role = data.member?.role
  if (!role || role === 'admin') return true
  const publisher = [
    'plan',
    'sandbox',
    'handoff',
    'delivered',
    'review-one',
    'review-many',
    'zip',
    'oldzip',
  ]
  if (publisher.includes(key)) return role === 'publisher'
  if (['set', 'schedule', 'edit', 'reschedule', 'undo', 'shift-group', 'undo-group'].includes(key))
    return role === 'ops'
  if (key === 'settlement') return role === 'finance'
  if (['preview-read', 'sync', 'mixed', 'daily'].includes(key)) return role === 'finance' || role === 'ops'
  if (['read-many', 'tap', 'task-new', 'applyMany'].includes(key)) return role !== 'viewer'
  return true
}
const btn = (key, label, cls = '', v = '') =>
  !visibleAction(key)
    ? ''
    : '<button type="button" class="' +
      cls +
      '" data-do="' +
      key +
      '" data-v="' +
      esc(v) +
      '">' +
      esc(label) +
      '</button>'
const option = (k, s, sel) =>
  '<option value="' + esc(k) + '" ' + (sel ? 'selected' : '') + '>' + esc(s) + '</option>'
const panel = (name, body, more = '') =>
  '<section class="panel"><div class="row"><h2>' +
  esc(name) +
  '</h2>' +
  more +
  '</div>' +
  body +
  '</section>'
const table = (names, rows) =>
  rows.length
    ? '<div class="scroll"><table><thead><tr>' +
      names.map((k) => '<th>' + esc(k) + '</th>').join('') +
      '</tr></thead><tbody>' +
      rows.map((r) => '<tr>' + r.map((k) => '<td>' + k + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div>'
    : '<div class="empty">当前范围内没有记录</div>'
const grid = (arr) =>
  '<div class="grid">' +
  arr
    .map(
      ([k, n, h]) =>
        '<div class="tile"><div class="key">' +
        esc(k) +
        '</div><div class="value">' +
        esc(n) +
        '</div><small>' +
        esc(h) +
        '</small></div>',
    )
    .join('') +
  '</div>'
const bar = (a, b) =>
  '<div class="track"><div class="bar" style="width:' +
  Math.min(100, Math.max(0, b ? (a / b) * 100 : 0)) +
  '%"></div></div>'
const group = () =>
  data.games.filter(
    (g) => (!game || g.id === game) && (!channel || g.channels.some((c) => c.id === channel)),
  )
const channelsOf = (g) => g.channels.filter((c) => !channel || c.id === channel)
const lines = () => group().flatMap((g) => channelsOf(g).map((c) => ({ g, ...c })))
const avatar = (g) =>
  '<span class="avatar a' + (data.games.indexOf(g) % 4) + '">' + esc([...g.name][0]) + '</span>'
const link = (g) => btn('game', g.name, 'link', g.id)
const key = (x) => x.g.id + '/' + x.id
const getLine = (k) => lines().find((x) => key(x) === k)
const eachGame = (cols, fn) =>
  table(
    ['游戏', ...cols],
    group().map((g) => [avatar(g) + link(g), ...fn(g, channelsOf(g))]),
  )
const metricNames = {
  plays: '开局次数',
  sessions: '会话次数',
  finishes: '结算次数',
  requests: '广告请求',
  grants: '发奖次数',
  revenueFen: '广告收入',
  spendFen: '投放支出',
  visits: '平台访问量',
  users: '平台活跃数（日值求和）',
}
const label = (id) => esc(data.catalog[id] || id)
function funnel(cs) {
  const m = cs.map((c) => c.money),
    n = sum(m, 'requests')
  return panel(
    '广告转化',
    '<div class="bars">' +
      [
        ['请求', 'requests'],
        ['展示', 'shows'],
        ['完播', 'rewards'],
        ['匹配发奖', 'matchedGrants'],
      ]
        .map(([k, f]) => {
          const v = sum(m, f)
          return (
            '<div class="barline"><span>' +
            k +
            '</span><b>' +
            fmt(v) +
            '　<small>' +
            pct(v, n) +
            '</small></b></div>' +
            bar(v, n)
          )
        })
        .join('') +
      '</div><div class="section muted">比例按请求计算。匹配发奖需同一请求的完整事件链。</div>',
    btn('nav', '核对账款 →', 'link', 4),
  )
}
function graph(rows) {
  const v = new Map()
  for (const row of rows)
    if (Number.isFinite(row[chart])) v.set(row.day, (v.get(row.day) || 0) + row[chart])
  const money = chart.endsWith('Fen'),
    top = Math.max(0, ...v.values()),
    dates = Array.from({ length: data.days }, (_, i) =>
      new Date(Date.parse(data.start) + 86400000 * i).toISOString().slice(0, 10),
    )
  const controls =
    '<select aria-label="趋势指标" id="chart">' +
    Object.keys(metricNames)
      .map((k) => option(k, metricNames[k], chart === k))
      .join('') +
    '</select>'
  const value = (n) => (money ? yuan(n) : fmt(n))
  let graph = !v.size
    ? '<div class="empty">所选日期没有此项记录。<br>可调整周期或在商业化页面导入日报。</div>'
    : v.size === 1
      ? '<div class="empty">仅 ' +
        esc([...v.keys()][0]) +
        ' 有记录<h1>' +
        value(top) +
        '</h1>暂不推算变化趋势</div>'
      : '<div class="graph">' +
        dates
          .map(
            (d) =>
              '<div class="col" title="' +
              d +
              '　' +
              value(v.get(d)) +
              '"><span style="height:' +
              (v.has(d) ? Math.max(1, top ? (v.get(d) / top) * 100 : 0) : 0) +
              '%"></span></div>',
          )
          .join('') +
        '</div><div class="row muted"><span>' +
        data.start +
        '</span>最高 ' +
        value(top) +
        ' · 有记录 ' +
        v.size +
        ' 天<span>' +
        data.end +
        '</span></div>'
  return panel('每日趋势', graph, controls)
}
function homeView(cs, metrics, ledger, release) {
  const n = release.filter((r) => r.plan === 'blocked' || r.plan === 'failed').length,
    ready = release.filter((r) => r.sandbox).length
  const rev = ledger.filter((m) => m.revenueFen != null).length,
    rp = cs.filter((c) => c.ad !== '禁用').length
  const channelSet = [...new Set(cs.map((c) => c.id))]
    .map((id) => ({
      id,
      count: sum(
        cs.filter((c) => c.id === id).map((c) => c.metrics),
        'plays',
      ),
    }))
    .sort((a, b) => (b.count || 0) - (a.count || 0))
  return (
    grid([
      ['管理游戏', group().length, cs.length + ' 个游戏与渠道组合'],
      ['本机收包', ready + ' / ' + cs.length, n + ' 个线上计划受阻或失败'],
      ['开局次数', fmt(sum(metrics, 'plays')), '结算 ' + fmt(sum(metrics, 'finishes')) + ' 次'],
      [
        cs.some(
          (c) =>
            c.insight.compare.now.revenuePartial || (c.ad !== '禁用' && !c.insight.compare.now.revenueDays),
        )
          ? '广告收入 · 已报部分'
          : '广告收入',
        yuan(sum(ledger, 'revenueFen')),
        rev + ' / ' + rp + ' 组有收入日报',
      ],
    ]) +
    '<div class="pair">' +
    panel(
      '各渠道开局',
      channelSet
        .map(
          ({ id, count }) =>
            '<div class="rank">' +
            btn('channel', data.catalog[id], 'link', id) +
            bar(count, channelSet[0].count) +
            '<b>' +
            fmt(count) +
            '</b></div>',
        )
        .join('') || '暂无渠道',
      btn('nav', '数据分析 →', 'link', 2),
    ) +
    funnel(cs) +
    '</div>' +
    panel(
      '游戏经营明细',
      eachGame(
        ['当前版本', '本机收包', '线上阻断', '开局', '完播', '匹配发奖', '广告收入', '已知到账', ''],
        (g, x) => {
          const rows = x.map((c) => c.money)
          return [
            'v' + esc(g.version),
            x.filter((c) => c.release.sandbox).length + ' / ' + x.length,
            badge(x.filter((c) => ['blocked', 'failed'].includes(c.release.plan)).length + ' 项', 'warn'),
            fmt(
              sum(
                x.map((c) => c.metrics),
                'plays',
              ),
            ),
            fmt(sum(rows, 'rewards')),
            fmt(sum(rows, 'matchedGrants')),
            yuan(sum(rows, 'revenueFen')),
            yuan(
              sum(
                x.map((c) => c.insight.receivables),
                'receivedFen',
              ),
            ),
            btn('releaseGame', '发行详情', '', g.id),
          ]
        },
      ),
      btn('nav', '查看全部渠道 →', 'link', 1),
    )
  )
}
const planNames = {
  unchecked: '未检查',
  planned: '已生成计划',
  blocked: '受阻',
  handoff: '人工交接',
  failed: '失败',
}
const listNames = {
  unchecked: '待检查',
  draft: '资料草稿',
  missing: '未准备',
  failed: '检查失败',
  'local-checked': '本地通过',
}
function check(r) {
  const v = r.check
  if (!v || v.status === 'unavailable') return '—'
  return v.status === 'checked'
    ? {
        'tool-only': '仅检查工具',
        'offline-compile': '离线编译',
        'static-package': '静态检查',
        preflight: '归档预检',
      }[v.level] || '完成检查'
    : '未通过'
}
function releaseView(cs, rs) {
  const count = (fn) => rs.filter(fn).length
  return (
    grid([
      ['渠道任务', cs.length, '每行对应一款游戏的一个渠道'],
      ['快照校验', count((r) => r.verified), '已核对当前版本交付文件'],
      ['本机收包', count((r) => r.sandbox), '已按摘要核对本机副本'],
      ['人工交接', count((r) => r.plan === 'handoff'), '没有提交平台审核'],
    ]) +
    panel(
      '当前版本发行队列',
      table(
        [
          '游戏',
          '渠道',
          '版本',
          '交接安排',
          '人工回执 · ' + sources[data.source],
          '包来源',
          '官方检查',
          '本机收包',
          '上线计划',
          '资料',
          '操作',
        ],
        cs.map((x) => {
          const r = x.release,
            k = key(x)
          return [
            link(x.g),
            esc(x.label),
            esc(r.version),
            assignmentInfo(r),
            reviewLabel(x.connection.current) + btn('link-detail', '依据', 'link', key(x)),
            r.opsDrift
              ? badge('需重建', 'warn')
              : r.scheduleReview
                ? badge('核对排期', 'warn')
                : r.source === 'snapshot'
                  ? '交付快照'
                  : r.source === 'workspace'
                    ? '本地构建'
                    : '—',
            esc(check(r)),
            r.sandbox ? badge('通过', 'ok') : '—',
            badge(
              planNames[r.plan] || r.plan,
              r.plan === 'blocked' ? 'warn' : r.plan === 'failed' ? 'bad' : 'info',
            ),
            esc(listNames[r.listing] || r.listing),
            btn('detail', '检查 ' + r.issues.length + ' 项', '', k) +
              ' ' +
              (local && r.sha256 ? btn('zip', '下载 ZIP', 'link', k) : ''),
          ]
        }),
      ) +
        '<p class="hint">此处展示当前版本。官方结果仅沿用摘要一致的检查记录。交付快照可能早于当前代码和运营配置，请重新生成计划核对最新状态。</p>',
    )
  )
}
function analysis(cs, m, rows) {
  const sp = sum(m, 'plays'),
    end = sum(m, 'finishes')
  const cohorts = group().flatMap((g) => g.cohorts.filter((r) => !channel || r.channel === channel))
  const base = sum(cohorts, 'newDevices')
  return (
    grid([
      ['会话', fmt(sum(m, 'sessions')), '按各渠道会话相加'],
      ['开局', fmt(sp), '结算 ' + fmt(end)],
      ['结算 / 开局', pct(end, sp), '同一统计区间内的事件比值'],
      [
        '次日回访',
        data.source === 'live' ? pct(sum(cohorts, 'returned'), base) : '—',
        data.source === 'live' ? '可观察新设备 ' + fmt(base) : '模拟会话不估算真实留存',
      ],
    ]) +
    '<div class="pair">' +
    graph(rows) +
    funnel(cs) +
    '</div>' +
    panel(
      '渠道表现',
      table(
        [
          '游戏',
          '渠道',
          '平台访问',
          '活跃日值合计',
          '匿名设备',
          '会话',
          '开局',
          '结算',
          '脚本异常',
          '请求',
          '展示',
          '完播',
          '发奖',
        ],
        cs.map((c) => [
          link(c.g),
          esc(c.label),
          ...[
            'visits',
            'users',
            'devices',
            'sessions',
            'plays',
            'finishes',
            'gameErrors',
            'requests',
            'shows',
            'rewards',
            'grants',
          ].map((k) => fmt(c.metrics[k])),
        ]),
      ) +
        '<p class="hint">平台日活逐日求和。同一设备跨天可能重复，不能作为周期独立用户。匿名设备仅在单游戏、单渠道内去重。</p>',
    ) +
    panel(
      '版本与日期',
      table(
        ['日期', '游戏', '渠道', '版本', '开局', '结算', '完播', '发奖', '广告收入'],
        rows
          .slice()
          .sort((a, b) => b.day.localeCompare(a.day))
          .slice(0, 400)
          .map((r) => [
            esc(r.day),
            esc(r.game),
            label(r.channel),
            r.version === 'unknown' ? '全版本' : esc(r.version),
            fmt(r.plays),
            fmt(r.finishes),
            fmt(r.rewards),
            fmt(r.grants),
            yuan(r.revenueFen),
          ]),
      ),
      '<span>最多显示最近 400 行</span>',
    )
  )
}
function opsView(cs) {
  const batch = group().flatMap((g) =>
    g.batches.filter((b) => !channel || b.channels.includes(channel)).map((b) => ({ g, ...b })),
  )
  const windows = cs.flatMap((c) => [c.ops.active, ...c.ops.upcoming].filter(Boolean).map((w) => [c, w]))
  return (
    panel(
      '当前生效配置',
      table(
        ['游戏', '渠道', '公告', '积分倍率', '本地激励', '修订', '配置状态', '操作'],
        cs.map((c) => [
          link(c.g),
          esc(c.label),
          esc(c.ops.announcement || '无公告'),
          '× ' + c.ops.multiplier,
          c.ops.ads ? '配置开启' : '关闭',
          'r' + c.ops.rev,
          c.release.opsDrift
            ? badge('静态包需重建', 'warn')
            : c.release.scheduleReview
              ? badge('核对排期', 'warn')
              : badge(c.ops.active ? '活动生效中' : '常驻配置', 'ok'),
          local ? btn('edit', '调常驻', 'link', key(c)) : '—',
        ]),
      ) +
        '<p class="hint">变更保存在所选本地项目。静态包需要重建并重新发布。使用远程配置的游戏下次启动时读取。此页面不切换广告开关。</p>',
    ) +
    panel(
      '活动日历',
      table(
        ['游戏', '渠道', '开始时间', '结束时间', '公告', '倍率'],
        windows.map(([c, w]) => [
          link(c.g),
          esc(c.label),
          date(w.from),
          date(w.until),
          esc(w.announcement),
          '× ' + w.multiplier,
        ]),
      ),
      '<span>进行中与待开始 · 北京时间</span>',
    ) +
    panel(
      '可追溯批次',
      table(
        ['游戏', '批次', '类型', '公告与时间', '渠道', '状态', '操作'],
        batch.map((b) => [
          link(b.g),
          '#' + b.id + traceGroup(b.g, b.id),
          actions[b.kind] || '运营配置',
          batchInfo(b),
          b.channels.map(label).join('、'),
          b.undone ? '已撤销' : b.canUndo ? badge('可撤销', 'ok') : esc(b.reason),
          local && b.canUndo ? batchButtons(b) : '—',
        ]),
      ),
    )
  )
}
function viewScope() {
  return JSON.stringify([data.member?.name, data.member?.role, data.games.map((g) => g.id)])
}
function rememberView() {
  if (!local) return
  const { source, days, end, version } = data
  try {
    history.replaceState(
      { scope: viewScope(), tab, game, channel, query: { source, days, end, version: version || '' } },
      '',
    )
  } catch {}
}
async function resumeView() {
  if (
    !local ||
    typeof history === 'undefined' ||
    performance.getEntriesByType('navigation')[0]?.type !== 'reload'
  )
    return render()
  const view = history.state
  if (!view || view.scope !== viewScope() || !Number.isInteger(view.tab) || !title[view.tab])
    return render()
  try {
    const { source, days, end, version } = view.query
    data = await api('data?' + new URLSearchParams({ source, days, end, version }))
    tab = view.tab
    if (data.games.some((g) => g.id === view.game)) game = view.game
    channel = view.channel
  } catch {
    toast('无法恢复原筛选条件，已回到默认范围')
  }
  render()
}
function render() {
  if (dySnapshot) return renderDySnapshot()
  $('title').textContent = title[tab]
  $('state').textContent = local ? '本机工作台' : '只读快照'
  if (data.member)
    $('state').innerHTML = esc(data.member.name + ' · ' + data.member.label) + ' ' + btn('signout', '退出')
  $('reload').hidden = !local
  $('nav').innerHTML = title
    .map((t, i) => [t, i])
    .sort(
      (a, b) => [0, 9, 7, 1, 2, 3, 4, 8, 6, 5].indexOf(a[1]) - [0, 9, 7, 1, 2, 3, 4, 8, 6, 5].indexOf(b[1]),
    )
    .map(
      ([t, i]) =>
        '<button data-do="nav" data-v="' +
        i +
        '" class="' +
        (tab === i ? 'sel' : '') +
        '"><svg viewBox="0 0 24 24"><path d="' +
        icons[i] +
        '"></path></svg>' +
        t +
        '</button>',
    )
    .join('')
  $('count').textContent = data.games.length
  $('library').innerHTML =
    btn('game', '全部游戏', game ? '' : 'sel', '') +
    data.games
      .map(
        (g) =>
          '<button class="' +
          (game === g.id ? 'sel' : '') +
          '" data-do="game" data-v="' +
          esc(g.id) +
          '">' +
          avatar(g) +
          esc(g.name) +
          '</button>',
      )
      .join('')
  $('game').innerHTML =
    option('', '全部游戏', !game) + data.games.map((g) => option(g.id, g.name, game === g.id)).join('')
  const all = data.games.find((g) => g.id === game)?.channels.map((c) => c.id) || Object.keys(data.catalog)
  if (!all.includes(channel)) channel = ''
  $('channel').innerHTML =
    option('', '全部渠道', !channel) + all.map((c) => option(c, data.catalog[c], channel === c)).join('')
  rememberView()
  $('source').value = data.source
  const versions = new Set(data.games.flatMap((g) => g.versions))
  if (data.version) versions.add(data.version)
  $('version').innerHTML =
    option('', '全部版本', !data.version) +
    [...versions]
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .map((v) => option(v, v === 'unknown' ? '未区分版本' : v, data.version === v))
      .join('')
  if (!$('days').querySelector('option[value="' + data.days + '"]'))
    $('days').innerHTML += option(data.days, data.days + ' 天', true)
  $('days').value = data.days
  $('end').value = data.end
  const now = [1, 3, 5].includes(tab)
  const cs = lines()
  const dyWindow = tab === 7 && data.source === 'live' && cs.some((c) => c.id === 'toutiao')
  const reportWindow = dyWindow || (tab === 7 && data.source === 'live' && cs.some(wxEnabled))
  for (const id of ['source', 'days', 'version', 'end']) {
    $(id).disabled = !local
    $(id).parentElement.style.display =
      now ||
      (tab === 9 && id === 'days') ||
      ([7, 8].includes(tab) && id !== 'source' && !(tab === 8 && id === 'end') &&
        !(reportWindow && ['days', 'end'].includes(id)))
        ? 'none'
        : ''
  }
  $('crumb').textContent =
    'Lightfold　/　' +
    (data.games.find((g) => g.id === game)?.name || '全部游戏') +
    '　/　' +
    (channel ? data.catalog[channel] : '全部渠道')
  const live = data.source === 'live'
  $('scope').innerHTML =
    (now
      ? badge('本地工作区', 'info') + '　按项目当前版本展示，不受统计时间范围影响。'
      : badge(sources[data.source], live ? 'info' : 'warn') +
        '　' +
        esc(data.start) +
        ' 至 ' +
        esc(data.end) +
        '　' +
        (live ? '含本地采集与导入记录，到账以凭证为准。' : '仅供验证，金额不代表真实收入。')) +
    '　' +
    (!local ? '快照生成于 ' : '更新于 ') +
    date(data.at)
  if ([7, 8].includes(tab))
    $('scope').innerHTML =
      badge(sources[data.source], live ? 'info' : 'warn') +
      '　' +
      (tab === 7
        ? reportWindow
          ? '经营数据按所选日期展示，渠道台账显示最近一次核验。'
          : '按最新核验和人工登记展示，独立于统计窗口。'
        : '跟进跨日期和版本保留，已关联账款按所选截止日更新。') +
      '　更新于 ' +
      date(data.at)
  $('errors').innerHTML = data.errors
    .map((e) => '<p class="notice">' + esc(e.id) + '　' + esc(e.error) + '</p>')
    .join('')
  let buttons = ''
  if (local) {
    if (tab === 7)
      buttons =
        (data.source === 'demo' ? '' : btn('review-many', '导入回执')) +
        (live ? btn('preview-read', '预览合入日报') + btn('read-many', '批量只读核验', 'primary') : '')
    if (tab === 1)
      buttons =
        btn('handoff', '安排交接') +
        btn('delivered', '回填交接') +
        btn('plan', '生成发行计划') +
        btn('sandbox', '构建并模拟收包', 'primary')
    if (tab === 3) buttons = btn('set', '修改常驻配置') + btn('schedule', '新建活动', 'primary')
    if ([0, 2, 4].includes(tab) && live) buttons = btn('sync', '只读同步', 'primary')
    if ([0, 2, 4].includes(tab) && data.source !== 'demo')
      buttons +=
        btn('mixed', '批量导入') +
        btn('daily', '导入日报') +
        (tab === 4 ? btn('settlement', '导入账单') : '')
  }
  if (local && [0, 2, 4, 6].includes(tab)) buttons = btn('yesterday', '昨日复盘') + buttons
  if (local && dyWindow) buttons = btn('dy-recent', '近 14 天') + buttons
  if (dyWindow && dyExports(cs).length) buttons += btn('dy-export', '导出抖音日报 CSV')
  if ([0, 2, 4].includes(tab)) buttons += btn('csv', '导出汇总')
  if (tab === 9) {
    $('scope').innerHTML =
      badge(sources[data.source], live ? 'info' : 'warn') +
      '　截至 ' +
      esc(data.end) +
      ' · 按日值班，回看近七天。' +
      (live ? '核验读数仅辅助分析，不改日报。' : '金额和事件用于演练。')
    if (data.duty)
      buttons =
        btn('duty-json', '导出七日记录') +
        (local && data.member?.role !== 'viewer' ? btn('save-duty', '保存当日值班', 'primary') : '')
  }
  if (tab === 0 && data.duty) buttons = btn('nav', '经营值班', 'primary', 9) + buttons
  $('actions').innerHTML = buttons
  const m = cs.map((c) => c.metrics),
    l = cs.map((c) => c.money),
    r = cs.map((c) => c.release)
  const rows = group().flatMap((g) =>
    g.rows.filter((q) => !channel || q.channel === channel).map((q) => ({ ...q, game: g.name })),
  )
  const logs = group()
    .flatMap((g) => g.audit.map((a) => ({ ...a, g })))
    .sort((a, b) => b.at.localeCompare(a.at))
  $('channel').parentElement.style.display = tab === 5 ? 'none' : ''
  const view = () =>
    [
      () => quickBrief(cs) + homeView(cs, m, l, r) + assistantPanel(cs, true),
      () => releaseBoard(cs),
      () => compareView(cs) + analysis(cs, m, rows),
      () => groupBoard() + opsView(cs),
      () => financeView(cs, l),
      () =>
        panel(
          '本机执行记录',
          table(
            ['时间', '游戏', '操作', '说明'],
            logs.map((a) => [
              date(a.at),
              link(a.g),
              esc(actions[a.kind] || a.kind),
              esc(a.detail) + traceGroup(a.g, null, a.detail),
            ]),
          ),
          '<span>每款游戏最近 100 次工作台操作</span>',
        ),
      () => assistantPanel(cs, false),
      () => connectionView(cs),
      () => tasksView(cs),
      () => dutyBoard(cs),
    ][tab]()
  $('content').innerHTML =
    (cs.length ? view() : '<p class="empty">未找到匹配游戏</p>') +
    (!now && ![7, 8, 9].includes(tab) && !rows.length
      ? '<div class="notice">此范围暂无事件或日报。请检查来源和日期，或导入该游戏的渠道数据。</div>'
      : '') +
    (!local && tab !== 0
      ? '<div class="hint">当前是只读快照。要下载渠道包、预览变更或对账，请在项目目录运行 <code>lightfold hub</code> 启动本地工作台。</div>'
      : '')
  if ($('chart'))
    $('chart').onchange = (e) => {
      chart = e.target.value
      render()
    }
}
function toast(text) {
  clearTimeout(timer)
  $('toast').textContent = text
  $('toast').hidden = false
  timer = setTimeout(() => ($('toast').hidden = true), 4200)
}
async function api(route, input) {
  if (!local) throw Error('只读快照')
  const h = await fetch('/' + route, {
    headers: { 'X-Hub-Session': STATE.nonce, 'Content-Type': 'application/json' },
    ...(input ? { method: 'POST', body: JSON.stringify(input) } : {}),
  })
  if (h.ok && route.startsWith('zip?')) return h.blob()
  const r = await h.json()
  if (!h.ok) throw Error(r.error || '请求失败')
  return r
}
async function refresh(changed) {
  if (dySnapshot) return dySelectWindow(changed)
  if (!local) return
  const p = new URLSearchParams({
    source: $('source').value,
    end: $('end').value,
    days: $('days').value,
    version: $('version').value,
  })
  data = await api('data?' + p)
  render()
}
function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 20000)
}
function csv() {
  const keys = [
    'visits',
    'users',
    'devices',
    'sessions',
    'plays',
    'finishes',
    'requests',
    'shows',
    'rewards',
    'grants',
    'matchedGrants',
    'errors',
    'impressions',
    'revenueFen',
    'spendFen',
    'billedFen',
    'receivedFen',
    'outstandingFen',
    'knownReceivedFen',
    'knownShortFen',
    'missingProofFen',
    'excessFen',
    'missingBills',
  ]
  const escCsv = (v) =>
    '"' +
    String(v ?? '')
      .replace(/^\s*[=+\-@\t\r]/, (a) => "'" + a)
      .replaceAll('"', '""') +
    '"'
  const rows = lines().map((x) => [
    data.source,
    data.start,
    data.end,
    data.version || 'all',
    x.g.id,
    x.g.name,
    x.id,
    ...keys.slice(0, -5).map((k) => (Object.hasOwn(x.money, k) ? x.money[k] : x.metrics[k])),
    ...['receivedFen', 'shortFen', 'unknownFen', 'overFen', 'missing'].map((k) => x.insight.receivables[k]),
  ])
  const text = [['source', 'start', 'end', 'version', 'game', 'name', 'channel', ...keys], ...rows]
    .map((row) => row.map(escCsv).join(','))
    .join('\r\n')
  download(
    new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }),
    'lightfold-' + data.source + '-' + data.end + '.csv',
  )
}
function modal(name, html) {
  clearTimeout(timer)
  $('toast').hidden = true
  $('modalTitle').textContent = name
  $('warn').textContent = ''
  $('form').innerHTML = html
  if (!$('modal').open) $('modal').showModal()
  $('modal').scrollTop = 0
}
function details(x, money) {
  const r = x.release
  let text = money
    ? '广告回调与账款分开记录。以下仅基于已导入日报、账单及本机事件核对。'
    : '发行版本 ' +
      r.version +
      ' · ' +
      (r.ads ? '包内激励配置开启' : '无激励或待构建') +
      ' · 线上状态未验证'
  const issues = money ? x.money.issues : r.issues
  modal(
    x.g.name + ' / ' + x.label,
    (x.canRead && local ? btn('tap', '只读核验 TapTap 版本与广告', 'primary', x.g.id) : '') +
      '<p class="hint">' +
      esc(text) +
      '</p>' +
      (!money && r.sha256
        ? '<p>' + fmt(Math.ceil(r.bytes / 1024)) + ' KiB　·　SHA-256</p><code>' + esc(r.sha256) + '</code>'
        : '') +
      (issues.length
        ? '<h3 class="section">待核对项目</h3>' +
          issues.map((s) => '<div class="minicard">' + esc(s) + '</div>').join('')
        : '<p>当前检查没有发现额外问题。</p>'),
  )
}
function choose(kind, line) {
  const id = line?.g.id || game || group()[0]?.id
  if (!id) throw Error('请先选择项目')
  const ops = ['schedule', 'set'].includes(kind),
    delivery = ['plan', 'sandbox'].includes(kind),
    sync = kind === 'sync'
  let html =
    '<label>游戏<select name="game" id="target">' +
    data.games.map((h) => option(h.id, h.name + ' · ' + h.id, h.id === id)).join('') +
    '</select></label><div id="fields"></div>'
  modal(
    actions[kind],
    '<form id="edit">' +
      html +
      '<div class="actions"><button type="submit" class="primary">' +
      (delivery ? '执行本地任务' : sync ? '读取并预览' : '预览变更') +
      '</button></div></form>',
  )
  function fields() {
    const g = data.games.find((g) => g.id === $('target').value)
    const picked = line?.id || channel
    const c = g.channels.find((x) => x.id === picked)
    const list = g.channels
      .map(
        (x) =>
          '<label><input type="checkbox" name="channels" value="' +
          esc(x.id) +
          '" ' +
          (picked === x.id || (!c && delivery) ? 'checked' : '') +
          '>' +
          esc(x.label) +
          '</label>',
      )
      .join('')
    let content = ''
    if (ops || delivery) {
      content =
        '<div class="row">目标渠道' +
        btn('all', '全选 / 取消', 'link') +
        '</div><div class="choices">' +
        list +
        '</div>'
      if (ops) {
        content +=
          '<label>公告<input name="announcement" maxlength="48" placeholder="不修改请留空" ' +
          (kind === 'schedule' ? 'required' : '') +
          '></label><label>积分倍率<select name="multiplier">' +
          (kind === 'set' ? option('', '保持原值') : '') +
          Array.from({ length: 10 }, (_, n) => option(n + 1, '× ' + (n + 1))).join('') +
          '</select></label>'
        if (kind === 'schedule')
          content +=
            '<label>开始时间（北京时间）<input required name="from" type="datetime-local"></label><label>结束时间（北京时间）<input required name="until" type="datetime-local"></label>'
        if (kind === 'set')
          content +=
            '<label style="display:block"><input style="width:auto" type="checkbox" name="clear">清空所选渠道公告</label>'
        content +=
          '<p class="hint">保留广告开关。变更只写入当前本地项目，静态包需重建后发布。已排期的活动在活动期间优先生效。</p>'
      } else
        content +=
          '<p class="hint">按现有工作区重新构建并检查目标渠道。模拟收包只写入本机。不会上传、提审或更改线上版本。</p>'
    } else if (sync) {
      const links = [
        ['taptap', 'stats', 'TapTap · 设备'],
        ['wechat', 'ads', '微信 · 广告'],
        ['toutiao', 'ads', '抖音 · 广告'],
        ['toutiao', 'stats', '抖音 · 行为'],
      ].filter(([ch]) => g.channels.some((c) => c.id === ch))
      const yesterday = new Date(Date.now() + 28800000 - 86400000).toISOString().slice(0, 10)
      content =
        '<label>同步内容<select required name="link">' +
        links.map(([ch, m, s]) => option(ch + '/' + m, s, ch === picked)).join('') +
        '</select></label><label>截止日期<input type="date" name="end" value="' +
        yesterday +
        '" max="' +
        yesterday +
        '" required></label><label>天数<input name="days" type="number" min="1" max="90" value="7" required></label><p class="hint">使用已有渠道凭据执行只读查询。核对预览后才会更新本机正式记录。平台数据未必分版本。</p>'
    } else {
      const fmt = kind === 'daily' ? '日报 JSON 数组，金额单位为分' : '账单及流水 CSV，金额单位为分'
      const example =
        kind === 'daily'
          ? '[{"game":"' +
            g.id +
            '","source":"' +
            data.source +
            '","day":"' +
            data.end +
            '","channel":"' +
            (c?.id || g.channels[0].id) +
            '","version":"unknown","impressions":1000,"revenueFen":1200}]'
          : 'source,game,channel,type,id,billId,day,start,end,currency,amountFen,feeFen'
      content =
        '<p class="hint">目标分区　' +
        esc(sources[data.source]) +
        '　·　' +
        esc(g.id) +
        '<br>日报未含游戏或来源时按此选择归属。不要把测试数字导入正式记录。</p><label>' +
        fmt +
        '<input type="file" id="upload" accept=".json,.csv"></label><label>也可粘贴内容<textarea required name="data" id="text" placeholder="' +
        esc(example) +
        '"></textarea></label><small>请求上限 2 MiB。日报按日期、渠道和版本合并。账单仅新增，重复单据跳过。</small>'
    }
    $('fields').innerHTML = content
    if ($('upload'))
      $('upload').onchange = async (e) => {
        const f = e.target.files[0]
        if (f) {
          if (f.size > 2000000) {
            $('warn').textContent = '文件超过 2 MB'
            return
          }
          $('text').value = await f.text()
        }
      }
  }
  fields()
  $('target').onchange = fields
  $('edit').onsubmit = (e) => {
    e.preventDefault()
    guard(async () => {
      const f = new FormData(e.target),
        game = f.get('game'),
        input = { kind }
      if (ops || delivery) input.channels = f.getAll('channels')
      if (ops) {
        if (f.has('clear') || f.get('announcement'))
          input.announcement = f.has('clear') ? '' : f.get('announcement')
        if (f.get('multiplier')) input.multiplier = Number(f.get('multiplier'))
        if (kind === 'schedule') for (const k of ['from', 'until']) input[k] = f.get(k) + ':00+08:00'
      }
      if (delivery) {
        const result = await api('release', { game, input })
        await refresh()
        modal(
          '本地任务结果',
          table(
            ['渠道', '发行计划', '本机收包'],
            result.items.map((r) => [
              label(r.channel),
              esc(planNames[r.plan] || r.plan),
              r.sandbox ? '通过' : '—',
            ]),
          ) + '<p class="hint">具体阻断见发行中心的渠道检查。未执行任何线上写入。</p>',
        )
        return
      }
      if (sync) {
        const [c, m] = f.get('link').split('/')
        Object.assign(input, { channel: c, metric: m, end: f.get('end'), days: Number(f.get('days')) })
      } else if (!ops)
        Object.assign(input, {
          source: data.source,
          data: kind === 'daily' ? JSON.parse(f.get('data')) : f.get('data'),
        })
      await preview(game, input)
    })
  }
}
async function preview(game, input) {
  const { ticket, result: r } = await api('preview', { game, input })
  const name = data.games.find((g) => g.id === game).name
  const ops = r.items
  let html =
    '<p class="hint">' +
    esc(name) +
    ' · ' +
    esc(game) +
    '　/　' +
    esc(actions[input.kind]) +
    '　/　' +
    (ops ? '本地运营配置' : esc(sources[r.source])) +
    '</p>'
  if (ops) {
    for (const v of ops) {
      const format = (s) =>
        esc(s.base.announcement || '无公告') +
        ' ×' +
        s.base.multiplier +
        [s.active, ...s.upcoming]
          .filter(Boolean)
          .map(
            (a) =>
              '<br><small>' +
              date(a.from) +
              ' 至 ' +
              date(a.until) +
              '　' +
              esc(a.announcement) +
              ' ×' +
              a.multiplier +
              '</small>',
          )
          .join('')
      html +=
        '<h3>' +
        label(v.channel) +
        '</h3><div class="hint">原配置　' +
        format(v.before) +
        '<hr>新配置　' +
        format(v.after) +
        '</div>'
    }
    html += '<div class="notice">以上时间均为北京时间。静态包需重建。只修改本地项目，不会推送到平台。</div>'
  } else {
    html +=
      '<p>' +
      r.rows +
      ' 条记录，新增 ' +
      r.inserted +
      '，更新 ' +
      r.updated +
      '，重复 ' +
      r.duplicates +
      '</p>'
    if (r.changes.length)
      html += table(
        ['渠道', '日期', '版本', '指标', '变更前', '变更后'],
        r.changes.map((q) => [
          label(q.channel),
          esc(q.day),
          esc(q.version),
          esc(q.field),
          fmt(q.before),
          fmt(q.after),
        ]),
      )
    if (r.summary?.length)
      html += table(
        ['渠道', '单据日期', '新增应收', '本批费用', '新增到账'],
        r.summary.map((q) => [
          label(q.channel),
          esc(q.from) + ' 至 ' + esc(q.until),
          yuan(q.billedFen),
          yuan(q.feeFen),
          yuan(q.receivedFen),
        ]),
      )
    html +=
      '<div class="hint">' +
      esc(r.note) +
      ' 日报中 Fen 字段单位为分。确认后只写入所选游戏的本地账本。</div>'
  }
  modal(
    '核对本次变更',
    html +
      '<div class="actions">' +
      btn('cancel', '取消') +
      btn('confirm', '确认写入本地', 'primary', ticket) +
      '</div>',
  )
}
async function guard(task) {
  if (loading) return
  loading = true
  $('warn').textContent = ''
  const active = document.activeElement
  if (active?.tagName === 'BUTTON') active.disabled = true
  try {
    await task()
  } catch (e) {
    if ($('modal').open) $('warn').textContent = e.message
    else toast(e.message)
  } finally {
    if (active?.tagName === 'BUTTON') active.disabled = false
    loading = false
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]')
  if (!b) return
  const k = b.dataset.do,
    v = b.dataset.v
  guard(async () => {
    if (await deskClick(k, v)) return
    if (k === 'nav') {
      tab = +v
      if (tab === 5) channel = ''
      render()
    }
    if (k === 'game' || k === 'releaseGame') {
      game = v
      if (tab !== 7 || k === 'releaseGame') channel = ''
      if (k === 'releaseGame') tab = 1
      render()
    }
    if (k === 'channel') {
      channel = v
      render()
    }
    if (['detail', 'money'].includes(k)) details(getLine(v), k === 'money')
    if (k === 'tap') {
      const q = await api('read-tap', { game: v })
      const versions = q.versions
      modal(
        'TapTap · 只读核验',
        '<p class="hint">仅查询平台已存在的版本及广告配置。未核验上传权限、广告填充或结算。</p><h3>广告配置</h3>' +
          (q.ad
            ? q.ad.issues.length
              ? q.ad.issues.map((s) => '<p>' + esc(s) + '</p>').join('')
              : '平台设置匹配，待真机验证'
            : '暂时无法读取') +
          '<h3 class="section">版本记录</h3>' +
          (versions
            ? table(
                ['版本编号', '包大小', '风险审核状态'],
                versions.list.map((x) => [esc(x.versionId), fmt(x.bytes) + ' B', esc(x.risk ?? '—')]),
              )
            : '未能读取。请核对渠道绑定和已有授权。'),
      )
    }
    if (k === 'csv') csv()
    if (['set', 'schedule', 'plan', 'sandbox', 'daily', 'settlement', 'sync'].includes(k)) choose(k)
    if (k === 'edit') choose('set', getLine(v))
    if (k === 'undo') {
      const [g, id] = v.split('/')
      await preview(g, { kind: 'undo', id: +id })
    }
    if (k === 'confirm') {
      await api('confirm', { ticket: v })
      $('modal').close()
      await refresh()
      toast('已写入本地工程，可在操作记录中核对')
    }
    if (k === 'all') {
      const inputs = [...document.querySelectorAll('#fields input[name=channels]')]
      const on = !inputs.every((i) => i.checked)
      inputs.forEach((i) => (i.checked = on))
    }
    if (k === 'cancel') $('modal').close()
    if (k === 'zip') {
      const x = getLine(v)
      const blob = await api(
        'zip?' + new URLSearchParams({ game: x.g.id, channel: x.id, sha256: x.release.sha256 }),
      )
      download(blob, x.g.id + '-' + x.id + '-' + x.release.version + '.zip')
    }
  })
})
$('game').onchange = (e) => {
  game = e.target.value
  if (tab !== 7) channel = ''
  queueScope = ''
  render()
}
$('channel').onchange = (e) => {
  channel = e.target.value
  queueScope = ''
  render()
}
for (const k of ['days', 'end', 'version', 'source'])
  $(k).onchange = () =>
    guard(async () => {
      if (k === 'source') $('version').value = ''
      try {
        await refresh(k)
      } catch (e) {
        render()
        throw e
      }
    })
$('dismiss').onclick = () => $('modal').close()
$('reload').onclick = () =>
  guard(async () => {
    await refresh()
    toast('工作台已刷新')
  })
/* WORK */
resumeView()
