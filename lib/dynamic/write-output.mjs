// Expose the small set of native artifact handles needed for the next call.
// Never reflect arbitrary provider payloads, logs, tickets or signed URLs.
const str = { type: 'string' }
const scalar = { type: ['string', 'integer'] }
const props = {
  'taptap-cli': [
    'app_id',
    'artifact_id',
    'h5_package_id',
    'package_id',
    'task_id',
    'version_id',
    'version',
    'package_version',
    'status',
    'preview_url',
    'preview_uri',
    'url',
    'uri',
    'review_id',
    'review_status',
    'audit_id',
    'qrcode_uri',
    'artifactId',
    'h5PackageId',
    'h5VersionId',
    'miniAppArtifactId',
    'taskId',
    'cliTaskId',
    'boundMainPackage',
    'parseStatus',
    'phase',
  ],
  toy: ['id', 'status', 'preview_url'],
  'douyin-interact-bridge-cli': [
    'task',
    'task_id',
    'version',
    'status',
    'preview_url',
    'publish_url',
    'publishUrl',
    'url',
    'qrcode',
    'qr_code',
    'qr_code_url',
    'output',
    'zip',
    'path',
  ],
  douyinide: ['link', 'filePath', 'debugQrCodeSchema'],
  'minigame-helper': ['actual_user_version', 'version', 'review_status', 'status'],
  'miniprogram-ci': ['subPackageInfo', 'pluginInfo'],
}
const httpsField = (key) => key === 'link' || key === 'preview_url'
function outputField(tool, key) {
  if (key === 'boundMainPackage') return { type: 'boolean' }
  if (httpsField(key)) return { type: 'string', format: 'uri', pattern: '^https://' }
  if (tool === 'toy' && key === 'status') return str
  if (key !== 'subPackageInfo' && key !== 'pluginInfo') return scalar
  return {
    type: ['array', 'null'],
    items: {
      type: 'object',
      properties: {
        ...(key === 'pluginInfo' ? { pluginProviderAppid: str, version: str } : { name: str }),
        size: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    },
  }
}
export function writeOutput(r) {
  const fields = Object.fromEntries(props[r.tool].map((k) => [k, outputField(r.tool, k)]))
  return { type: 'object', properties: fields, additionalProperties: false }
}
const unsafe = /(?:^Bearer\s|[\u0000-\u001f]|-----BEGIN |[a-z][a-z0-9+.-]*:\/\/[^/?#\s]*@)/i
// Inspect nested/encoded query keys too. A URL containing credentials is
// omitted entirely; returning a broken redacted preview link is misleading.
function safeString(key, value) {
  if (value.length > 8192 || unsafe.test(value)) return false
  let decoded = value
  for (let i = 0; i < 4; i++) {
    if (
      unsafe.test(decoded) ||
      /[?&#;](?:[^=?&#;]*?(?:token|ticket|signature|secret|password|credential|cookie|key|authorization)|sig|sign|code|auth|session|sessionid)=/i.test(
        decoded,
      )
    )
      return false
    if (!decoded.includes('%')) break
    try {
      decoded = decodeURIComponent(decoded)
    } catch {
      return false
    }
    if (i === 3) return false
  }
  if (/^(?:link|url|preview_url|publish_url|publishUrl|qr_code_url)$/i.test(key)) {
    try {
      if (!/^https:\/\/[^/]/.test(value) || /[\\\s]/.test(value)) return false
      const url = new URL(value)
      return url.protocol === 'https:' && !url.username && !url.password
    } catch {
      return false
    }
  }
  return true
}
export function projected(method, payload) {
  const data = {}
  for (const k of Object.keys(method.output.properties)) {
    const v = payload?.[k]
    if (v === undefined || (method.output.properties[k].type === 'string' && typeof v !== 'string')) continue
    if (k === 'boundMainPackage') {
      if (typeof v === 'boolean') data[k] = v
    } else if (k === 'subPackageInfo' || k === 'pluginInfo') {
      if (v === null) data[k] = null
      else if (Array.isArray(v))
        data[k] = v.map((item) => {
          const out = {}
          if (k === 'pluginInfo') {
            if (
              typeof item?.pluginProviderAppid === 'string' &&
              /^wx[a-z0-9]{16}$/i.test(item.pluginProviderAppid)
            )
              out.pluginProviderAppid = item.pluginProviderAppid
            if (typeof item?.version === 'string' && /^[a-z0-9.+_-]{1,64}$/i.test(item.version))
              out.version = item.version
          } else if (
            typeof item?.name === 'string' &&
            item.name.length <= 512 &&
            safeString('name', item.name)
          ) {
            out.name = item.name
          }
          if (Number.isSafeInteger(item?.size) && item.size >= 0) out.size = item.size
          return out
        })
    } else if (Number.isSafeInteger(v) || (typeof v === 'string' && safeString(k, v))) data[k] = v
  }
  return data
}
