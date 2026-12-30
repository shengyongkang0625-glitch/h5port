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

// Mutations have no follow-up requests, query parameters or retry allowance.
export function singleWriteFetch(request, route) {
  let used = false
  return async (input, options = {}) => {
    const expected = options.method + ' ' + new URL(input).href
    if (used || expected !== route || !/^(POST|PATCH|DELETE) https:\/\/devs-api\.poki\.io\/games\//.test(route))
      throw new Error('Poki write disabled')
    used = true
    return request(input, { ...options, redirect: 'manual' })
  }
}

if (process.env.LIGHTFOLD_POKI_WRITE_ROUTE !== undefined)
  globalThis.fetch = singleWriteFetch(globalThis.fetch, process.env.LIGHTFOLD_POKI_WRITE_ROUTE)
else if (process.env.LIGHTFOLD_POKI_ROUTES !== undefined)
  globalThis.fetch = readOnlyFetch(globalThis.fetch, JSON.parse(process.env.LIGHTFOLD_POKI_ROUTES))
