import fs from 'node:fs'
import path from 'node:path'
import { assert, channels, day, dateBefore, validDay, hash } from './core.mjs'
import { reportProfile } from './report-profile.mjs'
import { tx } from './store.mjs'

const header = 'source,game,channel,type,id,billId,day,start,end,currency,amountFen,feeFen'
const basis =
  '人民币分。应收 = 账单金额 − 费用，差额 = 已到账 − 应收。独立核对广告账单，不与日报收入或已结算额相加。'
const key = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,95}$/
const fen = (s) => /^\d+$/.test(s) && Number.isSafeInteger(Number(s))

// Imported business data is scoped to the game and actual account, never
// the short channel name alone. Bind inside the same transaction as the rows.
export function checkOwners(p, db, save = false, source = 'live') {
  const exists = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t)
  const table = source === 'preview' ? 'preview_data_owners' : 'data_owners'
  if (save) db.exec('CREATE TABLE IF NOT EXISTS ' + table + '(channel TEXT PRIMARY KEY, scope TEXT NOT NULL)')
  const owners = exists(table),
    clearing = source === 'live' && exists('clearing_apps')
  const workScoped = (c) => c === 'leyuan' || c === 'douyin'
  if (!owners && !clearing && !p.targets.some(workScoped)) return
  const tables = ['daily', 'events', 'settlement'].filter(exists)
  for (const c of p.targets) {
    const previous = owners && db.prepare('SELECT scope FROM ' + table + ' WHERE channel=?').get(c)
    const original = clearing && db.prepare('SELECT appId FROM clearing_apps WHERE channel=?').get(c)
    const hasRows =
      (save || (!previous && workScoped(c))) &&
      tables.some((t) =>
        db.prepare('SELECT 1 FROM ' + t + ' WHERE source=? AND channel=? LIMIT 1').get(source, c),
      )
    if (!previous && !original && !hasRows) continue
    assert(save || !hasRows, channels[c].label + ' 的旧账本归属不明，请在新工程中重新导入可核实的报表。')
    const { app, invalid } = reportProfile(p, c)
    const id = app.appId ?? app.toyId ?? app.gameId ?? app.packageName ?? p.cfg.id
    const identity = [p.cfg.id, c, app.devId, id]
    // Older scopes omitted the work identifier. Never adopt them on a new binding.
    if (c === 'leyuan') identity.push(app.gameCode, app.id)
    if (c === 'douyin') identity.push(app.taskId, app.id)
    const scope = hash(JSON.stringify(identity))
    assert(
      !invalid && (!previous || previous.scope === scope) && (!original || original.appId === id),
      channels[c].label + ' 的账本归属与当前绑定不符，已停止合并。请恢复原作品绑定或新建工程。',
    )
    if (hasRows && !previous) db.prepare('INSERT INTO ' + table + ' VALUES(?,?)').run(c, scope)
  }
}

// These columns cannot contain commas, quotes or embedded newlines. Allow quoted tokens and UTF-8 BOM.
function parse(p, file, targets, source) {
  const src = path.resolve(p.root, file)
  const stat = fs.statSync(src)
  assert(stat.isFile() && stat.size <= 8 * 1024 ** 2, '请选择不超过 8 MiB 的普通 CSV 文件')
  const lines = fs
    .readFileSync(src, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
  const fields = (line) => line.split(',').map((v) => v.trim().replace(/^"([^"]*)"$/, '$1'))
  assert(fields(lines[0]).join(',') === header, 'CSV 表头应为 ' + header)
  function* records() {
    for (let i = 1; i < lines.length; i++)
      if (lines[i].trim()) yield { at: 'CSV 第 ' + (i + 1) + ' 行', cols: fields(lines[i]) }
  }
  return validate(p, targets, source, records())
}

function validate(p, targets, source, records) {
  const rows = []
  for (const { at, cols } of records) {
    const [origin, game, channel, type, id, billId, date, start, end, currency, amount, fee] = cols
    assert(cols.length === 12 && rows.length < 20000, at + '需 12 列，每批最多 20000 条')
    assert(origin === source && game === p.cfg.id, at + '来源或游戏 ID 不匹配，请核对 --source 和 --root')
    assert(
      targets.includes(channel) && channels[channel].ad !== '禁用',
      at + '渠道不在所选范围内或不支持广告',
    )
    assert(type === 'bill' || type === 'receipt', at + '类型需为 bill 或 receipt')
    assert(key.test(id) && validDay(date), at + '单号或日期无效')
    assert(source !== 'live' || !/^sample-/i.test(id), at + '演练单号不可写入 live')
    assert(currency === 'CNY' && fen(amount), at + '仅支持 CNY 非负安全整数分')
    if (type === 'bill') {
      assert(
        !billId && validDay(start) && validDay(end) && start <= end && end <= date,
        at + '账期或出账日错误，账单行请留空 billId',
      )
      assert(fen(fee) && Number(fee) <= Number(amount), at + '费用需为不超过账单金额的非负整数分')
    } else {
      assert(
        key.test(billId) && Number(amount) > 0 && !start && !end && !fee,
        at + '到账需填 billId 和正整数分，留空账期和费用',
      )
    }
    rows.push({ at, channel, type, id, billId, date, start, end, amount: Number(amount), fee: Number(fee) })
  }
  assert(rows.length, '没有可导入的账单或到账记录')
  return rows
}

// Map JSON directly to the CSV contract. No escaping or delimiter round-trip.
export function saveSettlements(p, db, source, entries) {
  const columns = header.split(',')
  const records = entries.map((entry, i) => {
    assert(entry && typeof entry === 'object' && !Array.isArray(entry) &&
      Object.keys(entry).every((k) => columns.includes(k)), '账单字段无效')
    const row = { source, game: p.cfg.id, ...entry }
    const cols = columns.map((k) => {
      if (row[k] === undefined) return ''
      if (k === 'amountFen' || k === 'feeFen') assert(Number.isSafeInteger(row[k]), '金额需为整数分')
      else assert(typeof row[k] === 'string', '账单字段需为字符串')
      return String(row[k])
    })
    return { at: '账单第 ' + (i + 1) + ' 行', cols }
  })
  return save(p, db, source, validate(p, p.targets, source, records))
}

function save(p, db, source, rows) {
  assert(['live', 'preview'].includes(source), '账单来源错误')
  return tx(db, () => {
    db.exec(`CREATE TABLE IF NOT EXISTS settlement (
      source TEXT, channel TEXT, type TEXT, id TEXT, billId TEXT, day TEXT, start TEXT, end TEXT,
      amountFen INTEGER, feeFen INTEGER, PRIMARY KEY(source,channel,type,id))`)
    const lookup = db.prepare('SELECT * FROM settlement WHERE source=? AND channel=? AND type=? AND id=?')
    const insert = db.prepare('INSERT INTO settlement VALUES(?,?,?,?,?,?,?,?,?,?)')
    let inserted = 0
    // Resolve references even when the bank export comes before the platform rows.
    for (const r of rows.sort((a, b) => (a.type === 'receipt') - (b.type === 'receipt'))) {
      const pk = [source, r.channel, r.type, r.id]
      const old = lookup.get(...pk)
      if (old) {
        assert(
          old.billId === r.billId &&
            old.day === r.date &&
            old.start === r.start &&
            old.end === r.end &&
            old.amountFen === r.amount &&
            old.feeFen === r.fee,
          r.at + '单号冲突，本批未写入',
        )
        continue
      }
      if (r.type === 'receipt') {
        const bill = lookup.get(source, r.channel, 'bill', r.billId)
        assert(bill && bill.day <= r.date, r.at + '找不到对应账单或到账早于出账')
      }
      insert.run(...pk, r.billId, r.date, r.start, r.end, r.amount, r.fee)
      inserted++
    }
    const targets = [...new Set(rows.map((r) => r.channel))]
    for (const channel of targets) {
      assert(!db.prepare(`SELECT 1 FROM settlement WHERE source=? AND type='receipt'
        GROUP BY id HAVING count(*)>1 AND max(channel=?)=1 LIMIT 1`).get(source, channel),
        '到账流水已登记在其他渠道')
      assert(!db.prepare(`SELECT 1 FROM (
        SELECT start, lag(end) OVER (ORDER BY start) AS prior FROM settlement
        WHERE source=? AND channel=? AND type='bill'
      ) WHERE start<=prior LIMIT 1`).get(source, channel), '同渠道账期重叠')
    }
    checkOwners({ ...p, targets }, db, true, source)
    // Nonnegative inputs let us bound every possible report subset by the two source totals.
    const sums = db.prepare('SELECT type, sum(amountFen) AS n FROM settlement WHERE source=? GROUP BY type')
    sums.setReadBigInts(true)
    for (const row of sums.all(source))
      assert(row.n <= BigInt(Number.MAX_SAFE_INTEGER), '汇总金额超出安全整数分，本批未写入')
    return { source, rows: rows.length, inserted, duplicates: rows.length - inserted, note: basis }
  })
}

function billsAsOf(db, targets, source, end) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='settlement'").get()) return []
  const bills = new Map()
  const rows = db.prepare(`SELECT * FROM settlement WHERE source=? AND day<=?
    AND channel IN (${targets.map(() => '?').join(',')}) ORDER BY type,day,channel,id`)
  for (const r of rows.iterate(source, end, ...targets)) {
    const key = r.channel + ':' + (r.billId || r.id)
    if (r.type === 'bill') {
      const { channel, id, day, start, end, amountFen, feeFen } = r
      bills.set(key, {
        channel,
        id,
        day,
        start,
        end,
        amountFen,
        feeFen,
        expectedFen: amountFen - feeFen,
        paidFen: 0,
        receipts: [],
      })
    } else {
      const bill = bills.get(key)
      assert(bill && bill.day <= r.day, '到账记录缺少对应账单或早于出账')
      bill.paidFen += r.amountFen
      bill.receipts.push({ id: r.id, day: r.day, amountFen: r.amountFen })
    }
  }
  for (const b of bills.values()) {
    b.gapFen = b.paidFen - b.expectedFen
    b.status = !b.gapFen ? '已对平' : b.gapFen > 0 ? '超收' : b.paidFen ? '部分到账' : '待到账'
  }
  return [...bills.values()]
}

function summary(bills) {
  if (!bills.length) return null
  const sum = (name) => bills.reduce((n, b) => n + b[name], 0)
  const expectedFen = sum('expectedFen'),
    paidFen = sum('paidFen')
  return {
    bills: bills.length,
    expectedFen,
    paidFen,
    gapFen: paidFen - expectedFen,
    unmatched: bills.filter((b) => b.gapFen !== 0).length,
  }
}

export function settlementSummary(p, db, source) {
  if (!['preview', 'live'].includes(source)) return null
  checkOwners(p, db, false, source)
  return summary(billsAsOf(db, p.targets, source, day()))
}

function breakdown(bills) {
  if (!bills.length) return null
  const totals = summary(bills)
  const feeFen = bills.reduce((n, b) => n + b.feeFen, 0)
  return {
    ...totals,
    amountFen: totals.expectedFen + feeFen,
    feeFen,
    shortFen: bills.reduce((n, b) => n + Math.max(0, -b.gapFen), 0),
    overFen: bills.reduce((n, b) => n + Math.max(0, b.gapFen), 0),
  }
}

// Check overlaps before applying the issue-date filter, including older bills outside the window.
function overlaps(bills) {
  const found = new Set()
  let longest
  for (const b of [...bills].sort(
    (a, b) => a.channel.localeCompare(b.channel) || a.start.localeCompare(b.start),
  )) {
    if (longest?.channel === b.channel && longest.end >= b.start) {
      found.add(b)
      found.add(longest)
      if (longest.end >= b.end) continue
    }
    longest = b
  }
  return found
}

function show(db, source, targets, start, end) {
  const all = billsAsOf(db, targets, source, end)
  const shared = overlaps(all)
  const bills = all.filter((b) => !start || b.day >= start)
  const warnings = []
  const daily = db.prepare(`SELECT day, count(*) AS n, count(json_extract(body,'$.revenueFen')) AS ads,
    count(json_extract(body,'$.impressions')) AS hits, max(version='unknown') AS allVersions,
    sum(json_extract(body,'$.revenueFen')) AS amount FROM daily
    WHERE source=? AND day BETWEEN ? AND ? AND channel=? GROUP BY day`)
  // A whole bill may extend beyond the requested ad window. Validate display
  // versions for its entire period before claiming that daily amounts match.
  const absentVersion = db.prepare(`SELECT 1 FROM events e
    WHERE e.source=? AND e.day BETWEEN ? AND ? AND e.channel=? AND e.name='ad_show'
    AND NOT EXISTS (SELECT 1 FROM daily d WHERE d.source=e.source AND d.day=e.day
      AND d.channel=e.channel AND d.version IN ('unknown', e.version)) LIMIT 1`)
  for (const b of bills) {
    const warn = (message) => warnings.push(b.channel + ' / ' + b.id + '  ' + message)
    if (b.expectedFen > 0 && !b.receipts.length) warn('缺到账凭证，到账和差额未知')
    else if (b.gapFen)
      warn(b.status + '，' + (b.gapFen < 0 ? '尚差 ' : '多收 ') + Math.abs(b.gapFen) + ' 分')
    b.dailyRevenueFen = b.dailyGapFen = null
    if (shared.has(b)) {
      warn('同渠道账期重叠，跳过日报比对')
      continue
    }
    const rows = daily.all(source, b.start, b.end, b.channel)
    const days = (Date.parse(b.end) - Date.parse(b.start)) / 86400000 + 1
    if (
      rows.length !== days ||
      rows.some((r) => r.ads !== r.n || r.hits !== r.n || (r.allVersions && r.n > 1)) ||
      absentVersion.get(source, b.start, b.end, b.channel)
    ) {
      if (source === 'live') warn('账期内广告日报有缺失')
      continue
    }
    const amount = rows.reduce((n, r) => n + r.amount, 0)
    if (!Number.isSafeInteger(amount)) {
      warn('日报合计超出安全整数分，跳过比对')
      continue
    }
    b.dailyRevenueFen = amount
    b.dailyGapFen = b.amountFen - amount
    if (b.dailyGapFen) warn('账单金额与广告日报相差 ' + b.dailyGapFen + ' 分')
  }
  const totals = (rows) => rows.some((b) => shared.has(b)) ? null : breakdown(rows)
  const byChannel = targets
    .map((channel) => {
      const part = bills.filter((b) => b.channel === channel)
      return part.length ? { channel, ...totals(part) } : null
    })
    .filter(Boolean)
  return { source, start, end, summary: totals(bills), byChannel, bills, warnings, note: basis }
}

// Expose unknown balances to the CLI, keeping the reconciliation engine's
// internal running sums intact for callers which compute their own ledgers.
export function visibleSettlement(r) {
  const missing = (b) => b.expectedFen > 0 && !b.receipts.length
  for (const s of [r.summary, ...r.byChannel]) {
    if (!s) continue
    const absent = r.bills.filter((b) => (!s.channel || b.channel === s.channel) && missing(b))
    if (!absent.length) continue
    s.unverifiedFen = absent.reduce((n, b) => n + b.expectedFen, 0)
    s.paidFen = s.gapFen = s.shortFen = s.overFen = null
  }
  for (const b of r.bills.filter(missing)) {
    b.paidFen = b.gapFen = null
    b.status = '缺到账凭证'
  }
  return r
}
export function settle(p, db, action, file, opts = {}) {
  const { source = 'preview', end = day() } = opts
  const targets = opts.to === undefined ? p.targets : opts.to.split(',')
  assert(['import', 'show'].includes(action), '请使用 settle import 或 show')
  assert(['preview', 'live'].includes(source), '来源请选择 preview 或 live')
  assert(
    targets.length && targets.every((c) => p.targets.includes(c)) && new Set(targets).size === targets.length,
    '渠道不存在或重复',
  )
  assert(validDay(end) && end >= '0001-01-01', '截止日请用 YYYY-MM-DD')
  assert(!opts.version && !opts.replace && !opts.merge, '账单按渠道跨版本核对，不能按版本筛选或覆盖')
  if (action === 'show') {
    assert(file === undefined, 'settle show 不需要文件')
    const n = opts.days === undefined ? null : Number(opts.days)
    assert(n === null || (Number.isInteger(n) && n >= 1 && n <= 366), '天数需为 1~366 的整数')
    checkOwners({ ...p, targets }, db, false, source)
    return show(db, source, targets, n ? dateBefore(n - 1, end) : null, end)
  }
  assert(opts.days === undefined, '--days 仅用于 settle show')
  file ??= 'settlement.csv'
  assert(typeof file === 'string' && /\.csv$/i.test(file), '请指定 CSV 文件')
  assert(opts.end === undefined, '导入按原始单据日期写入，请在 show 时指定 --end')
  const rows = parse(p, file, targets, source)
  return tx(db, () => {
    checkOwners({ ...p, targets: [...new Set(rows.map((row) => row.channel))] }, db, false, source)
    return save(p, db, source, rows)
  })
}
