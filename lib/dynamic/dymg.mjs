import { setting } from '../compat.mjs'
import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { dateBefore, day } from '../core.mjs'
import routes from './dymg-reads.json' with { type: 'json' }
import { fail } from './tool.mjs'
import { validate } from './validate.mjs'

// dymg has text help only. The normalized options come from the 34 business
// command help pages and references/commands in @douyin-minigame/cli 0.10.0.
// dymgReady checks the exact reviewed JS bundle digest, not a PATH executable.
const catalog = JSON.parse(gunzipSync(fs.readFileSync(new URL('./dymg.json.gz', import.meta.url))))
export const policy = Object.fromEntries(
  Object.entries(routes).map(([command, route]) => [
    command.replace(':', ' '),
    route.account ? {} : { projectFields: { appId: 'appId' } },
  ]),
)

export function snapshot() {
  const copy = structuredClone(catalog)
  for (const m of copy.methods) {
    const account = routes[m.path.join(':')]?.account
    m.auth = {
      mode: 'official-cli',
      scope: account ? 'account' : 'game',
      runtime: 'Node.js 24.x',
      refresh: false,
    }
    if (account) m.details = [m.details, '账号级查询，请省略 --root 与 appId。'].filter(Boolean).join(' ')
  }
  return copy
}

export async function live() {
  if (setting('DYMG_VERSION') !== undefined && setting('DYMG_VERSION') !== catalog.version)
    fail('VERSION_MISMATCH', 'dymg 版本与已核对的目录不符')
  if (!process.versions.node.startsWith('24.'))
    fail(
      'RUNTIME_MISMATCH',
      'dymg 需要 Node.js 24.x，当前版本为 ' + process.version + '。请使用 Node.js 24 运行 Lightfold',
    )
  const { dymgReady } = await import('../dy-report.mjs')
  if (!dymgReady()) fail('MISSING_TOOL', '需要 Node 24 和通过校验的官方 dymg ' + catalog.version)
  return snapshot()
}

function invalid(...fields) {
  fail('INVALID_ARGUMENT', '参数不符合 dymg 的取值或组合约束，请查看 schema', fields)
}

// Native date limits are inclusive, relative to the CLI's Asia/Shanghai day.
function dates(command, args) {
  const today = day()
  const start = args.startDate ?? args.activateStartDate
  const end = args.endDate ?? args.activateEndDate
  const fields = command.startsWith('growth:')
    ? ['activateStartDate', 'activateEndDate']
    : ['startDate', 'endDate']
  if (start > end) invalid(...fields)
  let earliest, latest
  if (command === 'analytics:realtime-query') earliest = latest = today
  else if (command.startsWith('analytics:'))
    [earliest, latest] = [dateBefore(89, today), dateBefore(1, today)]
  else if (command.startsWith('performance:'))
    [earliest, latest] = [dateBefore(30, today), dateBefore(1, today)]
  else if (command.startsWith('revenue:ad-income-'))
    [earliest, latest] = [dateBefore(364, today), dateBefore(1, today)]
  else if (command === 'growth:metric-query')
    [earliest, latest] =
      args.freshnessType === 1
        ? [dateBefore(1, today), today]
        : [dateBefore(179, today), dateBefore(1, today)]
  else if (command === 'revenue:payment-income-query') {
    latest = today
    if (Date.parse(end) - Date.parse(start) >= 90 * 86400000) invalid(...fields)
  } else if (command === 'publisher:task-list') latest = today
  if ([start, end].some((v) => v && ((earliest && v < earliest) || (latest && v > latest))))
    invalid(...fields)
  if (args.statMonths) {
    const month = (s) => Number(s.slice(0, 4)) * 12 + Number(s.slice(4, 6))
    const current = month(today.replace('-', ''))
    if (args.statMonths.split(',').some((v) => month(v) > current || month(v) < current - 71))
      invalid('statMonths')
  }
}

function growth(args) {
  const channels = args.firstChannel.split(',')
  for (const id of args.secondChannel?.split(',') ?? []) {
    const parent = id === '1' ? '1' : Number(id) <= 3 ? '2' : Number(id) <= 5 ? '3' : '4'
    if (!channels.includes(parent)) invalid('firstChannel', 'secondChannel')
  }
  const metrics = new Set(args.metric.split(','))
  const required = new Set([...metrics].filter((id) => Number(id) > 3))
  for (const rule of args.lifeTime ?? []) {
    const [id, values] = rule.split(':')
    if (!metrics.has(id)) invalid('metric', 'lifeTime')
    for (const n of values.split(',').map(Number)) {
      const allowed =
        Number(id) <= 3
          ? n === 1
          : args.freshnessType === 1
            ? n <= 2
            : n <= 14 || (id === '22' && n <= 90) || [30, 45, 60, 75, 90, 120, 150, 180].includes(n)
      if (!allowed) invalid('lifeTime')
    }
    required.delete(id)
  }
  if (required.size) invalid('metric', 'lifeTime')
}

function request(m, input) {
  const command = m.path.join(':')
  if (!Object.hasOwn(routes, command)) fail('RESTRICTED', '此 dymg 方法仅供发现')
  const method = catalog.methods.find((item) => item.path.join(':') === command)
  const args = validate(method.input, input)
  dates(command, args)
  if (command === 'growth:metric-query') growth(args)
  if (command === 'insight:ranking-list' && (args.page ?? 1) * (args.pageSize ?? 20) > 200)
    invalid('page', 'pageSize')
  const flags = []
  for (const key of Object.keys(method.input.properties)) {
    if (!Object.hasOwn(args, key)) continue
    const flag = '--' + key.replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase())
    const value = args[key]
    if (typeof value === 'boolean') {
      if (value) flags.push(flag)
      continue
    }
    for (const item of Array.isArray(value) ? value : [value]) {
      const text = String(item)
      if (!text.trim() || /[\0\r\n]/.test(text) || (text.startsWith('-') && text !== '-1')) invalid(key)
      flags.push(flag, text)
    }
  }
  return { command, flags, id: args.appId }
}

export function plan(m, args) {
  const { command, flags } = request(m, args)
  return { argv: ['--caller', 'codex', ...command.split(':'), ...flags] }
}

export async function run(m, args, { root } = {}) {
  const { command, flags, id } = request(m, args)
  try {
    const { dymgQuery } = await import('../dy-report.mjs')
    return await dymgQuery(root, command, flags, id)
  } catch (error) {
    if (['TOKEN_INVALID', 'TOKEN_EXPIRED'].includes(error.code))
      throw Object.assign(new Error(error.message), { code: 'AUTH_REQUIRED', providerCode: error.code })
    throw error
  }
}
