import { setting } from './compat.mjs'
import { dateBefore, day, validDay } from './core.mjs'

// https://developers.weixin.qq.com/minigame/dev/guide/open-ability/ad/ad-data-interface.html
// The report does not normally echo an AppID. Check the same token's ad inventory first.
const inventory = 'get_adunit_list'
const daily = 'publisher_adpos_general'
const pageSize = 90
const count = (n) => Number.isSafeInteger(n) && n >= 0
const label = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(s)

export class WxReportError extends Error {
  constructor(code, message) {
    super(message)
    this.code = 'WX_' + code
  }
}
function fail(code, message) {
  throw new WxReportError(code, message)
}

// Do not forward URLs, network exceptions or server-provided error text. They can include the token.
function platformError(code) {
  if ([40001, 40014, 41001].includes(code))
    fail('TOKEN_INVALID', '微信报表令牌缺失或无效，请核对该游戏的令牌')
  if (code === 42001) fail('TOKEN_EXPIRED', '微信报表令牌已过期，请更换有效令牌')
  if ([45009, 45011].includes(code)) fail('RATE_LIMIT', '微信接口达到调用上限，请稍后重试')
  if ([40164, 61004].includes(code)) fail('IP', '请检查微信接口的出口 IP 白名单')
  if ([48001, 48004, 50001, 50002].includes(code)) fail('PERMISSION', '微信接口未授权或受限，请检查账号权限')
  if (code === 1807 || code === 2009)
    fail('NOT_PUBLISHER', '微信返回无效流量主，请核对该游戏是否已开通流量主')
  if (code === 1701) fail('PARAMETERS', '微信报表请求参数错误，请检查日期和接口版本')
  if (code === 45010) fail('ACTION', '微信返回无效的接口名，请检查接口版本')
  if (code === -1) fail('BUSY', '微信系统繁忙，请稍后重试')
  fail('API', '微信报表接口返回错误，请核对接口权限与服务状态')
}
function checkApp(row, appId) {
  for (const value of [row?.appid, row?.app_id, row?.appId, row?.appID, row?.authorizer_appid])
    if (value !== undefined && value !== appId)
      fail('APP_MISMATCH', '微信返回的 AppID 与项目不符，已停止读取。请检查所选游戏及报表令牌')
}
export function checkWxResponse(data, appId) {
  for (const v of [data, data?.base_resp, data?.summary, data?.account]) checkApp(v, appId)
  for (const raw of [data?.ad_unit, data?.list, data?.visit_uv_new, data?.visit_uv, data?.data_list])
    if (Array.isArray(raw)) for (const row of raw) checkApp(row, appId)
}

async function request(fetcher, query) {
  let response
  try {
    response = await fetcher('https://api.weixin.qq.com/publisher/stat?' + new URLSearchParams(query), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    fail('NETWORK', '微信报表请求失败，请检查网络或稍后重试')
  }
  if (response?.status === 429) platformError(45009)
  if (response?.status === 401) platformError(40014)
  if (response?.status === 403) platformError(48001)
  if (!response?.ok) fail('HTTP', '微信报表接口连接异常，请稍后重试')
  try {
    return await response.json()
  } catch {
    fail('FORMAT', '微信报表响应无法解析')
  }
}

function requireApp(appId) {
  if (typeof appId !== 'string' || !/^wx[A-Za-z0-9]{16}$/.test(appId))
    fail('APP_ID', '请配置有效的微信报表 AppID')
}

// A single reader validates both files and live responses, without re-trusting exported identity claims.
function pagination(action, appId, consume, dates = {}) {
  requireApp(appId)
  let page = 0,
    received = 0,
    total
  const done = () => received === total
  function add(data) {
    if (done() || ++page > Math.ceil(50000 / pageSize)) fail('PAGINATION', '微信报表页数超限或附加了多余页')
    // Any explicit mismatch is a hard stop, even if a different row would otherwise fail first.
    checkWxResponse(data, appId)
    for (const code of [data?.errcode, data?.ret, data?.code, data?.base_resp?.ret])
      if (code !== undefined && code !== 0) platformError(code)
    if (data?.base_resp?.ret !== 0 || data.success === false || data.ok === false)
      fail('FORMAT', '缺少有效的微信报表成功标记')

    if (data.action !== undefined && data.action !== action) fail('ACTION', '微信报表接口类型与所选数据不符')
    for (const [key, v] of Object.entries(dates))
      if (data[key] !== undefined && data[key] !== v) fail('DATE', '微信报表返回的日期范围与请求不一致')
    if (action === daily) checkUnits(data)
    const rows = action === inventory ? data.ad_unit : data.list
    if (
      !count(data.total_num) ||
      data.total_num > 50000 ||
      (total !== undefined && data.total_num !== total) ||
      (data.page !== undefined && data.page !== page) ||
      !Array.isArray(rows) ||
      rows.length > pageSize ||
      (data.total_num && !rows.length) ||
      received + rows.length > data.total_num
    )
      fail('PAGINATION', '微信报表分页不完整或总条数变化，请重新读取')
    total = data.total_num
    received += rows.length
    consume(rows, data.summary)
  }
  async function load(fetcher, token) {
    if (typeof token !== 'string' || !token || /\s/u.test(token)) platformError(41001)
    while (!done()) {
      const data = await request(fetcher, {
        access_token: token,
        action,
        page: page + 1,
        page_size: pageSize,
        ...dates,
      })
      add(data)
    }
  }
  return { done, add, load }
}

export async function wxAccount(appId, token, fetcher = fetch, unitId) {
  const seen = new Set()
  const reader = pagination(inventory, appId, (rows) => {
    for (const unit of rows) {
      if (!unit?.appid) fail('APP_UNVERIFIED', '微信广告位缺少 appid，无法核实报表令牌归属')
      checkApp(unit, appId)
      if (!label(unit.ad_unit_id) || seen.has(unit.ad_unit_id))
        fail('AD_UNIT', '微信广告位标识缺失或重复，请核对广告位清单')
      seen.add(unit.ad_unit_id)
    }
  })
  await reader.load(fetcher, token)
  if (!seen.size) fail('APP_UNVERIFIED', '微信广告位清单为空，无法核实报表令牌归属')
  return { appId, adUnits: seen.size, source: inventory, ...(unitId ? { matched: seen.has(unitId) } : {}) }
}

// income is already CNY fen. Reject explicit contradictions instead of inferring a conversion rate.
function checkUnits(item) {
  if (
    (item.currency !== undefined && item.currency !== 'CNY') ||
    (item.income_unit !== undefined && !['fen', '分', 'FEN'].includes(item.income_unit))
  )
    fail('UNIT', '微信广告收入须为人民币分，请核对币种和单位')
}

function report(appId, start, end) {
  if (
    !validDay(start) ||
    !validDay(end) ||
    start < '2016-01-01' ||
    start > end ||
    end >= day() ||
    start < dateBefore(89, end)
  )
    fail('DATE', '微信仅查询 2016 年以来已结束的日期，每次最多 90 天')
  const map = new Map(),
    seen = new Set()
  const totals = { income: 0, exposure_count: 0 },
    expected = {}

  function consume(rows, summary) {
    if (summary !== undefined) {
      if (!summary || typeof summary !== 'object' || Array.isArray(summary))
        fail('SUMMARY', '微信广告汇总格式异常')
      checkApp(summary, appId)
      checkUnits(summary)
      for (const key of Object.keys(totals)) {
        if (summary[key] === undefined) continue
        if (!count(summary[key]) || (expected[key] !== undefined && expected[key] !== summary[key]))
          fail('SUMMARY', '微信广告汇总异常或跨页变化，请重新核对')
        expected[key] = summary[key]
      }
    }
    for (const item of rows) {
      const d = item?.date
      if (!validDay(d) || d < start || d > end) fail('DATE', '微信广告日报日期错误或超出请求范围')
      checkApp(item, appId)
      checkUnits(item)
      const slots = [item.ad_slot, item.slot_id].filter((v) => v !== undefined)
      if (!slots.length || slots.some((v) => !label(v) && !(count(v) && v > 0)))
        fail('SLOT', '微信广告位类型缺失或无效')
      for (const slot of new Set(slots.map(String))) {
        const id = d + '/' + slot
        if (seen.has(id)) fail('DUPLICATE', '微信广告日报同日广告位类型重复')
        seen.add(id)
      }
      if (!count(item.income) || !count(item.exposure_count) || (!item.exposure_count && item.income))
        fail('AMOUNT', '微信广告收入分或曝光量异常')
      totals.income += item.income
      totals.exposure_count += item.exposure_count
      if (!count(totals.income) || !count(totals.exposure_count))
        fail('AMOUNT', '微信广告合计超出安全整数范围')
      const row = map.get(d) || {
        channel: 'wechat',
        day: d,
        version: 'unknown',
        impressions: 0,
        revenueFen: 0,
      }
      row.revenueFen += item.income
      row.impressions += item.exposure_count
      map.set(d, row)
    }
  }

  const reader = pagination(daily, appId, consume, { start_date: start, end_date: end })
  function finish() {
    if (!reader.done()) fail('PAGINATION', '微信报表缺少分页，请提供全部原始响应')
    for (const key of Object.keys(expected))
      if (expected[key] !== totals[key]) fail('SUMMARY', '微信广告明细与汇总不符，请核对完整报表')
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day))
  }
  return { ...reader, finish }
}

export function wxExport(appId, pages, start, end) {
  if (!Array.isArray(pages)) fail('PAGINATION', '微信报表需提供原始分页数组')
  const reader = report(appId, start, end)
  for (const data of pages) reader.add(data)
  return reader.finish()
}

export async function wxAds(
  days,
  end,
  fetcher = fetch,
  token = setting('WX_TOKEN'),
  appId = setting('WX_APP_ID'),
) {
  if (!Number.isInteger(days) || days < 1 || days > 90 || !validDay(end) || end < '2016-01-01')
    fail('DATE', '微信仅查询 2016 年以来已结束的日期，每次最多 90 天')
  const reader = report(appId, dateBefore(days - 1, end), end)
  const account = await wxAccount(appId, token, fetcher)
  await reader.load(fetcher, token)
  return Object.defineProperty(reader.finish(), 'account', { value: account })
}
