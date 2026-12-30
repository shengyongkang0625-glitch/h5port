import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { catalog, invoke } from '../lib/api.mjs'
import { versionQuery } from '../lib/dynamic/alipay-read.mjs'

const prefix = 'alipay.minidev.'
const latest = prefix + 'app.get-uploaded-version'
const appId = '202612345678901234567890'
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alipay-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('支付宝仅发现可核实的小游戏命令，安装和调试不执行，上传、预览和切换体验版需确认', async () => {
  const list = await catalog('alipay.minidev')
  assert.equal(list.providers[0].version, '2.2.5')
  assert.deepEqual(
    list.items.filter((item) => item.callable).map((item) => item.name),
    [prefix + 'build', latest, prefix + 'preview', prefix + 'upload', prefix + 'app.set-experience'],
  )
  for (const name of ['setup-build', 'remote-debug']) {
    await assert.rejects(invoke(prefix + name, { dryRun: true }), { code: 'WRITE_DISABLED' })
    await assert.rejects(invoke(prefix + name), { code: 'WRITE_DISABLED' })
  }
  await assert.rejects(invoke(prefix + 'app.get-uploaded-version-list'), { code: 'UNSUPPORTED_ACTION' })
})

test('支付宝读取使用工程绑定或完整 AppID，拒绝切换端、身份或命令', async (t) => {
  const root = temporary(t)
  fs.writeFileSync(
    path.join(root, 'lightfold.json'),
    JSON.stringify({
      id: 'test',
      version: '1.0.0',
      name: 'test',
      source: 'web',
      orientation: 'portrait',
      channels: { alipay: { appId } },
    }),
  )
  const direct = await invoke(latest, { input: { appId }, dryRun: true })
  const bound = await invoke(latest, { root, dryRun: true })
  assert.deepEqual(direct.argv, [
    'app',
    'get-uploaded-version',
    '--app-id',
    appId,
    '--client-type',
    'alipay',
    '--machine-output',
  ])
  assert.deepEqual(bound.argv, direct.argv)
  assert.equal(bound.executed, false)
  assert.equal(fs.existsSync(path.join(root, '.lightfold')), false)
  await assert.rejects(invoke(latest, { input: { appId }, root }), { code: 'TARGET_CONFLICT' })
  for (const override of [
    { clientType: 'ampe' },
    { identityKeyPath: 'key' },
    { action: 'login' },
    { version: '1.0.0' },
  ])
    await assert.rejects(invoke(latest, { input: { appId, ...override } }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(invoke(latest, { input: { appId: '--game' } }), { code: 'INVALID_TARGET' })
})

test('小游戏编译使用隔离副本，不接受自定义输出目录、链接、工程钩子或开发依赖', async (t) => {
  const root = temporary(t)
  const name = prefix + 'build'
  const dryRun = true
  const check = () => invoke(name, { root, dryRun })
  await assert.rejects(check(), { code: 'INVALID_PROJECT' })
  fs.writeFileSync(path.join(root, 'game.js'), 'throw Error("never executed")')
  fs.writeFileSync(path.join(root, 'game.json'), '{}')
  const preview = await check()
  assert.equal(preview.offline && preview.copy, true)
  assert.equal(preview.executed, false)
  assert.doesNotMatch(JSON.stringify(preview), /never executed|alipay-test-/)
  await assert.rejects(invoke(name, { root, input: { output: '../' } }), { code: 'INVALID_ARGUMENT' })
  for (const file of ['mini.project.json', 'project.config.json', 'package.json']) {
    fs.writeFileSync(path.join(root, file), '{"scripts":{"beforeCompile":"ignore"}}')
    await assert.rejects(check(), { code: 'INVALID_PROJECT' })
    fs.unlinkSync(path.join(root, file))
  }
  fs.symlinkSync('game.js', path.join(root, 'link.js'))
  await assert.rejects(check(), { code: 'INVALID_PROJECT' })
})

test('版本请求只允许本游戏固定 GET，拒绝其他应用、登录、日志、重定向和额外参数', () => {
  const location =
    '/cli/miniapp/appUploadDetail.json?appId=' +
    appId +
    '&clientId=com.alipay.alipaywallet&clientType=alipay&toolId=test&toolType=CLI'
  const request = { method: 'GET', host: 'ideservice.alipay.com', path: location }
  assert.equal(versionQuery(request, appId), true)
  assert.equal(versionQuery(request, '2026000000000000'), false)
  for (const override of [
    { method: 'POST' },
    { host: 'mdap.alipay.com' },
    { port: 80 },
    { path: '/login' },
    { path: location + '&appId=' + appId },
    { path: location.replace('appUploadDetail', 'uploadCode') },
    { path: location.replace('clientType=alipay', 'clientType=ampe') },
  ])
    assert.equal(versionQuery({ ...request, ...override }, appId), false)
})

test('安装目录验证只读检查包与入口，拒绝伪装为相同版本的可执行文件', async (t) => {
  const dir = temporary(t)
  const old = process.env.PATH
  t.after(() => {
    process.env.PATH = old
  })
  const pkg = path.join(dir, 'node_modules', 'minidev')
  const entry = path.join(pkg, 'bin', 'minidev.js')
  fs.mkdirSync(path.dirname(entry), { recursive: true })
  fs.writeFileSync(entry, '#!/bin/sh\ntouch ' + path.join(dir, 'called'), { mode: 0o700 })
  fs.symlinkSync(entry, path.join(dir, 'minidev'))
  process.env.PATH = dir
  for (const [version, code] of [
    ['2.2.4', 'VERSION_MISMATCH'],
    ['2.2.5', 'SCHEMA_CHANGED'],
  ]) {
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'minidev', version }))
    await assert.rejects(catalog('alipay.minidev', { installed: true }), { code })
    await assert.rejects(invoke(latest, { input: { appId } }), { code })
  }
  assert.equal(fs.existsSync(path.join(dir, 'called')), false)
})

test('minidev binds the project bytes and explicit target and keeps preview links outside the game', async t => {
  const dir = temporary(t)
  const project = path.join(dir, 'game')
  fs.mkdirSync(project)
  const file = name => path.join(project, name)
  const descriptor = id => fs.writeFileSync(file('project.config.json'), JSON.stringify({ appid: id, compileType: 'game' }))
  descriptor(appId)
  fs.writeFileSync(file('game.json'), '{}')
  fs.writeFileSync(file('game.js'), 'console.log(1)')
  const upload = { appId, project, version: '1.2.3' }
  const preview = { appId, project, resultFile: path.join(dir, 'preview.json') }
  const plan = (name, input) => invoke(prefix + name, { input, dryRun: true })
  const first = await plan('upload', upload)
  assert.ok(first.maySubmit && (await plan('preview', preview)).maySubmit)
  assert.ok(!fs.existsSync(preview.resultFile))
  fs.writeFileSync(file('game.js'), 'console.log(2)')
  assert.notEqual((await plan('upload', upload)).planSha256, first.planSha256)
  const invalid = { code: 'INVALID_ARGUMENT' }
  await assert.rejects(plan('preview', { ...preview, resultFile: file('inside.json') }), invalid)
  for (const extra of [{ deleteVersion: '1.0.0' }, { experience: true }, { version: '00.00.00' }])
    await assert.rejects(plan('upload', { ...upload, ...extra }), invalid)
  descriptor('1111222233334444')
  await assert.rejects(plan('upload', upload), invalid)
})

test('minidev requires an exact upload result or a trusted preview link', async () => {
  const { transferResult } = await import('../lib/dynamic/alipay.mjs')
  const version = '1.0.1', qrcodeUrl = 'https://qr.alipay.com/example'
  assert.deepEqual(transferResult({ version }, { version }), { version })
  assert.deepEqual(transferResult({ version, qrcodeUrl }, {}), { version, qrcodeUrl })
  for (const fields of [{ ok: false }, { status: 'failed' }, { errorCode: 'rejected' },
    { appId: 'different' }, { version: '2.0.0' }, { qrcodeUrl }])
    assert.throws(() => transferResult({ version, ...fields }, { appId, version }), { code: 'OUTCOME_UNKNOWN' })
  assert.throws(() => transferResult({ version, qrcodeUrl: 'https://alipay.com.example.org/c' }, {}))
})
