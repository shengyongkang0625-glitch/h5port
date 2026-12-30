import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { PNG } from 'pngjs'
import { home } from '../lib/core.mjs'
import { catalog, dispatchWrite, prepareWrite } from '../lib/api.mjs'
import { snapshot } from '../lib/dynamic/catalog.mjs'
import { decodeWrite } from '../lib/dynamic/write-cli.mjs'

function offline(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lf-write-test-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const tools = path.join(dir, 'bin'),
    work = path.join(dir, 'caller'),
    game = path.join(dir, 'game')
  for (const p of [tools, work, game]) fs.mkdirSync(p)
  const marker = path.join(dir, 'marker')
  function script(file, source) {
    fs.writeFileSync(path.join(tools, file), '#!' + process.execPath + '\n' + source, { mode: 0o700 })
  }
  function call(method, input, flags = [], env = {}) {
    const proc = spawnSync(
      process.execPath,
      [path.join(home, 'bin/lightfold.mjs'), 'api', method, '--input', '-', '--json', ...flags],
      {
        env: { PATH: tools, HOME: dir, TMPDIR: dir, ...env },
        cwd: work,
        input: JSON.stringify(input),
        encoding: 'utf8',
        timeout: 10000,
      },
    )
    assert.ifError(proc.error)
    assert.equal(proc.stderr, '')
    assert.doesNotMatch(proc.stdout, /sensitive-test|private-fixture|data:image|iVBORw0KGgo/)
    const out = JSON.parse(proc.stdout)
    assert.equal(proc.status, out.ok ? 0 : 1)
    return out
  }
  return { dir, tools, work, game, marker, script, call }
}

function mappedTool(t, tool, schema) {
  const { dir, tools, script, call, marker } = offline(t)
  fs.writeFileSync(path.join(tools, 'schema'), JSON.stringify(schema))
  script(tool, `
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(marker)}, JSON.stringify(args) + '\\n')
const probe = args[0] === 'schema' || args[0] === '--help-json'
process.stdout.write(fs.readFileSync(__dirname + (probe ? '/schema' : '/result')))
`)
  return {
    dir,
    call: (method, input, flags) => call(method, input, flags, { TAPTAP_CLI_CONFIG_DIR: dir, TOY_HOME: dir }),
    reply: (data) => fs.writeFileSync(path.join(tools, 'result'), JSON.stringify(data)),
    calls: () => fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim().split('\n').map(JSON.parse) : [],
  }
}

test('TapTap binds confirmation to the draft target and requires separate review approval', (t) => {
  const { version, methods } = snapshot('taptap')
  const { call, reply, calls } = mappedTool(t, 'taptap-cli', {
    ok: true,
    meta: { catalog: { source_version: version } },
    data: methods.map((m) => ({
      name: m.path.join(' '),
      description: m.description,
      inputSchema: m.input,
      outputSchema: m.output,
      _meta: { risk: m.risk, danger: m.risk !== 'read' },
    })),
  })
  const scope = { developer_id: 1, app_id: 2 }
  const review = 'taptap.app.submit-review'
  const submit = call(review, scope, ['--dry-run'])
  assert.equal(submit.maySubmit, true)
  const denied = call(review, scope, ['--execute', '--confirm-write', submit.planSha256])
  assert.equal(denied.code, 'CONFIRM_SUBMIT_REQUIRED')
  assert.equal(denied.receipt.state, 'rejected')

  const name = 'taptap.app.create-draft'
  const input = { ...scope, idempotency_key: 'private-fixture' }
  const plan = call(name, input, ['--dry-run'])
  assert.equal(plan.receipt.state, 'planned')
  const flags = ['--execute', '--confirm-write', plan.planSha256]
  assert.equal(call(name, input, ['--execute']).code, 'CONFIRM_WRITE_REQUIRED')
  const changed = call(name, { ...input, app_id: 3 }, flags)
  assert.equal(changed.code, 'CONFIRM_WRITE_REQUIRED')
  assert.equal(changed.receipt.state, 'rejected')
  assert.deepEqual(calls(), [])

  const result = { version_id: '81', based_on_version_id: '80', status: 'draft', secret: 'sensitive-test' }
  reply({ ok: true, data: { status: 'completed', result } })
  const created = call(name, input, flags)
  assert.equal(created.receipt.state, 'dispatched')
  assert.deepEqual(created.data, { version_id: '81', status: 'draft' })
  const probe = ['schema', '--json']
  const write = [
    'app', 'create-draft', '--dev-id', '1', '--app-id', '2', '--idempotency-key', 'private-fixture', '--json',
  ]
  const expected = [probe, write]
  assert.deepEqual(calls(), expected)

  for (const data of [
    { status: 'accepted', result },
    { status: 'completed', result: { ...result, version_id: {} } },
    { status: 'completed', result: { ...result, app_id: '9' } },
    { status: 'completed', result: { version_id: '81', status: 'draft' } },
  ]) {
    reply({ ok: true, data })
    const pending = call(name, input, flags)
    assert.equal(pending.code, 'OUTCOME_UNKNOWN')
    assert.equal(pending.receipt.state, 'unknown')
    assert.equal(pending.receipt.automaticRetry, false)
    expected.push(probe, write)
    assert.deepEqual(calls(), expected)
  }
})

test('Toy only adds --yes for the confirmed storage and never retries a mismatched receipt', (t) => {
  const { version, methods } = snapshot('bilibili')
  const m = methods.find((item) => item.path.join(' ') === 'shared-storage delete')
  const { call, calls, reply } = mappedTool(t, 'toy', {
    version,
    commands: [{
      path: m.path, short: m.description, long: m.details, writes: true, annotations: { risk: 'destructive' },
      args: { names: ['storage-id'], min: 1, max: 1 },
      flags: [{ name: 'yes', type: 'bool', default: 'false', usage: m.input.properties.yes.description }],
    }],
  })
  const name = 'toy.shared-storage.delete'
  const input = { 'storage-id': 's_1' }
  const plan = call(name, input, ['--dry-run'])
  assert.equal(plan.receipt.state, 'planned')
  const flags = ['--execute', '--confirm-write', plan.planSha256]
  assert.equal(call(name, { 'storage-id': 's_2' }, flags).code, 'CONFIRM_WRITE_REQUIRED')
  assert.deepEqual(calls(), [])
  const probe = ['--help-json']
  const write = ['shared-storage', 'delete', 's_1', '--yes', '--json']
  reply({ storage_id: 's_1', deleted: true, secret: 'sensitive-test' })
  const deleted = call(name, input, flags)
  assert.equal(deleted.receipt.state, 'dispatched')
  assert.deepEqual(deleted.data, { storage_id: 's_1' })
  assert.deepEqual(calls(), [probe, write])

  reply({ storage_id: 's_2', deleted: true })
  const other = call(name, input, flags)
  assert.equal(other.code, 'OUTCOME_UNKNOWN')
  assert.equal(other.receipt.state, 'unknown')
  assert.equal(other.receipt.automaticRetry, false)
  assert.deepEqual(calls(), [probe, write, probe, write])
})

test('Douyin style-check binds a staged image to one task, version and platform', (t) => {
  const { version, methods } = snapshot('douyin')
  const m = methods.find((item) => item.path.join(' ') === 'style-check')
  const { dir, call, calls, reply } = mappedTool(t, 'douyin-interact-bridge-cli', {
    version,
    commands: [{
      path: m.path, help: m.description, writes: true,
      args: [{ name: 'dir', optional: true, help: m.input.properties.dir.description }],
      flags: Object.keys(m.binding.flags).map((name) => {
        const rule = m.input.properties[name]
        return { name: '--' + name, type: rule.type, choices: rule.enum, default: rule.default, help: rule.description }
      }),
    }],
  })
  const file = path.join(dir, 'private-fixture.png')
  fs.writeFileSync(file, PNG.sync.write(new PNG({ width: 2, height: 2 })))
  const name = 'douyin.bridge.style-check'
  const input = { task: 't1', version: '0.0.1', platform: 'pc', 'first-screen': file, timeout: '30' }
  const plan = call(name, input, ['--dry-run'])
  assert.equal(plan.receipt.state, 'planned')
  assert.equal(plan.maySubmit, true)
  const flags = ['--execute', '--confirm-write', plan.planSha256]
  assert.equal(call(name, input, flags).code, 'CONFIRM_SUBMIT_REQUIRED')
  flags.push('--confirm-submit')
  for (const patch of [{ task: 't2' }, { version: '0.0.2' }, { platform: 'mobile' }])
    assert.equal(call(name, { ...input, ...patch }, flags).code, 'CONFIRM_WRITE_REQUIRED')
  assert.deepEqual(calls(), [])
  const review = { version: input.version, platform: input.platform, stage: 3, screenshot: 'sensitive-test' }
  const result = { ok: true, task_id: input.task, version: input.version, style_check: review }
  reply(result)
  const done = call(name, input, flags)
  assert.equal(done.receipt.state, 'dispatched')
  assert.deepEqual(done.data, { task_id: input.task, version: input.version })
  const [probe, write] = calls()
  assert.deepEqual(probe, ['--help-json'])
  assert.notEqual(write[8], file)
  assert.equal(path.basename(write[8]), path.basename(file))
  assert.equal(fs.existsSync(write[8]), false)
  assert.deepEqual(write, ['style-check', '--task', 't1', '--version', '0.0.1', '--platform', 'pc',
    '--first-screen', write[8], '--timeout', '30', '--json'])
  reply({ ...result, style_check: { ...review, stage: 2 } })
  const pending = call(name, input, flags)
  assert.equal(pending.receipt.state, 'unknown')
  assert.equal(pending.receipt.automaticRetry, false)
  fs.writeFileSync(file, PNG.sync.write(new PNG({ width: 3, height: 2 })))
  assert.equal(call(name, input, flags).code, 'CONFIRM_WRITE_REQUIRED')
  assert.equal(calls().length, 4)
})

test('the CLI refuses hidden or misplaced submit approval before probing any binary', (t) => {
  const { call, game, script, marker } = offline(t)
  for (const n of ['toy', 'taptap-cli', 'douyin-interact-bridge-cli', 'minigame-helper'])
    script(n, 'require("fs").writeFileSync(' + JSON.stringify(marker) + ',"bad")')
  for (const [name, input] of [
    ['toy.create', { path: game, yes: true }],
    ['toy.update', { path: game, id: '101', yes: true }],
    ['taptap.cli.submit-review', { app_id: '2', developer_id: '1', data_file: 'draft.json' }],
    [
      'wechat.helper.onboarding.api.submit_version_by_agent',
      { workspace: game, version_key: '7', version_update_desc: 'draft' },
    ],
    ['douyin.bridge.upload', { dir: game, task: '123' }],
  ]) {
    assert.equal(call(name, input).code, 'EXECUTE_REQUIRED')
    assert.equal(call(name, input, ['--dry-run']).maySubmit, true)
    assert.equal(call(name, input, ['--execute']).code, 'CONFIRM_SUBMIT_REQUIRED')
    assert.equal(call(name, { ...input, confirmSubmit: true }, ['--execute']).code, 'INVALID_ARGUMENT')
    assert.equal(call(name, input, ['--dry-run', '--confirm-submit']).code, 'INVALID_ARGUMENT')
  }
  assert.equal(call('toy.create', { path: game }, ['--execute', '--confirm-submit']).code, 'INVALID_ARGUMENT')
  assert.equal(
    call('toy.create', { path: game, yes: true }, ['--execute', '--confirm-submit', '--confirm-submit']).code,
    'INVALID_ARGUMENT',
  )
  assert.equal(call('toy.whoami', {}, ['--confirm-submit']).code, 'INVALID_ARGUMENT')
  assert.equal(fs.existsSync(marker), false)
})

test('WeChat CI forwards native options, including false and empty values, without changing old calls', async () => {
  const project = { appid: 'wx0123456789abcdef', projectPath: '/game' }
  const common = {
    setting: { useProjectConfig: true, minifyWXSS: false, minify: true },
    threads: 0,
    useCOS: false,
    version: '1.2.3',
  }
  const preview = {
    scene: 1011,
    searchQuery: '',
    pagePath: '',
    bigPackageSizeSupport: false,
    qrcodeFormat: 'base64',
  }
  const dest = { qrcodeOutputDest: '/out/qr' }
  for (const [method, options] of [
    ['preview', dest],
    ['upload', { version: '1.0.0' }],
    ['preview', { ...dest, ...common, ...preview }],
    ['upload', common],
  ]) {
    const sdk = {
      Project: class {
        constructor(info) {
          assert.deepEqual(info, {
            ...project,
            ignores: undefined,
            type: 'miniGame',
            privateKeyPath: 'fixture',
          })
        }
      },
      [method]({ project, onProgressUpdate, ...args }) {
        assert.ok(project instanceof sdk.Project)
        assert.equal(typeof onProgressUpdate, 'function')
        return args
      },
    }
    const args = await dispatchWrite(
      'wechat.ci.' + method,
      { ...project, ...options },
      {
        sdk,
        privateKeyPath: 'fixture',
        execute: true,
      },
    )
    assert.deepEqual(args, {
      setting: undefined,
      robot: undefined,
      desc: undefined,
      ...(method === 'preview' ? { qrcodeFormat: 'image' } : {}),
      ...options,
    })
  }
  const invalid = { code: 'INVALID_ARGUMENT' }
  for (const bad of [
    { setting: { useProjectConfig: 1 } },
    { setting: { other: true } },
    { threads: -1 },
    { threads: 1.5 },
    { useCOS: 'false' },
    { version: '' },
    { qrcodeFormat: 'terminal' },
    { scene: 0 },
    { scene: '1011' },
    { pagePath: 1 },
    { searchQuery: 'a\nb' },
    { bigPackageSizeSupport: 1 },
    { privateKeyPath: 'fixture' },
  ])
    assert.throws(() => prepareWrite('wechat.ci.preview', { ...project, ...dest, ...bad }), invalid)
  for (const [k, v] of Object.entries({ ...preview, ...dest }))
    assert.throws(() => prepareWrite('wechat.ci.upload', { ...project, ...common, [k]: v }), invalid)
  const spec = await catalog('wechat.ci.preview')
  assert.deepEqual(spec.input.properties.qrcodeFormat.enum, ['image', 'base64'])
  assert.match(spec.input.properties.version.description, /0\.0\.1/)
  assert.ok(spec.preconditions.includes('new-qr-destination'))
})

test('the installed CLI entry isolates WeChat, refuses stale QR files and redacts all SDK chatter', (t) => {
  const { dir, tools, game, marker, call } = offline(t)
  for (const f of ['game.js', 'game.json']) fs.writeFileSync(path.join(game, f), '{}')
  const pkg = path.join(dir, 'sdk')
  const png = PNG.sync.write({ width: 1, height: 1, data: Buffer.alloc(4, 255) })
  const uri = 'data:image/jpeg;base64,' + png.toString('base64')
  const race = path.join(dir, 'race.txt')
  for (const sub of ['bin', 'dist']) fs.mkdirSync(path.join(pkg, sub), { recursive: true })
  const file = path.join(pkg, 'bin', 'miniprogram-ci.js')
  fs.writeFileSync(file, '', { mode: 0o700 })
  fs.symlinkSync(file, path.join(tools, 'miniprogram-ci'))
  fs.writeFileSync(
    path.join(pkg, 'package.json'),
    JSON.stringify({ name: 'miniprogram-ci', version: '2.1.31', main: 'dist/index.js' }),
  )
  fs.writeFileSync(
    path.join(pkg, 'dist', 'index.js'),
    `
 const fs=require('fs')
 module.exports={Project:class {constructor(options){
  if(process.env.LIGHTFOLD_WECHAT_KEY_PATH||process.env.PRIVATE_TEST||process.argv.join(' ').includes('private-fixture'))throw Error('unexpected leak')
  if(!fs.existsSync(options.privateKeyPath))throw Error()
 }},
 upload({desc}){
   console.log('sensitive-test');console.error('sensitive-test')
   fs.appendFileSync(${JSON.stringify(marker)},'x')
   if(desc==='fatal')throw Object.assign(Error('sensitive-test'),{code:'ECONNRESET'})
   if(desc==='ip')throw Object.assign(Error('sensitive-test'),{errCode:-10008,errMsg:'invalid ip: 192.0.2.70'})
   return {subPackageInfo:[{name:'main',size:92,token:'sensitive-test'}]}
 }, preview({qrcodeOutputDest,qrcodeFormat,desc,scene,searchQuery,pagePath,bigPackageSizeSupport}){
   const uri=${JSON.stringify(uri)}
   console.log(uri)
   if(desc==='race')fs.writeFileSync(${JSON.stringify(race)},'keep')
   if(desc==='valid'&&(scene!==1011||searchQuery!=='a=b&c=d'||pagePath!==''||!bigPackageSizeSupport))throw Error()
   if(desc==='symlink')return fs.symlinkSync(${JSON.stringify(race)},qrcodeOutputDest)
   const bad={
     prefix:uri.replace('jpeg','png'), trailing:uri+'!', truncated:uri.slice(0,35),
     junk:'data:image/jpeg;base64,YWJj', jpeg:'data:image/jpeg;base64,/9j/2Q=='
   }
   fs.writeFileSync(qrcodeOutputDest,bad[desc]??(qrcodeFormat==='base64'?uri:Buffer.from(uri.split(',')[1],'base64')))
   return {qrcode:uri}
 }}
 `,
  )
  const input = { appid: 'wx0123456789abcdef', projectPath: game }
  const key = path.join(dir, 'private-fixture.pem')
  fs.writeFileSync(key, 'fixture')
  const env = { LIGHTFOLD_WECHAT_KEY_PATH: key, PRIVATE_TEST: 'sensitive-test' }
  const upload = (desc, options = env) =>
    call('wechat.ci.upload', { ...input, desc, version: '1.0.1' }, ['--execute'], options)
  assert.equal(upload('test', {}).code, 'CREDENTIAL_REQUIRED')
  const a = upload('test')
  assert.equal(a.receipt.state, 'dispatched')
  assert.deepEqual(a.data, { subPackageInfo: [{ name: 'main', size: 92 }] })
  const ip = upload('ip')
  assert.equal(ip.receipt.state, 'rejected')
  assert.equal(ip.providerCode, -10008)
  assert.match(ip.error, /invalid ip: 192\.0\.2\.70/)
  const b = upload('fatal')
  assert.equal(b.providerCode, 'ECONNRESET')
  assert.equal(b.receipt.state, 'unknown')
  assert.equal(b.receipt.automaticRetry, false)
  const dest = path.join(dir, 'preview.png')
  const preview = () => call('wechat.ci.preview', { ...input, qrcodeOutputDest: dest }, ['--execute'], env)
  assert.equal(preview().ok, true)
  assert.deepEqual(fs.readFileSync(dest), png)
  assert.equal(preview().code, 'INVALID_ARGUMENT')
  const base64 = (desc) =>
    call(
      'wechat.ci.preview',
      {
        ...input,
        desc,
        qrcodeOutputDest: path.join(dir, desc + '.txt'),
        qrcodeFormat: 'base64',
        scene: 1011,
        searchQuery: 'a=b&c=d',
        pagePath: '',
        bigPackageSizeSupport: true,
      },
      ['--execute'],
      env,
    )
  const valid = base64('valid')
  assert.equal(valid.receipt.state, 'dispatched')
  assert.deepEqual(valid.data, {})
  const out = path.join(dir, 'valid.txt')
  assert.equal(fs.readFileSync(out, 'utf8'), uri)
  if (process.platform !== 'win32') assert.equal(fs.statSync(out).mode & 0o777, 0o600)
  assert.equal(base64('valid').code, 'INVALID_ARGUMENT')
  assert.equal(base64('race').code, 'OUTCOME_UNKNOWN')
  assert.equal(fs.readFileSync(race, 'utf8'), 'keep')
  for (const mode of ['prefix', 'trailing', 'truncated', 'junk', 'jpeg', 'symlink']) {
    const failed = base64(mode)
    assert.equal(failed.code, 'OUTCOME_UNKNOWN')
    assert.equal(failed.receipt.state, 'unknown')
    assert.equal(fs.existsSync(path.join(dir, mode + '.txt')), false)
  }
  fs.writeFileSync(path.join(game, 'project.config.json'), '{"appid":"other"}')
  assert.equal(upload('test').code, 'TARGET_CONFLICT')
  assert.equal(fs.readFileSync(marker, 'utf8'), 'xxx')
})

test('TapTap native shortcuts and OpenAPI responses keep distinct IDs and reject incomplete results', async () => {
  const h5 = await catalog('taptap.cli.upload-h5-package'),
    mini = await catalog('taptap.cli.upload-mini-app-package')
  const decode = (m, data) => decodeWrite(m, { status: 0, out: JSON.stringify({ ok: true, data }) }, {})
  const native = { artifactId: 125, h5PackageId: 201, h5VersionId: 219, boundMainPackage: false }
  assert.deepEqual(decode(h5, { ...native, privateKey: 'sensitive-test' }), native)
  assert.throws(() => decode(h5, { artifactId: 125 }))
  assert.throws(() => decode(mini, native))
  const parsed = { taskId: 't-1', miniAppArtifactId: 21, phase: 'ready', parseStatus: 'success' }
  const receipt = { ...parsed, packageRecordStatus: 'artifact_only' }
  assert.deepEqual(decode(mini, receipt), parsed)
  for (const change of [{ phase: 'uploading' }, { parseStatus: 'processing' }, { parseStatus: null }, { packageRecordStatus: 'pending' }])
    assert.throws(() => decode(mini, { ...receipt, ...change }), { code: 'OUTCOME_UNKNOWN' })
  const qr = await catalog('taptap.package-management.get-mini-app-artifact-preview-url')
  assert.deepEqual(
    decode(qr, { status: 'completed', result: { artifact_id: 125, qrcode_uri: 'taptap://demo' } }),
    { artifact_id: 125, qrcode_uri: 'taptap://demo' },
  )
  assert.throws(() => decode(qr, { status: 'accepted', result: { artifact_id: 125 } }))
  const review = await catalog('taptap.cli.submit-review')
  assert.deepEqual(
    decode(review, { status: 'completed', result: { version_id: '125', audit_id: '125', status: 'reviewing' } }),
    { version_id: '125', audit_id: '125', status: 'reviewing' },
  )
})

test('post-page handoff requires a clean URL and an unambiguous response even on exit 7', async () => {
  const m = await catalog('douyin.bridge.publish')
  const attempt = (body, status = 7) => decodeWrite(m, { out: JSON.stringify(body), status }, {})
  const publish_url = 'https://example.invalid/post/123'
  assert.deepEqual(attempt({ publish_url }), { publish_url })
  for (const status of [0, 7]) {
    for (const body of [
      {},
      { error: 'denied' },
      { ok: false },
      { skipped: true },
      { dry_run: true },
      { status: 'failed' },
    ]) {
      assert.throws(() => attempt({ ...body, ...(Object.keys(body).length ? { publish_url } : {}) }, status))
    }
    for (const url of [
      'https://a:b@example.invalid/',
      'file:///tmp/game',
      publish_url + '?ticket=1',
      publish_url + '?access_key=a',
      publish_url + '?return=%3Ftoken%3D1',
      publish_url + '#signature=hi',
    ])
      assert.throws(() => attempt({ publish_url: url }, status))
  }
  assert.throws(() => attempt({ publish_url }, 4), { code: 'AUTH_REQUIRED' })
  const toy = await catalog('toy.create')
  assert.throws(() =>
    decodeWrite(toy, { status: 0, out: JSON.stringify({ preview_url: publish_url }) }, { maySubmit: true }),
  )
  assert.throws(() =>
    decodeWrite(
      toy,
      { status: 0, out: JSON.stringify({ id: 12, status: 'submitted', code: '500' }) },
      { maySubmit: true },
    ),
  )
})

test('CLI schema describes receipts apart from payloads and handles ambiguous write results conservatively', async () => {
  const m = await catalog('toutiao.ide.upload')
  const decode = (body) => decodeWrite(m, { status: 0, out: JSON.stringify(body) }, {})
  assert.equal(m.cli.receipt.path, 'receipt.state')
  assert.equal(m.cli.receipt.success, 'dispatched')
  assert.equal((await catalog('douyin.bridge.publish')).cli.receipt.success, 'handoff')
  assert.deepEqual(m.cli.receipt.failure, ['rejected', 'unknown'])
  assert.equal(m.output.properties.link.pattern, '^https://')
  const link = 'https://example.invalid/preview'
  assert.deepEqual(decode({ ok: true, data: { link, extra: 'private-fixture' } }), { link })
  for (const code of ['LOGIN_REQUIRED', 'AUTH_REQUIRED']) {
    assert.throws(() => decode({ code, link }), { code: 'AUTH_REQUIRED' })
    assert.throws(() => decode({ ok: true, data: { link, error: { code } } }), { code: 'AUTH_REQUIRED' })
  }
  for (const bad of [
    { code: 'FAILED', link },
    { status: 'failed', link },
    { errcode: 1, link },
    { link: 1 },
    { link: 'https:////invalid' },
    { link: 'http://example.invalid/' },
    { link: link + '?next=%3Faccess_token%3Dx' },
    { filePath: 'leftover.png' },
    { debugQrCodeSchema: 'not-an-upload' },
  ]) {
    assert.throws(() => decode({ data: bad }))
  }
  const toy = await catalog('bilibili.toy.update')
  const update = (id, status = 'pending') =>
    decodeWrite(toy, { status: 0, out: JSON.stringify({ id, status }) }, { maySubmit: true }, { id: '00123' })
  assert.equal(update('00123').id, '00123')
  assert.throws(() => update('123'), { code: 'OUTCOME_UNKNOWN' })
  assert.throws(() => update('00123', '  '), { code: 'OUTCOME_UNKNOWN' })
})

test('IDE flags can change without a new skill version, and drift must stop before upload', (t) => {
  const { script, marker, call, game } = offline(t)
  script(
    'douyinide',
    `
const args = process.argv.slice(2)
require('fs').appendFileSync(${JSON.stringify(marker)}, args.join(' ')+'\\n')
if(args[0]==='--help')console.log('Skills directory  v0.0.1\\n[project-action]\\n  upload\\n    上传代码 — 按项目路径上传，支持版本、更新说明和测试通道')
else if(args[1]==='-h')console.log('Usage: douyinide upload [options]\\nOptions:\\n  --changed <value>')
else throw Error('unexpected write')
`,
  )
  const result = call('toutiao.ide.upload', { path: game, 'app-version': '1.0.0', channel: 'test' }, [
    '--execute',
  ])
  assert.equal(result.code, 'SCHEMA_CHANGED')
  assert.equal(result.receipt.state, 'rejected')
  assert.equal(fs.readFileSync(marker, 'utf8'), '--help\nupload -h\n')
})

test('TapTap rejects wrong envelopes, missing handles, mismatched IDs and invalid package versions', async () => {
  const name = 'taptap.package-management.'
  const h5 = await catalog(name + 'create-h5-package-version')
  const mini = await catalog(name + 'submit-mini-app-package')
  const qr = await catalog(name + 'get-mini-app-artifact-preview-url')
  const upload = await catalog('taptap.cli.upload-h5-package')
  const review = await catalog('taptap.cli.submit-review')
  const input = { artifact_id: 3, package_version: '1.0.1', h5_package_id: 2 }
  const decode = (m, result) => decodeWrite(m, {
    status: 0, out: JSON.stringify({ ok: true, data: { status: 'completed', result } }),
  }, {}, input)
  const version = { package_id: 2, version_id: '9223372036854775807' }
  const artifact = { artifact_id: 3, package_id: 2, package_version: '1.0.1' }
  assert.deepEqual(decode(h5, version), version)
  assert.deepEqual(decode(mini, artifact), artifact)
  for (const [m, result] of [
    [h5, {}], [h5, { ...version, package_id: 4 }], [h5, { ...version, version_id: 0 }],
    [mini, {}], [mini, { ...artifact, package_version: '1.0.2' }], [mini, { ...artifact, artifact_id: 4 }],
    [qr, { artifact_id: 4, qrcode_uri: 'taptap://example' }], [qr, { artifact_id: 3, qrcode_uri: 'invalid' }],
    [qr, { artifact_id: 3, qrcode_uri: 'https://?missing' }],
    [upload, { h5VersionId: 3, h5PackageId: 2 }], [review, {}], [review, { status: 'reviewing' }],
    [review, { status: 'draft', version_id: 125 }], [review, { status: 'reviewing', version_id: '0' }],
  ]) assert.throws(() => decode(m, result), { code: 'OUTCOME_UNKNOWN' })
  const valid = { developer_id: 1, app_id: 2, task_id: 'test', artifact_id: 3 }
  for (const package_version of ['01.2.3', '1000.2.3', '1.00.0', '2.3.4.5'])
    assert.throws(() => prepareWrite(mini.name, { ...valid, package_version }), { code: 'INVALID_ARGUMENT' })
  assert.equal(prepareWrite(mini.name, { ...valid, package_version: '0.999.10' }).maySubmit, false)
})

test('TapTap checks the returned catalog against the native lookup, including legacy requests', async () => {
  const method = await catalog('taptap.package-management.create-h5-package-version')
  const current = { version: '1.0.128', nativeDigest: 'old' }
  const result = { package_id: 7, version_id: 8 }
  const decode = (catalog) => decodeWrite(method, {
    status: 0,
    out: JSON.stringify({ ok: true, meta: { catalog }, data: { status: 'completed', result } }),
  }, {}, { h5_package_id: 7 }, current)
  const meta = { source_version: current.version, digest: current.nativeDigest }
  assert.deepEqual(decode(meta), result)
  for (const drift of [{ ...meta, source_version: method.version }, { ...meta, digest: 'changed' }, null])
    assert.throws(() => decode(drift), { code: 'OUTCOME_UNKNOWN' })
})

test('single-operation CLI plans expose actual output requirements and pre-dispatch rejections', async (t) => {
  const { game, call } = offline(t)
  for (const [name, input, required] of [
    ['toutiao.ide.create-preview-qrcode', { path: game }, ['link']],
    ['toutiao.ide.upload', { path: game, channel: 'test', 'app-version': '1.0.1' }, ['link']],
    ['toutiao.ide.preview', { 'window-id': 'w' }, ['debugQrCodeSchema']],
    ['taptap.cli.upload-h5-package', { developer_id: 1, app_id: 2, file: 'missing.zip' }, ['h5PackageId', 'h5VersionId']],
    ['taptap.cli.upload-mini-app-package', { developer_id: 1, app_id: 2, file: 'missing.zip' },
      ['miniAppArtifactId', 'taskId', 'phase', 'parseStatus']],
  ]) {
    const m = await catalog(name)
    assert.deepEqual(m.output.required, required)
    assert.deepEqual(call(name, input, ['--dry-run']).requiredOutput, required)
    if (m.input.properties.path) assert.equal(m.input.properties.path.absolutePath, true)
  }
  for (const name of ['bilibili.toy.create', 'bilibili.toy.update']) {
    const m = await catalog(name)
    const input = name.endsWith('update') ? { id: '10', path: './dist' } : { path: './dist' }
    assert.deepEqual(m.output.anyOf.map((s) => s.required), [['preview_url'], ['id', 'status']])
    for (const yes of [false, undefined, true]) {
      const plan = call(name, { ...input, yes }, ['--dry-run'])
      assert.deepEqual(plan.requiredOutput, yes ? ['id', 'status'] : ['preview_url'])
    }
    const denied = call(name, { ...input, yes: true }, ['--execute'])
    assert.equal(denied.code, 'CONFIRM_SUBMIT_REQUIRED')
    assert.equal(denied.receipt.state, 'rejected')
    assert.equal(denied.receipt.contractSha256, m.contractSha256)
  }
  for (const input of [{}, { path: 'relative' }]) {
    const out = call('toutiao.ide.create-preview-qrcode', input, ['--dry-run'])
    assert.equal(out.code, 'INVALID_ARGUMENT')
    assert.equal(out.receipt.state, 'rejected')
  }
})

test('explicit bridge pack destinations are checked on disk even with native ok=true', async (t) => {
  const { archive, hash } = await import('../lib/core.mjs')
  const { version, methods } = snapshot('douyin')
  const { script, game, dir, call } = offline(t)
  const commands = methods.filter((m) => ['pack', 'pack-pc'].includes(m.path[0])).map((m) => ({
    path: m.path, help: m.description, writes: false,
    args: [{ name: 'dir', optional: true, help: m.input.properties.dir.description }],
    flags: Object.keys(m.binding.flags).map((name) => {
      const r = m.input.properties[name]
      return { name: '--' + name, type: r.type === 'boolean' ? 'bool' : r.type, choices: r.enum, default: r.default, help: r.description }
    }),
  }))
  const zip = archive(new Map([['index.html', 'ok']]))
  script('douyin-interact-bridge-cli', `
    const fs = require('node:fs'), argv = process.argv.slice(2)
    if (argv[0] === '--help-json') console.log(JSON.stringify(${JSON.stringify({version, commands})}))
    else {
      const out = argv[argv.indexOf('--out')+1]
      if (out.endsWith('empty.zip')) fs.writeFileSync(out, '')
      if (out.endsWith('wrong.zip')) fs.writeFileSync(out, 'wrong')
      if (out.endsWith('link.zip')) fs.symlinkSync(__filename, out)
      if (out.endsWith('ok.zip')) fs.writeFileSync(out, Buffer.from('${zip.toString('base64')}', 'base64'))
      console.log(JSON.stringify({ok:true, artifact: 'untrusted'}))
    }
  `)
  for (const action of ['pack', 'pack-pc']) {
    const name = 'douyin.bridge.' + action
    const input = (kind) => ({ dir: game, out: path.join(dir, action + '-' + kind + '.zip') })
    assert.deepEqual(call(name, { dir: game }, ['--dry-run']).requiredOutput, [])
    assert.deepEqual(call(name, input('ok'), ['--dry-run']).requiredOutput, ['artifact'])
    for (const kind of ['missing', 'empty', 'link', 'wrong']) {
      const out = call(name, input(kind), ['--execute'])
      assert.equal(out.code, 'OUTCOME_UNKNOWN', JSON.stringify(out))
      assert.equal(out.receipt.state, 'unknown')
      assert.equal(out.receipt.automaticRetry, false)
    }
    const done = call(name, input('ok'), ['--execute'])
    assert.deepEqual(done.data, { artifact: { bytes: zip.length, sha256: hash(zip) } })
    assert.equal(done.receipt.state, 'dispatched')
    assert.equal(call(name, input('ok'), ['--execute']).receipt.state, 'rejected')
  }
})
