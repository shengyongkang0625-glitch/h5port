import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { assert, atomic, home, local } from './core.mjs'
import { readBundle } from './import.mjs'
import { playMini } from './play-mini.mjs'
import { types } from './web.mjs'

const failed = (reason) => ({ status: 'failed', reason })
const blank = '未看到有效首屏，画面为空白或纯色。'
const blocked = '已拦截联网请求，请检查游戏是否依赖外部资源。'
const missing = '首屏资源缺失，请检查包内资源路径。'
const timedOut = '本机启动超时，请检查入口是否阻塞。'

async function bounded(task, ms, fallback) {
  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms)
  })
  try {
    return await Promise.race([task, timeout])
  } finally {
    clearTimeout(timer)
  }
}

// Verify the actual viewport too. A detached canvas or a single stray pixel
// cannot establish that the player saw a frame.
function hasDetail(image) {
  const { data } = PNG.sync.read(image)
  // Use a median so a single mark at the top-left cannot become the reference.
  const middle = Math.floor(data.length / 8) * 4
  const [r, g, b] = [0, 1, 2].map(
    (k) => [data[k], data[middle + k], data[data.length - 4 + k]].sort((a, b) => a - b)[1],
  )
  let count = 0
  for (let i = 0; i < data.length; i += 4) {
    const diff = Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b)
    if (diff > 24 && ++count >= 24) return true
  }
  return false
}

async function mini(p, db, channel, build, browser, viewport) {
  const { items } = await playMini(
    { root: home, targets: [channel], browser, fixedBuild: new Map([[channel, build]]) },
    db,
    viewport,
  )
  const [item] = items
  if (item.blocked.length) return failed(blocked)
  if (item.missing.length) return failed(missing)
  if (item.status !== 'launched')
    return failed(item.visible === false ? blank : '小游戏模拟启动异常，请检查入口脚本及宿主兼容性。')
  const file = path.resolve(home, item.path)
  const screenshot = path.relative(p.root, file)
  if (path.dirname(file) !== build.dir || !/^mini-end-[\da-f]{12}\.png$/.test(path.basename(file)))
    return failed('未取得本次模拟截图。')
  if (!hasDetail(fs.readFileSync(local(p.root, screenshot)))) return failed(blank)
  return { status: 'rendered', reason: '本机模拟宿主已绘制首屏，未验证玩法或真机表现。', screenshot }
}

function webFrame(channel) {
  if (window.H5Port?.channel !== channel) return 'bridge'
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    return (
      r.width &&
      r.height &&
      r.bottom > 0 &&
      r.right > 0 &&
      r.left < innerWidth &&
      r.top < innerHeight &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
  }
  if (document.body.innerText.trim() || [...document.querySelectorAll('img,video,svg')].some(visible))
    return 'content'
  // Do not mistake CSS around a blank or uniformly filled canvas for paint.
  const sample = document.createElement('canvas')
  sample.width = sample.height = 128
  const ctx = sample.getContext('2d')
  for (const canvas of document.querySelectorAll('canvas')) {
    if (!canvas.width || !canvas.height || !visible(canvas)) continue
    // A WebGL drawing buffer may already be discarded at composition time.
    // Check the composited screenshot below in that case.
    if (!canvas.getContext('2d')) return 'content'
    ctx.clearRect(0, 0, 128, 128)
    ctx.drawImage(canvas, 0, 0, 128, 128)
    const pixels = new Uint32Array(ctx.getImageData(0, 0, 128, 128).data.buffer)
    if (pixels.some((v) => v !== pixels[0])) return 'content'
  }
  return 'blank'
}

// Like smoke, serve the archive from memory and check the injected bridge.
// Do not call smoke directly: it rebuilds and loads project-local Node code.
async function web(p, channel, build, browser, viewport, startup) {
  const files = readBundle(build.zip)
  const origin = 'http://127.0.0.1:12189'
  const ctx = await browser.newContext({
    viewport,
    hasTouch: true,
    isMobile: true,
    // Match the mobile browser profile of the simulated hosts. Chromium's
    // isMobile switch alone leaves the desktop user agent in place.
    userAgent:
      'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  })
  let error
  await ctx.routeWebSocket(/.*/, (ws) => {
    error = blocked
    return ws.close()
  })
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) {
      error = blocked
      return route.abort()
    }
    let name
    try {
      name = decodeURIComponent(url.pathname.slice(1)) || 'index.html'
    } catch {
      error = missing
      return route.abort()
    }
    if (!files.has(name)) {
      if (name !== 'favicon.ico') error = missing
      return route.fulfill({ status: 404 })
    }
    return route.fulfill({
      body: files.get(name),
      contentType: types[path.extname(name).toLowerCase()] || 'application/octet-stream',
    })
  })
  const page = await ctx.newPage()
  page.on('pageerror', () => {
    error ??= '网页脚本异常，请检查入口和依赖。'
  })
  await page.goto(origin + '/index.html')
  if (build.info.lobby) await page.locator('#enter').click()
  await page.waitForTimeout(startup)
  const frame = await page.evaluate(webFrame, channel)
  // Warn when a large canvas extends beyond the visible rectangle even
  // when the page around it is painted. Preserve its input coordinates.
  const clipped = await page.evaluate(() => {
    const w = window.visualViewport?.width ?? innerWidth,
      h = window.visualViewport?.height ?? innerHeight
    return Array.from(document.querySelectorAll('canvas')).some((canvas) => {
      const r = canvas.getBoundingClientRect()
      if (
        r.width * r.height < w * h * 0.18 ||
        !canvas.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        return false
      const area =
        Math.max(0, Math.min(w, r.right) - Math.max(0, r.left)) *
        Math.max(0, Math.min(h, r.bottom) - Math.max(0, r.top))
      return area > 0 && area < r.width * r.height * 0.94
    })
  })
  const image = await page.screenshot()
  if (error) return failed(error)
  if (frame === 'bridge') return failed('未检测到对应的渠道桥接。')
  if (frame !== 'content' || !hasDetail(image)) return failed(blank)
  const screenshot = path.relative(p.root, path.join(build.dir, 'start.png'))
  atomic(local(p.root, screenshot), image)
  return {
    status: 'rendered',
    reason: '本机浏览器已绘制首屏，未验证玩法或真机表现。',
    screenshot,
    ...(clipped ? { notice: '部分画布超出首屏，请检查按钮是否可见、页面能否滚动和横竖屏方向。' } : {}),
  }
}

function startupDelay(build) {
  if (['cocos', 'creator3'].includes(build.info.conversion?.renderer)) return 5500
  for (const file of build.files.keys()) {
    if (/^cocos-js\/|(?:^|\/)cocos2d-js(?:-min)?(?:\.[\da-f]+)?\.js$/i.test(file)) return 5500
  }
  return 1200
}

async function check(p, db, channel, build, chrome, startup) {
  let context
  const browser = {
    async newContext(options) {
      context = await chrome.newContext({
        ...options,
        offline: true,
        serviceWorkers: 'block',
        acceptDownloads: false,
      })
      context.setDefaultTimeout(6000)
      return context
    },
  }
  const viewport =
    p.cfg.orientation === 'landscape' ? { width: 844, height: 390 } : { width: 390, height: 844 }
  try {
    local(p.root, path.relative(p.root, build.dir))
    startup ??= startupDelay(build)
    const run = ['wechat', 'toutiao'].includes(channel)
      ? mini(p, db, channel, build, browser, { ...viewport, startup })
      : web(p, channel, build, browser, viewport, startup)
    // Playwright's action timeout does not cover a stuck page.evaluate().
    return await bounded(run, startup + 8000, failed(timedOut))
  } catch (e) {
    return failed(e.name === 'TimeoutError' ? timedOut : '无法完成本机启动，请检查入口和依赖。')
  } finally {
    if (context)
      await bounded(
        context.close().catch(() => {}),
        1000,
      )
  }
}

export async function launchLocalChrome() {
  const { chromium } = await import('playwright-core')
  return chromium.launch({
    channel: 'chrome',
    headless: true,
    chromiumSandbox: true,
    timeout: 8000,
    env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
    ignoreDefaultArgs: ['--disable-popup-blocking', '--enable-unsafe-swiftshader'],
    args: [
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND',
      '--proxy-server=http://127.0.0.1:0',
      '--proxy-bypass-list=<-loopback>',
      '--disable-quic',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    ],
  })
}

export async function verifyStart(p, db, builds, { startup } = {}) {
  const results = {}
  if (!builds.size) return results
  assert(
    startup === undefined || (Number.isInteger(startup) && startup >= 500 && startup <= 15000),
    '首屏等待时间需为 500 到 15000 毫秒的整数',
  )
  let chrome
  try {
    chrome = await launchLocalChrome()
  } catch {
    for (const channel of builds.keys())
      results[channel] = { status: 'unverified', reason: '本机 Chrome 无法启动，已保留游戏包。' }
    return results
  }
  try {
    // Two independent contexts at a time keep four 15s waits below a minute.
    const list = [...builds]
    for (let i = 0; i < list.length; i += 2) {
      const batch = list.slice(i, i + 2)
      const rows = await Promise.all(batch.map(([c, a]) => check(p, db, c, a, chrome, startup)))
      for (const [j, [channel]] of batch.entries()) results[channel] = rows[j]
    }
    return results
  } finally {
    await bounded(
      chrome.close().catch(() => {}),
      2000,
    )
  }
}
