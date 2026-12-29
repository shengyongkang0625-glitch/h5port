import fs from 'node:fs'
import path from 'node:path'
import { assert, channels, day, dateBefore, hash, local, validDay } from './core.mjs'
import { reconcile, saveIncome } from './reconcile.mjs'
import { saveSettlement } from './settle.mjs'

const kinds = ['daily', 'bills', 'receipts']
const object = (x) => x && typeof x === 'object' && !Array.isArray(x)
const text = (x) => typeof x === 'string' && x.length && x === x.trim()
function keys(x, allowed, at) {
  assert(object(x) && Object.keys(x).every((k) => allowed.includes(k)), at + '格式错误或含未知字段')
}

function safePath(p, file) {
  const dest = local(p.root, file)
  const dirs = [p.src, p.cfg.canvasRoot, ...p.all.map((c) => p.cfg.channels[c].project)]
  for (const dir of dirs.filter(Boolean)) {
    const rel = path.relative(path.resolve(p.root, dir).toLowerCase(), dest.toLowerCase())
    assert(rel.startsWith('..' + path.sep), '请将清单和报表保存在项目内、游戏资源目录外')
  }
  return dest
}

function example(p, file, channel, end) {
  const start = dateBefore(1, end),
    appId = 'sample-' + channel
  const base = file.slice(0, -5) + '.preview.'
  const daily = {
    file: base + 'daily.csv',
    unit: 'yuan',
    rows: 3,
    totalFen: 10500,
    columns: { appId: '应用', day: '日期', slot: '广告位', impressions: '展示', amount: '分成收入' },
  }
  const bills = {
    file: base + 'bills.csv',
    unit: 'yuan',
    rows: 1,
    totalFen: 10500,
    columns: {
      appId: '应用',
      id: '账单号',
      start: '开始',
      end: '结束',
      day: '出账日',
      amount: '金额',
      fee: '扣费',
    },
  }
  const receipts = {
    file: base + 'receipts.tsv',
    unit: 'fen',
    rows: 2,
    totalFen: 10400,
    columns: { id: '流水号', billId: '账单号', day: '到账日', amount: '入账金额', currency: '币种' },
  }
  const manifest = {
    source: 'preview',
    sample: true,
    game: p.cfg.id,
    channel,
    appId,
    currency: 'CNY',
    start,
    end,
    daily,
    bills,
    receipts,
  }
  const files = new Map([
    [
      daily.file,
      [
        '应用,日期,广告位,展示,分成收入',
        appId + ',' + start + ',A,"1,200",25.50',
        appId + ',' + start + ',B,200,9.5',
        appId + ',' + end + ',A,800,70',
      ],
    ],
    [
      bills.file,
      [
        '应用,账单号,开始,结束,出账日,金额,扣费',
        [appId, 'sample-B', start, end, end, '105.00', '1.00'].join(','),
      ],
    ],
    [
      receipts.file,
      [
        '流水号\t账单号\t到账日\t入账金额\t币种',
        ...['10000', '400'].map((n, i) =>
          ['sample-R' + i + '-' + channel, 'sample-B', end, n, 'CNY'].join('\t'),
        ),
      ],
    ],
    [file, [JSON.stringify(manifest, null, 2)]],
  ])
  for (const name of files.keys())
    assert(!fs.lstatSync(safePath(p, name), { throwIfNoEntry: false }), '已有同名文件，不覆盖')
  for (const [name, lines] of files)
    fs.writeFileSync(safePath(p, name), lines.join('\r\n') + '\r\n', { flag: 'wx', mode: 0o600 })
  return {
    ok: true,
    source: 'preview',
    channel,
    start,
    end,
    files: [...files.keys()],
    note: '生成本机演练文件，尚未导入。模拟数据不可用于 live。',
  }
}

function read(p, file, max) {
  const name = safePath(p, file)
  const st = fs.lstatSync(name)
  assert(st.isFile() && st.size <= max, '清单限 1 MiB，每张表限 8 MiB，需为普通文件')
  const data = fs.readFileSync(name)
  let value
  try {
    value = new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    throw Error('请将文件另存为 UTF-8')
  }
  assert(!value.includes('\0'), '文件不可含空字符')
  return { value, sha256: hash(data) }
}

// Quoted separators, escaped quotes and line breaks are common in unused bank memo columns.
function* records(raw, sep, kind) {
  const s = raw.replace(/\r\n?/g, '\n') + '\n'
  let line = 1,
    first = 1,
    row = [],
    value = '',
    quoted = false,
    closed = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          value += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else {
        value += c
        if (c === '\n') line++
      }
    } else if (c === sep || c === '\n') {
      assert(row.length < 256, kind + ' 列数超过 256')
      row.push(value.trim())
      value = ''
      closed = false
      if (c === '\n') {
        if (row.length > 1 || row[0]) yield { at: kind + ' 第 ' + first + ' 行', row }
        row = []
        first = ++line
      }
    } else if (c === '"' && !value && !closed) quoted = true
    else {
      assert(c !== '"' && (!closed || c === ' '), kind + ' 第 ' + line + ' 行引号错误')
      value += c
    }
  }
  assert(!quoted, kind + ' 第 ' + first + ' 行引号未闭合')
}

function date(v, at) {
  const m = v.match(/^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/)
  const d = m
    ? [m[1], m[3].padStart(2, '0'), m[4].padStart(2, '0')].join('-')
    : v.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')
  assert(validDay(d) && d >= '0001-01-01' && d <= day(), at + ' 日期无效或晚于今天')
  return d
}

function number(v, at, yuan = false) {
  const m = v.match(/^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/)
  assert(m && (yuan || !m[2]), at + (yuan ? ' 元金额格式错误，最多两位小数' : ' 需非负整数'))
  const n = Number(m[1].replaceAll(',', '') + (yuan ? (m[2] || '').padEnd(2, '0') : ''))
  assert(Number.isSafeInteger(n), at + ' 数值超出安全整数')
  return n
}

function table(p, m, kind, dates, daily, cash) {
  const spec = m[kind],
    bank = kind === 'receipts',
    report = kind === 'daily'
  keys(spec, ['file', 'unit', 'rows', 'totalFen', 'columns', ...(bank ? ['links'] : [])], kind)
  const { file, unit, columns, links } = spec
  assert(
    text(file) && /\.(csv|tsv)$/i.test(file) && ['yuan', 'fen'].includes(unit),
    kind + ' 请指定 CSV/TSV 文件和金额单位 yuan 或 fen',
  )
  assert(m.source !== 'live' || !/\.preview\./i.test(file), '演练文件不可写入 live')
  const required = [
    'day',
    'amount',
    ...(report
      ? ['appId', 'impressions']
      : bank
        ? ['id', ...(links ? [] : ['billId'])]
        : ['appId', 'id', 'start', 'end', 'fee']),
  ]
  keys(
    columns,
    [...required, 'source', 'game', 'channel', 'currency', ...(report ? ['slot'] : bank ? ['appId'] : [])],
    kind + ' 列映射',
  )
  const labels = Object.values(columns)
  assert(
    required.every((k) => Object.hasOwn(columns, k)) &&
      labels.every(text) &&
      new Set(labels).size === labels.length,
    kind + ' 缺必需列映射或重复映射',
  )
  if (links !== undefined) assert(object(links) && Object.values(links).every(text), '请按流水号明确对应账单')
  const { value, sha256 } = read(p, file, 8 * 1024 ** 2)
  const rows = records(value, /\.tsv$/i.test(file) ? '\t' : ',', kind)
  const head = rows.next().value?.row
  assert(
    head && head.every(text) && new Set(head).size === head.length && labels.every((k) => head.includes(k)),
    kind + ' 表头缺失、重复或与映射不符',
  )
  const indices = Object.entries(columns).map(([k, v]) => [k, head.indexOf(v)])
  const seen = new Set()
  let n = 0,
    totalFen = 0
  for (const { at, row } of rows) {
    assert(++n <= 20000 && row.length === head.length, at + ' 列数错误或超过 20000 条')
    const r = Object.fromEntries(indices.map(([k, i]) => [k, row[i]]))
    for (const k of ['source', 'game', 'channel', 'appId', 'currency'])
      assert(!(k in r) || r[k] === m[k], at + ' 来源、应用、渠道或币种不匹配')
    const d = date(r.day, at),
      amount = number(r.amount, at, unit === 'yuan')
    totalFen += amount
    assert(Number.isSafeInteger(totalFen), at + ' 合计金额超界')
    if (report) {
      assert(dates.has(d) && (!columns.slot || r.slot), at + ' 超出广告窗口或广告位为空')
      assert(!/^(合计|汇总|总计|全部|全部广告位|total|all)$/i.test(r.slot), at + ' 请剔除汇总行')
      const id = d + '/' + (r.slot || '')
      assert(!seen.has(id), at + ' 重复日期或广告位，请勿混入汇总行')
      seen.add(id)
      const hits = number(r.impressions, at)
      assert(hits || !amount, at + ' 收入非零但展示为零')
      const item = daily.get(d) || {
        channel: m.channel,
        version: 'unknown',
        day: d,
        impressions: 0,
        revenueFen: 0,
      }
      item.impressions += hits
      item.revenueFen += amount
      daily.set(d, item)
    } else {
      assert(!seen.has(r.id), at + ' 批内单号重复')
      seen.add(r.id)
      const start = bank ? '' : date(r.start, at),
        end = bank ? '' : date(r.end, at)
      if (!bank) assert(dates.has(start) && dates.has(end), at + ' 账期超出广告窗口')
      if (links) assert(Object.hasOwn(links, r.id), at + ' 流水缺对应账单')
      const billId = bank ? (links ? links[r.id] : r.billId) : ''
      const fee = bank ? '' : String(number(r.fee, at, unit === 'yuan'))
      cash.push({
        at,
        cols: [
          m.source,
          m.game,
          m.channel,
          bank ? 'receipt' : 'bill',
          r.id,
          billId,
          d,
          start,
          end,
          'CNY',
          String(amount),
          fee,
        ],
      })
    }
  }
  assert(!links || Object.keys(links).length === n, '流水映射包含未出现的流水号')
  assert(
    n &&
      (spec.rows === undefined || spec.rows === n) &&
      (spec.totalFen === undefined || spec.totalFen === totalFen),
    kind + ' 空表、行数或金额与清单不匹配',
  )
  return { sha256, rows: n, totalFen }
}

export async function clearing(p, db, action, file = 'clearing.json', opts = {}) {
  const { source = 'preview', to: channel } = opts
  assert(['init', 'check', 'import'].includes(action), '请使用 clearing init、check 或 import')
  assert(
    ['preview', 'live'].includes(source) && text(file) && /\.json$/i.test(file),
    '请指定 preview 或 live 及 JSON 清单',
  )
  assert(
    p.targets.includes(channel) && channels[channel].ad !== '禁用',
    '请用 --to 指定单个可接广告的项目渠道',
  )
  assert(
    !opts.merge && !opts.version && !opts.replace && !opts.online && !opts.days && !opts['dry-run'],
    '本地对账按清单全版本核算，试算请用 check',
  )
  if (action === 'init') {
    const end = opts.end ?? dateBefore(1)
    assert(
      source === 'preview' && validDay(end) && end >= '0002-01-01' && end <= day(),
      '演练仅支持 preview，截止日不能晚于今天',
    )
    return example(p, file, channel, end)
  }
  assert(opts.end === undefined, '请在清单指定广告窗口')
  const doc = read(p, file, 1024 ** 2)
  let m
  try {
    m = JSON.parse(doc.value)
  } catch {
    throw Error('对账清单 JSON 格式错误')
  }
  keys(m, ['source', 'sample', 'game', 'channel', 'appId', 'currency', 'start', 'end', ...kinds], '清单')
  assert(
    m.source === source && m.game === p.cfg.id && m.channel === channel && m.currency === 'CNY',
    '清单来源、游戏、渠道或币种不匹配',
  )
  const config = p.cfg.channels[channel]
  const expected = config.appId ?? config.gameId ?? config.packageName ?? p.cfg.id
  assert(
    text(m.appId) && ((source === 'preview' && m.appId === 'sample-' + channel) || m.appId === expected),
    '应用标识与项目不符',
  )
  assert(source === 'preview' || (!m.sample && !/^sample-/i.test(m.appId)), '演练数据不可写入 live')
  const { start, end } = m
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1
  assert(
    validDay(start) && validDay(end) && start >= '0002-01-01' && end <= day() && days >= 1 && days <= 366,
    '清单广告窗口需为 1 至 366 天，不能晚于今天',
  )
  const dates = new Set(Array.from({ length: days }, (_, i) => dateBefore(i, end)))
  const daily = new Map(),
    cash = [],
    files = {}
  for (const kind of kinds) if (Object.hasOwn(m, kind)) files[kind] = table(p, m, kind, dates, daily, cash)
  const digests = Object.values(files).map((x) => x.sha256)
  assert(digests.length && new Set(digests).size === digests.length, '请至少提供一张表，不能重复使用同一文件')
  const batch = hash(JSON.stringify([doc.sha256, files]))
  const committed = action === 'import'
  // Keep the audit and the provisional writes inside one SQLite transaction.
  assert(!db.isTransaction, '请独立执行对账导入')
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS clearing_batches(
      source TEXT,channel TEXT,batch TEXT,created TEXT,manifest TEXT,files TEXT,PRIMARY KEY(source,channel,batch))`)
    if (source === 'live') {
      db.exec('CREATE TABLE IF NOT EXISTS clearing_apps(channel TEXT PRIMARY KEY,appId TEXT NOT NULL)')
      db.prepare('INSERT OR IGNORE INTO clearing_apps VALUES(?,?)').run(channel, m.appId)
      assert(
        db.prepare('SELECT appId FROM clearing_apps WHERE channel=?').get(channel).appId === m.appId,
        '该渠道已通过 clearing 关联其他应用，不能混用历史账本',
      )
    }
    const imported = daily.size ? saveIncome(p, db, [...daily.values()], source, [channel], [...dates]) : null
    const settlement = cash.length ? saveSettlement(p, db, source, channel, cash) : null
    const audit = await reconcile(p, db, { to: channel, days, end, source })
    const item = audit.items[0]
    const included = new Set(item.bills.map((b) => b.id))
    if (m.receipts) {
      db.exec('CREATE INDEX IF NOT EXISTS clearing_receipt ON settlement(source,type,id,channel)')
      const elsewhere = db.prepare(
        "SELECT 1 FROM settlement WHERE source=? AND channel<>? AND type='receipt' AND id=?",
      )
      for (const { at, cols } of cash)
        if (cols[3] === 'receipt') {
          assert(included.has(cols[5]), at + ' 对应账期与窗口不相交')
          assert(!elsewhere.get(source, channel, cols[4]), at + ' 流水号已登记在其他渠道，请核实')
        }
    }
    if (m.bills) assert(!item.alerts.some((a) => a.code === 'OVERLAP'), '账期与其他账单重叠，请核实单号')
    const repeated = !db
      .prepare('INSERT OR IGNORE INTO clearing_batches VALUES(?,?,?,?,?,?)')
      .run(source, channel, batch, new Date().toISOString(), doc.sha256, JSON.stringify(files)).changes
    db.exec(committed ? 'COMMIT' : 'ROLLBACK')
    return {
      ok: audit.ok,
      action,
      committed,
      source,
      channel,
      start,
      end,
      asOf: audit.asOf,
      batch,
      repeated,
      manifestSha256: doc.sha256,
      files,
      daily: imported,
      settlement,
      alertCount: audit.alertCount,
      ...item,
      note: (committed ? '已导入本地账本。' : '仅试算，未写入账本。') + audit.note,
    }
  } catch (e) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw e
  }
}
