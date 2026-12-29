// Local-only XHR for LayaAir and PixiJS text and atlas loaders.
module.exports = function localLoader(env, engine) {
  const make = env.document.createElement
  if (engine === 'laya')
    env.document.createElement = (tag) => {
      if (tag === 'audio') return new env.Audio()
      const node = make(tag)
      if (env.layaCanvas && tag === 'canvas') fitCanvas(node)
      return node
    }
  // Scale the backing surface and translate it in CSS pixels. Laya applies
  // its own inverse matrix to touch positions, so keep those unchanged.
  function fitCanvas(node) {
    const style = node.style
    let transform
    let matrix
    Object.defineProperty(style, 'transform', {
      enumerable: true,
      get() {
        return matrix ? 'translate(' + matrix[4] + 'px,' + matrix[5] + 'px)' : transform
      },
      set(v) {
        transform = v
        const parts = /^matrix\(([^)]*)\)$/.exec(v)?.[1].split(',').map(Number)
        if (
          parts &&
          (parts.length !== 6 ||
            !parts.every(Number.isFinite) ||
            parts[1] !== 0 ||
            parts[2] !== 0 ||
            parts[0] <= 0 ||
            parts[3] <= 0)
        )
          throw Error('LayaAir 需要匹配游戏的横竖屏方向')
        matrix = parts
      },
    })
    for (const [prop, i] of [
      ['width', 0],
      ['height', 3],
    ]) {
      let size
      Object.defineProperty(style, prop, {
        enumerable: true,
        get() {
          return matrix ? node[prop] * matrix[i] + 'px' : size
        },
        set(v) {
          size = v
        },
      })
    }
  }
  class LocalRequest {
    constructor() {
      this.listeners = {}
      this.readyState = 0
      this.responseType = ''
    }
    addEventListener(k, f) {
      ;(this.listeners[k] ??= new Set()).add(f)
    }
    removeEventListener(k, f) {
      this.listeners[k]?.delete(f)
    }
    emit(k, e = { target: this, currentTarget: this, type: k }) {
      this['on' + k]?.(e)
      for (const f of this.listeners[k] || []) f.call(this, e)
    }
    getResponseHeader(k) {
      return k.toLowerCase() === 'content-type' ? 'text/plain' : null
    }
    open(method, url) {
      this.readyState = 1
      this.url = url
      this.method = method
      this.aborted = false
    }
    setRequestHeader() {}
    abort() {
      this.aborted = true
      this.emit('abort')
    }
    async send(body) {
      try {
        if (!['text', '', 'json'].includes(this.responseType)) throw Error('仅支持本地文本或 JSON 资源')
        const response = await env.fetch(this.url, { method: this.method, body })
        this.response = this.responseText = await response.text()
        if (this.responseType === 'json') this.response = JSON.parse(this.responseText)
        this.statusText = 'OK'
        this.status = 200
      } catch (e) {
        this.status = 404
        this.statusText = e.message
        if (!this.aborted) this.emit('error', e)
        return
      }
      if (!this.aborted) {
        this.readyState = 4
        this.emit('readystatechange')
        this.emit('load')
        this.emit('loadend')
      }
    }
  }
  env.XMLHttpRequest = env.window.XMLHttpRequest = LocalRequest
}
