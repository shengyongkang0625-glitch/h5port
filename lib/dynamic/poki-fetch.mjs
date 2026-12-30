// Preloaded only in the pinned Poki child. Its ApiClient and OAuth refresh
// both use fetch. A 401 must never refresh or persist credentials here.
export function readOnlyFetch(request, routes) {
  return async (input, options = {}) => {
    const { origin, pathname } = new URL(input)
    const method = options.method ?? 'GET'
    if (!routes.includes(method + ' ' + origin + pathname)) throw new Error('Poki network request disabled')
    return request(input, { ...options, redirect: 'manual' })
  }
}

if (process.env.LIGHTFOLD_POKI_ROUTES !== undefined)
  globalThis.fetch = readOnlyFetch(globalThis.fetch, JSON.parse(process.env.LIGHTFOLD_POKI_ROUTES))
