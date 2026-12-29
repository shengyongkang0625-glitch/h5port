const dutyRoles = { publisher: '发行', ops: '运营', finance: '商业化' }
let dutyRole = '',
  dutyDay = '',
  dutyAll = false
function reviewRef(x) {
  const base = 'review/' + x.g.version
  const current = x.connection.current
  if (!current) return base
  const suffix = '/' + Date.parse(current.at)
  const related = x.g.tasks.filter(
    (t) => t.channel === x.id && (t.ref === base || t.ref.startsWith(base + '/')),
  )
  const matched = related.find((t) => t.ref === base + suffix)
  if (matched) return matched.ref
  const original = related.find((t) => t.ref === base)
  if (
    related.length &&
    (!original ||
      (original.status === 'done' && !original.evidence.includes(approvalNames[current.status])))
  )
    return base + suffix
  return base
}
function dutyScope(cs) {
  const matches = (x) => cs.some((c) => key(c) === x.game + '/' + x.channel)
  return { routes: data.duty.routes.filter(matches), archive: data.duty.archive.filter(matches) }
}
function dutyBoard(cs) {
  const d = data.duty
  if (!d) return panel('经营值班', '<p>请选择正式记录或本机演练，统计日需在今天或之前。</p>')
  const { routes, archive } = dutyScope(cs)
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.parse(d.end) - (6 - i) * 86400000).toISOString().slice(0, 10),
  )
  if (!days.includes(dutyDay)) dutyDay = ''
  if (!dutyRole) dutyRole = dutyRoles[data.member?.role] ? data.member.role : 'all'
  const timeline =
    '<div class="dutyTimeline">' +
    days
      .map((day) => {
        const saved = archive.filter((x) => x.end === day)
        const n = saved.flatMap((x) => x.signals).filter((a) => a.level === 1).length
        return (
          '<button data-do="shift-date" data-v="' +
          day +
          '" class="' +
          (dutyDay === day ? 'chosen' : '') +
          '" ' +
          (!saved.length ? 'disabled' : '') +
          '><small>' +
          day.slice(5) +
          '</small><strong>' +
          (saved.length ? n + ' 项' : '—') +
          '</strong><small>' +
          (saved.length ? '优先复核' : '无存档') +
          '</small></button>'
        )
      })
      .join('') +
    '</div>'
  const current = dutyDay ? archive.filter((a) => a.end === dutyDay) : routes
  const signals = current
    .flatMap((x) => x.signals)
    .filter((a) => dutyRole === 'all' || a.role === dutyRole)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.impact || 0) - (a.impact || 0) ||
        Number(a.state === 'continuing') - Number(b.state === 'continuing') ||
        a.game.localeCompare(b.game, 'en') ||
        a.channel.localeCompare(b.channel, 'en') ||
        a.id.localeCompare(b.id, 'en'),
    )
  const groups = new Map(),
    counts = {}
  for (const a of signals) {
    const tag = [a.role, a.game, a.channel].join('/')
    if (!groups.has(tag)) {
      counts[a.role] = (counts[a.role] || 0) + 1
      if (!dutyAll && counts[a.role] > 3) continue
      groups.set(tag, [])
    }
    groups.get(tag).push(a)
  }
  const head = panel(
    '七日值班记录',
    timeline +
      '<small>点击日期查看当时保存的最新修订。' +
      (dutyDay ? '正在回看 ' + esc(dutyDay) + '。' : '当前分析截至 ' + esc(d.end) + '。') +
      '时间按北京时间。</small>',
    btn('shift-date', '当前分析', dutyDay ? '' : 'primary', ''),
  )
  const filters =
    '<div class="chips">' +
    Object.entries({ all: '全部岗位', ...dutyRoles })
      .map(([role, label]) => btn('shift-role', label, dutyRole === role ? 'primary' : '', role))
      .join('') +
    btn('shift-list', dutyAll ? '只看岗位前三' : '全部线索 ' + signals.length, 'link') +
    '</div>'
  function entry(a) {
    const c = getLine(a.game + '/' + a.channel)
    if (!c) return ''
    const label =
      { new: '新发现', continuing: '持续', updated: '已变更', backfilled: '补报待核' }[a.state] || '待核'
    const ref = ['reject', 'offline', 'approved', 'review', 'revised'].includes(a.code)
      ? reviewRef(c)
      : 'shift/' + a.id
    const actions = dutyDay
      ? ''
      : (a.role === 'publisher'
          ? btn('shift-link', '渠道依据', 'link', key(c))
          : btn('look', '查看明细', 'link', a.category + '/' + key(c))) +
        ' ' +
        taskButton(
          c,
          ref,
          a.title,
          a.evidence.slice(0, 460),
          a.role === 'publisher' ? c.g.version : data.version || 'all',
        )
    return (
      '<article><div class="cardTop">' +
      badge(dutyRoles[a.role], 'info') +
      ' ' +
      badge(label, a.state === 'backfilled' ? 'ok' : a.level === 1 ? 'warn' : '') +
      '<b>' +
      esc(c.g.name) +
      ' · ' +
      esc(c.label) +
      '</b></div><strong>' +
      esc(a.title) +
      '</strong><p>' +
      esc(a.evidence) +
      '</p><p class="next">' +
      esc(a.next) +
      '</p>' +
      actions +
      '</article>'
    )
  }
  const cards =
    '<div class="dutyCards">' +
    [...groups.values()]
      .map(
        (group) =>
          '<div>' +
          entry(group[0]) +
          (group.length > 1
            ? '<details><summary>同渠道另有 ' +
              (group.length - 1) +
              ' 条</summary>' +
              group.slice(1).map(entry).join('') +
              '</details>'
            : '') +
          '</div>',
      )
      .join('') +
    '</div>'
  const suggestions = panel(
    dutyDay ? '当日优先事项 · ' + dutyDay : '今日先处理',
    filters + (groups.size ? cards : '<p class="empty">没有匹配的值班提醒，请同时核对报表覆盖。</p>'),
  )
  const notable = current
    .flatMap((x) => x.changes || [])
    .filter((a) => !['new', 'continuing'].includes(a.state) && (dutyRole === 'all' || a.role === dutyRole))
  const changed = notable.length
    ? panel(
        '复核变化',
        table(
          ['游戏与渠道', '前次线索', '本次依据'],
          notable.map((x) => [
            esc(x.name + ' · ' + x.label),
            '<span class="wrap">' + esc(x.previousEvidence || x.title) + '</span>',
            '<span class="wrap">' + esc(x.evidence) + '</span>',
          ]),
        ),
      )
    : ''
  if (dutyDay) return head + suggestions + changed
  const traffic = routes.filter((r) => r.coverage.some((x) => x.users != null) || r.observedDays)
  const trend = panel(
    '近七天 · 每日活跃',
    table(
      ['游戏与渠道', ...days.map((d) => d.slice(5)), '核验读数'],
      traffic.map((r) => [
        esc(r.name + ' · ' + r.label),
        ...r.coverage.map((d) => fmt(d.users)),
        r.observedDays ? '近 14 天补充 ' + r.observedDays + ' 天' : '—',
      ]),
    ) +
      '<p class="hint">活跃按渠道原口径。仅本次分析临时使用同截止日 24 小时内成功回读的无冲突数据，不改日报。空白和零分开。</p>',
  )
  const money = panel(
    '广告回收 · 配对样本',
    table(
      ['游戏与渠道', '配对天数', '广告收入', '投放', '广告减投放', '广告回收', '含其他收入', '连续未覆盖'],
      routes
        .filter((r) => r.advertising.pairedDays)
        .map((r) => {
          const a = r.advertising
          const percent = (n) => (n == null ? '—' : fmt(n) + '%')
          return [
            esc(r.name + ' · ' + r.label),
            a.pairedDays + ' / 7',
            yuan(a.incomeFen),
            yuan(a.costFen),
            yuan(a.adDifferenceFen),
            percent(a.pairedRoas),
            percent(a.reportedRecovery),
            a.streak + ' 天',
          ]
        }),
    ) + '<p class="hint">不足七天仅展示配对部分。广告减投放不等于净利润。其他收入未报齐时总回收留空。</p>',
  )
  const retention = panel(
    '新增分群 · 近十四天',
    table(
      [
        '游戏与渠道',
        '窗口',
        '有回访记录的群组覆盖人数',
        '成熟群组人数',
        '回访人数',
        '留存率',
        'D7 人均净额',
      ],
      routes.flatMap((r) =>
        r.retention.cohorts
          .filter((x) => x.eligible)
          .map((x) => [
            esc(r.name + ' · ' + r.label),
            'D' + x.n,
            fmt(x.devices),
            fmt(x.eligibleDevices),
            fmt(x.returned),
            x.rate == null ? '—' : fmt(x.rate) + '%',
            x.n === 7
              ? yuan(r.retention.observedD7PerDeviceFen) + ' · ' + r.retention.observedD7Devices + ' 台'
              : '—',
          ]),
      ),
    ) +
      '<p class="hint">仅计算已成熟且上报的首日分群，D7 人均净额只看已归属的七日累计净额。平台留存单列于渠道依据。</p>',
  )
  return head + suggestions + changed + trend + money + retention
}
async function dutyClick(k, v) {
  if (k === 'shift-date') {
    dutyDay = v
    render()
  } else if (k === 'shift-role') {
    dutyRole = v
    render()
  } else if (k === 'shift-list') {
    dutyAll = !dutyAll
    render()
  } else if (k === 'shift-link') {
    ;[game, channel] = v.split('/')
    tab = 7
    queueScope = ''
    render()
  } else if (k === 'save-duty') {
    const r = await api('save-duty', {
      game,
      channel,
      end: data.end,
      source: data.source,
      version: data.version,
    })
    await refresh()
    dutyDay = ''
    render()
    toast(r.ok ? '本机已保存 ' + r.count + ' 个新记录或修订' : '部分项目未保存，请检查错误')
  } else if (k === 'duty-json') {
    download(
      new Blob(
        [
          JSON.stringify(
            { source: data.source, end: data.end, version: data.version, ...dutyScope(lines()) },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      ),
      '值班-' + data.source + '-' + data.end + '.json',
    )
  } else return false
  return true
}
