import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { home } from '../lib/core.mjs'
import { intake } from '../lib/easy.mjs'
import { current, open, recordAdSwitch } from '../lib/store.mjs'
import { build, compile } from '../lib/build.mjs'

// Synthetic local unit tests only. No accounts, host calls, gameplay or reward claims.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-ops-gate-'))
  const game = path.join(dir, 'game.html')
  fs.writeFileSync(game, '<canvas width="320" height="640"></canvas><script>' +
    'const port=window.Lightfold; function click(){port.reward("item","extra",()=>true)}</script>')
  const { p } = intake(game, { out: path.join(dir, 'project'), to: 'TapTap,微信,抖音' })
  const db = open(p)
  t.after(() => {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const ops = (...args) => {
    const r = spawnSync(process.execPath, [path.join(home, 'bin/lightfold.mjs'), 'ops', ...args, '--json'], {
      cwd: p.root, encoding: 'utf8', timeout: 15000,
    })
    assert.equal(r.status, 1, r.stderr + r.stdout)
    assert.ok(['UNSUPPORTED_COMMAND','INVALID_ARGUMENT'].includes(JSON.parse(r.stdout).code))
  }
  return { p, db, ops }
}

test('受保护工程的单端、批量和历史修订均不能重新开启广告', (t) => {
  const { p, db, ops } = fixture(t)
  ops('set', 'taptap', '--ads', 'on')
  ops('set', '--to', 'toutiao,wechat', '--ads', 'on', '--announcement', 'test')
  for (const c of p.targets) assert.equal(current(db, c).rev, 0)
  const old = db.prepare('INSERT INTO changes(channel,at,body) VALUES(?,?,?)')
    .run('wechat', new Date().toISOString(), JSON.stringify({ ads: true, multiplier: 7, announcement: 'old' }))
  assert.equal(current(db, 'wechat').ads, true)
  assert.equal('multiplier' in current(db, 'wechat'), false)
  const off = recordAdSwitch(db, 'wechat', false)
  ops('rollback', 'wechat', String(old.lastInsertRowid))
  assert.throws(() => recordAdSwitch(db, 'wechat', { ads: true }), /开关无效/)
  assert.equal(current(db, 'wechat').ads, false)
  assert.equal(current(db, 'wechat').rev, off.rev)
})

test('旧开关不能直接导出自接 SDK 激励包，预览、测试位和关闭广告仍可构建', (t) => {
  const { p, db } = fixture(t)
  for (const c of p.targets) {
    const normal = compile(p, db, c).info
    assert.equal(normal.ads, false)
    recordAdSwitch(db, c, true)
    assert.throws(() => build(p, db, c), /验奖|验证|自接|尚未核对/)
    assert.equal(fs.existsSync(path.join(p.state, 'builds')), false)
    assert.equal(compile(p, db, c, { preview: true }).info.ads, true)
    const cfg = structuredClone(p.cfg)
    cfg.channels[c] = { appId: '', adUnitId: 'local-test' }
    if (c === 'taptap') assert.throws(() => compile({ ...p, cfg }, db, c), /验奖|验证|自接|尚未核对/)
    else assert.equal(compile({ ...p, cfg }, db, c).info.ads, true)
    recordAdSwitch(db, c, false)
    assert.equal(compile(p, db, c).info.ads, false)
  }
})
