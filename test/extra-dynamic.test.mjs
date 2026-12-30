import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { catalog, invoke } from '../lib/api.mjs'
import { archive } from '../lib/core.mjs'
import { verifyQuickRpk } from '../lib/quick.mjs'
import { confirmedVersion } from '../lib/dynamic/alipay.mjs'

const dry = (method, input = {}, root) => invoke(method, { dryRun: true, input, root })
function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-030-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('Channel discovery spans game CLI and documented APIs without borrowing Toy credentials', async () => {
  const providers = async (name) => (await catalog(name)).providers.map((p) => p.prefix)
  assert.deepEqual(await providers('bili-sgame'), ['bilibili.sgame', 'bilibili.sgame-api'])
  assert.deepEqual(await providers('bili-sgame-cli'), ['bilibili.sgame'])
  assert.deepEqual(await providers('toy'), ['bilibili.toy'])
  assert.deepEqual(await providers('alipay'), ['alipay.minidev', 'alipay.api'])
  for (const name of ['leyuan.api', 'alipay.api']) {
    const doc = await catalog(name, { installed: true })
    assert.equal(doc.origin, 'documented')
    for (const item of doc.items) {
      assert.equal(item.callable, false)
      const m = await catalog(item.name)
      assert.equal(m.http.method, 'POST')
      assert.equal(m.auth.mode, 'payment-signature')
      await assert.rejects(dry(item.name), { code: 'UNSUPPORTED_METHOD' })
    }
  }
  assert.throws(() => confirmedVersion('0.0.0'), { code: 'VERSION_UNCONFIRMED' })
  assert.equal(confirmedVersion('1.2.3'), '1.2.3')
  await assert.rejects(
    dry('poki.cli.data.query', { query: JSON.stringify({ filters: [{ client_secret: 'example' }] }) }),
    { code: 'INVALID_ARGUMENT' },
  )
})

test('233 ZIP checks do not execute check, accept credentials, update a binding or print a local path', async (t) => {
  const root = fixture(t),
    zip = path.join(root, 'my game.zip')
  fs.writeFileSync(path.join(root, 'index.html'), 'sample')
  fs.writeFileSync(zip, archive(new Map([['index.html', Buffer.from('sample')]])))
  const link = path.join(root, 'link.zip')
  fs.symlinkSync(zip, link)
  const plan = await dry('233.bundle-check', { zip })
  assert.deepEqual(plan.argv, ['bundle-check', '<zip>'])
  assert.equal(plan.offline, true)
  assert.equal(plan.executed, false)
  assert.equal((await dry('233.status', {}, root)).offline, true)
  for (const input of [
    { zip: link },
    { zip: 'sample.zip' },
    { zip, token: 'invalid' },
    { zip, host: 'local' },
  ])
    await assert.rejects(dry('233.bundle-check', input), { code: 'INVALID_ARGUMENT' })
  assert.deepEqual(fs.readdirSync(root).sort(), ['index.html', 'link.zip', 'my game.zip'])
  for (const key of [
    'check',
    'update',
    'auth',
    'game.bind',
    'preview',
  ])
    await assert.rejects(invoke('233.' + key), { code: 'WRITE_DISABLED' })
  for (const key of ['game.arraign', 'upload-build', 'game.update', 'game.test-qrcode',
    'game.create', 'game.create.version', 'publish', 'game.submit', 'game.sharing.create', 'game.sharing.update'])
    await assert.rejects(invoke('233.' + key), { code: 'EXECUTE_REQUIRED' })
  for (const key of ['game.sdk-config', 'game.iap-config'])
    await assert.rejects(dry('233.' + key), { code: 'RESTRICTED' })
})

test('233 native reads take reviewed IDs and filters only', async () => {
  const gameCode = 'H5_01',
    name = 'leyuan.cli.game.sharing.list'
  const m = await catalog(name)
  assert.deepEqual(m.projectFields, { gameCode: 'gameCode' })
  m.input.properties.status.enum.push(4)
  const plan = await dry(name, { gameCode, status: 1, pageSize: 10 })
  assert.equal(plan.offline, false)
  assert.deepEqual(plan.argv, ['game/sharing', 'list', '<filters.json>'])
  for (const arg of [
    { status: 4 },
    { status: 2 },
    { materialId: ' ' },
    { pageSize: 0 },
    { offset: -1 },
    { file: 'override' },
    { gameCode: '../bad' },
  ])
    await assert.rejects(dry(name, { gameCode, ...arg }), {
      code: Object.hasOwn(arg, 'gameCode') ? 'INVALID_TARGET' : 'INVALID_ARGUMENT',
    })
  await assert.rejects(dry('233.game.sdk-switches.get'), { code: 'INVALID_ARGUMENT' })
  assert.deepEqual((await dry('233.game.list')).argv, ['game/list'])
})

test('Quick game preflight rejects out-of-scope paths, extra flags and signed builds', async (t) => {
  const root = fixture(t),
    src = path.join(root, 'src')
  const manifest = { package: 'com.demo.game', versionCode: 1, allianceVersion: 1300, icon: '/logo.png' }
  fs.mkdirSync(src)
  fs.writeFileSync(path.join(src, 'game.js'), 'sample')
  fs.writeFileSync(path.join(src, 'logo.png'), 'icon')
  const write = (v) =>
    fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify({ ...manifest, ...v }))
  write({})
  assert.deepEqual((await dry('qg.build', {}, root)).argv, ['build'])
  await assert.rejects(dry('qg.build', { release: true }, root), { code: 'INVALID_ARGUMENT' })
  for (const m of ['release', 'transfer', 'server', 'init'])
    await assert.rejects(invoke('qg.' + m), { code: 'WRITE_DISABLED' })
  for (const bad of [
    { package: '../outside' },
    { workers: { path: '../../other', isSubpackage: true } },
    { workers: '/outside' },
    { subpackages: [{ root: '../x', name: 'one' }] },
    { icon: '/../outside.png' },
    { versionCode: 0 },
    { allianceVersion: 123 },
  ]) {
    write(bad)
    await assert.rejects(dry('qg.build', {}, root), { code: 'INVALID_PROJECT' })
  }
  assert.deepEqual(fs.readdirSync(root), ['src'])
})

test('RPK validation checks actual package, build type, main and declared children', () => {
  const app = { packageName: 'com.demo.game', versionCode: 2 }
  const parts = [{ name: 'child', root: 'child' }]
  const pack = (files) => archive(new Map(Object.entries(files).map(([k, v]) => [k, Buffer.from(v)])))
  const main = pack({
    'game.js': 'a',
    'main.js': 'b',
    'alliance_adapter.js': 'a',
    'logo.png': 'img',
    'manifest.json': JSON.stringify({
      package: app.packageName,
      versionCode: 2,
      allianceVersion: 1300,
      buildType: 'dev',
      subpackages: parts,
    }),
  })
  const outer = pack({ 'main.rpk': main, 'child.rpk': pack({ 'child/game.js': 'x' }) })
  verifyQuickRpk(outer, app, 'logo.png', parts)
  assert.throws(() => verifyQuickRpk(pack({ 'main.rpk': main }), app, 'logo.png', parts))
  assert.throws(() => verifyQuickRpk(outer, { ...app, versionCode: 1 }, 'logo.png', parts))
})
