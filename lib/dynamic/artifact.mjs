import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { catalog, canonical } from './catalog.mjs'
import { invoke } from './invoke.mjs'
import { fail } from './tool.mjs'

// A provider and a file kind select exactly one offline operation. A missing
// preflight must never fall through to a remote method accepting the same file.
export async function artifactMethod(provider, kind = 'h5-zip') {
  if (!provider || typeof kind !== 'string' || !kind.trim()) fail('INVALID_ARGUMENT', '请指定平台和文件类型')
  const prefix = canonical(provider)
  const { providers, items } = await catalog(provider, { risk: 'preflight', callable: true })
  if (!providers.some((p) => p.channel === prefix || p.prefix === prefix))
    fail('INVALID_ARGUMENT', '请指定来源或渠道')
  const matches = items.filter(
    (m) => m.accepts?.kind === kind && m.effect === 'preflight' && !m.requiresExecute,
  )
  if (!matches.length) fail('UNSUPPORTED_ARTIFACT', '此来源没有对应的本地文件预检', ['provider', 'kind'])
  if (matches.length !== 1) fail('AMBIGUOUS_ARTIFACT', '匹配多个检查，请用 schema 选择单一方法')
  const spec = await catalog(matches[0].name)
  if (
    !spec.callable ||
    spec.auth.mode !== 'local' ||
    spec.rootMode !== 'none' ||
    spec.requiresExecute ||
    spec.risk !== 'preflight' ||
    spec.effect !== 'preflight' ||
    spec.contractSha256 !== matches[0].contractSha256 ||
    spec.input.required.length !== 1 ||
    spec.input.required[0] !== spec.accepts.field ||
    !spec.accepts.absolutePath ||
    !Number.isSafeInteger(spec.accepts.maxBytes)
  )
    fail('UNSUPPORTED_ARTIFACT', '此预检不能只凭单个本地文件执行')
  return spec
}

function fingerprint(file, limit) {
  let fd
  try {
    if (!fs.lstatSync(file).isFile()) throw Error()
    fd = fs.openSync(
      file,
      fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
    )
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size < 1 || stat.size > limit) throw Error()
    const hash = createHash('sha256')
    const buffer = Buffer.allocUnsafe(Math.min(stat.size, 1024 * 1024))
    let n = 0
    while (n < stat.size) {
      const read = fs.readSync(fd, buffer, 0, Math.min(buffer.length, stat.size - n))
      if (!read) throw Error()
      hash.update(buffer.subarray(0, read))
      n += read
    }
    if (fs.fstatSync(fd).size !== n) throw Error()
    return { bytes: n, sha256: hash.digest('hex') }
  } catch {
    fail('INVALID_ARGUMENT', '请提供大小合规的普通文件', ['file'])
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

export function verifyArtifactReceipt(spec, result, input) {
  const r = result?.receipt
  if (
    result?.ok !== true ||
    result.executed !== true ||
    result.dryRun !== false ||
    result.name !== spec.name ||
    r?.method !== spec.name ||
    r.state !== 'completed' ||
    r.effect !== 'preflight' ||
    r.contractSha256 !== spec.contractSha256 ||
    r.scope !== spec.output.properties.scope.const ||
    r.sha256 !== input.sha256 ||
    (r.size ?? r.bytes) !== input.bytes ||
    result.data?.sha256 !== input.sha256 ||
    result.data.scope !== r.scope ||
    (result.data.size ?? result.data.bytes) !== input.bytes
  )
    fail('INVALID_RESPONSE', '无法确认预检回执与原文件匹配')
  return result
}

export async function inspectArtifact(provider, file, options = {}) {
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options) ||
    Object.keys(options).some((k) => k !== 'kind') ||
    typeof file !== 'string' ||
    !path.isAbsolute(file) ||
    !/\.zip$/i.test(file)
  )
    fail('INVALID_ARGUMENT', '需要 ZIP 绝对路径，仅支持 kind 选项')
  const spec = await artifactMethod(provider, options.kind)
  const { field, maxBytes } = spec.accepts
  const input = fingerprint(file, maxBytes)
  const result = await invoke(spec.name, { input: { [field]: file } })
  if (fingerprint(file, maxBytes).sha256 !== input.sha256)
    fail('LOCAL_FILE_CHANGED', '预检期间文件发生变化', ['file'])
  return verifyArtifactReceipt(spec, result, input)
}
