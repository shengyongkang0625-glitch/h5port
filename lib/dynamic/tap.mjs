// Offline taptap-cli schema --json. Execution also requires an exact match
// in tap-reads.json because even native reads can expose secrets or start tasks.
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
