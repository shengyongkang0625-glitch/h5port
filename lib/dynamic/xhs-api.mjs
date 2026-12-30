// The mini-game guide (DC259374) names these two shared APIs (DC216918).
// A GET can consume a login code. Neither operation is safe to replay.
import { fail } from './tool.mjs'

const docs = 'https://miniapp.xiaohongshu.com/doc/'
export const policy = Object.freeze({})

function input(field) {
  return {
    type: 'object',
    properties: { [field]: { type: 'string', description: '小红书小游戏 AppID' } },
    required: [field],
    additionalProperties: false,
    description: '仅供查阅。鉴权字段见 auth，请勿向 Lightfold 提供密钥、令牌或登录码。',
  }
}

export function snapshot() {
  return {
    version: '2026-12-30',
    methods: [
      {
        path: ['access-token', 'get-access-token'],
        native: 'getAccessToken',
        description: '签发小游戏服务端调用令牌，可能缩短旧令牌的有效期',
        risk: 'high-risk-write',
        docs: docs + 'DC917802',
        http: { method: 'POST', path: '/api/rmp/token' },
        auth: { mode: 'app-secret', body: ['secret'] },
        input: input('appid'),
        output: null,
        unsupported: '需要 AppSecret，应由游戏后端统一管理令牌的签发与刷新。',
      },
      {
        path: ['login', 'code2-session'],
        native: 'code2Session',
        description: '用一次性登录码换取小游戏玩家标识和会话密钥',
        risk: 'high-risk-write',
        docs: docs + 'DC196813',
        http: { method: 'GET', path: '/api/rmp/session' },
        auth: { mode: 'server-token', query: ['access_token', 'code'] },
        input: input('app_id'),
        output: null,
        unsupported: '会消耗一次性登录码，玩家会话密钥仅应由游戏后端保管。',
      },
    ],
  }
}

export function plan() {
  fail('RESTRICTED', '小红书小游戏令牌和登录接口仅供查阅')
}
export const run = plan
