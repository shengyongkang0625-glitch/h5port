import { randomUUID } from 'node:crypto'
import { event, tx } from './store.mjs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { assert, atomic, hash, local, json } from './core.mjs'
import { readBundle } from './import.mjs'
import { build } from './build.mjs'
import { types } from './web.mjs'

export function miniRoute(input) {
  const r = { ...input }
  assert(
    Object.keys(r).every((k) =>
      [
        'width',
        'height',
        'taps',
        'steps',
        'expect',
        'save',
        'ad',
        'startup',
        'change',
        'dpr',
        'canvasProfile',
        'safe',
      ].includes(k),
    ),
    '路线包含不支持的字段',
  )
  const num = (n, min, max) => Number.isInteger(n) && n >= min && n <= max
  assert(num(r.width, 240, 2560) && num(r.height, 240, 2560), '小游戏路线需声明 width 和 height，240~2560')
  assert(!r.taps || (Array.isArray(r.taps) && !r.steps), '请使用 taps 或 steps 其一')
  if (r.taps)
    r.steps = r.taps.map((a) => {
      assert(Array.isArray(a) && a.length >= 2 && a.length <= 3, '每次点按格式为 [x,y,等待毫秒]')
      return { tap: a.slice(0, 2), wait: a[2] }
    })
  r.steps ??= []
  assert(Array.isArray(r.steps) && r.steps.length <= 120, 'steps 最多 120 个动作')
  const pos = (a) =>
    Array.isArray(a) && a.length === 2 && num(a[0], 0, r.width - 1) && num(a[1], 0, r.height - 1)
  for (const s of r.steps) {
    const actions = ['tap', 'hold', 'drag', 'lifecycle', 'type']
    assert(
      s &&
        Object.keys(s).every((k) => [...actions, 'wait', 'duration', 'untilText', 'maxTaps'].includes(k)) &&
        actions.filter((k) => Object.hasOwn(s, k)).length === 1,
      '小游戏动作只支持 tap、hold、drag、lifecycle、type',
    )
    if (Object.hasOwn(s, 'type'))
      assert(
        typeof s.type === 'string' &&
          /^[\p{L}\p{N} _-]{1,24}$/u.test(s.type) &&
          s.type.trim() &&
          !s.duration,
        '本地输入仅支持文字、数字、空格、下划线和短横线，最多 24 字',
      )
    if (s.untilText !== undefined || s.maxTaps !== undefined)
      assert(
        s.tap &&
          typeof s.untilText === 'string' &&
          s.untilText.trim() &&
          s.untilText.length <= 180 &&
          num(s.maxTaps, 1, 120) &&
          num(s.wait ?? 350, 50, 1000),
        '轮询只用于 tap，需 untilText、maxTaps 和 50~1000 毫秒的间隔',
      )
    assert(
      num(s.duration ?? 500, 0, 10000) && num(s.wait ?? 350, 0, 10000),
      '等待与持续时间不超过 10000 毫秒',
    )
    assert(
      s.type ||
        (s.lifecycle
          ? ['show', 'hide'].includes(s.lifecycle)
          : s.drag
            ? Array.isArray(s.drag) && s.drag.length === 2 && s.drag.every(pos)
            : pos(s.tap || s.hold)),
      s.drag ? 'drag 需给两个视口内的坐标 [[起点x,起点y],[终点x,终点y]]' : '坐标越界或生命周期参数无效',
    )
  }
  assert(r.steps.reduce((n, s) => n + (s.maxTaps || 1), 0) <= 240, '累计动作最多 240 次')
  if (r.expect !== undefined)
    assert(
      r.expect &&
        Object.keys(r.expect).length > 0 &&
        Object.entries(r.expect).every(
          ([k, v]) =>
            (k === 'ad'
              ? ['skip', 'error', 'reward'].includes(v)
              : ['canvasText', 'event', 'finalText', 'goneText'].includes(k)) &&
            typeof v === 'string' &&
            v.trim() &&
            v.length <= 240,
        ),
      '小游戏 expect 请填写 canvasText、finalText、goneText、event 或 ad',
    )
  if (r.expect?.goneText)
    assert(
      r.expect.canvasText === r.expect.goneText,
      'goneText 需与 canvasText 一致，验证新出现的文字在结束前消失',
    )
  if (r.canvasProfile !== undefined)
    assert(r.canvasProfile === 'limited-2d', 'canvasProfile 仅支持 limited-2d，正常环境请省略')
  if (r.dpr != null) assert([1, 2, 3].includes(r.dpr), 'dpr 仅限 1、2、3')
  if (r.safe != null)
    assert(
      Array.isArray(r.safe) && r.safe.length === 4 && r.safe.every((n) => num(n, 0, 100)),
      'safe 依次填写上、右、下、左边距',
    )
  if (r.change !== undefined) {
    const b = r.change?.box
    assert(
      Array.isArray(b) &&
        b.length === 4 &&
        pos(b.slice(0, 2)) &&
        num(b[2], 4, r.width - b[0]) &&
        num(b[3], 4, r.height - b[1]) &&
        num(r.change.minPixels, 1, b[2] * b[3]),
      'change 请填 box:[x,y,宽,高] 和 minPixels',
    )
  }
  if (r.save !== undefined)
    assert(
      r.save &&
        typeof r.save.key === 'string' &&
        r.save.key &&
        typeof r.save.field === 'string' &&
        Object.hasOwn(r.save, 'equals') &&
        typeof r.save.equals !== 'object',
      '存档请指定 key、field、equals。值为简单类型',
    )
  assert(['reward', 'skip', 'error'].includes(r.ad ?? 'skip'), 'ad 可选 reward、skip、error')
  assert(!(r.expect || r.save || r.change) || r.steps.some((s) => !s.lifecycle), '断言需要至少一个触控动作')
  assert(num(r.startup ?? 1200, 0, 20000), 'startup 需为 0~20000 毫秒')
  return r
}

// All game code runs inside Chromium. Neither the host Node process nor the CLI
// loads a project module. Locally supplied files are served by Playwright routes.
function boot({ sdk, r, code }) {
  const w = r.width,
    h = r.height
  const storage = new Map(),
    listeners = {},
    ads = [],
    inputs = [],
    api = {},
    labels = new Set(),
    modules = new Map()
  let screen,
    framesAtShow = null,
    drawsAtShow = null,
    frames = 0,
    draws = 0,
    initial = false,
    matched = false,
    audioStarts = 0,
    hidden = false
  const bump = (k) => (api[k] = (api[k] || 0) + 1)
  const [topInset, rightInset, bottomInset, leftInset] = r.safe || [0, 0, 0, 0]
  const sys = {
    windowWidth: w,
    windowHeight: h,
    screenWidth: w,
    screenHeight: h,
    pixelRatio: r.dpr || 1,
    statusBarHeight: 0,
    platform: 'devtools',
    language: 'zh_CN',
    system: 'local',
    safeArea: {
      left: leftInset,
      top: topInset,
      width: w - leftInset - rightInset,
      height: h - topInset - bottomInset,
      right: w - rightInset,
      bottom: h - bottomInset,
    },
  }
  const emit = (name, payload) => {
    for (const fn of [...(listeners[name] || [])]) fn(payload)
  }
  const subscribe = (target, names, registry) => {
    for (const name of names) {
      registry[name] = new Set()
      target['on' + name] = (fn) => registry[name].add(fn)
      target['off' + name] = (fn) => (fn ? registry[name].delete(fn) : registry[name].clear())
    }
  }
  const gpu = { contexts: 0, webgl2: 0, draws: 0, instanced: 0, passes: 0, lost: 0, restored: 0 }
  const seenGL = new WeakSet()
  function createCanvas(off = false) {
    const c = document.createElement('canvas')
    const context = c.getContext.bind(c)
    c.getContext = function (type, ...rest) {
      const gl = context(type, ...rest)
      if (gl && /webgl/.test(type) && !seenGL.has(gl)) {
        seenGL.add(gl)
        gpu.contexts++
        if (type === 'webgl2') gpu.webgl2++
        c.addEventListener('webglcontextlost', () => gpu.lost++)
        c.addEventListener('webglcontextrestored', () => gpu.restored++)
        for (const k of [
          'drawArrays',
          'drawElements',
          'drawArraysInstanced',
          'drawElementsInstanced',
          'bindFramebuffer',
        ]) {
          if (!gl[k]) continue
          const call = gl[k].bind(gl)
          gl[k] = (...args) => {
            if (k === 'bindFramebuffer') {
              if (args[1]) gpu.passes++
            } else {
              gpu.draws++
              if (k.endsWith('Instanced') && args.at(-1) > 0) gpu.instanced++
            }
            return call(...args)
          }
        }
      }
      return gl
    }
    c.width = w
    c.height = h
    if (!screen && !off) {
      screen = c
      c.style.cssText = 'display:block;width:100vw;height:100vh;touch-action:none'
      document.body.appendChild(c)
    }
    return c
  }
  // Trace text anchors through 2D drawImage compositing. An engine's private
  // texture, glyph cache or detached canvas alone is never a screen result.
  // Opaque linear gradients can repaint the entire playfield each frame.
  // Preserve prior text for transparent stops and patterns with unknown alpha.
  const gradients = new WeakMap()
  const linear = CanvasRenderingContext2D.prototype.createLinearGradient
  CanvasRenderingContext2D.prototype.createLinearGradient = function (...args) {
    const fill = linear.apply(this, args)
    gradients.set(fill, { stops: 0, opaque: true })
    return fill
  }
  const colorStop = CanvasGradient.prototype.addColorStop
  CanvasGradient.prototype.addColorStop = function (offset, color) {
    const result = colorStop.apply(this, arguments)
    const entry = gradients.get(this)
    if (entry) {
      entry.stops++
      entry.opaque &&= typeof color === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color)
    }
    return result
  }
  function solid(paint) {
    if (typeof paint === 'string') return /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(paint)
    const entry = gradients.get(paint)
    return entry?.opaque && entry.stops > 0
  }
  const pixels = new WeakMap()
  function trace(canvas) {
    let marks = pixels.get(canvas)
    if (!marks) {
      marks = new Map()
      pixels.set(canvas, marks)
    }
    return marks
  }
  const point = (m, x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]
  function label(ctx, m, text, x, y) {
    if (ctx.globalAlpha <= 0) return
    const [px, py] = point(m, x, y),
      c = ctx.canvas
    if (!(px >= 0 && py >= 0 && px <= c.width && py <= c.height)) return
    const set = trace(c)
    if (set.size >= 512) set.delete(set.keys().next().value)
    set.set(text + '@' + Math.round(px) + ',' + Math.round(py), { text, x: px, y: py })
    if (c !== screen) return
    if (r.expect?.canvasText && text.includes(r.expect.canvasText)) matched = true
    labels.delete(text)
    if (labels.size >= 240) labels.delete(labels.values().next().value)
    labels.add(text)
  }
  function composite(ctx, args) {
    const [src, ...v] = args,
      marks = pixels.get(src)
    if (src === ctx.canvas) return
    const [sx, sy, sw, sh, dx, dy, dw, dh] =
      v.length === 8 ? v : [0, 0, src.width, src.height, v[0], v[1], v[2] ?? src.width, v[3] ?? src.height]
    if (!marks?.size) {
      if (
        ctx.globalAlpha === 1 &&
        dw >= ctx.canvas.width * 0.49 &&
        dh >= ctx.canvas.height * 0.49 &&
        src instanceof Image
      )
        erase(ctx, [dx, dy, dw, dh])
      return
    }
    const m = ctx.getTransform()
    for (const { text, x, y } of marks.values()) {
      if (x < sx || y < sy || x > sx + sw || y > sy + sh) continue
      label(ctx, m, text, dx + ((x - sx) * dw) / sw, dy + ((y - sy) * dh) / sh)
    }
  }
  function erase(ctx, [x, y, w, h]) {
    const set = pixels.get(ctx.canvas)
    if (!set?.size) return
    const m = ctx.getTransform(),
      [l, t] = point(m, x, y),
      [right, bottom] = point(m, x + w, y + h)
    if (l <= 0 && t <= 0 && right >= ctx.canvas.width && bottom >= ctx.canvas.height) {
      set.clear()
      return
    }
    for (const [k, p] of set) if (p.x >= l && p.x < right && p.y >= t && p.y < bottom) set.delete(k)
  }
  for (const field of ['width', 'height']) {
    const desc = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, field)
    if (desc?.configurable)
      Object.defineProperty(HTMLCanvasElement.prototype, field, {
        ...desc,
        set(v) {
          pixels.delete(this)
          desc.set.call(this, v)
        },
      })
  }
  for (const cls of [CanvasRenderingContext2D, WebGLRenderingContext, WebGL2RenderingContext]) {
    for (const key of [
      'fillText',
      'strokeText',
      'clearRect',
      'drawImage',
      'fillRect',
      'fill',
      'stroke',
      'putImageData',
      'drawArrays',
      'drawElements',
      'drawArraysInstanced',
      'drawElementsInstanced',
    ]) {
      const orig = cls.prototype[key]
      if (!orig) continue
      cls.prototype[key] = function (...args) {
        const result = orig.apply(this, args)
        if (this.canvas === screen) draws++
        if (key.endsWith('Text')) {
          const paint = key === 'fillText' ? this.fillStyle : this.strokeStyle
          if (
            typeof paint === 'string' &&
            /^(?:transparent|rgba\([^)]*,\s*0(?:\.0*)?\s*\)|#[\da-f]{6}00)$/i.test(paint)
          )
            return result
          label(this, this.getTransform(), String(args[0]).slice(0, 180), args[1], args[2])
        } else if (key === 'drawImage') composite(this, args)
        else if (
          key === 'clearRect' ||
          (key === 'fillRect' &&
            this.globalAlpha === 1 &&
            this.globalCompositeOperation === 'source-over' &&
            solid(this.fillStyle))
        )
          erase(this, args)
        return result
      }
    }
  }
  const host = {
    localRoom: (name) => new BroadcastChannel('lightfold:' + name),
    localRandom: (a) => crypto.getRandomValues(a),
    showKeyboard() {
      bump('keyboard')
    },
    onKeyboardInput: (fn) => {
      host.input = fn
    },
    offKeyboardInput: (fn) => {
      if (host.input === fn) delete host.input
    },
    getSystemInfoSync: () => ({ ...sys }),
    getWindowInfo: () => ({ ...sys }),
    getDeviceInfo: () => ({ ...sys }),
    getLaunchOptionsSync: () => ({ scene: 1001, query: {} }),
    createCanvas: () => createCanvas(),
    createOffscreenCanvas: () => createCanvas(true),
    createImage: () => new Image(),
    getStorageSync: (k) => storage.get(k) ?? '',
    setStorageSync: (k, v) => storage.set(k, v),
    removeStorageSync: (k) => storage.delete(k),
    clearStorageSync: () => storage.clear(),
    getStorageInfoSync: () => ({ keys: [...storage.keys()], currentSize: 0, limitSize: 10240 }),
    createWebAudioContext: () => new AudioContext(),
    createInnerAudioContext() {
      const el = new Audio()
      for (const name of ['Canplay', 'Play', 'Pause', 'Ended', 'Error', 'Stop', 'TimeUpdate']) {
        const event = name.toLowerCase()
        el['on' + name] = (fn) => el.addEventListener(event, fn)
        el['off' + name] = (fn) => el.removeEventListener(event, fn)
      }
      el.seek = (t) => (el.currentTime = t)
      el.stop = () => {
        el.pause()
        el.currentTime = 0
        el.dispatchEvent(new Event('stop'))
      }
      el.destroy = () => {
        el.pause()
        el.removeAttribute('src')
      }
      el.onPlay(() => audioStarts++)
      return el
    },
    createRewardedVideoAd() {
      const ad = {},
        events = {}
      subscribe(ad, ['Load', 'Error', 'Close'], events)
      ad.load = async () => events.Load.forEach((fn) => fn())
      ad.show = async () => {
        const status = r.ad || 'skip'
        setTimeout(() => {
          const callbacks = status === 'error' ? events.Error : events.Close
          if (callbacks.size) ads.push(status)
          for (const fn of [...callbacks])
            fn(status === 'error' ? { errMsg: 'local error' } : { isEnded: status === 'reward' })
        }, 50)
      }
      ad.destroy = () => Object.values(events).forEach((v) => v.clear())
      return ad
    },
    request(o) {
      queueMicrotask(() => {
        o.fail?.({ errMsg: 'offline' })
        o.complete?.()
      })
      return { abort() {} }
    },
    getPerformance: () => performance,
    setPreferredFramesPerSecond() {},
    vibrateShort() {},
    vibrateLong() {},
    showShareMenu() {},
  }
  subscribe(
    host,
    [
      'TouchStart',
      'TouchMove',
      'TouchEnd',
      'TouchCancel',
      'Hide',
      'Show',
      'WindowResize',
      'MemoryWarning',
      'Error',
      'AudioInterruptionBegin',
      'AudioInterruptionEnd',
    ],
    listeners,
  )
  Object.defineProperty(host, '__LightfoldSimulation', { value: true })
  for (const k of Object.keys(host)) {
    const orig = host[k]
    host[k] = (...args) => {
      bump(k)
      return orig(...args)
    }
  }
  for (const name of ['TouchStart', 'TouchMove', 'TouchEnd', 'TouchCancel']) {
    document.addEventListener(
      name.toLowerCase(),
      (e) => {
        e.preventDefault()
        const point = (t) => ({
          identifier: t.identifier,
          x: t.clientX,
          y: t.clientY,
          clientX: t.clientX,
          clientY: t.clientY,
          pageX: t.pageX,
          pageY: t.pageY,
        })
        const payload = {
          touches: [...e.touches].map(point),
          changedTouches: [...e.changedTouches].map(point),
          timeStamp: e.timeStamp,
        }
        if (!hidden) {
          inputs.push(name)
          emit(name, payload)
        }
      },
      { passive: false },
    )
  }
  const os = {
    [sdk]: host,
    requestAnimationFrame: (cb) =>
      requestAnimationFrame((t) => {
        frames++
        cb(t)
      }),
    cancelAnimationFrame: cancelAnimationFrame.bind(window),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console,
    performance,
  }
  os.GameGlobal = os
  const blocked =
    'window document localStorage sessionStorage navigator screen location Image Audio AudioContext webkitAudioContext XMLHttpRequest WebSocket fetch HTMLCanvasElement HTMLElement HTMLImageElement HTMLVideoElement HTMLAudioElement CanvasRenderingContext2D addEventListener removeEventListener self'.split(
      ' ',
    )
  const scope = {
    ...Object.fromEntries(blocked.map((k) => [k, undefined])),
    ...os,
    globalThis: os,
    global: os,
  }
  const names = Object.keys(scope),
    values = Object.values(scope)
  function load(file, from = '') {
    const request = new URL(file, 'https://mini.invalid/' + from)
    const relative = decodeURIComponent(request.pathname.slice(1))
    const key = [relative, relative + '.js', relative + '.json', relative + '/index.js'].find((k) =>
      Object.hasOwn(code, k),
    )
    if (!key || request.origin !== 'https://mini.invalid') throw Error('模块不存在 ' + file)
    if (modules.has(key)) return modules.get(key).exports
    const module = { exports: {} }
    modules.set(key, module)
    if (key.endsWith('.json')) module.exports = JSON.parse(code[key])
    else {
      const fn = new Function(
        ...names,
        'return function(module,exports,require){\n' +
          code[key] +
          '\n}\n//# sourceURL=mini:///' +
          encodeURI(key),
      )(...values)
      fn.call(module.exports, module, module.exports, (k) => load(k, key))
    }
    return module.exports
  }
  function inspect() {
    const info = os.__LightfoldInspect?.() || {}
    const nodes = (Array.isArray(info.nodes) ? info.nodes : []).slice(0, 120).map((node) => {
      const t = {}
      if (node.source === 'pixi') t.source = 'pixi'
      for (const k of ['id', 'tag', 'text', 'x', 'y', 'width', 'height']) {
        if (typeof node[k] === 'string') t[k] = node[k].slice(0, 115)
        if (typeof node[k] === 'number') t[k] = Math.round(node[k])
      }
      return t
    })
    const events = (Array.isArray(info.events) ? info.events : []).filter(
      (s) => typeof s === 'string' && /^[a-z0-9._-]{1,70}$/i.test(s),
    )
    const counts = Object.create(null)
    for (const event of events) counts[event] = (counts[event] || 0) + 1
    for (const [k, total] of Object.entries(info.eventCounts || {})) {
      if (
        /^(?:game_start|game_finish|reward_offer|reward_click|reward_unavailable|game_error|game_ready|game_reload|reward_grant|lobby_enter|ad_\w+)$/.test(
          k,
        ) &&
        Number.isSafeInteger(total) &&
        total > (counts[k] || 0)
      )
        counts[k] = total
    }
    const truncated = Object.values(counts).reduce((sum, n) => sum + n, 0) > events.length
    const records = (Array.isArray(info.records) ? info.records : [])
      .slice(-120)
      .filter(
        (e) =>
          e &&
          /^(game_start|game_finish|reward_offer|reward_click|reward_unavailable|lobby_enter|game_error|ad_(?:request|show|reward|skip|error)|reward_grant)$/.test(
            e.name,
          ),
      )
      .map((e) => ({
        name: e.name,
        attempt: typeof e.attempt === 'string' ? e.attempt.slice(0, 80) : undefined,
      }))
    return {
      nodes,
      display: info.display,
      events: events.slice(-60),
      eventCounts: counts,
      records,
      truncated,
    }
  }
  function hasDetail() {
    if (!screen || !screen.width || !screen.height) return false
    const c = document.createElement('canvas')
    c.width = 128
    c.height = 128
    const pen = c.getContext('2d')
    pen.fillStyle = '#fff'
    pen.fillRect(0, 0, 128, 128)
    pen.drawImage(screen, 0, 0, 128, 128)
    const px = new Uint32Array(pen.getImageData(0, 0, 128, 128).data.buffer)
    return px.some((v) => v !== px[0])
  }
  let base, prior, idleChange
  function region() {
    if (!r.change || !screen) return
    const [x, y, w, h] = r.change.box
    const tmp = document.createElement('canvas')
    tmp.width = w
    tmp.height = h
    const ctx = tmp.getContext('2d')
    ctx.drawImage(screen, 0, 0, screen.width, screen.height, -x, -y, r.width, r.height)
    return ctx.getImageData(0, 0, w, h).data
  }
  function diff(a, b) {
    if (!a || !b) return
    let count = 0
    for (let i = 0; i < a.length; i += 4)
      if (
        Math.abs(a[i] - b[i]) +
          Math.abs(a[i + 1] - b[i + 1]) +
          Math.abs(a[i + 2] - b[i + 2]) +
          Math.abs(a[i + 3] - b[i + 3]) >=
        90
      )
        count++
    return count
  }
  window.__mini = {
    type(value) {
      if (!host.input) throw Error('未打开输入框')
      host.input({ value })
    },
    sample() {
      prior = region()
    },
    mark() {
      base = region()
      idleChange = diff(prior, base)
      initial = matched
      matched = false
      labels.clear()
    },
    has(t) {
      return (
        !!screen &&
        ([...trace(screen).values()].some((v) => v.text.includes(t)) ||
          inspect().nodes.some((n) => n.source === 'pixi' && n.tag === 'text' && n.text?.includes(t)))
      )
    },
    lifecycle(name) {
      hidden = name === 'hide'
      if (!hidden) {
        framesAtShow = frames
        drawsAtShow = draws
      }
      emit(hidden ? 'Hide' : 'Show', {})
    },
    read() {
      let saveMatched = null
      if (r.save) {
        let v = storage.get(r.save.key)
        if (typeof v === 'string')
          try {
            v = JSON.parse(v)
          } catch {}
        if (r.save.field)
          for (const k of r.save.field.split('.'))
            v = v != null && Object.hasOwn(Object(v), k) ? v[k] : undefined
        saveMatched = storage.has(r.save.key) && v === r.save.equals
      }
      const state = inspect()
      const stageText = state.nodes
        .filter((n) => n.source === 'pixi' && n.tag === 'text' && n.text)
        .map((n) => n.text)
      const marks = screen ? [...trace(screen).values()].map((v) => v.text) : []
      return {
        ...state,
        gpu,
        visible: hasDetail(),
        idleChange,
        changedPixels: diff(base, region()),
        finalLabels: screen ? [...new Set(marks.concat(stageText))].slice(-120) : [],
        screen: screen ? [screen.width, screen.height] : null,
        draws,
        drawsAtShow,
        frames,
        framesAtShow,
        labels: [...labels].slice(-42),
        api,
        ads,
        inputs: inputs.length,
        storageKeys: [...storage.keys()].slice(0, 20),
        saveMatched,
        textMatched: r.expect?.canvasText ? !initial && matched : null,
        audioStarts,
      }
    },
  }
  load('game.js')
}

export function recordPreview(p, db, items) {
  const rows = tx(db, () => {
    let count = 0
    for (const item of items) {
      if (!item.initial?.screen) continue
      const sid = randomUUID(),
        uid = randomUUID()
      const save = (e) => {
        count += event(db, p, 'preview', {
          game: p.cfg.id,
          channel: item.channel,
          version: p.cfg.version,
          sid,
          uid,
          id: randomUUID(),
          ...e,
        })
      }
      save({ name: 'session_start' })
      for (const e of item.records || []) save({ name: e.name, attempt: e.attempt })
      if (item.errors?.length && !item.eventCounts?.game_error) save({ name: 'game_error' })
    }
    return count
  })
  return {
    source: 'preview',
    rows,
    ...(items.some((i) => i.truncated) ? { warning: '事件明细只保留最近 120 条，预览数据不完整' } : {}),
  }
}
export async function playMini(p, db, journey, record = false) {
  const targets = p.targets.filter((c) => ['wechat', 'toutiao'].includes(c))
  assert(targets.length, '请指定微信或抖音小游戏 --to wechat,toutiao')
  const r = miniRoute(
    journey
      ? typeof journey === 'string'
        ? json(local(p.root, journey))
        : journey
      : p.cfg.orientation === 'landscape'
        ? { width: 844, height: 390 }
        : { width: 390, height: 844 },
  )
  let chromium
  try {
    chromium = createRequire(import.meta.url)('playwright-core').chromium
  } catch {
    throw Error('请安装本机 Chrome 和 Lightfold 依赖 playwright-core')
  }
  const browser =
    p.browser ||
    (await chromium.launch({
      channel: 'chrome',
      args: [
        '--disable-background-networking',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--host-resolver-rules=MAP * ~NOTFOUND',
        '--autoplay-policy=no-user-gesture-required',
      ],
    }))
  const items = [],
    origin = 'http://127.0.0.1:12186'
  try {
    for (const c of targets) {
      const item = {
        channel: c,
        status: 'failed',
        sdk: c === 'wechat' ? 'wx' : 'tt',
        errors: [],
        missing: [],
        blocked: [],
      }
      items.push(item)
      let ctx
      try {
        const a = p.fixedBuild?.get(c) || build(p, db, c),
          files = readBundle(a.zip, 'game.js')
        item.sha256 = a.info.sha256
        const code = Object.fromEntries(
          [...files].filter(([k]) => /\.(m?js|json)$/i.test(k)).map(([k, v]) => [k, v.toString()]),
        )
        ctx = await browser.newContext({
          viewport: { width: r.width, height: r.height },
          isMobile: true,
          hasTouch: true,
          acceptDownloads: false,
          serviceWorkers: 'block',
        })
        if (r.canvasProfile === 'limited-2d') {
          item.canvasProfile = r.canvasProfile
          // Only this isolated test context is affected. Exercise a backend
          // without roundRect that silently uses source-over for two blend modes.
          await ctx.addInitScript(() => {
            const proto = CanvasRenderingContext2D.prototype
            const blend = Object.getOwnPropertyDescriptor(proto, 'globalCompositeOperation')
            Object.defineProperty(proto, 'globalCompositeOperation', {
              ...blend,
              set(mode) {
                blend.set.call(this, mode === 'multiply' || mode === 'screen' ? 'source-over' : mode)
              },
            })
            Object.defineProperty(proto, 'roundRect', { value: undefined })
          })
        }
        await ctx.routeWebSocket(/.*/, (ws) => ws.close())
        await ctx.route('**/*', (route) => {
          const url = new URL(route.request().url())
          if (url.origin !== origin) {
            if (item.blocked.length < 6) item.blocked.push(url.hostname)
            return route.abort()
          }
          if (url.pathname === '/')
            return route.fulfill({
              contentType: 'text/html',
              body: '<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;overflow:hidden;touch-action:none">',
            })
          let name
          try {
            name = decodeURIComponent(url.pathname.slice(1))
          } catch {
            item.missing.push('无效资源编码')
            return route.abort()
          }
          if (!files.has(name)) {
            if (name !== 'favicon.ico' && item.missing.length < 6) item.missing.push(name.slice(0, 120))
            return route.fulfill({ status: 404 })
          }
          return route.fulfill({
            body: files.get(name),
            contentType: types[path.extname(name).toLowerCase()] || 'application/octet-stream',
          })
        })
        const page = await ctx.newPage()
        page.on('console', (m) => {
          if (
            m.type() === 'error' &&
            !m.text().startsWith('Failed to load resource') &&
            item.errors.length < 5
          )
            item.errors.push(m.text().slice(0, 240))
        })
        page.on('pageerror', (e) => {
          if (item.errors.length < 5)
            item.errors.push(
              (e.message + ' ' + (e.stack?.match(/mini:\/\/\/[^\s)]+/)?.[0] || '')).slice(0, 240),
            )
        })
        await page.goto(origin + '/')
        let timer
        try {
          await Promise.race([
            page.evaluate(boot, { sdk: item.sdk, r, code }),
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(Error('小游戏入口初始化超时')), 15000)
            }),
          ])
        } finally {
          clearTimeout(timer)
        }
        await page.waitForTimeout(r.startup ?? 1200)
        const shot = async (tag) => {
          const dest = path.join(a.dir, tag + '-' + hash(JSON.stringify(r)).slice(0, 12) + '.png')
          const image = await page.screenshot()
          item[tag === 'mini-start' ? 'beforeSha' : tag === 'mini-transition' ? 'transitionSha' : 'afterSha'] =
            hash(image)
          atomic(dest, image)
          return path.relative(p.root, dest)
        }
        if (r.steps.length) item.before = await shot('mini-start')
        if (r.change) {
          await page.evaluate(() => window.__mini.sample())
          await page.waitForTimeout(180)
        }
        item.initial = await page.evaluate(() => window.__mini.read())
        await page.evaluate(() => window.__mini.mark())
        const session = r.steps.some((s) => s.drag || s.hold) && await ctx.newCDPSession(page)
        const touch = (type, pt) =>
          session.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: pt ? [{ x: pt[0], y: pt[1] }] : [],
          })
        for (const step of r.steps) {
          if (step.type) await page.evaluate((value) => window.__mini.type(value), step.type)
          else if (step.lifecycle) await page.evaluate((n) => window.__mini.lifecycle(n), step.lifecycle)
          else if (step.untilText) {
            let found = false
            for (let i = 0; i < step.maxTaps; i++) {
              if (await page.evaluate((t) => window.__mini.has(t), step.untilText)) {
                found = true
                break
              }
              await page.touchscreen.tap(...step.tap)
              await page.waitForTimeout(step.wait ?? 350)
            }
            if (!found && !(await page.evaluate((t) => window.__mini.has(t), step.untilText))) {
              item.stepFailed = '在指定点按次数内未出现目标 ' + step.untilText
              break
            }
            continue
          } else if (step.tap) await page.touchscreen.tap(...step.tap)
          else {
            const [start, end] = step.drag || [step.hold, step.hold],
              n = step.drag ? 16 : 1
            await touch('touchStart', start)
            for (let i = 1; i <= n; i++) {
              await page.waitForTimeout((step.duration ?? 500) / n)
              if (step.drag)
                await touch(
                  'touchMove',
                  start.map((x, k) => x + ((end[k] - x) * i) / n),
                )
            }
            await touch('touchEnd')
          }
          await page.waitForTimeout(step.wait ?? 350)
          if (
            r.expect?.event &&
            r.expect.finalText &&
            !item.transition &&
            !step.lifecycle &&
            item.initial.finalLabels.some((v) => v.includes(r.expect.finalText))
          ) {
            const now = await page.evaluate(() => window.__mini.read())
            if (now.visible && !now.finalLabels.some((v) => v.includes(r.expect.finalText))) {
              item.transition = await shot('mini-transition')
            }
          }
        }
        item.path = await shot('mini-end')
        if (!r.steps.length) {
          item.before = item.path
          item.beforeSha = item.afterSha
        }
        Object.assign(item, await page.evaluate(() => window.__mini.read()))
        assert(item.gpu.lost <= item.gpu.restored, 'WebGL 上下文丢失且未恢复')
        assert(!item.stepFailed, item.stepFailed)
        assert(!item.errors.length, '宿主抛出异常 ' + item.errors[0])
        assert(!item.eventCounts.game_error, '小游戏运行时记录了 game_error，请检查依赖和网络调用')
        assert(!item.missing.length, '包内资源缺失 ' + item.missing.join('、'))
        assert(!item.blocked.length, '游戏依赖外网资源，已阻断')
        assert(
          item.screen?.every((n) => n > 0) && item.draws > 0 && item.visible,
          '末帧为空白或纯色，未证明有效绘制',
        )
        if (r.steps.some((v) => !v.lifecycle)) assert(item.inputs > 0, '未接收到触控输入')
        assert(item.saveMatched !== false && !item.initial.saveMatched, '存档没有从初始状态变为目标状态')
        if (r.expect?.ad)
          assert(item.ads.slice(item.initial.ads.length).includes(r.expect.ad), '未收到目标模拟广告回调')
        assert(item.textMatched !== false, '未看到新的 Canvas 目标文字')
        if (r.expect?.goneText)
          assert(
            !item.finalLabels.some((v) => v.includes(r.expect.goneText)),
            '结束时仍显示 ' + r.expect.goneText,
          )
        if (r.expect?.finalText) {
          assert(
            item.beforeSha !== item.afterSha ||
              (r.expect.event && item.transition && item.transitionSha !== item.beforeSha),
            '首末截图相同，缺少目标文字消失的中间画面和新增事件',
          )
          assert(
            item.finalLabels.some((v) => v.includes(r.expect.finalText)),
            '末帧未重绘目标文字',
          )
          if (!r.expect.canvasText && !r.expect.event && !r.expect.ad && !r.save)
            assert(
              !item.initial.finalLabels.some((v) => v.includes(r.expect.finalText)),
              '末帧目标已在首屏出现，请同时提供动作事件、存档变化或新文字',
            )
        }
        if (r.expect?.event) {
          const key = r.expect.event
          item.eventMatched = (item.eventCounts[key] || 0) > (item.initial.eventCounts[key] || 0)
          assert(item.eventMatched, '未观察到新增事件 ' + key)
        }
        if (r.change) {
          assert(
            item.idleChange <= Math.min(8, r.change.minPixels * 0.05),
            '目标区域在操作前已变化。请选静止区域或业务状态断言',
          )
          assert(item.changedPixels >= r.change.minPixels, '指定区域没有足够的像素变化')
          item.changeOnly = !r.expect && !r.save
        }
        item.status = r.expect || r.save || r.change ? 'passed' : r.steps.length ? 'inconclusive' : 'launched'
      } catch (e) {
        item.error = e.message.split('\n').slice(0, 3).join(' ').slice(0, 360)
      } finally {
        await ctx?.close()
      }
    }
    return {
      ok: items.every((i) => ['passed', 'launched'].includes(i.status)),
      mode: '本机 Chrome 模拟小游戏宿主。无真机、官方审核、线上请求或真实广告收入。',
      items,
      recorded: record ? recordPreview(p, db, items) : undefined,
      skipped: p.targets.filter((c) => !targets.includes(c)),
    }
  } finally {
    if (!p.browser) await browser.close()
  }
}
