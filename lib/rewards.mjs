// The server owns eligibility and value. lookup must read independently verified
// completions, never the event collector or an object supplied by a player.
const id = (x) => typeof x === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(x)
const valid = (r) =>
  r && [r.game, r.channel, r.version, r.key].every(id) && ['revive', 'double', 'item'].includes(r.intent)
const deny = (reason) => ({ granted: false, changed: false, reason })
const ok = (changed) => ({ granted: true, changed, reason: changed ? 'granted' : 'already_granted' })

export function openRewards({
  file = ':memory:',
  now = Date.now,
  simulation = false,
  lookup = () => null,
} = {}) {
  if (simulation && file !== ':memory:') throw Error('演练只可使用独立内存账本')
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS rewards (
      game TEXT NOT NULL, player TEXT NOT NULL, intent TEXT NOT NULL, key TEXT NOT NULL,
      channel TEXT NOT NULL, version TEXT NOT NULL, units INTEGER NOT NULL,
      opened INTEGER NOT NULL, expires INTEGER NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0,
      attempt TEXT UNIQUE, eventId TEXT UNIQUE, grantedAt INTEGER,
      PRIMARY KEY(game, player, intent, key)
    );
  `)
  const byKey = ' WHERE game=? AND player=? AND intent=? AND key=?'
  const find = db.prepare('SELECT * FROM rewards' + byKey)
  const args = (player, r) => [r.game, player, r.intent, r.key]
  const match = (order, r) => order?.channel === r.channel && order?.version === r.version
  function issue(player, order, units = 1) {
    if (
      !id(player) ||
      !valid(order) ||
      !Number.isSafeInteger(units) ||
      units < 1 ||
      (order.intent === 'revive' && units !== 1)
    )
      throw Error('无效的发奖资格')
    const t = now()
    return (
      db
        .prepare(
          `INSERT INTO rewards(game,player,intent,key,channel,version,units,opened,expires)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(game,player,intent,key) DO NOTHING`,
        )
        .run(...args(player, order), order.channel, order.version, units, t, t + 180000).changes === 1
    )
  }
  function cancel(player, order) {
    if (!id(player) || !valid(order)) return false
    return (
      db
        .prepare(
          'UPDATE rewards SET cancelled=1' +
            byKey +
            ' AND channel=? AND version=? AND cancelled=0 AND grantedAt IS NULL',
        )
        .run(...args(player, order), order.channel, order.version).changes === 1
    )
  }
  function commit(player, r, approve) {
    const key = args(player, r)
    const order = find.get(...key)
    if (!match(order, r)) return deny('ineligible')
    if (order.cancelled) return deny('cancelled')
    if (order.grantedAt !== null) return order.attempt === r.attempt ? ok(false) : deny('duplicate')
    if (now() >= order.expires) return deny('expired')
    const proof = lookup(r.attempt)
    if (
      !proof ||
      proof.completed !== true ||
      proof.attempt !== r.attempt ||
      !id(proof.eventId) ||
      !Number.isSafeInteger(proof.endedAt) ||
      proof.endedAt < order.opened ||
      ['game', 'player', 'intent', 'key', 'channel', 'version'].some((k) => proof[k] !== order[k])
    )
      return deny('unverified')
    const fresh = (t) => proof.endedAt <= t && t < Math.min(order.expires, proof.endedAt + 60000)
    if (!fresh(now())) return deny('expired')
    if (db.prepare('SELECT 1 FROM rewards WHERE attempt=? OR eventId=?').get(r.attempt, proof.eventId))
      return deny('replay')
    // Synchronous, side-effect-free game predicate. The row itself is the entitlement.
    if (approve(Object.freeze({ ...order })) !== true) return deny('declined')
    const t = now()
    if (!fresh(t)) return deny('expired')
    const changed = db
      .prepare(
        'UPDATE rewards SET attempt=?,eventId=?,grantedAt=?' +
          byKey +
          ' AND cancelled=0 AND grantedAt IS NULL',
      )
      .run(r.attempt, proof.eventId, t, ...key).changes
    return changed ? ok(true) : deny('conflict')
  }
  function grant(player, receipt, approve) {
    const r = { ...receipt }
    if (
      !id(player) ||
      !valid(r) ||
      !id(r.attempt) ||
      r.verified !== false ||
      r.source !== (simulation ? 'simulation' : 'client') ||
      typeof approve !== 'function'
    )
      return deny('invalid')
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = commit(player, r, approve)
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  function grants(player, game) {
    return db
      .prepare(
        `SELECT intent,key,channel,version,units,attempt,grantedAt FROM rewards
      WHERE player=? AND game=? AND grantedAt IS NOT NULL ORDER BY grantedAt,key`,
      )
      .all(player, game)
  }
  return { issue, cancel, grant, grants, close: () => db.close() }
}

export function rehearseRewards() {
  let clock = 1000000
  const proofs = new Map(),
    checks = []
  const ledger = openRewards({ simulation: true, now: () => clock, lookup: (a) => proofs.get(a) })
  const player = 'demo',
    approve = () => true
  const fixture = (intent, key, eventId = 'mock-' + key) => {
    const order = { game: 'local', channel: 'demo', version: '1.0.0', intent, key }
    ledger.issue(player, order, intent === 'double' ? 50 : 1)
    const attempt = 'play-' + key
    proofs.set(attempt, { ...order, player, attempt, eventId, completed: true, endedAt: clock })
    return { ...order, attempt, verified: false, source: 'simulation' }
  }
  function check(name, result, reason) {
    checks.push({
      name,
      ok: result.reason === reason && result.changed === (reason === 'granted'),
      reason: result.reason,
      changed: result.changed,
    })
  }
  try {
    for (const intent of ['revive', 'double', 'item']) {
      const r = fixture(intent, intent)
      check(intent, ledger.grant(player, r, approve), 'granted')
      check(intent + ' 重复回执', ledger.grant(player, r, approve), 'already_granted')
    }
    const r = fixture('item', 'pending')
    check('缺少独立完播记录', ledger.grant(player, { ...r, attempt: 'unknown' }, approve), 'unverified')
    check(
      '游戏拒绝',
      ledger.grant(player, r, () => false),
      'declined',
    )
    let failed = false
    try {
      ledger.grant(player, r, () => {
        throw Error('业务异常')
      })
    } catch {
      failed = true
    }
    checks.push({ name: '异常回滚', ok: failed && ledger.grants(player, 'local').length === 3 })
    ledger.cancel(player, r)
    check('资格取消', ledger.grant(player, r, approve), 'cancelled')
    check('跨单重放', ledger.grant(player, fixture('item', 'other', 'mock-revive'), approve), 'replay')
    const late = fixture('revive', 'late')
    clock += 60000
    check('凭证过期', ledger.grant(player, late, approve), 'expired')
    const grants = ledger.grants(player, 'local')
    return {
      ok: checks.every((x) => x.ok) && grants.length === 3,
      scope: '本机 SQLite 内存演练，完播记录为模拟数据，未连接广告平台或实际发货',
      checks,
      grants,
    }
  } finally {
    ledger.close()
  }
}
