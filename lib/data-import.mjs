import fs from 'node:fs'
import path from 'node:path'
import { reportProfile } from './report-profile.mjs'
import { hash, assert, channels, day, dateBefore, local, validDay, ver } from './core.mjs'
import { event } from './store.mjs'
import { moneyImport } from './hub-money.mjs'

const limit = 16 * 1024 ** 2
const columns = 'source,game,channel,type,id,billId,day,start,end,currency,amountFen,feeFen'.split(',')
const eventFields = ['game', 'source', 'channel', 'at', 'version', 'name', 'id', 'uid', 'sid', 'attempt']
const object = (r) => r && typeof r === 'object' && !Array.isArray(r)
const only = (r, names) => object(r) && Object.keys(r).every((k) => names.includes(k))

function readFile(file) {
  assert(typeof file === 'string' && file.trim(), '请指定本机 JSON 或账单 CSV 文件')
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
  assert(only(data, ['game', 'source', 'sample', 'rows', 'events', 'settlements']), '数据文件结构或字段错误')
  assert(data.game === game && data.source === source, '文件的游戏或来源不匹配')
  assert(data.sample === undefined || (data.sample === true && source === 'preview'), '样例仅限 preview')
  const { rows = [], events = [], settlements = [] } = data
  assert([rows, events, settlements].every(Array.isArray), '日报、事件和账单需为数组')
  assert(rows.length + events.length + settlements.length, '文件内没有可导入的记录')
  assert(
    rows.length <= 20000 && events.length <= 100000 && settlements.length <= 20000,
    '记录过多，请拆分导入',
  )
  return { rows, events, settlements, sample: data.sample === true }
}

// The shared importer can revise fields. Here only additions to missing fields are allowed.
// Its change preview is capped at 50 entries, so check every original row directly.
function addRows(p, db, source, rows) {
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
    if (!prior) continue
    const body = JSON.parse(prior.body)
    assert(
      Object.keys(r).every((k) => !Object.hasOwn(body, k) || r[k] === body[k]),
      '日报与已有指标冲突，请核对原始报表',
    )
  }
  const result = moneyImport(p, db, { kind: 'daily', source, data: rows, commit: true })
  return result.inserted + result.updated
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

// JSON records use the same contract and validation as settlement CSV. Prevent
// nested values, quoting, delimiters or whitespace from changing field boundaries.
function toCsv(p, source, records) {
  const lines = [columns.join(',')]
  for (const r of records) {
    checkRecord(p, source, r, columns)
    const row = { source, game: p.cfg.id, ...r }
    const values = columns.map((k) => {
      if (row[k] === undefined) return ''
      if (k === 'amountFen' || k === 'feeFen')
        assert(Number.isSafeInteger(row[k]), '账单金额或费用需为整数分')
      else assert(typeof row[k] === 'string' && !/[\s",]/.test(row[k]), '账单字段格式错误')
      return row[k]
    })
    lines.push(values.join(','))
  }
  return lines.join('\n')
}

// Imported business data is scoped to the game and actual account, never
// the short channel name alone. Bind inside the same transaction as the rows.
export function checkOwners(p, db, save = false) {
  const exists = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t)
  if (save) db.exec('CREATE TABLE IF NOT EXISTS data_owners(channel TEXT PRIMARY KEY, scope TEXT NOT NULL)')
  const owners = exists('data_owners'),
    clearing = exists('clearing_apps')
  if (!owners && !clearing) return
  const tables = save ? ['daily', 'events', 'settlement'].filter(exists) : []
  for (const c of p.targets) {
    const previous = owners && db.prepare('SELECT scope FROM data_owners WHERE channel=?').get(c)
    const original = clearing && db.prepare('SELECT appId FROM clearing_apps WHERE channel=?').get(c)
    const hasRows =
      save &&
      tables.some((t) =>
        db.prepare('SELECT 1 FROM ' + t + " WHERE source='live' AND channel=? LIMIT 1").get(c),
      )
    if (!previous && !original && !hasRows) continue
    const { app, invalid } = reportProfile(p, c)
    const id = app.appId ?? app.toyId ?? app.gameId ?? app.packageName ?? p.cfg.id
    const scope = hash(JSON.stringify([p.cfg.id, c, app.devId, id]))
    assert(
      !invalid && (!previous || previous.scope === scope) && (!original || original.appId === id),
      channels[c].label + ' 的账本归属与当前绑定不符，已停止合并。请恢复原作品绑定或新建工程。',
    )
    if (hasRows && !previous) db.prepare('INSERT INTO data_owners VALUES(?,?)').run(c, scope)
  }
}
export function importData(p, db, { file, source, sample } = {}) {
  assert(['live', 'preview'].includes(source), '导入需明确选择 live 或 preview 来源')
  const text = readFile(file)
  const csv = /\.csv$/i.test(file)
  const {
    rows = [],
    events = [],
    settlements = [],
    sample: isSample = false,
  } = csv ? {} : decode(text, p.cfg.id, source)
  assert(
    sample === undefined || sample === isSample,
    '演练文件须使用 --source sample，本机试玩用 --source preview。',
  )
  const ledger = csv ? text : settlements.length ? toCsv(p, source, settlements) : null
  const result = { source, rows: 0, events: 0, settlements: 0, duplicates: 0 }
  db.exec('SAVEPOINT data_import')
  try {
    if (rows.length) result.rows = addRows(p, db, source, rows)
    if (events.length) result.events = addEvents(p, db, source, events)
    result.duplicates = rows.length - result.rows + events.length - result.events
    if (ledger !== null) {
      const saved = moneyImport(p, db, { kind: 'settlement', source, data: ledger, commit: true })
      result.settlements = saved.inserted
      result.duplicates += saved.duplicates
    }
    if (source === 'live') checkOwners(p, db, true)
    return result
  } catch (error) {
    db.exec('ROLLBACK TO data_import')
    throw error
  } finally {
    db.exec('RELEASE data_import')
  }
}

function sampleEvents(events, { id: game, version }, channel, date, ads, recent) {
  // The SDK captures an anonymous subset of the platform audience, including
  // repeat visitors. A failed request must not create a show or reward.
  for (let n = 0; n < 6; n++) {
    const sid = 'sample-' + channel + '-' + date + '-' + n
    const uid = 'sample-' + channel + '-' + (n < 2 ? dateBefore(1, date) : date) + '-' + (n < 2 ? n + 2 : n)
    function emit(name, second, attempt) {
      const at = date + 'T1' + n + ':00:' + String(second).padStart(2, '0') + '+08:00'
      events.push({ at, game, channel, version, id: sid + '-' + name, uid, sid, name, attempt })
    }
    emit('session_start', 0)
    emit('game_start', 3)
    emit('game_finish', 20)
    if (!ads) continue
    const attempt = 'sample-ad-' + n
    emit('ad_request', 21, attempt)
    if (recent && n >= 3) emit('ad_error', 22, attempt)
    else {
      emit('ad_show', 22, attempt)
      emit('ad_reward', 52, attempt)
      emit('reward_grant', 53, attempt)
    }
  }
}

export function sampleData(p, { end = dateBefore(1), days = 7 } = {}) {
  assert(typeof days === 'number' || typeof days === 'string', '演练天数需为整数')
  days = Number(days)
  assert(
    validDay(end) && Number.isInteger(days) && days >= 1 && days <= 31,
    '截止日或演练天数无效，天数为 1~31',
  )
  const start = dateBefore(days - 1, end)
  assert(validDay(dateBefore(days * 2 - 1, end)), '演练日期超出范围')
  const header = { game: p.cfg.id, source: 'preview', sample: true }
  const rows = [],
    events = [],
    settlements = [],
    extra = []
  for (const channel of p.targets) {
    const ads = channels[channel].ad !== '禁用'
    let amountFen = 0
    for (let n = days * 2 - 1; n >= 0; n--) {
      const date = dateBefore(n, end),
        recent = n < days
      const traffic = [8, 20, 14, 2, 5, 17, 10][(n % days) % 7]
      const users = 220 + 2 * traffic + (recent ? 8 : 0)
      const row = {
        day: date,
        channel,
        version: p.cfg.version,
        visits: users + 115 + traffic,
        users,
        newDevices: 65 + traffic + (recent ? 4 : 0),
      }
      if (ads) {
        const impressions = (recent ? 80 : 170) + traffic
        Object.assign(row, { impressions, revenueFen: impressions * 6, spendFen: 360 })
        if (recent) amountFen += row.revenueFen
      }
      if (channel === 'bilibili') delete row.newDevices
      rows.push(row)
      if (channel !== 'bilibili') sampleEvents(events, p.cfg, channel, date, ads, recent)
    }
    if (!ads) continue
    const billId = 'sample-' + channel + '-' + start + '-' + end
    const common = { channel, day: end, currency: 'CNY' }
    const receipt = { ...common, type: 'receipt', billId }
    settlements.push(
      { ...common, type: 'bill', id: billId, start, end, amountFen, feeFen: 0 },
      { ...receipt, id: billId + '-first', amountFen: amountFen - 400 },
    )
    extra.push({ ...receipt, id: billId + '-extra', amountFen: 400 })
  }
  const delivery = local(p.root, 'delivery')
  fs.mkdirSync(delivery, { recursive: true, mode: 0o700 })
  const output = fs.realpathSync(delivery)
  for (const input of [p.src, p.cfg.canvasRoot, ...p.all.map((c) => p.cfg.channels[c].project)].filter(
    Boolean,
  )) {
    const abs = path.resolve(p.root, input)
    const dir = fs.existsSync(abs) ? fs.realpathSync(abs) : abs
    assert(output !== dir && !output.startsWith(dir + path.sep), '请把 delivery 放在游戏资源目录外')
  }
  const dir = fs.mkdtempSync(path.join(delivery, 'data-preview-'))
  function write(name, data) {
    const file = path.join(dir, name)
    fs.writeFileSync(file, JSON.stringify({ ...header, ...data }, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    })
    return file
  }
  return {
    file: write('data.preview.json', { rows, events, settlements }),
    extra: extra.length ? write('extra.preview.json', { settlements: extra }) : null,
  }
}
