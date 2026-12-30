import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import { compile, sdk } from '../lib/build.mjs'
import { rewardTestCopy } from '../lib/dy-ad-test.mjs'
import { verifiedDirectory } from '../lib/dy-develop.mjs'
import { batch } from '../lib/release.mjs'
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
  const save = () => fs.writeFileSync(path.join(root, 'lightfold.json'), JSON.stringify(cfg))
  const file = path.join(src, 'index.html')
  fs.writeFileSync(file, '<canvas></canvas><script>function click(){window.Lightfold.reward("bonus","one",()=>true)}</script>')
  save()
  return { p, cfg, db, save, file }
}

// Fake host and placement responses only. No ad requests leave this process.
test('a custom SDK intent uses a single immutable receipt and locks both entry points', async (t) => {
  const { p } = fixture(t)
  let complete = false, close, commits = 0
  const wx = {
    __LightfoldSimulation: true,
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
    assert.equal(build.files.has('lightfold-incentives.js'), false)
    const bridge = build.files.get(c === 'taptap' ? 'lightfold.js' : 'lightfold-bridge.js')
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
  fs.writeFileSync(file, '<canvas></canvas><script>const text="window.Lightfold.rewarded()"</script>')
  const c = 'wechat'
  const proof = { ready: true, channel: c, binding: boundKey(p, c) }
  assert.throws(() => changeSwitch(p, db, c, true, proof, sourceKey(p, c), compile), /接入/)
  assert.equal(current(db, c).ads, false)
})

test('converted games and the offline reward preview use Lightfold modules', (t) => {
  const { p, cfg, db } = fixture(t)
  cfg.channels.toutiao = { appId: 'tt12345678', analytics: true }
  const dy = compile(p, db, 'toutiao')
  assert.deepEqual(dy.info.signals.analytics, ['hp_gameplay', 'hp_rewarded'])
  const preview = rewardTestCopy(p, db, dy)
  assert.ok(preview.files.has('lightfold-field.js') && preview.files.has('lightfold-reward-test.js'))
  for (const { files } of [compile(p, db, 'wechat'), dy, preview]) {
    assert.ok(files.has('lightfold-runtime.js') && files.has('lightfold-game.js'))
    for (const [name, body] of files) {
      assert.doesNotMatch(name, /^hp-/)
      assert.doesNotMatch(body.toString(), /__hp|\.\/hp-|\bhp(?:Size|ScrollLimit)\b/)
    }
  }
})

test('old and new diagnostic and reward previews stay blocked in both release paths', async (t) => {
  const { p, cfg, db } = fixture(t)
  p.targets = ['wechat', 'toutiao']
  cfg.channels.wechat = { project: 'web' }
  cfg.channels.toutiao = { project: 'web', appId: 'tt12345678' }
  fs.writeFileSync(path.join(p.src, 'game.js'), 'module.exports = {}')
  fs.writeFileSync(path.join(p.src, 'game.json'), '{}')
  fs.writeFileSync(path.join(p.src, 'project.config.json'), '{"ttProjectType":"microgame"}')
  for (const name of ['hp-field.js', 'lightfold-field.js', 'hp-reward-test.js', 'lightfold-reward-test.js']) {
    const marker = path.join(p.src, name)
    fs.writeFileSync(marker, '// preview')
    const { results } = await batch(p, db, 'publish', {})
    for (const result of results) {
      assert.equal(result.status, 'blocked', result.error)
      assert.ok(result.blockers.some(({ code }) => code === 'DIAGNOSTIC_ONLY'))
    }
    assert.throws(() => verifiedDirectory(p, compile(p, db, 'toutiao')), /禁止诊断副本/)
    assert.equal(fs.readFileSync(marker, 'utf8'), '// preview')
    fs.unlinkSync(marker)
  }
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
  const entry = [['game.js', "const port = require('./lightfold.js'); port.rewarded()"]]
  assert.equal(sdkReadiness(entry).playbackDetected, false)
  assert.equal(sdkReadiness(entry, { project: 'native' }).playbackDetected, true)
  const game = [['game.js', "function startGame(canvas, api) { api.reward('bonus','one',save) }"]]
  assert.equal(sdkReadiness(game).callbackDetected, false)
  assert.equal(sdkReadiness(game, { canvas: 'game.js' }).callbackDetected, true)
})
