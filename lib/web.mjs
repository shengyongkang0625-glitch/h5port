import http from 'node:http'
import path from 'node:path'
import { once } from 'node:events'
import { timingSafeEqual } from 'node:crypto'
import { assert, hash, atomic, ver } from './core.mjs'
import { event, effective } from './store.mjs'
import { compile } from './build.mjs'

export function receiver(app) {
  let url
  try {
    url = new URL(app.receiver)
  } catch {
    throw Error('设置联运接收地址 receiver 和 H5PORT_UPLOAD_TOKEN')
  }
  assert(
    !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1')),
    '接收地址仅限 HTTPS 或本机回环地址',
  )
  assert(process.env.H5PORT_UPLOAD_TOKEN?.length >= 24, '收包令牌 H5PORT_UPLOAD_TOKEN 至少 24 字符')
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
      authorization: 'Bearer ' + process.env.H5PORT_UPLOAD_TOKEN,
      'idempotency-key': key,
    },
  })
  assert(r.ok && (await r.json()).sha256 === sha, '联运接收端摘要未确认')
  return { step: '联运收包', sha256: sha }
}
export async function body(req, max) {
  const parts = []
  let n = 0
  for await (const d of req) {
    n += d.length
    assert(n <= max, '请求过大')
    parts.push(d)
  }
  return Buffer.concat(parts)
}
export function application(route, local = true) {
  const srv = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    try {
      if (local) assert(req.headers.host === '127.0.0.1:' + srv.address().port, '仅供本地使用')
      const url = new URL(req.url, 'http://127.0.0.1')
      const result = await route(req, res, url)
      if (result === undefined) return res.writeHead(404).end()
      if (Buffer.isBuffer(result) || typeof result === 'string') res.end(result)
      else {
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify(result))
      }
    } catch {
      if (!res.headersSent) res.writeHead(400)
      res.end()
    }
  })
  srv.requestTimeout = 95000
  return srv
}
export async function start(srv, port) {
  srv.listen(port, '127.0.0.1')
  await once(srv, 'listening')
  return 'http://127.0.0.1:' + srv.address().port
}
export function depot(p) {
  const expected = Buffer.from('Bearer ' + process.env.H5PORT_UPLOAD_TOKEN)
  assert(process.env.H5PORT_UPLOAD_TOKEN?.length >= 24, '请设置至少 24 字符的 H5PORT_UPLOAD_TOKEN')
  return application(async (req, res, url) => {
    const token = Buffer.from(req.headers.authorization || '')
    assert(token.length === expected.length && timingSafeEqual(token, expected), '未授权')
    const [, kind, id, version, sha] = url.pathname.split('/')
    assert(
      req.method === 'PUT' &&
        kind === 'packages' &&
        id === p.cfg.id &&
        ver(version) &&
        /^[a-f0-9]{64}$/.test(sha),
      '无效包',
    )
    const data = await body(req, 240 * 1024 * 1024)
    assert(hash(data) === sha && data.readUInt32LE(0) === 0x04034b50, '校验失败')
    atomic(path.join(p.state, 'received', version, sha + '.zip'), data)
    return { sha256: sha }
  }, false)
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
export function player(p, db, source) {
  const preview = source === 'preview'
  const cache = new Map()
  return application(async (req, res, url) => {
    if (!preview) {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      if (req.method === 'OPTIONS') return ''
    }
    const route = url.pathname
    const prefix = preview ? '/preview' : ''
    if (route === prefix + '/events' && req.method === 'POST') {
      if (preview && req.headers.origin)
        assert(req.headers.origin === 'http://' + req.headers.host, '非法来源')
      const e = JSON.parse((await body(req, 4096)).toString())
      if (!preview) assert(['taptap', 'wechat', 'toutiao', 'web'].includes(e.channel), '不支持采集')
      return { accepted: event(db, p, source, e) }
    }
    if (req.method !== 'GET') return
    const config = prefix + '/config/' + p.cfg.id + '/'
    if (route.startsWith(config)) {
      const c = route.slice(config.length)
      assert(p.all.includes(c) && (preview || ['taptap', 'wechat', 'toutiao', 'web'].includes(c)), '未开放')
      return effective(db, c)
    }
    if (!preview) return
    const [, slot, c, ...parts] = decodeURIComponent(route).split('/')
    if (slot !== 'play' || !p.all.includes(c)) return
    const name = parts.join('/') || 'index.html'
    if (!cache.has(c) || name === 'index.html') {
      try{cache.set(c,compile(p,db,c,{preview:true}).files)}
      catch(e){
        cache.delete(c)
        res.statusCode=422
        res.setHeader('Content-Type','text/plain; charset=utf-8')
        return '无法打开本机试玩。'+e.message+'\n请运行 lightfold doctor --to '+c
      }
    }
    const data = cache.get(c).get(name)
    if (data === undefined) return
    res.setHeader('Content-Type', types[path.extname(name)] || 'application/octet-stream')
    return data
  }, preview)
}
