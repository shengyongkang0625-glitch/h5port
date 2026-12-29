// Runtime entry. Mounted directly in the host process using the screen canvas.
const createLayout = require('./hp-layout.js')
module.exports = function mount(host, port, run, config, createSidebar) {
  const screen = host.createCanvas()
  const sys = host.getWindowInfo ? host.getWindowInfo() : host.getSystemInfoSync()
  const outerW = sys.windowWidth || sys.screenWidth,
    outerH = sys.windowHeight || sys.screenHeight
  const a = sys.safeArea
  const fit = !!(
    config.fitSafe &&
    a &&
    [a.left, a.top, a.right, a.bottom].every(Number.isFinite) &&
    a.left >= 0 &&
    a.top >= 0 &&
    a.right <= outerW &&
    a.bottom <= outerH &&
    a.right - a.left >= 200 &&
    a.bottom - a.top >= 200
  )
  const left = fit ? a.left : 0,
    top = fit ? a.top : 0,
    W = fit ? a.right - left : outerW,
    H = fit ? a.bottom - top : outerH
  const shift = (box) => (fit ? { ...box, x: box.x + left, y: box.y + top } : box)
  const dpr = Math.min(2, sys.pixelRatio || 1)
  screen.width = Math.round(outerW * dpr)
  screen.height = Math.round(outerH * dpr)
  const ctx = screen.getContext('2d')
  ctx.scale(dpr, dpr)
  if (fit) {
    ctx.translate(left, top)
    ctx.beginPath()
    ctx.rect(0, 0, W, H)
    ctx.clip()
    ctx.beginPath()
  }
  const sidebar = createSidebar?.(host, { id: config.id, W, H, left, top, safeArea: a })
  const stats = {
    display: {
      fitSafe: fit,
      left,
      top,
      width: W,
      height: H,
      dpr,
      reportedDpr: sys.pixelRatio,
      safeArea: sys.safeArea,
    },
    channel: config.channel,
    touches: 0,
    hide: 0,
    show: 0,
    events: [],
    records: [],
    eventCounts: {},
    frames: 0,
    bindings: config.bindings,
  }
  const log = (name, attempt) => {
    if (
      !/^(?:game_start|game_finish|serve|match_win|match_loss|reward_offer|reward_click|reward_unavailable|game_error|game_ready|game_reload|reward_grant|lobby_enter|ad_\w+)$/.test(
        name,
      )
    )
      return
    if (stats.events.length >= 120) {
      stats.events.shift()
      stats.records.shift()
    }
    stats.records.push({ name, attempt })
    stats.events.push(name)
    stats.eventCounts[name] = (stats.eventCounts[name] || 0) + 1
  }
  port.observe(log)
  const { observe, ...api } = port
  // The screen, host listeners, storage and diagnostics outlive each page.
  const grantHistory = [],
    spent = new Set(),
    keys = new Set(),
    session = new Map()
  let current,
    hidden = false
  for (const key of ['Start', 'Move', 'End', 'Cancel'])
    host['onTouch' + key]?.((e) => current?.touch(key.toLowerCase(), e))
  host.onHide?.(() => current?.visibility(true))
  host.onShow?.(() => current?.visibility(false))
  host.onError?.(() => api.track('game_error'))
  function tick(t) {
    current.frame(t)
    requestAnimationFrame(tick)
  }
  port.ready.then(() => {
    current = createPage(!!config.lobby)
    requestAnimationFrame(tick)
  })
  function createPage(lobby) {
    const document = {},
      win = {},
      touches = new Map(),
      handlers = new Map()
    const rafs = new Map()
    let running = false,
      wasVisible = false,
      loaded = false,
      rafId = 0,
      waiting = false,
      status = '',
      rewardY = 0,
      granted = false,
      menuShown = false
    const timers = new Map(),
      sounds = new Set(),
      contexts = new Set()
    const channels = new Set()
    let replacing = false
    function schedule(repeat, fn, ms, args) {
      if (replacing) return 0
      if (typeof fn !== 'function') throw new TypeError('Timer callback must be a function')
      const invoke = () => {
        if (!repeat) timers.delete(id)
        if (!replacing) fn.apply(win, args)
      }
      const id = repeat ? setInterval(invoke, ms) : setTimeout(invoke, ms)
      timers.set(id, repeat)
      return id
    }
    function unschedule(id) {
      if (!timers.has(id)) return
      if (timers.get(id)) clearInterval(id)
      else clearTimeout(id)
      timers.delete(id)
    }
    function reload() {
      if (replacing) return
      replacing = true
      // Finish the current event first. Rebuild the script closure, DOM and
      // secondary canvases, never a second screen or a second host event loop.
      setTimeout(() => {
        for (const id of timers.keys()) unschedule(id)
        touches.clear()
        for (const c of channels) c.close()
        blurInput()
        rafs.clear()
        for (const a of sounds)
          try {
            a.destroy?.()
          } catch {}
        for (const a of contexts)
          try {
            a.close?.()?.catch?.(() => {})
          } catch {}
        ctx.clearRect(0, 0, W, H)
        current = createPage(false)
        log('game_reload')
      }, 0)
    }
    let tree,
      inline = {}
    const track = api.track
    function events(obj, set = (o, k, v) => (o[k] = v)) {
      const types = Object.create(null)
      handlers.set(obj, types)
      if (controls?.lock && obj.nodeType === 1) set(obj, 'requestPointerLock', () => controls.lock(obj))
      set(obj, 'addEventListener', (name, fn, opts) => {
        if (!types[name]) types[name] = new Map()
        types[name].set(fn, !!opts?.once)
      })
      set(obj, 'removeEventListener', (name, fn) => types[name]?.delete(fn))
      set(obj, 'dispatchEvent', (e) => emit(obj, e.type, e))
    }
    const has = (n, name) => !!(handlers.get(n)?.[name]?.size || n['on' + name] || n.attrs?.['on' + name])
    function emit(n, type, payload) {
      const e = {
        ...payload,
        type,
        target: n,
        currentTarget: n,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true
        },
        stopPropagation() {
          this.cancelBubble = true
        },
        stopImmediatePropagation() {
          this.immediate = true
          this.cancelBubble = true
        },
      }
      if (type.startsWith('touch')) {
        delete e.pointerType
        delete e.pointerId
        Object.setPrototypeOf(e, Touch.prototype)
      } else if (type === 'pointerlockchange' || type === 'keydown' || type === 'keyup')
        Object.setPrototypeOf(e, Event.prototype)
      else if (type.startsWith('pointer')) Object.setPrototypeOf(e, Pointer.prototype)
      else if (type.startsWith('mouse')) Object.setPrototypeOf(e, Mouse.prototype)
      let cur = n
      while (cur) {
        e.currentTarget = cur
        const f = cur['on' + type] || inline[cur.attrs?.['on' + type]?.trim()]
        if (typeof f === 'function' && f.call(cur, e) === false) e.preventDefault()
        const active = handlers.get(cur)?.[type]
        if (active)
          for (const [fn, once] of [...active]) {
            if (once) active.delete(fn)
            if (typeof fn === 'function') fn.call(cur, e)
            else fn?.handleEvent?.(e)
            if (e.immediate) break
          }
        if (
          e.cancelBubble ||
          cur === win ||
          ![
            'DOMContentLoaded',
            'keydown',
            'keyup',
            'click',
            'touchstart',
            'touchmove',
            'touchend',
            'touchcancel',
            'pointerdown',
            'pointerup',
            'pointermove',
            'pointercancel',
            'pointerlockchange',
            'mousedown',
            'mouseup',
            'mousemove',
          ].includes(type)
        )
          break
        cur = cur.up || (cur === document ? win : document)
      }
      return !e.defaultPrevented
    }
    const store = {
      getItem(k) {
        const v = host.getStorageSync(String(k))
        return v === '' || v == null ? null : String(v)
      },
      setItem(k, v) {
        const key = String(k)
        host.setStorageSync(key, String(v))
        keys.add(key)
      },
      removeItem(k) {
        host.removeStorageSync(String(k))
        keys.delete(String(k))
      },
      clear() {
        for (const key of keys) host.removeStorageSync(key)
        keys.clear()
      },
      key(i) {
        return [...keys][i] ?? null
      },
      get length() {
        return keys.size
      },
    }
    const localStorage = new Proxy(store, {
      get: (o, k) => (k in o ? o[k] : o.getItem(k)),
      set: (o, k, v) => {
        o.setItem(k, v)
        return true
      },
    })
    const sessionStorage = {
      getItem(k) {
        return session.get(k) ?? null
      },
      setItem(k, v) {
        session.set(k, String(v))
      },
      clear() {
        session.clear()
      },
      removeItem(k) {
        session.delete(k)
      },
    }
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    function atob(v) {
      let acc = 0,
        bits = 0,
        raw = ''
      for (const ch of v) {
        const n = alphabet.indexOf(ch)
        if (n < 0) continue
        acc = (acc << 6) | n
        bits += 6
        if (bits >= 8) {
          bits -= 8
          raw += String.fromCharCode((acc >>> bits) & 255)
        }
      }
      return raw
    }
    function btoa(v) {
      let acc = 0,
        bits = 0,
        raw = ''
      for (const ch of v) {
        acc = (acc << 8) | (ch.charCodeAt(0) & 255)
        bits += 8
        while (bits >= 6) {
          bits -= 6
          raw += alphabet[(acc >>> bits) & 63]
        }
      }
      if (bits) raw += alphabet[(acc << (6 - bits)) & 63]
      return raw.padEnd(Math.ceil(raw.length / 4) * 4, '=')
    }
    const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now())
    const images = new WeakSet()
    Object.defineProperty(Img, Symbol.hasInstance, { value: (v) => !!v && images.has(v) })
    function Img() {
      const i = host.createImage()
      images.add(i)
      if (!i.addEventListener) {
        i.addEventListener = (type, fn) => {
          i['on' + type] = fn
        }
        i.removeEventListener = (type, fn) => {
          if (i['on' + type] === fn) i['on' + type] = null
        }
      }
      return i
    }
    function Audio(src) {
      const a = host.createInnerAudioContext()
      sounds.add(a)
      a.addEventListener ??= (key, fn) => a['on' + key[0].toUpperCase() + key.slice(1)]?.(fn)
      a.removeEventListener ??= (key, fn) => a['off' + key[0].toUpperCase() + key.slice(1)]?.(fn)
      a.canPlayType ??= () => ''
      a.load ??= () => {}
      if (src) a.src = src
      return a
    }
    function AC() {
      const a = host.createWebAudioContext()
      contexts.add(a)
      return a
    }
    class Event {
      constructor(type, props) {
        this.type = type
        Object.assign(this, props)
      }
    }
    class Touch extends Event {}
    class Mouse extends Event {}
    class Pointer extends Mouse {}
    class Observer {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    class Element {}
    class Canvas {
      static [Symbol.hasInstance](v) {
        return !!v && !!v.getContext && typeof v.width === 'number'
      }
    }
    const nav = {
      userAgent: 'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 Mobile',
      appVersion: '5.0',
      platform: sys.platform || 'Android',
      language: sys.language || 'zh-CN',
      maxTouchPoints: 5,
      onLine: false,
      getGamepads: () => [],
    }
    const requestFrame = (cb) => {
      rafs.set(++rafId, cb)
      return rafId
    }
    const cancelFrame = (id) => rafs.delete(id)
    const globals = {
      document,
      window: win,
      globalThis: win,
      self: win,
      top: win,
      parent: win,
      innerWidth: W,
      innerHeight: H,
      outerHeight: H,
      outerWidth: W,
      devicePixelRatio: dpr,
      localStorage,
      sessionStorage,
      navigator: nav,
      requestAnimationFrame: requestFrame,
      cancelAnimationFrame: cancelFrame,
      setTimeout: (fn, ms, ...args) => schedule(false, fn, ms, args),
      setInterval: (fn, ms, ...args) => schedule(true, fn, ms, args),
      clearTimeout: unschedule,
      clearInterval: unschedule,
      performance: { now },
      console,
      ArrayBuffer,
      atob,
      btoa,
      Image: Img,
      Audio,
      AudioContext: host.createWebAudioContext ? AC : undefined,
      webkitAudioContext: host.createWebAudioContext ? AC : undefined,
      Event,
      CustomEvent: Event,
      TouchEvent: Touch,
      PointerEvent: Pointer,
      MouseEvent: Mouse,
      KeyboardEvent: Event,
      MutationObserver: Observer,
      ResizeObserver: Observer,
      HTMLElement: Element,
      HTMLVideoElement: class {},
      HTMLAudioElement: class {},
      HTMLIFrameElement: class {},
      HTMLButtonElement: class {},
      SVGElement: class {},
      EventTarget: class {},
      WebGLProgram: class {},
      ImageBitmap: class {},
      URL: typeof URL === 'function' ? URL : undefined,
      Element,
      Node: Element,
      HTMLCanvasElement: Canvas,
      HTMLImageElement: Img,
      CanvasRenderingContext2D: Canvas,
      WebGLRenderingContext: config.engine ? undefined : Canvas,
      WebGL2RenderingContext: config.engine ? undefined : Canvas,
      FORCE_CANVAS: !!config.engine,
      pageXOffset: 0,
      pageYOffset: 0,
      focus() {},
      scrollTo() {},
      matchMedia: () => ({ matches: false, addListener() {}, removeListener() {} }),
      location: {
        href: 'game://local/index.html',
        protocol: 'game:',
        hostname: 'local',
        search: '',
        hash: '',
        pathname: '/index.html',
        reload,
      },
      screen: {
        width: W,
        height: H,
        availWidth: W,
        availHeight: H,
        orientation: { type: W > H ? 'landscape-primary' : 'portrait-primary' },
      },
      orientation: W > H ? 90 : 0,
      getComputedStyle: (n) => {
        tree.layoutNow()
        const s = { ...n.computed, ...n.style }
        for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
          const k = 'padding' + side
          if (!Number.isFinite(parseFloat(s[k]))) s[k] = '0px'
        }
        return { ...s, getPropertyValue: (k) => s[k] || '' }
      },
      async fetch(url, init = {}) {
        const fail = () => {
          track('game_error')
          throw Error('小游戏 fetch 仅支持包内相对路径的小型 UTF-8 JSON 或文本 GET')
        }
        if (
          typeof url !== 'string' ||
          String(init?.method ?? 'GET').toUpperCase() !== 'GET' ||
          init?.body != null
        )
          return fail()
        let raw
        try {
          raw = decodeURIComponent(url.trim().split(/[?#]/)[0])
        } catch {
          return fail()
        }
        if (!raw || raw[0] === '/' || /[:\\\x00-\x1f]/.test(raw)) return fail()
        const parts = []
        for (const part of raw.split('/')) {
          if (!part || part === '.') continue
          if (part === '..') {
            if (!parts.length) return fail()
            parts.pop()
          } else parts.push(part)
        }
        const key = parts.join('/')
        if (!Object.prototype.hasOwnProperty.call(config.data || {}, key)) return fail()
        const text = config.data[key]
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          url: 'game://local/' + key,
          async text() {
            return text
          },
          async json() {
            try {
              return JSON.parse(text)
            } catch (e) {
              track('game_error')
              throw e
            }
          },
        }
      },
      H5Port: api,
      ontouchstart: null,
      ontouchmove: null,
      ontouchend: null,
    }
    if (config.rooms) {
      if (!host.localRoom || !host.localRandom) throw Error('当前工程只能在本机演练房间，需接入正式联机服务')
      globals.location.protocol = 'file:'
      globals.location.href = 'file:///index.html'
      globals.location.hostname = ''
      globals.BroadcastChannel = function (name) {
        const c = host.localRoom(String(name))
        channels.add(c)
        return c
      }
      globals.crypto = { getRandomValues: (a) => host.localRandom(a) }
    }
    if (config.rooms || config.query) {
      globals.URLSearchParams = class {
        constructor(q) {
          this.values = String(q)
            .replace(/^\?/, '')
            .split('&')
            .filter(Boolean)
            .map((s) => s.split('=').map((v) => decodeURIComponent(v.replace(/\+/g, ' '))))
        }
        get(k) {
          return this.values.find((v) => v[0] === k)?.[1] ?? null
        }
        has(k) {
          return this.values.some((v) => v[0] === k)
        }
      }
    }
    Object.assign(win, globals)
    const controls = config.touchLook
      ? require('./hp-touch.js')(document, emit, now, W, H, config.touchLook === 'arrows')
      : null
    events(win)
    events(document)
    function begin() {
      if (!running) {
        running = true
        track('game_start')
      }
    }
    function end() {
      if (running) {
        running = false
        track('game_finish')
      }
    }
    win.addEventListener('h5port:start', begin)
    win.addEventListener('h5port:finish', end)
    let field
    function handleInput(e) {
      if (!field) return
      const value = String(e.value ?? '')
      field.value = field.maxLength >= 0 ? value.slice(0, field.maxLength) : value
      emit(field, 'input', {})
      tree.touch()
    }
    function blurInput(node) {
      if (!field || (node && node !== field)) return
      const old = field
      field = null
      host.offKeyboardInput?.(handleInput)
      host.hideKeyboard?.()
      document.activeElement = document.body
      emit(old, 'change', {})
      emit(old, 'blur', {})
    }
    function focusInput(node) {
      if (node === field || node.disabled || node.readOnly) return
      blurInput()
      field = node
      document.activeElement = node
      host.onKeyboardInput?.(handleInput)
      host.showKeyboard?.({
        defaultValue: field.value || '',
        maxLength: field.maxLength > 0 ? field.maxLength : 140,
        multiple: field.tag === 'textarea',
        confirmType: 'done',
      })
      emit(field, 'focus', {})
    }
    let shopRefresh
    const pads = (config.touchKeys || []).map((code, i, a) => ({
      id: 'hp-key-' + code,
      tag: 'button',
      code,
      text:
        { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: '确认', Escape: '返回' }[
          code
        ] || code.replace(/^(Key|Digit)/, ''),
      x: W >= 700 ? W - 62 : Math.round((W - 60 * a.length) / 2) + i * 60,
      y: W >= 700 ? Math.round((H - 42 * a.length) / 2) + i * 42 : H - 41,
      width: 54,
      height: 34,
    }))
    const heldKeys = new Map()
    let activeOffer = () => false
    const incentive = config.incentive
      ? require('./hp-incentives.js')(
          config.incentive,
          port,
          host,
          win,
          ctx,
          W,
          H,
          fit ? null : sys.safeArea,
          reload,
          () => {
            if (replacing || lobby) return false
            const trigger = config.incentive.trigger
            if (!trigger) return true
            if (trigger.startsWith('seed:'))
              return (
                tree
                  .inspect()
                  .filter(
                    (n) =>
                      n.tag === 'button' &&
                      n.x >= 0 &&
                      n.y >= 0 &&
                      n.width > 0 &&
                      n.height > 0 &&
                      n.x + n.width <= W &&
                      n.y + n.height <= H &&
                      !/[¥￥€$]|删除|充值|支付|现金|实付|付费|购买钻石|checkout|cash|pay|subscribe/i.test(
                        n.text,
                      ) &&
                      ('seed:' + String(n.text).trim().replace(/\s+/g, ' ') + ' ').startsWith(trigger + ' '),
                  ).length === 1
              )
            if (trigger.startsWith('pixi:'))
              return inspectStage().some(
                (n) => n.tag === 'button' && 'pixi:' + n.text.trim().replace(/\s+/g, ' ') === trigger,
              )
            if (trigger.startsWith('scene:')) return activeOffer()
            return tree.inspect().some(
              (n) =>
                n.width > 0 &&
                n.height > 0 &&
                n.x < W &&
                n.y < H &&
                n.x + n.width > 0 &&
                n.y + n.height > 0 &&
                (trigger === 'id:' + n.id ||
                  trigger ===
                    'text:' +
                      String(n.text || '')
                        .trim()
                        .replace(/\s+/g, ' ')),
            )
          },
          spent,
          grantHistory,
        )
      : null
    function inspectComponents() {
      if (config.kind !== 'creator3' || host.__H5PortSimulation !== true) return
      try {
        const cc = win.cc
        return cc.director
          .getScene()
          .getComponentsInChildren(cc.Component)
          .map((c) => ({
            name: cc.js.getClassName(c),
            fields: Object.keys(c)
              .filter(
                (k) =>
                  /gold|coin|life|lives|level|heart|score|hp|energy|ammo|shield|money|cash|gems?|power|item|boost|ticket|wave|health|inventory/i.test(
                    k,
                  ) && Number.isSafeInteger(c[k]),
              )
              .slice(0, 20),
          }))
          .filter((x) => x.fields.length && !x.name.startsWith('cc.'))
          .slice(0, 24)
      } catch {
        return []
      }
    }
    const probes = new Map()
    function inspectRewards() {
      if (!probes.size || host.__H5PortSimulation !== true) return
      const results = []
      for (const [site, entry] of probes) {
        const state = {}
        for (const [name, get] of Object.entries(entry.getters)) {
          try {
            const v = get()
            if (
              typeof v === 'boolean' ||
              Number.isSafeInteger(v) ||
              (/score$/i.test(name) && Number.isFinite(v)) ||
              (typeof v === 'string' && v.length < 48)
            )
              state[name] = v
          } catch {}
        }
        if (Object.keys(state).length) results.push({ site, state, instances: entry.count })
      }
      return results
    }
    let endLayer
    let pixiApp
    function inspectStage() {
      if (!pixiApp) return []
      try {
        const view = pixiApp.view
        const rect = view?.getBoundingClientRect?.()
        if (!(rect?.width > 0 && rect.height > 0 && view.width > 0 && view.height > 0)) return []
        const sx = rect.width / view.width,
          sy = rect.height / view.height
        return stagePoints(pixiApp).map((n) => ({
          ...n,
          source: 'pixi',
          x: rect.left + n.x * sx,
          y: rect.top + n.y * sy,
          width: n.width * sx,
          height: n.height * sy,
        }))
      } catch {
        return []
      }
    }
    const scope = {
      captureStage(app) {
        if (
          config.kind === 'pixi' &&
          (host.__H5PortSimulation === true || config.incentive?.trigger?.startsWith('pixi:'))
        )
          pixiApp = app
      },
      inspectGame(site, getters) {
        if (host.__H5PortSimulation === true)
          probes.set(site, { getters, count: (probes.get(site)?.count || 0) + 1 })
      },
      recovering: () => !!incentive?.recovering(),
      endBefore: (actor) => new Set(actor.children?.list || []),
      endAfter(actor, known) {
        const nodes = (actor.children?.list || []).filter((n) => !known.has(n) && n.visible !== false)
        if (
          nodes.length &&
          nodes.length <= 80 &&
          nodes.some((n) =>
            /^(?:game\s*over|defeat|you lost|游戏结束|挑战失败)[!！]?$/i.test(String(n.text || '').trim()),
          )
        ) {
          endLayer = { actor, nodes }
        }
      },
      debited(result) {
        if (host.__H5PortSimulation === true) incentive?.debit()
        return result
      },
      shopView(refresh) {
        shopRefresh = refresh
      },
      hookGame(fields, after, active, actor, labels) {
        const r = config.incentive
        if (r?.recovery === 'scene')
          after.push(() => {
            if (
              !endLayer ||
              endLayer.actor !== actor ||
              !endLayer.nodes.every((n) => typeof n.setVisible === 'function' && n.scene === actor)
            )
              throw Error('未确认本次结算创建的场景图层')
            for (const n of endLayer.nodes) n.setVisible(false)
          })
        if (r?.trigger?.startsWith('scene:')) {
          const each = (visit) => {
            const list = [...(actor.children?.list || [])]
            for (let i = 0; i < list.length && i < 1500; i++) {
              const el = list[i]
              if (!el || el.visible === false || el.active === false || el.alpha === 0) continue
              if (visit(el)) return true
              if (Array.isArray(el.list)) list.push(...el.list)
            }
            return false
          }
          activeOffer = () =>
            each(
              (el) =>
                'scene:' +
                  String(el.text || '')
                    .trim()
                    .replace(/\s+/g, ' ') ===
                r.trigger,
            )
          after.push(() => {
            const key = Object.keys(r.add)[0]
            const value = fields[key][0]()
            each((el) => {
              if (typeof el.setText !== 'function') return
              for (const [a, b] of labels) if (el.text === a + r.when[key] + b) el.setText(a + value + b)
            })
          })
        } else if (r?.trigger && r.receiver) after.push(() => shopRefresh?.())
        incentive?.bind(fields, after, active)
      },
      focusInput,
      blurInput,
      ...win,
      gpu: config.kind === 'pixi' ? require('./hp-gpu.js') : undefined,
      events,
      register(map, callbacks) {
        inline = map
        for (const key in callbacks) if (typeof callbacks[key] === 'function') win[key] = callbacks[key]
      },
    }
    tree = createLayout(scope, host, { ...config, fitSafe: fit }, ctx, { width: W, height: H }, emit)
    Object.assign(document, {
      body: tree.body,
      head: tree.head,
      documentElement: tree.html,
      defaultView: win,
      hidden,
      visibilityState: hidden ? 'hidden' : 'visible',
      readyState: 'loading',
      fonts: { ready: Promise.resolve(), check: () => false },
      location: win.location,
      createElement: (t) => tree.make(t),
      createElementNS: (_, t) => tree.make(t),
      getElementById: (id) => tree.html.querySelector('#' + id),
      querySelector: (s) => (s === 'html' ? tree.html : tree.html.querySelector(s)),
      querySelectorAll: (s) => tree.html.querySelectorAll(s),
      getElementsByTagName: (s) => tree.html.querySelectorAll(s),
      getElementsByClassName: (k) => tree.html.querySelectorAll('.' + k),
      elementFromPoint: tree.hit,
      hasFocus: () => !hidden,
    })
    if (['cocos', 'creator3'].includes(config.kind))
      scope.cocos = require('./hp-cocos.js')(scope, config, emit)
    if (config.kind === 'creator3') scope.creator3 = require('./hp-creator3.js')(scope, config, emit)
    if (config.kind === 'laya' || config.kind === 'pixi') require('./hp-laya.js')(scope, config.kind)
    for (const [id, content] of config.blocks || []) {
      const n = tree.make('script')
      n.id = id
      n.hidden = true
      n.textContent = content
      tree.head.appendChild(n)
    }
    if (typeof GameGlobal !== 'undefined' && host.__H5PortSimulation === true)
      GameGlobal.__H5PortPoint = (key) => {
        let ref = win
        for (const field of key.split('.')) {
          if (!ref || !Object.prototype.hasOwnProperty.call(ref, field)) return null
          ref = ref[field]
        }
        const node = document.querySelector('canvas'),
          rect = node?.getBoundingClientRect()
        if (!rect || !Array.isArray(ref) || !ref.length) return null
        const target = ref.find((v) => Number.isFinite(v?.x) && Number.isFinite(v?.y))
        if (!target) return null
        return [
          left + Math.max(1, Math.min(W - 1, rect.left + (target.x * rect.width) / node.width)),
          top + Math.max(1, Math.min(H - 1, rect.top + (target.y * rect.height) / node.height)),
        ]
      }
    if (typeof GameGlobal !== 'undefined')
      GameGlobal.__H5PortInspect = () => ({
        ...stats,
        studio: host.__H5PortSimulation === true ? api.inspectGame?.() : undefined,
        incentive: incentive ? { ...incentive.read(), rect: shift(incentive.read().rect) } : undefined,
        visualHints:
          host.__H5PortSimulation === true && config.incentive?.intent === 'item'
            ? tree.visualHints()
            : undefined,
        components: inspectComponents(),
        probe: inspectRewards(),
        touchControls: controls?.stats,
        nodes: lobby ? [] : (controls?.nodes() || []).concat(tree.inspect(), inspectStage(), pads).map(shift),
      })
    function bindFinish() {
      if (!config.bindings.finishVisible) return
      const shown = tree.visible(config.bindings.finishVisible)
      if (!wasVisible && shown) end()
      wasVisible = shown
    }
    function launch() {
      if (loaded) return
      loaded = true
      run(scope)
      document.readyState = 'interactive'
      emit(document, 'readystatechange', {})
      emit(document, 'DOMContentLoaded', { bubbles: true })
      document.readyState = 'complete'
      emit(document, 'readystatechange', {})
      emit(win, 'load', {})
      track('game_ready')
    }
    const day = () => new Date(Date.now() + 28800000).toISOString().slice(0, 10)
    const rewardKey = 'hp-lobby:' + config.id + ':' + config.channel
    const startY = Math.max(62, Math.min(H * 0.46, H - 188))
    rewardY = startY + 64
    function menu() {
      ctx.save()
      ctx.fillStyle = '#122244'
      ctx.fillRect(0, 0, W, H)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      function text(t, y, size = 16, color = '#ffffff') {
        ctx.fillStyle = color
        ctx.font = 'bold ' + size + 'px sans-serif'
        ctx.fillText(t, W / 2, y, W - 22)
      }
      text(config.title, startY - 54, 22)
      text(port.ops.announcement || '', startY - 23, 13, '#b5ceff')
      ctx.fillStyle = '#9af4d6'
      ctx.fillRect(W * 0.13, startY, W * 0.74, 48)
      text('进入游戏', startY + 24, 17, '#132b34')
      if (granted || port.canReward()) {
        if (!granted) {
          ctx.fillStyle = '#304b80'
          ctx.fillRect(W * 0.13, rewardY, W * 0.74, 48)
          text('自愿看完视频领 ' + port.ops.multiplier + ' 枚徽章', rewardY + 24)
        }
        text(status || (granted ? '今日已领取' : '本机装饰奖励，每天可领一次'), rewardY + 69, 13, '#ffdc8e')
      }
      ctx.restore()
    }
    async function choose(x, y) {
      if (!menuShown || waiting || x < W * 0.13 || x > W * 0.87) return
      if (y >= startY && y <= startY + 48) {
        lobby = false
        track('lobby_enter')
        launch()
        return
      }
      if (granted || !port.canReward() || y < rewardY || y > rewardY + 48) return
      waiting = true
      try {
        const result = await port.rewarded()
        if (result.granted && result.attempt) {
          if (host.getStorageSync(rewardKey)?.day === day()) {
            granted = true
            return
          }
          const v = { day: day(), amount: port.ops.multiplier, attempt: result.attempt }
          host.setStorageSync(rewardKey, v)
          if (host.getStorageSync(rewardKey)?.attempt === result.attempt) {
            granted = true
            track('reward_grant', result.attempt)
            status = '已领取 ' + v.amount + ' 枚徽章'
          } else status = '本机无法保存，未发放'
        } else status = result.reason === 'skip' ? '已跳过，未发奖' : '视频不可用，未发奖'
      } catch {
        status = '本机无法保存，未发放'
      } finally {
        waiting = false
      }
    }
    const point = (t) => ({
      identifier: t.identifier ?? 0,
      clientX: (t.clientX ?? t.x) - left,
      clientY: (t.clientY ?? t.y) - top,
      pageX: (t.pageX ?? t.x ?? t.clientX) - left,
      pageY: (t.pageY ?? t.y ?? t.clientY) - top,
    })
    function touch(stage, p) {
      if (hidden || (!loaded && !lobby)) return
      const changed = Array.from(p.changedTouches || p.touches || [], point)
      if (!changed.length && (stage === 'cancel' || (stage === 'end' && !p.touches?.length)))
        controls?.release()
      for (const t of changed) {
        const id = t.identifier,
          x = t.clientX,
          y = t.clientY
        if (stage === 'start' && fit && (x < 0 || y < 0 || x >= W || y >= H)) continue
        if (stage === 'start') stats.touches++
        if (sidebar?.intercept(stage, id, x, y)) continue
        if (!lobby && incentive?.intercept(stage, id, x, y)) {
          touches.delete(id)
          if (incentive.paused) controls?.release()
          continue
        }
        if (!lobby && controls?.touch(stage, id, x, y)) continue
        if (!lobby && pads.length) {
          const pad =
            heldKeys.get(id) ||
            (stage === 'start' &&
              pads.find((k) => x >= k.x && x < k.x + k.width && y >= k.y && y < k.y + k.height))
          if (pad) {
            const code = pad.code
            const key = code.startsWith('Key') ? code.slice(3).toLowerCase() : code.replace(/^Digit/, '')
            const keyCode =
              {
                Enter: 13,
                Escape: 27,
                ArrowLeft: 37,
                ArrowUp: 38,
                ArrowRight: 39,
                ArrowDown: 40,
                Space: 32,
              }[code] || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0)
            const payload = { code, key, keyCode, which: keyCode }
            if (stage === 'start') {
              heldKeys.set(id, pad)
              emit(document, 'keydown', payload)
            }
            if (stage === 'end' || stage === 'cancel') {
              heldKeys.delete(id)
              emit(document, 'keyup', payload)
            }
            continue
          }
        }
        if (stage === 'start') touches.set(id, { n: lobby ? null : tree.hit(x, y), x, y })
        const existing = touches.get(id)
        if (!existing) continue
        if (stage === 'end' || stage === 'cancel') touches.delete(id)
        if (lobby) {
          if (stage === 'end') choose(x, y)
          continue
        }
        const node = existing.n
        if (!node) continue
        const name = { start: 'down', move: 'move', end: 'up', cancel: 'cancel' }[stage]
        const event = {
          ...t,
          touches: Array.from(p.touches || [], point),
          changedTouches: changed,
          targetTouches: Array.from(p.touches || [], point),
          timeStamp: now(),
          isPrimary: true,
          pointerType: 'touch',
          pointerId: id,
          buttons: name === 'up' ? 0 : 1,
          button: 0,
          which: 1,
        }
        const pass = config.engine || emit(node, 'touch' + stage, event)
        emit(node, 'pointer' + name, event)
        // Phaser's touch manager also subscribes to mouse emulation.
        // A Pixi view may bind both physical events to the same placement.
        // Send the touch and the engine pointer, never a second mouse placement.
        const dual =
          config.kind === 'pixi' &&
          handlers.get(node)?.touchstart?.size &&
          handlers.get(node)?.mousedown?.size
        if (pass && !dual && name !== 'cancel') emit(node, 'mouse' + name, event)
        if (stage === 'end' && Math.hypot(existing.x - x, existing.y - y) < 14) {
          bindFinish()
          if (config.bindings.startClick && node.closest(config.bindings.startClick)) begin()
          if ((node.tag === 'input' && node.type === 'text') || node.tag === 'textarea') focusInput(node)
          else blurInput()
          emit(node, 'click', event)
          tree.touch()
          bindFinish()
        }
      }
    }
    function visibility(h) {
      if (hidden === h) return
      hidden = h
      stats[h ? 'hide' : 'show']++
      if (h) blurInput()
      document.hidden = h
      document.visibilityState = h ? 'hidden' : 'visible'
      if (h) {
        touches.clear()
        sidebar?.reset()
        controls?.unlock()
      }
      emit(document, 'visibilitychange', {})
      emit(win, h ? 'blur' : 'focus', {})
    }
    function frame(t) {
      if (!hidden && !replacing) {
        if (lobby) menu()
        else if (loaded && !incentive?.paused) {
          const q = [...rafs]
          rafs.clear()
          for (const [, fn] of q) fn(t ?? now())
          ctx.clearRect(0, 0, W, H)
          tree.draw()
          controls?.draw(ctx, tree)
          if (pads.length) {
            ctx.save()
            ctx.font = 'bold 15px sans-serif'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            for (const k of pads) {
              ctx.fillStyle = '#17243e'
              ctx.fillRect(k.x, k.y, k.width, k.height)
              ctx.fillStyle = '#fff'
              ctx.fillText(k.text, k.x + k.width / 2, k.y + k.height / 2)
            }
            ctx.restore()
          }
          incentive?.draw()
          bindFinish()
        }
        if (lobby || loaded) sidebar?.draw(ctx)
        stats.frames++
      }
    }
    if (lobby) {
      try {
        granted = host.getStorageSync(rewardKey)?.day === day()
      } catch {}
      menuShown = true
    } else launch()
    return { touch, frame, visibility }
  }
}
