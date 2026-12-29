import { setTimeout as sleep } from 'node:timers/promises'
import { day, dateBefore, validDay } from './core.mjs'
import { WxReportError, checkWxResponse } from './wx-report.mjs'
import { wxAnalysisError } from './wx-trend.mjs'

// https://developers.weixin.qq.com/minigame/dev/guide/open-ability/data-analysis.html
// One ungrouped metric per complete Beijing day. Keep retention on the reporting day
// and in WeChat's original units. The seven-day metric uses a different day offset to D7.
const endpoint = 'https://api.weixin.qq.com/datacube/getgameanalysisdata'
const metrics = {
  wxTrend: { users: '1000001:5', gameVisits: '1000001:6', registrations: '1000011:3' },
  wxRetain: { regNextRaw: '1000021:3', regSevenRaw: '1000021:5' },
}
const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const fail = () => {
  throw new WxReportError('GAME_DATA', '微信小游戏分析的日期、指标或分组不符')
}

// Trend and retention share the same per-AppID game API quota, even across fetch wrappers.
// Only a monotonic deadline and a completion signal are kept, never a request or its result.
const realtime = { now: () => performance.now(), sleep }
const schedules = new WeakMap()
const throttled = -10094011
function schedule(clock, appId) {
  if (!schedules.has(clock)) schedules.set(clock, new Map())
  const apps = schedules.get(clock)
  for (const [id, slot] of apps) if (!slot.busy && slot.nextAt <= clock.now()) apps.delete(id)
  if (!apps.has(appId)) apps.set(appId, { nextAt: 0 })
  return apps.get(appId)
}

async function parseMetric(response, request, d, ratio, appId) {
  if (response?.status === 429) wxAnalysisError(45009)
  if (response?.status === 401) wxAnalysisError(40014)
  if (response?.status === 403) wxAnalysisError(48001)
  if (!response?.ok || response.redirected || (response.status !== undefined && response.status !== 200))
    throw new WxReportError('HTTP', '小游戏分析请求失败')
  let payload
  try {
    payload = await response.json()
  } catch {
    fail()
  }
  if (!record(payload)) fail()
  checkWxResponse(payload, appId)
  let limited = false
  for (const x of [
    payload,
    payload.base_resp,
    ...(Array.isArray(payload.data_list) ? payload.data_list : []),
  ]) {
    if (x === undefined) continue
    if (!record(x) || x.success === false || x.ok === false) fail()
    for (const key of ['errcode', 'code', 'ret']) {
      if (!Object.hasOwn(x, key) || x[key] === 0) continue
      if (x[key] !== throttled) wxAnalysisError(x[key])
      limited = true
    }
    for (const [k, v] of Object.entries(request)) if (Object.hasOwn(x, k) && x[k] !== v) fail()
  }
  if (limited) return throttled
  if (!Array.isArray(payload.data_list) || payload.data_list.length > 1) fail()
  const row = payload.data_list[0]
  if (!row) return { state: 'omitted' }
  if (row.timestamp !== request.start_time || (row.time_label !== undefined && row.time_label !== d)) fail()
  if (
    row.group_dimension_list !== undefined &&
    (!Array.isArray(row.group_dimension_list) || row.group_dimension_list.length)
  )
    fail()
  if (!Object.hasOwn(row, 'metric_value')) return { state: 'empty' }
  const value = row.metric_value
  if (!Number.isFinite(value) || value < 0 || (ratio ? value > 100 : !Number.isSafeInteger(value))) fail()
  return { state: 'value', value }
}

async function readMetric(d, metric, ratio, fetcher, token, appId, clock) {
  const start = Date.parse(d + 'T00:00:00+08:00') / 1000
  const request = { metric, granularity: 24, start_time: start, end_time: start + 86400 }
  const slot = schedule(clock, appId)
  const previous = slot.busy
  const { promise, resolve } = Promise.withResolvers()
  slot.busy = promise
  try {
    await previous
    for (let attempt = 0; ; attempt++) {
      while (slot.nextAt > clock.now()) await clock.sleep(Math.ceil(slot.nextAt - clock.now()))
      let response
      try {
        const pending = fetcher(endpoint + '?' + new URLSearchParams({ access_token: token }), {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(15000),
        })
        slot.nextAt = clock.now() + 2200
        response = await pending
      } catch {
        throw new WxReportError('NETWORK', '小游戏分析网络异常')
      }
      // Local fixtures (including new Response) have no network URL. A virtual clock
      // explicitly exercises the real pacing and recovery logic with those fixtures.
      const paced = clock !== realtime || !!response?.url
      if (!paced) slot.nextAt = 0
      const result = await parseMetric(response, request, d, ratio, appId)
      if (result !== throttled) return result
      if (paced) slot.nextAt = clock.now() + 65000
      if (!paced || attempt > 0) wxAnalysisError(throttled)
    }
  } finally {
    if (slot.busy === promise) slot.busy = undefined
    resolve()
  }
}

export async function wxGameAnalysis(key, days, end, fetcher, token, appId, clock = realtime) {
  if (
    !Object.hasOwn(metrics, key) ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 90 ||
    !validDay(end) ||
    end >= day() ||
    dateBefore(days - 1, end) < '2016-01-01'
  )
    fail()
  if (typeof appId !== 'string' || !/^wx[A-Za-z0-9]{16}$/.test(appId))
    throw new WxReportError('APP_ID', '缺少微信小游戏应用编号')
  if (typeof token !== 'string' || !/^[\x21-\x7e]{1,8192}$/.test(token)) wxAnalysisError(41001)
  const rows = [],
    pending = [],
    coverage = []
  for (let i = days - 1; i >= 0; i--) {
    const d = dateBefore(i, end)
    const fields = {}
    for (const [name, metric] of Object.entries(metrics[key])) {
      try {
        const { state, value } = await readMetric(d, metric, key === 'wxRetain', fetcher, token, appId, clock)
        coverage.push({ day: d, field: name, state })
        if (state === 'value') fields[name] = value
      } catch (e) {
        if (e?.code !== 'WX_NOT_READY') throw e
        pending.push({ day: d, field: name })
        coverage.push({ day: d, field: name, state: 'pending' })
      }
    }
    if (Object.keys(fields).length) rows.push({ channel: 'wechat', version: 'unknown', day: d, ...fields })
  }
  const result = { api: 'getGameAnalysisData', rows, ...(pending.length ? { pending } : {}) }
  return Object.defineProperty(result, 'coverage', { value: coverage })
}
