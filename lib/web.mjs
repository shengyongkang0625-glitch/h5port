import { setting } from './compat.mjs'
import { assert } from './core.mjs'

export function receiver(app) {
  let url
  try {
    url = new URL(app.receiver)
  } catch {
    throw Error('设置联运接收地址 receiver 和 LIGHTFOLD_UPLOAD_TOKEN')
  }
  assert(
    !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1')),
    '接收地址仅限 HTTPS 或本机回环地址',
  )
  assert(setting('UPLOAD_TOKEN')?.length >= 24, '收包令牌 LIGHTFOLD_UPLOAD_TOKEN 至少 24 字符')
  return url.toString().replace(/\/$/, '')
}
export async function sendWeb(p, a, key, mark) {
  const base = receiver(p.cfg.channels.web),
    sha = a.info.sha256
  mark()
  const r = await fetch(base + '/packages/' + p.cfg.id + '/' + p.cfg.version + '/' + sha, {
    method: 'PUT',
    redirect: 'error',
    body: a.zip,
    signal: AbortSignal.timeout(90000),
    headers: {
      'content-type': 'application/zip',
      authorization: 'Bearer ' + setting('UPLOAD_TOKEN'),
      'idempotency-key': key,
    },
  })
  assert(r.ok && (await r.json()).sha256 === sha, '联运接收端摘要未确认')
  return { step: '联运收包', sha256: sha }
}
export const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
}
