import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validate } from '../lib/dynamic/validate.mjs'
import snapshot from '../lib/dynamic/wechat-http.json' with { type: 'json' }

const { methods } = snapshot
const byName = new Map(methods.map((m) => [m.path.join('.'), m]))
const check = (name, input) => validate(byName.get(name).input, input)
const invalid = { code: 'INVALID_ARGUMENT' }

test('微信小游戏目录、流量主动作和明确适用的通用接口分别计数', () => {
  const game = methods.filter((m) => m.docs.includes('/minigame/dev/api-backend/'))
  assert.equal(new Set(game.map((m) => m.http.path)).size, 44)
  assert.equal(methods.filter((m) => m.docs.includes('/miniprogram/dev/server/API/')).length, 12)
  assert.equal(byName.size, methods.length)
  assert.equal(methods.length, 60)
  const enabled = methods.filter((m) => !m.unsupported)
  assert.equal(enabled.length, 31)
  assert.equal(enabled.filter((m) => m.risk === 'read').length, 16)
  assert.equal(enabled.filter((m) => ['write', 'high-risk-write'].includes(m.risk)).length, 15)
  for (const m of enabled) {
    assert.match(m.http.path, /^\/[a-zA-Z0-9_/-]+$/)
    assert.match(m.docs, /^https:\/\/developers\.weixin\.qq\.com\//)
    for (const field of ['appid', 'app_id', 'access_token', 'action', 'url'])
      assert.ok(!Object.hasOwn(m.input.properties, field))
  }
  assert.match(byName.get('operation.get-domain-info').unsupported, /代调用/)
  assert.match(byName.get('internet.get-user-encrypt-key').unsupported, /密钥/)
})

test('流量主四个动作由目录指定，结算受限，清单和报表使用不同参数', () => {
  const ads = methods.filter((m) => m.http.path === '/publisher/stat')
  assert.deepEqual(ads.map((m) => m.http.action).sort(), [
    'get_adunit_list',
    'publisher_adpos_general',
    'publisher_adunit_general',
    'publisher_settlement',
  ])
  assert.match(byName.get('publisher.publisher-settlement').unsupported, /结算主体/)
  const list = 'publisher.get-adunit-list'
  const page = { page: 2, page_size: 90 }
  const report = { ...page, start_date: '2024-02-29', end_date: '2024-03-01', ad_unit_id: 'adunit-demo' }
  check(list, page)
  check('publisher.publisher-adunit-general', report)
  assert.throws(() => check('publisher.publisher-adpos-general', report), invalid)
  for (const extra of [{ page: 0 }, { page_size: 91 }, { action: 'publisher_settlement' }, report])
    assert.throws(() => check(list, { ...page, ...extra }), invalid)
})

test('微信分析保留原生维度筛选和八位日期，拒绝未核实的分组与额度查询中的 URL', () => {
  const analysis = 'data-analysis.get-game-analysis-data'
  const data = {
    metric: '1000006:4',
    granularity: 24,
    start_time: 1601568000,
    end_time: 1601654400,
    filter_list: [{ dimension: '3', value: '1' }],
  }
  assert.deepEqual(check(analysis, data), data)
  for (const extra of [{ granularity: 1440 }, { group_list: ['3'] }, { filter_list: [{ dimension: '3' }] }])
    assert.throws(() => check(analysis, { ...data, ...extra }), invalid)
  const retain = 'visit-retain.get-daily-retain'
  check(retain, { begin_date: '20240229', end_date: '20240229' })
  assert.throws(() => check(retain, { begin_date: '2024-02-29', end_date: '20240229' }), invalid)
  const quota = 'open-api-mgnt.get-api-quota'
  check(quota, { cgi_path: '/datacube/getgameanalysisdata' })
  for (const cgi_path of ['https://example.com/path', '//example.com', '/x?a=b', '/sns/jscode2session'])
    assert.throws(() => check(quota, { cgi_path }), invalid)
})
