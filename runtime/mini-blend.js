// Some host backends accept Canvas2D blend modes yet rasterize them as
// source-over. Test gradient pixels once, away from every game canvas.
const hosts = new WeakMap()
const wrapped = new WeakMap()
function probe(host) {
  if (hosts.has(host)) return hosts.get(host)
  const modes = ['multiply', 'screen']
  const supported = { multiply: false, screen: false }
  try {
    const scratch = host.createCanvas()
    scratch.width = 2
    scratch.height = 1
    const p = scratch.getContext('2d')
    p.fillStyle = '#808080'
    p.fillRect(0, 0, 2, 1)
    const ink = p.createLinearGradient ? p.createLinearGradient(0, 0, 1, 0) : null
    if (ink) {
      ink.addColorStop(0, '#808080')
      ink.addColorStop(1, '#808080')
    }
    for (let i = 0; i < modes.length; i++) {
      const op = modes[i]
      try {
        p.globalCompositeOperation = 'source-over'
        p.globalCompositeOperation = op
        p.fillStyle = ink || '#808080'
        p.fillRect(i, 0, 1, 1)
      } catch {}
    }
    const pixels = p.getImageData(0, 0, 2, 1).data
    for (let i = 0; i < modes.length; i++) {
      const expected = i ? 192 : 64
      supported[modes[i]] =
        pixels[4 * i + 3] >= 250 && [0, 1, 2].every((n) => Math.abs(pixels[4 * i + n] - expected) <= 4)
    }
  } catch {}
  hosts.set(host, supported)
  return supported
}

module.exports = function installBlend(host, ctx) {
  if (!ctx) return ctx
  if (wrapped.has(ctx)) return wrapped.get(ctx)
  const native = probe(host)
  if (native.multiply && native.screen) return ctx
  // Keep native images and canvases. Only the unsupported painting methods
  // need an opacity cap, so ordinary fills and clears retain their semantics.
  let fallback = null
  const stack = []
  const methods = new Map()
  const paint = new Set(['fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'drawImage'])
  const proxy = new Proxy(Object.create(null), {
    getPrototypeOf() {
      return Object.getPrototypeOf(ctx)
    },
    has(_, k) {
      return k in ctx
    },
    get(_, k) {
      if (k === 'globalCompositeOperation' && fallback) return fallback
      if (methods.has(k)) return methods.get(k)
      const method = ctx[k]
      if (typeof method !== 'function' || k === 'constructor') return method
      const bound = method.bind(ctx)
      let call = bound
      if (k === 'save')
        call = () => {
          bound()
          stack.push(fallback)
        }
      else if (k === 'restore')
        call = () => {
          bound()
          if (stack.length) fallback = stack.pop()
        }
      else if (k === 'reset')
        call = () => {
          bound()
          fallback = null
          stack.length = 0
        }
      else if (paint.has(k))
        call = (...args) => {
          if (!fallback) return bound(...args)
          const alpha = ctx.globalAlpha
          try {
            ctx.globalAlpha = (Number.isFinite(alpha) ? alpha : 1) * (fallback === 'multiply' ? 0.14 : 0.18)
            return bound(...args)
          } finally {
            ctx.globalAlpha = Number.isFinite(alpha) ? alpha : 1
          }
        }
      methods.set(k, call)
      return call
    },
    set(_, k, v) {
      if (k === 'globalCompositeOperation') {
        fallback = (v === 'multiply' || v === 'screen') && !native[v] ? v : null
        if (fallback) v = 'source-over'
      }
      if (typeof ctx[k] === 'function') methods.delete(k)
      ctx[k] = v
      return true
    },
  })
  wrapped.set(ctx, proxy)
  return proxy
}
