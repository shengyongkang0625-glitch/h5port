import { assert } from './core.mjs'
import { current, effective, calendar, tx } from './store.mjs'
import { multiOps } from './bulk.mjs'

// Accept timestamps returned by snapshot without dropping any time precision.
const seconds = (s) => (typeof s === 'string' ? s.replace(/\.000(?=Z$|[+-]\d\d:\d\d$)/, '') : s)

// Exclude the wall clock and change timestamps so a preview can be compared on confirmation.
function snapshot(db, channel, now) {
  const { rev, announcement, multiplier, ads, activity } = effective(db, channel, now)
  const base = current(db, channel)
  const windows = calendar(db, channel).map(({ id, starts, ends, note, multiplier }) => ({
    id,
    from: new Date(starts).toISOString(),
    until: new Date(ends).toISOString(),
    announcement: note,
    multiplier,
  }))
  return {
    channel,
    rev,
    announcement,
    multiplier,
    ads,
    base: { announcement: base.announcement, multiplier: base.multiplier },
    ...(activity ? { active: windows.find((w) => w.id === activity) } : {}),
    upcoming: windows.filter((w) => Date.parse(w.from) > now),
  }
}

const exists = (db, name) =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)

function undoConflict(p, db, kind, entries, now, replacement) {
  for (const entry of entries) {
    const { channel, rev, prev, id } = entry
    if (!p.all.includes(channel)) return '项目已移除此渠道 ' + channel
    if (kind === 'schedule') {
      const windows = calendar(db, channel)
      const original = windows.find((c) => c.id === id)
      if (!original) return '排期已变动，整批保持原样'
      if (original.ends <= now) return '排期已结束，无法撤销或改期'
      if (
        original.starts !== Date.parse(entry.from) ||
        original.ends !== Date.parse(entry.until) ||
        original.note !== entry.announcement ||
        original.multiplier !== entry.multiplier
      ) return '排期已变动，整批保持原样'
      if (replacement) {
        const clash = windows.find(
          (c) => c.id !== id && c.starts < replacement.ends && c.ends > replacement.starts,
        )
        if (clash) return channel + ' 与活动「' + clash.note + '」重叠，整批保持原样'
      }
    } else {
      const latest = current(db, channel)
      if (latest.rev !== rev) return '后续修订冲突 ' + channel + '，整批保持原样'
      if (!latest.ads && current(db, channel, prev).ads) return '撤销会开启广告，操作已阻止'
    }
  }
}

export function opsStatus(p, db) {
  const now = Date.now()
  const items = p.all.map((channel) => snapshot(db, channel, now))
  const batches = []
  if (exists(db, 'batch_ops')) {
    const timestamps = exists(db, 'hub_ops_audit')
      ? db.prepare(
          "SELECT min(CASE WHEN kind!='undo' THEN at END) AS at, max(CASE WHEN kind='undo' THEN at END) AS undoneAt FROM hub_ops_audit WHERE batch_id=?",
        )
      : null
    for (const row of db.prepare('SELECT * FROM batch_ops ORDER BY id DESC').all()) {
      const entries = JSON.parse(row.body)
      const undone = !!row.undone
      const reason = undone ? '已撤销' : undoConflict(p, db, row.kind, entries, now)
      const first = entries[0]
      const scheduled = row.kind === 'schedule'
      batches.push({
        id: row.id,
        kind: row.kind,
        channels: entries.map((e) => e.channel),
        scheduleIds: scheduled ? entries.map((e) => e.id) : [],
        ...(scheduled && {
          from: new Date(first.from).toISOString(),
          until: new Date(first.until).toISOString(),
        }),
        ...(entries.every((e) => e.announcement === first.announcement) && {
          announcement: first.announcement,
        }),
        ...(entries.every((e) => e.multiplier === first.multiplier) && {
          multiplier: first.multiplier,
        }),
        undone,
        canUndo: !reason,
        reason,
        ...timestamps?.get(row.id),
      })
    }
  }
  return { items, batches }
}

function targetsFor(p, db, input, now) {
  const { kind, channels, id } = input
  if (kind !== 'undo' && kind !== 'reschedule') {
    assert(
      Array.isArray(channels) &&
        channels.length &&
        new Set(channels).size === channels.length &&
        channels.every((channel) => p.all.includes(channel)),
      '请选择有效且不重复的项目渠道',
    )
    return channels
  }
  assert(
    ['string', 'number'].includes(typeof id) && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(+id),
    '请提供完整的批次编号',
  )
  const row =
    exists(db, 'batch_ops') && db.prepare('SELECT * FROM batch_ops WHERE id=? AND undone=0').get(+id)
  assert(row, '批次不存在或已撤销')
  let replacement
  if (kind === 'reschedule') {
    assert(row.kind === 'schedule', '仅排期批次可以改期')
    const starts = Date.parse(input.from)
    const ends = Date.parse(input.until)
    assert(starts < ends, '排期时间无效，开始时间需早于结束时间')
    assert(ends > now, '新排期已结束，请重新选择时间')
    replacement = { starts, ends }
  }
  const entries = JSON.parse(row.body)
  const targets = entries.map((e) => e.channel)
  assert(
    channels === undefined ||
      (Array.isArray(channels) &&
        channels.length === targets.length &&
        targets.every((c) => channels.includes(c))),
    kind === 'undo' ? '只能撤销完整批次' : '只能改期完整批次',
  )
  const conflict = undoConflict(p, db, row.kind, entries, now, replacement)
  assert(!conflict, conflict)
  return targets
}

function audit(db, result) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS hub_ops_audit (seq INTEGER PRIMARY KEY, at TEXT, kind TEXT, batch_id INTEGER, body TEXT, UNIQUE(batch_id, kind))',
  )
  db.prepare('INSERT INTO hub_ops_audit(at,kind,batch_id,body) VALUES(?,?,?,?)').run(
    new Date().toISOString(),
    result.kind,
    result.id,
    JSON.stringify(result.items),
  )
}

export function opsAction(p, db, input) {
  assert(input && typeof input === 'object', '缺少运营参数')
  const { kind, commit = false, announcement, multiplier, from, until } = input
  assert(
    ['set', 'schedule', 'undo', 'reschedule'].includes(kind) && typeof commit === 'boolean',
    '运营操作或确认参数无效',
  )
  assert(!Object.hasOwn(input, 'ads'), '运营面板不允许更改广告开关')
  const fields = [
    'kind',
    'commit',
    'channels',
    ...(kind === 'undo' ? ['id'] : ['announcement', 'multiplier']),
  ]
  if (kind === 'schedule' || kind === 'reschedule') fields.push('from', 'until')
  if (kind === 'reschedule') fields.push('id')
  assert(
    Object.keys(input).every((k) => fields.includes(k)),
    '运营参数与操作不匹配',
  )
  if (multiplier !== undefined)
    assert(
      ['string', 'number'].includes(typeof multiplier) && /^(?:[1-9]|10)$/.test(multiplier),
      '倍率需为 1~10 整数',
    )

  return tx(db, () => {
    // multiOps joins an outer transaction. Isolate the whole batch even if its caller catches a failure.
    db.exec('SAVEPOINT hub_ops')
    try {
      const now = Date.now()
      const targets = targetsFor(p, db, input, now)
      const before = targets.map((c) => snapshot(db, c, now))
      const changes = () =>
        targets.map((channel, i) => ({
          channel,
          before: before[i],
          after: snapshot(db, channel, now),
        }))
      let id
      if (kind === 'undo' || kind === 'reschedule') {
        id = multiOps(p, db, 'undo', String(input.id), {}).undone
        if (commit && kind === 'reschedule') audit(db, { kind: 'undo', id, items: changes() })
      }
      if (kind !== 'undo') {
        const action = kind === 'reschedule' ? 'schedule' : kind
        id = multiOps({ ...p, targets }, db, action, undefined, {
          to: targets.join(','),
          announcement,
          multiplier,
          from: seconds(from),
          until: seconds(until),
        }).id
      }
      const result = { ok: true, kind, commit, id, items: changes() }
      if (commit) audit(db, result)
      else db.exec('ROLLBACK TO hub_ops')
      return result
    } catch (error) {
      db.exec('ROLLBACK TO hub_ops')
      throw error
    } finally {
      db.exec('RELEASE hub_ops')
    }
  })
}
