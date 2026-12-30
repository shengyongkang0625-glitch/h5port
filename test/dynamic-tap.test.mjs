import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromTap } from '../lib/dynamic/tap.mjs'
import policy from '../lib/dynamic/tap-reads.json' with { type: 'json' }
const reads = Object.keys(policy).filter((key) => !policy[key].preflight)

const int64 = { type: 'integer', format: 'int64', minimum: 1 }
const decimal = { type: 'string', pattern: '^[1-9][0-9]*$' }
const output = { type: 'object', properties: { revision: int64, version_id: decimal } }
const entry = (name, properties = {}, required = []) => ({
  name,
  description: '示例',
  _meta: { risk: 'read', danger: false },
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
  outputSchema: output,
})
const catalog = (...data) => ({
  ok: true,
  meta: { catalog: { source_version: '1.2.3' } },
  _notice: { update: { current: '2026.12.25' } },
  data,
})

test('TapTap 保留多级命令、输入和输出 schema，仅映射顶层厂商与游戏参数', () => {
  const params = {
    developer_id: int64,
    app_id: int64,
    leaderboard_id: decimal,
    filters: { type: 'array', items: { type: 'string', enum: ['a', 'b'] }, maxItems: 2 },
  }
  const cmd = entry('game-service leaderboard get', params, ['developer_id', 'app_id', 'leaderboard_id'])
  const raw = catalog(
    cmd,
    entry('developer list-apps', { developer_id: int64 }, ['developer_id']),
    entry('community-management search-community-forums', { app_id: decimal, keyword: { type: 'string' } }),
    entry('store-rank list-public-boards', {
      app_ids: { type: 'string' },
      search_developer_id: int64,
      nested: { type: 'object', properties: params },
    }),
  )
  const original = structuredClone(raw)
  const { version, methods } = fromTap(raw)
  assert.deepEqual(raw, original)
  assert.equal(version, '1.2.3')
  assert.deepEqual(methods[0].path, ['game-service', 'leaderboard', 'get'])
  assert.equal(methods[0].description, '示例')
  assert.deepEqual(methods[0].input, cmd.inputSchema)
  assert.deepEqual(methods[0].output, output)
  assert.deepEqual(
    methods.map((m) => m.binding),
    [
      { args: [], flags: { developer_id: 'dev-id', app_id: 'app-id' }, data: true },
      { args: [], flags: { developer_id: 'dev-id' }, data: true },
      { args: [], flags: { app_id: 'app-id' }, data: true },
      { args: [], flags: {}, data: true },
    ],
  )
})

test('TapTap 保留写操作，拒绝将矛盾或缺失的风险标记推定为只读', () => {
  const raw = catalog(
    ...[
      { risk: 'read', danger: false, scopes: ['a'], required_scopes: ['b'], access_tokens: ['private'] },
      { risk: 'write', danger: true },
      { risk: 'high-risk-write', danger: true },
      { risk: 'read', danger: true },
      { risk: 'read' },
      { risk: 'new', danger: false },
      undefined,
    ].map((_meta, i) => ({ ...entry('app action-' + i), _meta })),
  )
  const { methods } = fromTap(raw)
  assert.deepEqual(
    methods.map((m) => m.risk),
    ['read', 'write', 'high-risk-write', 'unknown', 'unknown', 'unknown', 'unknown'],
  )
  assert.deepEqual(methods[0].auth, { scopes: ['a'], required_scopes: ['b'] })
  assert.doesNotMatch(JSON.stringify(methods), /private|access_tokens/)
})

test('TapTap 不接受失败回执、非法路径、重复指令或不完整的 schema', () => {
  const cmd = entry('dashboard-stats get')
  for (const raw of [
    { ...catalog(cmd), ok: false },
    { ...catalog(cmd), meta: {} },
    { ...catalog(cmd), data: {} },
    catalog(entry('dashboard-stats --help')),
    catalog(cmd, cmd),
    catalog({ ...cmd, inputSchema: null }),
    catalog({ ...cmd, outputSchema: null }),
  ])
    assert.throws(() => fromTap(raw), { code: 'INVALID_HELP' })
})

test('TapTap 执行清单逐项选择，排除密钥、个人资料、敏感链接和有副作用的读取', () => {
  assert.deepEqual(reads, [...new Set(reads)].sort())
  // overview is separately declared in CLI help, outside the generated tree.
  assert.deepEqual(
    reads.filter((name) => !name.includes(' ')),
    ['overview'],
  )
  for (const name of reads.filter((name) => name !== 'overview'))
    assert.match(name, /^[a-z][a-z0-9-]*( [a-z][a-z0-9-]*)+$/)
  for (const name of [
    'package-management list-h5-packages',
    'dashboard-stats get',
    'store-rank query-public-store-ranks',
    'game-service leaderboard get',
    'image-gallery list-activities',
    'test-plan list-activation-codes',
    'app get-version',
  ])
    assert.ok(reads.includes(name), name)
  for (const name of [
    'app get-mini-app-secret',
    'app get-mini-app-info',
    'app get-module',
    'app precheck-review',
    'game-service iap get-prod-key',
    'game-service iap get-delivery-config',
    'game-service iap get-config',
    'game-service cloud-save list-player-saves',
    'game-service leaderboard list-scores',
    'game-service ad-config list-spaces',
    'game-sign export-physical-prize-recipients',
    'package-management get-mini-app-artifact-preview-url',
    'package-management get-test-qr-code',
    'package-management list-mini-app-test-users',
    'member list',
    'whats-new list',
    'player-feedback list-player-reviews',
    'test-plan list-qualified-users',
    'app save-changes',
  ])
    assert.ok(!reads.includes(name), name)
})

test('TapTap 1.0.133 has 94 reads and shares 93 reads, a ZIP check and six release calls and 109 mapped writes with the embedded catalog', async () => {
  const { snapshot, entries } = await import('../lib/dynamic/catalog.mjs')
  const { readFileSync } = await import('node:fs')
  const { gunzipSync } = await import('node:zlib')
  const old = JSON.parse(gunzipSync(readFileSync(new URL('fixtures/taptap-1.0.128.json.gz', import.meta.url))))
  const base = snapshot('taptap')
  assert.equal(base.version, '1.0.133')
  const available = (data) => entries('taptap', data, base).filter((m) => m.callable)
  const current = available(base)
  assert.equal(current.filter((m) => m.risk === 'read').length, 94)
  assert.equal(current.filter((m) => m.hostDispatch && m.requiresExecute).length, 6)
  const digests = (list) => Object.fromEntries(list.map((m) => [m.name, m.contractSha256]))
  const availableNames = new Set(available(old).map((m) => m.name))
  const shared = current.filter((m) => m.name !== 'taptap.app.list-packages-v2' &&
    (!m.mappedWrite || availableNames.has(m.name)))
  assert.equal(current.filter((m) => m.mappedWrite).length, 136)
  assert.deepEqual(shared.filter((m) => m.risk === 'preflight').map((m) => m.name), ['taptap.cli.check-h5-package'])
  assert.equal(shared.length, 209)
  assert.deepEqual(digests(available(old)), digests(shared))
  for (const [key, field] of [
    ['activity.detail', 'registration_questions'],
    ['activity.status', 'record_version'],
    ['qualification.get-mini-app-filing-progress', 'icp_submitted'],
  ]) {
    const m = current.find((item) => item.name === 'taptap.' + key)
    assert.ok(m.output.properties.result.properties[field])
    assert.ok(!m.output.properties.result.required?.includes(field))
  }
  for (const data of [old, structuredClone(base)]) {
    data.methods[0].description += ' drift'
    assert.equal(available(data).length, 0)
  }
})
