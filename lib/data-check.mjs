import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { archive, atomic, channels, json, local } from './core.mjs'
import { compile } from './build.mjs'
import { event, effective, tx } from './store.mjs'
import { readBundle } from './import.mjs'
import { playMini } from './play-mini.mjs'
import { launchLocalChrome } from './easy-verify.mjs'
import { types } from './web.mjs'

const supported = (c) => ['wechat', 'toutiao', 'taptap', 'web'].includes(c)
function results(p, run) {
  const items = p.targets.map((channel) =>
    supported(channel)
      ? { channel, ...run(channel) }
      : {
          channel,
          ok: false,
          skipped: true,
          message:
            channel === 'bilibili' ? 'B 站 Toy 不接入自有采集，已跳过。' : '此渠道不接入自有采集，已跳过。',
        },
  )
  return { ok: items.some((i) => i.ok) && items.every((i) => i.ok || i.skipped), items }
}

// A public, credential-free gateway base. Allow a reverse-proxy prefix as in operations.md.
// Never include a supplied URL or a URL parser's exception in diagnostics.
function validBase(value) {
  if (
    typeof value !== 'string' ||
    value.length > 512 ||
    !/^https:\/\/[a-z0-9.-]+(?::[1-9]\d{0,4})?(?:\/[a-z0-9_-]{1,48})*$/i.test(value) ||
    /\/(?:events|config)(?:\/|$)/i.test(value)
  )
    return false
  const url = URL.parse(value)
  if (!url || url.hostname.length > 253) return false
  const labels = url.hostname.split('.')
  return (
    labels.length >= 2 &&
    /^[a-z]{2,63}$/.test(labels.at(-1)) &&
    labels.every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) &&
    !/(^|\.)(localhost|local|lan|internal|home|arpa|onion|invalid)$/.test(url.hostname)
  )
}

export function setEndpoint(p, { endpoint, replace = false } = {}) {
  const targets = p.targets.filter(supported)
  const fail = (message) => results(p, () => ({ ok: false, message }))
  if (endpoint !== 'off' && !validBase(endpoint))
    return fail(
      '请填自有 HTTPS 网关根地址，可带简单路径前缀。禁止凭据、查询、片段、IP 和末尾斜线。清除请填 off。',
    )
  if (!targets.length) return results(p)
  const next = structuredClone(p.cfg)
  const changed = new Set()
  for (const c of targets) {
    const app = next.channels[c]
    if (!app || Array.isArray(app)) return fail('渠道配置无效，未修改。')
    if (endpoint === 'off') {
      if (Object.hasOwn(app, 'endpoint')) changed.add(c)
      delete app.endpoint
    } else if (app.endpoint !== endpoint) {
      if (app.endpoint && replace !== true)
        return fail('已有不同采集地址，确认替换请加 --replace。未修改任何渠道。')
      changed.add(c)
      app.endpoint = endpoint
    }
  }
  try {
    const file = local(p.root, 'h5port.json')
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || stat.nlink !== 1 || JSON.stringify(json(file)) !== JSON.stringify(p.cfg))
      return fail('项目配置已变化或不是独立普通文件，请重新检查。未修改。')
    if (changed.size) {
      atomic(file, JSON.stringify(next, null, 2) + '\n')
      p.cfg = next
    }
  } catch {
    return fail('无法安全读写项目配置，请检查文件或权限。')
  }
  return results(p, (c) => ({
    ok: true,
    configured: endpoint !== 'off',
    changed: changed.has(c),
    message:
      (endpoint === 'off' ? '后续构建关闭自有采集。' : '后续构建使用自有网关。') +
      '仅本机配置，未联网验证，已发布的包不受影响。',
  }))
}

const origin = 'https://h5port-check.invalid'

// Only accept actual requests from the diagnostic build. Do not infer sessions from
// screenshots, errors from blocked URLs, or gameplay from taps. Persist no raw IDs.
function collector(p, db, channel) {
  const endpoint = origin + '/' + randomUUID()
  const config = effective(db, channel)
  const events = new Map()
  const item = {
    ok: false,
    configured: !!p.cfg.channels[channel].endpoint,
    transport: false,
    complete: false,
    counts: { session_start: 0, game_start: 0, game_finish: 0, game_error: 0, lobby_enter: 0 },
    blocked: 0,
    errors: 0,
    rows: 0,
    source: 'preview',
    onlineVerified: false,
  }
  let configRead = false
  function receive(url, method, body) {
    if (method === 'GET' && url === endpoint + '/config/' + p.cfg.id + '/' + channel) {
      configRead = true
      return config
    }
    if (method !== 'POST' || url !== endpoint + '/events') {
      item.blocked++
      return null
    }
    try {
      if (typeof body !== 'string' || body.length > 4096) throw Error()
      const e = JSON.parse(body)
      if (typeof e?.name !== 'string' || !Object.hasOwn(item.counts, e.name)) return { accepted: 0 }
      if (
        e.game !== p.cfg.id ||
        e.channel !== channel ||
        e.version !== p.cfg.version ||
        ![e.id, e.sid, e.uid].every((s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(s)) ||
        events.size >= 512
      )
        throw Error()
      if (events.has(e.id)) return { accepted: 0 }
      events.set(e.id, e)
      return { accepted: 1 }
    } catch {
      item.errors++
      return null
    }
  }
  function finish() {
    const sessions = new Map(),
      devices = new Map(),
      started = new Set()
    function anonymous(map, key) {
      if (!map.has(key)) map.set(key, randomUUID())
      return map.get(key)
    }
    item.rows = tx(db, () => {
      let n = 0
      for (const e of events.values()) {
        n += event(db, p, 'preview', {
          game: e.game,
          channel,
          version: e.version,
          name: e.name,
          id: randomUUID(),
          sid: anonymous(sessions, e.sid),
          uid: anonymous(devices, e.uid),
        })
        item.counts[e.name]++
        if (e.name === 'game_start') started.add(e.sid)
        if (e.name === 'game_finish' && started.has(e.sid)) item.complete = true
      }
      return n
    })
    const counts = item.counts
    item.transport = configRead && counts.session_start > 0
    item.ok = item.transport && !item.errors && !item.blocked && !counts.game_error
    item.message = [
      item.transport
        ? '本机模拟已收到 SDK 发出的启动事件和配置请求。'
        : '本机模拟未收到完整的 SDK 启动事件和配置请求。',
      '游戏上报开局 ' +
        counts.game_start +
        '、结束 ' +
        counts.game_finish +
        '、异常 ' +
        counts.game_error +
        '。',
      item.complete ? '同一会话已观察到开局和结束。' : '本次启动未观察到同一会话的完整开局和结束。',
      item.errors ? '本机运行或传输异常。' : '',
      item.blocked ? '已阻断外部请求。' : '',
      '仅写预览，未验证外网、真机或线上入库。',
    ].join('')
    return item
  }
  return { item, endpoint, receive, finish }
}

// Installed only in the simulator's in-memory archive. The SDK still invokes
// wx.request / tt.request. This adapter has no network fallback.
function localRequest(host, endpoint, receive) {
  host.request = (o) => {
    const local = typeof o.url === 'string' && o.url.startsWith(endpoint + '/')
    receive(local ? o.url : '', o.method, local && o.data ? JSON.stringify(o.data) : '').then(
      (data) => {
        if (data) o.success?.({ statusCode: 200, data })
        else o.fail?.({ errMsg: 'offline' })
        o.complete?.()
      },
      () => o.fail?.({ errMsg: 'offline' }),
    )
    return { abort() {} }
  }
}

async function mini(p, db, channel, build, ctx, viewport, startup, probe) {
  const bridge = '__hp' + randomUUID().replaceAll('-', '')
  await ctx.exposeFunction(bridge, probe.receive)
  const boot =
    '(' +
    localRequest +
    ')(' +
    channels[channel].host +
    ',' +
    JSON.stringify(probe.endpoint) +
    ',' +
    bridge +
    ');\n'
  const files = new Map(build.files)
  files.set('game.js', boot + files.get('game.js').toString())
  const dir = fs.mkdtempSync(path.join(p.state, 'data-check-'))
  try {
    const fixedBuild = new Map([[channel, { dir, zip: archive(files), info: build.info }]])
    const browser = { newContext: async () => ctx }
    // Enter only our generated lounge. This is not counted as game_start.
    const { width, height } = viewport
    const taps = build.info.conversion?.lobby
      ? [[width / 2, Math.round(Math.min(height * 0.46, height - 188) + 24), startup]]
      : []
    const {
      items: [run],
    } = await playMini({ root: p.root, targets: [channel], browser, fixedBuild }, db, {
      ...viewport,
      startup,
      taps,
    })
    probe.item.blocked += run.blocked.length
    probe.item.errors += run.errors.length + run.missing.length
    if (!run.eventCounts || (taps.length && !run.inputs)) probe.item.errors++
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

async function web(build, ctx, startup, probe) {
  const files = readBundle(build.zip)
  await ctx.routeWebSocket(/.*/, (ws) => {
    probe.item.blocked++
    return ws.close()
  })
  await ctx.route('**/*', (route) => {
    const req = route.request(),
      url = new URL(req.url())
    if (url.href.startsWith(probe.endpoint + '/')) {
      const data = probe.receive(url.href, req.method(), req.postData())
      return data ? route.fulfill({ json: data }) : route.abort()
    }
    if (url.origin !== origin || req.method() !== 'GET') {
      probe.item.blocked++
      return route.abort()
    }
    let key
    try {
      key = decodeURIComponent(url.pathname.slice(1)) || 'index.html'
    } catch {}
    if (!files.has(key)) {
      if (key !== 'favicon.ico') probe.item.errors++
      return route.fulfill({ status: 404 })
    }
    return route.fulfill({
      contentType: types[path.extname(key).toLowerCase()] || 'application/octet-stream',
      body: files.get(key),
    })
  })
  const page = await ctx.newPage()
  page.on('pageerror', () => probe.item.errors++)
  await page.goto(origin + '/index.html')
  if (build.info.lobby) await page.locator('#enter').click()
  await page.waitForTimeout(startup)
}

async function inspect(p, db, channel, browser, startup) {
  const probe = collector(p, db, channel)
  const cfg = structuredClone(p.cfg)
  cfg.channels[channel].endpoint = probe.endpoint
  const build = compile({ ...p, cfg }, db, channel)
  const viewport = cfg.orientation === 'landscape' ? { width: 844, height: 390 } : { width: 390, height: 844 }
  const ctx = await browser.newContext({
    viewport,
    offline: true,
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
    acceptDownloads: false,
  })
  ctx.setDefaultTimeout(6000)
  let timer
  try {
    const run =
      channels[channel].format === 'mini'
        ? mini(p, db, channel, build, ctx, viewport, startup, probe)
        : web(build, ctx, startup, probe)
    await Promise.race([
      run,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error()), startup * 2 + 9000)
      }),
    ])
  } catch {
    probe.item.errors++
  } finally {
    clearTimeout(timer)
    await ctx.close().catch(() => {})
  }
  return probe.finish()
}

export async function checkData(p, db, { startup = 1200 } = {}) {
  const fail = (message) => results(p, () => ({ ok: false, message }))
  if (!Number.isInteger(startup) || startup < 500 || startup > 15000)
    return fail('启动等待时间需为 500 到 15000 毫秒的整数。')
  if (!p.targets.some(supported)) return results(p)
  let browser
  try {
    browser = await launchLocalChrome()
  } catch {
    return fail('本机 Chrome 无法启动，未验证数据采集。')
  }
  const checks = new Map()
  try {
    for (const c of p.targets.filter(supported)) {
      try {
        checks.set(c, await inspect(p, db, c, browser, startup))
      } catch {
        checks.set(c, {
          ok: false,
          message: '本机检查失败，请检查本次构建、模拟环境和预览库。未验证线上采集。',
        })
      }
    }
  } finally {
    await browser.close().catch(() => {})
  }
  return results(p, (c) => checks.get(c))
}
