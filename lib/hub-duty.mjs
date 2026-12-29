import fs from 'node:fs'
import path from 'node:path'
import { assert, day, dateBefore, validDay, hash, project, atomic } from './core.mjs'
import { open, tx } from './store.mjs'
import { keyFor } from './hub-sources.mjs'
import { analyzeGame, queue, ranking } from './duty-analysis.mjs'
const exists = (db) => db.prepare("select 1 from sqlite_master where type='table' and name='hub_duty'").get()
const previous = (db, source, scope, end) =>
  exists(db)
    ? db
        .prepare(
          'SELECT * FROM hub_duty WHERE source=? AND scope=? AND end<=? AND end>=? ORDER BY end DESC,seq DESC',
        )
        .all(source, scope, end, dateBefore(6, end))
    : []
const origin = (p, c, version) => hash(JSON.stringify([p.cfg.id, c, keyFor(p, c), version || 'all']))
function compare(route, before, prior, end) {
  const priorSignals = (prior?.signals || []).filter((a) => a.state !== 'backfilled' && a.code !== 'rebound')
  const current = new Set(route.signals.map((s) => s.id))
  const changes = []
  for (const a of route.signals) {
    const old = priorSignals.find((b) => b.id === a.id)
    a.since = old?.since || end
    a.state = old ? 'continuing' : 'new'
    const prev = before?.signals.find((x) => x.id === a.id) || old
    if (a.code === 'bill' && prev && a.evidence !== prev.evidence) {
      a.state = 'updated'
      changes.push({ ...a, previousEvidence: prev.evidence })
    } else if (
      prev &&
      ((a.score >= 80 && prev.score < 80) || (a.streak === 2 && prev.streak === 1 && a.score >= 80))
    ) {
      a.state = 'escalated'
      changes.push({ ...a, previousEvidence: prev.evidence })
    } else if (!old && a.code !== 'rebound') changes.push({ ...a })
  }
  for (const a of priorSignals) {
    if (current.has(a.id)) continue
    if (a.code === 'growth' && route.today.users != null && a.baseline > 0) {
      changes.push({
        ...a,
        state: 'normalized',
        title: '增长观察结束',
        previousEvidence: a.evidence,
        evidence: '此前活跃上升，当前 ' + route.today.users + '，首次基准 ' + a.baseline,
        next: '对照原始基准及后续留存，避免按高点推算',
      })
      continue
    }
    const next = route.release?.current
    if (
      a.role === 'publisher' &&
      ['approved', 'reject', 'review', 'revised', 'offline', 'version'].includes(a.code) &&
      next &&
      next.ref !== prior.release?.current?.ref
    ) {
      const labels = {
        submitted: '已重新提交',
        reviewing: '审核中',
        rejected: '已驳回',
        revised: '已修改',
        approved: '已通过，待上线',
        live: '已登记在营',
        offline: '已登记下线',
      }
      changes.push({
        ...a,
        state: next.status === 'live' ? 'live' : 'transition',
        title: '发行回执变化',
        previousEvidence: a.evidence,
        evidence: 'v' + next.version + ' ' + labels[next.status] + ' · ' + next.day + ' #' + next.ref,
        next: '复核最新回执及实际在营状态',
      })
      continue
    }
    const balanced =
      a.code === 'bill' &&
      route.balances.find((x) => x.topic === a.topic && x.verified && !x.shortFen && !x.overFen)
    if (balanced) {
      changes.push({
        ...a,
        title: '到账已对平',
        state: 'balanced',
        impact: 0,
        previousEvidence: a.evidence,
        evidence: '截至 ' + end + ' 已到账 ¥' + (balanced.paidFen / 100).toFixed(2) + '，与应收一致',
        next: '确认流水和关联跟进，手动结案',
      })
      continue
    }
    if (a.code === 'unpaired' && a.dates?.every((d) => route.coverage.find((x) => x.day === d)?.paired)) {
      changes.push({
        ...a,
        state: 'paired',
        title: '收支已配对',
        previousEvidence: a.evidence,
        evidence: a.dates.join('、') + ' 已匹配到收入和投放支出',
        next: '复核对应版本的金额后确认是否结案',
      })
      continue
    }
    const correction =
      a.code === 'gap' &&
      a.dates?.every((d) => {
        const row = route.coverage.find((r) => r.day === d)
        return row && row[a.metric] != null
      })
    const recovered =
      a.code === 'baseline' && route.signals.some((n) => n.code === 'rebound' && n.metric === a.metric)
    const change = {
      ...a,
      state: correction ? 'backfilled' : recovered ? 'recovered' : 'recheck',
      previousEvidence: a.evidence,
      evidence: correction
        ? '缺报已补齐 ' + a.dates.join('、')
        : recovered
          ? route.signals.find((n) => n.code === 'rebound' && n.metric === a.metric).evidence
          : '本次未再触发，尚未证明已恢复',
    }
    changes.push(change)
    if (correction) {
      route.signals.push({
        ...a,
        id: a.id + '-ok',
        score: 90,
        state: 'backfilled',
        title: '历史缺报已补齐 · ' + a.title.split('连续')[0].split('仍待')[0],
        evidence: a.dates.join('、') + ' 已有值，前次记录缺报',
        next: '复核修订和比较口径，人工确认是否结案',
      })
    }
  }
  const oldIds = new Set((before?.signals || []).map((a) => a.id))
  const again = !!before
  return changes.filter((a) => !again || (a.state === 'new' ? !oldIds.has(a.id) : oldIds.has(a.id)))
}
function record(db, p, route, { source, end, asOf, version, save }) {
  const scope = origin(p, route.channel, version)
  const list = previous(db, source, scope, end)
  const today = list.find((r) => r.end === end)
  const prev = list.find((r) => r.end === dateBefore(1, end))
  const base = route
  const digest = hash(JSON.stringify([base, asOf]))
  const read = (r) => (r ? JSON.parse(r.body) : undefined)
  const prior = read(prev)
  const same = today?.digest === digest
  if (same) return { ...read(today), changes: [], duplicate: true, at: today.at, revision: today.rev }
  const before = read(today)
  const changes = compare(route, before, prior, end)
  if (before) {
    for (const old of before.signals) {
      if (old.state === 'backfilled') continue
      if (route.signals.some((a) => a.id === old.id) || changes.some((a) => a.id === old.id)) continue
      const b =
        old.code === 'bill' &&
        route.balances.find((x) => x.topic === old.topic && x.verified && !x.overFen && !x.shortFen)
      changes.push({
        ...old,
        previousEvidence: old.evidence,
        state: b ? 'balanced' : 'revised',
        title: b ? '到账已对平' : '当日记录已修订',
        evidence: b
          ? '已到账 ¥' + (b.paidFen / 100).toFixed(2) + '，与应收一致'
          : '本次未再触发，请查看当日修订',
      })
    }
  }
  const revision = (today?.rev || 0) + 1
  const at = new Date().toISOString()
  if (save) {
    db.prepare('INSERT INTO hub_duty(source,scope,end,rev,digest,at,body) VALUES(?,?,?,?,?,?,?)').run(
      source,
      scope,
      end,
      revision,
      digest,
      at,
      JSON.stringify({ ...route, asOf, changes }),
    )
    db.prepare('DELETE FROM hub_duty WHERE source=? AND scope=? AND end<?').run(
      source,
      scope,
      dateBefore(89, end),
    )
  }
  return { ...route, asOf, revision, at, duplicate: false, changes }
}
export function computeDuty(roots, snapshot, opts = {}) {
  const source = opts.source || 'live',
    end = opts.end || dateBefore(1),
    asOf = opts.asOf || opts['as-of'] || (opts.end ? end : day())
  const version = opts.version
  assert(
    ['preview', 'live'].includes(source) && validDay(end) && validDay(asOf) && end <= asOf && end <= day(),
    '值班仅支持本机演练或正式记录，统计日不能晚于值班日和今天',
  )
  const channels = opts.to ? opts.to.split(',') : null
  const data = snapshot(roots, {
    source,
    end,
    days: 7,
    version,
    resolveProject: opts.resolveProject,
    filterLink: opts.filterLink,
  })
  const routes = [],
    archive = [],
    errors = data.errors.slice()
  for (const g of data.games) {
    let db
    try {
      const p = (opts.resolveProject || ((x) => x))(project(roots.get(g.id)))
      assert(p.cfg.id === g.id, '游戏范围改变')
      db = open(p)
      const prior = new Map()
      for (const c of g.channels) {
        const row = previous(db, source, origin(p, c.id, version), end).find(
          (h) => h.end === dateBefore(1, end),
        )
        if (row) prior.set(c.id, JSON.parse(row.body))
      }
      const failed = opts.pulls?.filter((x) => x.game === g.id && !x.reads) || []
      for (const c of g.channels) {
        const problem = failed.find((x) => x.channel === c.id)
        if (problem)
          c.connection = { ...c.connection, state: 'failed', failedReason: problem.reason, reads: [] }
      }
      const pending = analyzeGame(g, { ...opts, source, end, asOf, version, prior }).filter(
        (r) => !channels || channels.includes(r.channel),
      )
      const results = tx(db, () => {
        if (opts.save)
          db.exec(
            'CREATE TABLE IF NOT EXISTS hub_duty(seq INTEGER PRIMARY KEY,source TEXT,scope TEXT,end TEXT,rev INTEGER,digest TEXT,at TEXT,body TEXT,UNIQUE(source,scope,end,rev))',
          )
        return pending.map((r) => record(db, p, r, { source, end, asOf, version, save: opts.save }))
      })
      routes.push(...results)
      for (const r of results) {
        for (const h of previous(db, source, origin(p, r.channel, version), end)) {
          const v = JSON.parse(h.body)
          archive.push({
            game: g.id,
            channel: r.channel,
            end: h.end,
            at: h.at,
            asOf: v.asOf,
            revision: h.rev,
            signals: v.signals,
            changes: v.changes,
            metrics: v.today,
            reported: v.reported,
            platformSummary: v.platformSummary,
            advertising: v.advertising,
            release: v.release,
            balances: v.balances,
          })
        }
      }
    } catch (e) {
      errors.push({ id: g.id, error: e.message })
    } finally {
      db?.close()
    }
  }
  const signals = routes.flatMap((r) => r.signals).sort(ranking)
  const changes = routes.flatMap((r) => r.changes)
  const priorities = queue(signals)
  const history = Array.from({ length: 7 }, (_, i) => {
    const d = dateBefore(6 - i, end)
    const matching = archive.filter((a) => a.end === d)
    const latest = [
      ...new Map(
        matching
          .slice()
          .reverse()
          .map((r) => [r.game + '/' + r.channel, r]),
      ).values(),
    ]
    const active = latest.flatMap((r) => r.signals)
    return {
      end: d,
      routes: latest.length,
      revisions: matching.length,
      issues: active.length,
      priorities: queue(active),
    }
  })
  return {
    ok: !errors.length,
    errors,
    source,
    end,
    asOf,
    version: version || '',
    saved: !!opts.save,
    priorities,
    signals,
    changes,
    routes,
    history,
    ...(opts.archive ? { archive } : {}),
    note: '当日决策按已登记证据排序。七日配对样本不等于利润或投放归因。仅使用同截止日、24 小时内核验成功且与本机无冲突的读数补充分析，不改日报。历史为当时保存的值班记录，重算不能恢复当时未知的资料。未自动结案、投放、发布或外发。',
  }
}
export function watchSlot(now, clock) {
  assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(clock), '值班时间需用北京时间 HH:MM')
  return new Date(now + 28800000).toISOString().slice(11, 16) >= clock ? day(now) : null
}
export function digestText(r) {
  const lines = [
    'Lightfold 经营值班　' +
      r.asOf +
      '　统计截至 ' +
      r.end +
      '　' +
      (r.source === 'live' ? '正式记录' : '本机演练'),
    r.ok ? '值班检查完成' : '部分来源或项目失败，请先核对覆盖范围',
  ]
  for (const item of r.pulls || []) {
    const bad = item.reads?.filter((x) => x.status !== 'read').map((x) => x.key + ' ' + x.status)
    lines.push(
      '· ' +
        item.game +
        ' / ' +
        item.channel +
        '　' +
        (item.reason || bad?.join('、') || '查询已返回') +
        (item.retried ? '，已重试一次' : ''),
    )
  }
  for (const [role, label] of Object.entries({ publisher: '发行', ops: '运营', finance: '商业化' })) {
    lines.push('', label)
    if (!r.priorities[role].length) lines.push('未生成优先项，请检查数据覆盖。')
    for (const a of r.priorities[role]) {
      lines.push('• ' + a.name + ' · ' + a.label + '　' + a.title, '  ' + a.evidence, '  ' + a.next)
      for (const b of a.also || []) lines.push('  同渠道　' + b.title + '　' + b.evidence)
    }
  }
  return lines.concat('', r.note).join('\n')
}
export async function runDuty(roots, opts, action, { snapshot, actions, prepare, present }) {
  const watch = action === 'watch'
  assert(
    !opts.pull ||
      ((!opts.source || opts.source === 'live') &&
        (opts.to || prepare) &&
        action !== 'week' &&
        !opts.version),
    '拉取仅限正式全版本，必须用 --to 指定已授权渠道',
  )
  assert(!opts.pull || !opts.end || (validDay(opts.end) && opts.end < day()), '平台查询仅限完整日')
  assert(
    !opts['as-of'] || (validDay(opts['as-of']) && opts['as-of'] >= (opts.end || dateBefore(1))),
    '值班日不能早于统计日',
  )
  assert(!watch || (!opts.end && !opts['as-of'] && opts.out), '常驻值班需指定 --out 目录，日期自动计算')
  assert(!opts.source || ['live', 'preview'].includes(opts.source), '值班分区无效')
  assert(!opts.end || (validDay(opts.end) && opts.end <= day()), '核对统计日期')
  const p = [...roots].map(([game, root]) => ({ game, p: project(root) }))
  const selected = opts.to?.split(',')
  assert(
    !selected ||
      (new Set(selected).size === selected.length &&
        selected.every((c) => p.some((t) => t.p.all.includes(c)))),
    '渠道重复或未接入',
  )
  const jobs = p
    .map(({ game, p }) => ({ game, channels: p.all.filter((c) => !selected || selected.includes(c)) }))
    .filter((j) => j.channels.length)
  const clock = opts.at || '09:00'
  if (watch) watchSlot(Date.now(), clock)
  const out = opts.out && path.resolve(opts.out)
  if (out) {
    fs.mkdirSync(out, { recursive: true, mode: 0o700 })
    const st = fs.lstatSync(out)
    assert(
      st.isDirectory() &&
        (process.platform === 'win32' || (st.uid === process.getuid() && !(st.mode & 0o077))),
      '请使用本机独立私有值班目录，权限 700',
    )
    const real = fs.realpathSync(out)
    for (const root of roots.values())
      assert(real !== root && !real.startsWith(root + path.sep), '值班报告必须放在游戏目录外')
  }
  const run = async () => {
    const end = opts.end || dateBefore(1)
    const batchInfo = prepare ? await prepare(end, jobs) : null
    let pulls = batchInfo?.pulls || []
    if (opts.pull && !prepare) {
      const handle = actions(roots)
      const batch = await handle('read-many', { jobs, days: 21, end })
      const compact = (x) => ({
        game: x.game,
        channel: x.channel,
        skipped: x.skipped,
        reason: x.reason || x.error || x.account?.failures[0]?.reason,
        verification: x.account?.status,
        gaps: x.account?.gaps,
        reads: x.reads?.map((r) => ({ key: r.key, status: r.status, days: r.value?.rows?.length })),
      })
      pulls = batch.items.map(compact)
      // A read-only duty run must not repeat permission, target or publication failures.
      const failed = batch.items.filter(
        (x) =>
          x.reads?.some((r) => r.status === 'failed') &&
          !(x.channel === 'wechat' && x.reads.some((r) => r.key === 'wxTrend')) &&
          (x.channel !== 'toutiao' ||
            x.reads.every((r) => r.status !== 'failed' || r.failure?.code === 'NETWORK')),
      )
      if (failed.length) {
        const retry = jobs
          .map((j) => ({
            game: j.game,
            channels: j.channels.filter((c) => failed.some((x) => x.game === j.game && x.channel === c)),
          }))
          .filter((j) => j.channels.length)
        const next = await handle('read-many', { jobs: retry, days: 21, end })
        for (const x of next.items) {
          const i = pulls.findIndex((r) => r.channel === x.channel && r.game === x.game)
          pulls[i] = { ...compact(x), retried: true }
        }
      }
    }
    const result = computeDuty(roots, snapshot, {
      ...opts,
      ...batchInfo,
      pulls,
      end,
      asOf: opts['as-of'] || (opts.end ? end : day()),
      save: action !== 'week',
      archive: !!present || action === 'week',
    })
    result.pulls = pulls
    if (pulls.some((x) => x.gaps || !x.reads || x.reads.some((r) => r.status !== 'read'))) result.ok = false
    if (present) return present(result, batchInfo, out)
    if (out) {
      const prefix = path.join(out, result.source + '-' + end + (action === 'week' ? '-week' : ''))
      atomic(prefix + '.json', JSON.stringify(result, null, 2))
      atomic(prefix + '.txt', digestText(result))
      atomic(
        prefix + '-alerts.json',
        JSON.stringify(
          { end, ok: result.ok, pulls, changes: result.changes, priorities: result.priorities },
          null,
          2,
        ),
      )
    }
    return result
  }
  if (!watch) return run()
  const id = hash(
    JSON.stringify([
      p.map(({ p }) => [p.root, p.all.map((c) => keyFor(p, c))]),
      opts.source || 'live',
      opts.to,
      opts.version,
      !!opts.pull,
      clock,
      opts.watchScope,
    ]),
  ).slice(0, 16)
  const state = path.join(out, '.shift-' + id)
  const partial = state + '.partial'
  const completed = (d) => fs.existsSync(state) && fs.readFileSync(state, 'utf8') === d
  let busy = false
  async function tick() {
    if (busy) return
    const d = watchSlot(Date.now(), clock)
    if (!d) return
    const lock = state + '.lock'
    if (fs.existsSync(state) && fs.readFileSync(state, 'utf8') === d) return
    try {
      if (fs.existsSync(lock)) {
        const pid = Number(fs.readFileSync(lock, 'utf8'))
        if (!Number.isInteger(pid) || pid < 1) return
        try {
          process.kill(pid, 0)
          return
        } catch (e) {
          if (e.code !== 'ESRCH') return
        }
        fs.unlinkSync(lock)
      }
      fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 })
    } catch (e) {
      if (e.code === 'EEXIST') return
      throw e
    }
    busy = true
    try {
      if (fs.existsSync(state) && fs.readFileSync(state, 'utf8') === d) return
      const r = await run()
      if (!r.ok) atomic(partial, d)
      else fs.rmSync(partial, { force: true })
      atomic(state, d)
      if (opts.once) return r
      console.log(
        JSON.stringify({
          at: new Date(),
          end: r.end,
          ok: r.ok,
          changes: (r.alerts || r.changes).length,
          errors: r.errors.length,
          output: out,
        }),
      )
    } finally {
      busy = false
      fs.rmSync(lock, { force: true })
    }
  }
  if (opts.once) {
    const result = await tick()
    if (result) return result
    const due = watchSlot(Date.now(), clock)
    const done = due && completed(due)
    const failed = done && fs.existsSync(partial) && fs.readFileSync(partial, 'utf8') === due
    return {
      ok: !failed,
      remoteWrite: false,
      skipped: true,
      reason: !due ? 'early' : failed ? 'partial' : done ? 'completed' : 'busy',
      text: !due
        ? '尚未到北京时间 ' + clock
        : failed
          ? '当天检查尚有缺项，请查看报告。处理后用 duty 主动复查'
          : done
            ? '当天值班已完成，不重复执行'
            : '另一进程正在值班',
    }
  }
  console.log(JSON.stringify({ watch: true, clock, timezone: 'Asia/Shanghai', pull: !!opts.pull }))
  let pausedDay
  const check = async () => {
    if (pausedDay === day()) return
    try {
      await tick()
    } catch {
      pausedDay = day()
      console.error(
        JSON.stringify({
          ok: false,
          day: pausedDay,
          output: out,
          error: '值班执行失败，请核对输入、绑定和输出目录。修复后重新运行 duty，次日自动检查继续',
        }),
      )
    }
  }
  await check()
  setInterval(check, 30000)
  return new Promise(() => {})
}
