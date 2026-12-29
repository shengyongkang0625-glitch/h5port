import { assert, collectFiles, hash, json, local } from './core.mjs'
import { tx, current, operate } from './store.mjs'
import { sdkReadiness } from './ads-sdk.mjs'

// A local safety check against stale evidence. This is not a platform receipt.
export function sourceKey(p) {
  return sourceSnapshot(p).key
}
export function sourceSnapshot(p) {
  const { id, version, orientation, assetRoots, source, fitViewport } = p.cfg
  const files = collectFiles(p.src)
  const key = hash(
    JSON.stringify([
      '0.18.0',
      id,
      version,
      orientation,
      assetRoots,
      source,
      fitViewport,
      [...files].map(([name, v]) => [name, hash(v)]),
    ]),
  )
  return { key, files }
}
function key(p, c, src) {
  if (!p.cfg.incentive || !p.cfg.earnStamp) return null
  return hash(JSON.stringify([c, src, p.cfg.earnStamp, p.cfg.incentive]))
}
export function boundKey(p, c) {
  const a = p.cfg.channels[c]
  return hash(JSON.stringify([c, a.appId, a.devId, a.adUnitId]))
}
export function unchanged(p) {
  assert(
    JSON.stringify(json(local(p.root, 'h5port.json'))) === JSON.stringify(p.cfg),
    '查询期间项目绑定已变更，请重试',
  )
}
function table(db) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='reward_verification'").get()
}
function record(db, c) {
  return table(db) ? db.prepare('SELECT * FROM reward_verification WHERE channel=?').get(c) : null
}
export function evidence(p, db, c, src) {
  const prior = record(db, c)
  const testKey = key(p, c, src)
  const verified = !!(testKey && prior?.stamp === testKey)
  return {
    verified,
    verifiedAt: verified ? prior.at : null,
    activated: !!(verified && prior.target === boundKey(p, c)),
    attempted: !!prior,
  }
}
export function branchesOK(rows) {
  if (!Array.isArray(rows) || rows.length !== 3) return false
  return ['skip', 'error', 'reward'].every((ad) =>
    rows.some(
      (r) =>
        r.ad === ad &&
        r.ok === true &&
        (ad === 'reward'
          ? r.grants === 1 && r.callbacks >= 2 && r.duplicateBlocked === true
          : r.grants === 0),
    ),
  )
}
export function remember(p, db, channels, passed, src) {
  if (!p.cfg.incentive || !p.cfg.earnStamp) return
  tx(db, () => {
    unchanged(p)
    assert(src === sourceKey(p), '核验期间游戏内容发生变化，未保存凭据')
    db.exec(
      'CREATE TABLE IF NOT EXISTS reward_verification(channel TEXT PRIMARY KEY,stamp TEXT,at TEXT,target TEXT)',
    )
    const up = db.prepare(`INSERT INTO reward_verification(channel,stamp,at) VALUES(?,?,?)
    ON CONFLICT(channel) DO UPDATE SET stamp=excluded.stamp,at=excluded.at,target=CASE WHEN stamp=excluded.stamp THEN target END`)
    for (const c of channels) up.run(c, passed.includes(c) ? key(p, c, src) : null, new Date().toISOString())
  })
}
export function changeSwitch(p, db, c, on, proof, src, compile) {
  return tx(db, () => {
    unchanged(p)
    const old = current(db, c)
    if (on) {
      assert(
        proof?.ready === true && proof.channel === c && proof.binding === boundKey(p, c),
        '广告账号或位置未确认',
      )
      assert(
        src === sourceKey(p) && evidence(p, db, c, src).verified,
        '请先对当前游戏运行 ads verify --apply',
      )
      db.prepare('UPDATE reward_verification SET target=? WHERE channel=?').run(boundKey(p, c), c)
    } else if (table(db)) db.prepare('UPDATE reward_verification SET target=NULL WHERE channel=?').run(c)
    const next = old.ads === on ? old : operate(db, c, { ads: on })
    if (on) {
      const a = compile(p, db, c)
      assert(a.info.signals.rewarded && a.info.ads, '未生成带激励入口的渠道包，本次开关已回滚')
    }
    return { channel: c, enabled: on, changed: old.ads !== on, rev: next.rev }
  })
}
export function selfManaged(p, channels, files) {
  if (!channels.some(c => ['taptap','wechat','toutiao'].includes(c) &&
      !p.cfg.channels[c]?.project && (c === 'taptap' || (!p.cfg.canvasRoot && !p.cfg.canvas)))) return false
  return sdkReadiness(files || collectFiles(p.src)).autoVerification === 'unsupported'
}
export const selfManagedNote = '游戏已有 SDK 激励逻辑。保留原回调和免费玩法，自动验奖不能核实自接发奖。用 lightfold ads audit 查看本版证据。'

export function rewardIssue(p, db, c) {
  if (!['wechat', 'toutiao', 'taptap'].includes(c) || (!p.cfg.adSafety && !table(db))) return
  const snap = sourceSnapshot(p)
  const e = evidence(p, db, c, snap.key)
  if (!e.verified && selfManaged(p, [c], snap.files)) return selfManagedNote
  if (!e.verified) return '当前渠道缺少此版本的玩法验奖，请先运行 lightfold ads verify --apply'
  if (!e.activated) return '广告位或绑定尚未核对，请运行 lightfold ads on --online --to ' + c
}
