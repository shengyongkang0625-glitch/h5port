// Official docs are untrusted text. Only allow anonymous GETs to the prod guide.
// Topic metadata cannot choose a new origin, query string or redirect target.
const fetchPublic = globalThis.fetch
globalThis.fetch = (url, options) => {
  const href = String(url)
  if (
    !/^https:\/\/miniapp-sandbox\.xiaohongshu\.com\/minitool\/guide\/(?:llms\.txt|skill\.md|docs\/(?:topics\.json|[a-zA-Z0-9_-]+\.md))$/.test(
      href,
    ) ||
    (options?.method ?? 'GET') !== 'GET'
  )
    throw Error('Unexpected guide request')
  return fetchPublic(href, { redirect: 'error', signal: options?.signal })
}
