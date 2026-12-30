import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import { catalog, invoke } from '../lib/api.mjs'
import { childEnvironment, run } from '../lib/provider-tools.mjs'
import { parseHelp } from '../lib/dynamic/ide.mjs'
import approvals from '../lib/dynamic/http-reads.json' with { type: 'json' }

const wx = 'wx0123456789abcdef',
  tt = 'tt123456789abcdef0'
const token = 'private-offline-fixture-29'
const dates = { start_date: '2024-01-01', end_date: '2024-01-02' }
const page = { page: 2, page_size: 10 }
const ad = { appId: tt, ...dates, Page: { page_no: 2, page_size: 20 } }
const ts = Date.parse('2024-01-01T00:00:00+08:00') / 1000
const metric = { appId: wx, metric: '1000001:5', granularity: 24, start_time: ts, end_time: ts + 86400 }
const dry = (name, input) => invoke(name, { input, dryRun: true })
function isolate(t, fn) {
  const keys = [
    'LIGHTFOLD_REPORT_KEYS',
    ...['WX', 'TT'].flatMap((p) => ['APP_ID', 'TOKEN', 'EXPIRES_AT'].map((k) => 'LIGHTFOLD_' + p + '_' + k)),
  ]
  const before = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
  t.after(() => {
    for (const [k, v] of Object.entries(before))
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
  })
  for (const k of keys) delete process.env[k]
  Object.assign(process.env, {
    LIGHTFOLD_WX_APP_ID: wx,
    LIGHTFOLD_WX_TOKEN: token,
    LIGHTFOLD_TT_APP_ID: tt,
    LIGHTFOLD_TT_TOKEN: token,
  })
  return t.mock.method(globalThis, 'fetch', async (url, opt) => fn(new URL(url), opt))
}
test('Both games expose separate CLI and HTTP contracts without fetching tokens or starting the IDE', async (t) => {
  const mock = isolate(t, () => {
    throw Error('unexpected')
  })
  const all = new Set()
  for (const [channel, methods] of Object.entries(approvals)) {
    const list = await catalog(channel + '.api', { installed: true, callable: true })
    assert.equal(list.origin, 'documented')
    const reads = list.items.filter((m) => m.status === 'READ_ALLOWED')
    assert.equal(reads.length, Object.keys(methods).length)
    for (const m of reads) {
      const spec = await catalog(m.name)
      assert.equal(spec.auth.refresh, false)
      const rule = methods[spec.path.join(' ')]
      let input = { appId: channel === 'wechat' ? wx : tt }
      if (rule.action) Object.assign(input, page)
      if (rule.period === 'ad') Object.assign(input, dates)
      if (rule.period === 'daily') Object.assign(input, { begin_date: '20240101', end_date: '20240101' })
      if (rule.period === 'weekly') Object.assign(input, { begin_date: '20240101', end_date: '20240107' })
      if (rule.period === 'monthly') Object.assign(input, { begin_date: '20240201', end_date: '20240229' })
      if (rule.period === 'granularity') Object.assign(input, metric)
      if (rule.shape === 'quota') input.cgi_path = '/datacube/getgameanalysisdata'
      if (spec.input.properties.Page) Object.assign(input, ad)
      const plan = await dry(m.name, input)
      assert.equal(plan.executed, false)
      assert.equal(plan.request.url, 'https://' + spec.tool + rule.path)
      assert.equal(plan.request.method, rule.method)
      assert.equal(plan.request.query?.action, rule.action)
      assert.doesNotMatch(JSON.stringify(plan), /access.token|private-offline/)
      all.add(m.name)
    }
  }
  assert.equal(all.size, 20)
  assert.equal((await catalog('douyin-game.dymg.game.game-list')).rootMode, 'none')
  assert.equal((await catalog('douyin.bridge.list')).channel, 'douyin')
  assert.equal((await catalog('wechat.ci.get-compiled-result')).rootMode, 'native-project')
  assert.equal((await catalog('toutiao.ide.miniapp-snapshot')).callable, false)
  assert.equal((await catalog('wechat.helper.status')).auth.mode, 'local')
  assert.equal(mock.mock.callCount(), 0)
})
test('Requests with unsupported side effects or invalid parameters cannot reach any transport', async (t) => {
  const mock = isolate(t, () => {
    throw Error('unexpected')
  })
  for (const name of [
    'wechat.api.access-token.get-access-token',
    'wechat.api.publisher.publisher-settlement',
    'toutiao.api.ad.transfer.query',
    'toutiao.api.apps.stable-token',
    'toutiao.ide.upload',
    'toutiao.ide.preview',
    'toutiao.ide.miniapp-execute-js',
    'wechat.helper.release.upload',
  ]) {
    await assert.rejects(
      invoke(name),
      (e) =>
        ['toutiao.ide.upload', 'toutiao.ide.preview'].includes(name)
          ? e.code === 'EXECUTE_REQUIRED'
          : ['WRITE_DISABLED', 'UNSUPPORTED_METHOD', 'RESTRICTED'].includes(e.code),
      name,
    )
  }
  for (const [name, input] of [
    ['wechat.api.publisher.get-adunit-list', { appId: wx, ...page, action: 'publisher_settlement' }],
    ['wechat.api.open-api-mgnt.get-api-quota', { appId: wx, cgi_path: 'https://example.org' }],
    [
      'wechat.api.visit-trend.get-daily-visit-trend',
      { appId: wx, begin_date: '20240230', end_date: '20240230' },
    ],
    [
      'wechat.api.visit-retain.get-weekly-retain',
      { appId: wx, begin_date: '20240102', end_date: '20240108' },
    ],
    [
      'wechat.api.visit-retain.get-monthly-retain',
      { appId: wx, begin_date: '20240101', end_date: '20240130' },
    ],
    ['wechat.api.data-analysis.get-game-analysis-data', { ...metric, start_time: ts + 1 }],
    ['wechat.api.data-analysis.get-game-analysis-data', { ...metric, granularity: 60, end_time: ts + 90000 }],
    ['toutiao.api.ad.income.query', { ...ad, Common: { mp_id: tt } }],
    ['toutiao.api.ad.income.query', { ...ad, Page: { page_no: 1, page_size: 501 } }],
    ['toutiao.api.ad.income.query', { ...ad, url: 'https://example.org' }],
    ['toutiao.api.url-link.query-quota', { appId: tt, access_token: 'no' }],
    ['toutiao.ide.get-user-appids', { client: 'other' }],
  ])
    await assert.rejects(invoke(name, { input }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(invoke('toutiao.api.url-link.query-quota', { input: { appId: wx } }), {
    code: 'INVALID_TARGET',
  })
  await assert.rejects(invoke('wechat.ci.get-compiled-result'), { code: 'INVALID_ARGUMENT' })
  assert.equal(mock.mock.callCount(), 0)
})
test('Open API transports bind to the configured app, preserve long IDs, strip secrets and reject incomplete or mismatched responses', async (t) => {
  const pending = []
  const requests = []
  isolate(t, (url, opt) => {
    requests.push({ url, opt })
    const next = pending.shift()
    if (next instanceof Error) throw next
    return typeof next === 'string' ? new Response(next) : Response.json(next)
  })
  const name = 'toutiao.api.ad.income.query'
  const call = () => invoke(name, { input: ad })
  pending.push(
    '{"items":[{"requestId":9007199254740997,"access-token":"never","adId":"hidden","ritId":"hidden"}],"page":{"total":21}}',
  )
  const r = await call()
  assert.equal(r.data.items[0].requestId, '9007199254740997')
  assert.doesNotMatch(JSON.stringify(r), /never|hidden|private-offline/)
  const { url, opt } = requests[0]
  assert.equal(url.hostname, 'minigame.zijieapi.com')
  assert.equal(opt.headers['access-token'], token)
  assert.equal(opt.redirect, 'error')
  const body = JSON.parse(opt.body)
  assert.deepEqual(body.Common, { mp_id: tt, 'access-token': token })
  assert.deepEqual(body.Page, ad.Page)
  assert.equal(body.page_no, ad.Page.page_no)
  const empty = { BaseResp: { StatusCode: 0 }, page: { total: 0 } }
  pending.push(empty)
  assert.deepEqual((await call()).data, empty)
  for (const [reply, code] of [
    [{ items: [], page: {} }, 'PROVIDER_FAILED'],
    [{ page: { total: 0 } }, 'PROVIDER_FAILED'],
    [{ items: [{ MpID: 'wrong' }], page: { total: 21 } }, 'TARGET_CONFLICT'],
    [{ BaseResp: { StatusCode: 28001008, StatusMessage: token.slice(0, 10) } }, 'AUTH_REQUIRED'],
    [{ items: [], page: { total: 0 }, message: token }, 'PROVIDER_FAILED'],
    [Error('leak ' + token), 'NETWORK'],
  ]) {
    pending.push(reply)
    await assert.rejects(
      call(),
      (e) => e.code === code && !e.message.includes('private') && !JSON.stringify(e).includes('private'),
    )
  }
  const game = () => invoke('wechat.api.data-analysis.get-game-analysis-data', { input: metric })
  pending.push({ data_list: [{ timestamp: ts }] })
  assert.deepEqual((await game()).data.data_list, [{ timestamp: ts }])
  assert.equal(requests.at(-1).url.searchParams.get('access_token'), token)
  assert.ok(!Object.hasOwn(JSON.parse(requests.at(-1).opt.body), 'appId'))
  pending.push({ data_list: [{ timestamp: ts + 86400 }] }, { errcode: 61502 })
  await assert.rejects(game(), { code: 'PROVIDER_FAILED' })
  await assert.rejects(game(), { providerCode: 61502 })
  const n = requests.length
  process.env.LIGHTFOLD_TT_APP_ID = tt + '2'
  await assert.rejects(call(), { code: 'TARGET_CONFLICT' })
  delete process.env.LIGHTFOLD_WX_TOKEN
  await assert.rejects(game(), { code: 'AUTH_REQUIRED' })
  assert.equal(requests.length, n)
})
test('WeChat publisher data requires an inventory ownership check using the same token', async (t) => {
  const name = 'wechat.api.publisher.publisher-adunit-general'
  const input = { appId: wx, ...page, ...dates, ad_unit_id: 'private-unit' }
  let owner = 'wx1111111111111111'
  const mock = isolate(t, (url) => {
    if (url.searchParams.get('action') === 'get_adunit_list')
      return Response.json({
        base_resp: { ret: 0 },
        total_num: 1,
        ad_unit: [{ appid: owner, ad_unit_id: 'private-unit' }],
      })
    return Response.json({
      base_resp: { ret: 0 },
      total_num: 11,
      list: [{ ad_unit_id: 'private-unit', adUnitId: 'hidden-unit' }],
    })
  })
  const plan = await dry(name, input)
  assert.equal(plan.precheck, 'wechat.api.publisher.get-adunit-list')
  assert.doesNotMatch(JSON.stringify(plan), /private-unit/)
  await assert.rejects(invoke(name, { input }), { code: 'TARGET_CONFLICT' })
  assert.equal(mock.mock.callCount(), 1)
  owner = wx
  const r = await invoke(name, { input })
  assert.equal(mock.mock.callCount(), 3)
  assert.doesNotMatch(JSON.stringify(r), /private-unit|hidden-unit/)
  for (const evt of mock.mock.calls)
    assert.equal(new URL(evt.arguments[0]).searchParams.get('access_token'), token)
})
test('Legacy tools do not inherit mini game report credentials', async (t) => {
  isolate(t, () => {
    throw Error()
  })
  process.env.LIGHTFOLD_REPORT_KEYS = 'private-file'
  const check = childEnvironment()
  for (const key of ['LIGHTFOLD_WX_TOKEN', 'LIGHTFOLD_TT_TOKEN', 'LIGHTFOLD_REPORT_KEYS']) assert.ok(!(key in check))
  const r = await run(
    process.execPath,
    [
      '-e',
      "console.log(JSON.stringify({ok:true,exposed:['LIGHTFOLD_TT_TOKEN','LIGHTFOLD_WX_TOKEN','LIGHTFOLD_REPORT_KEYS'].some(k=>k in process.env)}))",
    ],
    os.tmpdir(),
  )
  assert.equal(r.exposed, false)
})
test('Schema discovery omits local IDE paths and refuses duplicates', () => {
  const top = 'Skills 目录：/private/secret  v0.0.1\n[ide] 操作\n'
  const method = '  check-ide-status\n    工具状态\n'
  const raw = parseHelp(top + method)
  assert.doesNotMatch(JSON.stringify(raw), /private/)
  assert.throws(() => parseHelp(top + method + method), { code: 'INVALID_HELP' })
})
