import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalog, invoke } from '../lib/api.mjs'
import { invokeFromCli } from '../lib/dynamic/invoke.mjs'
import { experienceGate } from '../lib/dynamic/alipay-experience.mjs'
import { alipayWrite } from '../lib/dynamic/alipay.mjs'

const name = 'alipay.minidev.app.set-experience'
const appId = '2026000000000000',
  version = '1.2.3'
const input = { appId, version }
const host = 'ideservice.alipay.com'
const post = { host, method: 'POST', path: '/cli/miniapp/setExp.json' }
const fields = {
  appId,
  clientId: 'com.alipay.alipaywallet',
  clientType: 'alipay',
  version,
  toolId: 'fake',
  toolType: 'CLI',
}
const poll = { host, method: 'GET', path: '/cli/miniapp/setExpQuery.json?' + new URLSearchParams(fields) }
const type = 'multipart/form-data; boundary=abcdefghijklmnop'
const body =
  Object.entries(fields)
    .map(
      ([key, value]) =>
        '--abcdefghijklmnop\r\nContent-Disposition: form-data; name="' + key + '"\r\n\r\n' + value + '\r\n',
    )
    .join('') + '--abcdefghijklmnop--\r\n'
const ok = '{"stat":"ok"}'
const reply = (packageStatus, expPackageVersion) =>
  JSON.stringify({ stat: 'ok', data: { packageStatus, expPackageVersion } })

test('设置体验版需要匹配的计划、单独授权和固定支付宝端参数', async () => {
  const spec = await catalog(name)
  assert.equal(spec.added, '0.40')
  assert.deepEqual(Object.keys(spec.output.properties), ['version'])
  assert.equal(alipayWrite({ ...spec, version: '2.2.6' }), undefined)
  const plan = await invoke(name, { input, dryRun: true })
  assert.equal(plan.maySubmit, true)
  assert.equal(plan.executed, false)
  await assert.rejects(invokeFromCli(name, { input, execute: true }, false, plan.planSha256), {
    code: 'CONFIRM_SUBMIT_REQUIRED',
  })
  await assert.rejects(
    invokeFromCli(name, { input: { ...input, version: '2.0.0' }, execute: true }, true, plan.planSha256),
    { code: 'CONFIRM_WRITE_REQUIRED' },
  )
  for (const override of [
    { appId: 'bad' },
    { version: '--help' },
    { clientType: 'ampe' },
    { identityKeyPath: 'fake' },
  ])
    await assert.rejects(invoke(name, { input: { ...input, ...override }, dryRun: true }), {
      code: 'INVALID_ARGUMENT',
    })
})

test('固定体验版提交体，提交成功前禁轮询，禁止重发和更换查询目标', () => {
  const gate = experienceGate(appId, version)
  for (const request of [
    poll,
    { ...post, port: 8080 },
    { ...post, path: '/auth/refresh' },
    { ...post, host: 'example.invalid' },
  ])
    assert.throws(() => gate.start(request))
  gate.start(post)
  assert.throws(() => gate.start(post))
  for (const bad of [body.replace(version, '1.2.4'), body.replace(appId, '2026000000000001'), body + 'extra'])
    assert.throws(() => gate.body(type, bad))
  gate.body(type, body)
  assert.throws(() => gate.start(poll))
  assert.throws(() => gate.accept(302, ok))
  assert.throws(() => gate.accept(200, '{"stat":"fail"}'))
  gate.accept(200, ok)
  assert.throws(() => gate.start(post))
  for (const path of [
    poll.path.replace(version, '2.0.0'),
    poll.path.replace('fake', 'other'),
    poll.path + '&appId=' + appId,
  ])
    assert.throws(() => gate.start({ ...poll, path }))
  for (let i = 0; i < 8; i++) {
    gate.start(poll)
    gate.accept(200, reply('packaging'))
  }
  assert.throws(() => gate.start(poll))
  assert.equal(gate.done(), false)
})

test('体验版只认可同版本成功回执', () => {
  for (const value of [undefined, '1.2.4', version]) {
    const gate = experienceGate(appId, version)
    gate.start(post)
    gate.body(type, body)
    gate.accept(200, ok)
    gate.start(poll)
    const finish = () => gate.accept(200, reply('success', value))
    if (value === version) finish()
    else assert.throws(finish)
    assert.equal(gate.done(), value === version)
  }
})
