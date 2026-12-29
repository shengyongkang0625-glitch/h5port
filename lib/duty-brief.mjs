import { assert, hash, project, dateBefore, day } from './core.mjs'
import { keyFor } from './hub-sources.mjs'
import { forReports } from './data-sources.mjs'
import { firstChannels } from './easy.mjs'
import { reportProfile, validTarget } from './report-profile.mjs'
import { open, tx } from './store.mjs'
import { taskList, taskAction } from './hub-tasks.mjs'
import { ranking } from './duty-analysis.mjs'

export const roles = { publisher: '发行', ops: '运营', finance: '商业化' }
export const states = {
  normalized: '观察结束',
  new: '新增',
  continuing: '持续',
  escalated: '升级',
  updated: '更新',
  balanced: '已对平',
  paired: '已配对',
  recovered: '已回升',
  backfilled: '已补齐',
  transition: '已流转',
  live: '登记在营',
  recheck: '待复核',
  revised: '已修订',
}
const cash = (n) => (n == null ? '未知' : '¥' + (n / 100).toFixed(2))
const clean = (s) => String(s).replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, ' ')
const actionable = (s) => s.code !== 'rebound' && s.state !== 'backfilled'
const aggregate = (routes) => ({
  games: new Set(routes.map((r) => r.game)).size,
  routes: routes.length,
  reporting: routes.filter((r) => r.reported).length,
  withRelease: routes.filter((r) => r.release?.current || r.release?.live).length,
  withObservations: routes.filter((r) => r.observedDays > 0).length,
})
function book(routes) {
  const rows = routes.flatMap((r) =>
    (r.balances || []).map((b) => ({ game: r.game, channel: r.channel, ...b })),
  )
  const sum = (key, known) => rows.filter((b) => !!b.verified === known).reduce((n, b) => n + b[key], 0)
  const safe = (x) => (Number.isSafeInteger(x) ? x : null)
  return {
    bills: rows.length,
    unverified: rows.filter((r) => !r.verified).length,
    unverifiedFen: safe(sum('expectedFen', false)),
    known: rows.filter((r) => r.verified).length,
    shortFen: safe(sum('shortFen', true)),
    overFen: safe(sum('overFen', true)),
  }
}
function decide(rows) {
  const lanes = []
  const grouped = new Map()
  for (const s of rows.slice().sort(ranking)) {
    const key = [s.game, s.channel, s.role].join('/')
    let group = grouped.get(key)
    if (!group) {
      group = { game: s.game, name: s.name, channel: s.channel, label: s.label, role: s.role, items: [] }
      grouped.set(key, group)
      lanes.push(group)
    }
    group.items.push(s)
  }
  return lanes
}
export function actionsFor(s) {
  if (s.state === 'normalized') return s.evidence
  if (s.state === 'backfilled')
    return (
      ({ users: '活跃', visits: '访问', newDevices: '新增设备', revenueFen: '广告收入' }[s.metric] ||
        s.title) +
      ' · ' +
      s.evidence
    )
  if (s.state === 'recovered') return s.title.replace('低于近期基准', '') + '回升 · ' + s.evidence
  if (s.state === 'balanced' || s.state === 'paired' || s.state === 'live' || s.state === 'transition')
    return s.evidence
  return s.title + (s.state === 'recheck' ? ' · ' + s.evidence : '')
}
// Only suggest first-time setup for unused routes. A live report outside the
// analysis window or a zero-valued report still counts as existing activity.
function onboardingFor(p, db, routes, explicit) {
  const used = db.prepare(
    "SELECT 1 FROM daily WHERE source='live' AND channel=:channel " +
      "UNION ALL SELECT 1 FROM events WHERE source='live' AND channel=:channel " +
      "UNION ALL SELECT 1 FROM uploads WHERE mode='live' AND channel=:channel LIMIT 1",
  )
  const targets = []
  for (const r of routes) {
    const c = r.channel
    const { app, invalid } = reportProfile(p, c)
    if (
      invalid || validTarget(app, c) || r.reported || r.observedDays ||
      r.release?.current || r.release?.live || r.balances.length || used.get({ channel: c })
    ) {
      // Other build targets may be deliberately unused on an established game.
      if (!explicit) return
      continue
    }
    if (firstChannels.includes(c)) targets.push({ channel: c, label: r.label })
  }
  if (!targets.length) return
  const to = ' --to ' + targets.map((x) => x.channel).join(',')
  return {
    game: p.cfg.id,
    name: p.cfg.name,
    channels: targets,
    next: 'lightfold connect' + to + ' --interactive',
    recheck: 'lightfold duty . --online' + (explicit ? to : ''),
  }
}
function readWorkspace(roots, source, selection, end, setupRoutes) {
  const tasks = [],
    onboarding = [],
    scopes = new Map()
  for (const [game, root] of roots) {
    const p = source === 'preview' ? project(root) : forReports(project(root))
    assert(p.cfg.id === game, '游戏范围改变')
    const db = open(p)
    try {
      if (setupRoutes?.has(game)) {
        const hint = onboardingFor(p, db, setupRoutes.get(game), !!selection)
        if (hint) onboarding.push(hint)
      }
      for (const channel of p.all) {
        if (selection && !selection.includes(channel)) continue
        scopes.set(game + '/' + channel, keyFor(p, channel).slice(0, 16))
      }
      for (const t of taskList(p, db, source)) {
        const [kind, scope, role, id] = t.ref.split('/')
        if (kind !== 'duty' || !id || scope !== scopes.get(game + '/' + t.channel)) continue
        const hasDates = db
          .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='duty_task_dates'")
          .get()
        const when = hasDates && db.prepare('SELECT day FROM duty_task_dates WHERE id=? AND rev=?')
        const effective = t.history.find((h) => (when?.get(t.id, h.rev)?.day || day(Date.parse(h.at))) <= end)
        if (!effective) continue
        const { channel } = t
        const { owner, due, status, note, rev, title } = effective
        tasks.push({ game, name: p.cfg.name, role, id, channel, title, owner, due, status, note, rev })
      }
    } finally {
      db.close()
    }
  }
  return { tasks, scopes, onboarding }
}
function weekly(archive, end, pick) {
  return Array.from({ length: 7 }, (_, index) => {
    const d = dateBefore(6 - index, end)
    const perRoute = new Map()
    for (const r of archive.filter((x) => x.end === d)) {
      const key = r.game + '/' + r.channel
      if (!perRoute.has(key) || perRoute.get(key).revision < r.revision) perRoute.set(key, r)
    }
    const saved = [...perRoute.values()]
    const signals = saved
      .flatMap((x) => x.signals)
      .filter((s) => pick(s) && actionable(s))
      .sort(ranking)
    const changes = saved.flatMap((x) => x.changes).filter(pick)
    return { day: d, ...aggregate(saved), signals, changes, groups: decide(signals), saved }
  })
}
export function briefDuty(roots, r, opts, batch) {
  const showSetup = r.source === 'live' && ['daily', 'watch'].includes(opts.mode)
  const { tasks, scopes, onboarding } = readWorkspace(
    roots, r.source, opts.to?.split(','), r.end, showSetup ? Map.groupBy(r.routes, (x) => x.game) : null,
  )
  const pick = (s) => !opts.role || opts.role === s.role
  const tag = (s) => {
    const scope = scopes.get(s.game + '/' + s.channel)
    const id = hash([scope, s.id, s.since || r.end].join('/')).slice(0, 10)
    return { ...s, key: id, task: tasks.find((t) => t.id === id) }
  }
  const week = weekly(r.archive, r.end, pick)
  const archived = opts.mode === 'week'
  const lookup = new Map(r.routes.map((x) => [x.game + '/' + x.channel, x]))
  const rows = archived
    ? week.at(-1).saved.map((s) => {
        const detail = lookup.get(s.game + '/' + s.channel)
        return { ...s, name: detail?.name, label: detail?.label, today: s.metrics }
      })
    : r.routes
  const signals = rows
    .flatMap((x) => x.signals)
    .filter((s) => pick(s) && actionable(s))
    .map(tag)
    .sort(ranking)
  const displayChanges = (items) =>
    items
      .filter(pick)
      .filter((x) => x.code !== 'rebound')
      .map(tag)
  // Reopening a shift must show its transitions without sending a second alert.
  const changes = displayChanges(week.at(-1).changes)
  const alerts = archived ? [] : displayChanges(r.changes)
  const followups = tasks
    .filter((t) => pick(t) && t.status !== 'done')
    .map((t) => {
      const active = signals.find((s) => s.key === t.id)
      return { ...t, title: active?.title || t.title, active: !!active, overdue: t.due < r.asOf }
    })
  const channels = rows.map((x) => ({
    game: x.game,
    name: x.name,
    channel: x.channel,
    label: x.label,
    reported: x.reported,
    today: x.today,
    release: x.release,
    summary: x.platformSummary,
    advertising: x.advertising,
    balances: x.balances,
    observedDays: x.observedDays,
    duplicate: x.duplicate,
    revision: x.revision,
  }))
  const days = week.map(({ saved, ...item }) => item)
  const stats = aggregate(rows),
    grouping = decide(signals)
  const warnings = []
  const missing = week.filter((x) => !x.routes).map((x) => x.day)
  const partial = week.filter((x) => x.routes && x.routes < r.routes.length).map((x) => x.day)
  if (archived && partial.length) warnings.push('仅部分游戏渠道留有归档 ' + partial.join('、'))
  if (archived && missing.length) warnings.push('无归档日期 ' + missing.join('、') + '，未用后续数据补造')
  if (!stats.reporting) warnings.push('当日暂无可用日报，不能判断经营正常。先核对绑定、授权与统计延迟')
  if (batch.inbox?.missing) warnings.push('未找到该日的本地输入，核对日期目录和文件到达时间')
  if (opts.online && !r.pulls.length)
    warnings.push('没有已绑定的官方查询目标，请先用 lightfold connect 核对绑定')
  const failed = r.pulls.some((p) => p.reason || !p.reads)
  const ok =
    !r.errors.length &&
    !failed &&
    (!opts.online || r.pulls.length > 0) &&
    !batch.inbox?.missing &&
    (!archived || (!missing.length && !partial.length))
  const critical = signals.some((s) => s.score >= 80) || followups.some((t) => t.overdue)
  const out = {
    command: 'duty',
    mode: opts.mode,
    source: r.source,
    end: r.end,
    asOf: r.asOf,
    role: opts.role || 'all',
    ok: ok && (!opts.strict || (!critical && !!stats.reporting)),
    remoteWrite: false,
    online: !!opts.online,
    stats,
    coverageTarget: r.routes.length,
    errors: r.errors,
    warnings,
    critical,
    pulls: r.pulls,
    inbox: batch.inbox,
    finance: book(rows),
    signals,
    groups: grouping,
    changes,
    alerts,
    followups,
    channels,
    ...(showSetup ? { onboarding } : {}),
    ...(archived ? { days } : {}),
  }
  const selected = opts.ticket
  if (selected) {
    const s = signals.find((x) => x.key === selected),
      t = tasks.find((x) => x.id === selected && pick(x))
    assert(
      opts.mode === 'assign' ? s : t && t.status !== 'done',
      '未找到该编号的当前事项或未结跟进，请核对游戏、日期和分区',
    )
    const { game, channel, role } = s || t
    const p = project(roots.get(game))
    const scope = scopes.get(game + '/' + channel)
    assert(
      scope === keyFor(r.source === 'preview' ? p : forReports(p), channel).slice(0, 16),
      '目标渠道已改变',
    )
    const db = open(p)
    try {
      const done = opts.mode === 'close'
      const input = {
        kind: 'task',
        version: 'all',
        source: r.source,
        channel,
        commit: true,
        ref: ['duty', scope, role, selected].join('/'),
        title: clean(s?.title || t.title).slice(0, 100),
        owner: opts.owner || t?.owner,
        actor: 'Lightfold CLI',
        rev: t?.rev || 0,
        due: opts.due || t?.due || dateBefore(-1, r.asOf),
        status: done ? 'done' : 'working',
        note: opts.note || '',
        evidence: clean(s?.evidence || '见值班归档').slice(0, 500),
      }
      tx(db, () => {
        const current = taskAction(p, db, input)
        db.exec(
          'CREATE TABLE IF NOT EXISTS duty_task_dates(id TEXT,rev INTEGER,day TEXT,PRIMARY KEY(id,rev))',
        )
        db.prepare('INSERT INTO duty_task_dates VALUES(?,?,?)').run(current.id, input.rev + 1, r.end)
      })
      return {
        command: 'duty',
        mode: opts.mode,
        ok: true,
        remoteWrite: false,
        game,
        channel,
        key: selected,
        text:
          (done
            ? '已在本机结案，若风险仍在会继续显示'
            : '已在本机登记给 ' + input.owner + '，到期日 ' + input.due) +
          ' · ' +
          input.title +
          ' #' +
          selected,
      }
    } finally {
      db.close()
    }
  }
  return out
}
function showRoute(a) {
  return a.name + ' · ' + a.label
}
export function observedText(r) {
  const lines = []
  for (const c of r.channels) {
    if (!c.observedDays && !Object.keys(c.summary || {}).length) continue
    const f = c.summary || {},
      d = c.today || {}
    const parts = [
      d.users != null ? '活跃 ' + d.users : '',
      d.newDevices != null ? '新增设备 ' + d.newDevices : '',
      d.visits != null ? '访问 ' + d.visits : '',
      d.revenueFen != null ? '广告日报 ' + cash(d.revenueFen) : '',
      f.storePv != null ? '商店 PV ' + f.storePv : '',
      f.iapNet != null ? '内购净收入原值 ' + f.iapNet : '',
      f.versionCount != null ? '平台返回 ' + f.versionCount + ' 个版本' : '',
      f.listedVersion,
      f.stage,
      f.publish,
    ].filter(Boolean)
    if (parts.length) lines.push(showRoute(c) + '　' + parts.join('，'))
  }
  return lines
}
export const onboardingNote = '进入对应游戏工程，只绑定计划运营的作品。未开通的渠道直接回车跳过，取得报表授权后再复查。'
export function onboardingTitle(hint) {
  return hint.name + '（' + hint.game + '）　未绑定 ' + hint.channels.map((c) => c.label).join('、')
}
export function dutyText(r, all = false) {
  const weekly = !!r.days
  const lines = [
    'Lightfold · ' +
      (weekly ? '七日复盘' : '经营值班') +
      '　' +
      (r.source === 'live' ? '正式记录' : '本机演练') +
      '　截至 ' +
      r.end +
      '　' +
      (r.online ? '官方只读' : '本机记录'),
    r.stats.games +
      ' 款游戏　' +
      r.stats.reporting +
      '/' +
      r.stats.routes +
      ' 个游戏渠道有当日日报　' +
      r.stats.withRelease +
      ' 个有审核或上线跟进记录（开发版上传另查 history）',
  ]
  for (const e of r.errors) lines.push('项目读取失败　' + e.id + '　' + e.error)
  for (const p of r.pulls)
    lines.push(
      (p.tool || p.channel) +
        ' · ' +
        (r.channels.find((x) => x.game === p.game)?.name || p.game) +
        '　' +
        (p.reason || '已核验') +
        (p.retried ? '（已重试一次）' : ''),
    )
  lines.push(...observedText(r))
  for (const w of r.warnings) lines.push('注意　' + w)
  if (r.onboarding?.length) {
    lines.push('', '首次接入 · 可选，不计入待办', onboardingNote)
    for (const hint of r.onboarding)
      lines.push('· ' + onboardingTitle(hint), '  ' + hint.next, '  复查　' + hint.recheck)
  }
  if (weekly) {
    lines.push('', '按当时归档复盘 · 每日最后修订')
    for (const d of r.days) {
      if (!d.routes) {
        lines.push(d.day + '　未归档')
        continue
      }
      const head = Object.keys(roles)
        .flatMap((k) => d.groups.filter((g) => g.role === k).slice(0, 1))
        .map((g) => showRoute(g) + ' ' + g.items[0].title)
      lines.push(
        d.day + '　已报 ' + d.reporting + '/' + d.routes + '　' + (head.join(' ／ ') || '无匹配待办'),
      )
      const transitions = d.changes.filter((a) =>
        ['balanced', 'backfilled', 'recovered', 'live', 'paired', 'escalated'].includes(a.state),
      )
      if (transitions.length)
        lines.push(
          '  ' + [...new Set(transitions.map((a) => showRoute(a) + ' ' + states[a.state]))].join('，'),
        )
      if (!all)
        for (const x of d.changes.filter((s) => s.code === 'bill' && ['new', 'updated'].includes(s.state)))
          lines.push('  ' + showRoute(x) + '　' + x.title)
      if (all)
        for (const g of d.groups)
          for (const s of g.items)
            lines.push('  ' + showRoute(s) + '　' + s.title + '　' + s.evidence + '　' + s.next)
    }
    lines.push('', '期末交接 · 仅采用截止日归档')
  }
  for (const [role, label] of Object.entries(roles)) {
    if (r.role !== 'all' && r.role !== role) continue
    const groups = r.groups.filter((x) => x.role === role)
    lines.push(
      '',
      label +
        '　' +
        groups.length +
        ' 组待查' +
        (groups.length > 3 && !all ? '，其余 ' + (groups.length - 3) + ' 组用 --all 查看' : ''),
    )
    if (role === 'finance' && r.finance.bills) {
      const b = r.finance
      lines.push(
        '  ' +
          b.bills +
          ' 张相关账单　有凭证 ' +
          b.known +
          ' 张' +
          (b.known ? '，尚差 ' + cash(b.shortFen) + '，超收 ' + cash(b.overFen) : '') +
          (b.unverified
            ? '　另有 ' + b.unverified + ' 张缺凭证，应收 ' + cash(b.unverifiedFen) + '，到账未知'
            : ''),
      )
    }
    for (const g of groups.slice(0, all ? undefined : 3)) {
      const [a, ...rest] = g.items
      lines.push(
        '· ' + showRoute(g) + '　' + a.title + '　' + states[a.state] + ' #' + a.key,
        '  ' + a.evidence,
        '  ' + a.next,
      )
      for (const b of rest)
        lines.push('  同渠道　' + b.title + ' #' + b.key + '　' + b.evidence + (all ? '　' + b.next : ''))
    }
  }
  const updates = r.changes.filter((a) => !['new', 'continuing'].includes(a.state))
  if (updates.length) {
    lines.push('', '进展与复核')
    for (const line of new Set(
      updates.map((a) => '· ' + showRoute(a) + '　' + states[a.state] + '　' + actionsFor(a)),
    ))
      lines.push(line)
  }
  if (r.followups.length) {
    lines.push('', '本机跟进')
    for (const t of r.followups)
      lines.push(
        '· ' +
          t.name +
          ' / ' +
          t.channel +
          '　' +
          t.title +
          ' #' +
          t.id +
          '　' +
          t.owner +
          ' · ' +
          t.due +
          (t.overdue ? ' 已逾期' : '') +
          (t.active ? '' : ' · 需复查原始凭据，不据此结案'),
      )
  }
  lines.push('', '编号用于 duty assign 和 duty close。仅记录本地跟进，不自动结案、发布、外发或调整预算。')
  return lines.map(clean).join('\n')
}
