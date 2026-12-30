import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { catalog, invoke } from '../lib/api.mjs'

const prefix = 'bilibili.sgame'
const help = prefix + '.help'
const version = prefix + '.version'

test('Bilibili game actions stay separate from Toy. Only public CLI metadata may run', async () => {
  const cli = await catalog(prefix)
  assert.equal(cli.providers[0].channel, 'bili-sgame')
  assert.equal(cli.providers[0].version, '2.1.27')
  assert.equal(cli.total, 9)
  assert.deepEqual(
    cli.items.filter((m) => m.callable).map((m) => m.name),
    [help, version],
  )
  assert.match((await catalog(prefix + '.serve')).description, /上传.*开发版本/)
  const upload = await catalog(prefix + '.upload')
  assert.deepEqual(upload.projectFields, {})
  assert.deepEqual(upload.input.required, ['mid', 'description'])
  assert.ok(!Object.hasOwn(upload.input.properties, 'cookie'))
  assert.deepEqual((await invoke(version, { dryRun: true })).argv, ['--version'])
  assert.deepEqual((await invoke(help, { dryRun: true })).argv, ['--help'])
  for (const { name, callable } of cli.items) {
    if (callable) continue
    const input = { command: name.split('.').at(-1) }
    const dry = await invoke(help, { input, dryRun: true })
    assert.deepEqual(dry.argv, ['help', input.command])
    assert.equal(dry.executed, false)
    await assert.rejects(invoke(name, { dryRun: true }), { code: 'WRITE_DISABLED' })
    await assert.rejects(invoke(name), { code: 'WRITE_DISABLED' })
  }
  for (const input of [{ command: 'laya' }, { command: '--help' }, { command: 'upload\nx' }, { toyId: '1' }])
    await assert.rejects(invoke(help, { input }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(invoke(help, { root: os.tmpdir() }), { code: 'INVALID_ARGUMENT' })
})

test('Game server credentials, session checks, permanent codes and orders never dispatch', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network call'))
  const api = await catalog(prefix + '-api', { installed: true })
  assert.equal(api.origin, 'documented')
  assert.equal(api.total, 7)
  assert.deepEqual(
    api.items.filter((m) => m.risk === 'read').map((m) => m.name),
    [prefix + '-api.login.check-session-key', prefix + '-api.order.query'],
  )
  for (const { name, callable, risk } of api.items) {
    assert.equal(callable, false)
    const m = await catalog(name)
    assert.equal(m.channel, 'bili-sgame')
    assert.match(m.docs, /^https:\/\/miniapp\.bilibili\.com\/small-game-doc\//)
    assert.deepEqual(m.projectFields, {})
    assert.ok(m.auth.query.every((k) => !Object.hasOwn(m.input.properties, k)))
    const code = risk === 'read' ? 'UNSUPPORTED_METHOD' : 'WRITE_DISABLED'
    await assert.rejects(invoke(name), { code })
    await assert.rejects(invoke(name, { dryRun: true }), { code })
  }
  assert.equal(mock.mock.callCount(), 0)
})

test('Unreviewed CLI entry points fail closed without launching the file', async (t) => {
  const before = process.env.PATH
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-sgame-test-'))
  const home = process.env.HOME
  process.env.HOME = path.join(dir, 'isolated-home')
  fs.mkdirSync(process.env.HOME)
  t.after(() => {
    if (home === undefined) delete process.env.HOME
    else process.env.HOME = home
  })
  t.after(() => {
    process.env.PATH = before
    fs.rmSync(dir, { recursive: true, force: true })
  })
  process.env.PATH = dir
  await assert.rejects(catalog(prefix, { installed: true }), { code: 'MISSING_TOOL' })
  const marker = path.join(dir, 'launched')
  const entry = path.join(dir, 'index.js')
  fs.writeFileSync(entry, 'require("node:fs").writeFileSync(' + JSON.stringify(marker) + ', "x")', {
    mode: 0o700,
  })
  const name = 'bili-sgame-cli'
  fs.symlinkSync(entry, path.join(dir, name))
  for (const [installed, code] of [
    ['2.1.26', 'VERSION_MISMATCH'],
    ['2.1.27', 'SCHEMA_CHANGED'],
  ]) {
    const pkg = { name, version: installed, bin: { [name]: 'index.js' } }
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg))
    await assert.rejects(invoke(version), { code })
  }
  assert.equal(fs.existsSync(marker), false)
})
