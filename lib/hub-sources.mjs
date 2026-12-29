import { reportProfile, tokenFor, validTarget } from './report-profile.mjs'
import { wxTrend, wxRetain } from './wx-trend.mjs'
import { wxGameAnalysis } from './wx-game-analysis.mjs'
import { toyReport, toyRows } from './toy-account.mjs'
import { dymgReady, dymgStats, ttAds } from './dy-report.mjs'
export { ttAds, toyRows, tokenFor }
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { executable, run, wxAds, native, tapStats, evaluateTap } from './adapters.mjs'
import { assert, day, dateBefore, validDay, numeric, hash } from './core.mjs'
export const capabilities = {
  taptap: {
    versions: 'H5 版本列表',
    service: '广告条件',
    device: '活跃与新增设备',
    retention: '平台留存',
    conversion: '小游戏启动率',
    duration: '游戏时长均值',
    store: '商店浏览量',
    favorites: '商店收藏',
    iap: '小游戏内购支付、退款和收入',
    marketing: '商店广告投放效果',
    rep: 'REP 推广收益',
    launcher: '小游戏启动按钮完成率',
    sign: '签到活动',
    news: '更新动态',
    gallery: '图片征集活动',
  },
  wechat: { ads: '流量主曝光与收入' },
  toutiao: { ads: '分成后收入与展示' },
  bilibili: { toy: 'Toy 浏览量与访客' },
  leyuan: { listing: '233 H5 作品版本' },
  douyin: { status: '小站任务状态' },
}
const metrics = {
  retention: 'mini_ret',
  conversion: 'mini_conversion',
  duration: 'mini_duration',
  store: 'pv',
  favorites: 'favorite',
  iap: 'mini_iap_revenue',
  marketing: 'advertisement',
  rep: 'rep_revenue',
  launcher: 'launcher_button',
}
export const fields = {
  retention: {
    ret_new_active_device_rate_a1d: 'd1',
    ret_new_active_device_rate_a3d: 'd3',
    ret_new_active_device_rate_a7d: 'd7',
  },
  conversion: { mini_app_start_rate: 'startRate' },
  duration: { spend_duration_min_avg: 'durationRaw' },
  store: { pv_from_total: 'storePv' },
  iap: {
    mini_app_iap_fee: 'iapFee',
    mini_app_iap_refund_fee: 'iapRefund',
    mini_app_iap_net_revenue: 'iapNet',
  },
  marketing: { ad_impression: 'adImpression', ad_click: 'adClick', ad_download_and_reserve: 'adConversion' },
  rep: { amount: 'rep' },
  favorites: { favorite: 'favorites' },
  launcher: { mini_app_start_rate: 'launchRate' },
}
const safeCount = (n) => Number.isSafeInteger(n) && n >= 0
const text = (v) => (typeof v === 'string' && /^[\p{L}\d_ .()/（）-]{1,80}$/u.test(v) ? v : null)
export const keyFor = (p, c) => {
  const { app: a, invalid, origin } = reportProfile(p, c)
  return hash(
    JSON.stringify([
      p.cfg.id,
      c,
      ...(['bilibili', 'wechat', 'toutiao'].includes(c) ? [invalid ? 'blocked' : 'account-v15'] : []),
      a.appId,
      a.devId,
      a.toyId,
      a.taskId,
      a.gameId,
      a.packageName,
      ...(a.reportTool || a.gameCode ? [a.reportTool, a.gameCode] : []),
      ...(origin === 'wxStable' ? ['wxStable'] : []),
    ]),
  )
}
export function readiness(p, c) {
  if (!Object.hasOwn(capabilities, c)) return { ready: false, bound: false, reason: '仅手工回执与报表' }
  const { app: a, invalid, reason, ...meta } = reportProfile(p, c)
  const bound = validTarget(a, c)
  const result = { ...meta, bound, ready: false }
  if (invalid) return { ...result, reason }
  if (!bound)
    return {
      ...result,
      reason:
        '缺少 ' +
        ({ taptap: 'devId / appId', bilibili: 'toyId', douyin: 'taskId', leyuan: 'gameCode' }[c] || 'appId'),
    }
  if (reason) return { ...result, reason }
  if (c === 'toutiao' && a.reportTool === 'dymg' && !dymgReady())
    return { ...result, reason: '请配置经校验的 dymg 0.10.0 和 Node 24' }
  if (!['toutiao', 'wechat'].includes(c) && !executable(p, c))
    return {
      ...result,
      reason:
        '缺少 ' +
        { taptap: 'taptap-cli', bilibili: 'toy', douyin: '抖音小站 CLI', leyuan: '233 官方 CLI' }[c],
    }
  return {
    ...result,
    ready: true,
    reason: meta.expiry === 'soon' ? '报表令牌将在一天内过期' : '本机配置就绪',
  }
}
function validateDays(rows, from, end) {
  const seen = new Set()
  for (const r of rows) {
    assert(validDay(r.day) && r.day >= from && r.day <= end && !seen.has(r.day), '日期异常')
    seen.add(r.day)
  }
  return rows.sort((x, y) => x.day.localeCompare(y.day))
}
export function tapSeries(key, value, start, end) {
  assert(
    metrics[key] &&
      value?.metric === metrics[key] &&
      !value.warning &&
      !value.in_error &&
      Array.isArray(value.series),
    '报表口径或警告异常',
  )
  if (value.period && (value.period.start_date !== start || value.period.end_date !== end))
    throw Object.assign(Error('TapTap 日期窗口不符'), { code: 'TAP_METRIC' })
  const rows = validateDays(
    value.series.map(({ timestamp, values }) => {
      const r = { day: timestamp }
      assert(values && typeof values === 'object', '平台数据缺失')
      for (const [k, field] of Object.entries(fields[key])) {
        const n = values[k]
        if (n == null) continue
        if (key === 'retention' && dateBefore(+field.slice(1), end) < timestamp) continue
        assert(
          Number.isFinite(n) &&
            Math.abs(n) <= Number.MAX_SAFE_INTEGER &&
            (n >= 0 || ['iapNet', 'rep', 'iapRefund'].includes(field)) &&
            (['duration', 'iap', 'rep'].includes(key) ||
              (['favorites', 'store', 'marketing'].includes(key) ? safeCount(n) : n <= 100)),
          '平台字段异常',
        )
        r[field] = n
      }
      return r
    }),
    start,
    end,
  ).filter((r) => Object.keys(r).length > 1)
  if (value.series.length && !rows.length && key !== 'retention')
    throw Object.assign(Error('TapTap 缺指标'), { code: 'TAP_METRIC' })
  return rows
}
export async function observe(p, c, key, { days, end, gameTrend }, services = {}) {
  const { app: a } = reportProfile(p, c),
    start = dateBefore(days - 1, end)
  const invoke = services.native || native
  assert(
    p.all.includes(c) &&
      validTarget(a, c) &&
      Object.hasOwn(features(p, c), key) &&
      validDay(end) &&
      end < day() &&
      Number.isInteger(days) &&
      days >= 1 &&
      days <= 90,
    '目标或范围无效',
  )
  let rows
  if (c === 'taptap') {
    if (key === 'device') {
      const value = await invoke(p, c, 'stats', { days, end })
      assert(!value?.warning, '设备日报附有警告')
      rows = tapStats(value, days, end)
    } else if (key === 'versions') {
      const v = await invoke(p, c, 'versions')
      assert(Array.isArray(v.list), '版本数据无效')
      return {
        total: safeCount(v.total) ? v.total : null,
        list: v.list.slice(0, 20).map((r) => ({
          versionId: numeric(r.versionId) ? r.versionId : null,
          release: typeof r.release === 'boolean' ? r.release : null,
          bytes: safeCount(r.bytes) ? r.bytes : null,
          risk: text(r.risk) ?? (safeCount(r.risk) ? r.risk : null),
        })),
      }
    } else if (key === 'service') {
      const ad = await invoke(p, c, 'ad'),
        switches = await invoke(p, c, 'switch')
      if (String(ad.app_id) !== a.appId) throw Object.assign(Error('应用不符'), { code: 'TAP_TARGET' })
      const r = evaluateTap(p, ad, switches)
      return {
        proof: 'application',
        service: text(r.service),
        enabled: r.enabled,
        issues: r.issues.map((s) => (s.startsWith('TapTap 广告服务') ? '广告服务未就绪' : s)),
      }
    } else if (['sign', 'news', 'gallery'].includes(key)) {
      const v = await invoke(p, c, key)
      const list = Array.isArray(v) ? v : [v.list, v.items, v.activities, v.records].find(Array.isArray)
      assert(safeCount(v.total) || list, '未找到活动计数')
      return safeCount(v.total) ? { total: v.total } : { shown: list.length }
    } else {
      const r = await (services.run || run)(
        executable(p, c),
        [
          'dashboard-stats',
          'get',
          '--dev-id',
          a.devId,
          '--app-id',
          a.appId,
          '--data',
          JSON.stringify({ metric: metrics[key], start_date: start, end_date: end }),
          '--json',
        ],
        p.root,
      )
      assert(r.ok && !r.dry_run && r.data.status === 'completed' && r.data.result?.ok !== false, '未完成')
      rows = tapSeries(key, r.data.result, start, end)
    }
  } else if (c === 'leyuan') {
    const v = await (services.list233 || list233)(p)
    assert(Array.isArray(v?.dataList), '作品列表结构异常')
    const matches = v.dataList.filter((i) => String(i.code) === a.gameCode)
    assert(matches.length === 1 && matches[0].gameMarks?.includes(1024), '首批作品未找到相符的 H5 绑定')
    const { version, upgradeVersion } = matches[0]
    assert(text(version) || text(upgradeVersion), '缺版本')
    return { version: text(version), upgradeVersion: text(upgradeVersion) }
  } else if (c === 'bilibili') {
    const target = { ...p, cfg: { ...p.cfg, channels: { ...p.cfg.channels, bilibili: a } } }
    const verified = await toyReport(target, { start, end }, services.toy)
    return { rows: verified.rows, proof: 'owner', pages: verified.pages }
  } else if (c === 'douyin') {
    const v = await invoke(p, c, 'status')
    assert(v.task === a.taskId && (text(v.stage) || text(v.publish)), '任务不符或缺少状态')
    return { stage: text(v.stage), publish: text(v.publish), failed: !!v.fail }
  } else if (c === 'wechat' && key !== 'ads') {
    const query = key === 'wxTrend' ? wxTrend : wxRetain
    const proof = reportProfile(p, c).origin === 'wxStable' ? 'issued' : 'scoped'
    const fetcher = services.fetch || fetch,
      token = tokenFor(p, c)
    const fromGame = async () => {
      const metrics = await wxGameAnalysis(key, days, end, fetcher, token, a.appId)
      return { ...metrics, coverage: metrics.coverage, proof }
    }
    // A one-day generic retention window has no mature cohorts and makes no probe.
    // A game already identified by the trend response has reporting-day metrics.
    if (days === 1 && key === 'wxRetain' && gameTrend) return fromGame()
    try {
      rows = await query(days, end, fetcher, token, a.appId)
    } catch (error) {
      if (error?.code !== 'WX_GAME_ONLY') throw error
      return fromGame()
    }
    return {
      rows: validateDays(rows, start, end),
      proof,
      ...(key === 'wxRetain' ? { bases: rows.bases } : {}),
    }
  } else if (c === 'wechat') rows = await wxAds(days, end, services.fetch || fetch, tokenFor(p, c), a.appId)
  else if (c === 'toutiao' && a.reportTool === 'dymg')
    rows = await (services.miniStats || dymgStats)(p.root, a, key === 'behavior' ? 'stats' : 'ads', {
      start,
      end,
    })
  else rows = await ttAds(a.appId, tokenFor(p, c), start, end, services.fetch || fetch)
  const proof =
    c === 'wechat'
      ? 'inventory'
      : c === 'toutiao'
        ? a.reportTool === 'dymg'
          ? 'authorized'
          : 'request'
        : 'scoped'
  return {
    rows: validateDays(rows, start, end),
    proof,
    ...(proof === 'authorized' && !rows.length && rows.emptyCode ? { emptyCode: rows.emptyCode } : {}),
    ...(c === 'wechat' ? { adUnits: rows.account.adUnits } : {}),
  }
}
export function features(p, c) {
  if (c === 'wechat') {
    const tool = reportProfile(p, c).app.reportTool
    if (tool === 'wxgame' || tool === 'wxstats')
      return {
        ...(tool === 'wxgame' ? capabilities.wechat : {}),
        wxTrend: '每日访问与新用户',
        wxRetain: '新增用户次日、三日与七日留存',
      }
  }
  return c === 'toutiao' && reportProfile(p, c).app.reportTool === 'dymg'
    ? { ...capabilities[c], behavior: '打开次数和活跃用户' }
    : capabilities[c] || {}
}
async function list233(p) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-read-'))
  try {
    fs.writeFileSync(path.join(temp, 'index.html'), '')
    const file = path.join(temp, '233.cjs')
    fs.copyFileSync(executable(p, 'leyuan'), file)
    return await run(process.execPath, [file, 'game/list'], temp)
  } finally {
    fs.rmSync(temp, { force: true, recursive: true })
  }
}
export async function market(roots, runner = run) {
  const p = { root: process.cwd() },
    tool = executable(p, 'bilibili')
  assert(tool || runner !== run, '需安装 B 站官方 Toy CLI 并加入 PATH')
  const meta = await runner(tool, ['plaza', 'categories', '--json'], p.root)
  const issue = await runner(tool, ['plaza', 'weekly', '--json'], p.root)
  assert(
    Array.isArray(meta?.list) &&
      issue?.status === 'PUBLISHED' &&
      safeCount(issue.edition_no) &&
      Array.isArray(issue.items) &&
      issue.item_count === issue.items.length &&
      issue.items.length <= 1000,
    'Toy 公开期次或数量异常',
  )
  const codes = new Map(meta.list.map((v) => [v.code, text(v.label)])),
    categories = new Map(),
    ids = new Set()
  for (const item of issue.items) {
    const id = String(item.id)
    assert(numeric(id) && !ids.has(id) && codes.get(item.category), '作品分类或编号无法核验')
    ids.add(id)
    const label = codes.get(item.category)
    categories.set(label, (categories.get(label) || 0) + 1)
  }
  const projects = []
  for (const [game, app] of roots)
    if (numeric(app.toyId)) projects.push({ game, inEdition: ids.has(app.toyId) })
  return {
    ok: true,
    readOnly: true,
    source: 'B 站 Toy 公开广场',
    at: new Date().toISOString(),
    edition: issue.edition_no,
    count: ids.size,
    categories: Object.fromEntries(categories),
    projects,
    note: '仅公开选品样本。未列入无法说明作品未发布。不能推断排名、市场需求、留存或自家营收。',
  }
}
