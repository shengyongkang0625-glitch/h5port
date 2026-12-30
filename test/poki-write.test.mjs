import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pokiWrite } from '../lib/dynamic/poki-write.mjs'
import { singleWriteFetch } from '../lib/dynamic/poki-fetch.mjs'
import { snapshot } from '../lib/dynamic/poki.mjs'

const spec = (key, version = '0.3.0') => pokiWrite({ name: 'poki.cli.' + key, version })
const invalid = { code: 'INVALID_ARGUMENT' }
const gameId = 'game123'
const sample = {
  gameId,
  name: 'Trial',
  versionA: 'v1',
  versionB: 'v2',
  branch: 'main',
  versionId: 'v1',
  developerNotes: 'Test QA',
  en: 'Hi',
  es: 'Hola',
  pt: 'Oi',
  category: 'start',
  action: 'play',
  description: 'Every time the player starts a game',
  title: 'Trial',
  event: ['start^play^'],
  question: 'How many players like the controls?',
  startDate: '2026-12-01',
  endDate: '2026-12-08',
  messageType: ['thumbs_up'],
}
const changes = {
  'game-ab-tests.update': { name: 'Trial' },
  'thumbnail-ab-tests.update': { name: 'Trial' },
  'games.update': { favorite: false },
  'versions.update': { label: '1.0' },
  'reviews.update': { seen: false },
  'game-events.update': { enabled: false },
  'game-event-funnels.update': { title: 'Trial' },
  'game-change-requests.create': { title: 'Trial' },
}

test('Poki 写入只使用固定帮助中的显式目标、位置参数与单次变更', () => {
  let supported = 0
  for (const m of snapshot().methods) {
    const key = m.path.join('.')
    const binding = spec(key)
    if (!binding) continue
    supported++
    assert.ok(binding.input.required.includes('gameId'))
    const args = Object.fromEntries(binding.input.required.map((k) => [k, sample[k] ?? k + '123']))
    Object.assign(args, changes[key])
    const argv = binding.argv(args)
    const { method, path } = binding.http
    const resolved = path.replace(/:([a-z]+)ID/g, (_, k) => args[k + 'Id'])
    assert.equal(binding.route(args), method + ' https://devs-api.poki.io' + resolved)
    assert.deepEqual(argv.slice(0, 2), m.path)
    assert.equal(argv[argv.indexOf('--game') + 1], gameId)
    assert.deepEqual(argv.slice(-2), ['--format', 'json'])
    assert.equal(argv.includes('--yes'), m.risk === 'high-risk-write')
    assert.match(
      binding.route(args),
      /^(POST|PATCH|DELETE) https:\/\/devs-api\.poki\.io\/games\/game123(?:\/[\w@-]+)*$/,
    )
    for (const extra of ['data', 'token', 'yes', 'raw', 'dryRun', 'wait', 'normalTile', 'buildDir', 'file'])
      assert.throws(() => binding.argv({ ...args, [extra]: true }), invalid)
    for (const field of binding.input.required) {
      const missing = { ...args }
      delete missing[field]
      assert.throws(() => binding.argv(missing), invalid)
    }
  }
  assert.equal(supported, 35)
  for (const key of [
    'auth.login',
    'auth.logout',
    'versions.activate',
    'versions.upload',
    'playtest-requests.replace',
    'playtest-recordings.archive',
    'thumbnail-ab-tests.create',
    'init',
    'upload',
    'games.update.more',
  ])
    assert.equal(spec(key), undefined)
  assert.equal(spec('games.update', '0.3.1'), undefined)
})

test('Poki 七个更新方法要求至少一项变更，允许同时更新多个字段', () => {
  const updates = Object.keys(changes).filter((key) => key.endsWith('.update'))
  assert.equal(updates.length, 7)
  for (const key of updates) {
    const binding = spec(key)
    const { properties, required, anyOf } = binding.input
    const mutable = Object.keys(properties).filter((name) => !required.includes(name))
    assert.deepEqual(anyOf.map((branch) => branch.required).sort(), mutable.map((name) => [name]).sort())
    assert.throws(() => binding.argv(Object.fromEntries(required.map((k) => [k, 'id']))), invalid)
  }
  const versions = spec('versions.update')
  assert.equal(versions.description, 'Update version label or notes.')
  versions.argv({ gameId, versionId: 'v1', label: 'v1', notes: 'Release' })
})

test('Poki 文本字段按 Schema 中的 UTF-8 字节边界验证', () => {
  for (const [key, field, minBytes, maxBytes] of [
    ['game-ab-tests.update', 'name', 3, 128],
    ['thumbnail-ab-tests.update', 'name', 3, 128],
    ['game-change-requests.create', 'title', 3, 128],
    ['game-event-funnels.update', 'title', 1, 128],
    ['versions.update', 'label', 1, 256],
    ['player-feedback-questions.create', 'question', 1, 10000],
    ...['action', 'category', 'label'].map((name) => ['game-events.create', name, 1, 64]),
  ]) {
    const { input, argv } = spec(key)
    const rule = input.properties[field]
    assert.equal(rule.minBytes, minBytes)
    assert.equal(rule.maxBytes, maxBytes)
    const args = Object.fromEntries(input.required.map((k) => [k, sample[k] ?? 'id']))
    const check = (value) => argv({ ...args, [field]: value })
    if (minBytes === 3) assert.throws(() => check('ab'), invalid)
    check('测')
    const exact = '测'.repeat(Math.floor(maxBytes / 3)) + 'a'.repeat(maxBytes % 3)
    check(exact)
    assert.throws(() => check(exact + 'a'), invalid)
    if (key === 'game-events.create') {
      assert.throws(() => check('play/start'), invalid)
      assert.throws(() => check('play^start'), invalid)
    }
  }
})

test('Poki 参数保留 false、重复值、位置顺序和审核确认', () => {
  const review = { gameId, versionId: 'v1', reviewId: 'r1', seen: false }
  assert.deepEqual(spec('reviews.update').argv(review), [
    'reviews',
    'update',
    'v1',
    'r1',
    '--game',
    gameId,
    '--no-seen',
    '--format',
    'json',
  ])
  assert.equal(
    spec('reviews.update').route(review),
    'PATCH https://devs-api.poki.io/games/game123/versions/v1/reviews/r1',
  )
  assert.deepEqual(spec('games.update').argv({ gameId, favorite: false, category: [2, 4] }), [
    'games',
    'update',
    '--game',
    gameId,
    '--no-favorite',
    '--category',
    '2',
    '--category',
    '4',
    '--format',
    'json',
  ])
  for (const key of [
    'reviews.request',
    'web-fit-tests.request',
    'game-ab-tests.start',
    'game-change-requests.create',
  ])
    assert.equal(spec(key).maySubmit, true)
})

test('Poki 目标、文件、私密信息和空变更在预检前拒绝', () => {
  for (const [key, args] of [
    ['games.update', {}],
    ['versions.update', { versionId: 'v1' }],
    ['github-builds.start', {}],
    ['reviews.close', { versionId: 'v1', reviewId: '..' }],
    ['game-ab-tests.create', { name: 'Test', versionA: 'one', versionB: 'one' }],
    ['game-change-requests.create', { title: 'Trial', animatedThumbnailUploadId: 'x' }],
    ['game-change-requests.create', { thumbnailFile: 'image.png' }],
    ['player-fit-tests.create', { versionId: 'v', category: [1, 2, 3, 4, 5, 6] }],
    ['playtest-requests.create', { versionId: 'v', recordings: 11 }],
  ])
    assert.throws(() => spec(key).argv({ gameId, ...args }), invalid)
  for (const label of ['@input', '--raw', '/tmp/key', '../private', 'Bearer secret', 'token=secret', 'a\nb'])
    assert.throws(() => spec('versions.update').argv({ gameId, versionId: 'v1', label }), invalid)
})

test('Poki 写入禁止刷新、改目标、查询参数、重定向和重试', async () => {
  const calls = []
  const url = 'https://devs-api.poki.io/games/game123'
  const fetch = singleWriteFetch((target, opts) => calls.push([target, opts.redirect]), 'PATCH ' + url)
  await assert.rejects(fetch('https://auth.poki.io/auth/refresh', { method: 'POST' }))
  await assert.rejects(fetch(url))
  for (const other of [url + '4', url + '?raw=1', url + '#other'])
    await assert.rejects(fetch(other, { method: 'PATCH' }))
  await fetch(url, { method: 'PATCH', redirect: 'follow' })
  await assert.rejects(fetch(url, { method: 'PATCH' }))
  assert.deepEqual(calls, [[url, 'manual']])
})

test('Poki 写回执只保留核实过的标识，缺失确认和目标错配须回查', () => {
  const args = { gameId, versionId: 'v1', reviewId: 'r1', seen: false }
  const { project } = spec('reviews.update')
  assert.deepEqual(project({ data: { id: 'r1', game_id: gameId, notes: 'private' } }, args), { id: 'r1' })
  for (const data of [null, {}, { id: 'r2' }, { id: 'r1', game_id: 'other' }, { id: 'r1', ok: false }])
    assert.throws(() => project({ data }, args), { code: 'OUTCOME_UNKNOWN' })
  assert.throws(() => spec('player-fit-tests.stop').project({ data: { id: 't' } }, { gameId, testId: 't' }), {
    code: 'OUTCOME_UNKNOWN',
  })
})
