import { chromium } from 'playwright-core'
import path from 'node:path'
import { build } from './build.mjs'
import { assert, atomic, channels, hash, json, local } from './core.mjs'
import { readBundle } from './import.mjs'
import { types } from './web.mjs'

export function validateRoute(r) {
  if (r && Array.isArray(r.steps) && !r.taps) r.taps = []
  if (r?.expect)
    assert(
      typeof r.expect === 'object' &&
        ['text', 'selector', 'hidden', 'canvasText'].some(
          (k) => typeof r.expect[k] === 'string' && r.expect[k].trim(),
        ) &&
        Object.entries(r.expect).every(
          ([k, v]) =>
            ['text', 'selector', 'hidden', 'canvasText'].includes(k) &&
            typeof v === 'string' &&
            v.trim() &&
            v.length < 300,
        ),
      'expect 支持 text、selector、hidden、canvasText',
    )

  const valid = (n, min, max) => Number.isInteger(n) && n >= min && n <= max
  assert(
    r &&
      valid(r.width, 240, 2560) &&
      valid(r.height, 240, 2560) &&
      Array.isArray(r.taps) &&
      r.taps.length <= 120,
    '试玩路线需要宽高和 taps 数组，最多 120 次点击',
  )
  for (const a of r.taps)
    assert(
      Array.isArray(a) &&
        valid(a[0], 0, r.width - 1) &&
        valid(a[1], 0, r.height - 1) &&
        valid(a[2], 0, 10000),
      '每次点按请填 [x,y,等待毫秒]，坐标不能越出屏幕',
    )
  if (r.steps) {
    assert(
      Array.isArray(r.steps) && r.steps.length <= 120 && !r.taps.length,
      '请使用 steps 或 taps 其中一种',
    )
    const point = (a) =>
      Array.isArray(a) && a.length === 2 && valid(a[0], 0, r.width - 1) && valid(a[1], 0, r.height - 1)
    for (const step of r.steps) {
      assert(
        step &&
          typeof step === 'object' &&
          Object.keys(step).every((k) =>
            ['tap', 'drag', 'hold', 'key', 'click', 'duration', 'wait'].includes(k),
          ),
        '动作字段无效',
      )
      assert(
        Object.keys(step).filter((k) => ['tap', 'drag', 'hold', 'key', 'click'].includes(k)).length === 1 &&
          valid(step.wait ?? 250, 0, 10000) &&
          valid(step.duration ?? 500, 0, 10000),
        '每步只支持一种动作和 0~10000 毫秒等待',
      )
      assert(
        step.tap
          ? point(step.tap)
          : step.hold
            ? point(step.hold)
            : step.drag
              ? step.drag.length === 2 && step.drag.every(point)
              : typeof (step.key || step.click) === 'string' && (step.key || step.click).trim().length > 0,
        '请核对按键、选择器及坐标',
      )
    }
  }
  if (r.save)
    assert(
      typeof r.save.key === 'string' &&
        typeof r.save.field === 'string' &&
        r.save.field &&
        Object.hasOwn(r.save, 'equals'),
      '请核对存档 key、field 和 equals',
    )
  return r
}
export async function smoke(p, db, journey) {
  const list = p.targets.filter((c) => channels[c].format === 'h5')
  assert(list.length, 'smoke 适用于 H5 实际产物，小游戏需在对应宿主测试')
  const r = validateRoute(journey ? json(local(p.root, journey)) : { width: 390, height: 844, taps: [] })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const results = []
    const origin = 'http://127.0.0.1:12189'
    for (const c of list) {
      let context, info
      const blocked = new Set(),
        missing = new Set(),
        errors = []
      const result = { channel: c, status: 'failed', warnings: [] }
      try {
        const a = build(p, db, c)
        info = a.info
        result.sha256 = info.sha256
        const files = readBundle(a.zip)
        context = await browser.newContext({
          viewport: { width: r.width, height: r.height },
          hasTouch: true,
          isMobile: r.mouse !== true,
          serviceWorkers: 'block',
          acceptDownloads: false,
        })
        assert(context.routeWebSocket, '请使用支持 routeWebSocket 的 playwright-core 版本')
        await context.routeWebSocket(/.*/, (ws) => ws.close())
        await context.route('**/*', (request) => {
          const url = new URL(request.request().url())
          if (url.origin !== origin) {
            blocked.add(url.hostname)
            return request.abort()
          }
          const name = decodeURIComponent(url.pathname).slice(1) || 'index.html'
          if (!files.has(name)) {
            if (name !== 'favicon.ico') missing.add(name.slice(0, 100))
            return request.fulfill({ status: 404 })
          }
          return request.fulfill({
            status: 200,
            body: files.get(name),
            contentType: types[path.extname(name).toLowerCase()] || 'application/octet-stream',
          })
        })
        const page = await context.newPage()
        page.on('pageerror', (e) => {
          if (errors.length >= 5) return
          const location = (e.stack || '').split(origin + '/')[1]?.match(/^[\w./-]+:\d+:\d+/)?.[0] || ''
          const property = e.message.match(/\(reading '([a-z0-9_$]{1,48})'\)/i)?.[1]
          errors.push([e.name, property ? '读取 ' + property : '', location].filter(Boolean).join(' · '))
        })
        await page.addInitScript((legacy) => {
          window.__lightfoldLabels = []
          const draw = CanvasRenderingContext2D.prototype.fillText
          CanvasRenderingContext2D.prototype.fillText = function (...args) {
            const ret = draw.apply(this, args)
            if (window.__lightfoldLabels.length >= 500) window.__lightfoldLabels.splice(0, 200)
            window.__lightfoldLabels.push(String(args[0]))
            return ret
          }
          if (legacy) delete CanvasRenderingContext2D.prototype.roundRect
          window.__lightfoldAudioStarted = false
          const start = AudioBufferSourceNode.prototype.start
          AudioBufferSourceNode.prototype.start = function (...args) {
            const result = start.apply(this, args)
            if (this.buffer?.duration > 1) window.__lightfoldAudioStarted = true
            return result
          }
          const play = HTMLMediaElement.prototype.play
          HTMLMediaElement.prototype.play = function (...args) {
            this.addEventListener(
              'playing',
              () => {
                window.__lightfoldAudioStarted = true
              },
              { once: true },
            )
            return play.apply(this, args)
          }
        }, !!r.withoutRoundRect)
        await page.goto(origin + '/index.html', { timeout: 15000 })
        if (info.lobby) await page.locator('#enter').click({ timeout: 5000 })
        await page.waitForTimeout(1100)
        const layout = await page.evaluate(() => ({
          scale: window.visualViewport?.scale || 1,
          width: window.innerWidth,
          height: window.innerHeight,
        }))
        result.layout = layout
        const coord = ([x, y]) => [x / layout.scale, y / layout.scale]
        const initial = await page.evaluate(
          ({ text, selector }) => ({
            text: text ? document.body.innerText.includes(text) : false,
            selector: selector ? !!document.querySelector(selector)?.getClientRects().length : false,
          }),
          r.expect || {},
        )
        if (r.expect?.hidden) initial.present = await page.locator(r.expect.hidden).first().isVisible()
        if (r.expect?.canvasText)
          initial.drawn = await page.evaluate(
            (s) => window.__lightfoldLabels.some((v) => v.includes(s)),
            r.expect.canvasText,
          )
        const beforeFile = path.join(a.dir, 'before-' + hash(JSON.stringify(r)).slice(0, 12) + '.png')
        atomic(beforeFile, await page.screenshot())
        result.before = path.relative(p.root, beforeFile)
        await page.evaluate(() => {
          window.__lightfoldLabels = []
        })
        const before = hash(await page.screenshot())
        for (const [x, y, ms] of r.taps) {
          if (r.mouse) await page.mouse.click(x, y)
          else await page.touchscreen.tap(x, y)
          await page.waitForTimeout(ms)
        }
        for (const step of r.steps || []) {
          if (step.tap) {
            if (r.mouse) await page.mouse.click(...coord(step.tap))
            else await page.touchscreen.tap(...coord(step.tap))
          }
          if (step.click) await page.locator(step.click).click({ timeout: 3000 })
          if (step.key) await page.keyboard.press(step.key, { delay: step.duration ?? 60 })
          if (step.drag || step.hold) {
            const [a, b] = (step.drag || [step.hold, step.hold]).map(coord)
            const n = step.drag ? 16 : 1,
              duration = step.duration ?? 500
            if (r.mouse) {
              await page.mouse.move(...a)
              await page.mouse.down()
            }
            const cdp = r.mouse ? null : await context.newCDPSession(page)
            const touch = (type, x, y) =>
              cdp.send('Input.dispatchTouchEvent', {
                type,
                touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
              })
            if (cdp) await touch('touchStart', ...a)
            for (let i = 1; i <= n; i++) {
              await page.waitForTimeout(duration / n)
              if (!step.drag) continue
              const pt = a.map((v, j) => v + ((b[j] - v) * i) / n)
              if (cdp) await touch('touchMove', ...pt)
              else await page.mouse.move(...pt)
            }
            if (cdp) {
              await touch('touchEnd')
              await cdp.detach()
            } else await page.mouse.up()
          }
          await page.waitForTimeout(step.wait ?? 250)
        }
        const pixels = await page.screenshot()
        const shot = path.join(a.dir, 'smoke-' + hash(JSON.stringify(r)).slice(0, 12) + '.png')
        atomic(shot, pixels)
        Object.assign(result, {
          path: path.relative(p.root, shot),
          taps: r.taps.length,
          steps: r.steps?.length || 0,
          changed: hash(pixels) !== before,
        })
        const state = await page.evaluate(
          ({ save, channel }) => {
            let matched = null
            if (save) {
              try {
                let node = JSON.parse(localStorage.getItem(save.key))
                for (const part of save.field.split('.'))
                  node = Object.hasOwn(node, part) ? node[part] : null
                matched = node === save.equals
              } catch {
                matched = false
              }
            }
            return {
              bridge: window.Lightfold?.channel === channel,
              audio: !!window.__lightfoldAudioStarted,
              saveMatched: matched,
            }
          },
          { save: r.save, channel: c },
        )
        Object.assign(result, state)
        const observed = await page.evaluate(() => ({
          visibleText: document.body.innerText.trim().length,
          canvas:
            [...document.querySelectorAll('canvas')]
              .map((node) => {
                const r = node.getBoundingClientRect()
                return [Math.round(r.width), Math.round(r.height)]
              })
              .sort((a, b) => b[0] * b[1] - a[0] * a[1])[0] || null,
        }))
        result.display = observed
        const screen = await page.evaluate(() => {
          const view = window.visualViewport || window,
            w = view.width || innerWidth,
            h = view.height || innerHeight
          const canvas = [...document.querySelectorAll('canvas')]
            .map((v) => v.getBoundingClientRect())
            .sort((a, b) => b.width * b.height - a.width * a.height)[0]
          if (!canvas?.width || !canvas.height) return null
          const visible =
            Math.max(0, Math.min(w, canvas.right) - Math.max(0, canvas.left)) *
            Math.max(0, Math.min(h, canvas.bottom) - Math.max(0, canvas.top))
          return {
            viewport: [Math.round(w), Math.round(h)],
            visiblePercent: Math.round((100 * visible) / (canvas.width * canvas.height)),
            coverage: Math.round((100 * visible) / (w * h)),
          }
        })
        if (screen) {
          Object.assign(observed, screen)
          if (screen.visiblePercent < 93)
            result.warnings.push(
              '主画布仅 ' + screen.visiblePercent + '% 在可视区域内，优先核对实际设备方向、缩放和滚动',
            )
        }
        if (observed.canvas) {
          const [w, h] = observed.canvas
          result.coverage = screen?.coverage ?? 0
          if (result.coverage < 55 || (w > h && p.cfg.orientation === 'portrait'))
            result.warnings.push('主画布尺寸 ' + w + '×' + h + '，请在横竖屏下核对方向与可操作区域')
        }
        assert(
          observed.visibleText ||
            observed.canvas?.every((v) => v > 0) ||
            (await page.locator('video:visible,img:visible,svg:visible').count()),
          '未发现可见文本、画布或媒体，请核对首屏',
        )
        result.missing = [...missing].slice(0, 8)
        assert(!missing.size, '资源加载失败，请核对 paths show 和文件 ' + result.missing.join('、'))
        assert(!errors.length, '网页脚本异常 ' + errors.slice(0, 4).join('、'))
        assert(state.bridge, '未检测到正确的渠道桥接')
        assert(!r.audio || state.audio, '未观察到音频启动')
        assert(state.saveMatched !== false, '未达到预期存档进度')
        if (r.expect?.text)
          assert(
            !initial.text &&
              (await page.evaluate((s) => document.body.innerText.includes(s), r.expect.text)),
            '未观察到新出现的目标文案',
          )
        if (r.expect?.selector)
          assert(
            !initial.selector && (await page.locator(r.expect.selector).first().isVisible()),
            '未观察到新出现的目标元素',
          )
        if (r.expect?.hidden)
          assert(
            initial.present && !(await page.locator(r.expect.hidden).first().isVisible()),
            '目标元素未从可见变为隐藏',
          )
        if (r.expect?.canvasText)
          assert(
            !initial.drawn &&
              (await page.evaluate(
                (s) => window.__lightfoldLabels.some((v) => v.includes(s)),
                r.expect.canvasText,
              )),
            '未观察到目标 Canvas 文字',
          )
        result.status =
          r.expect || r.save ? 'passed' : r.taps.length || r.steps?.length ? 'inconclusive' : 'launched'
        if (result.status === 'inconclusive')
          result.warnings.push('没有业务断言，动画变化不足以证明玩法通过。请添加 save 或 expect。')
        if (result.status === 'launched') result.warnings.push('仅启动检查，未验证玩法')
      } catch (e) {
        result.error = e.message.split('\n')[0].slice(0, 180)
      } finally {
        await context?.close()
      }
      if (blocked.size) result.warnings.push('已拦截外部请求，未验证对应 SDK · ' + [...blocked].join('、'))
      results.push(result)
    }
    const counts = Object.fromEntries(
      ['passed', 'launched', 'inconclusive', 'failed'].map((k) => [
        k,
        results.filter((r) => r.status === k).length,
      ]),
    )
    return {
      ok: !counts.failed && !counts.inconclusive,
      command: 'smoke',
      game: p.cfg.id,
      mode: journey ? '离线点按测试' : '离线启动检查',
      counts,
      results,
      skipped: p.targets.filter((c) => !list.includes(c)),
    }
  } finally {
    await browser.close()
  }
}
