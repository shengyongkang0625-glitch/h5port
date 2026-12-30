// 233 B2B payment API. Does not imply H5 eligibility or a game analytics endpoint.
import { fail } from './tool.mjs'
export const policy = Object.freeze({})
export function snapshot() {
  return {
    version: 'v2',
    methods: [
      {
        path: ['trade', 'order', 'query'],
        description: '按订单号查 233 支付订单，仅限已接入支付服务的发行方后端。',
        docs: 'https://doc.233leyuan.com/SDK/server_access.html',
        risk: 'read',
        http: { method: 'POST', path: '/v2/trade/order/query' },
        auth: { mode: 'payment-signature', headers: ['APPKEY', 'SIGN'] },
        input: {
          type: 'object',
          properties: {
            tradeNo: { type: 'string', description: '233 平台订单号，推荐' },
            cpOrderId: { type: 'string', description: '发行方订单号，兼容旧接入' },
          },
          required: [],
          anyOf: [{ required: ['tradeNo'] }, { required: ['cpOrderId'] }],
          additionalProperties: false,
        },
        output: null,
        unsupported: '单笔支付数据需要独立签名和交易权限。仅供查阅，请勿提供订单或密钥。',
      },
    ],
  }
}
export function plan() {
  fail('RESTRICTED', '233 单笔订单只供查阅')
}
export const run = plan
