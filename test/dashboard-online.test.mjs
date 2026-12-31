import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { home } from '../lib/core.mjs'
import { dashboardCommand } from '../lib/dashboard.mjs'
import { onlineTapTapReport } from '../lib/dashboard-online.mjs'
import { buildDashboard, renderDashboardHtml, niceScale } from '../lib/dashboard-render.mjs'

const bin = path.join(home, 'bin/lightfold.mjs')
const dates = ['2025-03-01', '2025-03-02', '2025-03-03']

function project(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-online-')))
  const root = path.join(dir, 'game')
  fs.mkdirSync(root)
  fs.writeFileSync(path.join(root, 'lightfold.json'), JSON.stringify({
    id: 'online-test', name: '线上测试', version: '1.0.0', source: 'index.html', orientation: 'portrait',
    channels: { taptap: { devId: '', appId: '' }, toutiao: { appId: '' } },
  }))
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>fixture</title>')
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return { dir, root }
}

function read(key, rows) {
  return { key, status: 'read', value: { rows } }
}

function baseReceipt() {
  return {
    command: 'data', action: 'show', readOnly: true, game: 'online-test',
    start: dates[0], end: dates[2], days: 3, ok: true,
    items: [{
      channel: 'taptap', ok: true,
      reads: [
        read('device', [
          { day: dates[0], users: 2, newDevices: 2 },
          { day: dates[1], users: 1, newDevices: 0 },
          { day: dates[2], users: 0, newDevices: 0 },
        ]),
        read('store', [
          { day: dates[0], storePv: 5 },
          { day: dates[1], storePv: 0 },
          { day: dates[2], storePv: 7 },
        ]),
        read('iap', [
          { day: dates[0], iapFee: 0, iapRefund: 0, iapNet: 0 },
          { day: dates[1], iapFee: 0, iapRefund: 0, iapNet: 3 },
          { day: dates[2], iapFee: 0, iapRefund: 0, iapNet: 5 },
        ]),
      ],
    }],
  }
}

function emptyReceipt() {
  const result = baseReceipt()
  result.items[0].reads = result.items[0].reads.map((item) => ({ key: item.key, status: 'empty' }))
  return result
}

test('online mapping sums store views and shows latest device counts, daily trends and the raw IAP label without conversion', () => {
  const result = baseReceipt()
  const report = onlineTapTapReport(result)
  const model = buildDashboard(report, { name: '线上测试' })
  assert.deepEqual(model.metrics.map((metric) => metric.id), ['storePv', 'users', 'newDevices', 'iapNet'])
  // Only page views are added across days.
  assert.deepEqual(model.metrics.map((metric) => metric.total), [12, 0, 0, 5])
  assert.deepEqual(model.metrics.map((metric) => metric.covered), [3, 3, 3, 3])
  assert.deepEqual(model.metrics.map((metric) => metric.meta), [
    '有记录日合计 · 覆盖 3/3 天',
    '2025-03-03 · 当日值 · 日去重活跃设备',
    '2025-03-03 · 当日值 · 日新增设备',
    '2025-03-03 · 平台原值 · 单位未确认',
  ])
  assert.equal(model.sourceLabel, 'TapTap 线上')
  assert.equal(model.sourceTag, 'ONLINE')
  assert.equal(model.versionVisible, false)
  assert.equal(model.channels[0].coverage, 3)
  assert.deepEqual(model.channels[0].values, { storePv: 12, users: 0, newDevices: 0, iapNet: 5 })
  assert.ok(model.notes.some((note) => note.includes('最近一日值不是期间总人数')))
  assert.ok(model.notes.some((note) => note.includes('内购净收入为平台原值')))
  const html = renderDashboardHtml({ name: '线上测试', report })
  assert.match(html, /内购净收入（平台原值）/)
  assert.match(html, /2025-03-03 · 当日值 · 日去重活跃设备/)
  assert.match(html, /2025-03-03 · 平台原值 · 单位未确认/)
  assert.match(html, /TapTap 线上/)
  assert.match(html, /覆盖 3\/3 天/)
  assert.match(html, /按商店浏览量排序/)
  assert.match(html, /<th scope="col" class="num metric-col metric-iapNet">内购净收入（平台原值）<\/th>/)
  assert.match(html, /default-src 'none'; style-src 'unsafe-inline'/)
  assert.equal((html.match(/<script/gi) || []).length, 0)
  assert.doesNotMatch(html, /https?:\/\/|<link\b/i)
  assert.doesNotMatch(html, /¥|广告收入|到账/)
  assert.doesNotMatch(html, /<span class="figure">7<\/span>|<span class="figure">3<\/span>|<span class="figure">8<\/span>/)
})

test('an unavailable account suggests how to inspect the binding without leaking provider details', () => {
  const result = baseReceipt()
  result.items[0] = { channel: 'taptap', ok: false, reason: 'PRIVATE', reads: [] }
  assert.throws(() => onlineTapTapReport(result), (error) =>
    error.code === 'ONLINE_QUERY_FAILED' && /data tools/.test(error.message) && !error.message.includes('PRIVATE'))
})

test('partial store coverage is visible and missing device days keep the last actual date', () => {
  const result = baseReceipt()
  const store = result.items[0].reads.find((item) => item.key === 'store')
  store.value.rows = [
    { day: dates[0], storePv: 5 },
    { day: dates[1], storePv: 4 },
  ]
  const model = buildDashboard(onlineTapTapReport(result), { name: '线上测试' })
  const metric = model.metrics.find((item) => item.id === 'storePv')
  assert.equal(metric.total, 9)
  assert.equal(metric.covered, 2)
  assert.equal(metric.meta, '有记录日合计 · 覆盖 2/3 天')
  result.items[0].reads.find((item) => item.key === 'device').value.rows.pop()
  const device = buildDashboard(onlineTapTapReport(result)).metrics.find((item) => item.id === 'users')
  assert.ok(device.meta.startsWith('2025-03-02'))
})

test('online zero rows stay recorded zeroes, not empty or missing', () => {
  const result = baseReceipt()
  result.items[0].reads = [
    read('device', dates.map((day) => ({ day, users: 0, newDevices: 0 }))),
    read('store', dates.map((day) => ({ day, storePv: 0 }))),
    read('iap', dates.map((day) => ({ day, iapNet: 0 }))),
  ]
  const report = onlineTapTapReport(result)
  const model = buildDashboard(report, { name: '线上测试' })
  assert.equal(model.empty, null)
  assert.deepEqual(model.metrics.map((metric) => metric.total), [0, 0, 0, 0])
  assert.equal(model.channels[0].coverage, 3)
  const html = renderDashboardHtml({ name: '线上测试', report })
  assert.match(html, /<span class="figure">0<\/span>/)
  assert.doesNotMatch(html, /没有返回可展示的读数|空报不会按 0 计/)
})

test('online empty reads render an explicit empty state, never a zero-filled report', () => {
  const report = onlineTapTapReport(emptyReceipt())
  const model = buildDashboard(report, { name: '线上测试' })
  assert.equal(report.rows.length, 0)
  assert.equal(model.empty.reason, 'online-empty')
  const html = renderDashboardHtml({ name: '线上测试', report })
  assert.match(html, /TapTap 线上查询成功，但这个范围没有返回可展示的读数。/)
  assert.match(html, /空报不会按 0 计/)
  assert.match(html, /TapTap 线上/)
  assert.doesNotMatch(html, /<table|<svg|class="metric"|class="figure"/)
})

test('a failed supported read is rejected and writes no report; an empty partial read is omitted with a note', async (t) => {
  const failed = baseReceipt()
  const store = failed.items[0].reads.find((item) => item.key === 'store')
  store.status = 'failed'
  store.failure = { code: 'TAP_METRIC', reason: 'TapTap 未返回预期指标或日期' }
  delete store.value
  failed.ok = false
  failed.items[0].ok = false
  assert.throws(() => onlineTapTapReport(failed), (error) =>
    error.code === 'ONLINE_QUERY_FAILED' && /TapTap 线上读取失败：store（TAP_METRIC）/.test(error.message))

  const missing = baseReceipt()
  missing.items[0].reads = missing.items[0].reads.filter((item) => item.key !== 'store')
  assert.throws(() => onlineTapTapReport(missing), /缺少读取项：store/)

  const { root } = project(t)
  await assert.rejects(dashboardCommand({ root, online: true, to: 'taptap', days: 3, end: dates[2], 'no-open': true }, {
    dataCommand: async () => failed,
  }), /TapTap 线上读取失败：store/)
  assert.equal(fs.existsSync(path.join(root, '.lightfold', 'online-test', 'dashboard')), false)

  const partial = baseReceipt()
  const partialStore = partial.items[0].reads.find((item) => item.key === 'store')
  partialStore.status = 'empty'
  delete partialStore.value
  const model = buildDashboard(onlineTapTapReport(partial), { name: '线上测试' })
  assert.deepEqual(model.metrics.map((metric) => metric.id), ['users', 'newDevices', 'iapNet'])
  assert.ok(model.notes.some((note) => note.includes('空报或未提供、未按 0 计：商店浏览量')))
})

test('unsupported read failures are surfaced as a warning; unsupported successful reads are left unshown', () => {
  const result = baseReceipt()
  result.items[0].reads.push(
    { key: 'retention', status: 'failed', failure: { code: 'TAP_METRIC' } },
    { key: 'favorites', status: 'read', value: { rows: dates.map((day) => ({ day, favorites: 9 })) } },
  )
  result.ok = false
  result.items[0].ok = false
  const report = onlineTapTapReport(result)
  const model = buildDashboard(report, { name: '线上测试' })
  assert.deepEqual(model.metrics.map((metric) => metric.id), ['storePv', 'users', 'newDevices', 'iapNet'])
  assert.ok(model.notes.some((note) => note.includes('部分未展示指标查询失败：retention（TAP_METRIC）')))
  const html = renderDashboardHtml({ name: '线上测试', report })
  assert.match(html, /retention（TAP_METRIC）/)
  assert.doesNotMatch(html, /收藏|favorites/)
})

test('negative iapNet stays raw and uses a signed zero-centered axis', () => {
  const result = baseReceipt()
  const iap = result.items[0].reads.find((item) => item.key === 'iap')
  iap.value.rows = [
    { day: dates[0], iapNet: 0 },
    { day: dates[1], iapNet: -2 },
    { day: dates[2], iapNet: -5 },
  ]
  const report = onlineTapTapReport(result)
  const model = buildDashboard(report, { name: '线上测试' })
  const metric = model.metrics.find((item) => item.id === 'iapNet')
  assert.equal(metric.total, -5)
  const scale = niceScale(0, 'count', -5)
  assert.ok(scale.ticks.includes(-5) && scale.ticks.includes(0))
  const html = renderDashboardHtml({ name: '线上测试', report })
  assert.match(html, /<span class="figure">-5<\/span>/)
  assert.match(html, />-5<\/text>/)
  assert.doesNotMatch(html, /¥/)
})

test('online command requires explicit taptap/live scope and never opens the ledger', async (t) => {
  const { root } = project(t)
  let calls = 0
  const fake = async (args, opts) => {
    calls++
    assert.deepEqual(args, [])
    assert.equal(opts.online, true)
    assert.equal(opts.to, 'taptap')
    assert.equal(opts.source, 'live')
    assert.equal(opts.days, 3)
    assert.equal(opts.end, dates[2])
    return baseReceipt()
  }
  const result = await dashboardCommand({ root, online: true, to: 'taptap', source: 'live', days: 3, end: dates[2], 'no-open': true }, { dataCommand: fake })
  assert.equal(calls, 1)
  assert.equal(result.source, 'live')
  assert.deepEqual(result.channels, ['taptap'])
  assert.equal(result.start, dates[0])
  assert.equal(result.end, dates[2])
  assert.equal(result.days, 3)
  assert.match(path.basename(result.path), /^dashboard-online-/)
  assert.equal(fs.statSync(result.path).mode & 0o777, 0o600)
  assert.equal(fs.existsSync(path.join(root, '.lightfold', 'online-test', 'local.sqlite')), false)
  assert.match(fs.readFileSync(result.path, 'utf8'), /TapTap 线上/)

  await assert.rejects(dashboardCommand({ root, online: true, 'no-open': true }, { dataCommand: fake }), /--to taptap 单渠道/)
  await assert.rejects(dashboardCommand({ root, online: true, to: 'wechat', 'no-open': true }, { dataCommand: fake }), /--to taptap 单渠道/)
  await assert.rejects(dashboardCommand({ root, online: true, to: 'taptap', source: 'preview', 'no-open': true }, { dataCommand: fake }), /--source live/)
  assert.equal(calls, 1)
})

test('CLI has the online switch and rejects missing --to taptap without querying', (t) => {
  const { root } = project(t)
  const cli = spawnSync(process.execPath, [bin, 'dashboard', '--root', root, '--online', '--json', '--no-open'], {
    encoding: 'utf8', env: { ...process.env, CI: '1' },
  })
  assert.equal(cli.status, 1)
  const parsed = JSON.parse(cli.stdout)
  assert.equal(parsed.ok, false)
  assert.equal(parsed.code, 'INVALID_ARGUMENT')
  assert.ok(parsed.fields.includes('online'))
  assert.equal(fs.existsSync(path.join(root, '.lightfold')), false)
})

test('fractional net revenue keeps its sign and raw precision while counts must be integers', () => {
  const receipt = baseReceipt()
  const reads = receipt.items[0].reads
  reads.find((r) => r.key === 'iap').value.rows.at(-1).iapNet = -1.25
  const html = renderDashboardHtml({ name: 'test', report: onlineTapTapReport(receipt) })
  assert.match(html, /class="figure">-1\.25<\/span>/)
  assert.match(html, /2025-03-03 · -1\.25<\/title>/)
  assert.match(html, /metric-iapNet">-1\.25<\/td>/)
  reads.find((r) => r.key === 'store').value.rows.at(-1).storePv = 0.5
  assert.throws(() => onlineTapTapReport(receipt), { code: 'ONLINE_DATA' })
})

test('empty metrics with a partial query failure cannot produce a successful empty dashboard', () => {
  const receipt = emptyReceipt()
  receipt.items[0].reads.push({ key: 'retention', status: 'failed' })
  assert.throws(() => onlineTapTapReport(receipt), { code: 'ONLINE_QUERY_FAILED' })
})
