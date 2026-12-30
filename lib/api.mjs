import path from 'node:path'
import { home, project, validDay, dateBefore } from './core.mjs'
import { providerFor, schema } from './providers.mjs'
export { capabilities, schema } from './providers.mjs'

export async function native(p, channel, action, { days = 7, end = dateBefore(1), dry = false } = {}) {
  const provider = providerFor(channel, action)
  if (!Number.isInteger(days) || days < 1 || days > 90 || !validDay(end) || (dry && !provider.dryRun))
    fail('INVALID_ARGUMENT', '查询区间或预检模式无效')
  const { read } = await provider.load()
  return read({ p, app: p.cfg.channels[channel], action, days, end, dry, auth: provider.auth })
}

function fail(code, message, fields) {
  throw Object.assign(new Error(message), { code, fields })
}

// Explicit IDs never inherit a local project's credentials, bindings or tool directory.
export async function query(channel, action, options = {}) {
  const provider = providerFor(channel, action)
  const ids = Object.keys(provider.ids)
  const allowed = Object.keys(schema(channel, action).input.properties)
  if (!options || typeof options !== 'object' || Array.isArray(options))
    fail('INVALID_ARGUMENT', '参数应为对象')
  options = { ...options }
  const extra = Object.keys(options).filter((k) => !allowed.includes(k))
  if (extra.length) fail('INVALID_ARGUMENT', '该查询不支持 ' + extra.join(', '), extra)
  const { root, days = 7, end, dryRun = false } = options
  if (!Number.isInteger(days) || days < 1 || days > 90)
    fail('INVALID_ARGUMENT', 'days 为 1–90 的整数', ['days'])
  if (end !== undefined && !validDay(end)) fail('INVALID_ARGUMENT', 'end 须为有效日期 YYYY-MM-DD', ['end'])
  if (typeof dryRun !== 'boolean') fail('INVALID_ARGUMENT', 'dryRun 为布尔值', ['dryRun'])
  let dir = home,
    target = options
  if (root !== undefined) {
    if (typeof root !== 'string' || !root || ids.some((k) => Object.hasOwn(options, k)))
      fail('INVALID_ARGUMENT', '请单独使用工程目录或直接提供完整 ID')
    dir = path.resolve(root)
    try {
      target = project(dir, undefined, { initState: false }).cfg.channels[channel]
    } catch {
      fail('INVALID_PROJECT', '请提供有效的 Lightfold 工程目录或直接传入 ID')
    }
  }
  const invalid = ids.filter((id) => typeof target?.[id] !== 'string' || !provider.ids[id].test(target[id]))
  if (invalid.length) fail('INVALID_TARGET', '缺少或无效的 ID ' + invalid.join(', '), invalid)
  try {
    return await native({ root: dir, cfg: { channels: { [channel]: target } } }, channel, action, {
      days,
      end,
      dry: dryRun,
    })
  } catch (error) {
    if (!error.code) error.code = 'QUERY_FAILED'
    throw error
  }
}

// Dynamic methods are separate from the stable 0.26 read-only aliases.
export async function catalog(name, options) {
  return (await import('./dynamic/catalog.mjs')).catalog(name, options)
}
export { invoke } from './dynamic/invoke.mjs'

export async function inspectArtifact(provider, file, options) {
  return (await import('./dynamic/artifact.mjs')).inspectArtifact(provider, file, options)
}

export { prepareWrite, dispatchWrite } from './dispatch.mjs'
