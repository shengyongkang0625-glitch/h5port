import { dateBefore, day, validDay } from './core.mjs'
import { WxReportError, checkWxResponse } from './wx-report.mjs'

// https://developers.weixin.qq.com/miniprogram/dev/server/API/data-analysis/visit-trend/api_getdailyvisittrend.html
// https://developers.weixin.qq.com/miniprogram/dev/server/API/data-analysis/visit-retain/api_getdailyretain.html
// Both DataCube reads cover one completed day, for either a mini program or a mini game.
// A DataCube success does not establish which AppID owns the token.
const trend = 'https://api.weixin.qq.com/datacube/getweanalysisappiddailyvisittrend'
const retain = 'https://api.weixin.qq.com/datacube/getweanalysisappiddailyretaininfo'
const offsets = new Set([0, 1, 2, 3, 4, 5, 6, 7, 14, 30])
const count = (v) => Number.isSafeInteger(v) && v >= 0
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function fail(code, message) {
  throw new WxReportError(code, message)
}

function invalid(url) {
  if (url === trend) fail('TREND', '微信日趋势数据结构、日期或指标异常，请核对官方响应')
  fail('RETAIN', '微信日留存数据结构、日期或人数异常，请核对官方响应')
}

export function wxAnalysisError(code) {
  if (code === 61502) fail('GAME_ONLY', '该小游戏不支持通用分析接口，请使用小游戏专用分析')
  if (code === 61503) fail('NOT_READY', '微信数据尚未就绪')
  if (code === 61554) fail('DATE', '小游戏分析的时间范围无效')
  if ([61552, 61553, 61555, 61556, 61557, 61558, 61559].includes(code))
    fail('GAME_METRIC', '微信小游戏指标、粒度或维度不适用')
  if ([40001, 40014, 41001].includes(code))
    fail('TOKEN_INVALID', '微信报表令牌缺失或无效，请核对该游戏的令牌')
  if (code === 42001) fail('TOKEN_EXPIRED', '微信报表令牌已过期，请更换有效令牌')
  if ([45009, 45011, -10094011].includes(code)) fail('RATE_LIMIT', '微信接口达到调用上限，请稍后重试')
  if ([40164, 61004].includes(code)) fail('IP', '请检查微信接口的出口 IP 白名单')
  if ([48001, 48004, 50001, 50002].includes(code))
    fail('PERMISSION', '微信数据分析接口未授权或受限，请检查账号权限')
  if (code === -1 || code === 61504) fail('BUSY', '微信系统繁忙，请稍后重试')
  fail('API', '微信数据分析接口返回错误，请核对接口权限与服务状态')
}

function validateRecord(url, value, appId, date) {
  if (!object(value)) invalid(url)
  // An echoed identifier can disprove a mapping. It is never promoted to an ownership claim.
  for (const key of ['appid', 'appId', 'app_id', 'appID', 'authorizer_appid']) {
    if (Object.hasOwn(value, key) && value[key] !== appId)
      fail('APP_MISMATCH', '微信返回的 AppID 与项目不符，请检查所选游戏及报表令牌')
  }
  for (const key of ['begin_date', 'end_date', 'ref_date']) {
    if (Object.hasOwn(value, key) && value[key] !== date) invalid(url)
  }
  for (const key of ['errcode', 'ret', 'code']) {
    if (Object.hasOwn(value, key) && value[key] !== 0) wxAnalysisError(value[key])
  }
  if (value.success === false || value.ok === false) invalid(url)
}

async function readDay(url, date, fetcher, token, appId) {
  let response
  try {
    response = await fetcher(url + '?' + new URLSearchParams({ access_token: token }), {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ begin_date: date, end_date: date }),
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    fail('NETWORK', '微信数据分析请求失败，请检查网络或稍后重试')
  }
  if (response?.status === 429) wxAnalysisError(45009)
  if (response?.status === 401) wxAnalysisError(40014)
  if (response?.status === 403) wxAnalysisError(48001)
  if (
    response?.ok !== true ||
    response.redirected ||
    (response.status !== undefined && response.status !== 200)
  )
    fail('HTTP', '微信数据分析接口连接异常，请稍后重试')
  let data
  try {
    data = await response.json()
  } catch {
    invalid(url)
  }
  checkWxResponse(data, appId)
  validateRecord(url, data, appId, date)
  for (const key of ['base_resp', 'account', 'summary'])
    if (Object.hasOwn(data, key)) validateRecord(url, data[key], appId, date)
  return data
}

function counts(data, appId, date) {
  if (!Array.isArray(data.list) || data.list.length > 1) invalid(trend)
  if (!data.list.length) return
  const item = data.list[0]
  validateRecord(trend, item, appId, date)
  const { visit_uv: users, visit_pv: visits, session_cnt: opens, visit_uv_new: newUsers } = item
  if (item.ref_date !== date || ![users, visits, opens, newUsers].every(count) || newUsers > users)
    invalid(trend)
  return { users, visits, opens, newUsers }
}

function cohort(items, appId, date) {
  if (!Array.isArray(items) || items.length > offsets.size) invalid(retain)
  const values = new Map()
  for (const item of items) {
    validateRecord(retain, item, appId, date)
    if (!offsets.has(item.key) || values.has(item.key) || !count(item.value)) invalid(retain)
    values.set(item.key, item.value)
  }
  if (items.length && !values.has(0)) invalid(retain)
  for (const n of values.values()) if (n > values.get(0)) invalid(retain)
  return values
}

function rates(data, appId, date, age) {
  if (data.ref_date !== date) invalid(retain)
  const users = cohort(data.visit_uv_new, appId, date)
  const base = users.get(0)
  if (Object.hasOwn(data, 'visit_uv')) {
    const active = cohort(data.visit_uv, appId, date)
    for (const [k, n] of users) if (active.has(k) && n > active.get(k)) invalid(retain)
  }
  if (!base) return
  const result = {}
  // DataCube's numeric key is a day offset, not a percentage or a 1-based day ordinal.
  for (const k of [1, 3, 7]) {
    if (age >= k && users.has(k)) result['d' + k] = Math.round((users.get(k) * 10000) / base) / 100
  }
  if (Object.keys(result).length) return result
}

async function daily(url, days, end, fetcher, token, appId) {
  if (
    !Number.isInteger(days) ||
    days < 1 ||
    days > 90 ||
    !validDay(end) ||
    end < '2016-01-01' ||
    end >= day() ||
    dateBefore(days - 1, end) < '2016-01-01'
  )
    fail('DATE', '微信仅查询 2016 年以来已结束的日期，每次最多 90 天')
  if (typeof appId !== 'string' || !/^wx[A-Za-z0-9]{16}$/.test(appId))
    fail('APP_ID', '请配置有效的微信报表 AppID')
  if (typeof token !== 'string' || !/^[\x21-\x7e]{1,8192}$/.test(token)) wxAnalysisError(41001)
  const rows = []
  const bases = {}
  // The last day's cohort has no matured retention. Do not request it, even during a backfill.
  for (let age = days - 1; age >= (url === retain ? 1 : 0); age--) {
    const d = dateBefore(age, end)
    const date = d.replaceAll('-', '')
    const data = await readDay(url, date, fetcher, token, appId)
    const fields = url === trend ? counts(data, appId, date) : rates(data, appId, date, age)
    if (url === retain && data.visit_uv_new.length)
      bases[d] = data.visit_uv_new.find((entry) => entry.key === 0).value
    if (fields) rows.push({ channel: 'wechat', version: 'unknown', day: d, ...fields })
  }
  if (url === retain) Object.defineProperty(rows, 'bases', { value: bases })
  return rows
}

export async function wxTrend(days, end, fetcher = fetch, token, appId) {
  return daily(trend, days, end, fetcher, token, appId)
}

export async function wxRetain(days, end, fetcher = fetch, token, appId) {
  return daily(retain, days, end, fetcher, token, appId)
}
