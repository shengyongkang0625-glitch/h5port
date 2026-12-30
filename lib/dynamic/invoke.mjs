import { invokeMapped } from './mapped-write.mjs'
import { prepareHelpRead, filterHelpRead } from './help-expanded.mjs'
import { selectedResult } from './projection.mjs'
import { matchesTapCatalog } from './tap.mjs'
import { checkOverview, identity } from './identity.mjs'
import { receipt, failureReceipt } from './receipt.mjs'
import path from 'node:path'
import { types } from 'node:util'
import { project } from '../core.mjs'
import { canonical, entries, live, snapshot, sources, sourceFor } from './catalog.mjs'
import { validate } from './validate.mjs'
import { fail, resolveTool, runJson } from './tool.mjs'

import { encode } from './encode.mjs'
import { captureWrite, invokeWrite } from './writes.mjs'

const targetPatterns = {
  leyuan: /^[A-Za-z0-9_-]{1,80}$/,
  wechat: /^wx[a-zA-Z0-9]{16}$/,
  toutiao: /^tt[a-zA-Z0-9]{8,40}$/,
  douyin: /^[A-Za-z0-9_][A-Za-z0-9_-]{0,89}$/,
  poki: /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/,
  alipay: /^[1-9]\d{11,23}$/,
}

function bindTarget(m, input, root) {
  const fields = Object.keys(m.projectFields)
  if (m.rootRequired) {
    if (typeof root !== 'string' || !root.trim())
      fail('INVALID_ARGUMENT', '请使用 --root 指定此方法要求的工程目录', ['root'])
    return input
  }
  if (root !== undefined) {
    if (!fields.length)
      fail(
        'INVALID_ARGUMENT',
        m.input.properties.workspace
          ? '助手需要 --input 中的 workspace 绝对路径，请省略 --root'
          : '此方法不使用工程绑定，请省略 --root',
        ['root'],
      )
    if (typeof root !== 'string' || !root)
      fail('INVALID_ARGUMENT', '此调用需要有效且适用于该方法的工程绑定', ['root'])
    if (fields.some((k) => Object.hasOwn(input, k)))
      fail('TARGET_CONFLICT', '请使用工程绑定或直接提供目标 ID，不可混用', fields)
    let app
    try {
      app = project(path.resolve(root), m.channel, { initState: false }).cfg.channels[m.channel]
    } catch {
      fail(
        'INVALID_PROJECT',
        '--root 需指向已绑定此渠道的 Lightfold 工程（含 lightfold.json），也可省略 --root 并直接传目标 ID',
      )
    }
    for (const [key, id] of Object.entries(m.projectFields)) input[key] = app[id]
  }
  for (const key of fields) {
    if (!Object.hasOwn(input, key)) continue
    const v = input[key]
    const pattern = targetPatterns[m.channel] ?? /^[1-9]\d{0,22}$/
    if (!(typeof v === 'string' || Number.isSafeInteger(v)) || !pattern.test(String(v)))
      fail('INVALID_TARGET', '请检查目标 ID', [key])
    if (m.input.properties[key]?.type === 'string') input[key] = String(v)
  }
  return input
}

function buildArgs(m, input) {
  const argv = [...m.path, ...(m.binding.fixed ?? [])]
  const { binding } = m
  const payload = { ...input }
  for (const name of binding.args) {
    if (!Object.hasOwn(input, name)) continue
    const value = input[name]
    if (typeof value !== 'string' || !value || /^-|[\0\r\n]/.test(value))
      fail('INVALID_ARGUMENT', '无效的位置参数', [name])
    argv.push(value)
    delete payload[name]
  }
  for (const [k, flag] of Object.entries(binding.flags)) {
    if (!Object.hasOwn(input, k)) continue
    const v = input[k]
    if (typeof v === 'boolean') {
      if (v) argv.push('--' + flag)
    } else {
      const text = String(v)
      if (/^-|[\0\r\n]/.test(text)) fail('INVALID_ARGUMENT', '无效的命令参数', [k])
      argv.push('--' + flag, text)
    }
    delete payload[k]
  }
  if (Object.keys(payload).length) {
    if (!binding.data) fail('UNSUPPORTED_METHOD', '官方参数缺少映射')
    argv.push('--data', encode(m.input, payload))
  }
  return [...argv, '--json']
}

function allowed(method) {
  if (!method) fail('UNSUPPORTED_ACTION', '找不到该方法，请先运行 lightfold schema')
  if (!method.callable) {
    const error = Object.assign(new Error(method.reason), { code: method.status })
    if (method.blocker) error.blocker = method.blocker
    if (method.relatedMethods) error.relatedMethods = method.relatedMethods
    throw error
  }
}

function clean(value, mini = false) {
  if (Array.isArray(value)) return value.map((v) => clean(v, mini))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !['_notice', '__proto__', 'constructor', 'prototype'].includes(k))
        .map(([k, v]) => [
          k,
          (mini &&
            /^(?:ad_?id|ad_?unit_?id|rit_?id|download_?url|open_?id|union_?id|session_?key|mobile|phone|email|avatar_?url|access-token|refresh-token|client-secret)$/i.test(
              k,
            )) ||
          /^(?:(?:app|client|access|refresh|session|private|api|auth|user|id|sign)[_-]?)?(?:secret|token|password|cookie|authorization|credential|private[_-]?key)$|^(?:app|api|private|prod|sandbox)[_-]?key$/i.test(
            k,
          )
            ? '[REDACTED]'
            : clean(v, mini),
        ]),
    )
  if (
    typeof value === 'string' &&
    /(?:^Bearer\s|[?&](?:access_token|signature|token|sig|sign|x-amz-signature|x-goog-signature|q-signature|auth_key)=)/i.test(
      value,
    )
  )
    return '[REDACTED]'
  return value
}

export function invoke(method, options) {
  return invokeInternal(method, options)
}
// Keep existing JS callers fail-closed. Only CLI syntax selects the native runner.
export function invokeFromCli(method, options, confirmSubmit = false, confirmWrite) {
  return invokeInternal(method, options, { confirmSubmit, confirmWrite })
}
async function invokeInternal(method, options = {}, cli) {
  // An inherited property, proxy or accessor must never authorize a mutation.
  if (
    !options ||
    typeof options !== 'object' ||
    types.isProxy(options) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(options)) ||
    Reflect.ownKeys(options).some((k) => !Object.hasOwn(Object.getOwnPropertyDescriptor(options, k), 'value'))
  )
    fail('INVALID_ARGUMENT', '请传入普通调用参数')
  const {
    input = {},
    root,
    dryRun = false,
    execute = false,
    host,
    ...extra
  } = { __proto__: null, ...options }
  if (typeof execute !== 'boolean' || (execute && dryRun))
    fail('INVALID_ARGUMENT', '--execute 与 --dry-run 不能同时指定')
  if (
    Object.keys(extra).length ||
    typeof dryRun !== 'boolean' ||
    !input ||
    typeof input !== 'object' ||
    types.isProxy(input) ||
    Array.isArray(input) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
    Reflect.ownKeys(input).some((k) => !Object.hasOwn(Object.getOwnPropertyDescriptor(input, k), 'value'))
  )
    fail('INVALID_ARGUMENT', '调用需提供 JSON 对象，仅支持 input、root、dryRun 和 execute')
  const name = canonical(method)
  const channel = sourceFor(name)
  if (!channel) fail('UNSUPPORTED_ACTION', '请使用 schema 返回的完整方法名')
  let captured, invalid
  try {
    if (dryRun || host !== undefined || (cli && execute)) captured = captureWrite(name, input, host)
  } catch (error) {
    if (!cli) throw error
    invalid = error
  }
  const adapter = await sources[channel].load?.()
  const base = adapter ? adapter.snapshot() : snapshot(channel)
  const find = (data) => entries(channel, data, base, adapter).find((m) => m.name === name)
  const m = find(base)
  if (m?.hostDispatch) {
    try {
      if (invalid) throw invalid
      if (cli?.confirmWrite !== undefined) fail('INVALID_ARGUMENT', '此方法不接受 --confirm-write')
      return await invokeWrite(m, { ...captured, root, dryRun, execute, cli })
    } catch (error) {
      // The runner sets unknown once dispatch begins. Never downgrade that
      // state to a pre-dispatch rejection.
      if (cli && !error.receipt) error.receipt = receipt(m, 'rejected')
      throw error
    }
  }
  if (invalid) throw invalid
  if (m?.mappedWrite || m?.planOnly)
    return invokeMapped(m, { input, root, host, execute, dryRun, cli })
  if (cli?.confirmWrite !== undefined) fail('INVALID_ARGUMENT', '此方法不接受 --confirm-write')
  if (cli?.confirmSubmit) fail('INVALID_ARGUMENT', '该方法不接受 --confirm-submit')
  if (host !== undefined) fail('INVALID_ARGUMENT', '此方法不接受宿主通道')
  allowed(m)
  const explicit = m.status === 'EXECUTE_REQUIRED'
  if (execute && !explicit) fail('INVALID_ARGUMENT', '该方法不接受 --execute')
  if (explicit && !execute && !dryRun) fail(m.status, m.reason)
  const args = validate(m.input, bindTarget(m, { ...input }, root))
  if (m.dateRange) {
    const { start, end, maxDays, excludes } = m.dateRange
    const span = Date.parse(args[end]) - Date.parse(args[start])
    if ((start in args || end in args) && (excludes in args || !(span >= 0 && span < maxDays * 86400000)))
      fail('INVALID_ARGUMENT', '请单独指定天数或提供有效的起止日期', [excludes, start, end])
  }
  const result = { ok: true, name, tool: m.tool, version: m.version, dryRun }
  const planned = (plan) => ({
    ...plan,
    ...result,
    executed: false,
    resultPath: null,
    plannedResultPath: m.resultPath,
    receipt: receipt(m, 'planned'),
  })
  const completed = (data) => ({
    ...result,
    executed: true,
    outputPath: m.outputPath,
    resultPath: m.resultPath,
    data,
    receipt: receipt(m, 'completed', data),
  })
  if (m.name === 'taptap.cli.check-h5-package' && m.status === 'PREFLIGHT_ALLOWED') {
    if (!path.isAbsolute(args.file) || !/\.zip$/i.test(args.file) || /[\p{Cc}]/u.test(args.file))
      fail('INVALID_ARGUMENT', '需要 ZIP 绝对路径', ['file'])
    if (dryRun) return planned({ offline: true })
    const { checkTapZip } = await import('./tap-archive.mjs')
    try {
      return completed(await checkTapZip(m, args.file))
    } catch (error) {
      error.receipt = receipt(m, 'rejected')
      throw error
    }
  }
  if (adapter) {
    const ctx = { root: root === undefined ? undefined : path.resolve(root), execute }
    const plan = await adapter.plan(m, args, ctx)
    if (dryRun) return planned(clean(plan, true))
    if (!sources[channel].http) {
      const confirmed = find(await adapter.live(ctx))
      if (!confirmed) fail('SCHEMA_CHANGED', '该官方工具没有当前方法')
      allowed(confirmed)
      if (m.status !== confirmed.status) fail('SCHEMA_CHANGED', '执行权限发生变化')
    }
    try {
      const response = await adapter.run(m, args, ctx)
      return completed(clean(response, true))
    } catch (error) {
      if (explicit) error.receipt = failureReceipt(m, error)
      throw error
    }
  }
  const prepared = prepareHelpRead(m, args, root, dryRun)
  const argv = buildArgs(m, dryRun ? clean(prepared) : prepared)
  if (dryRun) return planned({ argv })
  const tool = resolveTool(m.tool, root && path.resolve(root))
  const current = await live(channel, tool)
  const confirmed = find(current)
  if (!confirmed) fail('SCHEMA_CHANGED', '该官方工具没有当前方法')
  allowed(confirmed)
  if (confirmed.installedVersion) {
    if (m.contractSha256 !== confirmed.contractSha256 || confirmed.effect !== 'read')
      fail('SCHEMA_CHANGED', '官方工具读取契约与已核验版本不符')
    result.installedVersion = confirmed.installedVersion
  }
  if (m.declaration === 'cli-help') await checkOverview(tool)
  // File-backed calls must revalidate paths after running the provider's help.
  const checked = prepared === args ? argv : buildArgs(m, prepareHelpRead(m, args, root, false))
  const response = await runJson(tool, checked)
  if (channel === 'taptap' && !matchesTapCatalog(response, current))
    fail('SCHEMA_CHANGED', 'TapTap 返回的目录版本或摘要与调用前不符')
  if (m.identity) return completed(identity(m.name, response))
  const payload = response.data?.result
  if (
    channel === 'taptap' &&
    (!payload ||
      typeof payload !== 'object' ||
      Array.isArray(payload) ||
      response.ok !== true ||
      response.dry_run ||
      response.data?.status !== 'completed' ||
      payload.in_error ||
      payload.ok === false)
  )
    fail('PROVIDER_FAILED', 'TapTap 未返回完成状态')
  if (channel === 'taptap' && m.outputCoverage === 'projected')
    return completed(clean(selectedResult(m.output, payload), true))
  return completed(clean(filterHelpRead(m, response, args)))
}
