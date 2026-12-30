import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { isDeepStrictEqual, promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { hash, json } from '../core.mjs'
import { parseJson } from '../provider-tools.mjs'
import { fail, resolveTool } from './tool.mjs'
import { projectPoki } from './poki-output.mjs'
import { validate } from './validate.mjs'
import reads from './poki-reads.json' with { type: 'json' }

// @poki/cli 0.3.0, ISC. Snapshot contains the original notice, npm integrity,
// poki help --all --full --format json and the names from data tables,
// metrics and recipes. The 29 index nodes are not separate methods.
const source = JSON.parse(gunzipSync(fs.readFileSync(new URL('./poki.json.gz', import.meta.url))))
const { commands } = source.help
const leaves = commands.filter((m) => !commands.some((n) => n.command.startsWith(m.command + ' ')))
const fields = leaves
  .filter((m) => m.risk === 'offline' && / fields?$/.test(m.command))
  .map((m) => [m.command.slice(5), {}])
export const policy = Object.freeze({ ...reads, ...Object.fromEntries(fields) })

// Exclude team-wide, raw feedback, stack traces and free parameter overrides.
// The full dictionary and every template remain available offline.
const aggregate = [
  'game-earnings',
  'game-gameplays',
  'game-users',
  'conversion-to-play',
  'monetization',
  'total-time-spent',
  'engagement-per-gameplay',
  'netlib-hourly',
  'all-game-events',
  'game-event-starts-export',
  'game-event-visibility-export',
  'game-events-export',
  'game-events',
]
const names = {
  'data run': aggregate,
  'data table': source.dict.tables,
  'data metric': source.dict.metrics,
  'data recipe': source.dict.recipes,
}
const risks = {
  offline: 'read',
  read_only: 'read',
  local_write: 'write',
  mutation: 'write',
  destructive: 'high-risk-write',
  non_atomic: 'high-risk-write',
}
const notes = {
  'data run':
    '游戏聚合查询。指定 lastDays 或同时指定 fromDate 和 toDate。日期按 Europe/Amsterdam 计算。validateOnly 为 true 时只做本地校验。',
  'data query':
    '只接受内联 JSON 对象字符串，固定 --validate-only。query 可传 JSON.stringify(查询对象)。仅在本地检查查询结构与聚合语义。线上聚合查询使用 data.run。',
  'data recipe': '离线查看查询模板，可选填目标和日期。原始反馈与错误堆栈模板仅供查看。',
  'data freshness': '查询各表最近更新时间。validateOnly 为 true 时只做本地校验。',
  'playtest-recordings list': '只返回游戏、版本、处理状态和归档时间。省略录屏标识、链接和测试者信息。',
  'reviews get': '只返回审核标识、状态、已读标记与时间，不返回评语、人员或报告链接。',
  'chat-suggestions list': '仅返回建议标识、游戏、使用次数和时间，不返回文本。',
  'chat-suggestion-requests get': '仅返回请求标识、游戏、状态和时间。',
  'game-change-requests get': '仅返回请求标识、游戏、状态和时间。若官方接口忽略 ID 筛选，不执行全量回退。',
  'animated-thumbnails get': 'has_base 表示当前有动图。仅保留上传状态与变更请求标识。',
  'github-builds list':
    '只返回连接和构建状态、标识、模式、修订号与时间，省略仓库、提交内容、日志和预览链接。',
  'netlib-lobbies list': '仅返回人数、容量、公开和密码状态与时间，不返回房间标识、房间码或自定义数据。',
  'media-kit get': '只读素材标识、游戏、类型、状态、尺寸、大小和时间。不等待处理完成。',
  whoami: '读取账号会更新 last_seen，仅供查看。',
  'games readiness': '读取账号会更新 last_seen，仅供查看。',
  'games create': '官方仅支持在 Poki for Developers 手动创建游戏。',
}
const id = '[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}'
const keyFor = (name) =>
  ({ '--team': 'teamId', '--game': 'gameId', '--version': 'versionId' })[name] ??
  name.replace(/^--/, '').replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())
const allowedOptions = new Set([
  '--team',
  '--game',
  '--version',
  '--archived',
  '--page',
  '--page-size',
  '--filter',
  '--sort',
  '--status',
  '--testing-only',
  '--query',
  '--query-only',
  '--validate-only',
  '--from-date',
  '--to-date',
  '--last-days',
  '--limit',
  '--offset',
])

function rule(key, item) {
  const field = keyFor(item.name)
  const r = { type: 'string', description: item.description }
  if (item.values) r.enum = item.values
  if (item.default !== undefined) r.default = item.default
  if (item.type === 'boolean') r.type = 'boolean'
  if (item.type.includes('integer')) {
    r.type = 'integer'
    if (item.type === 'positive integer') r.minimum = 1
    if (item.type === 'non-negative integer') r.minimum = 0
  }
  if (item.type === 'date') r.format = 'date'
  if (!Object.hasOwn(policy, key)) return item.repeatable ? { type: 'array', items: r } : r
  if (/Id$/.test(field)) {
    r.pattern = id
    if (field === 'gameId' || field === 'teamId')
      r.description = 'Poki ' + field + '，不使用当前工作目录的默认目标'
  }
  if (field === 'name' && names[key]) r.enum = names[key]
  if (key === 'data column' && field === 'table') r.enum = source.dict.tables
  if (['name', 'column'].includes(field) && !r.enum) r.pattern = '[A-Za-z][A-Za-z0-9_.-]{0,127}'
  if (key === 'data query' && field === 'query') {
    r.description = '内联 JSON 对象字符串，禁止文件、标准输入与 TOON'
    r.maxLength = 32768
  }
  if (key === 'data query' && field === 'validateOnly') Object.assign(r, { enum: [true], default: true })
  if (field === 'filter' || field === 'sort') {
    const safe =
      {
        'playtest-recordings list': /^(?:version_id|state)$/,
        'chat-suggestions list': /^(?:yesterday_uses|last_7_days_uses|created_at|updated_at)$/,
        'netlib-lobbies list':
          /^(?:peer_count|ghosts|max_players|public|has_password|updated_at|created_at)$/,
      }[key] ??
      /^(?:id|title|name|created_at|updated_at|status|state|progress|archived_at|cached_latest_review_status|queue_time|start_date|end_date|feedback_count|version_id|started|target_gameplays)$/
    const fields = (item.description.match(/Supported fields: ([^.]+)/)?.[1] ?? '')
      .split(', ')
      .filter((s) => safe.test(s))
    if (!fields.length) return null
    if (field === 'sort') r.enum = fields.flatMap((s) => [s, '-' + s])
    else r.pattern = '(?:' + fields.join('|') + ')=[a-zA-Z0-9_,.:-]{1,128}'
    r.description =
      field === 'sort' ? '排序字段，前缀 - 表示降序' : 'JSON:API 筛选条件，支持 ' + fields.join(', ')
  }
  return item.repeatable ? { type: 'array', items: r, minItems: 1, maxItems: 32 } : r
}

function method(m) {
  const key = m.command.slice(5),
    permit = policy[key]
  const local = m.risk === 'offline' || permit?.preflight
  const input = { type: 'object', properties: {}, required: [], additionalProperties: false }
  const binding = { args: [], flags: {} }
  for (const item of [...(m.input_schema?.arguments ?? []), ...(m.input_schema?.options ?? [])]) {
    const flag = item.name.startsWith('--')
    if (item.name === 'game-id' || ['--raw', '--format', '--timeout-ms'].includes(item.name)) continue
    if (flag && permit && !allowedOptions.has(item.name) && !(local && item.name === '--full')) continue
    if (key === 'chat-suggestions list' && item.name === '--query') continue
    const field = keyFor(item.name)
    const schema = rule(key, item)
    if (!schema) continue
    input.properties[field] = schema
    if (item.required || permit?.projectFields?.[field]) input.required.push(field)
    if (flag) binding.flags[field] = item.name.slice(2)
    else binding.args.push(field)
  }
  if (key === 'data run') input.oneOf = [{ required: ['lastDays'] }, { required: ['fromDate', 'toDate'] }]
  if (key === 'limits get') {
    input.required = []
    input.oneOf = [{ required: ['gameId'] }, { required: ['teamId'] }]
  }
  const details = notes[key] ?? (permit?.fields ? '仅返回标识与以下字段 ' + permit.fields : undefined)
  return {
    path: key.split(' '),
    description:
      permit?.preflight || key === 'chat-suggestion-requests get' || key === 'media-kit get'
        ? notes[key]
        : m.summary,
    ...(details ? { details } : {}),
    ...(key === 'games create' ? { unsupported: notes[key] } : {}),
    input,
    binding,
    output: null,
    risk: permit?.preflight ? 'preflight' : (risks[m.risk] ?? 'unknown'),
    auth: local
      ? { mode: 'local' }
      : {
          mode: 'official-cli',
          refresh: false,
          scope: m.scope,
          permissions: m.permission_codes ?? [],
          requirements: m.permission_logic,
        },
  }
}

const methods = leaves.map(method)
const byName = new Map(methods.map((m) => [m.path.join(' '), m]))
export function pokiWriteSource(key, version) {
  const m = byName.get(key)
  if (version !== source.version || !['write', 'high-risk-write'].includes(m?.risk)) return
  const { network } = leaves.find((item) => item.command === 'poki ' + key)
  return structuredClone({ ...m, network })
}
export function snapshot() {
  return { version: source.version, methods: structuredClone(methods) }
}

function installed(root) {
  const tool = resolveTool('poki', root, 'poki-' + source.version)
  let entry, pkg
  try {
    entry = fs.realpathSync(tool.file)
    const dir = path.dirname(path.dirname(entry))
    if (entry !== path.join(dir, 'bin', 'index.js')) throw Error()
    pkg = json(path.join(dir, 'package.json'))
    if (pkg.name !== source.name || pkg.bin?.poki !== 'bin/index.js') throw Error()
  } catch {
    fail('MISSING_TOOL', '请使用工程外 PATH 中的 @poki/cli 官方 npm 入口')
  }
  if (pkg.version !== source.version)
    fail('VERSION_MISMATCH', '请核对 PATH 中的 @poki/cli，当前支持 ' + source.version)
  if (hash(fs.readFileSync(entry)) !== source.sha256) fail('SCHEMA_CHANGED', 'Poki 入口与已核对版本不符')
  return { entry, env: { ...tool.env, POKI_CLI_UPDATE_CHECK: '0' } }
}

// Poki writes JSON errors to stderr. Never surface its raw diagnostics,
// logged-in identity, request headers or user-supplied command line.
const exec = promisify(execFile)
const guard = new URL('./poki-fetch.mjs', import.meta.url).href
async function execute({ entry, env }, argv, routes = [], authStatus = false, transfer) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-poki-'))
  env.LIGHTFOLD_POKI_ROUTES = JSON.stringify(routes)
  if ((!routes.length && !authStatus) || transfer?.inspector)
    Object.assign(env, { HOME: cwd, USERPROFILE: cwd, LOCALAPPDATA: cwd, XDG_CONFIG_HOME: cwd })
  try {
    const { stdout } = await exec(process.execPath, ['--import', guard, entry, ...argv], {
      cwd,
      env,
      timeout: routes.length ? 45000 : 15000,
      maxBuffer: 8 * 1024 ** 2,
      killSignal: 'SIGKILL',
    })
    if (argv[0] === 'version' && stdout.trim() === source.version) return stdout.trim()
    const raw = parseJson(stdout)
    if (!raw || typeof raw !== 'object' || raw.error || raw.errors?.length || raw.ok === false) throw Error()
    if (transfer && !transfer.inspector && !transfer.video) {
      const file = path.join(cwd, 'transfer.bin')
      const stat = fs.lstatSync(file)
      if (!stat.isFile() || stat.size <= 0 || stat.size > transfer.limit || raw.data?.path !== file) throw Error()
      return { data: raw.data, bytes: fs.readFileSync(file) }
    }
    return raw
  } catch (error) {
    let providerCode
    try {
      const code = JSON.parse(error.stderr).error?.code
      if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,55}$/.test(code)) providerCode = code
    } catch {}
    const [code, message] = error.killed
      ? ['PROVIDER_TIMEOUT', 'Poki 调用超时']
      : error.code === 3
        ? ['AUTH_REQUIRED', '请由开发者在官方 Poki CLI 中完成登录或重新授权']
        : error.code === 2
          ? [
              'INVALID_ARGUMENT',
              providerCode === 'INCOMPATIBLE_GRAIN'
                ? '聚合粒度不兼容，使用 poki.cli.data.column 查看允许的聚合'
                : 'Poki 参数无效，请核对官方字段和取值',
            ]
          : ['PROVIDER_FAILED', 'Poki 未返回成功结果，请检查平台权限和工具环境']
    throw Object.assign(new Error(message), {
      code,
      providerCode,
      providerExit: Number.isInteger(error.code) ? error.code : undefined,
    })
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true })
  }
}

export async function live({ root } = {}) {
  const raw = await execute(installed(root), ['help', '--all', '--full', '--format', 'json'])
  if (!isDeepStrictEqual(raw, source.help)) fail('SCHEMA_CHANGED', 'Poki 官方帮助与已核对目录不同')
  return snapshot()
}

// Re-pin the exact entry immediately before dispatch, after the catalog check.
export function preparePokiCommand(argv, route, target) {
  const tool = installed()
  if (target) tool.env.LIGHTFOLD_POKI_TARGET = JSON.stringify(target)
  else tool.env.LIGHTFOLD_POKI_WRITE_ROUTE = route
  return () => execute(tool, argv, [route])
}

// Resolve the single documented read route for this target. Poki may also
// read event definitions for aggregate event recipes. Freshness uses /_data.
function routesFor(key, args) {
  const { network } = leaves.find((m) => m.command === 'poki ' + key)
  let route = network.path
  if (key === 'limits get') route = route[args.teamId ? 1 : 0]
  if (key === 'reviews list') route = route[args.versionId ? 1 : 0]
  const api = 'https://devs-api.poki.io'
  const target = route.split(/[? ]/)[0].replace(/:([a-z]+)ID/g, (_, k) => args[k + 'Id'])
  const url = new URL(target, api)
  if (key === 'game-change-requests get') url.searchParams.set('filter[id]', args.requestId)
  const routes = [network.method + ' ' + url.href]
  if (key === 'data run' && args.name.includes('game-event'))
    routes.push('GET ' + api + '/games/' + args.gameId + '/game_events')
  return routes
}

function request(m, input) {
  const key = m.path.join(' '),
    known = byName.get(key)
  if (!known || !Object.hasOwn(policy, key) || !['read', 'preflight'].includes(known.risk))
    fail('RESTRICTED', '该 Poki 方法仅供查看')
  const args = validate(known.input, input)
  if (args.versionId && args.filter?.some((s) => s.startsWith('version_id=')))
    fail('INVALID_ARGUMENT', '请勿同时指定版本与版本筛选条件', ['versionId', 'filter'])
  if ((args.lastDays && (args.fromDate || args.toDate)) || args.fromDate > args.toDate)
    fail('INVALID_ARGUMENT', '请检查日期范围，lastDays 与明确日期不能混用', [
      'lastDays',
      'fromDate',
      'toDate',
    ])
  if (key === 'data query') {
    try {
      if (!args.query.trim().startsWith('{')) throw Error()
      JSON.parse(args.query, (key, value) => {
        if (
          /^(?:(?:app|client|access|refresh|session|private|api|auth|user|id|sign)[_-]?)?(?:secret|token|password|cookie|authorization|credential|key)$/i.test(
            key,
          ) ||
          (typeof value === 'string' &&
            /^(?:Bearer\s|-----BEGIN [^\n]*PRIVATE KEY-----)|[?&](?:access_token|token|sig|sign|signature)=/i.test(
              value,
            ))
        )
          throw Error()
        return value
      })
    } catch {
      fail('INVALID_ARGUMENT', '仅支持内联 JSON 查询对象字符串', ['query'])
    }
    args.validateOnly = true
  }
  const argv = [...known.path]
  for (const name of known.binding.args) if (args[name] !== undefined) argv.push(args[name])
  for (const [name, flag] of Object.entries(known.binding.flags)) {
    const value = args[name]
    if (value === undefined || value === false) continue
    if (value === true) argv.push('--' + flag)
    else
      for (const item of Array.isArray(value) ? value : [value]) {
        if (name === 'sort') argv.push('--sort=' + item)
        else {
          if (/^[-@]|[\r\n]/.test(String(item)) && name !== 'query')
            fail('INVALID_ARGUMENT', 'Poki 参数值无效', [name])
          argv.push('--' + flag, String(item))
        }
      }
  }
  if (policy[key].fields) argv.push('--fields', policy[key].fields)
  if (key !== 'version') argv.push('--format', 'json')
  const routes = known.auth.mode === 'official-cli' && !args.validateOnly ? routesFor(key, args) : []
  return { key, argv, routes, validateOnly: args.validateOnly }
}

export function plan(m, args) {
  return { argv: request(m, args).argv }
}

export async function run(m, args, { root } = {}) {
  const { key, argv, routes, validateOnly } = request(m, args)
  const raw = await execute(installed(root), argv, routes, key === 'auth status')
  if (
    validateOnly &&
    (raw.meta?.contacted_api !== false ||
      raw.api_validated !== false ||
      raw.local_structure_valid !== true ||
      raw.local_semantics_valid !== true ||
      raw.executable !== 'unknown')
  )
    fail('PROVIDER_FAILED', 'Poki 未确认本地查询校验')
  if (
    routes.length &&
    key.startsWith('data ') &&
    (!Array.isArray(raw.rows) ||
      !Array.isArray(raw.header) ||
      !Number.isInteger(raw.total) ||
      !raw.meta?.evidence ||
      Object.keys(raw.included ?? {}).length)
  )
    fail('PROVIDER_FAILED', 'Poki 未返回可核对的聚合结果')
  if (
    key === 'auth status' &&
    (typeof raw.authenticated !== 'boolean' ||
      Object.keys(raw).some(
        (k) =>
          ![
            'authenticated',
            'credentials_present',
            'source',
            'access_type',
            'expires_at',
            'expired',
            'refreshable',
          ].includes(k),
      ))
  )
    fail('PROVIDER_FAILED', 'Poki 本地授权状态格式不符')
  return projectPoki(key, raw, args)
}

export function preparePokiTransfer(argv, transfer) {
  const tool = installed()
  tool.env.LIGHTFOLD_POKI_TRANSFER = JSON.stringify(transfer)
  return () => execute(tool, argv, [transfer.first], false, transfer)
}
