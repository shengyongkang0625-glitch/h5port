import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { home, project } from '../lib/core.mjs'
import { ingest, open } from '../lib/store.mjs'

const end = '2025-04-15'
function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-duty-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  function game(id, channels, name = id) {
    const root = path.join(dir, 'games', id)
    fs.mkdirSync(path.join(root, 'web'), { recursive: true })
    fs.writeFileSync(path.join(root, 'web/index.html'), '<canvas></canvas>')
    fs.writeFileSync(path.join(root, 'h5port.json'), JSON.stringify({
      id, name, channels, source: 'web', orientation: 'portrait', version: '1.0.0',
    }))
    return project(root)
  }
  function run(status, ...args) {
    const command = [path.join(home, 'bin/lightfold.mjs'), 'duty', ...args, '--end', end, '--json']
    const result = spawnSync(process.execPath, command, {
      cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, NODE_NO_WARNINGS: '1' },
    })
    assert.equal(result.status, status, result.stdout + result.stderr)
    return JSON.parse(result.stdout)
  }
  return { game, run, read: (suffix) => fs.readFileSync(path.join(dir, 'out/live-' + end + suffix), 'utf8') }
}

test('首次值班按游戏展示可选渠道，未绑定不生成经营异常或跟进任务', (t) => {
  const { game, run, read } = workspace(t)
  const p = game('flight', { taptap: {}, wechat: {}, toutiao: {}, bilibili: {}, web: {} }, '飞行<示例>')
  game('island', { wechat: {} })
  const r = run(2, 'games', '--online', '--out', 'out')
  assert.equal(r.onboarding.length, 2)
  assert.equal(r.onboarding[0].next, 'lightfold connect --to taptap,wechat,toutiao,bilibili --interactive')
  assert.equal(r.onboarding[1].next, 'lightfold connect --to wechat --interactive')
  assert.match(r.text, /飞行<示例>.*未绑定 TapTap、微信小游戏、抖音小游戏、B 站 Toy/)
  assert.match(r.text, /未开通.*跳过/)
  assert.match(read('.html'), /飞行&lt;示例&gt;.*lightfold connect --to taptap,wechat,toutiao,bilibili/)
  assert.deepEqual(JSON.parse(read('.json')).onboarding, r.onboarding)
  assert.doesNotMatch(read('-alerts.json'), /onboarding|--interactive/)
  assert.equal(r.critical, false)
  for (const key of ['signals', 'groups', 'alerts', 'changes', 'followups']) assert.deepEqual(r[key], [])
  const scoped = run(2, 'games/flight', '--to', 'TapTap', '--role', '运营', '--online')
  assert.equal(scoped.onboarding[0].next, 'lightfold connect --to taptap --interactive')
  assert.equal(scoped.onboarding[0].recheck, 'lightfold duty . --online --to taptap')
  assert.equal(scoped.pulls[0].skipped, true)
  assert.equal(scoped.critical, false)
  assert.deepEqual(scoped.signals, [])
  assert.deepEqual(scoped.alerts, [])
  const db = open(p)
  try {
    assert.equal(db.prepare('SELECT count(*) n FROM daily').get().n, 0)
    assert.equal(db.prepare('SELECT count(*) n FROM events').get().n, 0)
    assert.equal(db.prepare("SELECT count(*) n FROM hub_duty WHERE source='preview'").get().n, 0)
    assert.equal(db.prepare("SELECT count(*) n FROM hub_duty WHERE body LIKE '%onboarding%'").get().n, 0)
  } finally { db.close() }
})

test('已有绑定或手工日报的游戏默认不提醒其他渠道，零值和早期日报有效', (t) => {
  const { game, run } = workspace(t)
  game('bound', { taptap: { appId: '101', devId: '202' }, bilibili: {} })
  for (const [id, day] of [['reported', end], ['older', '2025-03-01']]) {
    const p = game(id, { taptap: {}, wechat: {} })
    const db = open(p)
    try {
      ingest(db, p, [{ channel: 'taptap', version: '1.0.0', day, users: 0 }])
    } finally { db.close() }
  }
  game('manual', { web: {}, game4399: {}, douyin: {} })
  const r = run(0, 'games')
  assert.equal(r.stats.reporting, 1)
  assert.deepEqual(r.onboarding, [])
  assert.deepEqual(run(0, 'games/older', '--to', 'taptap').onboarding, [])
  const scoped = run(0, 'games/reported', '--to', 'taptap,wechat')
  assert.equal(scoped.onboarding[0].next, 'lightfold connect --to wechat --interactive')
})

test('离线空日报保留退出码，周报不追补当前提示，演练不推荐正式绑定', (t) => {
  const { game, run } = workspace(t)
  game('first', { taptap: {} })
  assert.equal(run(0, 'games').onboarding.length, 1)
  assert.equal(run(2, 'games', '--strict').onboarding.length, 1)
  const week = run(2, 'week', 'games')
  assert.equal(week.days.filter((d) => d.routes).length, 1)
  assert.doesNotMatch(JSON.stringify(week), /onboarding|首次接入|--interactive/)
  const preview = run(0, 'games', '--source', 'preview')
  assert.doesNotMatch(JSON.stringify(preview), /onboarding|首次接入|--interactive/)
})
