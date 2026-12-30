import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalog, invoke } from '../lib/api.mjs'
import { snapshot } from '../lib/dynamic/catalog.mjs'
import { otherWrite } from '../lib/dynamic/other-write.mjs'
import { writeFetch } from '../lib/dynamic/leyuan-write-fetch.mjs'

const invalid = { code: 'INVALID_ARGUMENT' }
const dry = (name, input) => invoke(name, { dryRun: true, input })
const source = snapshot('bilibili')
const toy = (key, version = source.version) => otherWrite({
  ...source.methods.find((m) => m.path.join('.') === key), tool: 'toy', name: 'bilibili.toy.' + key, version,
})
const storage = { 'storage-id': 's_1' }
const grant = { ...storage, uid: ['11', '22'] }
const bind = { video: 'BV1xx411c7QG', toy: '9223372036854775807' }
const unbind = { video: '42', toy: 123 }
const sdk = '233.game.sdk-switches.set'
const gameCode = 'game_a'
const materialId = 'a10'

test('Toy maps reviewed native positions and flags only, including variadic UIDs and int64 IDs', async () => {
  const cases = [
    ['video.bind', bind, [bind.video, '--toy', bind.toy], { toy_id: bind.toy, bvid: bind.video }],
    ['video.unbind', unbind, ['42', '--toy', '123'], { toy_id: 123, aid: 42, unbound: true }],
    ['shared-storage.create', { name: '新存档' }, ['新存档'], { storage_id: 's_1' }],
    ['shared-storage.delete', storage, ['s_1', '--yes'], { storage_id: 's_1', deleted: true }],
    ['shared-storage.grant', grant, ['s_1', '11', '22'], { granted: [11, 22] }],
    ['shared-storage.revoke', { ...storage, uid: '11' }, ['s_1', '11'], { storage_id: 's_1', uid: 11, revoked: true }],
  ]
  for (const [key, args, positions, result] of cases) {
    const binding = toy(key)
    assert.deepEqual(binding.argv(args), [...key.split('.'), ...positions, '--json'])
    assert.ok(binding.verify(result, args))
    assert.equal(binding.verify({}, args), false)
    assert.equal(toy(key, 'v0.9.3'), undefined)
    const name = 'toy.' + key
    assert.equal((await catalog(name)).requiresWriteConfirmation, true)
    assert.equal((await dry(name, args)).receipt.state, 'planned')
    await assert.rejects(invoke(name, { input: args }), { code: 'EXECUTE_REQUIRED' })
    for (const extra of ['yes', 'file', 'token', 'json', 'path'])
      assert.throws(() => binding.argv({ ...args, [extra]: true }), invalid)
  }
  for (const key of ['token.create', 'token.revoke']) {
    assert.equal(toy(key), undefined)
    await assert.rejects(dry('toy.' + key, {}), { code: 'WRITE_DISABLED' })
  }
})

test('Toy rejects implicit targets, flags, duplicate UIDs, overflow, partial grants and wrong receipts', () => {
  for (const input of [{ video: '42' }, { ...bind, toy: 0 }, { ...bind, video: '--help' },
    { ...bind, video: '9223372036854775808' }, { ...bind, toy: '9223372036854775808' }])
    assert.throws(() => toy('video.bind').argv(input), invalid)
  for (const name of [' ', '--help', '../file', '@file', 'Bearer secret', 'a\nb', 'A/B', 'a\tb', '尾空格 '])
    assert.throws(() => toy('shared-storage.create').argv({ name }), invalid)
  const permit = toy('shared-storage.grant')
  for (const uid of [[], ['1', '1'], ['0'], ['--yes'], ['+1'], ['9223372036854775808'],
    Array.from({ length: 21 }, (_, i) => String(i + 1))])
    assert.throws(() => permit.argv({ ...storage, uid }), invalid)
  for (const raw of [{ granted: [11, 22], failed: [{ uid: 22 }] }, { granted: [11] },
    { granted: [11, 11] }, { storage_id: 'other', granted: [11, 22] }])
    assert.equal(permit.verify(raw, grant), false)
  assert.ok(permit.verify({ granted: [{ uid: 22 }, { uid: '11' }] }, grant))
  assert.equal(toy('video.bind').verify({ toy_id: 12, bvid: bind.video }, bind), false)
})

test('233 plans bind explicit game and all patch fields, without files, implicit state or credentials', async () => {
  const args = { gameCode, animationEnabled: false, message: '' }
  const plan = await dry(sdk, args)
  assert.equal(plan.maySubmit, true)
  for (const change of [{ gameCode: 'other' }, { animationEnabled: true }, { message: 'hi' }])
    assert.notEqual((await dry(sdk, { ...args, ...change })).planSha256, plan.planSha256)
  for (const input of [{}, { position: 1 }, { gameCode }, { gameCode, file: 'request.json' },
    { ...args, token: 'x' }, { ...args, duration: 0 }, { ...args, position: 5 }, { ...args, message: '😄'.repeat(31) },
    { gameCode, floatingEnabled: true, showCreator: false, showShare: false },
    { gameCode, floatingEnabled: false, showShare: true }])
    await assert.rejects(dry(sdk, input), invalid)
  for (const action of ['enable', 'disable']) {
    const name = '233.game.sharing.' + action
    assert.equal((await dry(name, { gameCode, materialId })).receipt.state, 'planned')
    for (const input of [{ materialId }, { gameCode, materialId: '--help' }, { gameCode, materialId: 'a/b' }])
      await assert.rejects(dry(name, input), invalid)
    await assert.rejects(invoke(name, { dryRun: true, input: { gameCode, materialId }, root: '.' }), invalid)
  }
  const review = '233.game.arraign'
  const input = { gameCode, gameVersion: '1.0.0' }
  assert.equal((await dry(review, input)).planOnly, true)
  await assert.rejects(invoke(review, { input, execute: true }), { code: 'WRITE_DISABLED' })
  for (const key of ['check', 'update', 'auth', 'game.bind', 'game.sharing.create', 'game.sharing.update'])
    await assert.rejects(dry('233.' + key, {}), { code: 'WRITE_DISABLED' })
})

const base = 'https://developer-api.mgsapi.online/developer/game/'
const list = base + 'share/material/list'
const change = base + 'share/material/switch'
const lookup = { condition: { gameCode, materialId } }
const row = { gameCode, materialId, id: 5 }
const write = { id: 5, status: 1 }
const request = (body) => ({ method: 'POST', body: JSON.stringify(body), redirect: 'follow' })
function mocked(command, ...results) {
  const calls = []
  const fetch = writeFetch(async (url, options) => {
    calls.push([url, options.redirect])
    return Response.json({ code: 200, data: results.shift() })
  }, gameCode, command)
  return { fetch, calls }
}

test('233 sharing validates the unique target before allowing one switch, without redirects or refresh', async () => {
  const command = ['game/sharing', 'enable', materialId]
  for (const dataList of [[], [row, row], [{ ...row, gameCode: 'other' }], [{ ...row, id: 0 }]]) {
    const { fetch, calls } = mocked(command, { dataList })
    await assert.rejects(fetch(list, request(lookup)))
    await assert.rejects(fetch(change, request(write)))
    assert.equal(calls.length, 1)
  }
  for (const body of [{ ...write, id: 6 }, { ...write, status: 0 }]) {
    const { fetch, calls } = mocked(command, { dataList: [row] })
    await fetch(list, request(lookup))
    await assert.rejects(fetch(change, request(body)))
    assert.equal(calls.length, 1)
  }
  const { fetch, calls } = mocked(command, { dataList: [row] }, true)
  for (const url of [change, list + '?test', base + 'auth/refresh'])
    await assert.rejects(fetch(url, request(lookup)))
  await fetch(list, request(lookup))
  await fetch(change, request(write))
  await assert.rejects(fetch(change, request(write)))
  assert.deepEqual(calls, [[list, 'error'], [change, 'error']])
})

test('233 SDK rejects cross-game saves and limits review reads to the returned task', async () => {
  const command = ['game/sdk-switches', 'set', 'request.json']
  const query = base + 'properties/queryGameSdkSwitches'
  const save = base + 'properties/saveGameSdkSwitches'
  const poll = base + 'properties/queryGameSdkSwitchCheckResult'
  const wrong = mocked(command, { gameCode: 'other' })
  await assert.rejects(wrong.fetch(query, request({ gameCode })))
  assert.equal(wrong.calls.length, 1)
  const { fetch, calls } = mocked(command, { gameCode }, 'task1', { status: 'SUCCESS' })
  await fetch(query, request({ gameCode }))
  await fetch(save, request({ gameCode }))
  await assert.rejects(fetch(save, request({ gameCode })))
  await fetch(poll, request({ taskId: 'task1' }))
  await assert.rejects(fetch(poll, request({ taskId: 'task1' })))
  assert.deepEqual(calls, [[query, 'error'], [save, 'error'], [poll, 'error']])
})
