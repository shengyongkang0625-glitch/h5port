'use strict'
// One explicit operation in a private directory. No refresh, login or implicit follow-up.
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')
const { credential, origin } = require('./minitool-session.cjs')
// Native libraries can log to stdout or exit after returning. Keep the
// sanitized result independent of terminal output. No token, permit or URL.
const checkpoint = (phase) => fs.writeFileSync('phase', phase, { mode: 0o600 })
const send = globalThis.fetch
globalThis.fetch = () => {
  throw Error('blocked')
}

const id = /^[a-zA-Z0-9_-]{1,128}$/
const asset = /^[a-zA-Z0-9_./+~-]{1,256}$/
const trusted = (host, domains) => domains.some((d) => host === d || host.endsWith('.' + d))
function isOfficialPreview(value) {
  const url = new URL(value)
  if (url.username || url.password || url.port) return false
  return (
    ['xhsdiscover:', 'xhsopen:'].includes(url.protocol) ||
    (url.protocol === 'https:' && trusted(url.hostname, ['xiaohongshu.com', 'xhslink.com', 'xhscdn.com']))
  )
}

// The pinned SDK fetches platform categories before submit. Do not permit
// creating another app or changing permissions, payment or tipping settings.
async function updateExisting(core, operation, input, token) {
  const submit = operation === 'submit-existing'
  const base = origin + '/api/sns/v2/creator/red_app/third/'
  const post = base + (submit ? 'save' : 'base/save')
  const config = base + 'config?source=thirdAgent'
  const fields = ['appId', 'appName', 'slogan', 'iconFileId', 'coverFileId']
  if (submit) fields.push('pkgFileId', 'version', 'categories', 'md5')
  if (!id.test(input.appId) || typeof input.appId !== 'string' ||
      Object.keys(input).some(k => k !== 'source' && !fields.includes(k))) throw Error()
  let next = submit ? config : post
  const request = async (url, options) => {
    const read = next === config
    if (!next || url.href !== next || options.method !== (read ? 'GET' : 'POST') ||
        options.redirect !== 'error' || options.headers.authorization !== 'Bearer ' + token) throw Error()
    next = null
    if (read) {
      if (options.body != null) throw Error()
      const response = await send(url, options)
      if (response.ok) next = post
      return response
    }
    if (!require('node:util').isDeepStrictEqual(JSON.parse(options.body), input)) throw Error()
    checkpoint('write')
    return send(url, options)
  }
  const api = new core.MiniToolHttpClient({ async getAccessToken() { return token } }, { apiBaseUrl: origin, request })
  const service = new core.MiniToolService(api)
  const result = await (submit ? service.submitReview(input) : service.edit(input))
  if (next !== null || result.appId !== input.appId) throw Error()
  return { ok: true, data: { appId: result.appId } }
}

async function run(entry, operation, raw, flag) {
  const existing = operation === 'edit-existing' || operation === 'submit-existing'
  if (flag !== '--execute' || (!existing && !['upload', 'preview'].includes(operation)))
    return { ok: false, code: 'RESTRICTED' }
  const load = createRequire(entry)
  const core = load('@skillbuilder/minitool-core')
  const args = JSON.parse(raw)
  const upload = operation === 'upload'
  const input = upload
    ? { type: 'pkg', filePath: path.resolve('input.zip'), expectedSha256: args.expectedSha256 }
    : { ...args, source: 'thirdAgent' }
  if (upload && !/^[a-f0-9]{64}$/.test(args.expectedSha256)) return { ok: false, code: 'PREFLIGHT_FAILED' }
  let auth
  try {
    auth = credential(load('@skillbuilder/minitool-cli-config').parseAuthFileConfig)
  } catch {
    return { ok: false, code: 'AUTH_REQUIRED' }
  }
  const token = auth.method === 'device' ? auth.accessToken : auth.sessionToken
  if (existing) return updateExisting(core, operation, input, token)
  const target =
    origin +
    (upload
      ? '/api/sns/v2/red_skill/upload/permit?biz_name=spectrum&scene=red_app&file_count=1&file_format=zip&version=1&source=web'
      : '/api/sns/v2/creator/red_app/third/preview_code')
  let requested = false,
    started = false,
    created = false,
    blocked = false,
    rejected = false
  const request = (url, opts) => {
    if (
      requested ||
      url.href !== target ||
      opts.method !== (upload ? 'GET' : 'POST') ||
      opts.headers.authorization !== 'Bearer ' + token ||
      opts.redirect !== 'error' ||
      (upload ? opts.body !== undefined : JSON.parse(opts.body).source !== 'thirdAgent')
    )
      throw Error()
    checkpoint(upload ? 'permit' : 'preview')
    requested = true
    if (!upload) started = true
    return send(url, opts)
  }
  const api = new core.MiniToolHttpClient(
    {
      async getAccessToken() {
        if (Date.parse(auth.expiresAt) <= Date.now()) throw Object.assign(Error(), { code: 'AUTH_REQUIRED' })
        return token
      },
    },
    { apiBaseUrl: origin, request },
  )
  const service = new core.MiniToolService(
    api,
    new core.UploadService((options) => {
      // The SDK obtains a temporary storage permit. The caller cannot select a host.
      const domain = options.Domain
      const host = new URL(domain.includes('://') ? domain : 'https://' + domain)
      if (
        !requested ||
        started ||
        host.protocol !== 'https:' ||
        host.username ||
        host.password ||
        host.port ||
        !trusted(host.hostname, ['xiaohongshu.com', 'xhscdn.com', 'myqcloud.com'])
      ) {
        blocked = true
        throw Error()
      }
      const COS = createRequire(load.resolve('@skillbuilder/minitool-core'))('cos-nodejs-sdk-v5')
      // COS 2.15.4 reads process.binding('buffer').kMaxLength on every
      // response, including failed PUTs. Under --permission this would crash
      // outside the promise. Expose only the equivalent public constant to
      // this single-use worker. All native bindings stay disabled.
      const limit = Object.freeze({ kMaxLength: require('node:buffer').kMaxLength })
      const binding = process.binding
      process.binding = (name) => (name === 'buffer' ? limit : binding(name))
      checkpoint('storage')
      started = true
      const cos = new COS({
        ...options,
        Protocol: 'https:',
        AutoSwitchHost: false,
        ChunkRetryTimes: 0,
        Timeout: 60000,
      })
      return {
        async uploadFile(params) {
          try {
            return await cos.uploadFile(params)
          } catch (error) {
            // UploadService redacts the error. Retain only an explicit refusal.
            rejected = [400, 401, 403, 413, 415].includes(error?.statusCode)
            throw error
          }
        },
      }
    }),
  )
  const sensitive = (value) => [token, auth.refreshToken, auth.secretId].some((v) => v && value.includes(v))
  try {
    if (upload) {
      const { fileId, md5, sha256, size, type } = await service.upload(input)
      if (
        !started ||
        !asset.test(fileId) ||
        typeof fileId !== 'string' ||
        sensitive(fileId) ||
        !/^[a-f0-9]{32}$/.test(md5) ||
        sha256 !== input.expectedSha256 ||
        type !== 'pkg' ||
        !Number.isSafeInteger(size)
      )
        throw Error()
      return { ok: true, data: { fileId, md5, sha256, size, type } }
    }
    const qr = load('qrcode')
    const result = await service.createPreview(input)
    checkpoint('created')
    created = true
    if (!started || sensitive(result.previewUrl) || !isOfficialPreview(result.previewUrl)) throw Error()
    const png = await qr.toBuffer(result.previewUrl, { scale: 8, margin: 4 })
    fs.writeFileSync('preview.png', png, { flag: 'wx', mode: 0o600 })
    const data = { previewCreated: true }
    if (typeof result.appId === 'string' && id.test(result.appId) && !sensitive(result.appId))
      data.previewAppId = result.appId
    if (
      typeof result.expiresAt === 'string' &&
      /^\d{4}-\d\d-\d\dT/.test(result.expiresAt) &&
      Number.isFinite(Date.parse(result.expiresAt))
    )
      data.expiresAt = new Date(result.expiresAt).toISOString()
    else if (Number.isSafeInteger(result.expiresAt) && result.expiresAt > 0) data.expiresAt = result.expiresAt
    return { ok: true, data }
  } catch (e) {
    if (created) return { ok: false, code: 'PREVIEW_CREATED' }
    if (rejected) return { ok: false, code: 'STORAGE_REJECTED' }
    if (blocked) return { ok: false, code: 'TARGET_CONFLICT' }
    if (['LOCAL_FILE_CHANGED', 'AUTH_REQUIRED', 'API_REJECTED'].includes(e.code))
      return { ok: false, code: e.code }
    return { ok: false, code: started ? 'OUTCOME_UNKNOWN' : requested ? 'PERMIT_FAILED' : 'PREFLIGHT_FAILED' }
  }
}
function receipt(result) {
  fs.writeFileSync('receipt.tmp', JSON.stringify(result), { flag: 'wx', mode: 0o600 })
  fs.renameSync('receipt.tmp', 'receipt.json')
}
run(...process.argv.slice(2)).then(receipt, () => receipt({ ok: false, code: 'OUTCOME_UNKNOWN' }))
