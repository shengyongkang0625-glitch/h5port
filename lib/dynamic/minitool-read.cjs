'use strict'

// Run only in the read-only child, after the project management check.
const { credential, origin } = require('./minitool-session.cjs')
const { createRequire } = require('node:module')

const source = 'thirdAgent'
const routes = {
  list: ['list', 'list'],
  status: ['detail', 'getStatus'],
  history: ['history_version', 'getHistory'],
  config: ['config', 'getConfig'],
}
const send = globalThis.fetch
globalThis.fetch = () => {
  throw Error('blocked')
}

function onlyRead(native, input, token) {
  const expected = new URL('/api/sns/v2/creator/red_app/third/' + routes[native][0], origin)
  expected.searchParams.set('source', source)
  if (native === 'list') {
    expected.searchParams.set('page_num', input.pageNum ?? 1)
    expected.searchParams.set('page_size', input.pageSize ?? 20)
  } else if (native === 'status' || native === 'history') {
    expected.searchParams.set('appId', input.appId)
  }
  let sent = false
  return (url, options) => {
    if (
      sent ||
      url.href !== expected.href ||
      options.method !== 'GET' ||
      options.body !== undefined ||
      options.redirect !== 'error' ||
      options.headers.authorization !== 'Bearer ' + token
    )
      throw Error('blocked')
    sent = true
    return send(expected, {
      method: 'GET',
      headers: { authorization: options.headers.authorization },
      redirect: 'error',
      signal: options.signal,
    })
  }
}

// SDK responses allow arbitrary extra fields, including creator details and
// signed URLs. Only pass through the documented business fields we need.
function version(item) {
  const result = {}
  if (typeof item.version === 'string' && /^\d{1,12}\.\d{1,12}\.\d{1,12}$/.test(item.version))
    result.version = item.version
  for (const key of ['status', 'auditStatus']) {
    if (Number.isSafeInteger(item[key])) {
      result[key] = item[key]
      // For integer statuses the SDK always replaces this with a local label.
      result[key + 'Text'] = item[key + 'Text']
    }
  }
  return result
}

function app(item) {
  if (typeof item.appId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(item.appId)) throw Error()
  // A native project is not a binding. Return the documented title for
  // disambiguation without forwarding creator metadata or links.
  const title = item.appName
  const named =
    typeof title === 'string' &&
    title.trim() &&
    title.length <= 14 &&
    !/[\p{Cc}\p{Cf}<>]|:\/\/|^Bearer\s/iu.test(title)
  return { appId: item.appId, ...(named ? { appName: title } : {}), ...version(item) }
}

function project(native, data, input) {
  if (native === 'list')
    return { apps: data.apps.map(app), total: data.total, pageNum: data.pageNum, pageSize: data.pageSize }
  if (native === 'status') {
    if (data.appId !== input.appId) throw Error()
    return app(data)
  }
  if (native === 'history') {
    if (data.appId !== undefined && data.appId !== input.appId) throw Error()
    return { requestedAppId: input.appId, versions: data.versions.map(version) }
  }
  const codes = (items) =>
    items.filter(({ code }) => /^[a-zA-Z0-9_.-]{1,80}$/.test(code)).map(({ code }) => ({ code }))
  const configs = {}
  for (const key of ['canSetPaid', 'canSetReward'])
    if (['true', 'false'].includes(data.configs?.[key])) configs[key] = data.configs[key]
  // Preserve exact decimal strings. Missing limits must not become zero.
  for (const key of ['minPrice', 'maxPrice', 'rewardMessageMaxLength']) {
    const value = data.configs?.[key]
    const pattern = key === 'rewardMessageMaxLength' ? /^\d+$/ : /^\d+(?:\.\d+)?$/
    if (typeof value === 'string' && value.length <= 32 && pattern.test(value)) configs[key] = value
  }
  return {
    categories: codes(data.categories),
    authorizations: codes(data.authorizations),
    advancedAbilityOptions: data.advancedAbilityOptions && codes(data.advancedAbilityOptions),
    configs,
  }
}

async function run(entry, native, raw) {
  if (native !== 'auth status' && !Object.hasOwn(routes, native)) return { ok: false, code: 'RESTRICTED' }
  const input = JSON.parse(raw)
  const load = createRequire(entry)
  const { parseAuthFileConfig } = load('@skillbuilder/minitool-cli-config')
  let auth
  try {
    auth = credential(parseAuthFileConfig)
  } catch {
    return { ok: false, code: 'AUTH_REQUIRED' }
  }
  if (native === 'auth status')
    return { ok: true, data: { status: 'authenticated', method: auth.method, source: 'local_file' } }

  const { MiniToolHttpClient, MiniToolService } = load('@skillbuilder/minitool-core')
  const token = auth.method === 'device' ? auth.accessToken : auth.sessionToken
  const api = new MiniToolHttpClient(
    {
      getAccessToken: async () => {
        if (Date.parse(auth.expiresAt) <= Date.now()) throw Object.assign(Error(), { code: 'AUTH_REQUIRED' })
        return token
      },
    },
    { apiBaseUrl: origin, request: onlyRead(native, input, token) },
  )
  const service = new MiniToolService(api)
  const result = await service[routes[native][1]]({ ...input, source })
  const data = project(native, result, input)
  const serialized = JSON.stringify(data)
  if ([token, auth.refreshToken, auth.secretId].some((v) => v && serialized.includes(v))) throw Error()
  return { ok: true, data }
}

function print(value) {
  process.stdout.write(JSON.stringify(value) + '\n')
}

run(...process.argv.slice(2)).then(print, (error) => {
  const safe = ['AUTH_REQUIRED', 'API_REJECTED', 'INVALID_RESPONSE', 'REQUEST_FAILED']
  const code = safe.includes(error?.code) ? error.code : 'PROVIDER_FAILED'
  print({ ok: false, code })
})
