import { WxReportError } from './wx-report.mjs'

// https://developers.weixin.qq.com/minigame/dev/api-backend/access-token/api_getstableaccesstoken.html
// Issuance is separate from report reads. Normal mode may still mint a credential or request admin approval.
const endpoint = 'https://api.weixin.qq.com/cgi-bin/stable_token'
const plain = (v) => typeof v === 'string' && /^[\x21-\x7e]{1,8192}$/.test(v)

function fail(code, message) {
  throw new WxReportError(code, message)
}

function failure(code) {
  switch (code) {
    case -1:
      return fail('BUSY', '微信服务繁忙，请稍后重试')
    case 40013:
    case 41002:
      return fail('APP_ID', '微信应用编号缺失或无效，请核对 AppID')
    case 40001:
    case 40125:
    case 41004:
      return fail('SECRET', '微信应用密钥缺失或无效，请核对 AppID 与 AppSecret 是否对应')
    case 40164:
    case 61004:
      return fail('IP', '微信接口未允许当前出口 IP，请联系应用管理员核对')
    case 45009:
    case 45011:
      return fail('RATE_LIMIT', '微信凭据接口已达到调用上限，请稍后重试')
    case 89503:
      return fail('ADMIN_CONFIRM', '本次微信凭据签发需要管理员确认，请等待管理员处理')
    case 89506:
      return fail('PERMISSION', '管理员已拒绝本次微信凭据申请，请与管理员确认，24 小时后再试')
    case 89507:
      return fail('PERMISSION', '管理员已拒绝本次微信凭据申请，请与管理员确认，1 小时后再试')
    case 48001:
    case 48004:
    case 50001:
    case 50002:
      return fail('PERMISSION', '微信凭据接口权限受限，请核对应用权限')
    case 40002:
    case 43002:
      return fail('PARAMETERS', '微信凭据接口请求类型错误，请检查接口版本')
    default:
      return fail('API', '微信稳定版凭据签发失败，请核对账号与接口状态')
  }
}

export async function wxStable(appId, secret, options = {}) {
  if (!options || !Object.hasOwn(options, 'authorizeIssue') || options.authorizeIssue !== true)
    fail('ISSUE_DISABLED', '未明确授权签发微信稳定版凭据，已停止')
  if (typeof appId !== 'string' || !/^wx[A-Za-z0-9]{16}$/.test(appId)) failure(40013)
  if (!plain(secret)) failure(41004)
  const { fetcher = fetch } = options
  const started = Date.now()
  let response
  try {
    response = await fetcher(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'client_credential', appid: appId, secret, force_refresh: false }),
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    fail('NETWORK', '微信稳定版凭据请求失败，请检查网络或稍后重试')
  }
  if (response?.status === 429) failure(45009)
  if (response?.status === 401) failure(40125)
  if (response?.status === 403) failure(48001)
  if (
    response?.ok !== true ||
    response.redirected ||
    (response.url && response.url !== endpoint) ||
    (response.status !== undefined && response.status !== 200)
  )
    fail('HTTP', '微信稳定版凭据接口连接异常，请稍后重试')
  let data
  try {
    data = await response.json()
  } catch {
    fail('FORMAT', '微信稳定版凭据响应无法解析')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('FORMAT', '微信稳定版凭据响应格式异常')
  for (const code of [data.errcode, data.ret, data.code, data.base_resp?.ret])
    if (code !== undefined && code !== 0) failure(code)
  if (data.success === false || data.ok === false) failure()
  for (const item of [data, data.base_resp])
    for (const key of ['appid', 'appId', 'app_id', 'appID', 'authorizer_appid'])
      if (item && Object.hasOwn(item, key) && item[key] !== appId)
        fail('APP_MISMATCH', '微信凭据响应的 AppID 与请求不符，已停止')
  const { access_token: token, expires_in: seconds } = data
  if (!plain(token) || token === secret) fail('TOKEN_INVALID', '微信未返回有效的稳定版凭据')
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 7200)
    fail('FORMAT', '微信稳定版凭据的剩余有效期异常')
  // expires_in is the remaining lifetime of a potentially reused token.
  const deadline = started + seconds * 1000
  if (deadline <= Date.now()) fail('TOKEN_EXPIRED', '微信稳定版凭据已过期，请稍后重试')
  return { token, expiresAt: new Date(deadline).toISOString() }
}
