// One task per game, source, channel and reference. Date and version filters belong to the reports.
const hubTasks = (() => {
  const statuses = { open: '待处理', working: '处理中', review: '待复核', done: '已结案' }
  const colors = { open: '', working: 'info', review: 'warn', done: 'ok' }
  const writable = () =>
    local && data.member?.role !== 'viewer' && ['live', 'preview'].includes(data.source)
  const today = () => cnTime(data.at).slice(0, 10)
  const overdue = (t) => t.status !== 'done' && t.due < today()
  const versionLabel = (v) => (v === 'all' ? '全部版本' : v === 'unknown' ? '未区分版本' : v)
  const wrap = (s) => '<span class="wrap">' + esc(s) + '</span>'
  const progress = (t) =>
    badge(statuses[t.status], colors[t.status]) + (overdue(t) ? ' ' + badge('已逾期', 'bad') : '')
  const tasks = (x) =>
    !local && x.g.taskSummary
      ? []
      : (x.g.tasks || []).filter((t) => t.source === data.source && t.channel === x.id)
  let owner = '',
    state = '',
    pending
  function button(x, ref, title, evidence, version) {
    ref = String(ref).trim()
    const t = tasks(x).find((item) => item.ref === ref)
    if (!t && !writable()) return ''
    const seed = t ? null : { title, evidence, version: version || data.version || 'all' }
    return btn(
      'task-open',
      t ? '跟进 · ' + statuses[t.status] : '新建跟进',
      'link',
      JSON.stringify([data.source, key(x), ref, seed]),
    )
  }

  function matches(t, k) {
    if (k === 'pending') return t.status !== 'done'
    return !k || (k === 'overdue' ? overdue(t) : t.status === k)
  }
  function billNote(x, t) {
    if (!t.ref.startsWith('bill/')) return ''
    const ledger = x.insight.receivables
    const bill = t.balance || ledger.bills.find((b) => b.id === t.ref.slice(5))
    if (!bill) return '当前范围未显示这张账单。请在商业化选择全部版本，日期需覆盖账期和出账日。'
    const amounts = ['跨版本账本截至 ' + data.end, bill.status, '应收 ' + yuan(bill.expectedFen)]
    if (bill.verified) {
      amounts.push('到账 ' + yuan(bill.paidFen))
      if (bill.shortFen) amounts.push('缺口 ' + yuan(bill.shortFen))
      if (bill.overFen) amounts.push('超收 ' + yuan(bill.overFen))
    } else amounts.push('到账金额待核实')
    if (!bill.full) amounts.push('请选择完整账期复核')
    else if (ledger.overlap) amounts.push('同渠道账期重叠')
    return amounts.join(' · ')
  }
  function subject(x, t) {
    const live = billNote(x, t)
    return (
      '<strong>' +
      esc(t.balance ? '账单 ' + t.ref.slice(5) + ' · ' + t.balance.status : t.title) +
      '</strong>' +
      (t.evidence ? '<br><small>初始依据　' + esc(t.evidence) + '</small>' : '') +
      (live ? '<br><small style="color:var(--blue)">' + esc(live) + '</small>' : '')
    )
  }
  function collect(cs) {
    const all = cs.flatMap((x) => tasks(x).map((t) => ({ x, t })))
    const owners = [...new Set(all.map(({ t }) => t.owner))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
    if (!owners.includes(owner)) owner = ''
    const assigned = all.filter(({ t }) => !owner || owner === t.owner)
    const rows = assigned
      .filter(({ t }) => matches(t, state))
      .sort(({ t: a }, { t: b }) => {
        if ((a.status === 'done') !== (b.status === 'done')) return a.status === 'done' ? 1 : -1
        return (a.status !== 'done' && a.due.localeCompare(b.due)) || b.at.localeCompare(a.at)
      })
    return { owners, assigned, rows }
  }
  function view(cs) {
    if (!local && cs.some((x) => x.g.taskSummary)) {
      const games = [...new Set(cs.map((x) => x.g))]
      return panel(
        '跟进汇总 · 只读快照',
        '<p class="hint">快照仅保留各游戏全部渠道的汇总数，不含姓名、任务明细和交接依据。请在本机工作台查看详细记录。</p>' +
          table(
            ['游戏', '未结案', '已结案'],
            games.map((g) => [link(g), fmt(g.taskSummary?.open), fmt(g.taskSummary?.done)]),
          ),
      )
    }
    const { owners, assigned, rows } = collect(cs)
    const count = (k) => assigned.filter(({ t }) => matches(t, k)).length
    const dueToday = assigned.filter(({ t }) => t.status !== 'done' && t.due === today()).length
    const filters =
      '<div class="chips"><select id="taskOwner" aria-label="负责人">' +
      option('', '全部负责人', !owner) +
      owners.map((s) => option(s, s, s === owner)).join('') +
      '</select>' +
      Object.entries({ '': '全部', pending: '未结案', overdue: '已逾期', ...statuses })
        .map(([k, name]) => btn('task-filter', name + ' ' + count(k), state === k ? 'primary' : '', k))
        .join('') +
      '</div>'
    const controls =
      '<div class="inline">' +
      (rows.length ? btn('task-export', '导出跟进 CSV') + btn('task-history', '导出历史 CSV') : '') +
      (writable() ? btn('task-new', '新建跟进', 'primary') : badge('仅可查看')) +
      '</div>'
    const body = rows.length
      ? table(
          ['进度', '事项与依据', '游戏与渠道', '负责人', '截止日', '最近交接', '操作'],
          rows.map(({ x, t }) => [
            progress(t),
            '<span class="wrap">' + subject(x, t) + '</span>',
            link(x.g) + '<br><small>' + esc(x.label + ' · ' + versionLabel(t.version)) + '</small>',
            esc(t.owner),
            esc(t.due),
            wrap(t.actor + (t.note ? ' · ' + t.note : '')) +
              '<small>' +
              esc(date(t.at)) +
              ' · 第 ' +
              esc(t.rev) +
              ' 次</small>',
            btn(
              'task-open',
              writable() ? (t.status === 'done' ? '查看 / 重开' : '更新 / 分派') : '查看历史',
              '',
              JSON.stringify([data.source, key(x), t.ref]),
            ),
          ]),
        )
      : '<div class="empty">' +
        (state || owner
          ? '没有符合条件的跟进。' + btn('task-reset', '清除跟进筛选', 'link')
          : writable()
            ? '暂无跟进。可直接新建，也可从渠道异常或账单进入，保留当时的依据。'
            : '此范围暂无跟进记录。') +
        '</div>'
    return (
      grid([
        ['未结案', assigned.length - count('done'), '今日到期 ' + dueToday + ' 项'],
        ['已逾期', count('overdue'), '截至 ' + today() + ' · 北京时间'],
        ['待复核', count('review'), '含已逾期的复核事项'],
        ['已结案', count('done'), '共 ' + assigned.length + ' 项跟进'],
      ]) +
      panel(
        '跟进清单 · ' + rows.length + ' 项',
        filters +
          body +
          '<p class="hint">统计卡按所选游戏、渠道和负责人汇总，包含所有日期与版本。导出只含列表筛选结果，包含姓名和交接依据，请妥善保管。</p>',
        controls,
      )
    )
  }

  function history(t) {
    return (
      '<h3 class="section">交接历史</h3>' +
      table(
        ['修订', '北京时间', '经手人', '进度', '负责人', '截止日', '交接说明与依据'],
        t.history.map((h) => [
          esc(h.rev),
          esc(date(h.at)),
          esc(h.actor),
          badge(statuses[h.status], colors[h.status]),
          esc(h.owner),
          esc(h.due),
          wrap(h.note || '—'),
        ]),
      )
    )
  }
  const scope = (x, t) =>
    '<p class="hint">' +
    esc([sources[t.source], x.g.name, x.g.id, x.label, versionLabel(t.version)].join(' · ')) +
    '<br>' +
    subject(x, t) +
    '<br><small>关联编号　' +
    esc(t.ref) +
    '</small></p>'
  const input = (k, name, len, value = '', attrs = 'required') =>
    '<label class="field">' +
    name +
    '<input name="' +
    k +
    '" maxlength="' +
    len +
    '" value="' +
    esc(value) +
    '" ' +
    attrs +
    '></label>'
  const fields = (html) =>
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:0 12px">' +
    html +
    '</div>'
  const short = (v, n) =>
    String(v ?? '')
      .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
      .trim()
      .slice(0, n)
      .replace(/[\ud800-\udbff]$/, '')
  function edit(x, ref, seed) {
    const t = x && tasks(x).find((item) => item.ref === ref)
    if (x && !t && !seed) throw Error('未找到跟进，请刷新数据')
    if (!writable()) {
      if (t) return modal('跟进详情', scope(x, t) + history(t))
      throw Error('当前为只读模式')
    }
    const source = data.source
    const name = !t ? '新建跟进' : t.status === 'done' ? '查看或重开跟进' : '更新或分派跟进'
    const target = x
      ? esc(x.g.name + ' · ' + x.label)
      : '<label>游戏与渠道<select required name="target">' +
        lines()
          .map((c) => option(key(c), c.g.name + ' · ' + c.label + ' · ' + c.g.id))
          .join('') +
        '</select></label>'
    const initial = t
      ? scope(x, t)
      : '<p class="hint">' +
        esc(sources[source]) +
        (x ? ' · ' + target + '<br>关联编号　' + esc(ref) : '') +
        '</p>' +
        (x ? '' : target) +
        '<label>关联版本<select name="version"></select></label>' +
        input('title', '跟进事项', 100, short(seed?.title, 100)) +
        input(
          'evidence',
          '初始依据（可选）',
          500,
          short(seed?.evidence, 500),
          'placeholder="例如异常日期、金额差异或审核反馈"',
        )
    const status =
      '<label class="field">进度<select name="status">' +
      Object.entries(statuses)
        .map(([k, v]) =>
          option(k, t?.status === 'done' && k !== 'done' ? '重开 · ' + v : v, t?.status === k),
        )
        .join('') +
      '</select></label>'
    modal(
      name,
      '<form id="taskEdit">' +
        initial +
        fields(
          input('owner', '负责人', 48, t?.owner) +
            '<label class="field">截止日（北京时间）<input required type="date" name="due" value="' +
            esc(t?.due) +
            '"></label>' +
            status +
            input('actor', '本次经手人', 48),
        ) +
        input(
          'note',
          '交接说明与依据（结案必填）',
          300,
          '',
          'placeholder="记录处理进展、复核结果或重开原因"',
        ) +
        '<small>仅记录在本地项目，不会通知负责人或修改平台状态。请勿填写密钥、密码等敏感信息。</small>' +
        '<div class="actions">' +
        btn('cancel', '取消') +
        '<button type="submit" class="primary">预览变更</button></div>' +
        (t ? history(t) : '') +
        '</form>',
    )
    const form = $('taskEdit'),
      f = form.elements
    if (data.member) {
      f.actor.value = data.member.name
      f.actor.readOnly = true
    }
    const line = () => x || getLine(f.target.value)
    if (!t) {
      const versions = () => {
        const g = line().g,
          selected = seed?.version || 'all'
        f.version.innerHTML = [...new Set(['all', g.version, ...g.versions, 'unknown', selected])]
          .map((v) => option(v, versionLabel(v), selected === v))
          .join('')
      }
      versions()
      if (!x) f.target.onchange = versions
    }
    f.status.onchange = () => {
      f.note.required = f.status.value === 'done'
    }
    f.status.onchange()
    form.onsubmit = (event) => {
      event.preventDefault()
      guard(async () => {
        if (!writable() || source !== data.source) throw Error('来源已变化，请重新打开跟进')
        const c = line()
        const get = (k) => f.namedItem(k).value.trim()
        const input = {
          kind: 'task',
          source,
          channel: c.id,
          ref,
          version: t?.version ?? get('version'),
          title: t?.title ?? get('title'),
          evidence: t?.evidence ?? get('evidence'),
          rev: t?.rev || 0,
          status: get('status'),
          owner: get('owner'),
          due: get('due'),
          actor: get('actor'),
          note: get('note'),
        }
        if (input.status === 'done' && !input.note) throw Error('结案请填写复核依据')
        const r = await api('preview-many', { jobs: [{ game: c.g.id, input }] })
        if (!$('modal').open || !form.isConnected) return
        if (!r.ok || !r.ticket) throw Error(r.items?.[0]?.error || '无法预览跟进，请刷新数据')
        const { before, after } = r.items[0].result.items[0]
        pending = { ticket: r.ticket, source, form, name }
        const values = (v) => (v ? [statuses[v.status], v.owner, v.due, v.actor, v.note] : [])
        const previous = values(before),
          next = values(after)
        modal(
          '核对跟进变更',
          scope(c, after) +
            table(
              ['项目', '变更前', '变更后'],
              ['进度', '负责人', '截止日', '经手人', '交接说明与依据'].map((label, i) => [
                label,
                ...[previous, next].map((row) => wrap(row[i] || '—')),
              ]),
            ) +
            '<p class="hint">请在两分钟内确认。仅更新本地跟进记录。</p><div class="actions">' +
            btn('task-back', '返回修改') +
            btn('task-apply', '确认写入本地', 'primary', r.ticket) +
            '</div>',
        )
      })
    }
  }

  function exportTasks(withHistory) {
    const { rows } = collect(lines())
    const csvField = (v) =>
      '"' +
      String(v ?? '')
        .replace(/^[\s\u0000-\u001f\u200b-\u200f]*[=+\-@＝＋－＠\t\r\n]/u, (a) => "'" + a)
        .replaceAll('"', '""') +
      '"'
    const line = (values) => values.map(csvField).join(',') + '\r\n'
    const parts = [
      '\ufeff',
      line([
        '来源',
        '游戏 ID',
        '游戏',
        '渠道',
        '版本',
        '跟进 ID',
        '关联编号',
        '事项',
        ...(withHistory ? [] : ['建单标题']),
        '初始依据',
        '修订',
        '时间（北京时间）',
        '进度',
        '负责人',
        '截止日',
        '经手人',
        '交接说明与依据',
        ...(withHistory ? [] : ['已逾期', '当前账本结果']),
      ]),
    ]
    for (const { x, t } of rows)
      for (const h of withHistory ? t.history : [t])
        parts.push(
          line([
            t.source,
            x.g.id,
            x.g.name,
            x.id,
            t.version,
            t.id,
            t.ref,
            ...(withHistory
              ? [t.title]
              : [t.balance ? '账单 ' + t.ref.slice(5) + ' · ' + t.balance.status : t.title, t.title]),
            t.evidence,
            h.rev,
            date(h.at),
            statuses[h.status],
            h.owner,
            h.due,
            h.actor,
            h.note,
            ...(withHistory ? [] : [overdue(t) ? '是' : '否', billNote(x, t)]),
          ]),
        )
    download(
      new Blob(parts, { type: 'text/csv;charset=utf-8' }),
      (withHistory ? '跟进历史-' : '团队跟进-') + data.source + '-' + today() + '.csv',
    )
  }

  async function click(k, v) {
    if (k === 'task-pending') {
      owner = ''
      state = 'pending'
      tab = 8
      render()
    } else if (k === 'task-filter' || k === 'task-reset') {
      if (k === 'task-reset') owner = ''
      state = v
      render()
    } else if (k === 'task-open') {
      const [source, id, ref, seed] = JSON.parse(v)
      const x = getLine(id)
      if (!x || source !== data.source) throw Error('筛选范围已变化，请刷新数据')
      edit(x, ref, seed)
    } else if (k === 'task-new') edit(null, 'manual/' + crypto.randomUUID())
    else if (k === 'task-export' || k === 'task-history') exportTasks(k === 'task-history')
    else if (k === 'task-back') {
      modal(pending.name, '')
      $('form').append(pending.form)
      pending = null
    } else if (k === 'task-apply') {
      if (!writable() || pending?.ticket !== v || pending.source !== data.source) throw Error('请重新预览')
      const r = await api('apply-many', { ticket: v })
      if (!r.ok) throw Error(r.items?.[0]?.error || '未写入，请重新预览')
      pending = null
      $('modal').close()
      await refresh()
      toast('跟进已写入本地项目')
    } else return false
    return true
  }
  document.addEventListener('change', (e) => {
    if (e.target.id === 'taskOwner') {
      owner = e.target.value
      render()
      $('taskOwner')?.focus()
    }
  })
  return { button, view, click }
})()

function taskButton(x, ref, title, evidence, version) {
  return hubTasks.button(x, ref, title, evidence, version)
}
function tasksView(cs) {
  return hubTasks.view(cs)
}
async function tasksClick(k, v) {
  return hubTasks.click(k, v)
}
