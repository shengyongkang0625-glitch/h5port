import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { intake } from '../lib/easy.mjs'
import { open, event, current } from '../lib/store.mjs'
import { ads } from '../lib/ads.mjs'
import { compile } from '../lib/build.mjs'
import { saveCheck } from '../lib/dy-events.mjs'
import { day } from '../lib/core.mjs'

// Isolated unit inputs. No credentials, external calls, live billing or gameplay.
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-audit-'))
  const game = path.join(dir, 'app.html')
  fs.writeFileSync(game, '<canvas width="320" height="480"></canvas><script>' +
    'function play(){ window.Lightfold.reward("item","one",()=>true) }</script>')
  const { p } = intake(game, { out: path.join(dir, 'port'), to: 'TapTap,抖音' })
  p.cfg.channels.taptap = { devId: '11', appId: '22' }
  fs.writeFileSync(path.join(p.root, 'lightfold.json'), JSON.stringify(p.cfg))
  const db = open(p)
  t.after(() => {
    db.close()
    fs.rmSync(dir, {recursive:true, force:true})
  })
  const opts = { root: p.root, to: 'TapTap' }
  const audit = (args = {}, api) => ads('audit', { ...opts, ...args }, api)
  let i = 0
  const ad = (name, attempt, extra = {}, source = 'live') =>
    event(db, p, source, { game: p.cfg.id, version: p.cfg.version, channel:'taptap',
      id:'ev' + ++i, sid:'private_session', uid:'private_player', name, attempt, ...extra })
  return { p, db, opts, audit, ad }
}
const complete = ['ad_request','ad_show','ad_reward','reward_grant']

test('本版只查 live 事件，隔离旧版本、预览、错设备与错版本的发奖', async t => {
  const {audit, ad} = setup(t)
  for (const k of complete) {
    ad(k, 'preview', {}, 'preview')
    ad(k, 'old', {version:'9.9.9'})
  }
  const blank = await audit()
  assert.equal(blank.items[0].live.funnel, null)
  assert.equal(blank.items[0].live.records, 0)
  for (const k of complete) {
    ad(k, 'match')
    ad(k, 'mixed', k === 'reward_grant' ? {version:'9.9.9'} : {})
    ad(k, 'wrong', k === 'reward_grant' ? {uid:'another'} : {})
  }
  const r = await audit()
  const item = r.items[0]
  assert.equal(item.live.funnel.matchedGrants, 1)
  assert.equal(item.live.funnel.invalidAttempts, 2)
  assert.equal(item.state, 'inconsistent')
  assert.equal(item.verified, false)
  assert.doesNotMatch(JSON.stringify(r), /private_session|private_player/)
})

test('按摘要匹配本地回执，不把手动确认或不同包记成当前上传', async t => {
  const {p, db, audit} = setup(t)
  const info = compile(p, db, 'taptap').info
  const receipt = { version: info.version, sha256:info.sha256, target:['11','22'], receipt:{versionId:'7'} }
  const set = (state, b) => db.prepare("INSERT OR REPLACE INTO uploads VALUES('live','taptap','test',?,?,?)")
    .run(state, new Date().toISOString(), JSON.stringify(b))
  set('confirmed', receipt)
  assert.equal((await audit()).items[0].receipt.state, 'unconfirmed')
  set('uploaded', {...receipt, sha256:'a'.repeat(64)})
  assert.equal((await audit()).items[0].receipt.state, 'changed')
  set('uploaded', {...receipt, target:['11','23']})
  assert.equal((await audit()).items[0].receipt.state, 'absent')
  set('uploaded', receipt)
  const api = { tap:async()=>({service:'blocked', enabled:false, issues:['blocked']}),
    versions:async()=>({list:[{versionId:'7',bytes:info.bytes,release:false}]}) }
  const r = await audit({online:true},api)
  assert.equal(r.items[0].receipt.state,'matched')
  assert.equal(r.items[0].platform.state,'size_matched')
  assert.equal(r.items[0].state,'blocked')
  assert.equal(r.ok,false)
  assert.match(r.items[0].notes.join(' '),/未标记为发布中/)
  const stale = await audit({online:true}, {...api, tap: async () => { throw Error('offline') }})
  assert.equal(stale.items[0].state,'unchecked')
  assert.equal(stale.ok,false)
})

test('官方 IDE 证据只匹配相同抖音包，不进入 live 或改变开关', async t => {
  const {p,db,audit} = setup(t)
  const sha = compile(p, db, 'toutiao').info.sha256
  saveCheck(p, db, 'ide', sha, {reward_unavailable:1})
  let item = (await audit({to:'抖音'})).items[0]
  assert.equal(item.ide.reward_unavailable,1)
  assert.equal(item.live.funnel,null)
  assert.equal(current(db,'toutiao').ads,false)
  saveCheck(p, db, 'ide','a'.repeat(64), {reward_grant:1})
  item = (await audit({to:'抖音'})).items[0]
  assert.equal(item.ide,null)
})

test('自接 SDK 不被自动接管，完播事件不能打开开关或产生验奖凭据', async t => {
  const {p,db,ad,opts,audit} = setup(t)
  for (const k of complete) ad(k,'match')
  const before = fs.readFileSync(path.join(p.root,'lightfold.json'))
  assert.equal((await audit()).items[0].state,'unconfirmed')
  await assert.rejects(ads('verify', {...opts,apply:true}))
  const r=await ads('on', {...opts,online:true},{tap:async()=>({service:'blocked', enabled:false, issues:['blocked']})})
  assert.equal(r.ok,false)
  assert.equal(r.code,'BLOCKED')
  assert.equal(current(db,'taptap').ads,false)
  assert.deepEqual(fs.readFileSync(path.join(p.root,'lightfold.json')), before)
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='reward_verification'").get().n,0)
  for (const args of [{source:'preview'}, {apply:true}, {execute:true}, {days:'0'}, {end:'2099-01-01'}])
    await assert.rejects(audit(args))
  assert.equal((await audit({days:'1',end:day()})).start, day())
})
