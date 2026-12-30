// Node-only interop for a caller-owned miniprogram-ci installation. No path
// resolution relative to the game, project construction, credentials or RPCs.
const missing = new Set(['ERR_MODULE_NOT_FOUND', 'MODULE_NOT_FOUND', 'WECHAT_CI_MISSING'])
const retryImport = new Set([
  'ERR_REQUIRE_ESM',
  'ERR_REQUIRE_ASYNC_MODULE',
  'ERR_UNKNOWN_FILE_EXTENSION',
  'MODULE_NOT_FOUND',
])
export function isWechatCiMissingCode(code) {
  return missing.has(String(code ?? ''))
}

export async function loadWechatCiRaw(requireCi, importCi) {
  if (typeof requireCi !== 'function' || typeof importCi !== 'function')
    throw new TypeError('Expected two SDK loaders')
  try {
    return requireCi()
  } catch (first) {
    const code = String(first?.code ?? '')
    if (!retryImport.has(code)) throw first
    try {
      return await importCi()
    } catch (second) {
      if (!isWechatCiMissingCode(second?.code) && code !== 'MODULE_NOT_FOUND') throw second
      throw Object.assign(new Error('miniprogram-ci could not be loaded'), { code: 'WECHAT_CI_MISSING' })
    }
  }
}

// Also serialized into the isolated offline compiler. Never merge exports
// from different namespaces: the SDK may retain state on its own object.
export function findCiExports(namespace, keys) {
  const unwrap = (x) => (x && typeof x === 'object' ? x.default : undefined)
  const one = unwrap(namespace)
  const sdk = [namespace, one, unwrap(one)].find(
    (x) =>
      x && ['function', 'object'].includes(typeof x) && keys.every((key) => typeof x[key] === 'function'),
  )
  if (sdk) return { sdk }
  const absent = keys.filter((k) => typeof namespace?.[k] !== 'function' && typeof one?.[k] !== 'function')
  return { absent }
}

export function resolveWechatCiModule(namespace, requiredMethods = ['preview', 'upload']) {
  if (!Array.isArray(requiredMethods) || requiredMethods.some((key) => key !== 'preview' && key !== 'upload'))
    throw new TypeError('Unknown miniprogram-ci operation')
  const { sdk, absent } = findCiExports(namespace, ['Project', ...requiredMethods])
  if (sdk) return sdk
  throw Object.assign(
    new Error('miniprogram-ci module is missing required export(s): ' + (absent.join(', ') || 'Project')),
    { code: 'WECHAT_CI_INVALID_MODULE' },
  )
}
