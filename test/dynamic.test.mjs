import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { catalog, invoke } from '../lib/api.mjs'
import { home, hash } from '../lib/core.mjs'

function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-catalog-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const work = path.join(dir, 'caller')
  const tools = path.join(dir, 'tools')
  fs.mkdirSync(work)
  fs.mkdirSync(tools)
  const marker = path.join(dir, 'invocations')
  function tool(name, code) {
    fs.writeFileSync(
      path.join(tools, name),
      '#!' +
        process.execPath +
        '\n' +
        'const fs=require("node:fs"),args=process.argv.slice(2),marker=' +
        JSON.stringify(marker) +
        ';\n' +
        code,
      { mode: 0o700 },
    )
  }
  const run = (argv, packageDir = home, stdin = undefined) => {
    const r = spawnSync(process.execPath, [path.join(packageDir, 'bin/lightfold.mjs'), ...argv, '--json'], {
      cwd: work,
      encoding: 'utf8',
      env: { PATH: tools, HOME: dir, NODE_NO_WARNINGS: '1' },
      input: stdin,
      maxBuffer: 4 * 1024 ** 2,
    })
    assert.ifError(r.error)
    return { exit: r.status, ...JSON.parse(r.stdout) }
  }
  return { dir, work, tools, marker, tool, run }
}

test('Official catalogs are discoverable offline and retain the 15 existing aliases', async (t) => {
  const { run } = fixture(t)
  const root = run(['schema'])
  assert.equal(root.queries.length, 15)
  assert.deepEqual(
    root.providers.map((p) => p.total),
    [339, 29, 28, 45, 3, 60, 34, 39, 25, 9, 7, 154, 41, 1, 7, 2, 7, 36, 8, 2],
  )
  assert.ok(root.providers.every((p) => /^[0-9a-f]{64}$/.test(p.catalogSha256)))
  assert.ok(run(['schema', 'bilibili.toy.create']).reason)
  const all = await catalog()
  assert.equal(new Set(all.items.map((m) => m.name)).size, 876)
  const reads = await catalog('', { callable: true })
  assert.equal(reads.total, 551)
  assert.deepEqual(
    reads.providers.map((p) => p.callable),
    [236, 20, 13, 18, 3, 31, 27, 6, 8, 2, 0, 136, 20, 0, 5, 0, 3, 21, 2, 0],
  )
  assert.ok(
    run(['schema', 'bilibili', '--search', '广场']).items.some(
      (m) => m.name === 'bilibili.toy.plaza.official-videos',
    ),
  )
  assert.ok(run(['schema', 'douyin.bridge.status']).input.required.includes('task'))
  assert.ok(
    reads.items.every((m) =>
      m.risk === 'read'
        ? m.status === 'READ_ALLOWED'
        : m.risk === 'preflight'
          ? m.status === 'PREFLIGHT_ALLOWED'
          : m.risk === 'high-risk-write' &&
            m.status === 'EXECUTE_REQUIRED' &&
            m.requiresExecute === true &&
            (m.cliDispatch === true ||
              ['xiaohongshu.minitool.upload', 'xiaohongshu.minitool.preview'].includes(m.name)),
    ),
  )
  assert.ok(all.items.every((m) => m.status && typeof m.callable === 'boolean'))
  const query = run(['schema', 'taptap', '--search', 'h5', '--risk', 'read', '--callable'])
  assert.ok(query.items.some((m) => m.name === 'taptap.package-management.list-h5-packages'))
  assert.deepEqual(run(['schema', 'taptap.package-management.list-h5-packages']).input.required, [
    'app_id',
    'developer_id',
  ])
  assert.equal(run(['schema', 'bilibili.stats']).name, 'bilibili.stats')
  assert.equal(run(['schema', 'toy.stats']).name, 'bilibili.toy.stats')
  assert.equal(run(['schema', 'douyin.status']).name, 'douyin.status')
  assert.equal(run(['schema', 'douyin.bridge.status']).name, 'douyin.bridge.status')
  assert.equal(run(['schema', 'taptap', '--installed']).code, 'MISSING_TOOL')
  assert.equal(run(['api', 'douyin.bridge.list']).code, 'MISSING_TOOL')
})

test('No tool dispatch for unsafe reads, writes, side effects, flags or bad input', async (t) => {
  const { run, tool, marker } = fixture(t)
  for (const n of ['taptap-cli', 'toy', 'douyin-interact-bridge-cli'])
    tool(n, 'fs.writeFileSync(marker,"failed")')
  for (const name of [
    'taptap.app.get-mini-app-secret',
    'taptap.game-service.iap.get-prod-key',
    'bilibili.toy.create',
    'bilibili.toy.history.clear',
    'bilibili.toy.logout',
    'bilibili.toy.token.list',
    'douyin.bridge.preview',
    'douyin.bridge.upload',
    'douyin.bridge.publish',
    'douyin.bridge.log.clear',
  ]) {
    const result = run(['api', name])
    assert.equal(result.exit, 1, name)
    if (['bilibili.toy.create', 'douyin.bridge.upload', 'douyin.bridge.publish'].includes(name))
      assert.equal(result.code, 'EXECUTE_REQUIRED')
    else assert.ok(['WRITE_DISABLED', 'RESTRICTED'].includes(result.code), name)
  }
  for (const [method, body] of [
    ['bilibili.toy.notify', { new: true }],
    ['bilibili.toy.plaza.list', { size: 51 }],
    ['bilibili.toy.plaza.list', { page: 0 }],
    ['douyin.bridge.status', {}],
    ['douyin.bridge.status', { task: '--help' }],
    ['douyin.bridge.status', { task: 'safe', dir: '/tmp' }],
    ['bilibili.toy.plaza.list', { category: 'UNKNOWN' }],
    ['bilibili.toy.stats', { id: '9', start: '2026-01-01' }],
    ['taptap.package-management.list-h5-packages', { app_id: '1', developer_id: '2', page_size: 101 }],
    ['taptap.dashboard-stats.get', { app_id: '1', developer_id: '2', metric: 'invented' }],
    ['douyin.bridge.list', { execute: true }],
    ['bilibili.toy.plaza.list', { '--yes': true }],
  ])
    assert.equal(run(['api', method, '--input', JSON.stringify(body)]).exit, 1)
  for (const flag of ['--execute', '--yes', '--installed'])
    assert.equal(run(['api', 'douyin.bridge.list', flag]).exit, 1)
  assert.equal(run(['api', 'taptap.__proto__.read']).exit, 1)
  assert.equal(run(['api', 'bilibili.toy.plaza.list', '--dry-run']).executed, false)
  assert.equal(fs.existsSync(marker), false)
})

test('Project target isolation, date constraints, long IDs, stdin and JSON-to-argv binding', async (t) => {
  const { run, work } = fixture(t)
  const version = 'taptap.package-management.list-h5-packages'
  const cfg = {
    id: 'demo',
    name: 'sample',
    version: '1.0.0',
    orientation: 'portrait',
    source: 'web',
    channels: {
      taptap: { devId: '9007199254740999', appId: '234' },
      bilibili: { toyId: '124' },
      douyin: { taskId: 'a-1' },
    },
  }
  fs.mkdirSync(path.join(work, 'web'))
  fs.writeFileSync(path.join(work, 'lightfold.json'), JSON.stringify(cfg))
  const plan = (name, input) =>
    run(['api', name, '--root', work, '--dry-run', '--input', '-'], home, JSON.stringify(input))
  const r = plan(version, { page: 2, page_size: 50 })
  assert.equal(r.exit, 0)
  assert.equal(r.resultPath, null)
  assert.equal(r.plannedResultPath, 'data.data.result')
  const forum = 'taptap.community-management.search-community-forums'
  assert.equal(plan(forum, { keyword: 'search' }).code, 'INVALID_ARGUMENT')
  assert.equal(plan(forum, {}).exit, 0)
  const signed = plan('taptap.reserve-milestone.check-readiness', {
    rewards: [
      {
        bonus_at: 1,
        bonus_icon: 'https://example.org/?token=concealed',
        bonus_grayscale_url: 'https://example.org/?signature=concealed',
        bonus_text: '',
      },
    ],
  })
  assert.equal(signed.exit, 0)
  assert.doesNotMatch(JSON.stringify(signed), /concealed/)
  assert.match(JSON.stringify(signed), /REDACTED/)
  assert.deepEqual(r.argv, [
    'package-management',
    'list-h5-packages',
    '--dev-id',
    '9007199254740999',
    '--app-id',
    '234',
    '--data',
    '{"page":2,"page_size":50}',
    '--json',
  ])
  assert.equal(plan(version, { app_id: '234' }).code, 'TARGET_CONFLICT')
  assert.deepEqual(plan('douyin.bridge.status', {}).argv, ['status', '--task', 'a-1', '--json'])
  assert.deepEqual(plan('bilibili.toy.video.list', {}).argv, ['video', 'list', '124', '--json'])
  assert.equal(fs.existsSync(path.join(work, '.lightfold')), false)
  const dry = await invoke('bilibili.toy.plaza.list', { input: { size: 2 }, dryRun: true })
  assert.deepEqual(dry.argv, ['plaza', 'list', '--size', '2', '--json'])
})

// The probe is synthetic. Only the native fixtures and catalog data change,
// never the command parser, provider adapter or execution path.
test('A new method in upstream metadata becomes callable after data-only review, without code edits', (t) => {
  const { dir, tools, tool, run, marker } = fixture(t)
  const bundle = path.join(dir, 'bundle')
  for (const f of ['package.json', 'bin/lightfold.mjs', 'lib', 'scripts/snapshot.mjs'])
    fs.cpSync(path.join(home, f), path.join(bundle, f), { recursive: true })
  const codeFiles = fs.readdirSync(bundle, { recursive: true }).filter((f) => /\.[cm]?js$/.test(f))
  const digest = () => codeFiles.map((f) => hash(fs.readFileSync(path.join(bundle, f))))
  const initial = digest()
  const upstream = path.join(dir, 'upstream.json')
  const cmd = 'taptap.fixture.list-items'
  const raw = {
    ok: true,
    meta: { catalog: { source_version: '1.0.128' } },
    data: [
      {
        name: 'fixture list-items',
        description: 'Offline test only',
        _meta: { risk: 'read', danger: false },
        inputSchema: {
          type: 'object',
          required: ['limit'],
          properties: {
            limit: { type: 'integer', maximum: 4 },
            item_id: { type: 'integer', format: 'int64' },
          },
        },
        outputSchema: { type: 'object' },
      },
    ],
  }
  const write = () => fs.writeFileSync(upstream, JSON.stringify(raw))
  write()
  tool(
    'taptap-cli',
    `
    if(args[0]==='schema') process.stdout.write(fs.readFileSync(${JSON.stringify(upstream)}))
    else {
      fs.appendFileSync(marker, JSON.stringify(args)+'\\n')
      console.log('{"ok":true,"data":{"status":"completed","result":{"value":9007199254740999,"token":"secret"}}}')
    }`,
  )
  const call = (...args) => run(args, bundle)
  assert.equal(call('schema', cmd, '--installed').status, 'UNREVIEWED_METHOD')
  const snapshot = spawnSync(
    process.execPath,
    [path.join(bundle, 'scripts/snapshot.mjs'), 'taptap', '--write'],
    { cwd: dir + '/caller', env: { HOME: dir, PATH: tools }, encoding: 'utf8' },
  )
  assert.equal(snapshot.status, 0, snapshot.stderr)
  assert.equal(call('schema', cmd).status, 'RESTRICTED')
  assert.equal(call('api', cmd).code, 'RESTRICTED')
  const policy = path.join(bundle, 'lib/dynamic/tap-reads.json')
  fs.writeFileSync(policy, JSON.stringify({ 'fixture list-items': {} }))
  assert.equal(call('schema', cmd).callable, true)
  assert.equal(call('api', cmd, '--input', '{"limit":5}').code, 'INVALID_ARGUMENT')
  assert.equal(fs.existsSync(marker), false)
  const result = call('api', cmd, '--input', '{"limit":3,"item_id":9007199254740999}')
  assert.equal(result.exit, 0)
  assert.equal(result.data.data.result.value, '9007199254740999')
  assert.doesNotMatch(JSON.stringify(result), /secret/)
  assert.deepEqual(JSON.parse(fs.readFileSync(marker)), [
    'fixture',
    'list-items',
    '--data',
    '{"limit":3,"item_id":9007199254740999}',
    '--json',
  ])
  fs.unlinkSync(marker)
  tool(
    'taptap-cli',
    `
    if(args[0]==='schema') process.stdout.write(fs.readFileSync(${JSON.stringify(upstream)}))
    else console.log('{"ok":true,"data":{"status":"completed"}}')`,
  )
  assert.equal(call('api', cmd, '--input', '{"limit":3}').code, 'PROVIDER_FAILED')
  raw.meta.catalog.source_version = '1.0.129'
  write()
  assert.equal(call('api', cmd, '--input', '{"limit":3}').code, 'VERSION_MISMATCH')
  raw.meta.catalog.source_version = '1.0.128'
  raw.data[0].inputSchema.properties.limit.maximum = 6
  write()
  assert.equal(call('api', cmd, '--input', '{"limit":3}').code, 'SCHEMA_CHANGED')
  raw.data[0]._meta.risk = 'write'
  write()
  assert.equal(call('api', cmd, '--input', '{"limit":3}').code, 'WRITE_DISABLED')
  assert.equal(fs.existsSync(marker), false)
  assert.deepEqual(digest(), initial)
})

test('Reviewed TapTap catalog updates reuse only unchanged reads and keep the original receipt', async (t) => {
  const { snapshot } = await import('../lib/dynamic/catalog.mjs')
  const { fromTap } = await import('../lib/dynamic/tap.mjs')
  const { dir, tool, run, marker } = fixture(t)
  const bundle = path.join(dir, 'bundle')
  for (const f of ['package.json', 'bin/lightfold.mjs', 'lib'])
    fs.cpSync(path.join(home, f), path.join(bundle, f), { recursive: true })
  const base = snapshot('taptap')
  const prefix = 'taptap.package-management.'
  const list = prefix + 'list-h5-packages'
  const preview = prefix + 'get-mini-app-artifact-preview-url'
  const changed = prefix + 'get-h5-package-upload-status'
  const data = [list, preview, changed].map((name) => {
    const m = base.methods.find((v) => 'taptap.' + v.path.join('.') === name)
    return {
      name: m.path.join(' '),
      description: m.description,
      inputSchema: m.input,
      outputSchema: m.output,
      _meta: { risk: 'read', danger: false },
    }
  })
  data[2].description += ' updated'
  data.push({ ...data[0], name: 'fixture new-read' })
  const version = '1.0.128'
  const raw = { ok: true, meta: { catalog: { source_version: version } }, data }
  const upstream = path.join(dir, 'schema.json')
  const save = () => fs.writeFileSync(upstream, JSON.stringify(raw))
  save()
  tool('taptap-cli', `
    if (args[0] === 'schema') process.stdout.write(fs.readFileSync(${JSON.stringify(upstream)}))
    else if (args.includes('--help')) console.log('Risk: write')
    else {
      fs.appendFileSync(marker, args.join(' ')+'\\n')
      console.log('{"ok":true,"data":{"status":"completed","result":{"items":[]}}}')
    }`)
  const call = (...args) => run(args, bundle)
  const status = (name) => call('schema', name, '--installed')
  const read = () => call('api', list, '--input', '{"developer_id":"123","app_id":"456"}')
  assert.equal(read().code, 'VERSION_MISMATCH')
  const pin = { base: hash(JSON.stringify(base)), catalog: hash(JSON.stringify(fromTap(raw))) }
  const trust = path.join(bundle, 'lib/dynamic/tap-catalogs.json')
  fs.writeFileSync(trust, JSON.stringify({ [version]: pin }))
  const installed = status(list)
  assert.equal(installed.status, 'READ_ALLOWED')
  assert.equal(installed.installedVersion, version)
  assert.equal(installed.contractSha256, call('schema', list).contractSha256)
  const response = read()
  assert.equal(response.exit, 0)
  assert.equal(response.installedVersion, version)
  assert.equal(response.receipt.contractSha256, installed.contractSha256)
  assert.match(fs.readFileSync(marker, 'utf8'), /^package-management list-h5-packages /)
  fs.unlinkSync(marker)
  tool('taptap-cli', `
    if (args[0] === 'schema') process.stdout.write(fs.readFileSync(${JSON.stringify(upstream)}))
    else if (args.includes('--help')) console.log('Risk: write')
    else console.log('{"ok":true,"meta":{"catalog":{"source_version":"9.9.9"}},"data":{"status":"completed","result":{"items":[]}}}')`)
  assert.equal(read().code, 'SCHEMA_CHANGED')
  assert.equal(status(changed).status, 'SCHEMA_CHANGED')
  assert.equal(status('taptap.fixture.new-read').callable, false)
  assert.equal(status(preview).callable, false)
  assert.equal(call('api', 'taptap.overview').code, 'SCHEMA_CHANGED')
  const denied = call('api', preview, '--input', '{"developer_id":"123","app_id":"456","artifact_id":"7"}', '--execute')
  assert.equal(denied.code, 'SCHEMA_CHANGED')
  assert.equal(denied.receipt.state, 'rejected')
  data.pop()
  save()
  assert.equal(read().code, 'VERSION_MISMATCH')
  assert.equal(fs.existsSync(marker), false)
})

test('explicit TapTap profiles reach only TapTap and are checked before the actual request', async (t) => {
  const { tool, tools } = fixture(t)
  const { resolveTool } = await import('../lib/dynamic/tool.mjs')
  const { live } = await import('../lib/dynamic/catalog.mjs')
  const original = { PATH: process.env.PATH, TAPTAP_CLI_PROFILE: process.env.TAPTAP_CLI_PROFILE }
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  tool('toy', 'process.exit(1)')
  tool('taptap-cli', `
    if (process.env.TAPTAP_CLI_PROFILE !== 'test-profile' || !args.includes('--profile=test-profile'))
      process.exit(1)
    console.log(JSON.stringify({
      ok: true, meta: { catalog: { source_version: '1.0.133', digest: 'native' } },
      data: [{ name: 'app list-packages', inputSchema: { type: 'object', properties: {} }, outputSchema: {} }],
    }))
  `)
  process.env.PATH = tools
  process.env.TAPTAP_CLI_PROFILE = 'test-profile'
  assert.equal(resolveTool('toy').env.TAPTAP_CLI_PROFILE, undefined)
  const current = await live('taptap')
  assert.equal(current.nativeDigest, 'native')
  assert.doesNotMatch(JSON.stringify(current), /test-profile|nativeDigest/)
})

test('blocked CLI previews carry the same reason and related methods without invoking a tool', (t) => {
  const { run, marker, tool } = fixture(t)
  tool('minigame-helper', 'fs.writeFileSync(marker, "unexpected")')
  const name = 'wechat.helper.device.preview'
  const detail = run(['schema', name])
  const error = run(['api', name, '--dry-run'])
  assert.equal(error.exit, 1)
  assert.equal(error.code, 'WRITE_DISABLED')
  assert.equal(error.error, detail.reason)
  assert.equal(error.blocker, detail.blocker)
  assert.deepEqual(error.relatedMethods, ['wechat.ci.preview'])
  assert.equal(fs.existsSync(marker), false)
})
