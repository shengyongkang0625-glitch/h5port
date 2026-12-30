// A deliberately small layout tree for canvas game controls. No WebView.
module.exports = function layout(env, host, config, ctx, view, emit) {
  const W = view.width,
    H = view.height
  const dom = !!config.dom
  const installBlend = config.blend ? require('./lightfold-blend.js') : null
  function adaptCanvas(canvas) {
    if (!installBlend) return canvas
    const original = canvas.getContext
    const get = function (type, ...args) {
      const result = original.call(canvas, type, ...args)
      return type === '2d' ? installBlend(host, result) : result
    }
    try {
      Object.defineProperty(canvas, 'getContext', { value: get, configurable: true, writable: true })
    } catch {
      try {
        canvas.getContext = get
      } catch {}
    }
    return canvas
  }
  // Return a native drawImage source, never a wrapper or a node in the hit tree.
  if (config.offscreen) {
    const buffers = new WeakSet()
    env.OffscreenCanvas = env.window.OffscreenCanvas = class OffscreenCanvas {
      constructor(width, height) {
        width = Math.trunc(Number(width))
        height = Math.trunc(Number(height))
        if (!(width >= 0 && height >= 0 && width <= 16384 && height <= 16384 && width * height <= 24e6))
          throw new RangeError('离屏画布尺寸无效或超过 2400 万像素')
        const canvas = host.createOffscreenCanvas?.({ type: '2d', width, height }) || host.createCanvas()
        canvas.width = width
        canvas.height = height
        buffers.add(canvas)
        return adaptCanvas(canvas)
      }
      static [Symbol.hasInstance](v) {
        return buffers.has(v)
      }
    }
  }
  // Scene navigation stays in memory. Only fragments can change the local URL.
  if (config.history) {
    const location = env.location
    const stack = [{ state: null, hash: location.hash }]
    let index = 0
    const navigate = (hash) => {
      location.hash = hash
      location.href = location.href.split('#')[0] + hash
    }
    const change = (state, url, push) => {
      if (url && !String(url).startsWith('#')) throw Error('小游戏内导航只接受本页锚点')
      const hash = url ? String(url) : location.hash
      if (push) stack.length = ++index
      stack[index] = { state, hash }
      navigate(hash)
    }
    env.history = env.window.history = {
      get length() {
        return stack.length
      },
      get state() {
        return stack[index].state
      },
      pushState(state, _, url) {
        change(state, url, true)
      },
      replaceState(state, _, url) {
        change(state, url, false)
      },
      go(delta) {
        const next = index + Math.trunc(delta)
        if (!stack[next] || next === index) return
        index = next
        const { state, hash } = stack[index]
        navigate(hash)
        emit(env.window, 'popstate', { state, bubbles: false })
      },
      back() {
        this.go(-1)
      },
      forward() {
        this.go(1)
      },
    }
  }
  let HTMLButtonElement
  if (dom) {
    HTMLButtonElement = class extends env.HTMLElement {}
    class HTMLIFrameElement extends env.HTMLElement {}
    class SVGElement extends env.HTMLElement {}
    const types = { HTMLButtonElement, HTMLIFrameElement, SVGElement, EventTarget: env.Element }
    Object.assign(env, types)
    Object.assign(env.window, types)
    Object.assign(env.document, {
      nodeType: 9,
      nodeName: '#document',
      createTextNode(value) {
        const text = make('#text')
        text.nodeType = 3
        text.nodeName = '#text'
        prop(
          text,
          'nodeValue',
          () => text.textContent,
          (v) => {
            text.textContent = v
          },
        )
        text.nodeValue = value
        return text
      },
    })
  }
  const camel = (k) =>
    k.trim().startsWith('--') ? k.trim() : k.trim().replace(/-([a-z])/g, (_, v) => v.toUpperCase())
  // Expand font at declaration time so a later size override (e.g. in a media
  // query) keeps the face, weight and line height from the shorthand.
  function fontParts(value) {
    const m =
      /^(.*?)((?:clamp|min|max|calc)\([^()]+\)|[\d.]+(?:px|rem|em|vw|vh|cqw|cqh|%))(?:\s*\/\s*([^\s]+))?\s+(.+)$/.exec(
        value,
      )
    if (!m) return
    return {
      fontStyle: m[1].match(/\b(italic|oblique)\b/)?.[0] || 'normal',
      fontWeight: m[1].match(/\b(bold|[1-9]\d{1,2}|1000)\b/)?.[0] || '400',
      fontSize: m[2],
      lineHeight: m[3] || 'normal',
      fontFamily: m[4],
    }
  }
  function declarations(text) {
    const obj = {}
    for (const part of text.split(';')) {
      const i = part.indexOf(':')
      if (i <= 0) continue
      const key = camel(part.slice(0, i))
      const value = part
        .slice(i + 1)
        .replace(/!important/gi, '')
        .trim()
      if (key === 'font') Object.assign(obj, fontParts(value))
      else obj[key] = value
    }
    return obj
  }
  const scrollable =
    dom ||
    (!config.webgl &&
      !config.engine &&
      /(?:canvas[^{]*\{[^}]*max-width|body[^{]*\{[^}]*overflow-y\s*:\s*(?:auto|scroll))/i.test(config.css))
  const rules = [],
    pseudoRules = [],
    important = []
  const classes = new Map()
  let ruleOrder = 0
  const cascade = (a, b) => a.weight - b.weight || a.order - b.order
  const vars = Object.create(null)
  // The current mini-game viewport is fixed, with a coarse touch pointer.
  function mediaMatches(query) {
    return String(query)
      .toLowerCase()
      .split(',')
      .some((part) => {
        if (/\bprint\b/.test(part)) return false
        for (const [, key, value] of part.matchAll(/\(([\w-]+)\s*:\s*([^)]*)\)/g)) {
          const dimension = key.match(/^(min|max)-(height|width)$/)
          if (dimension) {
            const size = dimension[2] === 'width' ? W : H
            if (dimension[1] === 'min' ? size < num(value, size) : size > num(value, size)) return false
          } else {
            const expected = {
              orientation: W > H ? 'landscape' : 'portrait',
              pointer: 'coarse',
              'any-pointer': 'coarse',
              hover: 'none',
              'any-hover': 'none',
              'prefers-reduced-motion': 'no-preference',
            }
            if (expected[key] !== value.trim()) return false
          }
        }
        return true
      })
  }
  env.matchMedia = env.window.matchMedia = (media) => {
    const result = { media, matches: mediaMatches(media) }
    env.events(result)
    result.addListener = (fn) => result.addEventListener('change', fn)
    result.removeListener = (fn) => result.removeEventListener('change', fn)
    return result
  }
  function resolve(value, scope = vars) {
    for (let i = 0; i < 4 && value.includes('var('); i++)
      value = value.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, key, def) => scope[key] ?? def ?? '')
    return value.replace(
      /calc\(([.\d]+)(rem|px)?\s*([*/])\s*([.\d]+)\)/g,
      (_, a, unit, op, b) => String(op === '*' ? a * b : a / b) + (unit || ''),
    )
  }
  function css(text) {
    if (dom) text = text.replace(/@(?:import|layer)\s+[^;{}]+;/g, '')
    text = text.replace(/\/\*[\s\S]*?\*\//g, '')
    let i = 0
    while (i < text.length) {
      const start = text.indexOf('{', i)
      if (start < 0) break
      const key = text.slice(i, start).trim()
      let n = 1,
        end = start + 1
      while (n && end < text.length) {
        const t = text[end++]
        if (t === '{') n++
        if (t === '}') n--
      }
      const body = text.slice(start + 1, end - 1)
      if (dom && key.startsWith('@layer')) css(body)
      else if (key.startsWith(':root')) {
        for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) vars[m[1]] = m[2].trim()
      } else if (key.startsWith('@media')) {
        if (dom) {
          const minRange = key.match(/width\s*>=\s*([.\d]+)(rem|px)/i)
          const maxRange = key.match(/width\s*<=?\s*([.\d]+)(rem|px)/i)
          if (
            (minRange && W < num(minRange[1] + minRange[2], W)) ||
            (maxRange && W > num(maxRange[1] + maxRange[2], W))
          ) {
            i = end
            continue
          }
        }
        if (mediaMatches(key)) css(body)
      } else if (!key.startsWith('@')) {
        for (let sel of key.match(/(?:\\.|[^,])+/g) || []) {
          sel = sel.trim()
          if (/(?:^|;)\s*display\s*:\s*none\s*!important/i.test(body)) important.push(sel)
          if (dom && /^\.(?:[\w-]|\\.)+$/.test(sel)) {
            const name = sel.slice(1).replace(/\\(.)/g, '$1')
            const style = declarations(
              body.replace(/(--[\w-]+)\s*:([^;]*)/g, (_, k, v) =>
                ['--tw-gradient-from', '--tw-gradient-via', '--tw-gradient-to'].includes(k)
                  ? k.slice(5) + ':' + v
                  : k.startsWith('--tw-')
                    ? ''
                    : k + ':' + v,
              ),
            )
            if (!classes.has(name)) classes.set(name, [])
            classes.get(name).push({ style, weight: 10, order: ruleOrder++ })
            continue
          }
          const pseudo = sel.match(/::?(before|after)$/)
          if (pseudo) sel = sel.slice(0, -pseudo[0].length)
          if (!sel || sel.replace(/:disabled\b|:not\((?:[.#][\w-]+|:first-child)\)/g, '').includes(':'))
            continue
          sel = sel.replace(/:disabled\b/g, '[disabled]')
          const list = pseudo ? pseudoRules : rules
          list.push({
            sel,
            pseudo: pseudo?.[1],
            style: declarations(body),
            order: ruleOrder++,
            weight:
              (sel.match(/#/g) || []).length * 100 +
              (sel.match(/[.\[]/g) || []).length * 10 +
              (sel.match(/(?:^|\s)[a-z][\w-]*/gi) || []).length,
          })
        }
      }
      i = end
    }
  }
  css(config.css)
  rules.sort(cascade)
  pseudoRules.sort(cascade)
  const textOnly = (t) =>
    t.replace(
      /&(?:amp|gt|lt|nbsp|quot);/g,
      (x) => ({ '&amp;': '&', '&gt;': '>', '&lt;': '<', '&nbsp;': ' ', '&quot;': '"' })[x],
    )
  const attrs = (s) => {
    const a = Object.create(null)
    for (const m of s.matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))
      a[m[1]] = textOnly(m[2] ?? m[3] ?? m[4] ?? '')
    return a
  }
  function one(node, part) {
    if (!node || !node.lightfold) return false
    if (part === ':first-child') return node.up?.kids[0] === node
    // Check attribute presence separately from its value. Empty attributes are present.
    if (part.includes('[')) {
      let ok = true
      part = part.replace(/\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\]/g, (_, key, d, q, raw) => {
        const value = d ?? q ?? raw
        const actual = node.getAttribute(key)
        if (actual == null || (value != null && String(actual) !== value)) ok = false
        return ''
      })
      if (!ok) return false
    }
    const tags = part.match(/^[\w-]+/)
    if (tags && node.tag !== tags[0].toLowerCase()) return false
    if (!/^(?:[\w-]+|\*)?(?:[.#][\w-]+)*$/.test(part)) return false
    return [...part.matchAll(/([.#])([\w-]+)/g)].every(([, t, k]) =>
      t === '#' ? node.id === k : node.classList.contains(k),
    )
  }
  function matches(node, selector) {
    if (!selector) return false
    return String(selector)
      .split(',')
      .some((sel) => {
        const tokens = sel.trim().replace(/\s*\+\s*(?![^\[]*\])/g, ' + ').split(/\s+/)
        let n = node
        const test = (el, s) => {
          const without = s.replace(/:not\(([^)]+)\)/g, '')
          if (!one(el, without)) return false
          return ![...s.matchAll(/:not\(([^)]+)\)/g)].some((m) => one(el, m[1]))
        }
        if (!test(n, tokens.pop())) return false
        while (tokens.length) {
          const t = tokens.pop()
          if (t === '+') {
            const siblings = n.up?.kids
            if (!siblings || !tokens.length) return false
            n = siblings[siblings.indexOf(n) - 1]
            if (!n || !test(n, tokens.pop())) return false
            continue
          }
          n = n.up
          while (n && !test(n, t)) n = n.up
          if (!n) return false
        }
        return true
      })
  }
  function each(node) {
    return node.kids.flatMap((c) => [c, ...each(c)])
  }
  function label(n) {
    return n.parts.map((x) => (typeof x === 'string' ? x : x.tag === 'br' ? '\n' : label(x))).join('')
  }
  // Inline descendants are painted as a single text run. Preserve spaces at
  // markup boundaries and omit responsive children hidden by the stylesheet.
  function inlineText(n) {
    return n.parts
      .map((part) => {
        if (typeof part === 'string') return part
        if (part.tag === 'br') return '\n'
        if (part.hidden || part.style.display === 'none') return ''
        if (part.tag === 'small') {
          let display
          for (const r of rules) if (r.style.display && matches(part, r.sel)) display = r.style.display
          if (display === 'none' && !part.style.display) return ''
        }
        return inlineText(part)
      })
      .filter(Boolean)
      .join(' ')
      .replace(/ *\n */g, '\n')
  }
  const set = (o, k, v) => {
    try {
      Object.defineProperty(o, k, { value: v, writable: true, configurable: true })
    } catch {}
  }
  const prop = (o, k, get, setter) => {
    try {
      Object.defineProperty(o, k, { get, set: setter, configurable: true })
    } catch {}
  }
  let needs = true,
    main,
    front = [],
    building = false
  function touch() {
    needs = true
  }
  const events = env.events
  function make(tag, a = Object.create(null)) {
    tag = String(tag).toLowerCase()
    if (tag === 'img') return new env.Image()
    const n =
      tag === 'canvas'
        ? adaptCanvas(host.createCanvas())
        : !dom
          ? {}
          : tag === 'button'
            ? new HTMLButtonElement()
            : new env.HTMLElement()
    const style = new Proxy(
      {},
      {
        set(obj, key, v) {
          if (key === 'cssText') {
            Object.assign(obj, declarations(v))
            touch()
          } else if (obj[key] !== v) {
            obj[key] = v
            touch()
          }
          return true
        },
      },
    )
    {
      set(style, 'setProperty', (k, v) => {
        style[camel(k)] = v
      })
      set(style, 'removeProperty', (k) => {
        delete style[camel(k)]
        touch()
      })
      set(style, 'getPropertyValue', (k) => style[camel(k)] || '')
    }
    Object.assign(style, declarations(a.style || ''))
    const base = {
      lightfold: true,
      tag,
      tagName: tag.toUpperCase(),
      nodeName: tag.toUpperCase(),
      nodeType: 1,
      kids: [],
      parts: [],
      up: null,
      id: a.id || '',
      className: a.class || '',
      style,
      attrs: a,
      box: null,
      dataset: new Proxy(Object.create(null), {
        set(obj, key, v) {
          if (typeof key !== 'string') return false
          const name = 'data-' + key.replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase())
          obj[key] = a[name] = String(v)
          touch()
          return true
        },
        deleteProperty(obj, key) {
          const name = 'data-' + key.replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase())
          delete a[name]
          delete obj[key]
          touch()
          return true
        },
      }),
      ownerDocument: env.document,
      tabIndex: 0,
      focus() {},
      blur() {},
      setPointerCapture() {},
      releasePointerCapture() {},
      hasPointerCapture() {
        return false
      },
      contains(child) {
        return n === child || each(n).includes(child)
      },
      append(...items) {
        for (const item of items)
          if (typeof item === 'string') n.parts.push(item)
          else n.appendChild(item)
        touch()
      },
      prepend(...items) {
        for (const item of items.reverse()) n.insertBefore(item, n.kids[0])
      },
      replaceChildren(...items) {
        n.innerHTML = ''
        n.append(...items)
      },
      appendChild(child) {
        if (child.up) child.up.removeChild(child)
        if (!child.lightfold) return child
        n.parts.push(child)
        n.kids.push(child)
        child.up = n
        touch()
        return child
      },
      insertAdjacentHTML(where, text) {
        const wrapper = make('div')
        parse(wrapper, String(text))
        const owner = where === 'afterend' || where === 'beforebegin' ? n.up : n
        if (!owner || !['beforebegin', 'afterend', 'afterbegin', 'beforeend'].includes(where))
          throw Error('invalid insertion')
        const place =
          where === 'beforebegin'
            ? n
            : where === 'afterend'
              ? owner.kids[owner.kids.indexOf(n) + 1]
              : where === 'afterbegin'
                ? owner.kids[0]
                : null
        for (const node of [...wrapper.parts])
          owner.insertBefore(
            typeof node === 'string' ? Object.assign(make('span'), { textContent: node }) : node,
            place,
          )
        touch()
      },
      insertBefore(child, before) {
        if (before == null) return n.appendChild(child)
        if (child === before) return child
        if (!n.kids.includes(before)) throw Error('节点不在容器内')
        if (child.up) child.up.removeChild(child)
        n.parts.splice(n.parts.indexOf(before), 0, child)
        n.kids.splice(n.kids.indexOf(before), 0, child)
        child.up = n
        touch()
        return child
      },
      removeChild(child) {
        n.parts = n.parts.filter((v) => v !== child)
        n.kids = n.kids.filter((v) => v !== child)
        child.up = null
        touch()
        return child
      },
      remove() {
        n.up?.removeChild(n)
      },
      querySelectorAll(s) {
        return each(n).filter((v) => matches(v, s))
      },
      querySelector(s) {
        return n.querySelectorAll(s)[0] || null
      },
      matches(s) {
        return matches(n, s)
      },
      closest(s) {
        let u = n
        while (u && !matches(u, s)) u = u.up
        return u
      },
      getAttribute(k) {
        return n.attrs[k] ?? null
      },
      hasAttribute(k) {
        return k in n.attrs
      },
      removeAttribute(k) {
        delete n.attrs[k]
        if (k === 'hidden') n.hidden = false
        if (k.startsWith('data-')) delete n.dataset[camel(k.slice(5))]
        touch()
      },
      setAttribute(k, v) {
        n.attrs[k] = v
        if (k === 'class') n.className = v
        else if (k === 'hidden') n.hidden = true
        else if (k === 'style') n.style.cssText = v
        else if (k.startsWith('data-')) n.dataset[camel(k.slice(5))] = String(v)
        else if (['width', 'height', 'id'].includes(k)) n[k] = v
        touch()
      },
      getBoundingClientRect() {
        if (!building) layoutNow()
        const b = n.box || { x: 0, y: 0, width: n.width || W, height: n.height || H }
        return { ...b, left: b.x, top: b.y, bottom: b.y + b.height, right: b.x + b.width }
      },
      getClientRects() {
        layoutNow()
        return n.box ? [n.getBoundingClientRect()] : []
      },
      scrollIntoView(options) {
        layoutNow()
        if (!n.box) return
        let panel = n.up
        while (panel && !panel.lightfoldScrollLimit) panel = panel.up
        const origin = panel?.box?.y || 0
        const remaining = (panel?.box?.height || H) - n.box.height
        const offset = options?.block === 'center' ? remaining / 2 : options?.block === 'end' ? remaining : 0
        const delta = n.box.y - origin - offset
        if (panel) {
          panel.scrollTop = Math.min(panel.lightfoldScrollLimit, Math.max(0, panel.scrollTop + delta))
          touch()
        } else if (scrollable) env.window.scrollTo(0, scroll + delta)
      },
      click() {
        if (n.disabled) return
        if (emit(n, 'click', {}) && tag === 'input') n.focus()
      },
    }
    for (const k in base) set(n, k, base[k])
    events(n, set)
    if (tag === 'dialog') {
      prop(
        n,
        'open',
        () => 'open' in a,
        (v) => {
          if (v) n.setAttribute('open', '')
          else n.removeAttribute('open')
        },
      )
      set(n, 'show', () => {
        n.open = true
      })
      set(n, 'showModal', n.show)
      set(n, 'close', (v) => {
        if (!n.open) return
        if (v !== undefined) n.returnValue = String(v)
        n.open = false
        emit(n, 'close', { bubbles: false })
      })
    }
    if (['button', 'select', 'option'].includes(tag)) {
      prop(
        n,
        'disabled',
        () => 'disabled' in a,
        (v) => {
          if (v) n.setAttribute('disabled', '')
          else n.removeAttribute('disabled')
        },
      )
    }
    if (tag === 'option') {
      prop(
        n,
        'value',
        () => String(a.value ?? label(n)),
        (v) => n.setAttribute('value', String(v)),
      )
    }
    if (tag === 'select') {
      let selected
      prop(n, 'options', () => n.kids.filter((k) => k.tag === 'option'))
      prop(
        n,
        'selectedIndex',
        () => {
          const opts = n.options
          if (selected !== undefined) return opts.indexOf(selected)
          const marked = opts.findIndex((k) => k.hasAttribute('selected'))
          return marked < 0 ? opts.findIndex((k) => !k.disabled) : marked
        },
        (i) => {
          selected = n.options[i] ?? null
          touch()
        },
      )
      prop(
        n,
        'value',
        () => n.options[n.selectedIndex]?.value ?? '',
        (value) => {
          n.selectedIndex = n.options.findIndex((k) => k.value === String(value))
        },
      )
    }
    if (tag === 'input' || tag === 'textarea') {
      let value = null
      prop(
        n,
        'value',
        () => value ?? (tag === 'textarea' ? label(n) : String(a.value ?? '')),
        (v) => {
          value = String(v ?? '').replace(tag === 'textarea' ? /\r/g : /[\r\n]/g, '')
          touch()
        },
      )
      for (const key of ['placeholder', 'type', 'name']) {
        prop(
          n,
          key,
          () => String(a[key] ?? (key === 'type' ? 'text' : '')),
          (v) => n.setAttribute(key, String(v)),
        )
      }
      for (const key of ['disabled', 'readOnly', 'checked']) {
        const attr = key.toLowerCase()
        prop(
          n,
          key,
          () => attr in a,
          (v) => (v ? n.setAttribute(attr, '') : n.removeAttribute(attr)),
        )
      }
      prop(
        n,
        'maxLength',
        () => (/^\d+$/.test(a.maxlength) ? Number(a.maxlength) : -1),
        (v) => n.setAttribute('maxlength', String(v)),
      )
      set(n, 'focus', () => {
        if (!n.disabled && !n.readOnly && n.type === 'text') env.focusInput?.(n)
      })
      set(n, 'blur', () => env.blurInput?.(n))
    }
    if (dom && (tag === 'select' || tag === 'input')) {
      n.addEventListener('click', (e) => {
        if (e.defaultPrevented || n.disabled) return
        if (tag === 'select') {
          const opts = n.options,
            start = n.selectedIndex
          let next = start
          for (let i = 1; i <= opts.length; i++) {
            const j = (start + i) % opts.length
            if (!opts[j].disabled) {
              next = j
              break
            }
          }
          if (start === next) return
          n.selectedIndex = next
        } else if (n.type === 'checkbox') n.checked = !n.checked
        else return
        emit(n, 'input', {})
        emit(n, 'change', {})
      })
    }
    for (const k in a) if (k.startsWith('data-')) n.dataset[camel(k.slice(5))] = a[k]
    let className = a.class || '',
      hidden = 'hidden' in a
    prop(
      n,
      'hidden',
      () => hidden,
      (v) => {
        hidden = !!v
        if (hidden) n.attrs.hidden = ''
        else delete n.attrs.hidden
        touch()
      },
    )
    prop(
      n,
      'className',
      () => className,
      (v) => {
        if (className !== v) {
          className = v
          touch()
        }
      },
    )
    set(n, 'classList', {
      contains(k) {
        return n.className.split(/\s+/).includes(k)
      },
      add(...keys) {
        for (const k of keys) if (!this.contains(k)) n.className = (n.className + ' ' + k).trim()
      },
      remove(...keys) {
        n.className = n.className
          .split(/\s+/)
          .filter((k) => !keys.includes(k))
          .join(' ')
      },
      toggle(k, force) {
        const v = force ?? !this.contains(k)
        if (v) this.add(k)
        else this.remove(k)
        return v
      },
    })
    let html = ''
    prop(
      n,
      'innerHTML',
      () => html,
      (v) => {
        html = String(v)
        if (dom) for (const child of n.kids) child.up = null
        n.kids = []
        n.parts = []
        parse(n, html)
        touch()
      },
    )
    for (const k of ['innerText', 'textContent'])
      prop(
        n,
        k,
        () => label(n),
        (v) => {
          if (n.kids.length || label(n) !== String(v)) {
            if (dom) for (const child of n.kids) child.up = null
            n.kids = []
            n.parts = [String(v)]
            touch()
          }
        },
      )
    if (dom) {
      prop(n, 'lastChild', () => n.kids[n.kids.length - 1] || null)
      prop(n, 'nextSibling', () => n.up?.kids[n.up.kids.indexOf(n) + 1] || null)
      prop(n, 'previousSibling', () => n.up?.kids[n.up.kids.indexOf(n) - 1] || null)
      set(n, 'namespaceURI', 'http://www.w3.org/1999/xhtml')
      set(n, 'setAttributeNS', (_, k, v) => n.setAttribute(k, v))
      set(n, 'removeAttributeNS', (_, k) => n.removeAttribute(k))
    }
    prop(n, 'parentNode', () => n.up)
    prop(n, 'parentElement', () => n.up)
    prop(n, 'children', () => n.kids)
    prop(n, 'childNodes', () => n.kids)
    prop(n, 'firstChild', () => n.kids[0] || null)
    prop(n, 'firstElementChild', () => n.kids.find((child) => child.nodeType === 1) || null)
    prop(n, 'lastElementChild', () => {
      for (let i = n.kids.length - 1; i >= 0; i--) if (n.kids[i].nodeType === 1) return n.kids[i]
      return null
    })
    for (const t of ['Width', 'Height']) {
      const size = () => n.getBoundingClientRect()[t.toLowerCase()]
      prop(n, 'offset' + t, size)
      prop(n, 'client' + t, size)
    }
    if (tag === 'canvas') {
      if (a.width) n.width = +a.width
      if (a.height) n.height = +a.height
    }
    return n
  }
  function parse(parent, html) {
    let p = parent
    for (const m of html.matchAll(/<!--[\s\S]*?-->|<\/?[\w-]+\b(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+/g)) {
      const token = m[0]
      if (token.startsWith('<!--')) continue
      if (token.startsWith('</')) {
        if (p !== parent) p = p.up
        continue
      }
      if (token.startsWith('<')) {
        const tag = token.match(/^<([\w-]+)/)[1].toLowerCase()
        const n = make(tag, attrs(token.slice(tag.length + 1, -1)))
        p.appendChild(n)
        if (n.lightfold && !['br', 'img', 'hr', 'input', 'link', 'meta'].includes(tag) && !token.endsWith('/>'))
          p = n
      } else if (token.trim()) p.parts.push(textOnly(token.trim()))
    }
  }
  const body = make('body'),
    html = make('html'),
    head = make('head')
  html.appendChild(head)
  html.appendChild(body)
  parse(body, config.body)
  function num(s, base, def = 0, em = 16) {
    if (s == null || s === '' || /^(?:auto|max-content|min-content|fit-content)$/.test(s)) return def
    s = String(s)
    if (s.startsWith('calc(')) {
      const value = s.slice(5, -1).replace(/env\(safe-area-inset-[a-z]+\)/g, '0')
      // Keep scalar CSS multiplication numeric without evaluating source text.
      const scaled = /^\s*([+-]?(?:\d*\.)?\d+)\s*\*\s*([+-]?[.\d]+(?:px|%|em|rem|vw|vh)?)\s*$/.exec(value)
      if (scaled) return Number(scaled[1]) * num(scaled[2], base, def, em)
      const product = /^\s*([+-]?[.\d]+(?:px|%|em|rem|vw|vh))((?:\s*[*/]\s*[.\d]+)+)\s*$/.exec(value)
      if (product) {
        let length = num(product[1], base, def, em)
        for (const [, op, factor] of product[2].matchAll(/([*/])\s*([.\d]+)/g))
          length = op === '*' ? length * Number(factor) : length / Number(factor)
        return Number.isFinite(length) ? length : def
      }
      if (/^[.\d%a-z\s+-]+$/i.test(value))
        return value.split(/\s+(?=[+-])/).reduce((sum, term) => sum + num(term.replace(/\s/g, ''), base), 0)
    }
    if (/^max\(/.test(s)) return num(s.slice(4).split(',')[0], base)
    if (/^min\(/.test(s))
      return Math.min(
        ...s
          .slice(4, -1)
          .split(',')
          .map((v) => {
            const arg = v.trim()
            // CSS math functions allow an implicit calc(), e.g. min(100% - 2rem, 480px).
            return num(/^[.\d%a-z]+(?:\s+[+-]\s+[.\d%a-z]+)+$/i.test(arg) ? 'calc(' + arg + ')' : arg, base, def, em)
          }),
      )
    if (s.startsWith('clamp(')) {
      const values = s
        .slice(6, -1)
        .split(',')
        .map((v) => num(v.trim(), base))
      if (values.length === 3) return Math.max(values[0], Math.min(values[2], values[1]))
    }
    if (s.endsWith('rem')) return parseFloat(s) * 16
    if (s.endsWith('em')) return parseFloat(s) * em
    if (s.endsWith('%')) return (parseFloat(s) * base) / 100
    if (s.endsWith('vw') || s.endsWith('cqw')) return (parseFloat(s) * W) / 100
    if (s.endsWith('vh') || s.endsWith('cqh')) return (parseFloat(s) * H) / 100
    return parseFloat(s) || 0
  }
  function edges(s, key) {
    const a = String(s[key] || 0).match(/(?:[^()\s]+|\((?:[^()]|\([^()]*\))*\))+/g) || []
    return ['Top', 'Right', 'Bottom', 'Left'].map((d, i) =>
      num(s[key + d] || a[i] || a[i % 2] || a[0], W, 0, s.size),
    )
  }
  function wrapRows(flow, width, gap, rowGap) {
    let line,
      top = 0
    for (const child of flow) {
      if (!line || line.width + gap + child.outerW > width) {
        if (line) top += line.height + rowGap
        line = { top, width: 0, height: 0, count: 0 }
      }
      child.line = line
      line.width += child.outerW + (line.count++ ? gap : 0)
      line.height = Math.max(line.height, child.outerH)
    }
    return line ? line.top + line.height : 0
  }
  function gridTracks(s, width, gap) {
    if (s.display !== 'grid' || !s.gridTemplateColumns) return
    const columns = s.gridTemplateColumns
      .replace(/minmax\(0,\s*([.\d]+fr)\)/g, '$1')
      .replace(/repeat\((\d+),\s*([.\d]+(?:fr|px))\)/g, (_, count, col) =>
        (col + ' ').repeat(Math.min(64, Number(count))),
      )
      .trim()
      .split(/\s+/)
    if (columns.some((col) => !/^[.\d]+(?:fr|px|%)$/.test(col))) return
    let free = width - (columns.length - 1) * gap,
      units = 0
    for (const col of columns) {
      if (col.endsWith('fr')) units += parseFloat(col)
      else free -= num(col, width)
    }
    return columns.map((col) =>
      col.endsWith('fr') ? (Math.max(0, free) * parseFloat(col)) / (units || 1) : num(col, width),
    )
  }
  let styles
  function styleFor(n) {
    if (n.anonymous) return n.style || {}
    if (styles.has(n)) return styles.get(n)
    const s = {}
    const matched = rules.filter((r) => matches(n, r.sel))
    if (dom) {
      // Index simple classes for speed, then merge in CSS cascade order. A
      // contextual selector can reveal a dialog hidden by its base class.
      for (const name of n.className.split(/\s+/)) {
        const group = classes.get(name)
        if (group) matched.push(...group)
      }
      matched.sort(cascade)
    }
    for (const rule of matched) Object.assign(s, rule.style)
    for (const [key, value] of Object.entries(n.style)) if (value !== '' && value != null) s[key] = value
    styles.set(n, s)
    return s
  }
  // Literal generated content stays in the display list. It never enters
  // querySelector, textContent, event dispatch or the live children array.
  function generated(n) {
    if (n.anonymous || !pseudoRules.length || ['canvas', 'svg', 'input'].includes(n.tag)) return
    const styles = {}
    for (const rule of pseudoRules)
      if (matches(n, rule.sel)) Object.assign((styles[rule.pseudo] ??= {}), rule.style)
    const result = {}
    for (const [key, style] of Object.entries(styles)) {
      const literal = /^(['"])([^\\]*)\1$/.exec(style.content)
      if (!literal || style.display === 'none' || style.maskImage || style.WebkitMaskImage) continue
      // Generated grid and flex items are blockified even when content is empty.
      const block = style.display === 'block' || ['grid', 'flex'].includes(n.computed.display)
      if (!literal[2] && style.position !== 'absolute' &&
          !(block && style.width && (style.height || style.aspectRatio))) continue
      result[key] = { tag: '#text', anonymous: true, parts: [literal[2]], kids: [], up: n, attrs: {}, style }
    }
    return result
  }
  // Commas inside rgb()/rgba() belong to the color, not to the layer list.
  function layers(value) {
    let start = 0,
      depth = 0
    const result = []
    for (let i = 0; i < value.length; i++) {
      if (value[i] === '(') depth++
      else if (value[i] === ')') depth--
      else if (!depth && value[i] === ',') {
        result.push(value.slice(start, i).trim())
        start = i + 1
      }
    }
    result.push(value.slice(start).trim())
    return result
  }
  function shadows(value, s) {
    if (!value || value === 'none') return
    return layers(value)
      .reverse()
      .map((layer) => {
        const parts = layer.match(/(?:[^\s()]+|\([^()]*\))+/g) || []
        const lengths = parts.filter((v) => /^[-.\d]/.test(v)).map((v) => num(v, W, 0, s.size))
        const [dx, dy, blur = 0, spread = 0] = lengths
        const color = parts.find((v) => !/^[-.\d]/.test(v) && v !== 'inset') || s.color
        if (!lengths.every(Number.isFinite) || lengths.length < 2 || blur > 0) return
        return { dx, dy, spread, color, inset: parts.includes('inset') }
      })
      .filter(Boolean)
  }
  function build(n, up, aw, ah, side = false, reflow = 0) {
    const s = {
      color: up.color,
      fontSize: up.fontSize,
      fontWeight: up.fontWeight,
      fontStyle: up.fontStyle,
      fontFamily: up.fontFamily,
      lineHeight: up.lineHeight,
      letterSpacing: up.letterSpacing,
      whiteSpace: up.whiteSpace,
      WebkitTextStroke: up.WebkitTextStroke,
      textShadow: up.textShadow,
      dropShadow: n.anonymous ? up.dropShadow : undefined,
      pointerEvents: up.pointerEvents,
      inert: up.inert || n.up?.disabled || 'inert' in n.attrs,
      ...styleFor(n),
    }
    if (s.display === 'inline-flex') s.display = 'flex'
    if (s.display === 'inline-grid') s.display = 'grid'
    if (s.fontFamily === 'inherit') s.fontFamily = up.fontFamily
    if (s.font) Object.assign(s, fontParts(s.font))
    if (dom) {
      // Plain rectangular tables share a column plan across header and body.
      // Reserve space for each inline action before wrapping the remaining text.
      if (n.tag === 'table') {
        const rows = n.querySelectorAll('tr')
        const count = rows[0]?.kids.length
        if (
          count &&
          rows.every(
            (r) =>
              r.kids.length === count &&
              r.kids.every((k) => !k.hasAttribute('rowspan') && !k.hasAttribute('colspan')),
          )
        ) {
          const widths = Array(count).fill(5)
          for (const row of rows)
            row.kids.forEach((cell, i) => {
              const actions = cell.kids.filter((k) => k.tag === 'button')
              const content = actions.length ? actions.length * 12 : Math.min(15, label(cell).length + 1)
              widths[i] = Math.max(widths[i], content)
            })
          s.columns = widths.map((v) => v + 'fr').join(' ')
        }
      } else if (['thead', 'tbody', 'tfoot'].includes(n.tag)) s.columns = up.columns
      else if (n.tag === 'tr' && up.columns && !s.display) {
        s.display = 'grid'
        s.gridTemplateColumns = up.columns
        s.alignItems = 'center'
      } else if (n.tag === 'td' && n.kids.length && n.kids.every((k) => k.tag === 'button') && !s.display) {
        s.display = 'flex'
        s.flexWrap = 'wrap'
        // Preserve inline alignment when using flex to wrap a cell's buttons.
        if ((s.textAlign || up.textAlign) === 'right') s.justifyContent ??= 'flex-end'
      }
      for (const key of ['padding', 'margin']) {
        if (s[key + 'Inline']) {
          s[key + 'Left'] ??= s[key + 'Inline']
          s[key + 'Right'] ??= s[key + 'Inline']
        }
        if (s[key + 'Block']) {
          s[key + 'Top'] ??= s[key + 'Block']
          s[key + 'Bottom'] ??= s[key + 'Block']
        }
      }
      if (s.borderWidth || s.borderLeftWidth)
        s.border = (s.borderWidth || s.borderLeftWidth) + ' solid ' + (s.borderColor || s.color)
      if (s.border?.startsWith('0 ')) delete s.border
      if (s.gradientFrom) s.background = s.gradientVia || s.gradientFrom
      if (s.marginInline === 'auto' && s.maxWidth) s.alignSelf = 'center'
      if (!s.color || s.color === 'inherit') s.color = up.color
      if (!s.fontSize || s.fontSize === 'inherit') s.fontSize = up.fontSize
      if (!s.fontWeight || s.fontWeight === 'inherit') s.fontWeight = up.fontWeight
      if (!s.textAlign) s.textAlign = up.textAlign
    }
    if (important.some((sel) => matches(n, sel))) s.display = 'none'
    if (side && /^h[1-6]$/.test(n.tag)) {
      s.fontWeight ??= '700'
      s.fontSize = Math.max(16, num(s.fontSize, aw))
    }
    if (side && n.tag === 'button') {
      if (!s.background && !s.backgroundColor) {
        s.background = '#f3f3f7'
        s.color = '#242330'
      }
      s.borderRadius ??= '6px'
      s.padding ??= '10px 6px'
      s.width ??= '100%'
    }
    const input = ['input', 'textarea', 'select'].includes(n.tag)
    const checkbox = n.tag === 'input' && n.type === 'checkbox'
    if (input) {
      if (n.type === 'hidden') return null
      if (!s.backgroundColor && !s.background) {
        s.backgroundColor = '#fff'
        s.color = '#182238'
      }
      s.border ??= '1px solid #8291a7'
      s.padding ??= '8px'
      s.width ??= String(Math.min(aw, checkbox ? 34 : 180))
      s.height ??= checkbox ? '34px' : '40px'
    }
    let scope = up.scope || vars
    for (const key in s)
      if (key.startsWith('--')) {
        if (scope === (up.scope || vars)) scope = Object.create(scope)
        scope[key] = s[key]
      }
    if (scope !== vars) s.scope = scope
    for (const key in s)
      if (typeof s[key] === 'string' && s[key].includes('var(')) s[key] = resolve(s[key], scope)
    if (s.color === 'inherit') s.color = up.color
    if (s.borderRadius === 'inherit') s.borderRadius = up.borderRadius
    if (s.display === 'grid' && (s.placeItems === 'center' || s.placeContent === 'center') && !s.gridTemplateColumns) {
      s.alignItems = 'center'
      s.justifyContent = 'center'
    }
    // Only pass supported numeric color adjustments to a capable 2D context.
    const filter = /^(?:(?:saturate|brightness)\([.\d]+%?\)\s*)+$/.test(s.filter || '') ? s.filter : ''
    s.colorFilter = [up.colorFilter, filter].filter(Boolean).join(' ')
    s.alpha = (up.alpha ?? 1) * (s.opacity == null ? 1 : Number(s.opacity))
    n.computed = s
    if (
      n.tag === 'noscript' ||
      (n.tag === 'dialog' && !n.open) ||
      s.display === 'none' ||
      s.visibility === 'hidden' ||
      /scale\(\s*0(?:\.0*)?\s*\)/.test(s.transform || '') ||
      n.hidden
    )
      return null
    const absolute = s.position === 'absolute' || s.position === 'fixed'
    const flex = s.display === 'flex'
    const { before, after } = generated(n) || {}
    const content = [before, after].some((node) => node && node.style.position !== 'absolute')
    const mixed = (content || n.kids.length) && n.parts.some((part) => typeof part === 'string')
    const inlineRow =
      mixed && !flex && !n.kids.some((child) => /^(block|flex|grid)$/.test(styleFor(child).display))
    const row = (flex && s.flexDirection !== 'column') || inlineRow
    if (inlineRow) {
      s.alignItems ??= 'center'
      if (n.tag === 'button') s.justifyContent ??= 'center'
    }
    const twoLineButton = !flex && n.tag === 'button' && n.kids.some((k) => k.tag === 'small')
    const parentSize = up.size || 15
    const size = Math.min(
      twoLineButton ? 12 : Infinity,
      num(s.fontSize, parentSize, parentSize, parentSize) || parentSize,
    )
    s.size = size
    s.fontSize = size + 'px'
    s.shadows = shadows(s.boxShadow, s)
    s.dropShadow = s.filter?.match(/^drop-shadow\((.+)\)$/)?.[1] || s.dropShadow
    s.textShadows = shadows(s.textShadow || s.dropShadow, s)
    if (s.WebkitTextStroke) {
      const stroke = String(s.WebkitTextStroke).trim()
      const width = stroke.match(/^(?:clamp\([^)]+\)|[^\s]+)/)?.[0] || ''
      s.strokeWidth = num(width, W, 0, size)
      s.strokeColor = stroke.slice(width.length).trim() || s.color
    }
    const font =
      (s.fontStyle === 'italic' || s.fontStyle === 'oblique' ? 'italic ' : '') +
      (s.fontWeight || '400') +
      ' ' +
      size +
      'px ' +
      (s.fontFamily || 'sans-serif')
    const spacing = num(s.letterSpacing, size, 0, size)
    s.letterSpacing = spacing + 'px'
    const gaps = String(s.gap || 0).split(/\s+/)
    const rowGap = num(s.rowGap ?? gaps[0], ah),
      columnGap = num(s.columnGap ?? gaps[1] ?? gaps[0], aw)
    const p = edges(s, 'padding'),
      m = edges(s, 'margin'),
      gap = row ? columnGap : rowGap
    if (s.border && s.border !== 'none') {
      const bw = num(s.borderWidth || s.border.split(/\s+/)[0], aw, 0, size)
      if (bw > 0) for (let i = 0; i < 4; i++) p[i] += bw
      s.borderSize = bw
    }
    for (const [i, edge] of ['Top', 'Right', 'Bottom', 'Left'].entries()) {
      const side = s['border' + edge]
      if (!side) continue
      const width = num(side.split(/\s+/)[0], W, 0, size)
      if (width > 0) {
        p[i] += width
        const color = side.match(/(?:[\w-]+\([^)]*\)|\S+)\s*$/)?.[0] || s.color
        ;(s.edges ??= []).push({ i, width, color })
      }
    }
    let w = num(s.width, aw, -1),
      h = num(s.height, ah, -1)
    const svg = n.tag === 'svg' && n.attrs.viewBox && typeof iconPath === 'function'
    if (svg) {
      if (w < 0) w = num(n.attrs.width, aw, size)
      if (h < 0) h = num(n.attrs.height, ah, w)
    }
    if (n === body) {
      w = W
      h = H
    }
    if (n.tag === 'canvas') {
      if (n === main) {
        if (config.engine || config.kind === 'pixi') {
          const scale = Math.min(W / n.width, H / n.height)
          w = n.width * scale
          h = n.height * scale
        } else {
          const hasCssWidth = w >= 0
          if (!hasCssWidth) w = W
          if (h < 0) {
            const ratio = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(s.aspectRatio || '')
            if (ratio && +ratio[1] > 0 && +ratio[2] > 0) h = (w * Number(ratio[2])) / Number(ratio[1])
            else if ((hasCssWidth || s.maxWidth) && n.width > 0 && n.height > 0)
              h = (Math.min(w, num(s.maxWidth, aw, w)) * n.height) / n.width
            else h = H
          }
        }
      } else {
        // A CSS length on one axis scales the other by the backing store's
        // intrinsic ratio. Do not stretch a scaled HUD sprite to native height.
        if (w >= 0 && h < 0 && n.width > 0) h = (w * n.height) / n.width
        else if (h >= 0 && w < 0 && n.height > 0) w = (h * n.width) / n.height
        if (w < 0) w = Math.min(aw, n.width)
        if (h < 0) h = Math.min(ah, n.height)
      }
    }
    if (s.inset !== undefined) {
      const values = s.inset.split(/\s+/)
      for (const [i, d] of ['top', 'right', 'bottom', 'left'].entries())
        s[d] ??= values[i] || values[i % 2] || values[0]
    }
    if (w < 0 && s.left != null && s.right != null) w = aw - num(s.left, aw) - num(s.right, aw)
    if (h < 0 && s.top != null && s.bottom != null) h = ah - num(s.top, ah) - num(s.bottom, ah)
    const maxWidth = s.maxWidth && s.maxWidth !== 'none' ? num(s.maxWidth, aw, aw) : Infinity
    // A flex column stretches its items in the cross axis. Positioned children
    // do not contribute an intrinsic width, even if they fill the whole item.
    if (
      !dom &&
      w < 0 &&
      !absolute &&
      up.display === 'flex' &&
      up.flexDirection === 'column' &&
      (s.alignSelf || up.alignItems || 'stretch') === 'stretch' &&
      s.flex
    )
      w = Math.max(0, aw - m[1] - m[3])
    if (
      dom &&
      w < 0 &&
      !up.shrinkWrap &&
      !(up.alignItems === 'center' && up.flexDirection === 'column' && !n.kids.length) &&
      !absolute &&
      !['span', 'button', '#text'].includes(n.tag) &&
      !(up.display === 'flex' && up.flexDirection !== 'column' && !s.maxWidth && !s.minHeight)
    )
      w = aw
    if (
      dom &&
      w < 0 &&
      !absolute &&
      (up.shrinkWrap || (up.display === 'flex' && up.flexDirection !== 'column'))
    )
      s.shrinkWrap = true
    w = Math.min(w, maxWidth)
    const inner = Math.max(1, Math.min(w >= 0 ? w : aw, maxWidth) - p[1] - p[3])
    const ratio = /^(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?$/.exec(s.aspectRatio || '')
    if (w >= 0 && h < 0 && ratio && +ratio[1] > 0 && Number(ratio[2] ?? 1) > 0)
      h = (w * Number(ratio[2] ?? 1)) / Number(ratio[1])
    if (s.gridTemplateRows && !s.gridTemplateColumns && s.display === 'grid') s.gridTemplateColumns = '1fr'
    const tracks = gridTracks(s, inner, columnGap)
    const iconButton = n.tag === 'button' && n.kids.some((k) => k.tag === 'svg')
    const glyph =
      iconButton && typeof iconPath === 'function' && n.kids.find((k) => k.tag === 'svg' && k.attrs.viewBox)
    // A vertical icon + caption has two flex items, not an inline text run.
    const stacked = glyph && flex && !row && n.kids.some((k) => k.tag !== 'svg')
    const icon = !stacked && glyph && build(glyph, s, inner, h < 0 ? ah : h)
    const iconWidth = icon ? icon.outerW : 0
    const simple =
      !content &&
      (svg ||
        input ||
        n.kids.length === 0 ||
        (iconButton && !stacked) ||
        (!flex &&
          n.kids.every(
            (k) =>
              ['#text', 'span', 'br', 'b', 'kbd', 'em', 'strong', 'small', 'i'].includes(k.tag) &&
              !/^(?:block|inline-block|(?:inline-)?(?:flex|grid))$/.test(styleFor(k).display) &&
              !/^(absolute|fixed)$/.test(styleFor(k).position) &&
              !(k.kids.length && k.querySelector('svg,canvas')),
          )))
    if ('letterSpacing' in ctx) ctx.letterSpacing = s.letterSpacing
    const lines = []
    if (input) {
      ctx.font = font
      let text = n.type === 'password' ? '•'.repeat(n.value.length) : n.value
      if (checkbox) text = n.checked ? '☑' : '☐'
      if (n.tag === 'select') text = (n.options[n.selectedIndex]?.textContent || '') + '  ▾'
      if (!text) {
        text = n.placeholder
        s.alpha *= 0.65
      }
      const chars = Array.from(text)
      let low = 0,
        high = chars.length
      while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        const run = n.value ? chars.slice(-mid) : chars.slice(0, mid)
        if (ctx.measureText(run.join('')).width <= inner) low = mid
        else high = mid - 1
      }
      lines.push((n.value ? chars.slice(chars.length - low) : chars.slice(0, low)).join(''))
    } else if (iconButton && !stacked && !icon && !label(n)) {
      const hint = n.attrs['aria-label'] || n.attrs.title || ''
      if (hint) {
        lines.push(hint.trim().split(/\s+/)[0])
        if (w < 0 && h > 0) w = h
      }
    } else if (simple && label(n)) {
      ctx.font = font
      // Keep short hints on their own line in touch buttons.
      const text =
        !dom && (n.tag === 'button' || n.kids.some((k) => k.tag === 'strong'))
          ? n.parts
              .map((part) => {
                if (typeof part === 'string') return part
                if (part.tag === 'br') return '\n'
                return inlineText(part)
              })
              .join(twoLineButton ? '\n' : n.kids.length > 3 && s.textAlign === 'right' ? '\n' : ' ')
          : !dom && n.kids.length
            ? inlineText(n)
            : dom && n.kids.length
              ? inlineText(n)
              : label(n)
      for (const line of (icon ? text.trim() : text).split('\n')) {
        if (s.whiteSpace === 'nowrap' || ctx.measureText(line).width <= inner * (twoLineButton ? 1.2 : 1))
          lines.push(line)
        else if (
          (side || dom || /^h[1-6]$/.test(n.tag) || /^[\x20-\x7e]+$/.test(line)) &&
          /\s/.test(line) &&
          line.split(/\s+/).every((word) => ctx.measureText(word).width <= inner)
        ) {
          let run = ''
          for (const word of line.trim().split(/\s+/)) {
            if (run && ctx.measureText(run + ' ' + word).width > inner) {
              lines.push(run)
              run = ''
            }
            run += (run ? ' ' : '') + word
          }
          if (run) lines.push(run)
        } else {
          let run = ''
          for (const ch of line) {
            if (run && ctx.measureText(run + ch).width > inner) {
              lines.push(run)
              run = ''
            }
            run += ch
          }
          if (run) lines.push(run)
        }
      }
    }
    // Bare text alongside an icon is an anonymous item in the formatting
    // context. It has no DOM identity and must not intercept taps.
    const children = []
    const parts = simple ? [] : n.parts
    for (let child of before || after ? [before, ...parts, after] : parts) {
      if (!child) continue
      if (typeof child === 'string') {
        if (!child.trim()) continue
        child = { tag: '#text', anonymous: true, parts: [child], kids: [], up: n, attrs: {} }
      }
      const entry = build(child, s, inner, h < 0 ? ah : h, side, reflow)
      if (entry) children.push(entry)
    }
    const flow = children.filter((c) => !c.absolute),
      space = Math.max(0, flow.length - 1) * gap
    if ((dom || w >= 0) && row && flow.length > 1 && reflow < 3 && s.flexWrap !== 'wrap') {
      const grow = (c) => Number.parseFloat(c.s.flexGrow ?? c.s.flex ?? 0) || 0
      const total = flow.reduce((sum, c) => sum + Math.max(0, grow(c)), 0)
      const free = inner - space - flow.reduce((sum, c) => sum + (grow(c) > 0 ? 0 : c.outerW), 0)
      if (total && free > 0)
        for (const c of flow) {
          if (grow(c) <= 0) continue
          const size = Math.min((free * grow(c)) / total, num(c.s.maxWidth, inner, Infinity))
          if (!Number.isFinite(size) || size < 1) continue
          const rebuilt = build(c.n, s, size, h < 0 ? ah : h, side, reflow + 1)
          if (rebuilt) Object.assign(c, rebuilt)
          c.w = Math.max(0, size - c.m[1] - c.m[3])
          c.outerW = size
        }
    }
    if (reflow < 3 && dom && row && s.flexWrap !== 'wrap' && flow.length > 1) {
      // Flex items share the remaining inline space before overflowing a narrow screen.
      const deficit = flow.reduce((sum, c) => sum + c.outerW, space) - inner
      if (deficit > 0) {
        const target = flow
          .filter((c) => !c.s.width && c.s.flexShrink !== '0' && c.n.tag !== 'button')
          .sort((a, b) => b.w - a.w)[0]
        if (target && target.w > deficit) {
          const limit = target.w - deficit
          const rebuilt = build(target.n, s, limit, h < 0 ? ah : h, side, reflow + 1)
          if (rebuilt) Object.assign(target, rebuilt)
        }
      }
    }
    let gridHeight = 0,
      centeredTracks = false
    if (tracks && flow.length) {
      const areas = (s.gridTemplateAreas || '').replace(/['"]/g, ' ').trim().split(/\s+/)
      const cols = tracks.length,
        occupied = new Set(),
        heights = []
      if (w < 0 && up.display === 'flex' && up.flexDirection !== 'column') {
        const widest = Math.max(
          0,
          ...flow.filter((c) => c.s.width && !c.s.width.endsWith?.('%')).map((c) => c.outerW),
        )
        // A single auto-sized grid with fixed tracks has its own intrinsic
        // width, even when it overflows the centered flex row's padding.
        if (
          dom &&
          !absolute &&
          up.justifyContent === 'center' &&
          up.flexWrap !== 'wrap' &&
          n.up?.kids.length === 1 &&
          !s.flex &&
          !s.flexGrow &&
          !s.flexBasis &&
          !s.maxWidth &&
          !s.minWidth &&
          !/(?:fr|%)/.test(s.gridTemplateColumns)
        ) {
          w = tracks.reduce((sum, size) => sum + size, 0) + columnGap * (cols - 1) + p[1] + p[3]
          centeredTracks = true
        } else if (widest && tracks.every((size) => size > widest)) {
          tracks.fill(widest)
          w = widest * cols + columnGap * (cols - 1) + p[1] + p[3]
        }
      }
      const order = [...flow].sort((a, b) => Number(!!b.s.gridRow) - Number(!!a.s.gridRow))
      for (const item of order) {
        const col = parseInt(item.s.gridColumn) - 1
        const start = Math.min(128, Math.max(0, (parseInt(item.s.gridRow) || 1) - 1))
        const rows = Math.max(
          1,
          Math.min(64, parseInt(String(item.s.gridRow ?? '').split('/')[1]) - start - 1 || 1),
        )
        let cell = areas.indexOf(item.s.gridArea)
        if (cell < 0) {
          const fixed = col >= 0 && col < cols
          cell = start * cols + (fixed ? col : 0)
          while (occupied.has(cell)) cell += fixed ? cols : 1
        }
        for (let k = 0; k < rows; k++) occupied.add(cell + k * cols)
        const i = cell % cols,
          j = Math.floor(cell / cols)
        const track = tracks[i]
        if (item.w > track || item.s.width == null || item.s.width === '100%') {
          const rebuilt = reflow < 3 && build(item.n, s, Math.max(1, track), h < 0 ? ah : h, side, reflow + 1)
          if (rebuilt) Object.assign(item, rebuilt)
          item.w = Math.max(0, track - item.m[1] - item.m[3])
          item.outerW = track
          if (!item.s.height && Number(item.s.aspectRatio) > 0) {
            item.h = item.w / Number(item.s.aspectRatio)
            item.outerH = item.h + item.m[0] + item.m[2]
          }
        }
        item.cell = { x: tracks.slice(0, i).reduce((v, a) => v + a + columnGap, 0), j }
        if (rows === 1) heights[j] = Math.max(heights[j] || 0, item.outerH)
      }
      const explicitRows =
        s.gridTemplateRows &&
        gridTracks(
          { display: 'grid', gridTemplateColumns: s.gridTemplateRows },
          Math.max(0, h - p[0] - p[2]),
          rowGap,
        )
      if (explicitRows && (h > 0 || !s.gridTemplateRows.includes('fr'))) {
        for (let j = 0; j < explicitRows.length; j++) heights[j] = Math.max(heights[j] || 0, explicitRows[j])
      } else if (h > 0 && heights.length > 0) {
        const add =
          Math.max(0, h - p[0] - p[2] - (heights.length - 1) * rowGap - heights.reduce((a, b) => a + b, 0)) /
          heights.length
        for (let j = 0; j < heights.length; j++) heights[j] = (heights[j] || 0) + add
      }
      for (const item of flow) {
        const { j } = item.cell
        if (heights[j] > item.outerH && !item.s.height && (!s.alignItems || s.alignItems === 'stretch')) {
          item.outerH = heights[j]
          item.h = Math.max(0, item.outerH - item.m[0] - item.m[2])
          // A nested implicit row grid inherits the allocated track.
          if (
            item.children.length &&
            item.children.every((child) => child.cell?.j === 0 && !child.s.height)
          ) {
            for (const child of item.children) {
              child.h = item.h
              child.outerH = item.h
            }
          }
        }
        item.cell.y = heights.slice(0, j).reduce((v, a) => v + a, j * rowGap)
        if (s.alignItems === 'center') item.cell.y += Math.max(0, ((heights[j] || 0) - item.outerH) / 2)
        gridHeight = Math.max(gridHeight, item.cell.y + item.outerH)
      }
      if (w < 0) w = Math.min(aw, inner + p[1] + p[3])
      if (h < 0) h = gridHeight + p[0] + p[2]
    }
    ctx.font = font
    if ('letterSpacing' in ctx) ctx.letterSpacing = s.letterSpacing
    const lh =
      s.lineHeight && /^[.0-9]+$/.test(s.lineHeight)
        ? size * Number(s.lineHeight)
        : num(s.lineHeight, size, 0, size) || size * 1.4
    if (w < 0)
      w = Math.min(
        aw,
        maxWidth,
        Math.max(
          0,
          iconWidth,
          ...lines.map((l) => ctx.measureText(l).width + iconWidth),
          row ? flow.reduce((a, v) => a + v.outerW, space) : Math.max(0, ...flow.map((c) => c.outerW)),
        ) +
          p[1] +
          p[3],
      )
    // A static wrapper with positioned-only children does not establish a containing block.
    if (
      (config.kind === 'three' ||
        (!s.transform && !s.width && !s.height && !s.padding && !s.border && !s.background &&
          !s.backgroundColor && !s.minWidth && !s.minHeight && n.tag !== 'button' &&
          children.some((c) => !c.n.anonymous))) &&
      !absolute &&
      children.length &&
      !flow.length &&
      s.position !== 'relative'
    ) {
      s.passThrough = true
      if (!w) w = aw
      if (h < 0) h = ah
    }
    const wrap = row && s.flexWrap === 'wrap'
    const rowHeight = wrap
      ? wrapRows(flow, w - p[1] - p[3], gap, rowGap)
      : Math.max(0, ...flow.map((c) => c.outerH))
    if (h < 0)
      h =
        (row ? rowHeight : flow.reduce((a, v) => a + v.outerH, space)) +
        p[0] +
        p[2] +
        Math.max(icon ? icon.outerH : 0, lines.length * lh)
    w = Math.max(0, num(s.minWidth, aw), w)
    h = Math.max(num(s.minHeight, ah), h)
    if (!dom && row && s.minWidth) {
      const free = w - p[1] - p[3] - flow.reduce((sum, c) => sum + c.outerW, space)
      const grow = (c) => Math.max(0, parseFloat(c.s.flexGrow ?? c.s.flex) || 0)
      const total = flow.reduce((sum, c) => sum + grow(c), 0)
      if (free > 0 && total)
        for (const item of flow) {
          const add = (free * grow(item)) / total
          item.w += add
          item.outerW += add
        }
    }
    if (tracks && /^(auto|scroll)$/.test(s.overflowY || s.overflow) && s.maxHeight && s.maxHeight !== 'none')
      h = Math.min(h, num(s.maxHeight, ah, h))
    // Generated insets on a shrink-to-fit control depend on the final box,
    // not the available space offered by the containing viewport.
    for (const child of children) {
      if (!child.absolute || !child.n.anonymous) continue
      const q = child.s
      if (!q.width && q.left != null && q.right != null)
        child.w = Math.max(0, w - num(q.left, w) - num(q.right, w))
      if (!q.height && q.top != null && q.bottom != null)
        child.h = Math.max(0, h - num(q.top, h) - num(q.bottom, h))
    }
    return {
      n,
      s,
      font,
      size,
      lh,
      lines,
      svg,
      icon,
      children,
      row,
      centeredTracks,
      p,
      m,
      gap,
      w,
      h,
      absolute,
      outerW: w + m[1] + m[3],
      outerH: h + m[0] + m[2],
    }
  }
  // Keep local overflow separate from page scrolling. The clip travels with
  // each flattened draw entry so hit testing and painting use the same bounds.
  function place(el, x, y, clip = null, transforms = null, isolated = null) {
    el.clip = clip
    const { n, w, h, s, children, p, row, gap } = el
    if (scrollable && s.position === 'fixed') y += scroll
    if (!clip && scrollable && n !== body && s.position !== 'fixed') extent = Math.max(extent, y + h + scroll)
    if (n === main && (config.engine || config.kind === 'pixi')) {
      x = (W - w) / 2
      y = (H - h) / 2
    }
    const offset = String(s.translate || '')
      .trim()
      .split(/\s+/)
    x += num(offset[0] || 0, w)
    y += num(offset[1] || 0, h)
    const t = s.transform || ''
    const translate = t.match(/translate\(\s*([^,)]+),\s*([^)]+)\)/)
    x += num(translate?.[1] || t.match(/translateX\(([^)]+)/)?.[1], w, 0, s.size)
    y += num(translate?.[2] || t.match(/translateY\(([^)]+)/)?.[1], h, 0, s.size)
    // The flattened display list needs the same ancestor transforms for
    // painting and for inverse mapping a pointer into the local box.
    if (ctx.transform && /rotate|skew/.test(t)) {
      const [ox, oy] = (s.transformOrigin || '50% 50%').split(/\s+/)
      const cx = x + num(ox, w, w / 2),
        cy = y + num(oy, h, h / 2)
      for (const [, kind, angle] of t.matchAll(/(rotate|skewX?|skewY)\(([-.\d]+)deg\)/g)) {
        const rad = (Number(angle) * Math.PI) / 180
        if (!Number.isFinite(rad)) continue
        const a = kind === 'rotate' ? Math.cos(rad) : 1
        const b = kind === 'rotate' ? Math.sin(rad) : kind === 'skewY' ? Math.tan(rad) : 0
        const c = kind === 'rotate' ? -b : kind === 'skewY' ? 0 : Math.tan(rad)
        const matrix = [a, b, c, a, cx - a * cx - c * cy, cy - b * cx - a * cy]
        transforms = [...(transforms || []), matrix]
      }
    }
    el.transforms = transforms
    n.box = { x, y, width: w, height: h }
    front.push(el)
    const ownerIndex = front.length - 1
    const stacking = s.isolation === 'isolate' || (s.transform && s.transform !== 'none') ||
      (s.position && s.position !== 'static' && s.zIndex != null && s.zIndex !== 'auto')
    if (stacking) isolated = front.length
    // Negative layers within a new stacking context paint above its background
    // and below its inline content. Keep a single interactive node.
    if (stacking && (el.lines.length || el.icon) &&
        children.some((c) => c.n.anonymous && Number(c.s.zIndex) < 0)) {
      front[ownerIndex] = { ...el, n: { box: n.box, anonymous: true }, lines: [], icon: null }
      front.push({ ...el, s: { ...s, background: null, backgroundColor: null, gradientFrom: null,
        shadows: null, borderSize: 0, edges: null } })
    }
    const flow = children.filter((c) => !c.absolute)
    const aw = w - p[1] - p[3],
      ah = h - p[0] - p[2]
    let extra = (row ? aw : ah) - flow.reduce((a, c) => a + (row ? c.outerW : c.outerH), 0)
    const local = n !== body && !row && /^(auto|scroll)$/.test(s.overflowY || s.overflow)
    const overflow =
      local && flow.some((c) => c.cell)
        ? Math.max(0, ...flow.map((c) => (c.cell?.y ?? 0) + c.outerH)) - ah
        : gap * Math.max(0, flow.length - 1) - extra
    n.lightfoldScrollLimit = local ? Math.max(0, overflow) : 0
    if (local) {
      n.scrollTop = Math.max(0, Math.min(n.lightfoldScrollLimit, n.scrollTop || 0))
      clip = { top: Math.max(y, clip?.top ?? 0), bottom: Math.min(y + h, clip?.bottom ?? H) }
    }
    if ((dom || local) && !(flow.length === 1 && flow[0].centeredTracks)) extra = Math.max(0, extra)
    const spacing = s.justifyContent === 'space-between' ? extra / Math.max(1, flow.length - 1) : gap
    let pos = s.justifyContent === 'center' ? (extra - spacing * Math.max(0, flow.length - 1)) / 2 : 0
    for (const child of children) {
      const { s: q, m } = child
      let cx = 0,
        cy = 0
      if (child.absolute) {
        cx = q.left != null ? num(q.left, w) : q.right != null ? w - child.w - num(q.right, w) : 0
        cy = q.top != null ? num(q.top, h) : q.bottom != null ? h - child.h - num(q.bottom, h) : 0
      } else if (child.cell) {
        cx = p[3] + child.cell.x
        cy = p[0] + child.cell.y
      } else if (child.line) {
        const line = child.line,
          free = Math.max(0, aw - line.width)
        const offset = s.justifyContent === 'center' ? free / 2 : s.justifyContent === 'flex-end' ? free : 0
        const between = s.justifyContent === 'space-between' ? free / Math.max(1, line.count - 1) : 0
        line.next ??= offset
        cx = p[3] + line.next
        cy = p[0] + line.top + (s.alignItems === 'center' ? (line.height - child.outerH) / 2 : 0)
        line.next += child.outerW + gap + between
      } else {
        const center =
          (dom && q.alignSelf === 'center') ||
          s.alignItems === 'center' ||
          (s.display !== 'flex' && s.textAlign === 'center')
        cx = p[3] + (row ? pos : center ? (aw - child.outerW) / 2 : 0)
        const baseline = s.display !== 'flex' && q.display === 'inline-block' && !q.verticalAlign
        cy =
          p[0] +
          (!row
            ? pos
            : baseline
              ? ah - child.outerH
              : s.alignItems === 'center'
                ? (ah - child.outerH) / 2
                : 0)
        pos += (row ? child.outerW : child.outerH) + spacing
      }
      child.x = x + cx + m[3]
      child.y = y + cy + m[0]
    }
    // Stacking affects paint and pointer hits, never the flow coordinates.
    // Positioned siblings at equal stack level paint in source order.
    const positioned = (c) =>
      Number(c.absolute || c.s.passThrough || c.s.position === 'relative' || c.s.position === 'sticky')
    const paint = children
      .slice()
      .sort((a, b) => num(a.s.zIndex, 0) - num(b.s.zIndex, 0) || positioned(a) - positioned(b))
    for (const child of paint) {
      place(child, child.x, child.y - (local ? n.scrollTop : 0), clip, transforms, isolated)
      // A generated decoration with negative z-index belongs underneath the
      // other items in the nearest isolated stacking context.
      if (child.n.anonymous && Number(child.s.zIndex) < 0)
        front.splice(isolated ?? ownerIndex, 0, front.pop())
    }
  }
  let scroll = 0,
    extent = H
  const safe =
    !config.fitSafe &&
    config.kind === 'pixi' &&
    (host.getWindowInfo?.() ?? host.getSystemInfoSync?.())?.safeArea
  // An aspect-fitted canvas is already centered independently of its HTML wrapper.
  // Flow static siblings into its unused margins, keeping the game's hit map intact.
  function placeSurroundings(root) {
    if (config.kind !== 'pixi' || !main) return false
    const chain = [],
      groups = [[], []],
      overlays = []
    let el = root
    while (el.n !== main) {
      const i = el.children.findIndex((c) => c.n.contains?.(main))
      if (i < 0) return false
      chain.push(el)
      for (const [j, child] of el.children.entries()) {
        if (j === i) continue
        if (child.absolute) overlays.push(child)
        else groups[Number(j > i)].push([child.n, el.s])
      }
      el = el.children[i]
    }
    if (!groups[0].length && !groups[1].length) return false
    const left = (W - el.w) / 2,
      top = (H - el.h) / 2
    const x0 = safe?.left ?? 0,
      x1 = safe?.right ?? W
    const y0 = safe?.top ?? 0,
      y1 = safe?.bottom ?? H
    const horizontal = left > top
    const regions = horizontal
      ? [
          [x0, y0, left - x0, y1 - y0],
          [W - left, y0, x1 - W + left, y1 - y0],
        ]
      : [
          [x0, y0, x1 - x0, top - y0],
          [x0, H - top, x1 - x0, y1 - H + top],
        ]
    if (regions.some(([, , w, h]) => w < 96 || h < 64)) return false
    const panels = groups.map((group, i) => {
      const [x, y, w, h] = regions[i]
      const items = group.map(([n, s]) => build(n, s, w - 20, h, true)).filter(Boolean)
      const total = items.reduce((v, item) => v + item.outerH, Math.max(0, items.length - 1) * 12)
      return { x, y, w, h, total, items }
    })
    if (panels.some((p) => p.total > p.h || p.items.some((item) => item.w > p.w))) return false
    if (!root.s.background && !root.s.backgroundColor) root.s.background = '#182334'
    for (const box of chain) {
      const frame = box !== root && box === chain[chain.length - 1] && box.children.length === 1
      box.w = frame ? el.w : W
      box.h = frame ? el.h : H
      box.n.box = { x: frame ? left : 0, y: frame ? top : 0, width: box.w, height: box.h }
      front.push(box)
    }
    place(el, left, top)
    for (const { x, y, w, h, items, total } of panels) {
      let dy = y + (h - total) / 2
      for (const item of items) {
        place(item, x + (w - item.w) / 2, dy + item.m[0])
        dy += item.outerH + 12
      }
    }
    for (const child of overlays) {
      const { s } = child
      place(
        child,
        s.left != null ? num(s.left, W) : W - child.w - num(s.right, W),
        s.top != null ? num(s.top, H) : H - child.h - num(s.bottom, H),
      )
    }
    return true
  }
  if (scrollable || /overflow(?:-y)?\s*:\s*(?:auto|scroll)/.test(config.css)) {
    let last, panel, blocked
    const move = (y) => {
      scroll = Math.max(0, Math.min(extent - H, Number(y) || 0))
      env.window.scrollY = env.window.pageYOffset = scroll
      touch()
    }
    if (scrollable) env.window.scrollTo = (x, y) => move(x?.top ?? y)
    env.window.addEventListener('touchstart', (e) => {
      blocked = !!e.defaultPrevented
      for (let node = e.target; node; node = node.up)
        if (/^(?:none|pan-x)$/.test(node.computed?.touchAction)) blocked = true
      panel = e.target
      while (panel && !panel.lightfoldScrollLimit) panel = panel.up
      last = e.clientY
    })
    env.window.addEventListener('touchmove', (e) => {
      if (last != null && !blocked && !e.defaultPrevented) {
        if (panel) {
          panel.scrollTop = Math.max(0, Math.min(panel.lightfoldScrollLimit, panel.scrollTop + last - e.clientY))
          touch()
        } else if (scrollable) move(scroll + last - e.clientY)
      }
      last = e.clientY
    })
    const release = () => {
      last = panel = null
    }
    env.window.addEventListener('touchend', release)
    env.window.addEventListener('touchcancel', release)
  }
  function layoutNow() {
    if (building || !needs) return
    building = true
    try {
      styles = new WeakMap()
      const nodes = each(body)
      main = nodes.find((v) => v.tag === 'canvas' && !v.hidden)
      for (const n of nodes) n.box = null
      html.box = { x: 0, y: 0, width: W, height: H }
      front = []
      const b = build(
        body,
        { fontSize: '15px', pointerEvents: 'auto', color: dom && !config.webgl ? '#111' : '#fff' },
        W,
        H,
      )
      extent = H
      if (b && !placeSurroundings(b)) place(b, 0, -scroll)
      if (scroll > extent - H) {
        env.window.scrollTo(0, extent - H)
        front = []
        if (b) place(b, 0, -scroll)
      }
      needs = false
    } finally {
      building = false
    }
  }
  // Paths are local numeric data. Paint directly into the 2D context so that
  // currentColor, changes to path opacity and the owning button stay in sync.
  const pathCache = new WeakMap()
  function drawSvg({ n, s, w, h }, x, y) {
    const [vx, vy, vw, vh] = String(n.attrs.viewBox)
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    const scale = Math.min(w / vw, h / vh)
    if (!(scale > 0 && Number.isFinite(scale) && Number.isFinite(vx) && Number.isFinite(vy))) return
    ctx.save()
    ctx.translate(x + (w - vw * scale) / 2, y + (h - vh * scale) / 2)
    ctx.scale(scale, scale)
    ctx.translate(-vx, -vy)
    for (const path of n.kids) {
      if (path.tag !== 'path' || path.hidden || styleFor(path).display === 'none') continue
      const d = path.attrs.d
      let cached = pathCache.get(path)
      if (!cached || cached.d !== d) {
        cached = { d, ops: iconPath(d) }
        pathCache.set(path, cached)
      }
      if (!cached.ops) continue
      ctx.save()
      if (path.attrs.transform) {
        const [degrees, cx = 0, cy = 0] = path.attrs.transform
          .slice(7, -1)
          .trim()
          .split(/[\s,]+/)
          .map(Number)
        ctx.translate(cx, cy)
        ctx.rotate((degrees * Math.PI) / 180)
        ctx.translate(-cx, -cy)
      }
      const attr = (k) => path.style[camel(k)] ?? path.attrs[k] ?? s[camel(k)] ?? n.attrs[k]
      const paint = (v) => (v === 'currentColor' ? s.color : v)
      ctx.globalAlpha =
        s.alpha * Number(n.attrs.opacity ?? 1) * Number(path.style.opacity ?? path.attrs.opacity ?? 1)
      ctx.beginPath()
      for (const [op, ...args] of cached.ops) {
        if (op === 'ellipse' && !ctx.ellipse) {
          const [cx, cy, rx, ry, angle, start, end, ccw] = args
          ctx.save()
          ctx.translate(cx, cy)
          ctx.rotate(angle)
          ctx.scale(rx, ry)
          ctx.arc(0, 0, 1, start, end, ccw)
          ctx.restore()
        } else ctx[op](...args)
      }
      const fill = paint(attr('fill') || '#000'),
        stroke = paint(attr('stroke'))
      if (fill !== 'none') {
        ctx.fillStyle = fill
        ctx.fill()
      }
      if (stroke && stroke !== 'none' && attr('stroke-width') !== '0') {
        ctx.strokeStyle = stroke
        ctx.lineWidth = parseFloat(attr('stroke-width')) || 1
        ctx.lineCap = attr('stroke-linecap') || 'butt'
        ctx.lineJoin = attr('stroke-linejoin') || 'miter'
        ctx.stroke()
      }
      ctx.restore()
    }
    ctx.restore()
  }
  // Mini-game devices may lack roundRect even when the simulator exposes it.
  // Use the same closed path for both the background and the border.
  function boxPath(x, y, w, h, radius) {
    ctx.beginPath()
    const r = Math.min(w / 2, h / 2, num(radius, w))
    if (!(r > 0)) return ctx.rect(x, y, w, h)
    const right = x + w,
      bottom = y + h
    if (typeof ctx.arc === 'function') {
      if (w === 2 * r && h === 2 * r) ctx.arc(x + r, y + r, r, 0, 2 * Math.PI)
      else {
        // Consecutive canvas arcs join their endpoints with straight edges.
        ctx.arc(right - r, y + r, r, -Math.PI / 2, 0)
        ctx.arc(right - r, bottom - r, r, 0, Math.PI / 2)
        ctx.arc(x + r, bottom - r, r, Math.PI / 2, Math.PI)
        ctx.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI)
      }
    } else if (typeof ctx.quadraticCurveTo === 'function' && ctx.moveTo && ctx.lineTo) {
      ctx.moveTo(x + r, y)
      ctx.lineTo(right - r, y)
      ctx.quadraticCurveTo(right, y, right, y + r)
      ctx.lineTo(right, bottom - r)
      ctx.quadraticCurveTo(right, bottom, right - r, bottom)
      ctx.lineTo(x + r, bottom)
      ctx.quadraticCurveTo(x, bottom, x, bottom - r)
      ctx.lineTo(x, y + r)
      ctx.quadraticCurveTo(x, y, x + r, y)
    } else return ctx.rect(x, y, w, h)
    ctx.closePath?.()
  }
  function gradient(value, x, y, w, h) {
    const match = /^(linear|radial)-gradient\((.*)\)$/.exec(value)
    if (!match) return { fill: value }
    const stops = layers(match[2])
    const direction = stops[0]
    const radial = match[1] === 'radial'
    // An explicit radial size and position precede the color stops. The
    // center may lie outside the box, e.g. a light above the viewport.
    const size =
      radial &&
      /^(?:(?:ellipse|circle)\s+)?([\d.]+(?:px|%))(?:\s+([\d.]+(?:px|%)))?(?:\s+at\s+(-?[\d.]+(?:px|%)?)\s+(-?[\d.]+(?:px|%)?))?$/.exec(
        direction,
      )
    const angle =
      { 'to right': 90, 'to left': 270, 'to top': 0, 'to bottom': 180 }[direction] ??
      (/^-?[\d.]+deg$/.test(direction) ? parseFloat(direction) : null)
    if (size || angle != null || /^(?:circle|ellipse|at )/.test(direction)) stops.shift()
    const rad = ((angle ?? 180) * Math.PI) / 180
    const vx = Math.sin(rad),
      vy = -Math.cos(rad)
    const cx = x + num(size?.[3], w, w / 2),
      cy = y + num(size?.[4], h, h / 2)
    const rx = num(size?.[1], w, Math.hypot(w, h) / 2)
    const ry = num(size?.[2], h, rx)
    const len = radial ? rx : Math.abs(w * vx) + Math.abs(h * vy)
    if (!(len > 0 && ry > 0)) return
    try {
      const fill =
        radial && ctx.createRadialGradient
          ? ctx.createRadialGradient(cx, cy, 0, cx, cy, rx)
          : ctx.createLinearGradient(
              cx - (vx * len) / 2,
              cy - (vy * len) / 2,
              cx + (vx * len) / 2,
              cy + (vy * len) / 2,
            )
      for (const [i, stop] of stops.entries()) {
        const token = stop.match(/^([a-z]+\([^)]*\)|#[\da-f]{3,8}|[a-z]+)(?:\s+(-?[\d.]+(?:%|px)?))?$/i)
        if (!token) return
        const offset = num(token[2], len, (i * len) / (stops.length - 1)) / len
        fill.addColorStop(Math.min(1, Math.max(0, offset)), token[1])
      }
      const scale = ry / rx
      const matrix =
        size && scale !== 1 && ctx.createRadialGradient && ctx.transform
          ? [1, 0, 0, scale, 0, cy * (1 - scale)]
          : null
      return { fill, matrix }
    } catch {}
  }
  // The standard checker pattern is a quarter-turn pair tiled on both axes.
  function checker(value, x, y, w, h) {
    const m =
      /^repeating-conic-gradient\((\S+)\s+0\s+25%,\s*(\S+)\s+0\s+50%\)\s+0\s+0\s*\/\s*([\d.]+px)\s+([\d.]+px)$/.exec(
        value,
      )
    if (!m || !ctx.fillRect) return
    const dx = num(m[3], w) / 2,
      dy = num(m[4], h) / 2
    const cols = Math.ceil(w / dx),
      rows = Math.ceil(h / dy)
    if (!(cols * rows <= 2048)) return
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        ctx.fillStyle = (col + row) % 2 ? m[1] : m[2]
        ctx.fillRect(x + col * dx, y + row * dy, Math.min(dx, w - col * dx), Math.min(dy, h - row * dy))
      }
  }
  function paintShadows(s, x, y, w, h, inset) {
    if (!s.shadows) return
    if (inset && s.borderSize) {
      x += s.borderSize
      y += s.borderSize
      w -= 2 * s.borderSize
      h -= 2 * s.borderSize
      if (w <= 0 || h <= 0) return
    }
    for (const shadow of s.shadows) {
      if (shadow.inset !== inset) continue
      const { dx, dy, spread, color } = shadow
      if (inset) {
        if (!ctx.clip || !ctx.fillRect) continue
        ctx.save()
        boxPath(x, y, w, h, Math.max(0, num(s.borderRadius, w) - (s.borderSize || 0)))
        ctx.clip()
        ctx.fillStyle = color
        if (dx) ctx.fillRect(dx > 0 ? x : x + w + dx, y, Math.abs(dx), h)
        if (dy) ctx.fillRect(x, dy > 0 ? y : y + h + dy, w, Math.abs(dy))
        if (spread > 0) {
          ctx.lineWidth = spread * 2
          ctx.strokeStyle = color
          ctx.stroke()
        }
        ctx.restore()
      } else {
        boxPath(
          x + dx - spread,
          y + dy - spread,
          w + spread * 2,
          h + spread * 2,
          num(s.borderRadius, w) + spread,
        )
        ctx.fillStyle = color
        ctx.fill()
      }
    }
  }
  function draw() {
    if (main && main.lightfoldSize !== main.width + 'x' + main.height) {
      touch()
      main.lightfoldSize = main.width + 'x' + main.height
    }
    layoutNow()
    for (const entry of front) {
      const { n, s, lines, w, h, font, lh, clip, icon } = entry
      const { x, y } = n.box
      if (y + h <= 0 || y >= H || s.alpha <= 0) continue
      if (w <= 0 || h <= 0) continue
      if (clip && (y >= clip.bottom || y + h <= clip.top || clip.top >= clip.bottom)) continue
      const cropped = clip && (y < clip.top || y + h > clip.bottom)
      if (cropped && !ctx.clip) continue
      if (cropped) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, clip.top, W, clip.bottom - clip.top)
        ctx.clip()
      }
      if (!cropped) ctx.save()
      if (entry.transforms) for (const matrix of entry.transforms) ctx.transform(...matrix)
      if (s.alpha !== 1) ctx.globalAlpha = s.alpha
      if (s.colorFilter && 'filter' in ctx) ctx.filter = s.colorFilter
      paintShadows(s, x, y, w, h, false)
      let bg = s.backgroundColor || s.background
      if (dom && s.gradientFrom && s.gradientTo && ctx.createLinearGradient) {
        const grad = ctx.createLinearGradient(x, y, x + w, y + h)
        try {
          grad.addColorStop(0, s.gradientFrom)
          if (s.gradientVia) grad.addColorStop(0.5, s.gradientVia)
          grad.addColorStop(1, s.gradientTo)
          bg = grad
        } catch {}
      }
      let textPaint
      if (bg && bg !== 'none') {
        const paints = typeof bg === 'string' && bg.includes('-gradient') ? layers(bg).reverse() : [bg]
        for (const layer of paints) {
          if (typeof layer === 'string' && layer.startsWith('repeating-')) {
            checker(layer, x, y, w, h)
            continue
          }
          const { fill, matrix } =
            typeof layer === 'string' && layer.includes('-gradient')
              ? gradient(layer, x, y, w, h) || {}
              : { fill: layer }
          if (!fill) continue
          if (s.backgroundClip === 'text') textPaint = fill
          else {
            boxPath(x, y, w, h, s.borderRadius)
            // Stretch the paint after tracing the path, never the box, hit
            // region, or subsequent text and controls.
            if (matrix) {
              ctx.save()
              ctx.transform(...matrix)
            }
            ctx.fillStyle = 'transparent'
            ctx.fillStyle = fill
            ctx.fill()
            if (matrix) ctx.restore()
          }
        }
      }
      paintShadows(s, x, y, w, h, true)
      if (s.borderSize > 0) {
        const pad = s.boxSizing === 'border-box' ? s.borderSize / 2 : 0
        boxPath(x + pad, y + pad, w - 2 * pad, h - 2 * pad, Math.max(0, num(s.borderRadius, w) - pad))
        const color = s.borderColor || s.border.match(/(?:[\w-]+\([^)]*\)|\S+)\s*$/)?.[0].trim()
        ctx.strokeStyle = color && color !== 'currentColor' ? color : s.color
        ctx.lineWidth = s.borderSize
        ctx.stroke()
      }
      if (s.edges && ctx.fillRect)
        for (const { i, width, color } of s.edges) {
          ctx.fillStyle = color
          ctx.fillRect(
            x + (i === 1 ? w - width : 0),
            y + (i === 2 ? h - width : 0),
            i % 2 ? width : w,
            i % 2 ? h : width,
          )
        }
      if (n.tag === 'canvas') {
        if (s.imageRendering === 'pixelated') ctx.imageSmoothingEnabled = false
        if (n.width && n.height) ctx.drawImage(n, x, y, w, h)
        ctx.restore()
        continue
      }
      ctx.font = font
      if ('letterSpacing' in ctx) ctx.letterSpacing = s.letterSpacing
      if (entry.svg) drawSvg(entry, x, y)
      if (icon) {
        const textW = Math.max(0, ...lines.map((line) => ctx.measureText(line).width))
        const ix = x + Math.max(0, (w - icon.outerW - textW) / 2) + icon.m[3]
        const iy = y + (h - icon.h) / 2
        icon.n.box = { x: ix, y: iy, width: icon.w, height: icon.h }
        drawSvg(icon, ix, iy)
      }
      const left =
        dom &&
        !(s.display === 'flex' && s.justifyContent === 'center') &&
        s.textAlign !== 'center' &&
        (s.textAlign === 'left' || n.tag !== 'button')
      ctx.textAlign = left ? 'left' : 'center'
      ctx.textBaseline = 'middle'
      lines.forEach((v, i) => {
        const tx = x + (left ? entry.p[3] : (w + (icon ? icon.outerW : 0)) / 2)
        const ty = y + (h - lh * lines.length) / 2 + lh * (i + 0.5)
        const width = Math.max(1, w - (icon ? icon.outerW : 0))
        const stroke = s.strokeWidth > 0 && ctx.strokeText
        if (stroke) {
          ctx.lineWidth = s.strokeWidth
          ctx.lineJoin = 'round'
        }
        if (s.textShadows)
          for (const { color, dx, dy } of s.textShadows) {
            ctx.fillStyle = ctx.strokeStyle = color
            if (stroke) ctx.strokeText(v, tx + dx, ty + dy, width)
            ctx.fillText(v, tx + dx, ty + dy, width)
          }
        if (stroke) {
          ctx.strokeStyle = s.strokeColor
          ctx.strokeText(v, tx, ty, width)
        }
        ctx.fillStyle = textPaint || s.color || '#fff'
        ctx.fillText(v, tx, ty, width)
      })
      ctx.restore()
    }
  }
  function hit(x, y) {
    layoutNow()
    for (let i = front.length - 1; i >= 0; i--) {
      const { n, s, w, h, clip, transforms } = front[i],
        b = n.box
      let px = x,
        py = y
      if (transforms)
        for (let j = transforms.length - 1; j >= 0; j--) {
          const [a, b, c, d, tx, ty] = transforms[j]
          const dx = px - tx,
            dy = py - ty
          px = d * dx - c * dy
          py = a * dy - b * dx
        }
      if (
        (!clip || (y >= clip.top && y < clip.bottom)) &&
        !n.anonymous &&
        !s.passThrough &&
        s.pointerEvents !== 'none' &&
        px >= b.x &&
        px <= b.x + w &&
        py >= b.y &&
        py <= b.y + h
      )
        return s.inert || n.disabled ? null : n
    }
    return body
  }
  function visible(sel) {
    layoutNow()
    return body.querySelectorAll(sel).some((n) => {
      while (n && !n.box && n.tag === 'span') n = n.up
      return n?.box?.width > 0 && n?.box?.height > 0
    })
  }
  // Keep actionable nodes ahead of long, off-screen lists in bounded host reports.
  function button(n) {
    return (
      n.tag === 'button' ||
      (dom &&
        ['div', 'span', 'li'].includes(n.tag) &&
        (typeof n.onclick === 'function' || n.attrs.onclick || n.attrs.role === 'button'))
    )
  }
  function priority({ n, s, w, h }) {
    const { x, y } = n.box
    if (!dom || x >= W || y >= H || x + w <= 0 || y + h <= 0 || !w || !h || s.alpha <= 0) return 0
    return (button(n) || ['a', 'select', 'textarea', 'input'].includes(n.tag)) && !n.disabled ? 2 : 1
  }
  return {
    body,
    html,
    head,
    make,
    touch,
    draw,
    hit,
    visible,
    layoutNow,
    inspect: () =>
      front
        .filter((e) => !e.n.anonymous)
        .filter((e) => !e.s.inert && e.s.alpha > 0)
        .filter((e) => !e.clip || (e.n.box.y < e.clip.bottom && e.n.box.y + e.h > e.clip.top))
        .filter((e) => e.lines.length || e.n.id || e.n.tag === 'canvas' || button(e.n))
        .sort((a, b) => priority(b) - priority(a))
        .map((e) => ({
          id: e.n.id,
          tag: button(e.n) ? 'button' : e.n.tag,
          text:
            e.lines.join(' ') ||
            (button(e.n) ? e.n.attrs['aria-label'] || e.n.attrs.title || inlineText(e.n) : ''),
          ...(e.n.attrs['aria-label'] ? { ariaLabel: e.n.attrs['aria-label'] } : {}),
          ...e.n.box,
        })),
  }
}
