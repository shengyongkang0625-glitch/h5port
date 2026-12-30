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

if (process.env.LIGHTFOLD_POKI_TRANSFER !== undefined)
  globalThis.fetch = transferFetch(globalThis.fetch, JSON.parse(process.env.LIGHTFOLD_POKI_TRANSFER))
else if (process.env.LIGHTFOLD_POKI_TARGET !== undefined)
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

// The signed URL exists only in this child. Bind it to the response of the
// exact scoped request and never forward the developer token to storage.
export function transferFetch(request, { first, inspector, video, limit, size }) {
  let next = first
  return async (input, opts = {}) => {
    const method = opts.method ?? 'GET'
    const expected = next
    next = null
    if (!expected || method + ' ' + new URL(input).href !== expected) throw Error('Unexpected transfer')
    const external = expected !== first
    if (external || inspector) {
      const allowed = ['accept', 'user-agent', 'content-type']
      for (const k of new Headers(opts.headers).keys()) if (!allowed.includes(k)) throw Error('Unexpected header')
    }
    if (external && (video ? opts.body?.size !== size : opts.body != null)) throw Error('Unexpected body')
    const res = await request(input, { ...opts, redirect: 'error' })
    if (!res.ok || res.redirected || inspector) return res
    if (!external) {
      const ticket = await res.clone().json()
      const url = new URL(video ? ticket.upload_url : ticket.location)
      if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
          !/^(?:[a-z0-9-]+\.)*(?:poki\.io|poki\.com|poki\.dev|storage\.googleapis\.com)$/.test(url.hostname))
        throw Error('Unexpected storage origin')
      const target = (video ? 'PUT ' : 'GET ') + url.href
      if (target === first) throw Error('Unexpected storage origin')
      next = target
      return res
    }
    if (video) return res
    let received = 0
    const bounded = res.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        received += chunk.length
        if (received > limit) throw Error('Transfer too large')
        controller.enqueue(chunk)
      },
    }))
    return new Response(bounded, { status: res.status, headers: res.headers })
  }
}
