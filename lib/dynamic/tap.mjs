// Offline taptap-cli schema --json. Execution also requires an exact match
// in tap-reads.json because even native reads can expose secrets or start tasks.
export const tapVersion = '1.0.133'

// The native schema lookup and the call are separate processes. Compare
// native digests with one another, never with the normalized snapshot hash.
// Upload shortcuts can omit catalog metadata altogether.
export function matchesTapCatalog(raw, source) {
  const meta = raw?.meta?.catalog
  if (meta === undefined) return true
  return object(meta) && meta.source_version === source.version &&
    (!source.nativeDigest || meta.digest === source.nativeDigest)
}

function check(ok) {
  if (!ok) throw Object.assign(new Error('TapTap CLI 的 schema --json 格式不正确'), { code: 'INVALID_HELP' })
}

function risk(meta) {
  if (meta?.risk === 'write' || meta?.risk === 'high-risk-write') return meta.risk
  return meta?.risk === 'read' && meta.danger === false ? 'read' : 'unknown'
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function fromTap(raw) {
  const version = raw?.meta?.catalog?.source_version
  check(raw?.ok === true && Array.isArray(raw.data) && typeof version === 'string' && version.trim())
  const seen = new Set()
  const methods = raw.data.map((entry) => {
    check(typeof entry?.name === 'string' && /^[a-z][a-z0-9-]*( [a-z][a-z0-9-]*)+$/.test(entry.name))
    check(!seen.has(entry.name))
    seen.add(entry.name)
    const { name, description = '', inputSchema: input, outputSchema: output, _meta: meta } = entry
    check(
      typeof description === 'string' &&
        input?.type === 'object' &&
        object(input.properties) &&
        object(output),
    )

    // Only top-level scope fields are CLI flags. Preserve native JSON Schema
    // (including int64, string IDs, arrays, constraints and nested objects).
    const flags = {}
    if (Object.hasOwn(input.properties, 'developer_id')) flags.developer_id = 'dev-id'
    if (Object.hasOwn(input.properties, 'app_id')) flags.app_id = 'app-id'
    const method = {
      path: name.split(' '),
      description,
      input,
      output,
      risk: risk(meta),
      binding: { args: [], flags, data: true },
    }
    // Preserve evidence of a changed envelope or credential requirement,
    // without retaining the token values in normalized metadata.
    if (
      (meta?.access_tokens !== undefined &&
        (!Array.isArray(meta.access_tokens) || meta.access_tokens.length)) ||
      (meta?.envelope_version !== undefined && meta.envelope_version !== '1.0')
    )
      method.unsupported = '未核验的凭据要求或返回格式'
    for (const key of ['scopes', 'required_scopes']) {
      const scopes = meta?.[key]
      if (scopes === undefined) continue
      check(Array.isArray(scopes) && scopes.every((scope) => typeof scope === 'string'))
      if (scopes.length) (method.auth ??= {})[key] = scopes
    }
    return method
  })
  return { version, methods }
}
