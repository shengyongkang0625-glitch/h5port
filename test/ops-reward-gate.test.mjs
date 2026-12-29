import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { home } from '../lib/core.mjs'
import { intake } from '../lib/easy.mjs'
import { current, open, operate } from '../lib/store.mjs'
import { multiOps } from '../lib/bulk.mjs'
import { build, compile } from '../lib/build.mjs'

// Synthetic local unit tests only. No accounts, host calls, gameplay or reward claims.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-ops-gate-'))
  const game = path.join(dir, 'game.html')
  fs.writeFileSync(game, '<canvas width="320" height="640"></canvas><script>' +
    'const port=window.H5Port; function click(){port.reward("item","extra",()=>true)}</script>')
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
    assert.match(JSON.parse(r.stdout).error, /ads on --online --to/)
  }
  return { p, db, ops }
}

test('受保护工程的单端、批量和历史修订均不能重新开启广告', (t) => {
  const { p, db, ops } = fixture(t)
  ops('set', 'taptap', '--ads', 'on')
  ops('set', '--to', 'toutiao,wechat', '--ads', 'on', '--announcement', 'test')
  for (const c of p.targets) assert.equal(current(db, c).rev, 0)
  const old = operate(db, 'wechat', { ads: true }) // Mimic a revision saved by an older CLI.
  const off = operate(db, 'wechat', { ads: false })
  ops('rollback', 'wechat', String(old.rev))
  assert.equal(current(db, 'wechat').rev, off.rev)
})

test('批次中任一渠道撤销会重开广告时，不能留下部分修订或误标已撤销', (t) => {
  const { p, db, ops } = fixture(t)
  const c = p.targets.at(-1)
  operate(db, c, { ads: true })
  const set = (patch) => multiOps(p, db, 'set', undefined, { to: p.targets.join(','), ...patch })
  const off = set({ ads: 'off', announcement: 'closed' })
  const before = p.targets.map((channel) => current(db, channel))
  ops('undo', String(off.id))
  assert.equal(db.prepare('SELECT undone FROM batch_ops WHERE id=?').get(off.id).undone, 0)
  assert.deepEqual(p.targets.map((channel) => current(db, channel)), before)
  const edits = set({ announcement: 'open', multiplier: 2 })
  multiOps(p, db, 'undo', String(edits.id), {})
  assert.equal(current(db, c).announcement, 'closed')
  assert.equal(current(db, c).ads, false)
})

test('旧开关不能直接导出自接 SDK 激励包，预览、测试位和关闭广告仍可构建', (t) => {
  const { p, db } = fixture(t)
  for (const c of p.targets) {
    const normal = compile(p, db, c).info
    assert.equal(normal.ads, false)
    operate(db, c, { ads: true })
    assert.throws(() => build(p, db, c), /验奖|验证|自接/)
    assert.equal(fs.existsSync(path.join(p.state, 'builds')), false)
    assert.equal(compile(p, db, c, { preview: true }).info.ads, true)
    const cfg = structuredClone(p.cfg)
    cfg.channels[c] = { appId: '', adUnitId: 'local-test' }
    if (c === 'taptap') assert.throws(() => compile({ ...p, cfg }, db, c), /验奖|验证|自接/)
    else assert.equal(compile({ ...p, cfg }, db, c).info.ads, true)
    operate(db, c, { ads: false })
    assert.equal(compile(p, db, c).info.ads, false)
  }
})

test('旧版非受管工程保持原有运营开关与本地构建行为', (t) => {
  const { p, db } = fixture(t)
  delete p.cfg.adSafety
  multiOps(p, db, 'set', undefined, { to: p.targets.join(','), ads: 'on' })
  for (const c of p.targets) assert.equal(compile(p, db, c).info.ads, true)
})
