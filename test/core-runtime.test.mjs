import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import { compile, sdk } from '../lib/build.mjs'
import { boundKey, changeSwitch, evidence, sourceKey } from '../lib/ads-proof.mjs'
import { sdkReadiness } from '../lib/ads-sdk.mjs'
import { current, open, recordAdSwitch } from '../lib/store.mjs'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-core-'))
  const src = path.join(root, 'web')
  fs.mkdirSync(src)
  const cfg = {
    id: 'demo', version: '1.0.0', name: 'Demo', source: 'web',
    orientation: 'portrait', portable: true, sdkOnly: true,
    channels: { taptap: { appId: '123' }, wechat: { adUnitId: 'ad-123' }, toutiao: { adUnitId: 'ad-456' } },
  }
  const p = { root, cfg, src, state: root }
  const db = open(p)
  t.after(() => {
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const save = () => fs.writeFileSync(path.join(root, 'h5port.json'), JSON.stringify(cfg))
  const file = path.join(src, 'index.html')
  fs.writeFileSync(file, '<canvas></canvas><script>function click(){window.H5Port.reward("bonus","one",()=>true)}</script>')
  save()
  return { p, cfg, db, save, file }
}

// Fake host and placement responses only. No ad requests leave this process.
test('a custom SDK intent uses a single immutable receipt and locks both entry points', async (t) => {
  const { p } = fixture(t)
  let complete = false, close, commits = 0
  const wx = {
    __H5PortSimulation: true,
    createRewardedVideoAd: () => ({
      load() {}, onError() {}, onClose(fn) { close = fn },
      show() { close({ isEnded: complete }); close({ isEnded: true }) },
    }),
  }
  const port = runInNewContext(sdk(p, 'wechat', { ads: true }) + 'port', { wx, setTimeout, clearTimeout })
  const events = []
  port.observe((name, id) => events.push([name, id]))
  const intent = 'bonus.zone-4', key = 'round:2'
  const commit = async (receipt) => {
    commits++
    assert.ok(Object.isFrozen(receipt))
    assert.equal(receipt.intent, intent)
    assert.equal(receipt.source, 'simulation')
    assert.equal(receipt.verified, false)
    assert.equal((await port.rewarded()).reason, 'busy')
    assert.equal((await port.reward(intent, 'other', commit)).reason, 'busy')
    return true
  }
  for (const invalid of [3, '', 'bad:slot', 'bad path', 'a'.repeat(65)])
    assert.equal((await port.reward(invalid, key, commit)).reason, 'invalid')
  assert.equal(events.length, 0)
  assert.equal((await port.reward(intent, key, commit)).reason, 'skip')
  complete = true
  const result = await port.reward(intent, key, commit)
  assert.equal(result.granted, true)
  assert.equal((await port.reward(intent, key, commit)).reason, 'duplicate')
  assert.equal(commits, 1)
  assert.equal((await port.rewarded()).reason, 'reward')
  assert.deepEqual(events.filter(([name]) => name === 'reward_grant'), [['reward_grant', result.receipt.attempt]])
  assert.equal((await port.reward('item', key, () => false)).reason, 'declined')
  assert.equal((await port.reward('item', key, commit)).reason, 'duplicate')
})

test('manual SDK activation is tied to source, channel and placement', (t) => {
  const { p, cfg, db, file } = fixture(t)
  for (const c of Object.keys(cfg.channels)) {
    const proof = { ready: true, channel: c, binding: boundKey(p, c) }
    const src = sourceKey(p, c)
    assert.throws(() => changeSwitch(p, db, c, true, { ...proof, ready: false }, src, compile))
    assert.equal(current(db, c).ads, false)
    changeSwitch(p, db, c, true, proof, src, compile)
    assert.equal(evidence(p, db, c, src).verified, false)
    const build = compile(p, db, c)
    assert.equal(build.info.ads, true)
    assert.equal(build.info.signals.rewarded, true)
    assert.equal(build.files.has('hp-incentives.js'), false)
    const bridge = build.files.get(c === 'taptap' ? 'h5port.js' : 'hp-bridge.js')
    assert.doesNotMatch(bridge, /campaigns|hookGame|announcement|multiplier|match_win|match_loss/)
    const app = cfg.channels[c]
    cfg.channels[c] = { ...app, appId: 'changed' }
    assert.throws(() => compile(p, db, c), /广告位/)
    cfg.channels[c] = app
    fs.appendFileSync(file, '\n')
    assert.throws(() => compile(p, db, c), /源码/)
    changeSwitch(p, db, c, false)
    assert.equal(compile(p, db, c).info.ads, false)
  }
  fs.writeFileSync(file, '<canvas></canvas><script>const text="window.H5Port.rewarded()"</script>')
  const c = 'wechat'
  const proof = { ready: true, channel: c, binding: boundKey(p, c) }
  assert.throws(() => changeSwitch(p, db, c, true, proof, sourceKey(p, c), compile), /接入/)
  assert.equal(current(db, c).ads, false)
})

test('old automatic grants cannot be rebuilt or reactivated, even with a stale on switch', (t) => {
  const { p, cfg, db, save } = fixture(t)
  const c = 'wechat'
  recordAdSwitch(db, c, true)
  delete cfg.sdkOnly
  for (const key of ['incentive', 'earnStamp', 'adSafety', 'lobby']) {
    cfg[key] = true
    save()
    assert.throws(() => compile(p, db, c), /旧项目/)
    assert.equal(compile(p, db, c, { preview: true }).info.ads, true)
    delete cfg[key]
  }
  save()
  db.exec('CREATE TABLE reward_verification(channel TEXT PRIMARY KEY, target TEXT)')
  assert.throws(() => compile(p, db, c), /旧项目/)
  cfg.channels[c].adUnitId = 'local-test'
  save()
  assert.equal(compile(p, db, c).info.ads, true)
  changeSwitch(p, db, c, false)
  assert.equal(compile(p, db, c).info.ads, false)
  const proof = { ready: true, channel: c, binding: boundKey(p, c) }
  assert.throws(() => changeSwitch(p, db, c, true, proof, sourceKey(p, c), compile), /旧项目/)
})

test('SDK aliases in native and Canvas projects are scoped to those entry types', () => {
  const entry = [['game.js', "const port = require('./h5port.js'); port.rewarded()"]]
  assert.equal(sdkReadiness(entry).playbackDetected, false)
  assert.equal(sdkReadiness(entry, { project: 'native' }).playbackDetected, true)
  const game = [['game.js', "function startGame(canvas, api) { api.reward('bonus','one',save) }"]]
  assert.equal(sdkReadiness(game).callbackDetected, false)
  assert.equal(sdkReadiness(game, { canvas: 'game.js' }).callbackDetected, true)
})
