import { mappedContract } from './mapped-write.mjs'
import { blockedWrite, blockers } from './write-policy.mjs'
import { tapCompatible } from './tap-write.mjs'
import { addHostMethods, hostContract } from './writes.mjs'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { isDeepStrictEqual } from 'node:util'
import { channels } from '../core.mjs'
import { describeCall } from './contracts.mjs'
import { withOverview, identitySchema } from './identity.mjs'
import { fromTap, tapVersion } from './tap.mjs'
import { fromHelp } from './help-tree.mjs'
import { fail, resolveTool, runJson } from './tool.mjs'

export const sources = {
  taptap: {
    prefix: 'taptap',
    tool: 'taptap-cli',
    args: ['schema', '--json'],
    targets: { developer_id: 'devId', app_id: 'appId' },
  },
  bilibili: { prefix: 'bilibili.toy', tool: 'toy', args: ['--help-json'], target: 'toyId' },
  douyin: {
    prefix: 'douyin.bridge',
    tool: 'douyin-interact-bridge-cli',
    args: ['--help-json'],
    target: 'taskId',
  },
  'wechat.helper': { tool: 'minigame-helper', load: () => import('./wx-helper.mjs') },
  'wechat.ci': { tool: 'miniprogram-ci', load: () => import('./wx-ci.mjs') },
  'wechat.api': {
    tool: 'api.weixin.qq.com',
    load: () => import('./open-api.mjs').then((m) => m.wechat),
    http: true,
  },
  'toutiao.dymg': { tool: 'dymg', load: () => import('./dymg.mjs') },
  'toutiao.ide': { tool: 'douyinide', load: () => import('./ide.mjs') },
  'toutiao.api': {
    tool: 'minigame.zijieapi.com',
    load: () => import('./open-api.mjs').then((m) => m.toutiao),
    http: true,
  },
  'bilibili.sgame': {
    channel: 'bili-sgame',
    label: 'B 站小游戏',
    tool: 'bili-sgame-cli',
    load: () => import('./sgame.mjs'),
  },
  'bilibili.sgame-api': {
    channel: 'bili-sgame',
    label: 'B 站小游戏',
    tool: 'miniapp.bilibili.com',
    load: () => import('./sgame-api.mjs'),
    http: true,
  },
  'poki.cli': { tool: 'poki', load: () => import('./poki.mjs') },
  'leyuan.cli': { tool: '233', load: () => import('./leyuan.mjs') },
  'leyuan.api': { tool: 'openapi.metaapp.cn', load: () => import('./leyuan-api.mjs'), http: true },
  'alipay.minidev': { tool: 'minidev', load: () => import('./alipay.mjs') },
  'alipay.api': { tool: 'openapi.alipay.com', load: () => import('./alipay-api.mjs'), http: true },
  'quickgame.qg': { tool: 'qg', load: () => import('./qg.mjs') },
  'xiaohongshu.minitool': {
    label: '小红书小工具',
    tool: 'redminitool',
    load: () => import('./minitool.mjs'),
  },
  'xiaohongshu.xmc': { label: '小红书小游戏', tool: 'xmc', load: () => import('./xmc.mjs') },
  'xiaohongshu.api': {
    label: '小红书小游戏',
    tool: 'miniapp.xiaohongshu.com',
    load: () => import('./xhs-api.mjs'),
    http: true,
  },
}
for (const [key, source] of Object.entries(sources)) {
  source.prefix ??= key
  source.channel ??= source.prefix.split('.')[0]
}
export function sourceFor(name) {
  return Object.keys(sources).find((key) => name.startsWith(sources[key].prefix + '.'))
}
const aliases = {
  dymg: 'toutiao.dymg',
  douyinide: 'toutiao.ide',
  'douyin-game': 'toutiao',
  weixin: 'wechat',
  'minigame-helper': 'wechat.helper',
  toy: 'bilibili.toy',
  'bili-sgame': 'bilibili.sgame',
  'bili-sgame-cli': 'bilibili.sgame',
  233: 'leyuan.cli',
  minidev: 'alipay.minidev',
  qg: 'quickgame.qg',
  xhs: 'xiaohongshu',
  redminitool: 'xiaohongshu.minitool',
  'red-minitool': 'xiaohongshu.minitool',
  minitool: 'xiaohongshu.minitool',
  'xhs-minitool': 'xiaohongshu.minitool',
  'xhs-mp-cli': 'xiaohongshu.xmc',
  xmc: 'xiaohongshu.xmc',
  'douyin-site': 'douyin.bridge',
}
export function canonical(name) {
  if (typeof name !== 'string' || (name && !/^[a-z0-9][a-z0-9_-]*(?:\.[a-z0-9][a-z0-9_-]*)*$/.test(name)))
    fail('INVALID_ARGUMENT', '请输入目录中的方法名')
  const [prefix, ...rest] = name.split('.')
  return Object.hasOwn(aliases, prefix) ? [aliases[prefix], ...rest].join('.') : name
}
const load = (file) => fs.readFileSync(new URL(file, import.meta.url))
const permits = (channel) =>
  channel === 'taptap' ? JSON.parse(load('tap-reads.json')) : JSON.parse(load('help-reads.json'))[channel]
export function snapshot(channel) {
  return JSON.parse(gunzipSync(load(channel + '.json.gz')))
}
export async function live(channel, tool = resolveTool(sources[channel].tool)) {
  const profile = channel === 'taptap' && tool.env?.TAPTAP_CLI_PROFILE
  const args = sources[channel].args
  // Check an explicit profile is supported before relying on the environment
  // selector. Single-profile installations can hide it from subcommand help.
  const raw = await runJson(tool, profile ? [...args, '--profile=' + profile] : args, true)
  const normalized = channel === 'taptap' ? fromTap(raw) : fromHelp(channel, raw)
  if (!normalized.methods.length || !/^[\w.-]{1,64}$/.test(normalized.version))
    fail('INVALID_HELP', '官方工具未返回有效目录')
  if (channel === 'taptap')
    Object.defineProperty(normalized, 'nativeDigest', { value: raw.meta.catalog.digest })
  return normalized
}

const reasons = {
  READ_ALLOWED: '已核对读取许可，执行仍受工具、身份与接口权限限制',
  PREFLIGHT_ALLOWED: '仅允许已核验的预检参数，不申请凭据或上传',
  RESTRICTED: '未列入非敏感只读清单，仅可查看定义',
  EXECUTE_REQUIRED: '此方法会写入远端，需要明确授权后传 --execute，或仅用 --dry-run 查看计划',
  WRITE_DISABLED: '存在写入或其他副作用，通用入口禁用此调用',
  UNSUPPORTED_METHOD: '当前工具未实现该命令或无法安全映射参数',
  UNREVIEWED_METHOD: '官方工具新增了该方法，需要审核后开放',
  VERSION_MISMATCH: '官方目录版本与随包版本不符，请核对版本',
  SCHEMA_CHANGED: '官方接口定义已改变，需要重新审核',
}

function reasonFor(name, method, status) {
  if (status === 'UNSUPPORTED_METHOD' && name.startsWith('xiaohongshu.minitool.'))
    return method.description + '，仅供查阅。'
  if (status === 'RESTRICTED') {
    if (method.risk === 'unknown') return method.description.split('\n')[0].slice(0, 120) + '。未确认可安全读取，仅供查阅。'
    if (name.startsWith('taptap.member.')) return '成员信息和访问授权由管理员在官方入口核对。'
    if (name.startsWith('taptap.game-service.iap.')) return '涉及商户凭据或测试名单，需由商户在官方入口核对。'
  }
  return method.unsupported || reasons[status]
}

function decision(m, permit, change, adapter) {
  if (m.risk === 'write' || m.risk === 'high-risk-write') {
    // Only a reviewed adapter can opt in. Native help cannot grant write access.
    if (!adapter || permit?.execute !== true || m.risk !== 'high-risk-write') return 'WRITE_DISABLED'
    return change || (m.unsupported ? 'UNSUPPORTED_METHOD' : 'EXECUTE_REQUIRED')
  }
  if (change) return change
  if (m.unsupported) return 'UNSUPPORTED_METHOD'
  if (permit?.preflight && m.risk === 'preflight' && (adapter || m.declaration === 'cli-help')) return 'PREFLIGHT_ALLOWED'
  if (!permit || ((adapter || m.binding?.data) && m.risk !== 'read')) return 'RESTRICTED'
  return 'READ_ALLOWED'
}

const catalogDigest = (source) => createHash('sha256').update(JSON.stringify(source)).digest('hex')

// Compare before injecting shortcuts. Only an exact pair may reuse the
// newer optional response fields or an explicitly reviewed write.
function tapCompatibility(current, bundled) {
  if (current.version === bundled.version) return
  const pins = JSON.parse(load('tap-catalogs.json'))
  if (!Object.hasOwn(pins, current.version)) return
  const pin = pins[current.version]
  if (pin.base === catalogDigest(bundled) && pin.catalog === catalogDigest(current)) return pin
}

function sameReadRequest(request, reference) {
  return isDeepStrictEqual(
    { ...request, description: reference.description, output: reference.output },
    reference,
  )
}

// Native help is descriptive. Only reviewed methods from the shipped snapshot
// may run, even when upstream marks a new command as read-only.
export function entries(id, current, bundled, adapter) {
  const tap = id === 'taptap'
  const compat = tap && tapCompatibility(current, bundled)
  const drift = tap && current !== bundled && current.version === tapVersion &&
    bundled.version === tapVersion && catalogDigest(current) !== catalogDigest(bundled)
  current = addHostMethods(id, withOverview(id, current, !!compat), !!compat?.identicalWrites)
  bundled = addHostMethods(id, withOverview(id, bundled))
  const source = sources[id],
    channel = source.channel,
    approved = adapter ? adapter.policy : permits(channel)
  const known = new Map(bundled.methods.map((m) => [m.path.join(' '), m]))
  return current.methods.map((m) => {
    const key = m.path.join(' ')
    const permit = Object.hasOwn(approved, key) ? approved[key] : undefined
    const reference = known.get(key)
    const readCandidate = compat && !!permit && (m.risk === 'read' ||
      (key === 'cli check-h5-package' && m.risk === 'preflight'))
    const writeCandidate = compat && (compat.identicalWrites?.includes(key) || tapCompatible(key))
    let change = null
    if (!reference) change = 'UNREVIEWED_METHOD'
    else if (drift) change = 'SCHEMA_CHANGED'
    else if (current.version !== bundled.version && !readCandidate && !writeCandidate)
      change = 'VERSION_MISMATCH'
    else if (
      !isDeepStrictEqual(m, reference) &&
      !(readCandidate && compat.optionalOutputChanges?.includes(key) && sameReadRequest(m, reference))
    )
      change = 'SCHEMA_CHANGED'

    // Use one canonical spec for discovery, plans and receipts. An older
    // tool can omit optional response fields. Retain its actual version.
    const reuse = !!compat && !change
    if (reuse) m = reference
    const status = decision(m, permit, change, adapter)
    const explicit = status === 'EXECUTE_REQUIRED'
    const callable = explicit || status === 'READ_ALLOWED' || status === 'PREFLIGHT_ALLOWED'
    const name = [source.prefix, ...m.path].join('.')
    const projectFields = Object.fromEntries(
      Object.entries(source.targets ?? {}).filter(([field]) => Object.hasOwn(m.input.properties, field)),
    )
    if (adapter && callable && permit.projectFields) Object.assign(projectFields, permit.projectFields)
    if (!adapter && callable && (permit.constraints || permit.exactlyOne)) {
      m = structuredClone(m)
      for (const [k, rule] of Object.entries(permit.constraints || {})) {
        const field = m.input.properties[k]
        Object.assign(field, rule)
        if (field.default < rule.minimum) delete field.default
      }
    }
    if (!adapter && callable && permit.exactlyOne) {
      m.input.oneOf = permit.exactlyOne.map((key) => ({ required: [key] }))
    }
    if (!adapter && callable && (permit.target || permit.omit || permit.fixed)) {
      m = structuredClone(m)
      if (permit.target) projectFields[permit.target] = source.target
      // Never use implicit directory or interactive selection for a game query.
      for (const k of permit.omit || []) {
        delete m.input.properties[k]
        delete m.binding.flags[k]
        m.input.required = (m.input.required || []).filter((arg) => arg !== k)
        m.binding.args = m.binding.args.filter((arg) => arg !== k)
      }
      if (permit.fixed) m.binding.fixed = permit.fixed
      if (permit.target) {
        if (!m.input.required.includes(permit.target)) m.input.required.push(permit.target)
        m.input.properties[permit.target].description =
          '直接调用必填，使用 --root 时读取工程绑定 ' + source.target
      }
    }
    const risk = adapter || status === 'PREFLIGHT_ALLOWED'
      ? m.risk
      : callable
        ? 'read'
        : !m.binding?.data && m.risk === 'read' && !permit
          ? 'unknown'
          : m.risk
    const method = {
      ...m,
      ...(callable && permit.description ? { description: permit.description, details: permit.description } : {}),
      name,
      channel,
      tool: source.tool,
      version: reuse ? bundled.version : current.version,
      auth: { mode: permit?.public ? 'public' : source.http ? 'unknown' : 'official-cli', ...m.auth },
      ...(callable && permit?.identity ? { output: identitySchema, identity: true } : {}),
      ...(callable
        ? {
            rootMode: permit.rootRequired
              ? 'native-project'
              : Object.keys(projectFields).length
                ? 'binding'
                : 'none',
          }
        : {}),
      ...(explicit ? { requiresExecute: true } : {}),
      ...(permit?.rootRequired ? { rootRequired: true } : {}),
      projectFields,
      risk,
      status,
      reason: reasonFor(name, m, status),
      callable,
      ...(!adapter && callable && permit.dateRange ? { dateRange: permit.dateRange } : {}),
      ...(callable && permit?.added ? { added: permit.added } : {}),
      ...(permit?.keywords ? { keywords: permit.keywords } : {}),
      outputPath: m.outputPath ?? (m.binding?.data ? 'data.data' : 'data'),
      resultPath: m.resultPath ?? (m.binding?.data ? 'data.data.result' : 'data'),
    }
    if (!change && (!reuse || writeCandidate)) {
      const host = hostContract(id, method)
      if (host) return reuse ? { ...host, installedVersion: current.version } : host
    }
    if (status === 'WRITE_DISABLED') {
      // The static IDE index blocks unscoped commands. The screenshot
      // binding adds target, child-help and output checks of its own.
      const capture = id === 'toutiao.ide' && key === 'miniapp-image-screenshot'
      if (!change && (!method.unsupported || capture) && (!reuse || writeCandidate)) {
        const mapped = mappedContract(id, method)
        if (mapped) {
          if (reuse) mapped.installedVersion = current.version
          return mapped
        }
      }
      return blockedWrite(method, change)
    }
    if (!callable) return method
    const spec = describeCall(id, method, permit)
    return reuse ? { ...spec, installedVersion: current.version } : spec
  })
}

// Surface metadata after contract hashing. The same method must keep its
// digest across filters, machine environments, and offline/installed lookup.
function governance(method, origin) {
  const schemaComplete = method.inputKnown !== false && !!method.input?.properties &&
    !!(method.output?.type || method.output?.properties || method.output?.anyOf)
  const stage = method.callable ? 'callable' : schemaComplete ? 'schema' : 'index'
  const authorization = method.auth?.mode ?? 'unknown'
  const writeMode = method.status === 'WRITE_DISABLED'
    ? method.planOnly ? 'plan-only' : 'blocked'
    : method.requiresExecute ? method.mappedWrite ? 'mapped' : 'existing' : undefined
  return {
    ...(writeMode ? { writeMode } : {}),
    discovered: true,
    stage,
    schemaComplete,
    transportSupported: !!method.callable,
    authorization,
    verification: origin === 'installed' ? 'tool-checked' : origin === 'documented' ? 'documented' : 'offline',
  }
}

function summary(items) {
  const stages = { index: 0, schema: 0, callable: 0 }
  const statuses = {}
  const writeModes = {}, writeBlockers = {}
  for (const { stage, status, writeMode, blocker } of items) {
    if (writeMode) writeModes[writeMode] = (writeModes[writeMode] ?? 0) + 1
    if (blocker) writeBlockers[blocker] = (writeBlockers[blocker] ?? 0) + 1
    stages[stage]++
    statuses[status] = (statuses[status] ?? 0) + 1
  }
  return { stages, statuses, writeModes, writeBlockers }
}

export async function catalog(name = '', options = {}) {
  // A separate native channel can own several prefixes under a platform.
  // 'bili-sgame' spans its CLI and API. 'bili-sgame-cli' remains CLI-only.
  const family = Object.values(sources).some(
    (s) => s.channel === name && s.channel !== s.prefix.split('.')[0],
  )
  const prefix = family ? '' : canonical(name)
  const { search = '', risk, stage, status, added, writes = false, blocker, installed = false, callable = false, plannable = false } = options
  if (
    Object.keys(options).some((k) => !['search', 'risk', 'stage', 'status', 'added', 'writes', 'blocker', 'installed', 'callable', 'plannable'].includes(k)) ||
    (added !== undefined && (typeof added !== 'string' || !/^\d+\.\d+$/.test(added))) ||
    (stage !== undefined && !['all', 'index', 'schema', 'callable'].includes(stage)) ||
    (status !== undefined && (typeof status !== 'string' || !Object.hasOwn(reasons, status))) ||
    typeof writes !== 'boolean' ||
    (blocker !== undefined && (typeof blocker !== 'string' || !Object.hasOwn(blockers, blocker))) ||
    typeof search !== 'string' ||
    typeof installed !== 'boolean' ||
    typeof callable !== 'boolean' ||
    typeof plannable !== 'boolean' ||
    (risk !== undefined && !['read', 'write', 'high-risk-write', 'unknown', 'preflight'].includes(risk))
  )
    fail('INVALID_ARGUMENT', '目录过滤器无效，请检查 stage (all / index / schema / callable)、status、risk、blocker 和 added (如 0.40)')
  const descriptions = search ? (await import('../english.mjs')).englishSummaries() : undefined
  const providers = [],
    items = []
  const ids = Object.keys(sources).filter((id) => {
    if (family) return sources[id].channel === name
    const key = sources[id].prefix
    return !prefix || prefix === key || key.startsWith(prefix + '.') || prefix.startsWith(key + '.')
  })
  if (!ids.length) fail('UNSUPPORTED_ACTION', '未知平台或动作，请查看 lightfold schema')
  for (const id of ids) {
    const source = sources[id],
      channel = source.channel
    const adapter = await source.load?.()
    const base = adapter ? adapter.snapshot() : snapshot(id)
    const origin = source.http ? 'documented' : installed ? 'installed' : 'bundled'
    // Restrict release lookups before probing tools. An unrelated missing
    // SDK must not turn a successful --installed --added lookup into a failure.
    const declared = added ? entries(id, base, base, adapter) : undefined
    if (declared) {
      if (declared.some((m) => m.name === prefix))
        fail('INVALID_ARGUMENT', '请在平台或资源目录上使用过滤器')
      const scope = declared.filter((m) => !prefix || m.name.startsWith(prefix + '.'))
      if (prefix && !scope.length) fail('UNSUPPORTED_ACTION', '目录中无此方法，请使用 schema 发现可用名称')
      if (!scope.some((m) => m.added === added)) continue
    }
    let current = base
    if (installed && !source.http) {
      try {
        current = adapter ? await adapter.live({}) : await live(id)
      } catch (e) {
        if (ids.length === 1) throw e
        providers.push({
          channel,
          prefix: source.prefix,
          tool: source.tool,
          origin,
          code: e.code || 'INVALID_HELP',
          ...(['VERSION_MISMATCH', 'MISSING_TOOL', 'RUNTIME_MISMATCH'].includes(e.code)
            ? { reason: e.message }
            : {}),
        })
        continue
      }
    }
    const catalogSha256 = catalogDigest(current)
    const methods = current === base && declared ? declared : entries(id, current, base, adapter)
    const identity = methods.find((m) => m.callable && m.identity)
    const match = methods.find((m) => m.name === prefix)
    if (match) {
      if (search || risk || stage || status || added || writes || blocker || callable || plannable) fail('INVALID_ARGUMENT', '请在平台或资源目录上使用过滤器')
      return structuredClone({ ...match, ...governance(match, origin), origin, catalogSha256 })
    }
    const scope = methods.filter((m) => !prefix || m.name.startsWith(prefix + '.'))
    for (const m of scope) Object.assign(m, governance(m, origin))
    if (prefix && !scope.length) fail('UNSUPPORTED_ACTION', '目录中无此方法，请使用 schema 发现可用名称')
    providers.push({
      channel,
      label: source.label ?? channels[channel].label,
      origin,
      catalogSha256,
      prefix: source.prefix,
      tool: source.tool,
      version: current.version,
      ...(identity ? { identityMethod: identity.name } : {}),
      total: scope.length,
      summary: summary(scope),
      callable: scope.filter((m) => m.callable).length,
    })
    const start = items.length
    for (const m of scope) {
      if (
        (writes && !m.writeMode) ||
        (blocker && blocker !== m.blocker) ||
        (added && added !== m.added) ||
        (stage && stage !== 'all' && stage !== m.stage) ||
        (status && status !== m.status) ||
        (risk && risk !== m.risk) ||
        (callable && !m.callable) ||
        (plannable && !m.plannable) ||
        ![
          m.name,
          source.label ?? channels[channel].label,
          m.tool,
          m.description,
          descriptions?.[m.name],
          m.name.startsWith('taptap.game-service.iap.') ? '内购' : '',
          m.name.endsWith('-payment-panel') ? '支付面板' : '',
          !m.callable ? m.reason : '',
          m.details,
          m.native,
          m.identity ? 'identity auth 身份 登录' : '',
          m.accepts?.kind,
          m.http?.path,
          m.http?.action,
          ...(m.keywords || []),
          ...Object.keys(m.input.properties),
        ]
          .join(' ')
          .toLowerCase()
          .includes(search.toLowerCase())
      )
        continue
      items.push({
        name: m.name,
        ...(m.added ? { added: m.added } : {}),
        ...(m.writeMode ? { writeMode: m.writeMode } : {}),
        ...(!m.callable ? { reason: m.reason } : {}),
        ...(m.blocker ? { blocker: m.blocker } : {}),
        ...(m.relatedMethods ? { relatedMethods: m.relatedMethods } : {}),
        ...(m.planOnly ? { planOnly: true } : {}),
        ...(m.artifact ? { artifact: m.artifact } : {}),
        ...(m.fileOutput ? { fileOutput: m.fileOutput } : {}),
        ...(m.steps ? { steps: m.steps } : {}),
        ...(m.mappedWrite ? {
          mappedWrite: true, cliDispatch: true, requiresWriteConfirmation: true,
          requiresSubmitConfirmation: m.requiresSubmitConfirmation,
        } : {}),
        discovered: m.discovered,
        stage: m.stage,
        schemaComplete: m.schemaComplete,
        transportSupported: m.transportSupported,
        authorization: m.authorization,
        verification: m.verification,
        description: m.description.split('\n')[0].slice(0, 120),
        risk: m.risk,
        callable: m.callable,
        ...(m.callable
          ? { contractSha256: m.contractSha256, effect: m.effect, outputCoverage: m.outputCoverage }
          : {}),
        ...(m.plannable
          ? {
              plannable: true,
              hostDispatch: true,
              cliDispatch: true,
              effect: m.effect,
              operation: m.operation,
              review: m.review,
              contractSha256: m.contractSha256,
            }
          : {}),
        ...(m.identity ? { identity: true } : {}),
        ...(m.accepts ? { accepts: structuredClone(m.accepts) } : {}),
        ...(m.requiresExecute ? { requiresExecute: true } : {}),
        status: m.status,
      })
    }
    const provider = providers.at(-1)
    provider.matched = items.length - start
    provider.matchedSummary = summary(items.slice(start))
  }
  const origins = new Set(providers.map((p) => p.origin))
  const origin = origins.size === 1 ? providers[0].origin : origins.size ? 'mixed' : 'bundled'
  return { ok: !providers.some((p) => p.code), origin, providers, total: items.length, summary: summary(items), items }
}
