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
    if (
      used ||
      expected !== route ||
      !/^(POST|PATCH|DELETE) https:\/\/devs-api\.poki\.io\/games\//.test(route)
    )
      throw new Error('Poki write disabled')
    used = true
    return request(input, { ...options, redirect: 'manual' })
  }
}

if (process.env.LIGHTFOLD_POKI_TARGET !== undefined)
  globalThis.fetch = orderedWriteFetch(globalThis.fetch, JSON.parse(process.env.LIGHTFOLD_POKI_TARGET))
else if (process.env.LIGHTFOLD_POKI_WRITE_ROUTE !== undefined)
  globalThis.fetch = singleWriteFetch(globalThis.fetch, process.env.LIGHTFOLD_POKI_WRITE_ROUTE)
else if (process.env.LIGHTFOLD_POKI_ROUTES !== undefined)
  globalThis.fetch = readOnlyFetch(globalThis.fetch, JSON.parse(process.env.LIGHTFOLD_POKI_ROUTES))

// The pinned CLI validates the game read and, for replacement, the active
// request and replacement version before DELETE. Never replay a failed step.
export function orderedWriteFetch(request, { gameId, versionId, requestId }) {
  const id = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
  if (
    ![gameId, versionId, ...(requestId === undefined ? [] : [requestId])].every(
      (v) => typeof v === 'string' && id.test(v),
    )
  )
    throw new Error('Poki target disabled')
  const game = 'https://devs-api.poki.io/games/' + gameId
  const playtests = game + '/playtest-requests'
  const steps = requestId
    ? ['GET ' + game, 'DELETE ' + playtests + '/' + requestId, 'POST ' + playtests]
    : ['GET ' + game, 'PATCH ' + game]
  let next = 0
  return async (input, options = {}) => {
    const index = next
    next = -1
    const method = options.method ?? 'GET'
    if (steps[index] !== method + ' ' + new URL(input).href) throw new Error('Poki step disabled')
    if (method === 'PATCH' || method === 'POST') {
      const { data } = JSON.parse(options.body)
      const attr = data?.attributes
      const tracks = attr?.tracks
      const valid =
        method === 'PATCH'
          ? data?.type === 'games' &&
            data.id === gameId &&
            Array.isArray(tracks) &&
            tracks.length === 1 &&
            tracks[0]?.track === 'public' &&
            tracks[0].weight === 100 &&
            tracks[0].version_id === versionId
          : data?.type === 'playtest_requests' && attr?.game_id === gameId && attr.version_id === versionId
      if (!valid) throw new Error('Poki target disabled')
    } else if (options.body != null) throw new Error('Poki payload disabled')
    const response = await request(input, { ...options, redirect: 'manual' })
    if (response.ok) next = index + 1
    return response
  }
}
