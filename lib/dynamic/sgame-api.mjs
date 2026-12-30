// Documented game server endpoints only. Client SDK calls and callbacks to
// the developer's own server are not Bilibili server actions.
import { fail } from './tool.mjs'

const docs = 'https://miniapp.bilibili.com/small-game-doc/'
const text = { type: 'string' }
const appid = { ...text, description: 'B 站小游戏 AppID' }
const id = { ...text, maxLength: 32 }
const money = { type: 'integer', format: 'int64', minimum: 1, description: '单位为分' }
const payment = { mode: 'payment-signature', query: ['access_key', 'ts', 'sign'] }
const callbacks = {
  notify_url: { ...text, maxLength: 128, description: '回调地址不带查询参数' },
  extra_data: { ...text, maxLength: 512 },
}
const order = '/open/open_api/v1/platform/order/'

const routes = [
  {
    path: ['access-token', 'get-access-token'],
    native: 'getAccessToken',
    description: '签发小游戏后台接口调用凭据，重新获取会使原令牌失效',
    risk: 'high-risk-write',
    docs: docs + 'api/open/getAccessToken',
    http: { method: 'GET', path: '/api/cgi-bin/token' },
    auth: { mode: 'app-secret', query: ['secret'] },
    properties: { appid, grant_type: { ...text, enum: ['client_credential'] } },
    unsupported: '应由小游戏后端统一管理 AppSecret 和令牌刷新。',
  },
  {
    path: ['login', 'code2-session'],
    native: 'code2Session',
    description: '消耗一次性登录凭证，获取玩家标识与会话密钥',
    risk: 'high-risk-write',
    docs: docs + 'open/login/#code2session',
    http: { method: 'GET', path: '/api/sns/jscode2session' },
    auth: { mode: 'app-secret', query: ['secret', 'js_code'] },
    properties: {
      appid,
      grant_type: { ...text, enum: ['authorization_code'] },
      vAppId: { ...text, description: '虚拟小游戏 ID，须与 bl.login 一致' },
    },
    required: ['appid', 'grant_type'],
    unsupported: '登录凭证只能使用一次，玩家会话密钥应保存在游戏后端。',
  },
  {
    path: ['login', 'check-session-key'],
    native: 'checkSessionKey',
    description: '验证玩家会话密钥的签名',
    risk: 'read',
    docs: docs + 'api/open/checkSessionKey',
    http: { method: 'GET', path: '/api/bla/checksession' },
    auth: { mode: 'server-token', query: ['access_token', 'signature'] },
    properties: { openid: text, sig_method: { ...text, enum: ['hmac_sha256'] } },
    unsupported: '需要玩家标识、登录态签名和服务端令牌。',
  },
  {
    path: ['qrcode', 'create-bla-qrcode'],
    native: 'createBLAQRCode',
    description: '生成已发布小游戏的永久二维码，消耗数量配额',
    risk: 'write',
    docs: docs + 'api/open/createBLAQRCode',
    http: { method: 'GET', path: '/api/cgi-bin/blaapp/createblaqrcode' },
    auth: { mode: 'server-token', query: ['access_token'] },
    properties: { width: { type: 'number', minimum: 280, maximum: 1280, default: 430 } },
    required: [],
    unsupported: '生成会消耗配额。官方请求示例为 GET，注意事项又指定 POST，未核实传参方式。',
  },
  {
    path: ['order', 'create'],
    description: '创建小游戏支付订单',
    risk: 'high-risk-write',
    docs: docs + 'sgame-recharge.html',
    http: { method: 'POST', path: order + 'create' },
    auth: payment,
    properties: {
      app_id: appid,
      open_id: text,
      dev_order_id: id,
      amount: money,
      product_type: { type: 'integer', enum: [5] },
      product_id: id,
      product_name: id,
      product_desc: { ...text, maxLength: 64 },
      ...callbacks,
    },
    required: ['app_id', 'open_id', 'dev_order_id', 'amount', 'product_type', 'product_id', 'product_name'],
    unsupported: '需独立支付权限和签名，会创建真实订单。',
  },
  {
    path: ['order', 'query'],
    description: '查询小游戏支付订单明细与状态',
    risk: 'read',
    docs: docs + 'sgame-recharge.html',
    http: { method: 'GET', path: order + 'query' },
    auth: payment,
    properties: { app_id: appid, order_id: text },
    unsupported: '涉及单笔支付信息，需要游戏后端的独立支付签名。',
  },
  {
    path: ['order', 'refund'],
    description: '对已支付的小游戏订单发起退款',
    risk: 'high-risk-write',
    docs: docs + 'sgame-recharge.html',
    http: { method: 'POST', path: order + 'refund' },
    auth: payment,
    properties: {
      app_id: appid,
      order_id: text,
      dev_order_id: id,
      dev_refund_id: id,
      refund_amount: money,
      refund_desc: id,
      ...callbacks,
    },
    required: ['app_id', 'order_id', 'dev_order_id', 'dev_refund_id', 'refund_amount', 'refund_desc'],
    unsupported: '需独立支付权限和签名，会发起真实退款。',
  },
]

export function snapshot() {
  const methods = routes.map(({ properties, required = Object.keys(properties), ...info }) => ({
    ...info,
    input: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
      description: '仅供查阅。鉴权字段见 auth.query，请勿向 Lightfold 提供凭据。',
    },
    output: null,
  }))
  return structuredClone({ version: '2026-12-30', methods })
}

export const policy = Object.freeze({})
export function plan() {
  fail('RESTRICTED', 'B 站小游戏服务端接口仅供查阅')
}
export const run = plan
