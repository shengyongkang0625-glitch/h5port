// Runs in the isolated CLI process. minidev starts polling without awaiting
// the POST. A previous successful package must never mask a failed request.
export function experienceGate(appId, version) {
  const deny = () => {
    throw Error('blocked')
  }
  let state = 'ready',
    polls = 0,
    query
  function start(options) {
    if (options?.host !== 'ideservice.alipay.com' || options.port) deny()
    if (state === 'ready' && options.method === 'POST' && options.path === '/cli/miniapp/setExp.json') {
      state = 'posting'
      return
    }
    if (state !== 'accepted' || options.method !== 'GET' || !query || options.path !== query || ++polls > 8)
      deny()
    state = 'polling'
  }
  function body(type, payload) {
    const boundary = /^multipart\/form-data; boundary=([-a-zA-Z0-9]{16,80})$/.exec(type)?.[1]
    const toolId = /name="toolId"\r\n\r\n([a-zA-Z0-9_.:-]{1,128})\r\n/.exec(payload)?.[1]
    if (state !== 'posting' || !boundary || !toolId || query) deny()
    const fields = {
      appId,
      clientId: 'com.alipay.alipaywallet',
      clientType: 'alipay',
      version,
      toolId,
      toolType: 'CLI',
    }
    const expected =
      Object.entries(fields)
        .map(
          ([key, val]) =>
            '--' + boundary + '\r\nContent-Disposition: form-data; name="' + key + '"\r\n\r\n' + val + '\r\n',
        )
        .join('') +
      '--' +
      boundary +
      '--\r\n'
    if (expected !== payload) deny()
    query = '/cli/miniapp/setExpQuery.json?' + new URLSearchParams(fields)
  }
  function accept(status, raw) {
    const result = JSON.parse(raw)
    if (
      status !== 200 ||
      result?.stat !== 'ok' ||
      result.error ||
      result.success === false ||
      result.data?.success === false ||
      result.data?.error ||
      (result.data?.appId !== undefined && result.data.appId !== appId)
    )
      deny()
    if (state === 'posting' && query) state = 'accepted'
    else if (state === 'polling' && result.data?.packageStatus === 'packaging') state = 'accepted'
    else if (
      state === 'polling' &&
      result.data?.packageStatus === 'success' &&
      result.data.expPackageVersion === version
    )
      state = 'done'
    else deny()
  }
  function intercept(req) {
    req.setHeader('Accept-Encoding', 'identity')
    let pending = Buffer.alloc(0)
    const end = req.end
    req.flushHeaders = deny
    req.write = (chunk) => {
      if (state !== 'posting' || !Buffer.isBuffer(chunk) || pending.length + chunk.length > 4096) deny()
      pending = Buffer.concat([pending, chunk])
      return true
    }
    req.end = (chunk) => {
      if (chunk !== undefined) deny()
      req.setHeader('Accept-Encoding', 'identity')
      if (state === 'posting') {
        if (Number(req.getHeader('content-length')) !== pending.length) deny()
        body(req.getHeader('content-type'), pending.toString())
        return end.call(req, pending)
      }
      return end.call(req)
    }
    req.prependOnceListener('response', (res) => {
      const chunks = []
      let size = 0
      res.on('data', (chunk) => {
        if ((size += chunk.length) > 1024 ** 2) deny()
        chunks.push(chunk)
      })
      res.once('end', () => {
        try {
          accept(res.statusCode, Buffer.concat(chunks).toString())
        } catch {
          // A thrown listener error can leave minidev's pending poll alive.
          process.exit(1)
        }
      })
    })
    return req
  }
  return { start, body, accept, intercept, done: () => state === 'done' }
}
