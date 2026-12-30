import { setting } from '../compat.mjs'
import { isDeepStrictEqual } from 'node:util'
import { day, project, validDay } from '../core.mjs'
import { parseJson } from '../provider-tools.mjs'
import { fail } from './tool.mjs'
import { httpWriteRequest } from './http-write.mjs'
import { validShareImage } from './leyuan-image.mjs'
import wx from './wechat-http.json' with { type: 'json' }
import tt from './toutiao-http.json' with { type: 'json' }
import approvals from './http-reads.json' with { type: 'json' }

// Requests are defined by two independently maintained records: the upstream
// definition and the exact approved verb, route, action and binding convention.
const hour = 3600,
  oneDay = 86400
function range(start, end) {
  return () => fail('INVALID_ARGUMENT', '请核对日期、时区和查询粒度', [start, end])
}
function checkPeriod(rule, args) {
  const { start_date: start, end_date: end, begin_date: begin } = args
  const invalid = range(begin ? 'begin_date' : 'start_date', 'end_date')
  if (
    start &&
    (start > end ||
      (rule === 'ad' && (start < '2016-01-01' || Date.parse(end) - Date.parse(start) >= 90 * 86400000)))
  )
    invalid()
  if (begin) {
    const iso = (s) => s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6)
    const a = iso(begin),
      b = iso(end),
      first = new Date(a),
      last = new Date(b)
    if (!validDay(a) || !validDay(b) || b >= day() || b < a) invalid()
    if (rule === 'daily' && a !== b) invalid()
    if (rule === 'weekly' && (first.getUTCDay() !== 1 || last - first !== 6 * 86400000)) invalid()
    if (
      rule === 'monthly' &&
      (first.getUTCDate() !== 1 || last.getTime() + 86400000 !== first.setUTCMonth(first.getUTCMonth() + 1))
    )
      invalid()
  }
  if (rule !== 'granularity') return
  const { start_time: a, end_time: b, granularity: g, filter_list: filters = [] } = args
  const bad = range('start_time', 'end_time')
  if (new Set(filters.map((f) => f.dimension)).size !== filters.length)
    fail('INVALID_ARGUMENT', '筛选维度不可重复', ['filter_list'])
  if (a < 0 || b <= a || b > 253402300799) bad()
  if ([1, 5, 60].includes(g)) {
    if (a % (60 * g) || b % (60 * g) || b - a > oneDay) bad()
    return
  }
  if ((a + 8 * hour) % oneDay || (b + 8 * hour) % oneDay) bad()
  const local = new Date((a + 8 * hour) * 1000)
  if (g === 24 && b - a !== oneDay) bad()
  if (g === 7 && (b - a !== 7 * oneDay || local.getUTCDay() !== 1)) bad()
  if (
    g === 30 &&
    (local.getUTCDate() !== 1 || local.setUTCMonth(local.getUTCMonth() + 1) !== (b + 8 * hour) * 1000)
  )
    bad()
}

async function credentials(channel, appId, root) {
  const isWx = channel === 'wechat'
  const hint = isWx
    ? '微信小游戏服务端需要同一 AppID 的已有 LIGHTFOLD_WX_TOKEN 与 LIGHTFOLD_WX_APP_ID 或工程外报表清单'
    : '抖音小游戏服务端需要同一 AppID 的已有令牌，使用工程外 LIGHTFOLD_REPORT_KEYS 或 LIGHTFOLD_TT_APP_ID 与 LIGHTFOLD_TT_TOKEN。dymg 和 IDE 登录不能替代'
  // Never infer a token from the game, browser or CLI login. Explicit IDs
  // never inherit a game-specific credentials file.
  if (!root || !setting('REPORT_KEYS')) {
    const prefix = isWx ? 'WX_' : 'TT_'
    const id = setting(prefix + 'APP_ID'),
      token = setting(prefix + 'TOKEN'),
      expiry = setting(prefix + 'EXPIRES_AT')
    if (id && id !== appId) fail('TARGET_CONFLICT', '服务端凭据与目标 AppID 不符', ['appId'])
    if (expiry && !(Date.parse(expiry) > Date.now())) fail('AUTH_REQUIRED', '服务端授权已过期或到期时间无效')
    if (
      id !== appId ||
      !token ||
      !/^[\x21-\x7e]{1,8192}$/.test(token) ||
      /^(?:\d+$|https?:|token=|cookie:)/i.test(token)
    )
      fail('AUTH_REQUIRED', hint)
    return token
  }
  let p
  try {
    p = project(root, channel, { initState: false })
  } catch {
    fail('INVALID_PROJECT', '无法重新核对工程')
  }
  if (p.cfg.channels[channel]?.appId !== appId) fail('TARGET_CONFLICT', '工程绑定已改变', ['appId'])
  const { tokenFor, reportProfile } = await import('../report-profile.mjs')
  const status = reportProfile(p, channel)
  if (status.invalid || status.app.appId !== appId)
    fail('TARGET_CONFLICT', '请核对报表清单、游戏绑定与文件权限')
  try {
    return tokenFor(p, channel)
  } catch {
    fail('AUTH_REQUIRED', hint)
  }
}
const record = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
function providerError(code) {
  const auth = [401, 40001, 40014, 41001, 42001, 28001003, 28001008].includes(code)
  const deny = [403, 48001, 48004, 50001, 50002, 28001014, 28001016, 28001018, 28001019].includes(code)
  const limit = [429, 45009, 45011, -10094011, 28001429, 28003017].includes(code)
  throw Object.assign(
    Error(
      auth
        ? '官方接口未接受凭据，未刷新令牌'
        : deny
          ? '缺少接口权限'
          : limit
            ? '官方接口限流，未自动重试'
            : '官方接口返回错误，请核对平台状态码',
    ),
    {
      code: auth ? 'AUTH_REQUIRED' : deny ? 'PERMISSION' : limit ? 'RATE_LIMIT' : 'PROVIDER_FAILED',
      providerCode: Number.isSafeInteger(code) ? code : undefined,
    },
  )
}
function verifyIdentity(data, appId, depth = 0) {
  if (depth > 32) fail('PROVIDER_FAILED', '官方响应层级异常')
  if (!data || typeof data !== 'object') return
  for (const [k, v] of Object.entries(data)) {
    if (/^(?:authorizer_)?(?:app|mp)_?id$/i.test(k) && v !== appId)
      fail('TARGET_CONFLICT', '返回的应用与请求不符')
    verifyIdentity(v, appId, depth + 1)
  }
}
function verify(data, rule, args) {
  const bad = () => fail('PROVIDER_FAILED', '官方响应缺少必要字段或与请求不符')
  if (!record(data)) bad()
  for (const v of [
    data,
    data.base_resp,
    data.BaseResp,
    ...(Array.isArray(data.data_list) ? data.data_list : []),
  ]) {
    if (!v) continue
    for (const key of [
      'errcode',
      'err_no',
      'err_code',
      'errno',
      'code',
      'ret',
      'status_code',
      'StatusCode',
      'error',
      'errNo',
    ])
      if (Object.hasOwn(v, key) && v[key] !== 0) providerError(v[key])
    if (v.ok === false || v.success === false) bad()
  }
  verifyIdentity(data, args.appId)
  if (
    rule.action &&
    (data.base_resp?.ret !== 0 || (data.action !== undefined && data.action !== rule.action))
  )
    bad()
  const key = rule.shape.split('|').find((k) => Object.hasOwn(data, k))
  if (rule.pagedIncome) {
    const page = data.Page ?? data.page,
      total = page?.total ?? page?.Total
    if (!Number.isSafeInteger(total) || total < 0 || !record(page)) bad()
    if (
      (page.page_no ?? args.Page.page_no) !== args.Page.page_no ||
      (page.page_size ?? args.Page.page_size) !== args.Page.page_size
    )
      bad()
    if (!key && data.BaseResp?.StatusCode === 0 && total === 0) return data
    if (key && (!Array.isArray(data[key]) || data[key].length > total)) bad()
  }
  if (!key) bad()
  if (['data', 'quota'].includes(key) || rule.path.endsWith('/balance/query')) {
    if (!record(data[key])) bad()
  } else if (!Array.isArray(data[key])) bad()
  for (const k of [
    'start_date',
    'end_date',
    'page',
    'page_size',
    'start_time',
    'end_time',
    'metric',
    'granularity',
  ]) {
    if (Object.hasOwn(args, k) && Object.hasOwn(data, k) && data[k] !== args[k]) bad()
  }
  if (args.Page) {
    const page = data.Page ?? data.page
    if (
      !record(page) ||
      (page.page_no ?? args.Page.page_no) !== args.Page.page_no ||
      (page.page_size ?? args.Page.page_size) !== args.Page.page_size ||
      data[key].length > args.Page.page_size
    )
      bad()
  }
  if (rule.action) {
    if (
      data[key].length > args.page_size ||
      !Number.isSafeInteger(data.total_num) ||
      data.total_num < data[key].length
    )
      bad()
    if (rule.action === 'get_adunit_list' && data[key].some((unit) => !unit?.appid))
      fail('TARGET_UNVERIFIED', '广告位清单缺少所属 AppID')
  }
  if (rule.period === 'granularity')
    for (const row of data[key]) {
      if (
        !record(row) ||
        !Number.isSafeInteger(row.timestamp) ||
        row.timestamp < args.start_time ||
        row.timestamp >= args.end_time
      )
        bad()
      if (row.metric !== undefined && row.metric !== args.metric) bad()
    }
  if (args.begin_date) {
    const expected =
      rule.period === 'monthly'
        ? args.begin_date.slice(0, 6)
        : rule.period === 'weekly'
          ? args.begin_date + '-' + args.end_date
          : args.begin_date
    if (data.ref_date !== undefined && data.ref_date !== expected) bad()
    if (key === 'list' && data[key].some((row) => row?.ref_date !== expected)) bad()
  }
  return data
}

function adapter(channel, host, catalog) {
  const weixin = channel === 'wechat',
    policy = {}
  const definitions = structuredClone(catalog)
  for (const m of definitions.methods) {
    const key = m.path.join(' ')
    const entry = approvals[channel][key]
    if (!entry) continue
    const { method, path, action } = entry
    if (
      !isDeepStrictEqual(m.http, { method, path, ...(action ? { action } : {}) }) ||
      !/^\/[a-zA-Z0-9_/-]+$/.test(path) ||
      path.startsWith('//') ||
      m.risk !== 'read' ||
      m.unsupported
    )
      continue
    policy[key] = { projectFields: { appId: 'appId' } }
    m.input.properties.appId = {
      type: 'string',
      pattern: weixin ? 'wx[a-zA-Z0-9]{16}' : 'tt[a-zA-Z0-9]{8,40}',
      description: '凭据所属 AppID，可由 --root 的 Lightfold 工程提供。不要传入令牌。',
    }
    m.input.required.push('appId')
    m.auth = {
      mode: 'server-token',
      bind: 'appId',
      identity: entry.checkOwner ? 'inventory-appid' : 'local-binding-check-echo',
      ...(entry.checkOwner ? { precheck: channel + '.api.' + entry.checkOwner.split(' ').join('.') } : {}),
      environment: weixin ? ['LIGHTFOLD_WX_APP_ID', 'LIGHTFOLD_WX_TOKEN'] : ['LIGHTFOLD_TT_APP_ID', 'LIGHTFOLD_TT_TOKEN'],
      profile: 'LIGHTFOLD_REPORT_KEYS + --root',
      refresh: false,
    }
  }
  function plan(m, args) {
    const name = m.path.join(' ')
    if (!Object.hasOwn(policy, name)) fail('RESTRICTED', '该接口未开放执行')
    const rule = approvals[channel][name]
    checkPeriod(rule.period, args)
    const { appId, ...fields } = args
    const request = { method: rule.method, url: 'https://' + host + rule.path, appId }
    if (rule.method === 'GET') request.query = { ...(rule.action ? { action: rule.action } : {}), ...fields }
    else
      request.body = {
        ...fields,
        ...(rule.flatPage ? fields.Page : {}),
        ...(rule.common ? { Common: { mp_id: appId } } : {}),
      }
    return { request, ...(m.auth.precheck ? { precheck: m.auth.precheck } : {}) }
  }
  async function run(m, args, { root }) {
    const { request } = plan(m, args)
    const token = await credentials(channel, request.appId, root)
    const rule = approvals[channel][m.path.join(' ')]
    if (rule.checkOwner) {
      // The publisher report can omit appid. Verify an inventory record
      // using this exact token before requesting any revenue data.
      const source = definitions.methods.find((v) => v.path.join(' ') === rule.checkOwner)
      const input = {
        appId: request.appId,
        page: 1,
        page_size: 1,
        ...(args.ad_unit_id ? { ad_unit_id: args.ad_unit_id } : {}),
      }
      const check = plan(source, input)
      const list = await fetchOne(check.request, token, approvals[channel][rule.checkOwner], input)
      const item = list.ad_unit[0]
      if (!item?.appid || !item.ad_unit_id || (args.ad_unit_id && args.ad_unit_id !== item.ad_unit_id))
        fail('TARGET_UNVERIFIED', '无法用同一凭据核对广告位归属，未查询报表')
    }
    return fetchOne(request, token, rule, args)
  }
  async function prepareWrite(key, values) {
    const source = definitions.methods.find((m) => m.path.join(' ') === key)
    if (!source || source.unsupported || !['write', 'high-risk-write'].includes(source.risk))
      fail('WRITE_DISABLED', '未开放该接口的写入')
    const { method, path, appId, body, image, verify } = httpWriteRequest(channel, key, values)
    if (!isDeepStrictEqual(source.http, { method, path })) fail('SCHEMA_CHANGED', '接口与核准的路径不一致')
    const token = await credentials(channel, appId)
    let started = false
    return async () => {
      if (started) fail('RESTRICTED', '同一写入不可重复执行')
      started = true
      return fetchOne({ url: 'https://' + host + path, method, body, appId }, token, null, null, { image, verify })
    }
  }
  async function fetchOne(request, token, rule, args, write) {
    const endpoint = new URL(request.url)
    const headers = { 'content-type': 'application/json' }
    if (weixin) endpoint.searchParams.set('access_token', token)
    else headers['access-token'] = token
    if (request.body?.Common) request.body.Common['access-token'] = token
    for (const [k, v] of Object.entries(request.query ?? {})) endpoint.searchParams.set(k, v)
    let result
    try {
      result = await fetch(endpoint.href, {
        method: request.method,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers,
        body: request.body ? JSON.stringify(request.body) : undefined,
      })
    } catch {
      fail('NETWORK', '官方接口连接失败，未重试')
    }
    if (!result.ok || result.status !== 200) providerError(result.status)
    if (result.redirected || (result.url && result.url !== endpoint.href))
      fail('PROVIDER_FAILED', '官方接口地址不匹配')
    let data
    try {
      const parts = []
      let bytes = 0
      for await (const chunk of result.body) {
        bytes += chunk.byteLength
        if (bytes > 8 * 1024 * 1024) throw Error()
        parts.push(chunk)
      }
      const bytesRead = Buffer.concat(parts)
      if (write?.image) {
        const mime = result.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
        const png = bytesRead.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
          bytesRead.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex'))
        const jpeg = bytesRead.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) &&
          bytesRead.subarray(-2).equals(Buffer.from('ffd9', 'hex'))
        const square = (w, h) => w === h && w >= 280 && w <= 1280
        if (bytesRead.includes(token) || bytesRead.length < 64 ||
            !(png && mime === 'image/png' || jpeg && mime === 'image/jpeg') ||
            !validShareImage(png ? '.png' : '.jpg', bytesRead, square)) throw Error()
        return { image: bytesRead }
      }
      data = parseJson(bytesRead.toString('utf8'))
      if (JSON.stringify(data).includes(token)) throw Error()
    } catch {
      fail('PROVIDER_FAILED', '响应格式异常、过大或包含凭据')
    }
    if (write) {
      if (!record(data)) fail('PROVIDER_FAILED', '未收到官方写入回执')
      verifyIdentity(data, request.appId)
      return write.verify(data)
    }
    return verify(data, rule, args)
  }
  return { snapshot: () => structuredClone(definitions), policy, plan, run, prepareWrite }
}
export const wechat = adapter('wechat', 'api.weixin.qq.com', wx)
export const toutiao = adapter('toutiao', 'minigame.zijieapi.com', tt)
