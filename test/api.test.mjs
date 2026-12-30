import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { capabilities, query } from '../lib/api.mjs'
import { channels, home } from '../lib/core.mjs'

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-query-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const cli = (...args) => {
    const r = spawnSync(
      process.execPath,
      [path.join(home, 'bin/lightfold.mjs'), 'native', ...args, '--json'],
      {
        cwd: dir,
        encoding: 'utf8',
        env: { PATH: dir, NODE_NO_WARNINGS: '1' },
      },
    )
    const body = JSON.parse(r.stdout)
    assert.equal(r.status, body.ok === false ? 1 : 0, r.stderr)
    return body
  }
  return { dir, cli }
}

test('native discovery is offline, independent of mutable caller data and covers only read actions', (t) => {
  const { cli, dir } = fixture(t)
  const list = cli()
  assert.equal(list.readOnly, true)
  assert.deepEqual(list, capabilities())
  for (const [key, c] of Object.entries(channels))
    assert.deepEqual(list.channels[key]?.actions ?? [], c.native)
  capabilities().channels.taptap.actions.push('upload')
  assert.equal(cli('taptap', 'upload').code, 'UNSUPPORTED_ACTION')
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('query rejects unrelated fields, incomplete targets and mixed project IDs before dispatch', async (t) => {
  const { cli, dir } = fixture(t)
  for (const [channel, c] of Object.entries(capabilities().channels))
    for (const action of c.actions)
      await assert.rejects(query(channel, action), { code: 'INVALID_TARGET', fields: c.ids })
  await assert.rejects(query('constructor', 'stats'), { code: 'UNSUPPORTED_ACTION' })
  await assert.rejects(query('wechat', 'ads', { end: '2025-02-29' }), {
    code: 'INVALID_ARGUMENT',
    fields: ['end'],
  })
  await assert.rejects(query('poki', 'plays', { root: dir, teamId: 'team' }), { code: 'INVALID_ARGUMENT' })
  assert.equal(cli('wechat', 'ads').code, 'INVALID_TARGET')
  assert.equal(cli('wechat', 'ads', '--root', dir).code, 'INVALID_PROJECT')
  assert.deepEqual(cli('taptap', 'ad', '--days', '1').fields, ['days'])
  assert.deepEqual(cli('taptap', 'versions', '--dev-id', '12').fields, ['appId'])
  assert.equal(cli('douyin', 'status', '--execute').code, 'INVALID_ARGUMENT')
  assert.equal(cli('toutiao', 'stats', '--dry-run').code, 'INVALID_ARGUMENT')
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('direct IDs and read-only project bindings dispatch the same single CLI query without opening state', (t) => {
  const { cli, dir } = fixture(t)
  fs.writeFileSync(
    path.join(dir, 'toy'),
    '#!' + process.execPath + '\nconsole.log(JSON.stringify({args: process.argv.slice(2)}))\n',
    { mode: 0o700 },
  )
  const p = JSON.parse(fs.readFileSync(path.join(home, 'starter/lightfold.json')))
  p.channels.bilibili.toyId = '23'
  fs.writeFileSync(path.join(dir, 'lightfold.json'), JSON.stringify(p))
  const args = ['bilibili', 'stats', '--days', '2', '--end', '2026-01-01']
  const result = (id) => ({ args: ['stats', id, '--start', '2025-12-31', '--end', '2026-01-01', '--json'] })
  assert.deepEqual(cli(...args), result('23'))
  assert.deepEqual(cli(...args, '--root', dir), result('23'))
  assert.deepEqual(cli(...args, '--toy-id', '41'), result('41'))
  assert.equal(fs.existsSync(path.join(dir, '.lightfold')), false)
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'lightfold.json'))).channels.bilibili.toyId, '23')
})

test('query failures distinguish missing dependencies and missing report credentials', (t) => {
  const { cli } = fixture(t)
  assert.equal(cli('taptap', 'versions', '--dev-id', '12', '--app-id', '34').code, 'MISSING_TOOL')
  assert.equal(cli('bilibili', 'stats', '--toy-id', '34').code, 'MISSING_TOOL')
  assert.equal(cli('wechat', 'ads', '--app-id', 'wx0123456789abcdef').code, 'AUTH_REQUIRED')
})

test('CLI and JS share offline schemas, keep adapters lazy and reject workflow commands', async (t) => {
  const { dir } = fixture(t)
  const { schema } = await import('../lib/api.mjs')
  const invoke = (...args) => {
    const r = spawnSync(process.execPath, [path.join(home, 'bin/lightfold.mjs'), ...args, '--json'], {
      // The Node ESM trace on stderr grows with the number of schema providers.
      maxBuffer: 16 * 1024 ** 2,
      encoding: 'utf8', cwd: dir, env: { PATH: dir, NODE_DEBUG: args.length === 1 && args[0] === 'schema' ? 'esm' : '' },
    })
    assert.ifError(r.error)
    return { status: r.status, body: JSON.parse(r.stdout), trace: r.stderr }
  }
  const { body: catalog, trace } = invoke('schema')
  assert.doesNotMatch(trace, /lib\/(?:providers\/|(?:build|store|cli-project)\.mjs)/)
  assert.equal(catalog.queries.length, 15)
  for (const name of catalog.queries) {
    const spec = schema(...name.split('.'))
    assert.deepEqual(invoke('schema', name).body, spec)
    assert.equal(spec.risk, 'read')
    assert.equal(spec.input.oneOf.length, 2)
    assert.equal(spec.input.additionalProperties, false)
  }
  for (const cmd of ['hub', 'explore', 'playtest', 'ship', 'duty', 'earn', 'recommend']) {
    assert.equal(invoke(cmd).body.code, 'UNSUPPORTED_COMMAND')
  }
  for (const args of [['--execute'], ['--to', 'wechat', '--execute', '--dry-run'],
    ['--to', 'wechat', '--execute', '--official']]) {
    const r = invoke('publish', ...args)
    assert.equal(r.status, 1)
    assert.equal(r.body.code, 'INVALID_ARGUMENT')
  }
  assert.deepEqual(fs.readdirSync(dir), [])
})
