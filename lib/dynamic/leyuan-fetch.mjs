// Loaded in the pinned official child only. Never follow a redirect with a token,
// and never let an expired session turn a query into a credential refresh.
const post = globalThis.fetch
const paths = new Set([
  '/developer/open/ai/game/list',
  '/developer/game/properties/queryGameSdkSwitches',
  '/developer/game/share/material/list',
])
globalThis.fetch = async (input, options) => {
  const url = new URL(input)
  if (
    options?.method !== 'POST' ||
    url.origin !== 'https://developer-api.mgsapi.online' ||
    !paths.has(url.pathname) ||
    url.search ||
    url.hash
  )
    throw Error('Unsupported 233 request')
  return post(input, { ...options, redirect: 'error' })
}
