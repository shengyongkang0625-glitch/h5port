import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { home } from '../lib/core.mjs'
import { scripts } from '../lib/convert.mjs'
import { intake, prepareLocal } from '../lib/easy.mjs'
import { connect } from '../lib/easy-connect.mjs'
import { targetAccount } from '../lib/targets.mjs'
import { passed, preflight } from '../lib/preflight.mjs'
import { open } from '../lib/store.mjs'
import { releaseIssue } from '../lib/release-proof.mjs'

const example = path.join(home, 'starter/example.html')
function trial(t, to) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-new-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  return intake(example, { to, out: path.join(cwd, 'game') })
}

test('示例默认只输出 ZIP 与可读取的清单，不执行游戏或生成页面', async (t) => {
  const { p, imported } = trial(t)
  const r = await prepareLocal(p, { imported })
  assert.equal(p.cfg.sdkOnly, true)
  assert.equal(p.cfg.adSafety, undefined)
  assert.deepEqual(r.summary, { requested: 4, built: 4, blocked: 0, rendered: 0 })
  const names = fs.readdirSync(path.dirname(path.join(p.root, r.manifest))).sort()
  assert.deepEqual(names, ['bilibili.zip', 'report.json', 'taptap.zip', 'toutiao.zip', 'wechat.zip'])
  for (const row of r.items) assert.equal(fs.statSync(path.join(p.root, row.package)).size, row.bytes)
  const page = fs.readFileSync(example)
  const result = scripts(new Map([['index.html', page]]), [], [])
  assert.match(result.body.trim(), /^<canvas/)
  assert.doesNotMatch(result.body, /<title|<html|<!doctype|<meta/i)
})

test('显式发现仅返回非沙盒小游戏，不改绑。更换已有 ID 需确认，清除原广告位和埋点', async (t) => {
  const { p } = trial(t, 'toutiao')
  const app = { appid: 'tt12345678', projectType: 'microgame', isSandbox: false, name: p.cfg.name }
  const invoke = async (cmd) => cmd === 'check-ide-status'
    ? { ideOnline: true, loginExpired: false }
    : { ok: true, appids: [app, { ...app, isSandbox: true }, { ...app, projectType: 'microapp' }] }
  const found = await targetAccount(p, 'toutiao', { discover: true, api: { invoke } })
  assert.deepEqual(found.candidates, [{ appId: app.appid, name: app.name }])
  assert.equal(p.cfg.channels.toutiao.appId, '')
  const opts = { to: 'toutiao', 'app-id': app.appid, analytics: 'on', 'ad-unit': 'unit1' }
  await connect(p, opts)
  const change = { to: 'toutiao', 'app-id': 'tt87654321' }
  await assert.rejects(connect(p, change), /--replace-binding/)
  assert.equal(p.cfg.channels.toutiao.analytics, true)
  assert.equal(p.cfg.channels.toutiao.adUnitId, 'unit1')
  const updated = await connect(p, { ...change, 'replace-binding': true })
  assert.deepEqual(updated.replaced, ['toutiao'])
  assert.equal(p.cfg.channels.toutiao.analytics, undefined)
  assert.equal(p.cfg.channels.toutiao.adUnitId, '')
})

test('有真实上传历史的工程禁止改绑，变更后的配置也不会被覆盖', async (t) => {
  const { p } = trial(t, 'wechat')
  const opts = { to: 'wechat', 'app-id': 'wx1234567812345678' }
  await connect(p, opts)
  const db = open(p)
  try {
    db.prepare('INSERT INTO uploads VALUES(?,?,?,?,?,?)').run('live', 'wechat', 'test', 'uploaded', 'test', '{}')
  } finally {
    db.close()
  }
  const changed = { ...opts, 'app-id': 'wx1234567812345679', 'replace-binding': true }
  await assert.rejects(connect(p, changed), /已有发行/)
  const file = path.join(p.root, 'lightfold.json')
  const updated = JSON.stringify({ ...p.cfg, name: 'Changed' })
  fs.writeFileSync(file, updated)
  await assert.rejects(connect(p, { ...opts, 'ad-unit': 'unit1' }), /配置已变化/)
  assert.equal(fs.readFileSync(file, 'utf8'), updated)
})

test('本机模拟官方预检仅预览，包内容变更、账号未确认、计划摘要不同均阻断', async (t) => {
  const { p } = trial(t, 'taptap')
  await connect(p, { to: 'taptap', 'dev-id': '12', 'app-id': '34' })
  let built
  const api = {
    check: async (_, a) => {
      built = a
      return { entry: 'game/index.html', networkRequests: 0 }
    },
    account: async () => ({ status: 'matched' }),
    batch: async (_, db, command, opts) => {
      assert.equal(command, 'publish')
      assert.deepEqual(opts, { ide: false })
      return { results: [{ status: 'planned', key: 'test', sha256: built.info.sha256 }] }
    },
  }
  const r = await preflight(p, { api })
  assert.equal(r.ok, true)
  assert.equal(r.uploaded || r.submitted || r.published, false)
  assert.equal(releaseIssue(p, 'taptap', built, 'test'), undefined)
  fs.appendFileSync(path.join(p.root, r.items[0].package), 'modified')
  assert.ok(releaseIssue(p, 'taptap', built, 'test'))
  const unbound = await preflight(p, { api: { ...api, account: async () => ({ status: 'unconfirmed' }) } })
  assert.equal(unbound.ok, false)
  const batch = async () => ({ results: [{ status: 'planned', key: 'test', sha256: 'stale' }] })
  const stale = await preflight(p, { api: { ...api, batch } })
  assert.equal(stale.items[0].samePackage, false)
  assert.equal(stale.ok, false)
  const account = async () => {
    fs.appendFileSync(path.join(p.root, 'lightfold.json'), ' ')
    return { status: 'matched' }
  }
  await assert.rejects(preflight(p, { api: { ...api, account } }), /预检期间工程配置已修改/)
  assert.equal(passed('taptap', { entry: 'game/index.html', networkRequests: 1 }), false)
  assert.equal(passed('wechat', { level: 'tool-only', compiled: true }), false)
  assert.equal(passed('toutiao', { ok: true, level: 'ide', compiled: true }), false)
  assert.equal(passed('bilibili', { level: 'static-package', findings: [], uploaded: true }), false)
})

test('四端分别只留一张首帧，无跨端评分', { skip: process.env.LIGHTFOLD_TEST_CHROME !== '1' }, async (t) => {
  const { p, imported } = trial(t)
  const r = await prepareLocal(p, { imported, verify: true })
  assert.equal(r.summary.rendered, 4, JSON.stringify(r.items))
  const delivery = path.dirname(path.join(p.root, r.manifest))
  assert.equal(fs.readdirSync(delivery).filter(name => name.endsWith('.png')).length, 4)
  for (const row of r.items) {
    assert.deepEqual(Object.keys(row.startup), ['status', 'screenshot'])
    assert.equal(path.dirname(row.startup.screenshot), path.dirname(r.manifest))
    assert.equal(row.frameComparison, undefined)
  }
})

test('Toy access distinguishes a new slug, session, matched owner and missing authority', async (t) => {
  const { access } = await import('../lib/access.mjs')
  const { p } = trial(t, 'bilibili')
  const tool = () => 'toy'
  const opts = { to: 'bilibili', online: true }
  const targetAccount = async () => ({ status: 'session', message: 'session only' })
  const offline = await access(p, null, {}, { tool, targetAccount })
  assert.equal(offline.items[0].target, 'new')
  assert.equal(offline.items[0].identity, 'unverified')
  const session = await access(p, null, opts, { tool, targetAccount })
  assert.equal(session.items[0].identity, 'session')
  assert.equal(session.items[0].uploadPermission, 'unverified')
  await connect(p, { to: 'bilibili', 'toy-id': '321' })
  assert.equal((await access(p, null, opts, { tool, targetAccount })).ok, false)
  const owned = await access(p, null, opts, { tool, targetAccount: async () => ({ status: 'matched' }) })
  assert.equal(owned.ok, true)
  assert.equal(owned.items[0].uploadPermission, 'unverified')
})

test('IDE timeout distinguishes matched identity from unverified compilation without leaking output', async (t) => {
  const { checkDouyinIde } = await import('../lib/douyin-ide.mjs')
  const { p } = trial(t, 'toutiao')
  const appid = 'tt1234567890'
  await connect(p, { to: 'toutiao', 'app-id': appid })
  const invoke = async (cmd) => {
    if (cmd === 'check-ide-status') return { ideOnline: true, loginExpired: false }
    if (cmd === 'get-user-appids') return { ok: true, appids: [{ appid, projectType: 'microgame', isSandbox: false }] }
    if (cmd === 'get-project-windows-info') throw Object.assign(Error('private-log'), { killed: true })
    throw Error('Unexpected command')
  }
  const api = { ide: (p, a) => checkDouyinIde(p, a, undefined, { invoke }) }
  const result = await preflight(p, { ide: true, api })
  const row = result.items[0]
  assert.equal(row.account.status, 'matched')
  assert.equal(row.check.code, 'IDE_TIMEOUT')
  assert.equal(row.check.failedCommand, 'get-project-windows-info')
  assert.equal(row.eligible || row.check.compiled || result.uploaded || result.ok, false)
  assert.doesNotMatch(JSON.stringify(result), /private-log/)
})
