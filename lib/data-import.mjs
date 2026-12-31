import fs from 'node:fs'
import path from 'node:path'
import { checkOwners, saveSettlements } from './settle.mjs'
export { checkOwners }
import { assert, day, validDay, ver } from './core.mjs'
import { event, ingest, tx } from './store.mjs'

const limit = 16 * 1024 ** 2
const eventFields = ['game', 'source', 'channel', 'at', 'version', 'name', 'id', 'uid', 'sid', 'attempt']
const object = (r) => r && typeof r === 'object' && !Array.isArray(r)
const only = (r, names) => object(r) && Object.keys(r).every((k) => names.includes(k))

function readFile(file) {
  assert(typeof file === 'string' && file.trim(), '请指定本机 JSON 文件')
  let fd
  try {
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants
    fd = fs.openSync(path.resolve(file), O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    const stat = fs.fstatSync(fd)
    if (stat.isFile() && stat.size && stat.size <= limit) {
      const data = Buffer.alloc(stat.size + 1)
      if (fs.readSync(fd, data) === stat.size)
        return new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, stat.size))
    }
  } catch {
    // Paths and parser messages can contain identifiers from private exports.
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
  throw Error('请选择可读、非空、不超过 16 MiB 的 UTF-8 普通文件')
}

function decode(text, game, source) {
  let data
  try {
    data = JSON.parse(text, (key, value, context) => {
      if (typeof value === 'number')
        assert(Number.isSafeInteger(value) && /^\d+$/.test(context.source), '整数无效')
      return value
    })
  } catch {
    throw Error('请核对 JSON 格式，数量和金额分请填写非负安全整数')
  }
  assert(only(data, ['game', 'source', 'rows', 'events', 'settlements']), '数据文件仅支持 game、source、rows、events 和 settlements')
  assert(data.game === game && data.source === source, '文件的游戏或来源不匹配')
  const { rows = [], events = [], settlements = [] } = data
  assert([rows, events, settlements].every(Array.isArray), '日报、事件和账单需为数组')
  assert(rows.length + events.length + settlements.length, '文件内没有可导入的记录')
  assert(rows.length <= 20000 && events.length <= 100000 && settlements.length <= 20000, '记录过多，请拆分导入')
  return { rows, events, settlements }
}

// Keep the checked import additive. The low-level ingest operation allows revisions.
function addRows(p, db, source, rows) {
  let changed = 0
  const lookup = db.prepare('SELECT body FROM daily WHERE source=? AND day=? AND channel=? AND version=?')
  for (const r of rows) {
    assert(
      object(r) &&
        p.targets.includes(r.channel) &&
        validDay(r.day) &&
        (ver(r.version) || r.version === 'unknown'),
      '日报渠道、日期或版本无效',
    )
    const prior = lookup.get(source, r.day, r.channel, r.version)
    const body = JSON.parse(prior?.body || '{}')
    const metrics = Object.keys(r).filter((k) => !['game', 'source', 'day', 'version', 'channel'].includes(k))
    if (metrics.some((k) => !Object.hasOwn(body, k))) changed++
    assert(
      metrics.every((k) => !Object.hasOwn(body, k) || r[k] === body[k]),
      '日报与已有指标冲突，请核对原始报表',
    )
  }
  ingest(db, p, rows, true, source)
  return changed
}

function checkRecord(p, source, r, fields) {
  assert(only(r, fields), '记录格式错误或含未知字段')
  assert(
    (r.game === undefined || r.game === p.cfg.id) && (r.source === undefined || r.source === source),
    '记录与文件的游戏或来源不匹配',
  )
  assert(p.targets.includes(r.channel), '记录渠道不在所选范围内')
}

function addEvents(p, db, source, events) {
  // events stores the Beijing day only. Retain the imported instant separately so
  // an ID reused at a different time on the same day cannot pass as a retry.
  db.exec(`CREATE TABLE IF NOT EXISTS event_import_time (
    source TEXT, channel TEXT, id TEXT, at INTEGER, PRIMARY KEY(source,channel,id))`)
  const mark = db.prepare('INSERT INTO event_import_time VALUES(?,?,?,?)')
  const find =
    db.prepare(`SELECT e.*, t.at FROM events e LEFT JOIN event_import_time t USING(source,channel,id)
    WHERE e.source=? AND e.channel=? AND e.id=?`)
  const conflict = db.prepare(`SELECT 1 FROM events WHERE source=? AND channel=? AND sid=? AND attempt=?
    AND (uid<>? OR version<>?) LIMIT 1`)
  const later = db.prepare(`SELECT 1 FROM events e JOIN event_import_time t USING(source,channel,id)
    WHERE e.source=? AND e.channel=? AND e.sid=? AND e.attempt=? AND t.at>? LIMIT 1`)
  const iso =
    /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/
  let inserted = 0
  for (const r of events) {
    checkRecord(p, source, r, eventFields)
    assert(
      typeof r.at === 'string' && iso.test(r.at) && validDay(r.at.slice(0, 10)),
      '事件 at 需为带时区的 ISO 日期时间',
    )
    const ts = Date.parse(r.at)
    assert(Number.isFinite(ts) && validDay(day(ts)), '事件时间无效')
    assert(
      source !== 'live' || !(typeof r.id === 'string' && /^sample-/i.test(r.id)),
      '演练事件不可写入 live',
    )
    assert(r.attempt == null || /^ad_|^reward_grant$/.test(r.name), '仅广告事件可带 attempt')
    const key = [source, r.channel, r.id]
    if (event(db, p, source, { ...r, game: p.cfg.id }, ts)) {
      if (r.attempt)
        assert(
          !conflict.get(source, r.channel, r.sid, r.attempt, r.uid, r.version),
          '同一广告请求的设备或版本冲突',
        )
      if (r.attempt)
        assert(
          !later.get(source, r.channel, r.sid, r.attempt, ts),
          '同一广告请求的事件时间倒序，请按发生先后核对',
        )
      mark.run(...key, ts)
      inserted++
      continue
    }
    // INSERT OR IGNORE also fires on callback uniqueness and incompatible terminal results.
    const old = find.get(...key)
    assert(old, '广告回调冲突，请核对请求和终态')
    assert(
      old.day === day(ts) &&
        (old.at === null || old.at === ts) &&
        old.version === r.version &&
        old.uid === r.uid &&
        old.sid === r.sid &&
        old.name === r.name &&
        old.attempt === (r.attempt ?? null),
      '事件 ID 与已有记录冲突',
    )
  }
  return inserted
}

export function importData(p, db, { file, source } = {}) {
  assert(['live', 'preview'].includes(source), '导入需明确选择 live 或 preview 来源')
  const { rows, events, settlements } = decode(readFile(file), p.cfg.id, source)
  return tx(db, () => {
    // Verify existing rows before adding any. Ownerless legacy rows cannot be
    // distinguished from first imports once the new records are in the ledger.
    checkOwners(p, db, false, source)
    const added = rows.length ? addRows(p, db, source, rows) : 0
    const inserted = events.length ? addEvents(p, db, source, events) : 0
    const cash = settlements.length ? saveSettlements(p, db, source, settlements) : null
    checkOwners(p, db, true, source)
    const duplicates = rows.length - added + events.length - inserted + (cash?.duplicates || 0)
    return { source, rows: added, events: inserted, settlements: cash?.inserted || 0, duplicates }
  })
}
