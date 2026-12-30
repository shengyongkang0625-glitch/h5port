// Official CLI identity reads are intentionally narrow. Do not forward the
// account envelope, list of other games, environment, tokens or diagnostics.
import { tapVersion } from './tap.mjs'
import { fail } from './tool.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const str = { type: 'string' }
const bool = { type: 'boolean' }
export const identitySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['authenticated'],
  properties: {
    authenticated: bool,
    accessGranted: { ...bool, description: '仅在官方返回独立使用资格时提供。登录不等于有资格。' },
    expiresAt: { type: ['string', 'integer'], description: '官方返回的会话到期值，保持原单位' },
    account: {
      type: 'object',
      additionalProperties: false,
      required: ['id'],
      properties: { id: str, name: str },
    },
  },
}
// overview is a native CLI command outside TapTap's generated API tree.
// Pin the supported catalog and confirm its CLI help before the read.
export function withOverview(id, source, reviewedReads = false) {
  if (
    id !== 'taptap' ||
    (source.version !== tapVersion && !reviewedReads) ||
    source.methods.some((m) => m.path.join(' ') === 'overview')
  )
    return source
  return {
    ...source,
    methods: [
      ...source.methods,
      {
        path: ['overview'],
        native: 'overview',
        description: '当前登录状态和已选开发者。仅返回当前身份字段。',
        risk: 'read',
        input: { type: 'object', additionalProperties: false, properties: {}, required: [] },
        binding: { args: [], flags: {}, fixed: ['--page-size', '1'] },
        output: identitySchema,
        declaration: 'cli-help',
      },
    ],
  }
}
export async function checkOverview(tool) {
  try {
    const { stdout } = await promisify(execFile)(tool.file, ['overview', '--help'], {
      env: tool.env,
      cwd: tool.env.HOME,
      timeout: 10000,
      maxBuffer: 65536,
    })
    if (
      /\btaptap-cli overview\b/.test(stdout) &&
      /^Risk: read\s*$/m.test(stdout) &&
      stdout.includes('--page-size')
    )
      return
  } catch {}
  fail('SCHEMA_CHANGED', 'TapTap overview 不符合已核验的只读命令声明')
}
function account(id, name) {
  if (!((Number.isSafeInteger(id) && id > 0) || (typeof id === 'string' && /^[1-9][0-9]{0,23}$/.test(id))))
    return
  const item = { id: String(id) }
  if (
    typeof name === 'string' &&
    name.trim() &&
    name.length <= 100 &&
    !/[\p{Cc}\p{Cf}<>]|:\/\/|^Bearer\s/iu.test(name)
  )
    item.name = name
  return item
}
export function identity(method, raw) {
  const bad = () => fail('INVALID_RESPONSE', '官方工具未确认当前登录身份')
  if (method === 'taptap.overview') {
    const authenticated = raw.data?.authentication?.authenticated
    if (typeof authenticated !== 'boolean') bad()
    const dev = raw.data.selectedDeveloper
    const selected = authenticated && account(dev?.id, dev?.name)
    return { authenticated, ...(selected ? { account: selected } : {}) }
  }
  if (method === 'bilibili.toy.whoami') {
    const user = account(raw.uid, raw.name)
    if (!user) bad()
    return { authenticated: true, account: user }
  }
  if (method === 'douyin.bridge.auth.status') {
    if (typeof raw.logged_in !== 'boolean') bad()
    const data = { authenticated: raw.logged_in }
    if (data.authenticated && typeof raw.access_granted === 'boolean') data.accessGranted = raw.access_granted
    if (
      data.authenticated &&
      (Number.isSafeInteger(raw.expire_time) ||
        (typeof raw.expire_time === 'string' && /^[0-9T:.+Z -]{1,40}$/.test(raw.expire_time)))
    )
      data.expiresAt = raw.expire_time
    return data
  }
  bad()
}
