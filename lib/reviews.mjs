import fs from 'node:fs'
import { local, assert, ver, validDay, json } from './core.mjs'
import { native } from './adapters.mjs'
import { tx } from './store.mjs'
const states = {
  submitted: ['reviewing', 'approved', 'rejected'],
  reviewing: ['approved', 'rejected'],
  rejected: ['revised', 'submitted'],
  revised: ['submitted', 'reviewing'],
  approved: ['live', 'submitted'],
  live: ['offline'],
  offline: ['submitted', 'live'],
}
function schema(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS review_log(source TEXT,channel TEXT,version TEXT,ms INTEGER,body TEXT, PRIMARY KEY(source,channel,version,ms)); CREATE TABLE IF NOT EXISTS review_reads(id INTEGER PRIMARY KEY,at TEXT,channel TEXT,body TEXT)',
  )
}
export function reviewSummary(p, db, source) {
  schema(db)
  const records = [],
    platform = []
  for (const c of p.targets) {
    const rows = db
      .prepare('SELECT body FROM review_log WHERE source=? AND channel=? ORDER BY ms DESC LIMIT 100')
      .all(source, c)
    records.push(...rows.map((r) => JSON.parse(r.body)))
    if (source === 'live') {
      const entry = db
        .prepare('SELECT body FROM review_reads WHERE channel=? ORDER BY id DESC LIMIT 1')
        .get(c)
      if (entry) platform.push(JSON.parse(entry.body))
    }
  }
  return {
    source,
    records: records.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    platform,
    note: '每渠道最近 100 条手工记录，与平台读数分列。发版标记不能推断已上线。',
  }
}
function add(p, db, source, file) {
  assert(fs.statSync(file).size <= 3e6, '回执过大，请分批导入')
  return addReviews(p, db, source, json(file))
}
export function addReviews(p, db, source, rows) {
  schema(db)
  assert(Array.isArray(rows) && rows.length && rows.length <= 2000, '需 1~2000 行回执')
  return tx(db, () => {
    let added = 0
    for (const r of rows) {
      assert(
        r && r.game === p.cfg.id && r.source === source && p.targets.includes(r.channel) && ver(r.version),
        '游戏、来源、渠道或版本不匹配',
      )
      assert(
        Object.hasOwn(states, r.status) &&
          typeof r.at === 'string' &&
          validDay(r.at.slice(0, 10)) &&
          /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3})?(?:Z|[+-]\d\d:\d\d)$/.test(r.at) &&
          Number.isFinite(Date.parse(r.at)) &&
          Date.parse(r.at) <= Date.now(),
        '请核对状态、带时区的实际发生时间',
      )
      assert(
        typeof r.ref === 'string' &&
          /^[\w./-]{1,96}$/.test(r.ref) &&
          !(source === 'live' && r.ref.startsWith('sample-')),
        '请填写真实的脱敏回执编号',
      )
      const note = r.note ?? ''
      assert(
        typeof note === 'string' && note.length <= 200 && (r.status !== 'rejected' || note.trim()),
        '驳回需填写原因，备注最多 200 字',
      )
      const { channel, version, at, ref, status } = r
      const body = JSON.stringify({ channel, version, at, ref, status, note })
      const args = [source, channel, version],
        ms = Date.parse(r.at)
      const same = db
        .prepare('SELECT body FROM review_log WHERE source=? AND channel=? AND version=? AND ms=?')
        .get(...args, ms)
      if (same) {
        assert(same.body === body, '同一时刻的回执冲突，整批未导入')
        continue
      }
      const last = db
        .prepare(
          'SELECT ms,body FROM review_log WHERE source=? AND channel=? AND version=? ORDER BY ms DESC LIMIT 1',
        )
        .get(...args)
      assert(
        !last || (ms > last.ms && states[JSON.parse(last.body).status].includes(status)),
        '审核状态或时间倒退，请按同一渠道及版本的实际流程导入 ' + channel + ' ' + version,
      )
      db.prepare('INSERT INTO review_log VALUES(?,?,?,?,?)').run(...args, ms, body)
      added++
    }
    return { source, added, duplicates: rows.length - added, origin: '本地登记' }
  })
}
const safeText = (v) => (typeof v === 'string' && /^[\p{L}\d_ .()/（）-]{1,80}$/u.test(v) ? v : null)
async function observe(p, c, invoke) {
  const values = {},
    issues = []
  if (!['douyin', 'taptap'].includes(c))
    return { channel: c, status: 'unsupported', issues: ['此渠道暂需用 reviews import 登记回执'] }
  const actions = c === 'taptap' ? ['versions', 'ad', 'switch', 'news', 'sign', 'gallery'] : ['status']
  for (const key of actions) {
    try {
      const v = await invoke(p, c, key)
      let data
      if (key === 'versions')
        data = {
          total: v.total,
          shown: v.list.length,
          flagged: v.list.filter((x) => x.release === true).length,
          risk: [...new Set(v.list.map((x) => safeText(x.risk)).filter(Boolean))],
        }
      else if (key === 'ad') data = safeText(v.status)
      else if (key === 'switch')
        data = [true, false, 'true', 'false', 0, 1].includes(v.enabled) ? v.enabled : null
      else if (key === 'status') {
        data = { stage: safeText(v.stage), publish: safeText(v.publish), hasReason: !!v.fail }
        assert(data.stage || data.publish, '无状态')
      } else {
        const list = Array.isArray(v) ? v : [v.list, v.items, v.activities, v.records].find(Array.isArray)
        data = Number.isSafeInteger(v.total) ? { total: v.total } : list ? { shown: list.length } : null
      }
      assert(data != null, '无有效读数')
      values[key] = data
    } catch {
      issues.push(key + ' 无有效读数，请用 native ' + c + ' ' + key + ' 核对账号、权限或结果')
    }
  }
  return {
    channel: c,
    status: !Object.keys(values).length ? 'failed' : issues.length ? 'partial' : 'read',
    values,
    issues,
  }
}
export async function reviews(p, db, x, y, opts = {}, invoke = native) {
  schema(db)
  const source = opts.source ?? (x === 'sync' ? 'live' : 'preview')
  assert(['preview', 'live'].includes(source), '请选择 preview 或 live')
  if (x === 'show') return reviewSummary(p, db, source)
  if (x === 'sync') {
    assert(opts.to && source === 'live' && !y, '只读同步需指定 --to 渠道，写入本地 live 快照')
    const items = []
    for (const c of p.targets) {
      const result = await observe(p, c, invoke)
      const last = db
        .prepare('SELECT body FROM review_reads WHERE channel=? ORDER BY id DESC LIMIT 1')
        .get(c)
      const prev = last && JSON.parse(last.body)
      const changed = prev
        ? Object.keys(result.values || {}).filter(
            (k) =>
              prev.values?.[k] !== undefined &&
              JSON.stringify(prev.values[k]) !== JSON.stringify(result.values[k]),
          )
        : []
      const row = { ...result, at: new Date().toISOString(), changed }
      items.push(row)
      if (result.status !== 'unsupported')
        db.prepare('INSERT INTO review_reads(at,channel,body) VALUES(?,?,?)').run(
          row.at,
          c,
          JSON.stringify(row),
        )
    }
    return {
      source,
      ok: items.every((r) => r.status === 'read'),
      items,
      note: '只读快照。changed 仅比较连续两次均可读取的字段。风险与发布标记按第一页统计。',
    }
  }
  const file = local(p.root, y || 'review-events.json')
  if (x === 'import') return add(p, db, source, file)
  assert(
    x === 'init' && source === 'preview' && !y,
    '使用 reviews init、import [文件]、show 或 sync --to 渠道',
  )
  const rows = ['submitted', 'rejected', 'revised', 'submitted', 'reviewing'].map((status, i) => ({
    game: p.cfg.id,
    channel: p.targets[0],
    version: p.cfg.version,
    source,
    status,
    at: new Date(Date.now() - (6 - i) * 60000).toISOString(),
    ref: 'sample-' + (i + 1),
    note: status === 'rejected' ? '截图尺寸待修正' : '',
  }))
  fs.writeFileSync(file, JSON.stringify(rows, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  return { source, file, next: 'lightfold reviews import' }
}
