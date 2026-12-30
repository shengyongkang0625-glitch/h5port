// Only documented mini-game methods. Do not borrow Mini Program lifecycle
// methods, merchant credentials or the IDE session for payment queries.
import { fail } from './tool.mjs'
export const policy = Object.freeze({})
const routes = [
  [
    'user.gamecenter.payment.querystatus',
    64,
    '查询小游戏充值状态',
    '9d7eec62_alipay.user.gamecenter.payment.querystatus?pathHash=9005e670',
  ],
  [
    'user.gamepaycoin.tradeorder.query',
    128,
    '查询小游戏虚拟币单笔交易，数量单位为虚拟币',
    'fd25658e_alipay.user.gamepaycoin.tradeorder.query?scene=common&pathHash=a9652980',
  ],
]
export function snapshot() {
  return {
    version: '1.0',
    methods: routes.map(([key, maxLength, description, doc]) => {
      const native = 'alipay.' + key
      return {
        path: key.split('.'),
        native,
        description,
        docs: 'https://opendocs.alipay.com/mini-game/' + doc,
        http: { method: 'POST', path: '/gateway.do', action: native },
        auth: { mode: 'payment-signature', signType: 'RSA2' },
        risk: 'read',
        input: {
          type: 'object',
          description: '仅列出 biz_content 业务参数。需要玩家标识，优先 open_id。',
          properties: {
            custom_id: { type: 'string', minLength: 1, maxLength },
            open_id: { type: 'string', minLength: 1, maxLength: 64 },
            user_id: { type: 'string', minLength: 1, maxLength: 16 },
          },
          required: ['custom_id'],
          anyOf: [{ required: ['open_id'] }, { required: ['user_id'] }],
          additionalProperties: false,
        },
        output: null,
        unsupported: '需已签约的游戏后端签名并核对玩家身份。单笔交易仅供查阅，请勿提供订单、玩家标识或密钥。',
      }
    }),
  }
}
export function plan() {
  fail('RESTRICTED', '支付宝单笔订单只供查阅')
}
export const run = plan
