// The read surface is closed over built-in providers. Neither project files nor CLI input
// are module specifiers. Loading the catalog must never start a tool or read credentials.
const number = /^[1-9]\d{0,22}$/
const slug = /^[\w-]+$/
const providers = {
  taptap: {
    ids: { devId: number, appId: number },
    auth: 'taptap-cli',
    dryRun: true,
    actions: {
      ad: 'Ad configuration',
      switch: 'Package ad switch',
      versions: 'H5 versions (first 20)',
      sign: 'Sign-in activities (first 20)',
      news: 'Updates (first 20)',
      gallery: 'Gallery activities (first 20)',
      stats: 'Mini-game device series',
    },
    dated: ['stats'],
    load: () => import('./providers/taptap.mjs'),
  },
  bilibili: {
    ids: { toyId: number },
    auth: 'toy',
    actions: { stats: 'Toy traffic', videos: 'Linked videos' },
    dated: ['stats'],
    load: () => import('./providers/bilibili.mjs'),
  },
  douyin: {
    ids: { taskId: /^[\w-]{1,90}$/ },
    auth: 'douyin-interact-bridge-cli',
    actions: { status: 'Interactive feed task status' },
    load: () => import('./providers/douyin.mjs'),
  },
  wechat: {
    ids: { appId: /^wx[a-zA-Z0-9]{16}$/ },
    auth: 'LIGHTFOLD_WX_APP_ID + LIGHTFOLD_WX_TOKEN',
    actions: { ads: 'Daily impressions and revenue in CNY fen' },
    dated: ['ads'],
    load: () => import('./providers/wechat.mjs'),
  },
  toutiao: {
    ids: { appId: /^tt[a-zA-Z0-9]{8,40}$/ },
    auth: 'dymg',
    actions: { ads: 'Daily impressions and revenue in CNY fen', stats: 'Mini-game user behavior' },
    dated: ['ads', 'stats'],
    load: () => import('./providers/toutiao.mjs'),
  },
  poki: {
    ids: { teamId: slug, gameId: slug },
    auth: 'poki',
    dryRun: true,
    actions: { earnings: 'Earnings in platform units', plays: 'Gameplays' },
    dated: ['earnings', 'plays'],
    load: () => import('./providers/poki.mjs'),
  },
}

export function capabilities() {
  const channels = {}
  for (const [id, provider] of Object.entries(providers)) {
    channels[id] = {
      ids: Object.keys(provider.ids),
      auth: provider.auth,
      actions: Object.keys(provider.actions),
      dated: [...(provider.dated ?? [])],
      dryRun: !!provider.dryRun,
    }
  }
  return { version: 1, readOnly: true, channels, discovery: 'lightfold schema --callable --json' }
}

export function providerFor(channel, action) {
  if (
    typeof channel !== 'string' ||
    !Object.hasOwn(providers, channel) ||
    typeof action !== 'string' ||
    !Object.hasOwn(providers[channel].actions, action)
  )
    throw Object.assign(new Error('不支持该渠道或动作，请查看 lightfold native --json'), {
      code: 'UNSUPPORTED_ACTION',
    })
  return providers[channel]
}

export const flag = (name) => '--' + name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

export function schema(channel, action) {
  const provider = providerFor(channel, action)
  const ids = Object.keys(provider.ids)
  const properties = { root: { type: 'string', minLength: 1, description: 'Trusted project directory' } }
  for (const [name, pattern] of Object.entries(provider.ids))
    properties[name] = { type: 'string', pattern: pattern.source }
  if (provider.dated?.includes(action)) {
    properties.days = { type: 'integer', minimum: 1, maximum: 90, default: 7 }
    properties.end = {
      type: 'string',
      format: 'date',
      description: 'Inclusive, defaults to yesterday in UTC+8',
    }
  }
  if (provider.dryRun)
    properties.dryRun = {
      type: 'boolean',
      default: false,
      description: 'Invokes the official validation command',
    }
  return {
    name: channel + '.' + action,
    description: provider.actions[action],
    risk: 'read',
    auth: provider.auth,
    input: {
      type: 'object',
      properties,
      additionalProperties: false,
      oneOf: [
        { required: ids, not: { required: ['root'] } },
        { required: ['root'], not: { anyOf: ids.map((id) => ({ required: [id] })) } },
      ],
    },
    flags: Object.fromEntries(Object.keys(properties).map((k) => [k, flag(k)])),
  }
}
