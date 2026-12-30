import path from 'node:path'
import { assert, day, dateBefore, validDay, ver, channels } from './core.mjs'

export function open(p) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(path.join(p.state, 'local.sqlite'))
  db.exec(
    'PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;' +
      'CREATE TABLE IF NOT EXISTS changes (rev INTEGER PRIMARY KEY, channel TEXT, at TEXT, body TEXT);' +
      'CREATE TABLE IF NOT EXISTS events (source TEXT,day TEXT,channel TEXT,version TEXT,id TEXT,uid TEXT,sid TEXT,name TEXT,attempt TEXT,PRIMARY KEY(source,channel,id));' +
      'CREATE INDEX IF NOT EXISTS bydate ON events(source,day);' +
      'CREATE UNIQUE INDEX IF NOT EXISTS ad ON events(source,channel,sid,name,attempt) WHERE attempt IS NOT NULL;' +
      "CREATE UNIQUE INDEX IF NOT EXISTS ad_terminal ON events(source,channel,sid,attempt) WHERE name IN ('ad_reward','ad_skip','ad_error');" +
      'CREATE TABLE IF NOT EXISTS daily (source TEXT,day TEXT,channel TEXT,version TEXT,body TEXT,PRIMARY KEY(source,day,channel,version));' +
      'CREATE TABLE IF NOT EXISTS uploads (mode TEXT,channel TEXT,k TEXT,status TEXT,at TEXT,body TEXT,PRIMARY KEY(mode,channel,k));',
  )
  return db
}
export function tx(db, fn) {
  if (db.isTransaction) return fn()
  db.exec('BEGIN IMMEDIATE')
  try {
    const value = fn()
    db.exec('COMMIT')
    return value
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
// Old projects may still contain business settings. Only read the local ad switch.
export function current(db, channel) {
  const row = db.prepare('SELECT * FROM changes WHERE channel=? ORDER BY rev DESC LIMIT 1').get(channel)
  return row
    ? { rev: row.rev, at: row.at, ads: JSON.parse(row.body).ads === true }
    : { rev: 0, ads: false }
}
export function recordAdSwitch(db, channel, ads) {
  assert(Object.hasOwn(channels, channel) && typeof ads === 'boolean', '广告开关无效')
  assert(!ads || channels[channel].ad !== '禁用', '该渠道不开放广告')
  return tx(db, () => {
    db.prepare('INSERT INTO changes(channel,at,body) VALUES(?,?,?)').run(
      channel, new Date().toISOString(), JSON.stringify({ ads }),
    )
    return current(db, channel)
  })
}
const id = (s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(s)
export function event(db, p, source, e, ts = Date.now()) {
  assert(['live', 'preview'].includes(source), '无效数据来源')
  assert(e?.game === p.cfg.id && p.all.includes(e.channel) && ver(e.version), '游戏、渠道或版本无效')
  const ad = ['ad_request', 'ad_show', 'ad_reward', 'ad_skip', 'ad_error', 'reward_grant'].includes(e.name)
  assert(
    ad ||
      [
        'session_start',
        'lobby_enter',
        'game_error',
        'game_start',
        'game_finish',
        'reward_offer',
        'reward_unavailable',
        'reward_click',
      ].includes(e.name),
    '未知事件',
  )
  assert(
    id(e.id) && id(e.uid) && id(e.sid) && (!ad || id(e.attempt)),
    '缺少事件、匿名设备、会话或广告请求标识',
  )
  assert(!ad || channels[e.channel].ad !== '禁用', '此渠道不允许广告')
  return db
    .prepare('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?,?,?,?)')
    .run(source, day(ts), e.channel, e.version, e.id, e.uid, e.sid, e.name, ad ? e.attempt : null).changes
}
export const cohortFields = ['cohortSize', 'returnedD1', 'returnedD3', 'returnedD7', 'cohortNetD7Fen']
export function checkCohort(d, first, source) {
  if (!cohortFields.some((k) => d[k] != null)) return
  if (source === 'live') {
    for (const n of [1, 3, 7])
      if (d['returnedD' + n] != null || (n === 7 && d.cohortNetD7Fen != null))
        assert(first <= dateBefore(n + 1), '分群回访或净额窗口尚未结束')
  }
  assert(
    Number.isSafeInteger(d.cohortSize) &&
      d.cohortSize > 0 &&
      cohortFields.slice(1, 4).every((k) => d[k] == null || d[k] <= d.cohortSize),
    '分群需提供正整数 cohortSize，回访人数不得超过群组人数',
  )
}
const metrics = [
  ...cohortFields,
  'visits',
  'users',
  'newDevices',
  'impressions',
  'revenueFen',
  'otherFen',
  'spendFen',
  'settledFen',
  'installs',
]
export function ingest(db, p, rows, merge = false, source = 'live') {
  assert(['live', 'preview'].includes(source), '日报来源无效')
  assert(Array.isArray(rows) && rows.length && rows.length <= 20000, '需提供 1~20000 行 JSON 数组')
  return tx(db, () => {
    const stmt = db.prepare('INSERT OR REPLACE INTO daily VALUES(?,?,?,?,?)')
    const seen = new Set()
    for (const row of rows) {
      const { day: d, channel, version } = row
      assert(
        (row.game === undefined || row.game === p.cfg.id) &&
          (row.source === undefined || row.source === source),
        '日报游戏或来源不匹配',
      )
      assert(
        p.all.includes(channel) && validDay(d) && (ver(version) || version === 'unknown'),
        '日期、渠道或版本无效',
      )
      const data = {}
      for (const [k, v] of Object.entries(row)) {
        if (['day', 'channel', 'version', 'source', 'game'].includes(k)) continue
        assert(
          metrics.includes(k) && Number.isSafeInteger(v) && v >= 0 && v <= 1e10,
          '未知指标或非负整数校验失败 ' + k,
        )
        data[k] = v
      }
      assert(
        Object.keys(data).length && 'revenueFen' in data === 'impressions' in data,
        '广告报表须成对提供收入分和计费展示',
      )
      assert(!('impressions' in data) || channels[channel].ad !== '禁用', '该渠道不支持广告报表')
      assert(!(data.impressions === 0 && data.revenueFen > 0), '有收入时计费展示应为正数')
      const key = d + channel + version
      assert(!seen.has(key), '同批次含重复行 ' + key)
      seen.add(key)
      const conflict = db
        .prepare(
          "SELECT 1 FROM daily WHERE source=? AND channel=? AND day=? AND (version='unknown') != (?='unknown')",
        )
        .get(source, channel, d, version)
      assert(!conflict, '同日同渠道不能混合全版本与分版本报表')
      const old = merge
        ? db
            .prepare('SELECT body FROM daily WHERE source=? AND channel=? AND day=? AND version=?')
            .get(source, channel, d, version)
        : null
      const combined = { ...JSON.parse(old?.body || '{}'), ...data }
      checkCohort(combined, d, source)
      stmt.run(source, d, channel, version, JSON.stringify(combined))
    }
    return {
      rows: rows.length,
      mode: merge ? '同维度指标更新' : '同日、同渠道、同版本整行覆盖',
      currency: 'CNY',
    }
  })
}
const sum = (rows, key) => {
  const values = rows.map((row) => row[key]).filter(Number.isFinite)
  return values.length ? values.reduce((a, b) => a + b, 0) : null
}
const totals = (rows) => {
  const result = {}
  for (const key of [
    ...metrics,
    'sessions',
    'entries',
    'gameErrors',
    'plays',
    'finishes',
    'requests',
    'shows',
    'rewards',
    'skips',
    'grants',
    'matchedGrants',
    'errors',
  ])
    result[key] = sum(rows, key)
  result.ecpm = result.impressions ? Math.round((result.revenueFen * 1000) / result.impressions) / 100 : null
  const paired = rows.filter((r) => r.spendFen != null && (r.revenueFen != null || r.otherFen != null))
  const gross = (r) => (r.revenueFen ?? 0) + (r.otherFen ?? 0)
  const costs = sum(paired, 'spendFen')
  const amount = paired.reduce((n, r) => n + gross(r), 0)
  result.contributionFen = paired.length ? amount - costs : null
  result.recovery = costs ? Math.round((10000 * amount) / costs) / 100 : null
  result.pairedRows = paired.length
  result.pairedIncomeFen = paired.length ? amount : null
  result.pairedSpendFen = costs
  const missing = rows.filter((r) => r.spendFen != null && r.revenueFen == null && r.otherFen == null)
  const noSpend = rows.filter((r) => r.spendFen == null && (r.revenueFen != null || r.otherFen != null))
  result.unpairedSpendFen = sum(missing, 'spendFen')
  result.unpairedIncomeFen = noSpend.length ? noSpend.reduce((n, r) => n + gross(r), 0) : null
  result.unpairedRows = missing.length + noSpend.length
  const settled = rows.filter((r) => r.settledFen != null && (r.revenueFen != null || r.otherFen != null))
  result.gapFen = settled.length ? settled.reduce((n, r) => n + r.settledFen - gross(r), 0) : null
  result.settledRows = settled.length
  result.monetizedRows = rows.filter((r) => r.impressions != null).length
  return result
}
export function report(db, p, { source = 'live', end = day(), days = 14, channel, version } = {}) {
  assert(
    ['live', 'preview'].includes(source) &&
      validDay(end) &&
      Number.isInteger(days) &&
      days >= 1 &&
      days <= 366,
    '来源、日期或天数无效',
  )
  const list = channel ? channel.split(',') : p.all
  assert(
    list.length && list.every((c) => p.all.includes(c)) && new Set(list).size === list.length,
    '渠道不存在或重复',
  )
  assert(!version || ver(version) || version === 'unknown', '版本无效')
  const start = dateBefore(days - 1, end),
    params = [source, start, end]
  let where = 'source=? AND day BETWEEN ? AND ?'
  if (channel) {
    where += ' AND channel IN (' + list.map(() => '?').join(',') + ')'
    params.push(...list)
  }
  if (version) {
    where += ' AND version=?'
    params.push(version)
  }
  const dates = Array.from({ length: days }, (_, i) => dateBefore(days - i - 1, end))
  const map = new Map()
  const byKey = (r) => [r.day, r.channel, r.version].join('/')
  const stored = db.prepare('SELECT * FROM daily WHERE ' + where).all(...params)
  for (const { source, body, ...r } of stored) map.set(byKey(r), { ...r, ...JSON.parse(body) })
  const events = db
    .prepare(
      "SELECT day,channel,version,count(distinct case when name='session_start' then sid end) as sessions," +
        "sum(name='lobby_enter') AS entries,sum(name='game_error') AS gameErrors,sum(name='game_start') AS plays,sum(name='game_finish') AS finishes,sum(name='ad_request') AS requests," +
        "sum(name='ad_show') AS shows,sum(name='ad_reward') AS rewards,sum(name='ad_skip') AS skips,sum(name='ad_error') AS errors,sum(name='reward_grant') AS grants, " +
        "sum(case when name='ad_reward' and exists (SELECT 1 FROM events g WHERE g.source=events.source and g.channel=events.channel and g.uid=events.uid and g.sid=events.sid and g.attempt=events.attempt and g.version=events.version and g.name='reward_grant') then 1 else 0 end) AS matchedGrants " +
        'FROM events WHERE ' +
        where +
        ' GROUP BY day,channel,version',
    )
    .all(...params)
  for (const r of events) {
    if (channels[r.channel].ad === '禁用')
      for (const k of ['requests', 'shows', 'rewards', 'skips', 'errors', 'grants', 'matchedGrants'])
        delete r[k]
    map.set(byKey(r), { ...map.get(byKey(r)), ...r })
  }
  for (const v of map.values()) {
    if (v.revenueFen != null || v.otherFen != null) v.grossFen = (v.revenueFen || 0) + (v.otherFen || 0)
    if (v.grossFen != null && v.spendFen != null) v.contributionFen = v.grossFen - v.spendFen
  }
  const rows = [...map.values()].sort((a, b) => byKey(a).localeCompare(byKey(b)))
  // Count anonymous devices afresh at each scope. Platform UV stays in its own column.
  const devices = (extra = '', rest = []) =>
    db
      .prepare(
        "SELECT count(distinct channel || '/' || uid) as n FROM events WHERE name='session_start' AND " +
          where +
          extra,
      )
      .get(...params, ...rest).n || null
  const versions = db
    .prepare(
      'SELECT version FROM daily WHERE source=? UNION SELECT version FROM events WHERE source=? ORDER BY version DESC',
    )
    .all(source, source)
    .map((v) => v.version)
  const cohorts = db
    .prepare(
      "WITH starts AS (SELECT channel,uid,day,version FROM events WHERE source=? AND name='session_start'), " +
        'firsts AS (SELECT channel,uid,min(day) AS d FROM starts GROUP BY channel,uid) ' +
        'SELECT f.channel,f.d AS day,count(distinct f.uid) AS newDevices,count(distinct b.uid) AS returned ' +
        'FROM firsts f JOIN starts a ON f.uid=a.uid AND f.channel=a.channel AND a.day=f.d ' +
        "LEFT JOIN starts b ON b.channel=f.channel AND b.uid=f.uid AND b.day=date(f.d,'+1 day') " +
        'WHERE f.d BETWEEN ? AND ? AND f.d < ? AND f.channel IN (' +
        list.map(() => '?').join(',') +
        ") AND (?='' OR a.version=?) GROUP BY f.channel,f.d",
    )
    .all(source, start, end, dateBefore(1), ...list, version || '', version || '')
  return {
    source,
    start,
    cohorts,
    end,
    channel,
    version,
    versions,
    days,
    totals: { ...totals(rows), devices: devices() },
    channels: list.map((c) => ({
      channel: c,
      ...totals(rows.filter((r) => r.channel === c)),
      devices: devices(' AND channel=?', [c]),
    })),
    trend: dates.map((d) => ({ day: d, ...totals(rows.filter((r) => r.day === d)) })),
    rows,
  }
}
