// A CLI write runs one reviewed binding, including any declared steps.
// No shell, project-local executable, login fallback or automatic retry.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { parseJson } from '../provider-tools.mjs'
import { entries, live, snapshot, sourceFor, sources } from './catalog.mjs'
import { fail, resolveTool } from './tool.mjs'
import { matchesTapCatalog } from './tap.mjs'
import { fingerprint } from './write-files.mjs'
import { projected, requiredOutput } from './write-output.mjs'
import { receipt } from './receipt.mjs'

// These native TapTap shortcuts are absent from schema --json. Match the
// two reviewed 2026.12.25 help variants (with and without global --profile).
// Do not strip flags or accept an arbitrary change to the confirmation text.
const shortcutHelp = {
  'upload-h5-package': [
    '13fb3b537a307c2e61bcab14b2defda5df73d5e8075766aec3a5d79025536fb0',
    '024e391e04a9971f76638a1618d9eab57e62647fbdbe8927baeb7ad5b3e2adcf',
  ],
  'upload-mini-app-package': [
    '8e52b8b7d81b6a652a70f250463dbb685d0b67076d217b31e3b449fc7b258721',
    'a5c2b5702bc601fb27efe92bdd34c1c1bc0d491f9c7bba42f291f62d6abc1191',
  ],
  'audit:submit': [
    '662a51ee0b05d675e7a7f70c9cb6a372d9845ac87e34cd43f4a01f3e20c1ed8b',
    'c325d667d5f3b4d27c0da739a179a0308bcc9c3b8cb1e1b368c7375808d7d39e',
  ],
}
export function matchesShortcut(cmd, out) {
  const digest = createHash('sha256').update(out.trim().replace(/\s+/g, ' ')).digest('hex')
  return shortcutHelp[cmd]?.includes(digest)
}
// The IDE root help lists command names but omits flags. Verify the
// reviewed leaf help as well, even if the skill version did not change.
const ideHelp = {
  upload: '2704003861c1bd39117769902170eb048f905183d67966c31a0d78cf2439d01a',
  'create-preview-qrcode': '1ac320910f1c1a344a9e9a2b6319fe3ece919ba483aaac66c42f34b9724b684f',
  preview: '5a0aa168cba96a5d81c1cbae76c2524c674eb0097315556e728843ffac9e10d7',
}
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v)
function run(tool, argv, meta = false, cwd = process.cwd()) {
  return new Promise((resolve) => {
    const p = execFile(
      tool.file,
      argv,
      {
        env: tool.env,
        cwd: meta ? os.homedir() : cwd,
        windowsHide: true,
        timeout: meta ? 15000 : 650000,
        killSignal: 'SIGKILL',
        maxBuffer: 8 * 1024 ** 2,
      },
      (err, out, stderr) => {
        resolve({
          out,
          status: err?.code ?? 0,
          timeout: err?.killed,
          auth: /尚未登录|未登录|登录态已失效|login required/i.test(stderr),
        })
      },
    )
    // A caller may interrupt Lightfold while the provider is running.
    const forward = () => p.kill('SIGTERM')
    for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, forward)
    p.once('close', () => {
      for (const sig of ['SIGTERM', 'SIGINT']) process.off(sig, forward)
    })
    p.stdin?.end()
  })
}
async function verifiedTool(m, plan, root) {
  const id = sourceFor(m.name)
  const adapter = await sources[id].load?.()
  const base = adapter ? adapter.snapshot() : snapshot(id)
  let tool, current
  if (id === 'wechat.helper') {
    tool = adapter.installed(root)
    current = base // installed verifies both entry and runtime digests
  } else if (id === 'toutiao.ide') {
    tool = adapter.tool(root)
    current = await adapter.live({}, tool)
  } else {
    tool = resolveTool(m.tool, root)
    current = await live(id, tool)
  }
  const actual = entries(id, current, base, adapter).find((x) => x.name === m.name)
  if (!actual?.cliDispatch || actual.contractSha256 !== m.contractSha256)
    fail('SCHEMA_CHANGED', '官方工具的参数或版本已变化，未发起写入')
  const ide = id === 'toutiao.ide'
  if (ide || m.name.startsWith('taptap.cli.')) {
    const cmd = plan.argv[0]
    const { status, out } = await run(tool, [cmd, ide ? '-h' : '--help'], true)
    const valid = ide
      ? ideHelp[cmd] === createHash('sha256').update(out.trim().replace(/\s+/g, ' ')).digest('hex')
      : matchesShortcut(cmd, out)
    if (status !== 0 || !valid)
      fail('SCHEMA_CHANGED', '子命令帮助与核验版本不匹配，未发起写入')
  }
  return { tool, installedVersion: actual.installedVersion, current }
}

function checkFiles(m, input) {
  let root
  for (const k of [
    'dir',
    'path',
    'file',
    'data_file',
    'workspace',
    'projectPath',
    'pc-package',
    'mobile-package',
  ]) {
    if (!Object.hasOwn(input, k)) continue
    const file = path.resolve(input[k])
    try {
      const info = fs.lstatSync(file)
      if (!info.isDirectory() && !info.isFile()) throw Error()
      if ((['workspace', 'projectPath'].includes(k) || m.tool === 'douyinide') && !info.isDirectory())
        throw Error()
      if (['pc-package', 'mobile-package', 'data_file'].includes(k) && (!info.isFile() || !info.size))
        throw Error()
      if (['path', 'file', 'dir', 'projectPath', 'workspace'].includes(k))
        root = info.isDirectory() ? file : path.dirname(file)
      if (m.tool === 'taptap-cli') {
        const relative = path.relative(fs.realpathSync('.'), fs.realpathSync(file))
        if (path.isAbsolute(relative) || relative.split(path.sep)[0] === '..') throw Error()
        if (k === 'data_file' && (info.size > 131072 || !isObj(parseJson(fs.readFileSync(file, 'utf8')))))
          throw Error()
        if (
          k === 'file' &&
          info.isDirectory() &&
          m.operation === 'create-version' &&
          input.screen_orientation === undefined
        )
          fail('INVALID_ARGUMENT', '上传 H5 目录需要屏幕方向', ['screen_orientation'])
      }
    } catch (e) {
      if (e.code === 'INVALID_ARGUMENT') throw e
      fail('INVALID_ARGUMENT', '请检查本地工程、包或数据文件，不接受符号链接', [k])
    }
  }
  for (const k of ['output', 'out', 'file-name', 'qrcodeOutputDest']) {
    if (!Object.hasOwn(input, k)) continue
    try {
      const dest = input[k]
      if (
        !path.isAbsolute(dest) ||
        fs.lstatSync(dest, { throwIfNoEntry: false }) ||
        !fs.statSync(path.dirname(dest)).isDirectory()
      )
        throw Error()
    } catch {
      fail('INVALID_ARGUMENT', '请指定可用目录下尚不存在的绝对输出路径', [k])
    }
  }
  return root
}
function problem(code, message, providerExit, providerCode) {
  const safeCode =
    (typeof providerCode === 'string' || typeof providerCode === 'number') &&
    /^-?\d{1,12}$|^[A-Z][A-Z0-9_]{1,55}$/.test(String(providerCode))
  throw Object.assign(new Error(message), {
    code,
    providerExit: Number.isInteger(providerExit) && providerExit > 0 ? providerExit : undefined,
    providerCode: safeCode ? providerCode : undefined,
  })
}

// Native upload shortcuts and generated commands use different envelopes.
// Compare decimal strings directly so int64 handles survive a round trip.
function validTapResult(m, data, input, flat, body) {
  const id = (value, expected) =>
    /^[1-9]\d{0,18}$/.test(String(value)) && BigInt(value) <= 9223372036854775807n &&
    (expected === undefined || String(value) === String(expected))
  const text = (v) => typeof v === 'string' && v.trim().length > 0
  if (m.name.startsWith('taptap.cli.upload-')) {
    if (!flat || /^(failed|error|rejected)$/i.test(data.parseStatus)) return false
    return m.operation === 'create-version'
      ? id(data.h5VersionId) && id(data.h5PackageId)
      : id(data.miniAppArtifactId) && text(data.taskId) &&
          data.phase === 'ready' && data.parseStatus === 'success' && body.packageRecordStatus === 'artifact_only'
  }
  switch (m.operation) {
    case 'review-draft':
      return data.status === 'reviewing' && id(data.version_id)
    case 'create-h5-package-version':
      return id(data.package_id, input.h5_package_id) && id(data.version_id)
    case 'submit-mini-app-package':
      return id(data.artifact_id, input.artifact_id) && id(data.package_id) &&
        text(data.package_version) && data.package_version === input.package_version
    case 'get-mini-app-artifact-preview-url':
      return id(data.artifact_id, input.artifact_id) && text(data.qrcode_uri) &&
        /^(?:taptap|https):\/\/[^/?#\\\s][^\\\s]*$/i.test(data.qrcode_uri) && URL.canParse(data.qrcode_uri)
    default:
      return false
  }
}

export function decodeWrite(m, reply, plan, input = {}, current = m) {
  const { status, out, timeout } = reply
  let raw
  try {
    raw = parseJson(out)
  } catch {}
  const dy = m.tool === 'douyin-interact-bridge-cli'
  const codes = [raw, raw?.data].flatMap((v) => [v?.error?.code, v?.code, v?.errcode])
  const authCode = codes.find(
    (v) =>
      typeof v === 'string' && /^(?:AUTH_REQUIRED|LOGIN_REQUIRED|UNAUTHENTICATED|UNAUTHORIZED)$/i.test(v),
  )
  const code = authCode ?? codes.find((v) => v !== undefined)
  const handoff = m.effect === 'handoff' && (status === 7 || status === 0)
  const message = [raw, raw?.data]
    .flatMap((v) => [v?.error?.message, v?.message, v?.error])
    .filter((x) => typeof x === 'string')
    .join(' ')
  if (
    reply.auth ||
    authCode ||
    raw?.data?.authRequired ||
    raw?.authRequired ||
    (dy && status === 4) ||
    /未登录|login required|unauthenticated/i.test(message)
  )
    problem('AUTH_REQUIRED', '请先在官方工具完成登录与授权', status, code)
  if (timeout) problem('PROVIDER_TIMEOUT', '调用超时，结果未知，需手动回查')
  if (!isObj(raw) || (!handoff && status !== 0))
    problem('PROVIDER_FAILED', '未获得可确认的官方响应，请回查', status, code)
  const tap = m.tool === 'taptap-cli'
  // TapTap shortcuts return data.<camelCase>, generated operations return
  // data.result.<snake_case>. Neither the IDs nor the two envelopes are interchangeable.
  const flat =
    tap && m.name.startsWith('taptap.cli.upload-') && isObj(raw.data) && !Object.hasOwn(raw.data, 'result')
  const body = tap ? (flat ? raw.data : raw.data?.result) : isObj(raw.data) ? raw.data : raw
  for (const part of [raw, raw.data, body].filter(isObj)) {
    if (
      part.ok === false ||
      part.success === false ||
      part.error ||
      part.errors?.length ||
      part.in_error ||
      part.skipped ||
      part.dry_run ||
      part.dryRun ||
      (part.exit_code && !(handoff && part.exit_code === 7)) ||
      (part.errcode !== undefined && Number(part.errcode) !== 0) ||
      (typeof part.code === 'number' && part.code !== 0 && part.code !== 200) ||
      (['douyinide', 'toy'].includes(m.tool) && part.code !== undefined && ![0, '0'].includes(part.code)) ||
      /^(failed|failure|error|rejected|skipped|cancelled)$/i.test(String(part.status))
    )
      problem('PROVIDER_FAILED', '官方工具未确认完成，请核对当前状态', status, code)
  }
  if (tap && !matchesTapCatalog(raw, current))
    problem('OUTCOME_UNKNOWN', 'TapTap 回执目录与执行前不符，请先回查')
  if (tap && (raw.ok !== true || (!flat && raw.data?.status !== 'completed') || !isObj(body)))
    problem('OUTCOME_UNKNOWN', '未取得 TapTap 完成回执，请回查')
  const data = projected(m, body)
  if (m.output.properties.artifact && input.out) {
    try {
      data.artifact = fingerprint(input.out, Number.MAX_SAFE_INTEGER, 'out', '.zip')
    } catch {
      problem('OUTCOME_UNKNOWN', '未能确认指定路径生成了非空 ZIP 文件，请核对本地产物')
    }
  }
  if (requiredOutput(m, plan, input).some((key) => !Object.hasOwn(data, key)))
    problem('OUTCOME_UNKNOWN', '缺少本次调用所需的结果字段，请回查')
  if (tap && !validTapResult(m, data, input, flat, body))
    problem('OUTCOME_UNKNOWN', 'TapTap 回执缺少必要字段或与请求不符，请回查')
  if (m.tool === 'minigame-helper' && !data.actual_user_version)
    problem('OUTCOME_UNKNOWN', '助手未返回实际提交版本，请回查')
  if (m.output.anyOf && !m.output.anyOf.some((branch) => branch.required.every((key) => data[key])))
    problem('OUTCOME_UNKNOWN', '未取得可用的预览、送审或交接凭证，请回查', status)
  if (m.tool === 'toy') {
    if (input.id !== undefined && body.id !== undefined && String(data.id) !== input.id)
      problem('OUTCOME_UNKNOWN', 'Toy 回执中的作品 ID 与请求不符，请回查')
    if (plan.maySubmit && (!data.id || !String(data.id).trim() || !data.status.trim()))
      problem('OUTCOME_UNKNOWN', '未收到可用的 Toy 预览或送审回执，请回查')
  } else if (m.tool === 'douyinide') {
    if (!data[m.output.required[0]].trim())
      problem('OUTCOME_UNKNOWN', '未取得与该操作匹配的 IDE 回执，请回查')
  } else if (!tap && !handoff && raw.ok !== true && raw.success !== true && !Object.keys(data).length)
    problem('OUTCOME_UNKNOWN', '回执无有效结果，请回查')
  return data
}

export async function executeNative(m, input, plan) {
  let started = false
  try {
    const root = checkFiles(m, input)
    let data, installedVersion
    if (m.tool === 'miniprogram-ci') {
      const { prepareCi } = await import('./write-wechat.mjs')
      const launch = prepareCi(m, input, root)
      started = true
      data = projected(m, await launch())
    } else {
      const verified = await verifiedTool(m, plan, root)
      const { tool } = verified
      installedVersion = verified.installedVersion
      const argv = tool.entry ? [tool.entry, ...plan.argv] : plan.argv
      started = true
      data = decodeWrite(m, await run(tool, argv), plan, input, verified.current)
    }
    return { data, installedVersion, state: m.effect === 'handoff' ? 'handoff' : 'dispatched' }
  } catch (err) {
    const known =
      /^(?:AUTH_REQUIRED|MISSING_TOOL|WECHAT_CI_MISSING|INVALID_ARGUMENT|INVALID_PROJECT|TARGET_CONFLICT|INVALID_HELP|VERSION_MISMATCH|SCHEMA_CHANGED|PROVIDER_FAILED|PROVIDER_TIMEOUT|OUTCOME_UNKNOWN|CREDENTIAL_REQUIRED)$/.test(
        err?.code,
      )
    const error = known
      ? err
      : Object.assign(new Error(started ? '官方调用结果未知，请回查' : '官方调用准备失败'), {
          code: started ? 'OUTCOME_UNKNOWN' : 'PREFLIGHT_FAILED',
        })
    error.receipt = receipt(m, started && !error.rejected ? 'unknown' : 'rejected')
    throw error
  }
}

// Reuse the same pre-dispatch comparison as the release calls. Isolated
// adapters additionally bind their own pinned executable and HTTP route.
export async function prepareMapped(m, binding, argv, args, artifact, context) {
  const id = sourceFor(m.name)
  if (binding.prepare) {
    const provider = await sources[id].load()
    const bundled = provider.snapshot()
    const lookup = id === 'toutiao.ide' ? { root: args.projectPath } :
      id === 'xiaohongshu.minitool' ? { root: args.project } : {}
    const current = sources[id].http ? bundled : await provider.live(lookup)
    const actual = entries(id, current, bundled, provider).find((x) => x.name === m.name)
    if (!actual?.mappedWrite || actual.contractSha256 !== m.contractSha256)
      fail('SCHEMA_CHANGED', '官方方法或版本已变化，未发起写入')
    return binding.prepare(args, artifact, context)
  }
  if (!['taptap', 'bilibili', 'douyin'].includes(id)) fail('SCHEMA_CHANGED', '缺少单次调用适配')
  const { tool, current } = await verifiedTool(m, { argv })
  return async () => {
    const { status, out, timeout } = await run(tool, argv, false, artifact ? path.dirname(args[artifact.field]) : os.homedir())
    if (timeout || status !== 0) fail('OUTCOME_UNKNOWN', '官方工具未确认写入')
    const raw = parseJson(out)
    if (!isObj(raw)) fail('OUTCOME_UNKNOWN', '未收到 JSON 回执')
    const tap = id === 'taptap'
    const body = tap ? raw.data?.result : raw
    for (const part of [raw, raw.data, body].filter(isObj)) {
      if (part.ok === false || part.success === false || part.error || part.errors?.length ||
          part.in_error || part.skipped || part.dry_run || part.dryRun || part.exit_code ||
          part.need_confirmation || part.sent === false ||
          (part.errcode !== undefined && Number(part.errcode) !== 0) ||
          (part.code !== undefined && !(tap ? [0, '0', 200, '200'] : [0, '0']).includes(part.code)) ||
          /^(?:failed|failure|error|rejected|skipped|cancelled)$/i.test(String(part.status)))
        fail('OUTCOME_UNKNOWN', '平台未返回完成状态')
    }
    if (tap) {
      if (!matchesTapCatalog(raw, current) || raw.ok !== true ||
          raw.data?.status !== 'completed' || !isObj(body) || !binding.verify(body, args, artifact))
        fail('OUTCOME_UNKNOWN', 'TapTap 回执与目标契约不符')
    } else if (!binding.verify?.(raw, args)) fail('OUTCOME_UNKNOWN', '官方工具回执与目标契约不符')
    return !tap && m.name.endsWith('.shared-storage.create') ? body.storage ?? body : body
  }
}
