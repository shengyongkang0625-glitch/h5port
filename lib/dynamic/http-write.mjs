// Fixed server routes. The bundled catalog must independently agree with
// the verb and path. Never accept a caller-provided endpoint or credential.
import { isDeepStrictEqual } from 'node:util'
import { fail } from './primitives.mjs'
import { validate } from './validate.mjs'

const object = (properties, required = Object.keys(properties)) => ({
  type: 'object', properties, required, additionalProperties: false,
})
const text = (maxLength, pattern, minLength = 1) => ({
  type: 'string', minLength, maxLength, ...(pattern ? { pattern: '^(?:' + pattern + ')$' } : {}),
})
const integer = (minimum, maximum = 2147483647) => ({ type: 'integer', minimum, maximum })
const flag = { type: 'boolean' }
const state = integer(0, 1)
const id = text(128, '[A-Za-z0-9_-]+')
const wxVersion = { type: 'string', enum: ['release', 'trial', 'develop'] }
const ttVersion = { type: 'string', enum: ['current', 'latest'] }
const page = '[A-Za-z0-9_-][A-Za-z0-9._-]*(?:/[A-Za-z0-9_-][A-Za-z0-9._-]*)*'
const query = "[A-Za-z0-9!#$&'()*+,/:;=?@._~%-]*"
const route = (max) => text(max, '(?:' + page + '(?:\\?' + query + ')?|\\?' + query + ')')
const rgb = integer(0, 255)
const width = integer(280, 1280)
const code = { width, auto_color: flag, line_color: object({ r: rgb, g: rgb, b: rgb }), is_hyaline: flag, env_version: wxVersion }
const jump = object({ path: text(1024, '(?:/?' + page + ')?', 0), query: text(1024, query, 0), env_version: wxVersion }, [])
const expires = { expire_type: state, expire_time: integer(1, 253402300799), expire_interval: integer(1, 30) }
const ttLink = {
  query: { ...text(1024), description: 'JSON 对象字符串。跳转参数可能明文可见，不要填入凭据或个人资料。' },
  expire_time: { ...expires.expire_time, description: '未来的 Unix 时间戳，单位为秒。' },
  version_type: ttVersion,
}
const params = (names) => ({
  type: 'array', minItems: 2, maxItems: 2,
  items: object({ name: { type: 'string', enum: names }, value: text(1024) }),
})
const room = object({
  game_tick: integer(33), start_percent: integer(0, 100), udp_reliability_strategy: integer(0),
  game_last_time: integer(0, 3600), need_game_seed: flag,
}, ['game_tick', 'start_percent', 'udp_reliability_strategy'])
const media = (asyncCheck) => object({
  openid: id, version: integer(2, 2), scene: integer(1, asyncCheck ? 4 : 5),
  media_type: integer(asyncCheck ? 1 : 2, 2),
  media_url: {
    ...text(2048, 'https://(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\.)+[A-Za-z]{2,63}/[A-Za-z0-9_~@./-]+'),
    description: '已获授权且微信可下载的 HTTPS 文件地址，不能含凭据、查询参数或片段，最大 10 MB。' +
      (asyncCheck ? '音频限 MP3/AAC/AC3/WMA/FLAC/VORBIS/OPUS/WAV。图片限 JPG/JPEG/PNG/BMP/GIF。'
        : '图片限 JPG/JPEG/PNG/BMP/TIF/TIFF/WEBP/GIF。'),
  },
})
const message = { activity_id: id, target_state: state }
const rules = {
  wechat: {
    'wxa-sec-check media-check': {
      added: '0.41', path: '/wxa/game/content_spam/media_check_sync', input: media(false), maySubmit: true,
      details: '请确认已获授权向微信提交玩家 openid 和图片地址。media_type 固定为 2，返回本次图片检测的综合结果。',
      fields: ['trace_id', 'suggest', 'label'],
    },
    'wxa-sec-check media-check-async': {
      added: '0.41', path: '/wxa/media_check_async', input: media(true), maySubmit: true, asyncMedia: true,
      details: '请确认已获授权向微信提交近两小时访问过的玩家 openid 和素材地址。media_type 为 1 音频、2 图片。仅返回 trace_id，结果由微信异步推送。',
      fields: ['trace_id'],
    },
    'lock-step create-game-room': {
      added: '0.41', path: '/wxa/createwxagameroom', maySubmit: true, sensitive: 'access_info',
      input: object({
        ...room.properties,
        open_id_list: { type: 'array', minItems: 1, uniqueItems: true, items: id },
        need_user_info: { ...flag, enum: [false] }, room_ext_info: { ...text(32, undefined, 0), maxBytes: 32 },
      }, [...room.required, 'open_id_list']),
      details: '请确认已获所有成员授权提交 OpenID 建房，不申请头像昵称。房间凭据 access_info 仅保存到本人独占目录（0700）下的新 JSON 文件（0600）。',
    },
    'wxa-sec-check game-msg-sec-check': {
      path: '/wxa/game/content_spam/msg_sec_check',
      input: object({ openid: id, version: integer(2, 2), scene: integer(1, 5), content: text(2500) }),
      details: '只提交已获授权的玩家标识和待审文本。仅返回请求标识、综合建议和标签，不回传正文或玩家标识。',
      fields: ['trace_id', 'suggest', 'label'], maySubmit: true,
    },
    'updatable-message create-activity-id': {
      method: 'GET', path: '/cgi-bin/message/wxopen/activityid/create',
      input: object({}), fields: ['activity_id', 'expiration_time'],
      details: '创建普通动态消息的活动 ID，不指定私密消息分享者。',
    },
    'updatable-message set-updatable-msg': {
      path: '/cgi-bin/message/wxopen/updatablemsg/send', maySubmit: true,
      input: object({ ...message, template_info: object({ parameter_list: params(['member_count', 'room_limit', 'path', 'version_type']) }) }),
      details: '修改已分享的消息。状态 0 传 member_count 和 room_limit，状态 1 传 path 和 version_type，开始后无法恢复。',
    },
    'qr-code get-qr-code': {
      path: '/wxa/getwxacode', image: true,
      input: object({ path: route(1024), ...code }, ['path']),
      details: '生成永久有效的小程序码，占用总量配额。小游戏路径可只传 ?key=value。',
    },
    'qr-code get-unlimited-qr-code': {
      path: '/wxa/getwxacodeunlimit', image: true,
      input: object({ scene: text(32, "[A-Za-z0-9!#$&'()*+,/:;=?@._~-]+"), page: text(1024, page), check_path: flag, ...code }, ['scene']),
      details: '生成小程序码。scene 最长 32 个字符，page 不含查询参数和前导斜杠。',
    },
    'qr-code create-qr-code': {
      path: '/cgi-bin/wxaapp/createwxaqrcode', image: true,
      input: object({ path: route(128), width }, ['path']),
      details: '生成永久有效的二维码，占用总量配额。小游戏路径可只传 ?key=value。',
    },
    'url-scheme generate-scheme': {
      path: '/wxa/generatescheme', link: 'openlink',
      input: object({ jump_wxa: jump, is_expire: { ...flag, enum: [true] }, ...expires }, ['is_expire', 'expire_type']),
      details: '只创建限时 Scheme。expire_type 为 0 时传未来 30 天内的 expire_time（Unix 秒），为 1 时传 expire_interval（1 至 30 天）。',
    },
    'url-link generate-url-link': {
      path: '/wxa/generate_urllink', link: 'url_link',
      input: object({ ...jump.properties, ...expires }, ['expire_type']),
      details: '使用官方中转页。expire_type 为 0 时传未来 30 天内的 expire_time（Unix 秒），为 1 时传 expire_interval（1 至 30 天）。',
    },
    'cloudbase cloudbase-report-api': {
      path: '/tcb/cloudbasereport',
      input: object({
        report_action: { type: 'string', enum: ['sendSmsTask', 'openH5'] }, env_id: id, activity_id: id,
        task_id: id, phone_count: text(10, '[1-9][0-9]*'), channel_id: id, session_id: id,
      }, ['report_action', 'env_id', 'activity_id']),
      details: '仅上报已有事件。sendSmsTask 需 task_id 和 phone_count，openH5 需 channel_id 和 session_id。不会创建短信任务。',
    },
    'gamematch create-match-rule': {
      path: '/wxa/business/gamematch/creatematchrule', fields: ['match_id'],
      input: object({
        team_count: integer(1), team_member_count: integer(1), need_room_service_info: state, game_room_info: room,
      }, ['team_count', 'team_member_count']),
      details: '需要同步建房时设置 need_room_service_info 为 1 并传 game_room_info，总人数不得超过 10。不申请头像昵称。',
    },
    'gamematch delete-match-rule': {
      path: '/wxa/business/gamematch/deletematchrule', input: object({ match_id: id }), maySubmit: true,
      details: '删除指定匹配规则，执行前请核对同一应用下的 match_id。',
    },
    'gamematch set-match-id-open-state': {
      path: '/wxa/business/gamematch/setmatchopenstate', input: object({ match_id: id, open_state: state }), maySubmit: true,
      details: '变更指定匹配规则的可用性，0 关闭，1 打开。请先核对同一应用下的 match_id。',
    },
  },
  toutiao: {
    'share create-activity-id': {
      method: 'GET', path: '/mgplatform/api/apps/share/create_activity_id',
      input: object({}), fields: ['activity_id', 'expire_time'],
    },
    'share update-dynamic-message': {
      path: '/mgplatform/api/apps/share/update_dynamic_message', maySubmit: true,
      input: object({
        ...message, template_info: params(['memberCount', 'roomLimit']),
        query: text(1024, '[A-Za-z0-9_-]+=[A-Za-z0-9._~%-]+(?:&[A-Za-z0-9_-]+=[A-Za-z0-9._~%-]+)*'),
        version_type: ttVersion,
      }, ['activity_id', 'target_state']),
      details: '修改已分享的消息。状态 0 在 template_info 传 memberCount 和 roomLimit，状态 1 传 version_type 和可选的 query。',
    },
    'url-link generate': {
      path: '/mgplatform/api/apps/url_link/generate', link: 'url_link',
      input: object({ app_name: { type: 'string', enum: ['douyin'] }, ...ttLink }, ['app_name']),
      details: '生成抖音小游戏的 URL Link。仅支持 douyin 宿主。',
    },
    'schema generate': {
      path: '/mgplatform/api/apps/schema/generate', link: 'schema',
      input: object({ ...ttLink, no_expire: flag }, ['no_expire']),
      details: '生成明文 Schema。no_expire 为 true 时永久有效，否则需传未来 180 天内的 expire_time（Unix 秒）。',
    },
  },
}

const bad = (...fields) => fail('INVALID_ARGUMENT', '参数组合无效，请核对方法说明', fields)
function checkMessage(wx, args) {
  const { target_state: started, template_info: info } = args
  if (!wx && started) {
    if (!args.version_type || info) bad('version_type', 'template_info')
    return
  }
  const list = wx ? info.parameter_list : info
  if (!list || args.query || args.version_type) bad('template_info')
  const values = Object.fromEntries(list.map(({ name, value }) => [name, value]))
  if (started) {
    if (!wxVersion.enum.includes(values.version_type)) bad('template_info')
    validate(object({ path: route(1024) }), { path: values.path })
    return
  }
  const count = values[wx ? 'member_count' : 'memberCount']
  const limit = values[wx ? 'room_limit' : 'roomLimit']
  if (!/^(0|[1-9]\d{0,8})$/.test(count) || !/^[1-9]\d{0,8}$/.test(limit) || Number(count) > Number(limit))
    bad('template_info')
}

function check(wx, rule, args) {
  if (args.media_url) {
    const url = URL.parse(args.media_url)
    const format = args.media_type === 1 ? /\.(mp3|aac|ac3|wma|flac|vorbis|opus|wav)$/i
      : rule.asyncMedia ? /\.(jpe?g|png|bmp|gif)$/i : /\.(jpe?g|png|bmp|tiff?|webp|gif)$/i
    if (!url || url.hostname.length > 253 || /\.(local|localhost|internal)$/i.test(url.hostname) ||
        /\/\.{1,2}\//.test(args.media_url)) bad('media_url')
    if (!format.test(url.pathname))
      fail('INVALID_ARGUMENT', 'media_url 文件后缀与 media_type 不符，请按 Schema 所列格式填写', ['media_url', 'media_type'])
  }
  if (args.target_state !== undefined) checkMessage(wx, args)
  if (args.team_count !== undefined && (
    !!args.need_room_service_info !== !!args.game_room_info ||
    (args.need_room_service_info && args.team_count * args.team_member_count > 10)
  )) bad('team_count', 'team_member_count', 'game_room_info')
  if (args.report_action) {
    const sms = args.report_action === 'sendSmsTask'
    for (const key of ['task_id', 'phone_count', 'channel_id', 'session_id'])
      if (Object.hasOwn(args, key) !== (sms === ['task_id', 'phone_count'].includes(key))) bad(key)
  }
  if (rule.image) {
    if (args.line_color && args.auto_color) bad('line_color', 'auto_color')
    if (new URLSearchParams(args.path?.split('?')[1] ?? args.scene).has('scancode_time')) bad('path', 'scene')
  }
  if (!rule.link) return
  if (wx) {
    if ((args.expire_type === 0) !== !!args.expire_time || (args.expire_type === 1) !== !!args.expire_interval)
      bad('expire_type', 'expire_time', 'expire_interval')
  } else {
    if (rule.link === 'schema' && args.no_expire === !!args.expire_time) bad('expire_time', 'no_expire')
    if (args.query) {
      let data
      try { data = JSON.parse(args.query) } catch {}
      if (!data || typeof data !== 'object' || Array.isArray(data)) bad('query')
    }
  }
  if (args.expire_time) {
    const ttl = args.expire_time - Math.floor(Date.now() / 1000)
    if (ttl <= 0 || ttl > (wx ? 30 : 180) * 86400) bad('expire_time')
  }
}

const unknown = () => fail('OUTCOME_UNKNOWN', '官方响应未确认本次请求')
const validId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v)
function checkLink(wx, field, link, args) {
  if (typeof link !== 'string' || !/^[!-~]{1,8192}$/.test(link) || /[\\#]/.test(link)) unknown()
  if (field === 'schema') {
    if (!link.startsWith('sslocal://microgame?')) unknown()
    const p = new URL(link).searchParams
    if (p.getAll('app_id').length !== 1 || p.get('app_id') !== args.appId ||
        (args.version_type && p.get('version_type') !== args.version_type)) unknown()
  } else if (field === 'openlink') {
    if (!/^weixin:\/\/dl\/business\/\?t=[a-zA-Z0-9_-]+$/.test(link)) unknown()
  } else if (!(wx ? /^https:\/\/wxaurl\.cn\/[a-zA-Z0-9_-]+$/ : /^https:\/\/l\.douyin\.com\/[a-zA-Z0-9_-]+$/).test(link)) unknown()
}

function response(wx, rule, data, args) {
  if (wx ? data.errcode !== 0 : data.err_no !== 0 || data.err_msg !== '' || !validId(data.log_id)) unknown()
  const result = wx ? data : data.data
  for (const envelope of [data, data.data, data.result, data.base_resp, data.BaseResp]) {
    if (envelope === undefined) continue
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) ||
        envelope.ok === false || envelope.success === false || envelope.dry_run || envelope.dryRun || envelope.skipped ||
        /^(failed|failure|error|rejected|skipped|cancelled)$/i.test(String(envelope.status)) ||
        envelope.errors?.length || envelope.error || envelope.sent === false) unknown()
    for (const k of ['errcode', 'err_no', 'err_code', 'errno', 'code', 'ret', 'status_code', 'StatusCode', 'errNo', 'errCode'])
      if (Object.hasOwn(envelope, k) && envelope[k] !== 0) unknown()
    for (const k of ['activity_id', 'match_id', 'target_state', 'open_state', 'openid', 'open_id_list', 'media_url', 'media_type'])
      if (Object.hasOwn(args, k) && Object.hasOwn(envelope, k) && !isDeepStrictEqual(envelope[k], args[k])) unknown()
  }
  if (rule.sensitive) {
    const access = result.data?.access_info
    if (typeof access !== 'string' || !/^[^\p{Cc}]{1,16384}$/u.test(access) || !access.trim() ||
        args.open_id_list.includes(access)) unknown()
    return { access_info: access }
  }
  if (rule.link) {
    checkLink(wx, rule.link, result?.[rule.link], args)
    return { [rule.link]: result[rule.link] }
  }
  if (rule.fields?.includes('trace_id')) {
    const { trace_id } = result
    if (!validId(trace_id) || trace_id === args.openid || trace_id === args.content || args.media_url?.includes(trace_id)) unknown()
    if (rule.asyncMedia) return { trace_id }
    const { suggest, label } = result.result ?? {}
    if (!['risky', 'pass', 'review'].includes(suggest) || !Number.isSafeInteger(label) || label < 0) unknown()
    if (args.media_url && (suggest === 'review' || ![100, 10001, 20001, 20002, 20003, 20006, 20012, 21000].includes(label))) unknown()
    return { trace_id, suggest, label }
  }
  for (const key of rule.fields ?? []) {
    const value = result?.[key]
    if (key.endsWith('_id') ? !validId(value) : !Number.isSafeInteger(value) || value <= 0) unknown()
  }
  return Object.fromEntries((rule.fields ?? []).map((k) => [k, result[k]]))
}

function binding(channel, key) {
  if (!Object.hasOwn(rules, channel) || !Object.hasOwn(rules[channel], key)) return
  const rule = rules[channel][key]
  const wx = channel === 'wechat'
  const appId = { type: 'string', pattern: wx ? '^wx[a-zA-Z0-9]{16}$' : '^tt[a-zA-Z0-9]{8,40}$', description: '须与已有服务端令牌绑定的 AppID 一致。' }
  const input = object({ appId, ...rule.input.properties }, ['appId', ...rule.input.required])
  if (rule.image) {
    input.properties.resultFile = { ...text(4096), description: '新建 .img 文件的绝对路径，按原样保存 JPEG 或 PNG，不覆盖已有文件。' }
    input.required.push('resultFile')
  }
  return { rule, wx, input, http: { method: rule.method ?? 'POST', path: rule.path } }
}

// Called twice: before hashing, then again on the confirmed, captured input.
// Local destinations and AppID are never included in the JSON body.
export function httpWriteRequest(channel, key, values) {
  const approved = binding(channel, key)
  if (!approved) fail('WRITE_DISABLED', '未开放该接口的写入')
  const { rule, wx, input, http } = approved
  const { appId, resultFile, ...body } = validate(input, values)
  check(wx, rule, body)
  return {
    ...http, appId, ...(http.method === 'POST' ? { body } : {}),
    image: rule.image, verify: (data) => response(wx, rule, data, { appId, ...body }),
  }
}

export function httpWrite(m) {
  const { channel } = m
  const key = m.path.join(' ')
  const approved = binding(channel, key)
  if (!approved || !isDeepStrictEqual(m.http, approved.http) ||
      m.tool !== (approved.wx ? 'api.weixin.qq.com' : 'minigame.zijieapi.com')) return
  const { rule, wx, input, http } = approved
  const privateField = rule.link ?? rule.sensitive
  return {
    added: rule.added ?? '0.40', transport: 'http', http, input: structuredClone(input),
    auth: {
      mode: 'server-token', bind: 'appId', identity: 'local-binding-check-echo', refresh: false,
      environment: wx ? ['LIGHTFOLD_WX_APP_ID', 'LIGHTFOLD_WX_TOKEN'] : ['LIGHTFOLD_TT_APP_ID', 'LIGHTFOLD_TT_TOKEN'],
    },
    details: rule.details, maySubmit: rule.maySubmit, outputFields: rule.fields ?? [],
    ...(rule.image ? { imageOutput: 'resultFile' } : {}),
    ...(privateField ? {
      privateFields: { [privateField]: privateField }, requiredResult: true, sensitive: !!rule.sensitive,
      privateResult: (body) => ({ [privateField]: body[privateField] }),
    } : {}),
    argv(values) {
      httpWriteRequest(channel, key, values)
      return [http.method, http.path]
    },
    async prepare(values) {
      const api = await import('./open-api.mjs')
      return api[channel].prepareWrite(key, values)
    },
  }
}
