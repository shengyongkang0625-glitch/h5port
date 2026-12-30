import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalog } from '../lib/dynamic/catalog.mjs'
import { invoke } from '../lib/dynamic/invoke.mjs'
import { readOnlyFetch } from '../lib/dynamic/poki-fetch.mjs'
import { pokiOutput, projectPoki } from '../lib/dynamic/poki-output.mjs'

const gameId = 'game'
const name = (key) => 'poki.cli.' + key.replace(' ', '.')
const dry = (key, args = {}) => invoke(name(key), { input: { gameId, ...args }, dryRun: true })
const request = { requestId: 'req1' }
const cases = [
  [
    'playtest-recordings list',
    { versionId: 'v1', archived: 'all', filter: ['state=done'] },
    '--game game --version v1 --archived all --filter state=done --fields game_id,version_id,state,archived_at',
    [{ game_id: gameId, version_id: 'v1', state: 'done' }],
  ],
  ['reviews get', { versionId: 'v1', reviewId: 'r1' }, 'v1 r1 --game game', { id: 'r1', status: 'approved' }],
  [
    'chat-suggestions list',
    { sort: ['-yesterday_uses'], page: 2 },
    '--game game --sort=-yesterday_uses --page 2 --fields gameId,yesterdayUses,last7DaysUses,createdAt,updatedAt',
    [{ id: 's1', gameId: null, yesterdayUses: 0 }],
  ],
  ['chat-suggestion-requests get', request, 'req1 --game game', { id: 'req1', status: 'pending' }],
  ['game-change-requests get', request, 'req1 --game game', { id: 'req1', status: 'rejected' }],
  ['animated-thumbnails get', {}, '--game game', { has_base: true, upload: { failed: false } }],
  [
    'github-builds list',
    {},
    '--game game',
    { enabled: true, connection: null, builds: [{ id: 'b1', game_id: gameId, state: 'done' }] },
  ],
  [
    'netlib-lobbies list',
    { filter: ['public=true'], sort: ['-peer_count'], pageSize: 4 },
    '--game game --filter public=true --sort=-peer_count --page-size 4 --fields peer_count,ghosts,max_players,public,has_password,updated_at,created_at',
    [{ peer_count: 0, has_password: true }],
  ],
  [
    'media-kit get',
    { assetId: 'a1' },
    'a1 --game game',
    { id: 'a1', game_id: gameId, asset_type: 'video_square', status: 'ready', width: null },
  ],
]

test('九项 Poki 读取固定游戏、位置参数、字段与官方 JSON 格式', async () => {
  for (const [key, args, flags] of cases) {
    const schema = await catalog(name(key))
    assert.equal(schema.risk, 'read')
    assert.deepEqual(schema.output, pokiOutput(key))
    assert.equal(schema.outputCoverage, 'projected')
    assert.equal(schema.auth.refresh, false)
    assert.match(schema.auth.permissions[0], /^can_read_owned_/)
    assert.deepEqual((await dry(key, args)).argv, (key + ' ' + flags + ' --format json').split(' '))
    for (const extra of [{ full: true }, { raw: true }, { fields: 'id' }])
      await assert.rejects(dry(key, { ...args, ...extra }), { code: 'INVALID_ARGUMENT' })
  }
})

test('列表和详情仅返回指定标量与分页信息，丢弃可用作访问凭据的标识和链接', () => {
  const secret = 'https://example.invalid/?signature=private'
  const inject = (row) => ({
    id: 'private',
    video_url: secret,
    report_url: secret,
    filename: secret,
    code: 'private',
    personal_message: 'private',
    created_by: { email: 'private' },
    custom_data: { key: 'private' },
    ...row,
  })
  for (const [key, args, , expected] of cases) {
    const list = Array.isArray(expected)
    let data = list ? expected.map(inject) : inject(expected)
    if (key === 'animated-thumbnails get') data = { base: secret, upload: inject(expected.upload) }
    if (key === 'github-builds list')
      data.builds = expected.builds.map((b) => ({ ...b, preview_url: secret }))
    const raw = { data, meta: { page: 1, failed: [secret] }, included: [secret] }
    assert.deepEqual(projectPoki(key, raw, { gameId, ...args }), {
      data: expected,
      ...(list ? { meta: { page: 1 } } : {}),
    })
  }
  assert.deepEqual(projectPoki('github-builds list', { data: { enabled: false } }, { gameId }), {
    data: { enabled: false },
  })
  assert.deepEqual(projectPoki('animated-thumbnails get', { data: { base: '' } }, { gameId }), {
    data: { has_base: false },
  })
})

test('阻止查询凭据、设备画像、任意文本、轮询和错配的返回目标', async () => {
  for (const [key, args] of [
    ['playtest-recordings list', { filter: ['useragent=mobile'] }],
    ['playtest-recordings list', { versionId: 'v1', filter: ['version_id=v2'] }],
    ['chat-suggestions list', { query: 'private' }],
    ['netlib-lobbies list', { filter: ['code=secret'] }],
    ['netlib-lobbies list', { sort: ['custom_data'] }],
    ['media-kit get', { assetId: 'a1', wait: true }],
    ['reviews get', { versionId: 'v1', reviewId: '--help' }],
    ['game-change-requests get', { requestId: '../other' }],
  ])
    await assert.rejects(dry(key, args), { code: 'INVALID_ARGUMENT' })
  for (const [key, data] of [
    ['reviews get', { id: 'r1', status: { user: 'private' } }],
    ['reviews get', { id: 'r1', status: 'https://example.invalid' }],
    ['reviews get', { id: 'r2', status: 'approved' }],
    ['netlib-lobbies list', [{ peer_count: 'private' }]],
    ['github-builds list', { enabled: true, builds: [{ id: 'b1', game_id: 'other', state: 'done' }] }],
    ['playtest-recordings list', [{ game_id: 'other', version_id: 'v1' }]],
  ])
    assert.throws(() => projectPoki(key, { data }, { gameId, ...cases.find(([k]) => k === key)[1] }), {
      code: 'PROVIDER_FAILED',
    })
})

test('按 ID 获取变更请求不允许退回扫描全表或切换请求', async () => {
  const base = 'https://devs-api.poki.io/games/game/change_requests'
  const url = base + '?filter%5Bid%5D=req1'
  const get = readOnlyFetch((_, options) => options.redirect, ['GET ' + url])
  assert.equal(await get(url), 'manual')
  for (const other of [base, url + '&filter%5Bid%5D=req2', url.replace('req1', 'req2')])
    await assert.rejects(get(other))
})
