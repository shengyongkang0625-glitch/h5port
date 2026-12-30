import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { catalog, invoke, prepareWrite, dispatchWrite } from '../lib/api.mjs'
import { entries, snapshot } from '../lib/dynamic/catalog.mjs'
import { home } from '../lib/core.mjs'

const ids = { developer_id: '9223372036854775807', app_id: 42 }
const dir = path.resolve('private fixture')
const wx = { appid: 'wx0123456789abcdef', projectPath: dir, desc: 'line 1\nline 2', robot: 1 }
const helper = 'wechat.helper.onboarding.api.submit_version_by_agent'
const toy = 'bilibili.toy.update'
const mobile = 'douyin.bridge.upload'
const tap = 'taptap.package-management.'
const samples = {
  'taptap.cli.upload-h5-package': { ...ids, file: 'game.zip', screen_orientation: 0 },
  'taptap.cli.upload-mini-app-package': { ...ids, file: 'game.zip' },
  'taptap.cli.submit-review': { ...ids, data_file: 'approval.json' },
  [tap + 'create-h5-package-version']: { ...ids, h5_package_id: ids.developer_id, screen_orientation: 1 },
  [tap + 'get-mini-app-artifact-preview-url']: { ...ids, artifact_id: 12 },
  [tap + 'submit-mini-app-package']: { ...ids, artifact_id: 24, task_id: 'run', package_version: '1.0.1' },
  'bilibili.toy.create': { path: dir },
  [toy]: { path: dir, id: '002', yes: true },
  'douyin.bridge.check': { dir },
  'douyin.bridge.pack': { dir },
  'douyin.bridge.pack-pc': { dir, out: path.join(dir, 'sample.zip') },
  [mobile]: { dir, task: 'a-1', title: 'Game' },
  'douyin.bridge.upload-pc': { dir, 'pc-package': 'pc.zip' },
  'douyin.bridge.publish': { dir, 'no-open': true },
  'douyin.bridge.real-device-preview': { task_id: ids.developer_id },
  [helper]: { workspace: dir, version_key: 'v1', version_update_desc: 'private fixture' },
  'wechat.ci.upload': { ...wx, version: '1.1.0' },
  'wechat.ci.preview': { ...wx, qrcodeOutputDest: dir + '/preview.png' },
  'toutiao.ide.upload': { path: dir, 'app-version': '1.1.0', channel: 'default' },
  'toutiao.ide.preview': { 'window-id': 'window' },
  'toutiao.ide.create-preview-qrcode': { path: dir, 'minigame-query': 'token=private fixture' },
}
const invalid = { code: 'INVALID_ARGUMENT' }
const confirmed = { code: 'CONFIRM_SUBMIT_REQUIRED' }
const cli = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, [path.join(home, 'bin/lightfold.mjs'), ...args, '--json'], {
      encoding: 'utf8',
    }),
  )

test('CLI discovery and dry runs expose only reviewed host contracts, never a runnable command', async () => {
  const found = cli('schema', '--plannable')
  assert.deepEqual(found.items.map((x) => x.name).sort(), Object.keys(samples).sort())
  assert.equal(found.total, 21)
  const out = cli('api', toy, '--input', JSON.stringify(samples[toy]), '--dry-run')
  assert.equal(out.maySubmit, true)
  assert.doesNotMatch(JSON.stringify(out), /private fixture|--yes|"argv":/)
  for (const item of found.items) {
    const { name } = item,
      input = samples[name],
      m = await catalog(name)
    assert.equal(m.callable, true)
    assert.equal(m.cliDispatch, true)
    assert.equal(m.hostDispatch, true)
    assert.equal(m.status, 'EXECUTE_REQUIRED')
    const dry = await invoke(name, { input, dryRun: true })
    assert.equal(dry.receipt.contractSha256, item.contractSha256)
    assert.equal(dry.executed, false)
    assert.equal(m.cli.receipt.planRequiredOutputPath, 'requiredOutput')
    for (const key of dry.requiredOutput) assert.ok(m.output.properties[key], name)
    assert.equal(dry.receipt.state, 'planned')
    assert.equal(dry.maySubmit, prepareWrite(name, input).maySubmit)
    assert.doesNotMatch(JSON.stringify(dry), /private fixture|--yes|"argv":/)
    await assert.rejects(invoke(name, { input, execute: true }), { code: 'WRITE_DISABLED' })
  }
})

test('each approved host transport receives exactly one call and no native payload is echoed', async () => {
  for (const [name, input] of Object.entries(samples)) {
    const plan = prepareWrite(name, input)
    const calls = []
    const host = plan.argv
      ? {
          confirmSubmit: plan.maySubmit,
          transport: (p) => {
            assert.deepEqual(p, plan)
            calls.push(p)
            return { exitCode: p.effect === 'handoff' ? 7 : 0, access_token: 'sensitive' }
          },
        }
      : {
          privateKeyPath: 'fake-private',
          sdk: {
            Project: class {
              constructor(o) {
                assert.equal(o.privateKeyPath, 'fake-private')
              }
            },
            [plan.sdkMethod]: (o) => {
              assert.equal(o.desc, wx.desc)
              calls.push(o)
              return { url: 'sensitive' }
            },
          },
        }
    const res = await invoke(name, { execute: true, input, host })
    assert.equal(calls.length, 1, name)
    assert.equal(res.receipt.state, plan.effect === 'handoff' ? 'handoff' : 'dispatched')
    assert.equal(res.receipt.automaticRetry, false)
    assert.equal(res.resultPath, null)
    assert.doesNotMatch(JSON.stringify(res), /sensitive|fake-private|--yes|private fixture/)
  }
})

test('provider flags, version artifacts and positive int64 IDs retain their native wire representation', () => {
  const args = (n) => prepareWrite(n, samples[n]).argv
  assert.deepEqual(args('taptap.cli.upload-h5-package').slice(-2), ['--screen-orientation', '0'])
  assert.ok(
    args(tap + 'create-h5-package-version').includes(
      '{"h5_package_id":9223372036854775807,"screen_orientation":1}',
    ),
  )
  assert.ok(args(tap + 'submit-mini-app-package').some((k) => k.includes('"enable_split":false')))
  const preview = args(tap + 'get-mini-app-artifact-preview-url')
  assert.ok(preview.includes('{"artifact_id":12,"mode_collect":false}'))
  assert.ok(!preview.includes('--yes'))
  assert.deepEqual(args(helper).slice(-4), [
    '--workspace',
    dir,
    '--params',
    '{"version_key":"v1","version_update_desc":"private fixture"}',
  ])
  assert.deepEqual(args('douyin.bridge.upload-pc'), ['upload-pc', dir, '--json', '--pc-package', 'pc.zip'])
  assert.deepEqual(args('toutiao.ide.upload'), [
    'upload',
    '-c',
    'Lightfold',
    '--path',
    dir,
    '--app-version',
    '1.1.0',
    '--channel',
    'default',
  ])
  assert.equal(args('douyin.bridge.real-device-preview')[1], ids.developer_id)
  assert.deepEqual(args('bilibili.toy.create'), ['create', dir, '--json'])
  assert.deepEqual(args(toy), ['update', '002', dir, '--yes', '--json'])
})

test('no implicit write, submission, flag injection, overrides, credentials or auto retry', async () => {
  let ran = 0
  const transport = () => {
    ran++
    return { exitCode: 0 }
  }
  for (const name of [mobile, toy, helper, 'taptap.cli.submit-review']) {
    await assert.rejects(dispatchWrite(name, samples[name], { execute: true, transport }), confirmed)
    await assert.rejects(
      invoke(name, { input: samples[name], execute: true, host: { transport, confirmSubmit: 'true' } }),
      confirmed,
    )
  }
  for (const bad of [
    Object.create({ execute: true }),
    new Proxy({ execute: true }, {}),
    {
      get execute() {
        ran++
        return true
      },
    },
    {
      execute: true,
      get transport() {
        ran++
        return transport
      },
    },
    { execute: true, transport, extra: true },
  ]) {
    await assert.rejects(dispatchWrite(toy, samples[toy], bad))
  }
  for (const [n, input] of [
    [toy, { path: dir }],
    [toy, { path: dir, id: '--yes' }],
    [toy, { ...samples[toy], yes: 'true' }],
    ['taptap.cli.upload-h5-package', { ...ids, file: '../escape.zip' }],
    [mobile, { dir, new: true, task: '2' }],
    [mobile, { dir, title: 'ambiguous' }],
    ['douyin.bridge.upload-pc', { dir }],
    [helper, { ...samples[helper], workspace: 'relative' }],
    ['wechat.ci.upload', { ...samples['wechat.ci.upload'], privateKeyPath: 'x' }],
    ['toutiao.ide.upload', { ...samples['toutiao.ide.upload'], path: './demo' }],
  ]) {
    assert.throws(() => prepareWrite(n, input), invalid)
  }
  await assert.rejects(invoke(toy, { input: samples[toy], host: { transport }, dryRun: true }), invalid)
  await assert.rejects(
    invoke(toy, { input: samples[toy], host: { transport, execute: true }, execute: true }),
    invalid,
  )
  await assert.rejects(
    invoke('redminitool.upload', { input: {}, host: { transport }, execute: true }),
    invalid,
  )
  assert.equal(ran, 0)
  for (const behavior of [
    () => {
      throw Error('sensitive')
    },
    () => ({ exitCode: 1 }),
    () => ({ exitCode: 7 }),
    () => undefined,
  ]) {
    await assert.rejects(
      invoke(toy, {
        input: samples[toy],
        execute: true,
        host: {
          confirmSubmit: true,
          transport() {
            ran++
            return behavior()
          },
        },
      }),
      (e) =>
        e.code === 'PROVIDER_FAILED' &&
        e.receipt.state === 'unknown' &&
        !e.receipt.automaticRetry &&
        !e.message.includes('sensitive'),
    )
  }
  assert.equal(ran, 4)
})

test('reused option objects cannot change target or escalate a pending call into review', async () => {
  const sent = []
  const input = { id: '101', path: dir, yes: false },
    host = {
      confirmSubmit: false,
      transport: (p) => {
        sent.push(p.argv)
        return { exitCode: 0 }
      },
    }
  const first = invoke(toy, { input, execute: true, host })
  input.id = '202'
  input.yes = true
  host.confirmSubmit = true
  const second = invoke(toy, { input, execute: true, host })
  host.transport = () => {
    throw Error()
  }
  await Promise.all([first, second])
  assert.deepEqual(sent, [
    ['update', '101', dir, '--json'],
    ['update', '202', dir, '--yes', '--json'],
  ])
})
test('native help drift cannot inherit a reviewed dispatch mapping', () => {
  const base = snapshot('bilibili')
  for (const changed of ['method', 'version']) {
    const live = structuredClone(base)
    if (changed === 'method') live.methods.find((m) => m.path.join('.') === 'update').description += 'changed'
    else live.version += '-unknown'
    const m = entries('bilibili', live, base).find((m) => m.name === toy)
    assert.ok(!m.plannable && !m.callable && !m.hostDispatch)
  }
})

test('WeChat declares only the projected SDK package and plugin fields', async () => {
  const { projected } = await import('../lib/dynamic/write-output.mjs')
  const plugin = { pluginProviderAppid: 'wx0123456789abcdef', version: '1.2.3', size: 99 }
  for (const name of ['wechat.ci.upload', 'wechat.ci.preview']) {
    const method = await catalog(name)
    const row = projected(method, {
      pluginInfo: [
        { ...plugin, name: 'private', token: 'private' },
        { version: 'https://example.invalid/?token=private', size: -1, pluginProviderAppid: 'private' },
      ],
      subPackageInfo: [{ ...plugin, name: 'main' }],
      respBody: { token: 'private' },
    })
    assert.deepEqual(row, { pluginInfo: [plugin, {}], subPackageInfo: [{ name: 'main', size: 99 }] })
    assert.deepEqual(projected(method, row), row)
    assert.deepEqual(projected(method, {}), {})
  }
})
