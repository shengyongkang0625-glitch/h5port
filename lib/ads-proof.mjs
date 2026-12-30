import { configName } from './compat.mjs'
import { assert, channels, collectFiles, hash, json, local } from './core.mjs'
import { tx, current, recordAdSwitch } from './store.mjs'
import { sdkReadiness } from './ads-sdk.mjs'

// A local build fingerprint. It cannot establish playback or a game-side grant.
export function sourceKey(p, c) {
  return sourceSnapshot(p, c).key
}
export function sourceSnapshot(p, c, files) {
  const { id, version, orientation, assetRoots, source, fitViewport, canvasRoot, canvas } = p.cfg
  const project = p.cfg.channels[c]?.project
  const root = project || (channels[c]?.format === 'mini' ? canvasRoot : undefined)
  files ??= collectFiles(root ? local(p.root, root) : p.src)
  const key = hash(JSON.stringify([
    id, version, orientation, assetRoots, source, fitViewport, root, canvas,
    [...files].map(([name, v]) => [name, hash(v)]),
  ]))
  return { key, files }
}
export function boundKey(p, c) {
  const a = p.cfg.channels[c]
  return hash(JSON.stringify([c, a.appId, a.devId, a.adUnitId]))
}
export function unchanged(p) {
  assert(
    JSON.stringify(json(local(p.root, configName(p.root)))) === JSON.stringify(p.cfg),
    '查询期间项目绑定已变更，请重试',
  )
}
function table(db, name) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)
}
function legacy(p, db) {
  const { incentive, earnStamp, adSafety, lobby } = p.cfg
  return incentive || earnStamp || adSafety || lobby || table(db, 'reward_verification')
}
const legacyIssue = '旧项目的自动激励配置或验奖记录不能用于开启广告。请保持关闭，在新项目中自行接入 Lightfold 并重新核对广告位。'

export function evidence(p, db, c, src) {
  const prior = table(db, 'sdk_activation') &&
    db.prepare('SELECT * FROM sdk_activation WHERE channel=?').get(c)
  return {
    activated: !!(prior && prior.source === src && prior.binding === boundKey(p, c) && !legacy(p, db)),
    attempted: !!prior,
    verified: false,
  }
}

export function rewardIssue(p, db, c, files) {
  if (legacy(p, db)) return legacyIssue
  if (!['wechat', 'toutiao', 'taptap'].includes(c)) return
  const proof = evidence(p, db, c, sourceSnapshot(p, c, files).key)
  if ((p.cfg.sdkOnly || proof.attempted) && !proof.activated)
    return '当前源码或广告位尚未核对。确认授权后运行 lightfold ads on --online --to ' + c
}

export function changeSwitch(p, db, c, on, proof, src, compile) {
  return tx(db, () => {
    unchanged(p)
    const old = current(db, c)
    if (on) {
      assert(!legacy(p, db), legacyIssue)
      assert(
        ['wechat', 'toutiao', 'taptap'].includes(c) && proof?.ready === true &&
          proof.channel === c && proof.binding === boundKey(p, c) &&
          (c === 'taptap' || (p.cfg.channels[c].adUnitId && p.cfg.channels[c].adUnitId !== 'local-test')),
        '广告账号或位置未确认',
      )
      const snap = sourceSnapshot(p, c)
      assert(src === snap.key, '核对期间游戏内容发生变化，请重试')
      const sdk = sdkReadiness(snap.files, { canvas: p.cfg.canvas, project: p.cfg.channels[c].project })
      assert(sdk.callbackDetected || sdk.playbackDetected, '请先在游戏中接入 Lightfold.reward 或 Lightfold.rewarded')
      db.exec('CREATE TABLE IF NOT EXISTS sdk_activation(channel TEXT PRIMARY KEY,source TEXT,binding TEXT)')
      db.prepare('INSERT OR REPLACE INTO sdk_activation VALUES(?,?,?)').run(c, src, proof.binding)
    } else {
      if (table(db, 'sdk_activation')) db.prepare('UPDATE sdk_activation SET binding=NULL WHERE channel=?').run(c)
      if (table(db, 'reward_verification')) db.prepare('UPDATE reward_verification SET target=NULL WHERE channel=?').run(c)
    }
    const next = old.ads === on ? old : recordAdSwitch(db, c, on)
    if (on) {
      const a = compile(p, db, c)
      assert(a.info.signals.rewarded && a.info.ads, '未生成带激励入口的渠道包，本次开关已回滚')
    }
    return { channel: c, enabled: on, changed: old.ads !== on, rev: next.rev }
  })
}
