import { dySummary } from './dy-events.mjs'
import { checkProfileLocation, profileRevision } from './report-profile.mjs'
import { douyinScope, localDouyin, douyinText } from './dy-local.mjs'
import { computeDuty, runDuty } from './hub-duty.mjs'
import { market, keyFor, readiness } from './hub-sources.mjs'
import { settle } from './settle.mjs'
import { teamSessions, authorize, initTeam, loginPage } from './hub-team.mjs'
import { connection, readPortfolio, connectAlerts } from './hub-connect.mjs'
import { taskList } from './hub-tasks.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { review, brief } from './hub-insights.mjs'
import { multiActions, portfolioRelease, groupLog } from './hub-batch.mjs'
import { randomUUID, createHash } from 'node:crypto'
import { project, home, read, channels, assert, day, dateBefore, validDay, ver, hash } from './core.mjs'
import { open, report, event, effective, tx } from './store.mjs'
import { native, tapStats, tapEligibility } from './adapters.mjs'
import { application, start, body } from './web.mjs'
import { opsAction, opsStatus } from './hub-ops.mjs'
import {
  releaseAction,
  releaseStatus,
  releaseZip,
  historicalZip,
  handoffHistory,
  releaseHistory,
} from './hub-release.mjs'
import { money, moneyImport } from './hub-money.mjs'

// A workspace is an explicit list of local project roots or their direct parent.
// Never accept a browser-supplied path, a project executable, or live upload flags.
export function projects(paths) {
  const roots = new Map()
  for (const name of paths) {
    const dir = fs.realpathSync(path.resolve(name))
    const has = (d) => fs.existsSync(path.join(d, 'h5port.json'))
    const found = has(dir)
      ? [dir]
      : fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
          .map((d) => path.join(dir, d.name))
          .filter(has)
          .sort()
    assert(found.length, '未发现 h5port.json，请指定游戏工程或其上一级目录')
    for (const root of found) {
      assert(fs.lstatSync(path.join(root, 'h5port.json')).isFile(), '配置须为普通文件')
      const p = project(root)
      assert(!roots.has(p.cfg.id), '重复游戏 ID ' + p.cfg.id + '，请只选一个工作副本')
      roots.set(p.cfg.id, root)
    }
  }
  assert(roots.size, '至少指定一个工程')
  checkProfileLocation(roots)
  return roots
}
function getProject(roots, id) {
  assert(roots.has(id), '项目不在当前工作台')
  const root = roots.get(id)
  assert(
    fs.realpathSync(root) === root && fs.lstatSync(path.join(root, 'h5port.json')).isFile(),
    '项目路径已变动',
  )
  const p = project(root)
  assert(p.cfg.id === id, '项目 ID 已变动，请重启工作台')
  return p
}
export function snapshot(roots, opts = {}) {
  const source = opts.source || 'live',
    days = Number(opts.days ?? 14),
    end = opts.end || day(),
    version = opts.version || undefined
  assert(
    ['live', 'preview', 'demo'].includes(source) &&
      validDay(end) &&
      Number.isInteger(days) &&
      days > 0 &&
      days <= 366 &&
      (!version || ver(version) || version === 'unknown'),
    '筛选条件无效',
  )
  const games = [],
    errors = [],
    catalog = {}
  for (const id of roots.keys()) {
    let db
    try {
      const p = getProject(roots, id)
      for (const c of p.all) catalog[c] = channels[c].label
      db = open(p)
      const filter = { source, days, end, version }
      const data = report(db, p, { ...filter, channel: p.all.join(',') })
      const ops = opsStatus(p, db)
      const releases = releaseStatus(p, db)
      const ledger = money(p, db, filter)
      const previous = report(db, p, { ...filter, end: dateBefore(days, end), channel: p.all.join(',') })
      const insights = review(p, db, filter, data, ledger, releases, previous)
      const forReads = opts.resolveProject ? opts.resolveProject(p) : p
      const links = p.all.map((c) => {
        const raw = connection(forReads, db, c, source)
        return opts.filterLink ? opts.filterLink(id, c, raw, end) : raw
      })
      for (const info of links) connectAlerts(info, insights.find((r) => r.channel === info.channel).alerts)
      const tasks = taskList(p, db, source)
      if (tasks.some((t) => t.ref.startsWith('bill/'))) {
        const ledger = settle(p, db, 'show', undefined, { source, end }).bills
        for (const t of tasks.filter((t) => t.ref.startsWith('bill/'))) {
          const i = ledger.find((i) => i.channel === t.channel && i.id === t.ref.slice(5))
          if (i) {
            const known = i.expectedFen === 0 || i.receipts.length > 0
            t.balance = {
              expectedFen: i.expectedFen,
              verified: known,
              paidFen: known ? i.paidFen : null,
              shortFen: known ? Math.max(0, -i.gapFen) : null,
              overFen: known ? Math.max(0, i.gapFen) : null,
              status: known ? i.status : '缺到账流水',
              full: true,
            }
          }
        }
      }
      const handoffs = handoffHistory(p, db)
      games.push({
        id,
        name: p.cfg.name,
        version: p.cfg.version,
        versions: [
          ...new Set([
            p.cfg.version,
            ...db
              .prepare(
                'SELECT channel, version FROM daily WHERE source=? UNION SELECT channel, version FROM events WHERE source=?',
              )
              .all(source, source)
              .filter((r) => p.all.includes(r.channel))
              .map((r) => r.version),
          ]),
        ],
        channels: p.all.map((c) => ({
          id: c,
          connection: links.find((r) => r.channel === c),
          canRead: c === 'taptap' && !!(p.cfg.channels[c]?.appId && p.cfg.channels[c]?.devId),
          label: channels[c].label,
          ad: channels[c].ad,
          ops: ops.items.find((o) => o.channel === c),
          release: releases.find((r) => r.channel === c),
          insight: insights.find((r) => r.channel === c),
          money: ledger.find((r) => r.channel === c),
          metrics: data.channels.find((r) => r.channel === c),
        })),
        batches: ops.batches,
        groups: groupLog(db),
        tasks,
        handoffs,
        handoffRev: hash(JSON.stringify(handoffs)),
        history: releaseHistory(p, db),
        previousRows: previous.rows,
        previousStart: previous.start,
        rows: data.rows,
        cohorts: data.cohorts,
        latest:
          data.rows
            .map((r) => r.day)
            .sort()
            .at(-1) || null,
        audit: db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hub_actions'").get()
          ? db.prepare('SELECT at,kind,detail FROM hub_actions ORDER BY seq DESC LIMIT 100').all()
          : [],
      })
    } catch (e) {
      errors.push({ id, error: e.message })
    } finally {
      db?.close()
    }
  }
  return {
    ok: !errors.length,
    at: new Date().toISOString(),
    source,
    days,
    start: dateBefore(days - 1, end),
    end,
    version: version || '',
    games,
    errors,
    catalog,
  }
}
const allowed = (o, keys) =>
  assert(
    o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k)),
    '操作包含不受支持的字段',
  )
const recordAction = (db, kind, detail) => {
  db.exec('CREATE TABLE IF NOT EXISTS hub_actions (seq INTEGER PRIMARY KEY, at TEXT,kind TEXT,detail TEXT)')
  db.prepare('INSERT INTO hub_actions(at,kind,detail) VALUES(?,?,?)').run(
    new Date().toISOString(),
    kind,
    detail,
  )
}
function fingerprint(p, db, op) {
  const sha = createHash('sha256').update(JSON.stringify(p.cfg))
  if (op.kind === 'daily')
    sha
      .update(profileRevision())
      .update(JSON.stringify(p.all.map((c) => [keyFor(p, c), readiness(p, c).ready])))
  const tables =
    op.kind === 'task'
      ? ['hub_tasks']
      : op.kind === 'review'
        ? ['review_log']
        : ['daily', 'settlement'].includes(op.kind)
          ? ['daily', 'settlement', 'hub_observed']
          : ['handoff', 'delivered'].includes(op.kind)
            ? ['hub_delivered', 'hub_assignments', 'hub_release', 'changes', 'campaigns']
            : ['batch_ops', 'changes', 'campaigns']
  for (const t of tables) {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t)) continue
    for (const r of db.prepare('SELECT * FROM ' + t + ' ORDER BY rowid').iterate())
      sha.update(t + JSON.stringify(r))
  }
  return sha.digest('hex')
}
export async function syncRows(p, input, pull = native) {
  allowed(input, ['kind', 'channel', 'metric', 'days', 'end'])
  const { channel: c, metric, days, end } = input
  assert(
    p.all.includes(c) &&
      ['taptap.stats', 'wechat.ads', 'toutiao.stats', 'toutiao.ads'].includes(c + '.' + metric),
    '不支持该平台数据源',
  )
  assert(
    Number.isInteger(days) && days > 0 && days <= 90 && validDay(end) && end < day(),
    '同步需选择已结束的 1 至 90 天',
  )
  const data = await pull(p, c, metric, { days, end })
  assert(!data?.warning, '平台返回警告，请核对原始报表')
  const rows = c === 'taptap' ? tapStats(data, days, end) : data
  assert(
    Array.isArray(rows) &&
      rows.length &&
      rows.every((r) => r.channel === c && r.day >= dateBefore(days - 1, end) && r.day <= end),
    '没有当前渠道对应日期的有效明细',
  )
  return { kind: 'daily', source: 'live', data: rows }
}
export function actions(roots, member, inflight = new Set()) {
  const pending = new Map()
  const audit = (db, kind, detail) =>
    recordAction(db, kind, detail + (member ? ' · 经手 ' + member.name : ''))
  const multiple = multiActions(roots, { getProject, inflight, pending, audit, fingerprint })
  const portfolio = readPortfolio(roots, { getProject, inflight, audit, multiple })
  async function handle(route, request) {
    for (const [id, item] of pending) if (item.until <= Date.now()) pending.delete(id)
    if (route === 'preview-many' || route === 'apply-many') return multiple(route, request)
    if (['read-many', 'preview-read'].includes(route)) return portfolio(route, request)
    if (route === 'release-many') return portfolioRelease(roots, handle, request)
    allowed(request, route === 'confirm' ? ['ticket'] : ['game', 'input'])
    assert(['preview', 'confirm', 'release'].includes(route), '未知操作')
    const saved = route === 'confirm' ? pending.get(request.ticket) : null
    if (route === 'confirm') {
      assert(saved && !saved.batch, '预览已失效，请重新预览')
      pending.delete(request.ticket)
    }
    const game = saved?.game ?? request.game,
      p = getProject(roots, game)
    let op = saved?.op ?? structuredClone(request.input)
    assert(op && typeof op.kind === 'string', '缺少操作类型')
    const originKind = saved?.originKind ?? op.kind
    assert(!inflight.has(game), '该游戏有操作正在进行，请稍后重试')
    inflight.add(game)
    let db
    try {
      if (route === 'preview' && op.kind === 'sync') op = await syncRows(p, op)
      db = open(p)
      if (route === 'release') {
        allowed(op, ['kind', 'channels'])
        assert(['plan', 'sandbox'].includes(op.kind), '工作台禁止真实上传和送审')
        const result = await releaseAction(p, db, op)
        audit(db, op.kind, op.channels.join('、') + ' · ' + (result.ok ? '完成' : '有阻断或失败'))
        return result
      }
      const financial = ['daily', 'settlement'].includes(op.kind)
      assert(financial || ['set', 'schedule', 'reschedule', 'undo'].includes(op.kind), '操作类型无效')
      allowed(
        op,
        financial
          ? ['kind', 'source', 'data']
          : ['kind', 'channels', 'id', 'announcement', 'multiplier', 'from', 'until'],
      )
      if (op.kind === 'schedule') assert(Date.parse(op.until) > Date.now(), '排期已结束，请重新选择时间')
      const apply = (commit) => (financial ? moneyImport : opsAction)(p, db, { ...op, commit })
      if (!saved) {
        assert(pending.size < 24, '预览过多，请两分钟后重试')
        const { stamp, result } = tx(db, () => ({ stamp: fingerprint(p, db, op), result: apply(false) }))
        const ticket = randomUUID()
        pending.set(ticket, {
          game,
          op,
          originKind,
          stamp,
          effects: JSON.stringify(result.items),
          until: Date.now() + 120000,
        })
        return { ticket, result }
      }
      return tx(db, () => {
        assert(fingerprint(p, db, op) === saved.stamp, '预览后数据已变化，请重新核对')
        const result = apply(true)
        assert(saved.effects === JSON.stringify(result.items), '生效配置与预览不同，请重新确认')
        audit(
          db,
          originKind,
          financial
            ? op.source + ' · ' + result.rows + ' 行 · 新增 ' + result.inserted + ' · 更新 ' + result.updated
            : '批次 ' + (result.id || op.id) + ' · ' + result.items.map((r) => r.channel).join('、'),
        )
        return { result }
      })
    } finally {
      db?.close()
      inflight.delete(game)
    }
  }
  return handle
}
export function hubPage(data, nonce = '') {
  if (!nonce) {
    data = structuredClone(data)
    for (const g of data.games) {
      g.taskSummary = {
        open: g.tasks?.filter((t) => t.status !== 'done').length || 0,
        done: g.tasks?.filter((t) => t.status === 'done').length || 0,
      }
      g.tasks = []
      g.audit = g.audit.map((r) =>
        r.kind === 'task' ? { ...r, detail: '本地跟进记录，详情仅在工作台可见' } : r,
      )
    }
    for (const g of data.games)
      for (const c of g.channels) {
        if (c.connection) {
          for (const r of [...c.connection.log, c.connection.current, c.connection.live].filter(Boolean)) {
            delete r.ref
          }
          for (const r of c.connection.reads) for (const v of r.value?.list || []) delete v.versionId
        }
        if (!c.insight) continue
        for (const [i, b] of [...c.insight.receivables.bills, ...(c.insight.carry || [])].entries()) {
          b.id = '账单 ' + (i + 1)
          b.receipts.forEach((r, j) => (r.id = '流水 ' + (i + 1) + '-' + (j + 1)))
        }
      }
  }
  const asset = (f) => read(path.join(home, 'dashboard/hub', f))
  return asset('index.html')
    .replace('{{cliVersion}}', () => JSON.parse(read(path.join(home, 'package.json'))).version)
    .replace('/* STYLE */', () => asset('style.css') + '\n' + asset('work.css'))
    .replace('/* APP */', () =>
      asset('app.js').replace(
        '/* WORK */',
        () =>
          asset('work.js') +
          '\n' +
          asset('reports.js') +
          '\n' +
          asset('tasks.js') +
          '\n' +
          asset('connections.js') +
          '\n' +
          asset('duty.js'),
      ),
    )
    .replace('/* STATE */', () => JSON.stringify({ nonce, data }).replaceAll('<', '\\u003c'))
}
function attachShift(data, roots) {
  if (!['live', 'preview'].includes(data.source) || data.end > day()) return
  const d = computeDuty(roots, snapshot, {
    source: data.source,
    end: data.end,
    version: data.version || undefined,
    archive: true,
  })
  const last = new Map()
  for (const r of d.archive) {
    const key = [r.end, r.game, r.channel].join('/')
    if (!last.has(key)) last.set(key, r)
  }
  data.duty = { routes: d.routes, archive: [...last.values()], end: d.end, asOf: d.asOf, note: d.note }
  data.errors.push(...d.errors.filter((e) => !data.errors.some((x) => x.id === e.id)))
}
export async function hubServer(allRoots, opts = {}, port = 0) {
  const shared = new Set()
  const team = opts.team
    ? teamSessions(opts.team, allRoots, (scope, member) => actions(scope, member, shared))
    : null
  const solo = team ? null : { key: randomUUID(), scope: allRoots, handle: actions(allRoots) }
  function view(session, filters) {
    const data = snapshot(session.scope, filters)
    attachShift(data, session.scope)
    if (session.member) {
      data.member = session.member
      for (const g of data.games)
        g.groups = g.groups.filter((t) => t.targets.every((i) => session.scope.has(i.game)))
    }
    return data
  }
  const server = application(async (req, res, url) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        return team ? loginPage : hubPage(view(solo, opts), solo.key)
      }
      const key = req.headers['x-hub-session']
      let session = solo || team.get(key)
      if (team && req.method === 'POST' && ['/login', '/session', '/logout'].includes(url.pathname)) {
        assert(
          req.headers.origin === 'http://' + req.headers.host &&
            req.headers['content-type'] === 'application/json',
          '来源或类型无效',
        )
        if (url.pathname === '/logout') {
          team.logout(key)
          return { ok: true }
        }
        if (url.pathname === '/login')
          session = team.login(JSON.parse((await body(req, 1024)).toString()).token)
        if (!session) {
          res.statusCode = 401
          return { error: '访问码或会话无效' }
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.setHeader('X-Hub-Session', session.key)
        return hubPage(view(session, opts), session.key)
      }
      assert(session && session.key === key, '工作台会话已失效，请刷新')
      const { scope: roots, handle, member } = session
      if (req.method === 'GET' && url.pathname === '/data')
        return view(session, Object.fromEntries(url.searchParams))
      if (req.method === 'GET' && url.pathname === '/zip') {
        authorize(member, 'zip')
        const { game, channel, sha256, history } = Object.fromEntries(url.searchParams)
        const p = getProject(roots, game)
        assert(p.all.includes(channel) && /^[a-f0-9]{64}$/.test(sha256), '渠道或摘要无效')
        const db = open(p)
        try {
          const bytes = history
            ? historicalZip(p, db, channel, sha256, history)
            : releaseZip(p, db, channel, sha256)
          assert(hash(bytes) === sha256, '交付文件已变化')
          res.setHeader('Content-Type', 'application/zip')
          res.setHeader(
            'Content-Disposition',
            'attachment; filename="' + game + '-' + channel + '-' + sha256.slice(0, 12) + '.zip"',
          )
          return bytes
        } finally {
          db.close()
        }
      }
      if (req.method === 'POST') {
        assert(
          req.headers.origin === 'http://' + req.headers.host &&
            req.headers['content-type'] === 'application/json',
          '来源或请求类型无效',
        )
        const input = JSON.parse((await body(req, 2 * 1024 * 1024)).toString())
        if (url.pathname === '/save-duty') {
          assert(!member || member.role !== 'viewer', '观察员不能归档')
          allowed(input, ['source', 'end', 'version', 'game', 'channel'])
          const { game, channel, source, end, version } = input
          assert(!game || roots.has(game), '游戏超出授权范围')
          assert(!channel || Object.hasOwn(channels, channel), '渠道无效')
          const subset = new Map(
            [...roots].filter(
              ([id]) => (!game || id === game) && (!channel || getProject(roots, id).all.includes(channel)),
            ),
          )
          assert(subset.size, '无匹配目标')
          const saved = computeDuty(subset, snapshot, {
            source,
            end,
            version: version || undefined,
            to: channel || undefined,
            save: true,
          })
          return {
            ok: saved.ok,
            count: saved.routes.filter((x) => !x.duplicate).length,
            errors: saved.errors,
          }
        }
        authorize(member, url.pathname.slice(1), input)
        if (url.pathname === '/read-tap') {
          allowed(input, ['game'])
          const p = getProject(roots, input.game)
          assert(p.all.includes('taptap'), '未接入 TapTap')
          const [versions, ad] = await Promise.allSettled([
            native(p, 'taptap', 'versions'),
            tapEligibility(p),
          ])
          return {
            readOnly: true,
            versions: versions.status === 'fulfilled' ? versions.value : null,
            ad: ad.status === 'fulfilled' ? ad.value : null,
          }
        }
        return await handle(url.pathname.slice(1), input)
      }
    } catch (e) {
      res.statusCode = 400
      return { ok: false, error: e.message.slice(0, 600) }
    }
  })
  return { server, url: await start(server, port) }
}
export async function hubCollector(roots, port) {
  // Independent loopback listener. No admin routes, cookies or uploads.
  const server = application(async (req, res, url) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    if (req.method === 'OPTIONS') return ''
    const valid = (p, c) =>
      assert(p.all.includes(c) && ['web', 'taptap', 'wechat', 'toutiao'].includes(c), '未开启此渠道采集')
    if (req.method === 'POST' && url.pathname === '/events') {
      const e = JSON.parse((await body(req, 4096)).toString()),
        p = getProject(roots, e.game)
      valid(p, e.channel)
      const db = open(p)
      try {
        return { accepted: event(db, p, 'live', e) }
      } finally {
        db.close()
      }
    }
    const match = url.pathname.match(/^\/config\/([a-z0-9_-]+)\/([a-z0-9_-]+)$/)
    if (req.method === 'GET' && match) {
      const p = getProject(roots, match[1])
      valid(p, match[2])
      const db = open(p)
      try {
        return effective(db, match[2])
      } finally {
        db.close()
      }
    }
  })
  return { server, url: await start(server, port) }
}
function checkDashboard(file) {
  assert(typeof file === 'string' && /\.html$/i.test(file), '请用 --html 指定新文件.html')
  const dest = path.resolve(file)
  assert(!fs.lstatSync(dest, { throwIfNoEntry: false }), '快照路径已存在，请指定新文件名')
  fs.accessSync(path.dirname(dest), fs.constants.W_OK)
}

// Include only the requested channel and current attempt. In particular never
// fall back to a previously successful read after a new empty or failed result.
function restrictAccount(link, item) {
  if (item.session) link.session = { state: item.session.state, reason: item.session.reason }
  if (
    item.evidence !== 'current' ||
    item.account.at !== link.at ||
    !link.ready ||
    link.reads.some((r) => r.profileChanged || r.at !== link.at)
  ) {
    link.reads = []
    link.account = {
      verified: false,
      targetVerified: false,
      checks: [],
      ledger: { matched: 0, unrecorded: 0, split: 0, diffs: [] },
      failures: [],
      status: 'blocked',
      label: '本次未核验',
      proof: '缺少本次归属证据',
      next: item.evidence !== 'current' ? item.account.next : '核验记录已变化，请重新查询',
    }
    delete link.at
    link.state = 'missing'
  }
  for (const r of link.reads)
    if (r.status !== 'read' || r.valueSource !== 'current') {
      r.value = null
      r.valueSource = 'none'
      for (const k of ['successAt', 'successStart', 'successEnd']) delete r[k]
    }
}
export function accountSnapshot(roots, result, channel) {
  assert(result.mode === 'pull' && ['wechat', 'toutiao'].includes(channel), '仅支持本次单渠道核验')
  const items = new Map(result.items.filter((x) => x.channel === channel).map((x) => [x.game, x]))
  assert(items.size && items.size === result.items.length, '核验范围与渠道不符')
  if (channel === 'toutiao') {
    // The standalone Douyin page needs neither workspace history nor financial,
    // deployment or team metadata. Do not even load other games' snapshots.
    const data = douyinScope(result)
    for (const [id, item] of items) {
      const p = getProject(roots, id)
      const db = open(p)
      try {
        const link = connection(p, db, channel, 'live')
        restrictAccount(link, item)
        link.log = []
        delete link.current
        delete link.live
        data.games.push({
          id,
          name: p.cfg.name,
          version: p.cfg.version,
          versions: [p.cfg.version],
          ...(p.cfg.channels.toutiao.analytics === true ? { dyEvents: dySummary(p, db) } : {}),
          channels: [{ id: channel, label: channels[channel].label, connection: link, release: {} }],
          rows: [],
          previousRows: [],
          cohorts: [],
          batches: [],
          tasks: [],
          groups: [],
          history: [],
          handoffs: [],
          audit: [],
        })
      } finally {
        db.close()
      }
    }
    return data
  }
  const data = snapshot(roots, { source: 'live', end: result.end, days: result.days })
  assert(data.ok, '本机大盘生成失败，请检查工程状态')
  data.openAccounts = true
  data.catalog = { [channel]: channels[channel].label }
  data.games = data.games.filter((g) => items.has(g.id))
  for (const g of data.games) {
    const c = g.channels.find((x) => x.id === channel)
    g.channels = [c]
    for (const k of ['rows', 'previousRows', 'cohorts']) g[k] = g[k].filter((x) => x.channel === channel)
    for (const k of ['audit', 'tasks', 'groups', 'history', 'handoffs', 'batches']) g[k] = []
    restrictAccount(c.connection, items.get(g.id))
  }
  return data
}
export async function runHub(args, opts) {
  if (args[0] === 'dy-auth') {
    allowed(opts, ['json'])
    assert(args.length <= 2, '请只指定一种报表授权操作')
    const { dyAuth } = await import('./dy-report.mjs')
    const result = await dyAuth(args[1])
    if (!result.ok) process.exitCode = 2
    return opts.json ? result : result.next
  }
  if (args[0] === 'dy-local') {
    allowed(opts, ['json', 'pull', 'days', 'end', 'html'])
    assert(args.length <= 2, '请只指定一个授权列表中的游戏代号')
    if (opts.html !== undefined) checkDashboard(opts.html)
    const result = await localDouyin(args[1], opts, { run: runHub, render: hubPage })
    if (!result.ok) process.exitCode = 2
    return opts.json ? result : douyinText(result)
  }
  if (args[0] === 'wx-local') {
    allowed(opts, ['json', 'out', 'at', 'days', 'end', 'issue-stable', 'pull'])
    assert(args.length === 2, '请只指定一个微信报表工程')
    const { localWechat } = await import('./wx-local.mjs')
    return localWechat(args[1], opts, (args, options) => runHub(args, options))
  }
  if (args[0] === 'accounts') {
    allowed(opts, ['json', 'root', 'pull', 'to', 'out', 'days', 'end', 'html'])
    if (opts.html !== undefined) {
      assert(
        opts.pull && !opts.out && ['wechat', 'toutiao'].includes(opts.to),
        '经营快照需指定单一渠道 --to wechat 或 --to toutiao，并使用 --pull --html 新文件.html',
      )
      checkDashboard(opts.html)
    }
    args.shift()
    assert(!opts.root || !args.length, '请选择 --root 或游戏目录')
    const roots = projects(args.length ? args : [opts.root || '.'])
    const { accounts, accountText } = await import('./hub-accounts.mjs')
    const result = await accounts(roots, opts, { getProject, handle: actions(roots) })
    if (opts.html) {
      const data = accountSnapshot(roots, result, opts.to)
      fs.writeFileSync(path.resolve(opts.html), hubPage(data), { flag: 'wx', mode: 0o600 })
      result.dashboard = path.resolve(opts.html)
    }
    if (!result.ok) process.exitCode = 2
    return opts.json || opts.out ? result : accountText(result)
  }
  if (args[0] === 'intake') {
    allowed(opts, ['source', 'file', 'root', 'json', 'apply'])
    args.shift()
    assert(!opts.root || !args.length, '选择 --root 或游戏目录')
    const roots = projects(args.length ? args : [opts.root || '.'])
    const r = await (await import('./hub-intake.mjs')).intake(roots, opts, actions(roots))
    if (!r.ok) process.exitCode = 2
    return r
  }
  if (['duty', 'watch', 'week', 'market'].includes(args[0])) {
    const cmd = args.shift()
    allowed(
      opts,
      cmd === 'market'
        ? ['json', 'root']
        : [
            'json',
            'source',
            'end',
            'root',
            'version',
            'out',
            'to',
            'as-of',
            ...(cmd === 'watch' ? ['at'] : []),
            ...(cmd !== 'week' ? ['pull'] : []),
          ],
    )
    assert(!opts.root || !args.length, '选择 --root 或游戏目录')
    const roots = projects(args.length ? args : [opts.root || '.'])
    if (cmd === 'market')
      return market([...roots].map(([id]) => [id, getProject(roots, id).cfg.channels.bilibili || {}]))
    const report = await runDuty(roots, opts, cmd, { snapshot, actions })
    if (!report.ok) process.exitCode = 2
    return report
  }
  if (args[0] === 'team-init') {
    allowed(opts, ['json', 'out'])
    assert(args.length === 1, '用法 hub team-init --out 成员文件')
    return initTeam(opts.out)
  }
  const action = ['serve', 'report', 'collect', 'plan', 'sandbox', 'brief', 'refresh', 'morning'].includes(
    args[0],
  )
    ? args.shift()
    : 'serve'
  allowed(opts, [
    'root',
    'source',
    'end',
    'days',
    'port',
    'json',
    'html',
    'version',
    'to',
    'team',
    ...(action === 'morning' ? ['as-of'] : []),
  ])
  assert(!opts.team || action === 'serve', '--team 仅适用于本机工作台')
  assert(!opts.root || !args.length, '选择 --root 或直接列出游戏目录')
  const roots = projects(args.length ? args : [opts.root || '.'])
  const port = Number(opts.port ?? (action === 'collect' ? 4634 : 4633))
  assert(Number.isInteger(port) && port >= 0 && port <= 65535, '端口不合法')
  const cfg = { source: opts.source, days: opts.days, end: opts.end, version: opts.version }
  assert(!opts.html || action === 'report', '导出需要使用 hub report --html')
  assert(
    !opts.to || ['plan', 'sandbox', 'refresh'].includes(action),
    '--to 仅适用于 hub plan、sandbox 和 refresh',
  )
  if (action === 'refresh') {
    assert(!opts.version && (!opts.source || opts.source === 'live'), '平台核验仅限正式分区，独立于本地版本')
    const targets = opts.to?.split(',')
    const jobs = [...roots.keys()]
      .map((game) => ({
        game,
        channels: getProject(roots, game).all.filter((c) => !targets || targets.includes(c)),
      }))
      .filter((j) => j.channels.length)
    assert(!targets || targets.every((c) => jobs.some((j) => j.channels.includes(c))), '指定的渠道未接入')
    const result = await actions(roots)('read-many', {
      jobs,
      end: opts.end || dateBefore(1),
      days: Number(opts.days || 7),
    })
    if (!result.ok) process.exitCode = 2
    return result
  }
  if (action === 'brief' || action === 'morning') {
    if (action === 'morning') {
      cfg.days ??= 1
      cfg.end ??= dateBefore(1)
    }
    const data = snapshot(roots, cfg)
    if (!data.ok) process.exitCode = 2
    const summary = brief(data)
    const shift = action === 'morning' && data.source !== 'demo' ? computeDuty(roots, snapshot, opts) : null
    if (shift) {
      if (!shift.ok) process.exitCode = 2
      summary.findings = [...shift.signals, ...summary.findings.filter((a) => a.level === 3)]
      summary.dutyErrors = shift.errors
    }
    return {
      ...summary,
      ...(shift ? { priorities: shift.priorities, asOf: shift.asOf, changes: shift.changes } : {}),
      workspaceNote:
        'connections 和 followups 显示工作区最新记录，余额按截止日。历史判断以 hub week 归档为准。',
      followups: data.games.flatMap((g) =>
        g.tasks
          .filter((t) => t.status !== 'done')
          .map(({ channel, owner, status, title, due, balance }) => ({
            game: g.id,
            channel,
            owner,
            status,
            title: balance ? '账单复核 · ' + balance.status : title,
            ...(balance ? { balance, asOf: data.end } : {}),
            due,
            overdue: due < (shift?.asOf || day()),
          })),
      ),
      connections: data.games.flatMap((g) =>
        g.channels.map((c) => ({
          game: g.id,
          channel: c.id,
          state: c.connection.state,
          stale: c.connection.stale,
          at: c.connection.at,
          current: c.connection.current?.status,
          recordedLive: c.connection.live?.version,
        })),
      ),
    }
  }
  if (action === 'report') {
    const data = snapshot(roots, cfg)
    if (!data.ok) process.exitCode = 2
    if (!opts.html) return data
    assert(/\.html$/i.test(opts.html), '请使用 .html 后缀')
    attachShift(data, roots)
    fs.writeFileSync(path.resolve(opts.html), hubPage(data), { flag: 'wx', mode: 0o600 })
    return { file: path.resolve(opts.html), games: data.games.length, errors: data.errors }
  }
  if (['plan', 'sandbox'].includes(action)) {
    const handle = actions(roots),
      items = []
    for (const game of roots.keys()) {
      try {
        const p = getProject(roots, game)
        items.push({
          game,
          ...(await handle('release', {
            game,
            input: { kind: action, channels: opts.to ? opts.to.split(',') : p.all },
          })),
        })
      } catch (e) {
        items.push({ game, ok: false, error: e.message })
      }
    }
    const ok = items.every((x) => x.ok)
    if (!ok) process.exitCode = 2
    return { ok, mode: 'local', items }
  }
  if (action === 'serve')
    assert(snapshot(roots, cfg).games.length, '没有可读取的项目，请运行 hub report 查看问题')
  const { url } =
    action === 'collect'
      ? await hubCollector(roots, port)
      : await hubServer(roots, { ...cfg, team: opts.team }, port)
  const note =
    action === 'collect'
      ? '仅本机事件与配置接口。未认证客户端事件不可用于资金结算。'
      : '仅限本机，改动写入所选本地工程。不会执行线上发布。'
  return opts.json
    ? { url, games: [...roots.keys()], note }
    : 'Lightfold · ' + roots.size + ' 款游戏　' + url + '\n' + note
}
