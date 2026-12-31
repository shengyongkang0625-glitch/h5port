import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { home, day, dateBefore } from '../lib/core.mjs'
import { dataCommand } from '../lib/data.mjs'
import { dashboardCommand, openReport } from '../lib/dashboard.mjs'
import {
  buildDashboard, renderDashboardHtml, escapeHtml, formatMoney, lineSegments, niceScale, tickIndices,
} from '../lib/dashboard-render.mjs'

const bin = path.join(home, 'bin/lightfold.mjs')
const id = 'test-game'

function fixture(t, { name = '测试游戏', channels = ['wechat', 'taptap'], config = {} } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-dashboard-')))
  const root = path.join(dir, 'game')
  fs.mkdirSync(root)
  const channelConfig = {
    wechat: { appId: 'SECRET-WX-APP', adUnitId: 'SECRET-AD-UNIT' },
    taptap: { devId: 'SECRET-DEV', appId: 'SECRET-TAP-APP' },
    bilibili: { slug: 'test-game', toyId: 'SECRET-TOY' },
    leyuan: { reviewedSha256: 'SECRET-LEYUAN' },
    toutiao: { appId: 'SECRET-TT-APP' },
  }
  fs.writeFileSync(path.join(root, 'lightfold.json'), JSON.stringify({
    id, name, version: '1.0.0', source: 'index.html', orientation: 'portrait',
    channels: Object.fromEntries(channels.map((channel) => [channel, channelConfig[channel]])),
    ...config,
  }))
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>local fixture</title>')
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return { dir, root }
}

function event(channel, version, at, name, suffix, uid = 'sample-uid-LEAK', sid = 'sample-sid-LEAK') {
  return {
    channel, version, at, name,
    id: 'sample-event-LEAK-' + suffix,
    uid, sid,
  }
}

function plays(channel, version, date, count, prefix) {
  return Array.from({ length: count }, (_, index) => {
    const minute = index % 60
    const hour = 10 + Math.floor(index / 60)
    return event(channel, version, date + 'T' + String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0') + ':00+08:00', 'game_start', prefix + '-' + index)
  })
}

function seed(root, source, snapshot) {
  const file = path.join(path.dirname(root), 'snapshot.json')
  fs.writeFileSync(file, JSON.stringify({ game: id, source, ...snapshot }))
  return dataCommand(['import', file], { source, root })
}

const mainRows = [
  { day: '2025-03-01', channel: 'wechat', version: '1.2.0', impressions: 100, revenueFen: 250, visits: 10 },
  { day: '2025-03-02', channel: 'wechat', version: '1.2.0', impressions: 0, revenueFen: 0, visits: 5 },
  { day: '2025-03-04', channel: 'wechat', version: '1.2.0', impressions: 120, revenueFen: 300, visits: 10 },
  { day: '2025-03-01', channel: 'taptap', version: '2.0.0', impressions: 200, revenueFen: 400, visits: 20 },
  { day: '2025-03-04', channel: 'taptap', version: '2.0.0', impressions: 250, revenueFen: 500, visits: 20 },
  { day: '2025-03-01', channel: 'bilibili', version: 'unknown', visits: 7, users: 5 },
  { day: '2025-03-04', channel: 'bilibili', version: 'unknown', visits: 7, users: 6 },
  { day: '2025-03-01', channel: 'leyuan', version: 'unknown', impressions: 0, revenueFen: 0, visits: 7 },
]
const mainEvents = [
  ...plays('wechat', '1.2.0', '2025-03-01', 3, 'wx-a'),
  ...plays('wechat', '1.2.0', '2025-03-04', 3, 'wx-b'),
  ...plays('taptap', '2.0.0', '2025-03-01', 5, 'tt-a'),
  ...plays('taptap', '2.0.0', '2025-03-04', 6, 'tt-b'),
  event('wechat', '1.2.0', '2025-03-02T09:00:00+08:00', 'session_start', 'session-zero'),
]
const mainOpts = { source: 'preview', days: 5, end: '2025-03-05', 'no-open': true }

function mainFixture(t, options = {}) {
  const result = fixture(t, { channels: ['wechat', 'taptap', 'bilibili', 'leyuan', 'toutiao'], ...options })
  seed(result.root, 'preview', { rows: mainRows, events: mainEvents })
  return result
}

test('pure helpers keep missing days apart, zero on the zero axis and money in fen', () => {
  assert.deepEqual(lineSegments([650, 0, null, 800, null]), [[0, 1], [3]])
  assert.deepEqual(lineSegments([null, null]), [])
  assert.deepEqual(lineSegments([0]), [[0]])
  assert.deepEqual(niceScale(0, 'money'), { max: 100, step: 100, ticks: [0, 100] })
  assert.deepEqual(niceScale(0, 'count'), { max: 1, step: 1, ticks: [0, 1] })
  const signed = niceScale(0, 'count', -5)
  assert.equal(signed.ticks.at(-1), 0)
  assert.ok(signed.ticks.includes(-5))
  const mixed = niceScale(10, 'count', -5)
  assert.ok(mixed.ticks[0] < 0 && mixed.ticks.includes(0) && mixed.ticks.at(-1) >= 10)
  assert.equal(niceScale(1450, 'money').ticks[0], 0)
  assert.ok(niceScale(1450, 'money').max >= 1450)
  assert.equal(niceScale(5960, 'count').ticks[0], 0)
  assert.deepEqual(tickIndices(1, 7), [0])
  assert.deepEqual(tickIndices(5, 7), [0, 1, 2, 3, 4])
  assert.equal(tickIndices(30, 5)[0], 0)
  assert.equal(tickIndices(30, 5).at(-1), 29)
  assert.equal(formatMoney(50510), '¥505.10')
  assert.equal(formatMoney(0), '¥0.00')
  assert.equal(escapeHtml('<script>&"\''), '&lt;script&gt;&amp;&quot;&#39;')
})

test('money axes keep cents on 250-fen ticks instead of truncating to whole yuan', () => {
  const report = {
    source: 'preview', start: '2025-03-01', end: '2025-03-01', days: 1,
    totals: { revenueFen: 750 },
    trend: [{ day: '2025-03-01', revenueFen: 750 }],
    rows: [{ day: '2025-03-01', channel: 'wechat', version: 'unknown' }],
    channels: [{ channel: 'wechat', revenueFen: 750 }],
  }
  assert.deepEqual(niceScale(750, 'money'), { max: 750, step: 250, ticks: [0, 250, 500, 750] })
  const html = renderDashboardHtml({ name: '刻度检查', report })
  assert.match(html, />¥2\.50<\/text>/)
  assert.match(html, />¥7\.50<\/text>/)
  assert.doesNotMatch(html, />¥2<\/text>|>¥7<\/text>/)
})

test('report model uses only evidence: zero is kept, missing is null, coverage is explicit', async (t) => {
  const { root } = mainFixture(t)
  const result = await dashboardCommand({ root, ...mainOpts, open: undefined }, { open: () => { throw Error('opener must not run') } })
  assert.deepEqual(Object.keys(result).sort(), ['channels', 'days', 'end', 'path', 'source', 'start'])
  assert.equal(result.source, 'preview')
  assert.equal(result.start, '2025-03-01')
  assert.equal(result.end, '2025-03-05')
  assert.equal(result.days, 5)
  assert.deepEqual(result.channels, ['wechat', 'taptap', 'bilibili', 'leyuan', 'toutiao'])
  assert.ok(result.path.startsWith(path.join(root, '.lightfold', id, 'dashboard') + path.sep))
  const html = fs.readFileSync(result.path, 'utf8')
  assert.match(html, /预览数据/)
  assert.match(html, /实际日期<\/span><span class="actual-range">2025-03-01 — 2025-03-05/)
  // 650 + 0 + 800 fen. The zero day stays zero; the missing day stays a gap.
  assert.match(html, /¥<\/span><span class="figure">14\.50<\/span>/)
  assert.match(html, /<span class="figure">670<\/span><span class="unit">次<\/span>/)
  assert.match(html, /<span class="figure">17<\/span><span class="unit">次<\/span>/)
  assert.match(html, /<span class="figure">86<\/span><span class="unit">次<\/span>/)
  assert.match(html, /覆盖 3\/5 天/)
  assert.doesNotMatch(html, /部分|kpi-basis|channel-tag|<footer|<span class="kpi-meta">/)
  assert.doesNotMatch(html, /不跨天或跨渠道累加去重人数|版本仅在|无值置后/)
  assert.match(html, /¥0\.00/)
  assert.match(html, /<td class="num metric-col[^"]*">0<\/td>/)
  assert.match(html, /aria-label="未提供">—<\/span>/)
  assert.match(html, /无记录/)
  assert.match(html, /1\.2\.0/)
  assert.match(html, /2\.0\.0/)
  assert.match(html, /— 表示未提供，不按 0 计。/)
  assert.match(html, /不等同于结算或回款/)
  // The zero day and the gap are both present in the drillable data points.
  assert.match(html, /2025-03-02 · ¥0\.00/)
  assert.match(html, /2025-03-01 · ¥6\.50/)
  assert.match(html, /2025-03-04 · ¥8\.00/)
  assert.doesNotMatch(html, /2025-03-05 · /)
})

test('dashboard HTML is self-contained, script-free and never carries raw events or bindings', async (t) => {
  const { root } = mainFixture(t, { name: '测试</h1><script>alert(1)</script>' })
  const result = await dashboardCommand({ root, ...mainOpts }, { open: () => { throw Error('opener must not run') } })
  const html = fs.readFileSync(result.path, 'utf8')
  assert.match(html, /^<!doctype html>/)
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'/)
  assert.equal((html.match(/<script/gi) || []).length, 0)
  assert.equal((html.match(/<style/gi) || []).length, 1)
  assert.equal((html.match(/<link/gi) || []).length, 0)
  assert.doesNotMatch(html, /https?:\/\//i)
  assert.doesNotMatch(html, /\b(?:src|href)=/i)
  assert.doesNotMatch(html, /@import|url\(|fetch\(|XMLHttpRequest|WebSocket|EventSource/i)
  assert.doesNotMatch(html, /SECRET/)
  assert.doesNotMatch(html, /LEAK/)
  assert.doesNotMatch(html, /sample-event|sample-uid|sample-sid/)
  assert.ok(!html.includes('<script>alert(1)</script>'))
  assert.match(html, /&lt;\/h1&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /<title>Lightfold · 测试&lt;\/h1&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt; · 经营快照<\/title>/)
})

test('single-day charts keep a visible point at zero; gaps never draw a connecting line', async (t) => {
  const { root } = mainFixture(t)
  // 2025-03-02 has a measured zero for ad revenue, impressions and plays.
  const zero = await dashboardCommand({ root, source: 'preview', days: 1, end: '2025-03-02', 'no-open': true })
  const zeroHtml = fs.readFileSync(zero.path, 'utf8')
  assert.match(zeroHtml, /<circle class="trend-point is-last" cx="[^"]+" cy="218\.00"/)
  assert.match(zeroHtml, /<circle class="trend-point is-last" cx="[^"]+" cy="194\.00"/)
  assert.equal((zeroHtml.match(/class="trend-point/g) || []).length, 8)
  assert.equal((zeroHtml.match(/class="trend-line"/g) || []).length, 0)
  assert.match(zeroHtml, /<title>2025-03-02 · ¥0\.00<\/title>/)
  assert.match(zeroHtml, /2025-03-02 · 0 次/)
  // Five-day window: revenue is [650, 0, null, 800, null]. Only 03-01→03-02 is
  // connected; 03-04 is an isolated point after the missing day, not bridged.
  const five = await dashboardCommand({ root, ...mainOpts })
  const html = fs.readFileSync(five.path, 'utf8')
  const revenue = html.match(/data-metric="revenue"[\s\S]*?<\/figure>/)[0]
  const pathData = revenue.match(/<path class="trend-line" d="([^"]+)"/)[1]
  assert.equal((pathData.match(/M/g) || []).length, 1)
  assert.equal((pathData.match(/L/g) || []).length, 1)
  assert.equal((revenue.match(/class="trend-point/g) || []).length, 6)
  assert.doesNotMatch(pathData, /2025-03-04/)
})

test('only evidence-backed columns and switches appear; a one-field report stays static and hides versions', async (t) => {
  const { root } = fixture(t, { channels: ['bilibili'] })
  seed(root, 'preview', { rows: [{ day: '2025-03-01', channel: 'bilibili', version: 'unknown', visits: 7, users: 5 }] })
  const result = await dashboardCommand({ root, source: 'preview', days: 1, end: '2025-03-01', 'no-open': true })
  const html = fs.readFileSync(result.path, 'utf8')
  assert.match(html, /<span class="figure">7<\/span><span class="unit">次<\/span>/)
  assert.doesNotMatch(html, /用户|新增设备|unique/i)
  assert.equal((html.match(/class="metric-input"/g) || []).length, 0)
  assert.match(html, /<label class="metric is-default">/)
  assert.match(html, /<figure class="chart-panel is-default" data-metric="visits">/)
  assert.doesNotMatch(html, /<th scope="col" class="num">版本<\/th>/)
  assert.doesNotMatch(html, /<span class="version"/)
  assert.match(html, /按访问量排序/)
  assert.match(html, /<table class="single-metric">/)
})

test('coverage appears once per visible view and follows the selected metric', async (t) => {
  const { root } = fixture(t, { channels: ['wechat'] })
  seed(root, 'preview', {
    rows: [
      { day: '2025-03-01', channel: 'wechat', version: '1.0.0', impressions: 100, revenueFen: 250, visits: 10 },
      { day: '2025-03-02', channel: 'wechat', version: '1.0.0', visits: 5 },
    ],
  })
  const result = await dashboardCommand({ root, source: 'preview', days: 2, end: '2025-03-02', 'no-open': true })
  const html = fs.readFileSync(result.path, 'utf8')
  const kpis = html.match(/<div class="metrics[\s\S]*?<\/div><div class="charts">/)[0]
  assert.doesNotMatch(kpis, /覆盖|部分|口径|人民币元/)
  const panels = Object.fromEntries([...html.matchAll(/<figure class="chart-panel[^"]*" data-metric="([^"]+)">([\s\S]*?)<\/figure>/g)]
    .map((match) => [match[1], match[2]]))
  assert.match(panels.revenue, /<span class="chart-coverage">覆盖 1\/2 天<\/span>/)
  assert.match(panels.impressions, /<span class="chart-coverage">覆盖 1\/2 天<\/span>/)
  assert.match(panels.visits, /<span class="chart-coverage">覆盖 2\/2 天<\/span>/)
  assert.equal((kpis.match(/覆盖/g) || []).length, 0)
  // Only the selected chart is displayed; the coverage text moves with the radio.
  assert.match(html, /#m-visits:checked~\.upper \.chart-panel\[data-metric="visits"\]\{display:block\}/)
  assert.doesNotMatch(html, /断点不补零/)
})

test('390px table shows channel, coverage and only the selected metric; desktop keeps every column', async (t) => {
  const { root } = mainFixture(t)
  const result = await dashboardCommand({ root, ...mainOpts })
  const html = fs.readFileSync(result.path, 'utf8')
  for (const metric of ['revenue', 'impressions', 'plays', 'visits']) {
    assert.match(html, new RegExp('<th scope="col" class="num metric-col metric-' + metric + '">'))
    assert.match(html, new RegExp('<td class="num metric-col metric-' + metric + '">'))
    assert.match(html, new RegExp('#m-' + metric + ':checked~\\.channels \\.metric-col\\.metric-' + metric + '\\{display:table-cell\\}'))
  }
  assert.match(html, /<th scope="col" class="num version-col">版本<\/th>/)
  assert.match(html, /\.table-wrap \.metric-col,\.table-wrap \.version-col\{display:none\}/)
  assert.match(html, /\.table-wrap table\.single-metric \.metric-col\{display:table-cell\}/)
  assert.match(html, /table\{min-width:0;width:100%;table-layout:fixed\}/)
  assert.match(html, /thead \.channel-col\{width:44%\}/)
  assert.match(html, /thead \.coverage-col\{width:24%\}/)
  assert.match(html, /thead \.metric-col\{width:32%\}/)
  assert.doesNotMatch(html, /min-width:620px|position:sticky/)
  // Radios sit before both sections, so one click keeps the chart and the table column in sync.
  assert.ok(html.indexOf('id="m-visits"') < html.indexOf('<section class="channels"'))
  assert.match(html, /#m-visits:checked~\.channels \.metric-col\.metric-visits\{display:table-cell\}/)
})

test('local dashboard without --to uses only the currently configured project channels', async (t) => {
  const { root } = fixture(t, { channels: ['wechat', 'taptap'] })
  seed(root, 'preview', {
    rows: [
      { day: '2025-03-01', channel: 'wechat', version: '1.0.0', visits: 700, impressions: 100, revenueFen: 250 },
      { day: '2025-03-01', channel: 'taptap', version: '1.0.0', visits: 20, impressions: 200, revenueFen: 400 },
    ],
  })
  const configFile = path.join(root, 'lightfold.json')
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'))
  delete config.channels.wechat
  fs.writeFileSync(configFile, JSON.stringify(config))
  const result = await dashboardCommand({ root, source: 'preview', days: 1, end: '2025-03-01', 'no-open': true })
  assert.deepEqual(result.channels, ['taptap'])
  const html = fs.readFileSync(result.path, 'utf8')
  assert.doesNotMatch(html, /微信小游戏|<span class="figure">720<\/span>/)
  assert.match(html, /<span class="figure">4\.00<\/span>/)
  assert.match(html, /<span class="figure">20<\/span><span class="unit">次<\/span>/)
})

test('--to narrows the dashboard to the selected channel and keeps live/preview scoped', async (t) => {
  const { root } = mainFixture(t)
  const cli = spawnSync(process.execPath, [bin, 'dashboard', '--root', root, '--source', 'preview', '--to', 'taptap', '--days', '5', '--end', '2025-03-05', '--no-open', '--json'], {
    encoding: 'utf8', env: { ...process.env, CI: '1' },
  })
  assert.equal(cli.status, 0, cli.stderr)
  const result = JSON.parse(cli.stdout)
  assert.deepEqual(result.channels, ['taptap'])
  const html = fs.readFileSync(result.path, 'utf8')
  assert.doesNotMatch(html, /微信小游戏|B 站 Toy|抖音小游戏/)
  assert.match(html, /¥<\/span><span class="figure">9\.00<\/span>/)
  assert.doesNotMatch(html, /¥<\/span><span class="figure">14\.50<\/span>/)
})

test('users alone are not turned into a total; live and preview never share rows', async (t) => {
  const { root } = fixture(t, { channels: ['wechat'] })
  seed(root, 'preview', { rows: [{ day: '2025-03-01', channel: 'wechat', version: '1.0.0', users: 9 }] })
  const noMetrics = await dashboardCommand({ root, source: 'preview', days: 1, end: '2025-03-01', 'no-open': true })
  const noMetricsHtml = fs.readFileSync(noMetrics.path, 'utf8')
  assert.match(noMetricsHtml, /这个范围有记录，但没有可用于这张看板的汇总指标。/)
  assert.match(noMetricsHtml, /lightfold data --source preview --root \./)
  assert.doesNotMatch(noMetricsHtml, /<table|<svg|class="metric"/)
  const live = await dashboardCommand({ root, source: 'live', days: 1, end: '2025-03-01', 'no-open': true })
  const liveHtml = fs.readFileSync(live.path, 'utf8')
  assert.match(liveHtml, /正式数据/)
  assert.match(liveHtml, /这个范围还没有本地记录。/)
  assert.match(liveHtml, /lightfold data import rows\.json --source live --root \./)
  assert.doesNotMatch(liveHtml, /预览数据/)
  const preview = await dashboardCommand({ root, source: 'preview', days: 1, end: '2025-03-01', 'no-open': true })
  assert.match(fs.readFileSync(preview.path, 'utf8'), /预览数据/)
})

test('empty state is one explanation and one next step, with no sample-filled table', async (t) => {
  const { root } = fixture(t, { channels: ['wechat', 'taptap'] })
  const result = await dashboardCommand({ root, source: 'preview', days: 7, end: '2025-03-02', 'no-open': true })
  const html = fs.readFileSync(result.path, 'utf8')
  assert.match(html, /这个范围还没有本地记录。/)
  assert.match(html, /<code>lightfold data import rows\.json --source preview --root \. &amp;&amp; lightfold dashboard --root \. --source preview<\/code>/)
  assert.doesNotMatch(html, /重新打开|这张看板/)
  assert.doesNotMatch(html, /<table|<svg|class="metric"|渠道对照/)
  assert.equal((html.match(/class="empty-message"/g) || []).length, 1)
  assert.equal((html.match(/class="empty-next"/g) || []).length, 1)
  assert.match(html, /预览数据/)
})

test('default range is seven days; opening is opt-in to the flag and no file is overwritten', async (t) => {
  const { root } = fixture(t, { channels: ['wechat'] })
  const opened = []
  const live = await dashboardCommand({ root, 'no-open': undefined }, { open: (file) => { opened.push(file); return true } })
  assert.equal(live.source, 'live')
  assert.equal(live.end, dateBefore(1))
  assert.equal(live.start, dateBefore(7))
  assert.equal(live.days, 7)
  assert.equal(opened.length, 1)
  assert.equal(opened[0], live.path)
  const preview = await dashboardCommand({ root, source: 'preview', 'no-open': true }, { open: () => { throw Error('must not open') } })
  assert.equal(preview.source, 'preview')
  assert.equal(preview.end, day())
  assert.equal(preview.start, dateBefore(6))
  const first = fs.readFileSync(live.path)
  const again = await dashboardCommand({ root, ...mainOpts }, { open: () => { throw Error('must not open') } })
  assert.notEqual(again.path, live.path)
  assert.deepEqual(fs.readFileSync(live.path), first)
  assert.equal(fs.statSync(again.path).mode & 0o777, 0o600)
  assert.equal(fs.statSync(path.dirname(again.path)).mode & 0o777, 0o700)
})

test('invalid sources, ranges and channels are rejected before any report is written', async (t) => {
  const { root } = fixture(t, { channels: ['wechat'] })
  await assert.rejects(dashboardCommand({ root, source: 'staging', 'no-open': true }), /--source live 或 preview/)
  await assert.rejects(dashboardCommand({ root, source: 'preview', days: 0, 'no-open': true }), /天数和截止日/)
  await assert.rejects(dashboardCommand({ root, source: 'preview', days: 367, 'no-open': true }), /天数和截止日/)
  await assert.rejects(dashboardCommand({ root, source: 'preview', end: '2999-01-01', 'no-open': true }), /天数和截止日/)
  await assert.rejects(dashboardCommand({ root, source: 'preview', days: 1, end: '2025-03-02', to: 'unknown', 'no-open': true }), /渠道无效或重复/)
  assert.equal(fs.existsSync(path.join(root, '.lightfold', id, 'dashboard')), false)
})

test('a symlinked report directory is refused instead of following it outside the project', async (t) => {
  const { root, dir } = fixture(t, { channels: ['wechat'] })
  const outside = path.join(dir, 'outside')
  fs.mkdirSync(path.join(root, '.lightfold', id), { recursive: true })
  fs.mkdirSync(outside)
  fs.symlinkSync(outside, path.join(root, '.lightfold', id, 'dashboard'))
  await assert.rejects(dashboardCommand({ root, source: 'preview', 'no-open': true }), /符号链接|安全/)
  assert.deepEqual(fs.readdirSync(outside), [])
})

test('CLI --no-open --json returns path and scope, and help describes the local boundaries', async (t) => {
  const { root } = mainFixture(t)
  const cli = spawnSync(process.execPath, [bin, 'dashboard', '--root', root, '--source', 'preview', '--days', '5', '--end', '2025-03-05', '--no-open', '--json'], {
    encoding: 'utf8', env: { ...process.env, CI: '1' },
  })
  assert.equal(cli.status, 0, cli.stderr)
  assert.equal(cli.stderr, '')
  const result = JSON.parse(cli.stdout)
  assert.deepEqual(Object.keys(result).sort(), ['channels', 'days', 'end', 'path', 'source', 'start'])
  assert.equal(result.source, 'preview')
  assert.equal(result.start, '2025-03-01')
  assert.equal(result.end, '2025-03-05')
  assert.equal(result.days, 5)
  assert.deepEqual(result.channels, ['wechat', 'taptap', 'bilibili', 'leyuan', 'toutiao'])
  assert.ok(fs.statSync(result.path).isFile())
  assert.equal(fs.statSync(result.path).mode & 0o777, 0o600)
  const help = spawnSync(process.execPath, [bin, 'dashboard', '--help'], { encoding: 'utf8', env: { ...process.env, CI: '1' } })
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /lightfold dashboard --root PROJECT/)
  assert.match(help.stdout, /--no-open 只生成本机 HTML/)
  assert.match(help.stdout, /离线默认使用当前工程已配置的渠道/)
  assert.match(help.stdout, /--online 仅支持 --to taptap 单渠道/)
  assert.doesNotMatch(help.stdout, /不读取凭据/)
  assert.match(help.stdout, /不进入发布包/)
})

test('openReport uses a platform opener without a shell and tolerates unsupported platforms', () => {
  const calls = []
  const fake = (command, args, options) => {
    calls.push({ command, args, options })
    return { on() {}, unref() {} }
  }
  assert.equal(openReport('/tmp/a b.html', { platform: 'darwin', spawnImpl: fake }), true)
  assert.equal(calls[0].command, 'open')
  assert.deepEqual(calls[0].args, ['/tmp/a b.html'])
  assert.equal(calls[0].options.detached, true)
  assert.equal(openReport('/tmp/x.html', { platform: 'linux', spawnImpl: fake }), true)
  assert.equal(calls[1].command, 'xdg-open')
  assert.equal(openReport('/tmp/x.html', { platform: 'plan9', spawnImpl: fake }), false)
})
