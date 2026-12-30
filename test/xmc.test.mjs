import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { catalog, invoke } from '../lib/api.mjs'

const prefix = 'xiaohongshu.xmc'
const help = prefix + '.help'
const version = prefix + '.version'

test('xmc exposes only fixed offline metadata and keeps mini-game admission separate', async () => {
  const cli = await catalog(prefix)
  assert.equal(cli.providers[0].channel, 'xiaohongshu')
  assert.equal(cli.providers[0].tool, 'xmc')
  assert.equal(cli.providers[0].version, '2.1.6')
  assert.equal(cli.total, 8)
  assert.deepEqual(
    cli.items.filter((m) => m.callable).map((m) => m.name),
    [help, version],
  )
  assert.match((await catalog(help)).description, /暂不支持小游戏接入/)
  for (const [name, flag] of [
    [help, '--help'],
    [version, '--version'],
  ]) {
    const info = await catalog(name)
    assert.equal(info.auth.mode, 'local')
    assert.equal(info.rootMode, 'none')
    assert.deepEqual(info.input.properties, {})
    assert.equal(info.input.additionalProperties, false)
    const plan = await invoke(name, { dryRun: true })
    assert.deepEqual(plan.argv, [flag])
    assert.equal(plan.executed, false)
    assert.equal(plan.offline, true)
    for (const input of [{ command: 'login' }, { project: '.' }, { verbose: true }, { token: 'test' }])
      await assert.rejects(invoke(name, { input }), { code: 'INVALID_ARGUMENT' })
    await assert.rejects(invoke(name, { root: os.tmpdir() }), { code: 'INVALID_ARGUMENT' })
  }
})

test('xmc never dispatches account, settings, preview or upload actions', async () => {
  for (const command of ['set-config', 'set-app-config', 'login', 'logout', 'preview', 'upload']) {
    const name = prefix + '.' + command
    const info = await catalog(name)
    assert.equal(info.callable, false)
    assert.equal(info.risk, 'high-risk-write')
    assert.deepEqual(info.projectFields, {})
    assert.ok(!Object.hasOwn(info.input.properties, 'token'))
    await assert.rejects(invoke(name, { dryRun: true }), { code: 'WRITE_DISABLED' })
    await assert.rejects(invoke(name), { code: 'WRITE_DISABLED' })
  }
  const preview = await catalog(prefix + '.preview')
  assert.match(preview.description, /上传/)
  assert.deepEqual(preview.input.required, ['project'])
  const upload = await catalog(prefix + '.upload')
  assert.deepEqual(upload.input.required, ['project', 'version', 'desc'])
})

test('xmc rejects a shim, version mismatch or changed entry before running any code', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-xmc-test-'))
  const { PATH, HOME } = process.env
  t.after(() => {
    for (const [key, value] of Object.entries({ PATH, HOME })) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    fs.rmSync(dir, { recursive: true, force: true })
  })
  process.env.PATH = dir
  process.env.HOME = dir
  const marker = path.join(dir, 'launched')
  const pkg = path.join(dir, 'node_modules/xhs-mp-cli')
  const entry = path.join(pkg, 'dist/bin.js')
  const bin = path.join(dir, 'xmc')
  const script = 'require("node:fs").writeFileSync(' + JSON.stringify(marker) + ', "launched")'
  fs.writeFileSync(bin, script, { mode: 0o700 })
  await assert.rejects(catalog(prefix, { installed: true }), { code: 'MISSING_TOOL' })
  fs.unlinkSync(bin)
  fs.mkdirSync(path.dirname(entry), { recursive: true })
  fs.writeFileSync(entry, script, { mode: 0o700 })
  fs.symlinkSync(entry, bin)
  for (const [installed, code] of [
    ['2.1.5', 'VERSION_MISMATCH'],
    ['2.1.6', 'SCHEMA_CHANGED'],
  ]) {
    const manifest = { name: 'xhs-mp-cli', version: installed, bin: { xmc: 'dist/bin.js' } }
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify(manifest))
    await assert.rejects(invoke(version), { code })
  }
  assert.equal(fs.existsSync(marker), false)
})
