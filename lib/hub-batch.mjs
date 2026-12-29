import { reviewAction } from './hub-connect.mjs'
import { taskAction } from './hub-tasks.mjs'
import { handoffHistory } from './hub-release.mjs'
import { randomUUID } from 'node:crypto'
import { open, calendar } from './store.mjs'
import { assert, hash } from './core.mjs'
import { opsAction } from './hub-ops.mjs'
import { handoff, markDelivered } from './hub-release.mjs'
import { moneyImport } from './hub-money.mjs'
const own = (db, table) =>
  db.prepare('SELECT 1 FROM sqlite_master WHERE type=? AND name=?').get('table', table)
const financial = (k) => ['daily', 'settlement'].includes(k)
const only = (o, list) =>
  assert(
    o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => list.includes(k)),
    '批处理含无效字段',
  )
export function groupLog(db) {
  if (!own(db, 'hub_groups')) return []
  return db
    .prepare('SELECT * FROM hub_groups ORDER BY rowid DESC LIMIT 100')
    .all()
    .map((r) => ({ ...r, targets: JSON.parse(r.targets) }))
}
function checkTargets(roots, jobs) {
  assert(Array.isArray(jobs) && jobs.length > 0 && jobs.length <= 32, '每批需选择 1 至 32 款游戏')
  const ids = new Set()
  for (const j of jobs) {
    only(j, ['game', 'input'])
    assert(roots.has(j.game) && !ids.has(j.game), '游戏未接入或重复 ' + j.game)
    assert(j.input && j.input.kind === jobs[0].input.kind, '同一批次请使用一种操作')
    ids.add(j.game)
  }
  return jobs
}
function ensureSchedule(db, input) {
  if (!['schedule', 'reschedule'].includes(input.kind)) return
  const excluded = new Map()
  let targets = input.channels
  if (input.kind === 'reschedule') {
    if (!Number.isSafeInteger(input.id) || !own(db, 'batch_ops')) return
    const row = db
      .prepare("SELECT body FROM batch_ops WHERE id=? AND kind='schedule' AND undone=0")
      .get(input.id)
    if (!row) return
    for (const e of JSON.parse(row.body)) excluded.set(e.channel, e.id)
    targets = [...excluded.keys()]
  }
  assert(Date.parse(input.until) > Date.now(), '排期已经结束')
  assert(Array.isArray(targets), '请选择渠道')
  const conflicts = targets.flatMap((channel) =>
    calendar(db, channel)
      .filter(
        (r) =>
          r.id !== excluded.get(channel) &&
          r.starts < Date.parse(input.until) &&
          r.ends > Date.parse(input.from),
      )
      .map((r) => ({
        channel,
        id: r.id,
        announcement: r.note,
        from: new Date(r.starts).toISOString(),
        until: new Date(r.ends).toISOString(),
      })),
  )
  if (conflicts.length) throw Object.assign(Error('以下活动与新排期重叠，请调整时间或范围'), { conflicts })
}
// Check every project before committing any changes. Lock in a stable order, and roll back on
// validation or write errors. Independent WAL files do not support a crash-atomic cross-file COMMIT.
export function multiActions(roots, { getProject, inflight, pending, audit, fingerprint }) {
  return function handle(route, req, fromPlatform = false) {
    const commit = route === 'apply-many'
    only(req, commit ? ['ticket'] : ['jobs'])
    let saved
    if (commit) {
      saved = pending.get(req.ticket)
      assert(saved?.batch && saved.until > Date.now(), '批次预览已过期，请重新预览')
      pending.delete(req.ticket)
    }
    const jobs = checkTargets(roots, saved?.jobs || structuredClone(req.jobs))
    const kind = jobs[0].input.kind
    assert(
      [
        'set',
        'schedule',
        'reschedule',
        'undo',
        'daily',
        'settlement',
        'handoff',
        'delivered',
        'task',
        'review',
      ].includes(kind),
      '操作不允许批处理',
    )
    const isMoney = financial(kind)
    assert(
      !(isMoney || kind === 'task' || kind === 'review') ||
        jobs.every((j) => j.input.source === jobs[0].input.source),
      '不能混合不同数据分区',
    )
    assert(
      jobs.every((j) => !inflight.has(j.game)),
      '有项目正在执行其他任务',
    )
    const results = [],
      opened = [],
      committed = []
    const groupId = saved?.groupId || randomUUID()
    try {
      const allReceipts = new Map(),
        shared = new Set()
      for (const { game, input } of [...jobs].sort((a, b) => a.game.localeCompare(b.game))) {
        const p = getProject(roots, game),
          db = open(p)
        opened.push({ game, p, db, input })
        db.exec('BEGIN IMMEDIATE')
        if (kind === 'settlement' && own(db, 'settlement')) {
          for (const row of db
            .prepare("SELECT id FROM settlement WHERE source=? AND type='receipt'")
            .iterate(input.source)) {
            const owner = allReceipts.get(row.id)
            allReceipts.set(row.id, owner && owner !== game ? 'conflict' : game)
          }
        }
      }
      for (const { game, input, p, db } of opened) {
        try {
          only(
            input,
            kind === 'task'
              ? [
                  'kind',
                  'source',
                  'channel',
                  'ref',
                  'version',
                  'title',
                  'evidence',
                  'owner',
                  'due',
                  'actor',
                  'status',
                  'note',
                  'rev',
                ]
              : isMoney || kind === 'review'
                ? ['kind', 'source', 'data']
                : kind === 'delivered'
                  ? ['kind', 'channels', 'reference', 'expected']
                  : kind === 'handoff'
                    ? ['kind', 'channels', 'owner', 'due', 'note', 'expected']
                    : ['kind', 'announcement', 'multiplier', 'from', 'until', 'id', 'channels'],
          )
          if (kind === 'daily')
            assert(
              Array.isArray(input.data) &&
                input.data.every((r) => r.game === game && r.source === input.source),
              '跨游戏日报每行都要有匹配的 game 和 source',
            )
          if (kind === 'settlement') {
            assert(typeof input.data === 'string', '账单格式错误')
            for (const line of input.data.split(/\r?\n/).slice(1)) {
              const cols = line.split(',').map((v) => v.trim().replace(/^"([^"]*)"$/, '$1'))
              if (cols[3] !== 'receipt') continue
              const old = allReceipts.get(cols[4])
              if (old && old !== game) shared.add(cols[4])
              allReceipts.set(cols[4], game)
            }
          }
          ensureSchedule(db, input)
          const stamp = fingerprint(p, db, input)
          if (commit) assert(stamp === saved.stamps[game], '配置或账本已变更，请重新预览')
          const { expected, ...clean } = input
          let prior
          if (['handoff', 'delivered'].includes(kind)) {
            prior = handoffHistory(p, db)
            if (expected !== undefined)
              assert(expected === hash(JSON.stringify(prior)), '他人已改派或回填，请刷新后核对')
          }
          const r = (
            kind === 'review'
              ? reviewAction
              : kind === 'task'
                ? taskAction
                : isMoney
                  ? moneyImport
                  : kind === 'handoff'
                    ? handoff
                    : kind === 'delivered'
                      ? markDelivered
                      : opsAction
          )(p, db, {
            ...clean,
            commit,
          })
          if (prior)
            for (const row of r.items) {
              const a = prior.find((h) => h.channel === row.channel)
              row.previous = a ? { owner: a.owner, due: a.due, version: a.version } : null
            }
          const effects = hash(JSON.stringify({ ...r, commit: false, committed: false, note: '' }))
          if (commit) assert(effects === saved.effects[game], '实际结果与预览不一致，请重新核对')
          const targets = isMoney
            ? [...new Set((kind === 'daily' ? input.data : r.summary).map((x) => x.channel))]
            : r.items.map((x) => x.channel)
          results.push({ game, name: p.cfg.name, result: r, stamp, effects, targets })
        } catch (e) {
          results.push({ game, name: p.cfg.name, error: e.message, conflicts: e.conflicts })
        }
      }
      const sharedReceipts = shared.size
      const errors = results.filter((r) => r.error)
      const publicRows = results.map(({ stamp, effects, ...r }) => r)
      if (errors.length) {
        if (commit) throw Error('整批未写入。' + errors.map((e) => e.name + ' ' + e.error).join('，'))
        return { ok: false, items: publicRows }
      }
      if (!commit) {
        assert(pending.size < 24, '预览过多，请稍后重试')
        const ticket = randomUUID()
        pending.set(ticket, {
          batch: true,
          groupId,
          fromPlatform,
          jobs,
          until: Date.now() + 120000,
          stamps: Object.fromEntries(results.map((r) => [r.game, r.stamp])),
          effects: Object.fromEntries(results.map((r) => [r.game, r.effects])),
        })
        return { ok: true, ticket, items: publicRows, sharedReceipts }
      }
      const at = new Date().toISOString()
      const targets = results.map(({ game, targets, result: r }) => ({ game, channels: targets, id: r.id }))
      for (const { game, db, input } of opened) {
        const r = results.find((row) => row.game === game)
        db.exec(
          'CREATE TABLE IF NOT EXISTS hub_groups (id TEXT PRIMARY KEY, at TEXT, kind TEXT, targets TEXT)',
        )
        db.prepare('INSERT INTO hub_groups VALUES(?,?,?,?)').run(groupId, at, kind, JSON.stringify(targets))
        const summary =
          kind === 'task'
            ? input.actor + ' · ' + input.channel + ' · ' + input.owner + ' · ' + input.status
            : kind === 'review'
              ? input.source + ' · 登记 ' + r.result.added + ' 条，重复 ' + r.result.duplicates + ' 条'
              : isMoney
                ? input.source +
                  ' · 新增 ' +
                  r.result.inserted +
                  ' · 更新 ' +
                  r.result.updated +
                  ' · 重复 ' +
                  r.result.duplicates
                : kind === 'delivered'
                  ? '本地交接 ' +
                    r.result.items
                      .map(
                        (i) => i.owner + ' ' + i.channel + ' v' + i.version + ' #' + i.sha256.slice(0, 10),
                      )
                      .join('、')
                  : kind === 'handoff'
                    ? input.owner +
                      ' · ' +
                      input.due +
                      ' · ' +
                      r.result.items
                        .map((i) => i.channel + ' v' + i.version + ' #' + i.sha256.slice(0, 10))
                        .join('、')
                    : '批次 ' + r.result.id + ' · ' + r.targets.join('、')
        audit(db, saved.fromPlatform ? 'platform' : kind, '组合 ' + groupId.slice(0, 8) + ' · ' + summary)
      }
      for (const { game, db } of opened) {
        db.exec('COMMIT')
        committed.push(game)
      }
      return { ok: true, items: publicRows, groupId, sharedReceipts }
    } catch (e) {
      if (committed.length)
        throw Error(
          '部分数据库提交异常，已完成 ' + committed.join('、') + '。请按组合 ' + groupId + ' 核对',
        )
      throw e
    } finally {
      for (const { db } of opened) {
        if (db.isTransaction) db.exec('ROLLBACK')
        db.close()
      }
    }
  }
}
export async function portfolioRelease(roots, handle, request) {
  only(request, ['jobs'])
  const jobs = checkTargets(roots, request.jobs)
  assert(['plan', 'sandbox'].includes(jobs[0].input.kind), '仅支持本机发行任务')
  for (const { input } of jobs) only(input, ['kind', 'channels'])
  const items = []
  for (const j of jobs) {
    try {
      items.push({ game: j.game, ...(await handle('release', j)) })
    } catch (e) {
      items.push({ game: j.game, ok: false, error: e.message })
    }
  }
  return { mode: 'local', items, ok: items.every((x) => x.ok) }
}
