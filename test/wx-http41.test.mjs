import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { catalog, invoke } from '../lib/api.mjs'
import { invokeFromCli } from '../lib/dynamic/invoke.mjs'

const appId = 'wx' + '0123456789abcdef'
const token = 'private_offline_fixture'
const sync = 'wechat.api.wxa-sec-check.media-check'
const asyncCheck = sync + '-async'
const create = 'wechat.api.lock-step.create-game-room'
const image = { openid: 'private_player', scene: 5, version: 2, media_type: 2, media_url: 'https://cdn.example/private_file.webp' }
const audio = { ...image, scene: 4, media_type: 1, media_url: 'https://cdn.example/private_sound.wav' }
const room = { open_id_list: [image.openid, 'private_other'], game_tick: 33, udp_reliability_strategy: 3, start_percent: 50 }
const trace_id = 'unique-trace'
const access_info = 'private_access'
const result = { suggest: 'pass', label: 100 }
const plan = (name, input) => invoke(name, { input, dryRun: true })
const send = (name, input, digest, confirm = true) => invokeFromCli(name, { input, execute: true }, confirm, digest)
const invalid = { code: 'INVALID_ARGUMENT' }

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-wx-'))
  const env = process.env
  process.env = { LIGHTFOLD_WX_APP_ID: appId, LIGHTFOLD_WX_TOKEN: token }
  t.after(() => {
    process.env = env
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const state = { resultFile: path.join(dir, 'private_room.json') }
  state.fetch = t.mock.method(globalThis, 'fetch', () => Response.json({ errcode: 0, ...state.reply }))
  return state
}

test('WeChat media and room requests bind explicit targets, separate consent and project only approved results', async t => {
  const state = fixture(t)
  const { fetch, resultFile } = state
  for (const [name, endpoint, body, reply, expected] of [
    [sync, '/wxa/game/content_spam/media_check_sync', image, { trace_id, result }, { trace_id, ...result }],
    [asyncCheck, '/wxa/media_check_async', audio, { trace_id }, { trace_id }],
    [create, '/wxa/createwxagameroom', room, { data: { access_info, extra: 'private_extra' } }, {}],
  ]) {
    const spec = await catalog(name)
    assert.equal(spec.added, '0.41')
    const input = { appId, ...body, ...(name === create && { resultFile }) }
    if (name === create && process.platform === 'win32') {
      await assert.rejects(plan(name, input), invalid)
      continue
    }
    const before = fetch.mock.callCount()
    const dry = await plan(name, input)
    assert.equal(dry.maySubmit, true)
    assert.equal(dry.request.confirmation.flag, '--confirm-submit')
    await assert.rejects(send(name, input, dry.planSha256, false), { code: 'CONFIRM_SUBMIT_REQUIRED' })
    const change = name === create ? { open_id_list: ['different'] } : { openid: 'different' }
    await assert.rejects(send(name, { ...input, ...change }, dry.planSha256), { code: 'CONFIRM_WRITE_REQUIRED' })
    assert.equal(fetch.mock.callCount(), before)
    state.reply = { ...reply, detail: [{ text: 'private_detail' }] }
    const sent = await send(name, input, dry.planSha256)
    assert.equal(fetch.mock.callCount(), before + 1)
    const [url, options] = fetch.mock.calls[before].arguments
    assert.equal(url, 'https://api.weixin.qq.com' + endpoint + '?access_token=' + token)
    assert.equal(options.method, 'POST')
    assert.deepEqual(JSON.parse(options.body), body)
    assert.deepEqual(sent.data, expected)
    assert.doesNotMatch(JSON.stringify([sent, dry]), /private_/)
    if (name === create) {
      assert.deepEqual(JSON.parse(fs.readFileSync(resultFile)), { access_info })
      assert.equal(fs.statSync(resultFile).mode & 0o777, 0o600)
      await assert.rejects(plan(name, input), invalid)
    }
  }
})

test('Reject malformed media addresses, wrong formats and invalid room members before dispatch', async t => {
  const { resultFile, fetch } = fixture(t)
  for (const media_url of ['http://cdn.example/a.png', 'https://127.0.0.1/a.png', 'https://cdn.local/a.png',
    Object.assign(new URL('https://cdn.example/a.png'), { username: 'u', password: 'p' }).href, 'https://cdn.example/a.png?token=x', 'https://cdn.example/a.png#x',
    'https://cdn.example/../a.png', 'https://cdn.example/a.mp3'])
    await assert.rejects(plan(sync, { appId, ...image, media_url }), invalid)
  for (const input of [{ ...audio, scene: 5 }, { ...image, scene: 1 }, { ...audio, version: 1 }, { ...audio, media_type: 2 }])
    await assert.rejects(plan(asyncCheck, { appId, ...input }), invalid)
  for (const extra of [{ open_id_list: [] }, { open_id_list: ['a', 'a'] }, { need_user_info: true },
    { game_tick: 32 }, { room_ext_info: '中'.repeat(11) }, { game_last_time: 3601 }])
    await assert.rejects(plan(create, { appId, ...room, resultFile, ...extra }), invalid)
  await assert.rejects(plan(create, { appId, ...room }), invalid)
  fs.chmodSync(path.dirname(resultFile), 0o755)
  await assert.rejects(plan(create, { appId, ...room, resultFile }), invalid)
  assert.equal(fetch.mock.callCount(), 0)
})

test('Missing, reflected or contradictory receipts remain unknown without retry or credential file', async t => {
  const state = fixture(t)
  const { fetch, resultFile } = state
  for (const [name, reply] of [
    [sync, { trace_id }], [sync, { trace_id, result: { suggest: 'pass', label: 0 } }],
    [sync, { trace_id, result, media_url: 'https://cdn.example/other.png' }],
    [asyncCheck, {}], [asyncCheck, { trace_id: audio.openid }], [asyncCheck, { trace_id: token }],
    [create, { data: { access_info: '' } }], [create, { data: { access_info: token } }],
    [create, { data: { access_info, open_id_list: ['other'] } }],
  ]) {
    if (name === create && process.platform === 'win32') continue
    const input = { appId, ...(name === create ? { ...room, resultFile } : name === sync ? image : audio) }
    state.reply = reply
    const dry = await plan(name, input)
    const before = fetch.mock.callCount()
    await assert.rejects(send(name, input, dry.planSha256), { code: 'OUTCOME_UNKNOWN' })
    assert.equal(fetch.mock.callCount(), before + 1)
    assert.equal(fs.existsSync(resultFile), false)
  }
})
