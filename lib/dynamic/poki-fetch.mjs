// Preloaded only in the pinned Poki child. Its ApiClient and OAuth refresh
// both use fetch. A 401 must never refresh or persist credentials here.
export function readOnlyFetch(request, routes) {
  return async (input, options = {}) => {
    const { origin, pathname, search } = new URL(input)
    const method = options.method ?? 'GET'
    const route = method + ' ' + origin + pathname
    if (!routes.includes(route) && !routes.includes(route + search))
      throw new Error('Poki network request disabled')
    return request(input, { ...options, redirect: 'manual' })
  }
}

if (process.env.LIGHTFOLD_POKI_ROUTES !== undefined)
  globalThis.fetch = readOnlyFetch(globalThis.fetch, JSON.parse(process.env.LIGHTFOLD_POKI_ROUTES))
