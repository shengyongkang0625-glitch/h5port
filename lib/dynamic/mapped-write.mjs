// A mapping binds one reviewed method to one native invocation. The platform
// adapters supply the argument grammar. No command string, URL or executable
// can be supplied by the caller.
import { createHash } from 'node:crypto'
import { fail } from './primitives.mjs'
import { receipt } from './receipt.mjs'
import { validate } from './validate.mjs'
import { tapWrite } from './tap-write.mjs'
import { pokiWrite } from './poki-write.mjs'
import { otherWrite } from './other-write.mjs'

const adapters = {
  taptap: tapWrite,
  bilibili: otherWrite,
  'poki.cli': pokiWrite,
  'leyuan.cli': otherWrite,
}
const dispatch = new WeakMap()
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const reference = { type: ['string', 'integer'], pattern: '^[a-zA-Z0-9_.:-]{1,128}$' }
const handle = /^(?:(?:app|developer|version|record|artifact|game|content|activity|review|task|audit|test_plan|delivery_plan|space|ad_space|achievement|leaderboard|product|card|award|template|prize|package|draft|topic|moment|storage|reply|event|request)_id|id|version|record_version|status|review_status|action|toy_id|bvid|aid)$/
function outputFor(m) {
  const fields = m.tool === 'taptap-cli'
    ? Object.keys(m.output?.properties?.result?.properties ?? {})
    : m.tool === 'toy' ? (m.path[0] === 'video' ? ['toy_id', 'bvid', 'aid'] : ['storage_id'])
      : m.tool === '233' ? ['action'] : ['id', 'game_id']
  const properties = Object.fromEntries(fields.filter((k) => handle.test(k)).map((k) => [k, reference]))
  return { type: 'object', properties, additionalProperties: false }
}

// Do not mutate a snapshot or serialize implementation functions. A returned
// public schema (or one supplied from outside) cannot serve as an executor.
export function mappedContract(id, method) {
  const binding = Object.hasOwn(adapters, id) && adapters[id](method)
  if (!binding) return
  const maySubmit = !!binding.maySubmit
  const spec = {
    name: method.name,
    channel: method.channel,
    path: method.path,
    ...(method.native ? { native: method.native } : {}),
    tool: method.tool,
    version: method.version,
    description: binding.description ?? method.description,
    auth: method.auth,
    rootMode: 'none',
    projectFields: {},
    input: binding.input,
    nativeRisk: method.risk,
    risk: 'high-risk-write',
    automaticRetry: false,
    ...(binding.http || method.http ? { http: binding.http ?? method.http } : {}),
    ...(binding.details ? { details: binding.details } : {}),
  }
  if (binding.planOnly) {
    const plan = { ...method, ...spec, planOnly: true, blocker: 'multi_step', reason: binding.planOnly }
    dispatch.set(plan, binding)
    return plan
  }
  Object.assign(spec, {
    added: '0.38',
    callable: true,
    mappedWrite: true,
    cliDispatch: true,
    requiresExecute: true,
    requiresWriteConfirmation: true,
    requiresSubmitConfirmation: maySubmit,
    status: 'EXECUTE_REQUIRED',
    reason: '先用 --dry-run 生成 planSha256，核对目标并获得授权后用相同参数传 --execute --confirm-write <planSha256>' +
      (maySubmit ? '，还需单独授权并传 --confirm-submit' : ''),
    effect: 'write',
    operation: method.path.join('.'),
    transport: 'argv',
    cli: {
      input: '--input -',
      plan: '--dry-run',
      execute: '--execute',
      confirmWrite: '--confirm-write',
      confirmationFrom: 'planSha256',
      ...(maySubmit ? { confirmSubmit: '--confirm-submit' } : {}),
      receipt: { path: 'receipt.state', plan: 'planned', success: 'dispatched', failure: ['rejected', 'unknown'] },
    },
    output: outputFor(method),
    outputPath: 'data',
    resultPath: 'data',
    outputCoverage: 'projected',
  })
  spec.contractSha256 = digest(spec)
  dispatch.set(spec, binding)
  return spec
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]))
  return value
}

function handles(m, body, args) {
  const data = {}
  for (const [key, rule] of Object.entries(m.output.properties)) {
    if (!Object.hasOwn(body, key)) continue
    const v = body[key]
    if (['app_id', 'developer_id', 'game_id'].includes(key)) {
      const target = args[key] ?? (key === 'game_id' ? args.gameId : undefined)
      if (target !== undefined && String(v) !== String(target))
        fail('OUTCOME_UNKNOWN', '回执中的目标与请求不符，请按原目标回查')
    }
    if (Number.isSafeInteger(v) || (typeof v === 'string' && new RegExp(rule.pattern).test(v)))
      data[key] = v
  }
  return data
}

export async function invokeMapped(m, { input, root, host, cli, execute, dryRun }) {
  if (m.planOnly && !dryRun) fail('WRITE_DISABLED', m.reason)
  if (root !== undefined || host !== undefined)
    fail('INVALID_ARGUMENT', '该方法只接受显式输入，请省略 --root 和 host')
  if (!dryRun && !execute) fail('EXECUTE_REQUIRED', m.reason)
  if (!dryRun && !cli) fail('WRITE_DISABLED', '此操作只允许在 CLI 核对计划后执行')
  const binding = dispatch.get(m)
  if (!binding) fail('WRITE_DISABLED', '未找到可信写入映射')
  if ((cli?.confirmSubmit && (!execute || !m.requiresSubmitConfirmation)) ||
      (cli?.confirmWrite !== undefined && !execute))
    fail('INVALID_ARGUMENT', '确认参数只适用于对应的执行请求')
  const args = canonical(validate(m.input, input))
  const argv = binding.argv(args)
  const request = { command: [m.tool, ...(m.native?.split(' ') ?? m.path)], fields: Object.keys(args) }
  if (m.http) request.http = m.http
  const base = { ok: true, name: m.name, tool: m.tool, version: m.version, dryRun }
  if (m.planOnly)
    return { ...base, executed: false, request, planOnly: true, callable: false, maySubmit: !!binding.maySubmit, reason: m.reason }
  const profile = m.tool === 'taptap-cli' ? process.env.TAPTAP_CLI_PROFILE ?? '' : ''
  // The digest is an input consistency check. It is not an authorization
  // credential and does not establish the identity of the signed-in user.
  const planSha256 = digest([m.contractSha256, args, argv, profile])
  const maySubmit = m.requiresSubmitConfirmation
  if (dryRun) return {
    ...base, executed: false, request, planSha256, maySubmit, requiresWriteConfirmation: true,
    plannedResultPath: m.resultPath, resultPath: null, receipt: receipt(m, 'planned'),
  }
  let started = false
  try {
    if (cli.confirmWrite !== planSha256)
      fail('CONFIRM_WRITE_REQUIRED', '缺少或不匹配的计划摘要。请重新预演并核对本次目标与参数', ['confirm-write'])
    if (maySubmit && cli.confirmSubmit !== true)
      fail('CONFIRM_SUBMIT_REQUIRED', '操作可能提审或影响分发，需独立授权并传 --confirm-submit')
    const { prepareMapped } = await import('./write-cli.mjs')
    const launch = await prepareMapped(m, binding, argv, args)
    started = true
    const body = await launch()
    if (!body || typeof body !== 'object' || Array.isArray(body))
      fail('OUTCOME_UNKNOWN', '缺少可核对的写入回执')
    return {
      ...base, executed: true, resultPath: 'data', outputPath: 'data',
      data: handles(m, body, args), receipt: receipt(m, 'dispatched'),
    }
  } catch (err) {
    // Once sent, a timeout, bad envelope or client error cannot prove that
    // the remote operation failed. Do not echo provider data, or retry.
    const safe = !started && /^(?:AUTH_REQUIRED|CONFIRM_WRITE_REQUIRED|CONFIRM_SUBMIT_REQUIRED|SCHEMA_CHANGED|INVALID_HELP|VERSION_MISMATCH|MISSING_TOOL|INVALID_ARGUMENT|RUNTIME_MISMATCH)$/.test(err?.code)
    const error = safe ? err : Object.assign(new Error(started
      ? '写入结果未确认，请先回查，不要自动重试'
      : '写入准备失败，未发起调用'), { code: started ? 'OUTCOME_UNKNOWN' : 'PREFLIGHT_FAILED' })
    error.receipt = receipt(m, started ? 'unknown' : 'rejected')
    throw error
  }
}
