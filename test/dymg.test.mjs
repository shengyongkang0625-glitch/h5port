import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dateBefore, day } from '../lib/core.mjs'
import { dymgQuery, dymgReadOnly, dymgGuardRefresh } from '../lib/dy-report.mjs'
import { live, plan, policy, snapshot } from '../lib/dynamic/dymg.mjs'
import { invoke } from '../lib/dynamic/invoke.mjs'
import routes from '../lib/dynamic/dymg-reads.json' with { type: 'json' }

const appId = 'tt1234567890abcdef12'
const other = 'tt1234567890abcdef13'
const api = 'https://developer.open-douyin.com/platform_openapi/microgame/v1/'
const yesterday = dateBefore(1)
const period = { appId, startDate: dateBefore(2), endDate: yesterday }
const dry = (method, input) => invoke('toutiao.dymg.' + method, { dryRun: true, input })
const invalid = { code: 'INVALID_ARGUMENT' }

test('dymg 0.10.0 仅映射核对过的只读方法，敏感方法不能生成调用参数', async () => {
  const { version, methods } = snapshot()
  assert.equal(version, '0.10.0')
  assert.equal(new Set(methods.map((m) => m.path.join(' '))).size, 34)
  assert.equal(Object.keys(policy).length, 27)
  const restricted = []
  for (const m of methods) {
    const key = m.path.join(' ')
    if (!Object.hasOwn(policy, key)) {
      restricted.push(key)
      assert.throws(() => plan(m, {}), { code: 'RESTRICTED' })
      await assert.rejects(dry(m.path.join('.'), {}), { code: 'RESTRICTED' })
      continue
    }
    const props = m.input.properties
    for (const field of ['download', 'outputDir', 'caller', 'openId', 'token', 'url'])
      assert.ok(!Object.hasOwn(props, field))
    assert.deepEqual(policy[key].projectFields, props.appId ? { appId: 'appId' } : undefined)
    const values = {
      ...period,
      rankType: 1,
      taskId: '90071992547409931',
      host: 2,
      os: 3,
      activateStartDate: yesterday,
      activateEndDate: yesterday,
      firstChannel: '1',
      metric: '1',
      freshnessType: 2,
      dimension: props.dimension?.type === 'string' ? '1' : 1,
    }
    const input = Object.fromEntries(m.input.required.map((k) => [k, values[k]]))
    const result = await dry(m.path.join('.'), input)
    assert.equal(result.executed, false)
    assert.deepEqual(result.argv.slice(0, 4), ['--caller', 'codex', ...m.path])
    assert.equal(result.resultPath, null)
    assert.equal(result.plannedResultPath, 'data.data')
    for (const v of Object.values(input)) assert.ok(result.argv.includes(String(v)))
  }
  assert.deepEqual(restricted, [
    'insight hotspot-list',
    'feedback refund-list',
    'feedback feedback-list',
    'revenue payment-status',
    'revenue payment-order-list',
    'ability customer-service-status-query',
    'performance error-log-query',
  ])
})

test('dymg 保留分页、枚举和重复参数，不接受全局开关、超出窗口的日期或下载请求', async () => {
  const page = await dry('game.game-list', { pageIndex: 2, pageSize: 99 })
  assert.deepEqual(page.argv.slice(4), ['--page-index', '2', '--page-size', '99'])
  const growth = {
    appId,
    activateStartDate: yesterday,
    activateEndDate: yesterday,
    dimension: '1,2',
    firstChannel: '1,4',
    secondChannel: '1,6',
    freshnessType: 2,
    metric: '11,22',
    lifeTime: ['11:7,14', '22:20,30'],
  }
  const { argv } = await dry('growth.metric-query', growth)
  const i = argv.indexOf('--life-time')
  assert.deepEqual(argv.slice(i, i + 4), ['--life-time', '11:7,14', '--life-time', '22:20,30'])
  for (const changes of [
    { download: true },
    { secondChannel: '3' },
    { lifeTime: ['22:1'] },
    { lifeTime: ['11:20', '22:20'] },
    { freshnessType: 1 },
  ])
    await assert.rejects(dry('growth.metric-query', { ...growth, ...changes }), invalid)
  for (const [method, args] of [
    ['analytics.behavior-query', { ...period, startDate: dateBefore(90) }],
    ['analytics.realtime-query', { appId, endDate: yesterday }],
    ['analytics.device-query', { ...period, dimension: 0 }],
    ['revenue.ad-income-detail', { ...period, hosts: '1,2' }],
    ['revenue.payment-income-query', { ...period, startDate: dateBefore(91) }],
    ['performance.startup-performance-query', { ...period, host: 2, os: 2, metrics: '1005' }],
    ['insight.ranking-list', { rankType: 1, page: 3, pageSize: 100 }],
    ['insight.element-list', { keyword: '--output-dir' }],
    ['game.game-list', { pageSize: 101 }],
    ['game.game-list', { caller: 'codex' }],
    ['game.game-list', { outputDir: '.' }],
  ])
    await assert.rejects(dry(method, args), invalid)
  assert.ok((await dry('analytics.realtime-query', { appId, endDate: day() })).argv.includes(day()))
})

test('dymg 只允许对应的官方请求路径、方法和目标，禁止重定向和刷新', async () => {
  const calls = []
  const fetcher = (url, options) => calls.push([url, options.redirect])
  for (const [command, route] of Object.entries(routes)) {
    const read = dymgReadOnly(fetcher, command, route.account ? undefined : appId)
    const url = api + route.path + (route.queryTarget ? '?appIdStr=' + appId + '&newTemplate=true' : '')
    const opts = { method: route.method, redirect: 'follow' }
    if (!route.account && !route.queryTarget) opts.headers = { 'X-Tt-Appid': appId }
    await read(url, opts)
    await assert.rejects(read(url.replace('developer.open-douyin.com', 'example.org'), opts))
    await assert.rejects(read(url, { ...opts, method: 'DELETE' }))
    await assert.rejects(read(url, { ...opts, headers: { 'X-Tt-Appid': other } }))
    await assert.rejects(read(api + 'payment/query_order', opts))
    await assert.rejects(read(url + (route.queryTarget ? '&' : '?') + 'token=bad', opts))
    if (route.queryTarget) await assert.rejects(read(url + '&appIdStr=' + other, opts))
  }
  const growth = dymgReadOnly(fetcher, 'growth:metric-query', appId)
  await assert.rejects(
    growth(api + 'growth/query_growth_spread_sheet', {
      method: 'POST',
      headers: { 'X-Tt-Appid': appId },
      body: '{"download":true}',
    }),
  )
  const auth = dymgReadOnly(fetcher, 'auth:status')
  await assert.rejects(
    auth('https://developer.open-douyin.com/mgplatform/api/apps/oauth/auth/token', {
      method: 'POST',
      body: 'grant_type=refresh_token',
    }),
  )
  assert.equal(calls.length, 27)
  assert.ok(calls.every(([, redirect]) => redirect === 'error'))
  const io = { open: () => assert.fail(), mkdir: () => assert.fail() }
  let blocked = false
  dymgGuardRefresh(io, 'auth', 'auth/lock', () => {
    blocked = true
  })
  await assert.rejects(io.open('auth/lock', 'wx'), /Blocked/)
  assert.ok(blocked)
})

test('dymg 校验账号归属、结果中的目标和官方错误，保留单页原始字段', async () => {
  const command = 'publisher:promotion-detail-list'
  const args = ['--app-id', appId, '--page', '2']
  let state = 'logged_in'
  let game = appId
  const raw = { error: 0, data: { page: 2, list: [{ appId, value: null }], hasMore: true } }
  const calls = []
  const services = {
    runDymg: async (key, flags, id) => {
      if (key === 'auth:status') return { success: true, state }
      if (key === 'game:game-list')
        return {
          summary: {
            command: key,
            rowCount: 1,
            resultMeta: { page: 1, pageSize: 100, returnedCount: 1, total: 1, hasMore: false },
          },
          raw: { error: 0, data: { list: [{ appId: game, appName: '示例' }], total: 1 } },
        }
      calls.push([key, flags, id])
      return { summary: { command: key, outputDir: 'private' }, raw }
    },
  }
  const query = () => dymgQuery('.', command, args, appId, services)
  assert.deepEqual(await query(), raw)
  assert.deepEqual(calls, [[command, args, appId]])
  raw.data.list[0].appId = other
  await assert.rejects(query(), { code: 'TARGET' })
  game = other
  await assert.rejects(query(), { code: 'TARGET' })
  state = 'expired'
  await assert.rejects(query(), { code: 'TOKEN_EXPIRED' })
  assert.equal(calls.length, 2)
  await assert.rejects(dymgQuery('.', 'auth:login', [], undefined, services), { code: 'CONFIG' })
})

test('dymg 未知工具版本在读取凭据前拒绝', async () => {
  const old = process.env.LIGHTFOLD_DYMG_VERSION
  try {
    process.env.LIGHTFOLD_DYMG_VERSION = '0.10.1'
    await assert.rejects(live(), { code: 'VERSION_MISMATCH' })
  } finally {
    if (old === undefined) delete process.env.LIGHTFOLD_DYMG_VERSION
    else process.env.LIGHTFOLD_DYMG_VERSION = old
  }
})
