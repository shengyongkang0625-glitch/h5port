import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { catalog, invoke } from '../lib/api.mjs'
import { archive, hash, home } from '../lib/core.mjs'

const names = ['xiaohongshu.minitool.preview', 'xiaohongshu.minitool.upload']
const invalid = { code: 'INVALID_ARGUMENT' }
const required = { code: 'EXECUTE_REQUIRED' }
const preview = { pkgFileId: 'sample-pkg', md5: 'a'.repeat(32) }

// Even explicit execution stops at tool discovery, before any SDK or account access.
function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-execute-')))
  const root = path.join(dir, 'project')
  const marker = path.join(dir, 'launched')
  const env = { HOME: path.join(dir, 'home'), PATH: path.join(dir, 'tools') }
  for (const folder of [root, env.HOME, env.PATH]) fs.mkdirSync(folder)
  const script = `#!${process.execPath}\nrequire("node:fs").writeFileSync(${JSON.stringify(marker)}, "")`
  for (const name of ['redminitool', 'xmc'])
    fs.writeFileSync(path.join(env.PATH, name), script, { mode: 0o700 })
  const cwd = process.cwd()
  const keys = [
    'HOME',
    'PATH',
    'REDMINITOOL_ENV',
    'REDMINITOOL_HOME',
    'REDMINITOOL_SOURCE',
    'REDMINITOOL_API_URI',
  ]
  const original = keys.map((key) => [key, process.env[key]])
  t.after(() => {
    process.chdir(cwd)
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    const launched = fs.existsSync(marker)
    fs.rmSync(dir, { recursive: true, force: true })
    assert.equal(launched, false)
  })
  for (const key of keys) delete process.env[key]
  Object.assign(process.env, env)
  process.chdir(root)
  const file = path.join(root, 'game.zip')
  const bytes = archive(new Map([['index.html', Buffer.from('<html></html>')]]))
  fs.writeFileSync(file, bytes)
  function cli(name, input, ...flags) {
    const args = [
      path.join(home, 'bin/lightfold.mjs'),
      'api',
      name,
      '--root',
      root,
      '--input',
      JSON.stringify(input),
      ...flags,
      '--json',
    ]
    const result = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', timeout: 10000 })
    assert.ifError(result.error)
    const data = JSON.parse(result.stdout)
    assert.equal(result.status, data.ok ? 0 : 1, result.stderr)
    return data
  }
  return { root, upload: { file, expectedSha256: hash(bytes) }, cli }
}

test('Only the two MiniTool methods allow explicit writes for MiniTool projects', async (t) => {
  fixture(t)
  const { items } = await catalog('', { callable: true })
  const writes = items.filter((m) => !m.cliDispatch && ['write', 'high-risk-write'].includes(m.risk))
  assert.deepEqual(writes.map((m) => m.name).sort(), names)
  for (const m of writes) {
    assert.equal(m.status, 'EXECUTE_REQUIRED')
    assert.equal(m.risk, 'high-risk-write')
    const spec = await catalog(m.name)
    assert.equal(spec.requiresExecute, true)
    assert.equal(spec.rootMode, 'native-project')
    assert.equal(spec.auth.refresh, false)
    await assert.rejects(invoke(m.name), required)
  }
  for (const name of [
    'redminitool.edit',
    'redminitool.submit',
    'xhs.minitool.login',
    'minitool.agent-management.on',
    'xmc.upload',
    'xmc.preview',
    'douyin.bridge.upload',
    'douyin.bridge.publish',
  ])
    await assert.rejects(invoke(name, { execute: true }), { code: 'WRITE_DISABLED' })
  for (const name of ['redminitool.version', 'redminitool.list', 'douyin.bridge.list'])
    await assert.rejects(invoke(name, { execute: true }), invalid)
  await assert.rejects(invoke('redminitool.preview-check', { input: preview, execute: true }), invalid)
})

test('An inherited flag, accessor, proxy or input field cannot authorize a write', async (t) => {
  const { root } = fixture(t)
  const options = { root, input: preview }
  const call = (params) => invoke('redminitool.preview', params)
  await assert.rejects(call(Object.assign(Object.create({ execute: true }), options)), invalid)
  await assert.rejects(call(new Proxy({ ...options, execute: true }, {})), invalid)
  const accessor = Object.defineProperty(options, 'execute', {
    enumerable: true,
    get: () => assert.fail('must not evaluate the getter'),
  })
  await assert.rejects(call(accessor), invalid)
  await assert.rejects(call({ root, input: { ...preview, execute: true } }), required)
})

test('MiniTool plans and explicit execution are separate on the CLI and JS API', async (t) => {
  const { root, upload, cli } = fixture(t)
  for (const [action, input] of [
    ['upload', upload],
    ['preview', preview],
  ]) {
    const name = 'redminitool.' + action
    assert.equal(cli(name, input).code, 'EXECUTE_REQUIRED')
    assert.equal(cli(name, input, '--dry-run').executed, false)
    assert.equal(cli(name, input, '--dry-run', '--execute').code, 'INVALID_ARGUMENT')
    assert.equal(cli(name, input, '--execute').code, 'MISSING_TOOL')
    const call = (opts) => invoke('xhs.minitool.' + action, { root, input, ...opts })
    await assert.rejects(call({ execute: false }), required)
    await assert.rejects(call({ execute: true, dryRun: true }), invalid)
    for (const execute of [1, 'true', null]) await assert.rejects(call({ execute }), invalid)
    await assert.rejects(call({ execute: true }), { code: 'MISSING_TOOL' })
    const plan = await call({ dryRun: true })
    assert.equal(plan.name, 'xiaohongshu.minitool.' + action)
    assert.equal(plan.dryRun, true)
    assert.equal(plan.executed, false)
    assert.equal(plan.requiresExecute, true)
    assert.equal(plan.refresh, false)
    assert.deepEqual(plan.gate, ['agent-management', 'status', '--project', root, '--json'])
    if (action === 'upload') assert.equal(plan.expectedSha256, upload.expectedSha256)
    else
      assert.deepEqual(plan.http, {
        method: 'POST',
        host: 'edith.xiaohongshu.com',
        path: '/api/sns/v2/creator/red_app/third/preview_code',
      })
  }
  assert.equal(cli('redminitool.submit', {}, '--execute').code, 'WRITE_DISABLED')
  assert.equal(cli('redminitool.list', {}, '--execute').code, 'INVALID_ARGUMENT')
})

test('MiniTool write plans validate the project, artifact and exact operation fields', async (t) => {
  const { root, upload } = fixture(t)
  const link = path.join(root, 'alias')
  fs.symlinkSync(root, link)
  for (const [name, input] of [
    ['minitool.upload', upload],
    ['minitool.preview', preview],
  ]) {
    await assert.rejects(invoke(name, { input, dryRun: true }), invalid)
    for (const dir of [link, upload.file, path.join(root, 'missing')])
      await assert.rejects(invoke(name, { root: dir, input, dryRun: true }), { code: 'INVALID_PROJECT' })
    for (const field of ['source', 'token', 'url', 'headers', 'execute', 'submit'])
      await assert.rejects(invoke(name, { root, input: { ...input, [field]: true }, dryRun: true }), invalid)
  }
  const plan = (action, input) => invoke('red-minitool.' + action, { root, input, dryRun: true })
  for (const input of [
    { file: upload.file },
    { expectedSha256: upload.expectedSha256 },
    { ...upload, type: 'image' },
    { ...upload, file: 'game.zip' },
    { ...upload, file: path.join(root, 'game.html') },
    { ...upload, expectedSha256: '0'.repeat(63) },
    { ...upload, expectedSha256: 'g'.repeat(64) },
  ])
    await assert.rejects(plan('upload', input), invalid)
  for (const input of [
    { md5: preview.md5 },
    { pkgFileId: preview.pkgFileId },
    { ...preview, md5: 'x'.repeat(32) },
    { ...preview, appId: 'demo' },
    { ...preview, categories: ['sample'] },
  ])
    await assert.rejects(plan('preview', input), invalid)
  const full = { ...preview, version: '1.0.0', appName: '示例', iconFileId: 'sample-icon' }
  assert.equal((await plan('preview', full)).executed, false)
})
