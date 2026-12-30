// Discovery must never grant execution to an unknown tool version or method.
// CLI transport is kept separate from the optional JS host callback.
import { tapVersion } from './tap.mjs'
import { requiredOutput, writeOutput } from './write-output.mjs'
import { createHash } from 'node:crypto'
import { types } from 'node:util'
import { bindWrite, prepareWrite, writeDefinitions } from '../dispatch.mjs'
import { fail } from './primitives.mjs'
import { validate } from './validate.mjs'
import { receipt } from './receipt.mjs'

const versions = {
  taptap: tapVersion,
  bilibili: 'v0.9.2',
  douyin: '1.3.1',
  'wechat.helper': '0.1.57',
  'wechat.ci': '2.1.31',
  'toutiao.ide': '0.0.1',
}
const definitions = writeDefinitions()

// TapTap shortcut help is separate from its OpenAPI catalog. miniprogram-ci
// only exposes SDK methods. Do not synthesize leaves for live schema changes.
export function addHostMethods(id, source, compatible = false) {
  if (!['taptap', 'wechat.ci'].includes(id) || (!compatible && source.version !== versions[id])) return source
  const prefix = id === 'taptap' ? 'taptap.cli.' : 'wechat.ci.'
  const extra = []
  if (id === 'taptap' &&
      !source.methods.some((m) => m.path.join(' ') === 'cli check-h5-package')) {
    extra.push({
      path: ['cli', 'check-h5-package'],
      native: 'upload-h5-package --dry-run',
      description: '官方禁网检查已有 H5 ZIP 的目录结构，不检查账号、包绑定或上线资格。',
      input: {
        type: 'object', additionalProperties: false, required: ['file'],
        properties: { file: { type: 'string', absolutePath: true, description: 'Absolute path to an existing H5 ZIP' } },
      },
      auth: { mode: 'local' },
      risk: 'preflight',
      declaration: 'cli-help',
    })
  }
  for (const [name, r] of Object.entries(definitions)) {
    if (!name.startsWith(prefix)) continue
    const path = name.slice(id.length + 1).split('.')
    if (source.methods.some((m) => m.path.join('.') === path.join('.'))) continue
    extra.push({
      path,
      description: r.description,
      input: r.input,
      ...(r.tool === 'miniprogram-ci'
        ? {
            preconditions: [
              'absolute-project-path',
              'game.js',
              'game.json',
              'external-upload-key',
              ...(r.operation === 'preview' ? ['new-qr-destination'] : []),
            ],
          }
        : {}),
      ...(r.tool === 'taptap-cli' && r.args[0] !== 'package-management'
        ? {
            preconditions: [
              'relative-file-inside-cwd',
              ...(r.effect === 'submit' ? ['verified-draft', 'approved-release-schedule'] : []),
            ],
          }
        : {}),
      risk: 'high-risk-write',
      declaration: 'host-contract',
    })
  }
  return { ...source, methods: [...source.methods, ...extra] }
}
export function hostContract(id, method) {
  const r = definitions[method.name]
  if (!r || method.version !== versions[id] || method.tool !== r.tool) return
  const spec = {
    name: method.name,
    path: method.path,
    channel: method.channel,
    tool: r.tool,
    version: method.version,
    declaration: method.declaration === 'host-contract' ? 'supplement' : (method.declaration ?? 'native'),
    description: r.description,
    risk: 'high-risk-write',
    effect: r.effect,
    operation: r.operation,
    review: r.review,
    status: 'EXECUTE_REQUIRED',
    reason: '请用 --dry-run 核对计划，获得单次授权后再传 --execute。如 maySubmit 为 true，还须单独确认提审。',
    callable: true,
    cliDispatch: true,
    plannable: true,
    hostDispatch: true,
    requiresExecute: true,
    automaticRetry: false,
    auth: r.args
      ? { mode: 'official-cli' }
      : { mode: 'official-sdk', keyPathEnv: 'LIGHTFOLD_WECHAT_KEY_PATH' },
    cli: {
      plan: '--dry-run',
      execute: '--execute',
      ...(r.review !== 'none' ? { confirmSubmit: '--confirm-submit' } : {}),
      input: '--input -',
      result: '--json',
      receipt: {
        path: 'receipt.state',
        planRequiredOutputPath: 'requiredOutput',
        plan: 'planned',
        success: r.effect === 'handoff' ? 'handoff' : 'dispatched',
        failure: ['rejected', 'unknown'],
        optionalOnEarlyError: true,
      },
    },
    rootMode: 'none',
    projectFields: {},
    input: r.input,
    ...(r.tool === 'miniprogram-ci'
      ? {
          preconditions: [
            'absolute-project-path',
            'game.js',
            'game.json',
            'external-upload-key',
            ...(r.operation === 'preview' ? ['new-qr-destination'] : []),
          ],
        }
      : {}),
    ...(r.tool === 'taptap-cli' && r.args[0] !== 'package-management'
      ? {
          preconditions: [
            'relative-file-inside-cwd',
            ...(r.effect === 'submit' ? ['verified-draft', 'approved-release-schedule'] : []),
          ],
        }
      : {}),
    output: writeOutput(r),
    resultPath: 'data',
    outputPath: 'data',
    outputCoverage: 'projected',
    transport: r.args ? 'argv' : 'sdk',
    requiresSubmitConfirmation: r.review === 'if-confirmed' ? 'yes=true' : r.review === 'possible',
  }
  const contractSha256 = createHash('sha256')
    .update(JSON.stringify([spec, r.args]))
    .digest('hex')
  return structuredClone({ ...spec, contractSha256 })
}

// Capture the request before awaiting any provider import. Callers may reuse
// both objects immediately after invoke() returns a Promise.
export function captureWrite(name, input, host) {
  if (!Object.hasOwn(definitions, name)) return
  const data = validate(definitions[name].input, input)
  if (host === undefined) return { input: data }
  if (
    !host ||
    typeof host !== 'object' ||
    types.isProxy(host) ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(host)) ||
    Reflect.ownKeys(host).some(
      (k) =>
        k === 'execute' ||
        typeof k !== 'string' ||
        !Object.hasOwn(Object.getOwnPropertyDescriptor(host, k), 'value'),
    )
  )
    fail('INVALID_ARGUMENT', '宿主参数无效')
  return { input: data, host: { ...host } }
}
export async function invokeWrite(m, { input, root, execute, dryRun, host, cli }) {
  if (root !== undefined) fail('INVALID_ARGUMENT', '该方法直接使用输入中的目标，请省略 --root')
  if (!dryRun && !execute) fail('EXECUTE_REQUIRED', m.reason)
  if (!dryRun && !cli && !host) fail('WRITE_DISABLED', 'Node 调用须显式提供 host，或使用 Lightfold CLI')
  const base = {
    ok: true,
    name: m.name,
    tool: m.tool,
    version: m.version,
    dryRun,
    resultPath: null,
    outputPath: null,
  }
  const plan = prepareWrite(m.name, input)
  if (cli?.confirmSubmit && (!execute || !plan.maySubmit))
    fail('INVALID_ARGUMENT', '此调用不接受 --confirm-submit')
  if (dryRun) {
    if (host !== undefined) fail('INVALID_ARGUMENT', '计划不能携带执行通道')
    return {
      ...base,
      executed: false,
      plannedResultPath: m.resultPath,
      transport: m.transport,
      operation: m.operation,
      maySubmit: plan.maySubmit,
      requiredOutput: requiredOutput(m, plan, input),
      receipt: receipt(m, 'planned'),
    }
  }
  if (cli) {
    if (plan.maySubmit && cli.confirmSubmit !== true)
      fail('CONFIRM_SUBMIT_REQUIRED', '此动作可能同时提审，需要独立授权并传 --confirm-submit')
    const { executeNative } = await import('./write-cli.mjs')
    const { data, state, installedVersion } = await executeNative(m, input, plan)
    return {
      ...base,
      ...(installedVersion ? { installedVersion } : {}),
      executed: true,
      resultPath: 'data',
      outputPath: 'data',
      data,
      receipt: receipt(m, state),
    }
  }
  const run = bindWrite(m.name, input, { ...host, execute })
  // A zero exit code confirms transport only. Raw native results belong to
  // the embedding host. Do not echo credentials, QR links or provider errors.
  try {
    const result = await run()
    if (m.transport === 'argv') {
      if (!result || types.isProxy(result)) throw Error()
      const code = Object.getOwnPropertyDescriptor(result, 'exitCode')?.value
      if (code !== 0 && !(code === 7 && m.effect === 'handoff')) throw Error()
    }
    return { ...base, executed: true, receipt: receipt(m, m.effect === 'handoff' ? 'handoff' : 'dispatched') }
  } catch {
    throw Object.assign(new Error('官方调用结果未确认，请核对远端状态，不要自动重试'), {
      code: 'PROVIDER_FAILED',
      receipt: receipt(m, 'unknown'),
    })
  }
}
