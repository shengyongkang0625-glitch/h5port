import fs from 'node:fs'
import { archive } from '../lib/core.mjs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalog, invoke } from '../lib/api.mjs'
import { snapshot } from '../lib/dynamic/catalog.mjs'
import { otherWrite } from '../lib/dynamic/other-write.mjs'
import { approvedGame, qrLink, sharingFetch, versionFetch, writeFetch } from '../lib/dynamic/leyuan-write-fetch.mjs'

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

test('Douyin rejects implicit targets, invalid timeouts and stale or failed style receipts', () => {
  const name = 'douyin.bridge.style-check'
  const { version, methods } = snapshot('douyin')
  const method = methods.find((m) => m.path.join(' ') === 'style-check')
  const source = { ...method, tool: 'douyin-interact-bridge-cli', version, name }
  const binding = otherWrite(source)
  assert.equal(otherWrite({ ...source, version: '1.3.2' }), undefined)
  const args = { task: '123', version: '0.0.1', platform: 'mobile', 'first-screen': '/screen.png' }
  assert.deepEqual(binding.argv(args).slice(-3), ['--timeout', '600', '--json'])
  for (const field of Object.keys(args)) {
    const copy = { ...args }
    delete copy[field]
    assert.throws(() => binding.argv(copy), invalid)
  }
  for (const patch of [{ task: '--help' }, { dir: '/game' }, { version: '@version' }, { platform: 'web' },
    { timeout: '0' }, { timeout: '601' }, { timeout: 60 }, { token: 'fake' }])
    assert.throws(() => binding.argv({ ...args, ...patch }), invalid)
  const review = { version: args.version, platform: args.platform, stage: 3 }
  const result = { ok: true, task_id: args.task, version: args.version, style_check: review }
  assert.equal(binding.verify(result, args), true)
  for (const patch of [{ task_id: '456' }, { version: '0.0.2' }, { ok: false }, { style_check: null }])
    assert.equal(binding.verify({ ...result, ...patch }, args), false)
  for (const patch of [{ version: '0.0.2' }, { platform: 'pc' }, { error: 'failed' }, { screenshot_error: 'failed' },
    { stage: 0 }, { stage: 2 }, { stage: 10 }, { stage: '3' }])
    assert.equal(binding.verify({ ...result, style_check: { ...review, ...patch } }, args), false)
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
  const planReview = await dry(review, input)
  assert.equal(planReview.maySubmit, true)
  assert.deepEqual(planReview.request.steps.map((x) => x.command), ['game/list', 'game/arraign', 'game/list'])
  assert.notEqual((await dry(review, { ...input, gameVersion: '1.0.1' })).planSha256, planReview.planSha256)
  for (const values of [{ gameCode }, { ...input, gameVersion: '--latest' }, { ...input, token: 'x' }])
    await assert.rejects(dry(review, values), invalid)
  await assert.rejects(invoke(review, { input, execute: true }), { code: 'WRITE_DISABLED' })
  for (const key of ['check', 'update', 'auth', 'game.bind', 'preview'])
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

const ai = 'https://developer-api.mgsapi.online/developer/open/ai/'
const gameVersion = '1.0.0'
const target = { gameCode, gameVersion }
const selected = { code: gameCode, version: gameVersion, gameMarks: [1024] }
const page = { pageSize: 100, offset: 1, condition: {} }
const queryGame = ai + 'game/list'
const review = ai + 'game/arraign'
const ticket = ai + 'oss/getToken'

function versionMock(command, ...results) {
  const calls = []
  const fetch = versionFetch(async (url, options) => {
    assert.equal(options.redirect, 'error')
    calls.push(url)
    return Response.json({ code: 200, data: results.shift() })
  }, command, { ...target, operation: command, bytes: '42' })
  return { fetch, calls }
}

test('233 review requires an exact, unique version before and after a single submission', async () => {
  const game = { dataList: [selected] }
  for (const dataList of [[], [selected, selected], [{ ...selected, code: 'wrong' }],
    [{ ...selected, version: '2' }], [{ ...selected, upgradeVersion: '2' }]]) {
    const { fetch, calls } = versionMock('game/arraign', { dataList })
    await assert.rejects(fetch(queryGame, request(page)))
    await assert.rejects(fetch(review, request(target)))
    assert.deepEqual(calls, [queryGame])
  }
  const wrong = versionMock('game/arraign', game)
  await wrong.fetch(queryGame, request(page))
  await assert.rejects(wrong.fetch(review, request({ ...target, gameVersion: '2' })))
  assert.deepEqual(wrong.calls, [queryGame])
  const { fetch, calls } = versionMock('game/arraign', game, true, game)
  await fetch(queryGame, request(page))
  await fetch(review, request(target))
  await assert.rejects(fetch(review, request(target)))
  await fetch(queryGame, request(page))
  await assert.rejects(fetch(queryGame, request(page)))
  assert.deepEqual(calls, [queryGame, review, queryGame])
  const changed = versionMock('game/arraign', game, true, { dataList: [{ ...selected, version: '2' }] })
  await changed.fetch(queryGame, request(page))
  await changed.fetch(review, request(target))
  await assert.rejects(changed.fetch(queryGame, request(page)))
})

test('233 build restricts the one PUT to the provider-issued ZIP path, size and OSS host', async () => {
  const creds = { accessKeyId: 'stub', securityToken: 'stub', accessKeySecret: 'stub', bucket: 'bucket-1', endPointDomain: 'oss-cn-hangzhou.aliyuncs.com',
    key: 'test/artifact.zip', url: 'https://cdn.233leyuan.com/test/artifact.zip' }
  const put = 'https://bucket-1.oss-cn-hangzhou.aliyuncs.com/test/artifact.zip'
  const options = { method: 'PUT', headers: { 'Content-Type': 'application/zip', 'Content-Length': '42' } }
  const ask = request({ suffix: '.zip' })
  for (const override of [{ bucket: 'bucket-1.evil' }, { endPointDomain: 'oss-cn-hangzhou.aliyuncs.com.evil' },
    { key: '../artifact.zip' }, { url: creds.url + '?token=bad' }, { url: 'https://untrusted.invalid/test/artifact.zip' }]) {
    const { fetch, calls } = versionMock('upload-build', { ...creds, ...override })
    await assert.rejects(fetch(ticket, ask))
    await assert.rejects(fetch(put, options))
    assert.deepEqual(calls, [ticket])
  }
  const { fetch, calls } = versionMock('upload-build', creds, true)
  await fetch(ticket, ask)
  await assert.rejects(fetch(put + '?other', options))
  await fetch(put, options)
  await assert.rejects(fetch(put, options))
  assert.deepEqual(calls, [ticket, put])
})

test('233 QR is restricted to platform text links and existing H5 updates reject local inherited assets', () => {
  const asset = 'https://cdn.233leyuan.com/image.png'
  assert.equal(qrLink(asset), asset)
  const withUser = new URL(asset)
  withUser.username = 'fixture'
  for (const link of ['http://233leyuan.com/test', 'https://233leyuan.com.fake/test',
    withUser.href, 'file:///tmp/test', asset + '\n']) assert.throws(() => qrLink(link))
  const game = { ...selected, properties: [{ type: 1 }], name: 'demo', revenueTypes: [],
    material: { icon: asset, snapshots: Array(4).fill(asset), cover2: asset, description: 'demo', brief: 'demo',
      video: { video: asset, cover: asset } } }
  const validateGame = (v) => approvedGame([v], gameCode, gameVersion, 'game/update')
  assert.deepEqual(validateGame(game), game)
  for (const patch of [{ gameMarks: [2] }, { properties: [{ type: 2 }] },
    { material: { ...game.material, icon: 'auth/token' } }, { material: { ...game.material, cover: './file' } }])
    assert.throws(() => validateGame({ ...game, ...patch }))
})

test('233 plans require compatible H5 inputs, explicit property type and a new QR output', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-233-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'sample.zip')
  const qrFile = path.join(dir, 'test.png')
  fs.writeFileSync(file, archive(new Map([['index.html', '<canvas></canvas>']])))
  const upload = { ...target, file, compatibilityReviewed: true }
  const update = { ...upload, isLandscape: true, propertyType: 1, updateDescription: '修正碰撞判定' }
  for (const [name, args, maySubmit] of [
    ['233.upload-build', upload, false],
    ['233.game.update', update, true],
    ['233.game.test-qrcode', { ...target, qrFile }, false],
  ]) {
    const plan = await dry(name, args)
    assert.equal(plan.maySubmit, maySubmit)
    assert.equal(plan.receipt.state, 'planned')
    assert.equal(JSON.stringify(plan).includes(dir), false)
    for (const key of Object.keys(args)) {
      const invalidArgs = { ...args }
      delete invalidArgs[key]
      await assert.rejects(dry(name, invalidArgs), invalid)
    }
  }
  for (const patch of [{ compatibilityReviewed: false }, { propertyType: 2 }, { updateDescription: ' ' },
    { url: 'https://example.com' }, { gameVersion: '--help' }])
    await assert.rejects(dry('233.game.update', { ...update, ...patch }), invalid)
  assert.equal(fs.existsSync(qrFile), false)
})

test('233 creation and bound saves require distinct explicit inputs and separate confirmation', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-233-create-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'sample.zip')
  fs.writeFileSync(file, archive(new Map([['index.html', '<canvas></canvas>']])))
  const zip = { file, compatibilityReviewed: true, revenueTypes: [2], isLandscape: false,
    propertyType: 1, updateDescription: '新增关卡' }
  const cdn = 'https://cdn.233leyuan.com/'
  const create = { ...zip, name: '试作', brief: '解密', description: '将木块放在正确的位置',
    snapshots: [1, 2, 3, 4].map((i) => cdn + i + '.png'), icon: cdn + 'icon.png', cover2: cdn + 'cover.jpg',
    video: { video: cdn + 'demo.mp4', cover: cdn + 'poster.jpg' } }
  for (const op of ['game.create', 'game.create.version', 'game.submit', 'publish']) {
    const name = '233.' + op
    const input = op === 'game.create' ? create : { ...zip, ...target }
    const plan = await dry(name, input)
    assert.equal(plan.maySubmit, true)
    assert.equal(plan.request.steps[0].command, op === 'game.create' ? 'upload-build' : 'game/list')
    assert.doesNotMatch(JSON.stringify(plan), /https:|sample.zip|新增关卡/)
    assert.notEqual((await dry(name, { ...input, revenueTypes: [] })).planSha256, plan.planSha256)
    for (const patch of [{ revenueTypes: [0, 2] }, { propertyType: 2 }, { compatibilityReviewed: false },
      { bundleUrl: cdn + 'prebuilt.zip' }, { manifest: 'publish.json' }])
      await assert.rejects(dry(name, { ...input, ...patch }), invalid)
    if (op !== 'game.create') await assert.rejects(dry(name, zip), invalid)
  }
  for (const icon of ['../secret.png', cdn + 'a.png?sig=x', cdn + '../a.png', 'https://233leyuan.com.fake/a.png',
    Object.assign(new URL('https://cdn.233leyuan.com/icon.png'), { username: 'user' }).href, 'file:///tmp/icon.png'])
    await assert.rejects(dry('233.game.create', { ...create, icon }), invalid)
  await assert.rejects(dry('233.game.create', { ...target, ...create }), invalid)
})

test('233 sharing hashes PNG and JPEG files and rejects missing fields and incompatible header dimensions', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-233-share-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'test.png')
  const jpg = path.join(dir, 'test.jpg')
  const header = Buffer.alloc(33)
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]).copy(header)
  header.writeUInt32BE(250, 16)
  header.writeUInt32BE(200, 20)
  fs.writeFileSync(file, header)
  fs.writeFileSync(jpg, Buffer.from('ffd8ffe000040000ffc0000b0800c800fa01011100', 'hex'))
  const input = { gameCode, materialId, file, title: '分享标题', marker: 1 }
  for (const name of ['233.game.sharing.create', '233.game.sharing.update']) {
    const plan = await dry(name, input)
    assert.equal(plan.maySubmit, true)
    assert.equal(plan.request.artifact.bytes, header.length)
    assert.notEqual(plan.planSha256, (await dry(name, { ...input, marker: 0 })).planSha256)
    assert.equal((await dry(name, { ...input, file: jpg })).request.artifact.extension, '.jpg')
    for (const patch of [{ image: 'https://example.com' }, { title: ' ' }, { title: '✨'.repeat(51) },
      { materialId: '--arg' }, { marker: 2 }, { gameCode: '' }])
      await assert.rejects(dry(name, { ...input, ...patch }), invalid)
  }
  for (const [width, height] of [[240, 192], [250, 250]]) {
    header.writeUInt32BE(width, 16)
    header.writeUInt32BE(height, 20)
    fs.writeFileSync(file, header)
    await assert.rejects(dry('233.game.sharing.create', input), invalid)
  }
  fs.writeFileSync(jpg, Buffer.from('ffd8ffe0fffe', 'hex'))
  await assert.rejects(dry('233.game.sharing.update', { ...input, file: jpg }), invalid)
})

test('233 sharing binds the unique row, uploaded image and exact readback to one save', async () => {
  const body = { offset: 1, pageSize: 10, condition: { gameCode, materialId } }
  const image = 'https://cdn.233leyuan.com/test/share.png'
  const input = { gameCode, materialId, title: '标题', marker: 0, bytes: '42', action: 'update', suffix: '.png' }
  const response = (data) => Response.json({ code: 200, data })
  for (const dataList of [[], [row, row], [{ ...row, gameCode: 'wrong' }]]) {
    const fetch = sharingFetch(async () => response({ dataList }), input)
    await assert.rejects(fetch(list, request(body)))
    await assert.rejects(fetch(ticket, request({ suffix: '.png' })))
  }
  const creds = { accessKeyId: 'stub', securityToken: 'stub', accessKeySecret: 'stub', bucket: 'bucket-1',
    endPointDomain: 'oss-cn-hangzhou.aliyuncs.com', key: 'test/share.png', url: image }
  const results = [{ dataList: [row] }, creds, true, { id: row.id }]
  let saved
  const fetch = sharingFetch(async (url, opts) => {
    assert.equal(opts.redirect, 'error')
    return response(results.shift())
  }, { ...input, save: (v) => { saved = v } })
  await fetch(list, request(body))
  await fetch(ticket, request({ suffix: '.png' }))
  await fetch('https://bucket-1.oss-cn-hangzhou.aliyuncs.com/test/share.png', {
    method: 'PUT', headers: { 'Content-Type': 'image/png', 'Content-Length': '42' },
  })
  const change = request({ id: row.id, image, marker: 0, title: input.title })
  const url = base + 'share/material/update'
  await fetch(url, change)
  assert.deepEqual(saved, { id: row.id, image })
  await assert.rejects(fetch(url, change))
  const actual = { ...row, image, marker: 0, title: input.title, auditStatus: 0, status: 1 }
  for (const patch of [{ title: 'stale' }, { marker: 1 }, { image: image + '.old' }, { id: 12 }]) {
    const verify = sharingFetch(async () => response({ dataList: [{ ...actual, ...patch }] }),
      { ...input, mode: 'list', saved, verify: () => {} })
    await assert.rejects(verify(list, request(body)))
  }
})

test('233 bound submit and publish cannot create, and new versions cannot reuse the old version number', async () => {
  const asset = 'https://cdn.233leyuan.com/image.png'
  const fields = { name: 'demo', properties: [{ type: 1 }], revenueTypes: [],
    material: { icon: asset, snapshots: Array(4).fill(asset), cover2: asset, description: 'demo',
      brief: 'demo', video: { video: asset, cover: asset } } }
  const expected = { ...selected, ...fields }
  const manifest = { isLandscape: true, bundleUrl: 'https://cdn.233leyuan.com/game.zip', updateDescription: 'new' }
  const payload = { ...fields, gameCode, material: { ...fields.material, updateDescription: 'new' },
    packageInfo: { type: 2, isLandscape: true, url: manifest.bundleUrl } }
  for (const operation of ['publish', 'game/submit', 'game/create/version']) {
    const results = [{ dataList: [expected] }, { gameCode, upgradeVersion: gameVersion }]
    const fetch = versionFetch(async () => Response.json({ code: 200, data: results.shift() }), operation,
      { ...target, operation, expected, manifest })
    await fetch(queryGame, request(page))
    await assert.rejects(fetch(ai + 'game/create', request(payload)))
    if (operation === 'game/create/version')
      await assert.rejects(fetch(ai + operation, request({ ...payload, packageType: 1024 })))
    else await fetch(ai + 'game/update', request({ ...payload, upgradeVersion: gameVersion }))
    assert.equal(results.length, 0)
    await assert.rejects(fetch(review, request(target)))
  }
})
