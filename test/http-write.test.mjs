import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PNG } from 'pngjs'
import { catalog, invoke } from '../lib/api.mjs'
import { invokeFromCli } from '../lib/dynamic/invoke.mjs'
import { httpWrite } from '../lib/dynamic/http-write.mjs'

const wx = 'wx' + '0123456789abcdef'
const tt = 'tt' + '0123456789abcdef'
const secret = 'offline-fixture-token'
const text = { openid: 'private_player', content: 'private_content', version: 2, scene: 1 }
const template = [{ name: 'member_count', value: '1' }, { name: 'room_limit', value: '3' }]
const state = { activity_id: 'A001', target_state: 0 }
const expires = { expire_type: 1, expire_interval: 1 }
const match = { match_id: 'match-1' }
const report = { report_action: 'sendSmsTask', env_id: 'env', activity_id: 'a', task_id: 'task', phone_count: '3' }
const plan = (name, input) => invoke(name, { input, dryRun: true })
const image = PNG.sync.write(new PNG({ width: 280, height: 280 }))
const examples = {
  'wechat.api.wxa-sec-check.game-msg-sec-check': [text, { trace_id: 'trace', result: { suggest: 'risky', label: 10001, replaced_content: text.content } }],
  'wechat.api.updatable-message.create-activity-id': [{}, { activity_id: 'A001', expiration_time: 1790000000 }],
  'wechat.api.updatable-message.set-updatable-msg': [{ ...state, template_info: { parameter_list: template } }],
  'wechat.api.qr-code.get-qr-code': [{ path: '?room=1', width: 280 }, image],
  'wechat.api.qr-code.create-qr-code': [{ path: 'index' }, image],
  'wechat.api.qr-code.get-unlimited-qr-code': [{ scene: 'a=1' }, image],
  'wechat.api.url-scheme.generate-scheme': [{ ...expires, is_expire: true }, { openlink: 'weixin://dl/business/?t=private_link' }],
  'wechat.api.url-link.generate-url-link': [expires, { url_link: 'https://wxaurl.cn/private_link' }],
  'wechat.api.cloudbase.cloudbase-report-api': [report],
  'wechat.api.gamematch.create-match-rule': [{ team_count: 2, team_member_count: 1 }, match],
  'wechat.api.gamematch.delete-match-rule': [match],
  'wechat.api.gamematch.set-match-id-open-state': [{ ...match, open_state: 1 }],
  'toutiao.api.share.create-activity-id': [{}, { activity_id: 'A001', expire_time: 1790000000 }],
  'toutiao.api.share.update-dynamic-message': [{ ...state, target_state: 1, query: 'room=1', version_type: 'current' }],
  'toutiao.api.url-link.generate': [{ app_name: 'douyin', query: '{}' }, { url_link: 'https://l.douyin.com/private_link' }],
  'toutiao.api.schema.generate': [{ no_expire: true }, { schema: 'sslocal://microgame?app_id=' + tt + '&uniq_id=private_link' }],
}

function fixture(t, handler) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-http-'))
  const old = process.env
  process.env = { LIGHTFOLD_WX_APP_ID: wx, LIGHTFOLD_WX_TOKEN: secret, LIGHTFOLD_TT_APP_ID: tt, LIGHTFOLD_TT_TOKEN: secret }
  t.after(() => {
    process.env = old
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const fetch = t.mock.method(globalThis, 'fetch', handler)
  return { dir, fetch }
}

test('Server writes use a single fixed request, verified receipt and private output', async (t) => {
  let result
  const { dir, fetch } = fixture(t, () => result)
  for (const [name, [body, reply = {}]] of Object.entries(examples)) {
    const spec = await catalog(name)
    const wechat = name.startsWith('wechat')
    assert.equal(spec.transport, 'http', name)
    assert.equal(spec.added, '0.40')
    assert.equal(httpWrite({ ...spec, http: { ...spec.http, path: '//invalid.example' } }), undefined)
    const input = { appId: wechat ? wx : tt, ...body }
    if (spec.fileOutput) input.resultFile = path.join(dir, name + spec.fileOutput.extension)
    const before = fetch.mock.callCount()
    const dry = await plan(name, input)
    assert.equal(dry.receipt.state, 'planned')
    assert.deepEqual(dry.request.http, spec.http)
    assert.equal(fetch.mock.callCount(), before)
    const send = (submit, digest) => invokeFromCli(name, { input, execute: true }, submit, digest)
    await assert.rejects(send(false, 'wrong'), { code: 'CONFIRM_WRITE_REQUIRED' })
    if (dry.maySubmit) await assert.rejects(send(false, dry.planSha256), { code: 'CONFIRM_SUBMIT_REQUIRED' })
    assert.equal(fetch.mock.callCount(), before)
    result = reply === image ? new Response(image, { headers: { 'content-type': 'image/png' } })
      : Response.json(wechat ? { errcode: 0, ...reply } : { err_no: 0, log_id: 'log1', err_msg: '', data: reply })
    const sent = await send(dry.maySubmit, dry.planSha256)
    assert.equal(fetch.mock.callCount(), before + 1)
    const [target, options] = fetch.mock.calls[before].arguments
    const url = new URL(target)
    assert.equal(url.origin, wechat ? 'https://api.weixin.qq.com' : 'https://minigame.zijieapi.com')
    assert.equal(url.pathname, spec.http.path)
    assert.equal(url.search, wechat ? '?access_token=' + secret : '')
    assert.equal(options.headers['access-token'], wechat ? undefined : secret)
    assert.equal(options.method, spec.http.method)
    assert.equal(options.redirect, 'error')
    assert.deepEqual(options.body && JSON.parse(options.body), spec.http.method === 'GET' ? undefined : body)
    assert.equal(sent.receipt.state, 'dispatched')
    assert.doesNotMatch(JSON.stringify([dry, sent]), /offline-fixture-token|private_|sslocal:|weixin:/)
    if (input.resultFile) {
      assert.deepEqual(sent.data, {})
      const bytes = fs.readFileSync(input.resultFile)
      if (process.platform !== 'win32') assert.equal(fs.statSync(input.resultFile).mode & 0o777, 0o600)
      if (reply === image) assert.deepEqual(bytes, image)
      else assert.deepEqual(JSON.parse(bytes), reply)
      await assert.rejects(plan(name, input), { code: 'INVALID_ARGUMENT' })
    } else if (body === text) assert.deepEqual(sent.data, { trace_id: 'trace', suggest: 'risky', label: 10001 })
    else assert.deepEqual(sent.data, reply)
  }
})

test('Unreviewed routes, invalid combinations, missing secrets and altered plans never dispatch', async (t) => {
  const { dir, fetch } = fixture(t, () => { throw Error('unexpected') })
  for (const key of ['gamematch.update-match-rule', 'lock-step.create-game-room', 'wxa-sec-check.media-check', 'wxa-sec-check.media-check-async'])
    await assert.rejects(plan('wechat.api.' + key, {}), { code: 'WRITE_DISABLED' })
  const resultFile = path.join(dir, 'out.json')
  for (const [key, args] of [
    ['qr-code.get-qr-code', { path: 'https://invalid.example', resultFile: path.join(dir, 'a.img') }],
    ['qr-code.get-qr-code', { path: '?scancode_time=3', resultFile: path.join(dir, 'a.img') }],
    ['url-link.generate-url-link', { ...expires, expire_time: 1, resultFile }],
    ['gamematch.create-match-rule', { team_count: 2, team_member_count: 1, need_room_service_info: 1 }],
    ['updatable-message.set-updatable-msg', { ...state, template_info: { parameter_list: [template[0], template[0]] } }],
    ['cloudbase.cloudbase-report-api', { ...report, session_id: 's' }],
    ['updatable-message.create-activity-id', { access_token: 'forbidden' }],
    ['wxa-sec-check.game-msg-sec-check', { ...text, url: 'https://invalid.example' }],
  ]) await assert.rejects(plan('wechat.api.' + key, { appId: wx, ...args }), { code: 'INVALID_ARGUMENT' })
  const name = 'toutiao.api.schema.generate'
  const input = { appId: tt, no_expire: true, resultFile }
  await assert.rejects(plan(name, { ...input, query: '[]' }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(plan(name, { ...input, no_expire: false }), { code: 'INVALID_ARGUMENT' })
  const dry = await plan(name, input)
  const send = () => invokeFromCli(name, { input, execute: true }, false, dry.planSha256)
  input.query = '{}'
  await assert.rejects(send(), { code: 'CONFIRM_WRITE_REQUIRED' })
  delete input.query
  process.env.LIGHTFOLD_TT_APP_ID = 'ttMismatched123'
  await assert.rejects(send(), (err) => err.receipt.state === 'rejected')
  process.env.LIGHTFOLD_TT_APP_ID = tt
  delete process.env.LIGHTFOLD_TT_TOKEN
  await assert.rejects(send(), { code: 'AUTH_REQUIRED' })
  assert.equal(fetch.mock.callCount(), 0)
})

test('Ambiguous receipts remain unknown without retry or saved output', async (t) => {
  let response
  const { dir, fetch } = fixture(t, () => response)
  for (const [name, reply] of [
    ['wechat.api.qr-code.get-qr-code', Response.json({ errcode: 40001 })],
    ['wechat.api.qr-code.get-qr-code', new Response(image.subarray(0, 50), { headers: { 'content-type': 'image/png' } })],
    ['wechat.api.qr-code.get-qr-code', new Response(PNG.sync.write(new PNG({ width: 300, height: 280 })), { headers: { 'content-type': 'image/png' } })],
    ['wechat.api.updatable-message.create-activity-id', Response.json({ errcode: 0 })],
    ['wechat.api.gamematch.delete-match-rule', Response.json({ errcode: 0, match_id: 'other' })],
    ['wechat.api.gamematch.delete-match-rule', Response.json({ errcode: 0, appid: 'another' })],
    ['wechat.api.gamematch.delete-match-rule', Response.json({ errcode: 0, extra: secret })],
    ['wechat.api.gamematch.delete-match-rule', Response.json({ errcode: 0, data: { code: 1 } })],
    ['wechat.api.url-link.generate-url-link', Response.json({ errcode: 0, url_link: 'https://wxaurl.cn.attacker.example/leak' })],
    ['toutiao.api.schema.generate', Response.json({ err_no: 0, log_id: 'id', err_msg: '', data: { schema: 'sslocal://microgame?app_id=ttother' } })],
  ]) {
    response = reply
    const spec = await catalog(name)
    const input = { appId: name.startsWith('wechat') ? wx : tt, ...examples[name][0] }
    if (spec.fileOutput) input.resultFile = path.join(dir, 'out' + spec.fileOutput.extension)
    const dry = await plan(name, input)
    const before = fetch.mock.callCount()
    await assert.rejects(invokeFromCli(name, { input, execute: true }, dry.maySubmit, dry.planSha256),
      (err) => err.code === 'OUTCOME_UNKNOWN' && err.receipt.state === 'unknown')
    assert.equal(fetch.mock.callCount(), before + 1)
    if (input.resultFile) assert.equal(fs.existsSync(input.resultFile), false)
  }
})
