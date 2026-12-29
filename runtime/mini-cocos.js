module.exports = function creator(scope, config, emit) {
  const win = scope.window,
    doc = win.document
  Object.assign(win, {
    Promise,
    Int8Array,
    Int16Array,
    Int32Array,
    Uint16Array,
    Uint32Array,
    Float32Array,
    Float64Array,
    Uint8Array,
    Uint8ClampedArray,
    scrollX: 0,
    scrollY: 0,
  })
  Object.assign(doc.documentElement, { clientLeft: 0, clientTop: 0, scrollTop: 0, scrollLeft: 0 })
  doc.ontouchstart = doc.documentElement.ontouchstart = doc.body.ontouchstart = null
  doc.getElementsByName = (name) => doc.querySelectorAll('[name="' + name + '"]')
  const container = doc.getElementById('GameDiv')
  if (container && container.querySelector('#GameCanvas')) {
    Object.assign(container.style, {
      width: win.innerWidth + 'px',
      height: win.innerHeight + 'px',
      position: 'absolute',
      left: '0',
      top: '0',
    })
    for (const x of doc.querySelectorAll('.header').concat(doc.querySelectorAll('.footer')))
      x.style.display = 'none'
  }
  const urlKey = (url) => {
    let path = decodeURIComponent(
      String(url)
        .split(/[?#]/)[0]
        .replace(/^game:\/\/local\//, ''),
    ).replace(/^(?:\.\/)+/, '')
    if (!path || path[0] === '/' || /[:\\\x00-\x1f]/.test(path) || path.split('/').includes('..'))
      throw Error('Creator 只允许包内路径')
    return path
  }
  class XHR {
    constructor() {
      scope.events(this)
      this.readyState = 0
      this.status = 0
    }
    open(method, url) {
      if (String(method).toUpperCase() !== 'GET') throw Error('Creator 只允许包内 GET')
      this.key = urlKey(url)
      this.readyState = 1
    }
    setRequestHeader() {}
    overrideMimeType() {}
    abort() {
      this.aborted = true
    }
    send() {
      win.setTimeout(() => {
        if (this.aborted) return
        const data = config.data || {},
          bin = config.binary || {},
          key = this.key
        if (Object.hasOwn(data, key)) {
          this.responseText = data[key]
          this.response = this.responseType === 'json' ? JSON.parse(this.responseText) : this.responseText
        } else if (Object.hasOwn(bin, key)) {
          const raw = win.atob(bin[key])
          this.response = Uint8Array.from(raw, (x) => x.charCodeAt(0)).buffer
        } else {
          this.status = 404
          this.readyState = 4
          emit(this, 'readystatechange', {})
          emit(this, 'error', {})
          return
        }
        this.readyState = 4
        this.status = 200
        emit(this, 'readystatechange', {})
        emit(this, 'load', {})
      }, 0)
    }
  }
  win.XMLHttpRequest = scope.XMLHttpRequest = XHR
  function invoke(text, dt, flag) {
    const match =
      /^c\.(__preload|onLoad|start|update|lateUpdate)\((?:dt)?\);?(?:c\._objFlags\|=\d+)?$/.exec(text)
    if (!match) throw Error('Creator 生命周期钩子不兼容 ' + text)
    const method = match[1]
    return (item, time) => {
      if (dt) item[method](time)
      else item[method]()
      if (flag) item._objFlags |= flag
    }
  }
  return {
    invoke,
    batch(text, dt, flag) {
      const run = invoke(text, dt, flag)
      return (it, time) => {
        for (it.i = 0; it.i < it.array.length; it.i++) run(it.array[it.i], time)
      }
    },
    ctor(hasSuper) {
      return function CCClass() {
        if (hasSuper) this._super = null
        this.__initProps__(CCClass)
        for (const construct of CCClass.__ctors__ || []) construct.apply(this, arguments)
      }
    },
    props(attrs, fields, sep) {
      const defaults = fields
        .filter((k) => k + sep + 'default' in attrs)
        .map((k) => [k, attrs[k + sep + 'default']])
      return function () {
        for (const [key, value] of defaults) {
          this[key] =
            typeof value === 'function'
              ? value()
              : value && typeof value === 'object'
                ? value instanceof win.cc.ValueType
                  ? value.clone()
                  : Array.isArray(value)
                    ? []
                    : {}
                : value
        }
      }
    },
    deserialize(type, attrs, sep) {
      const cc = win.cc
      return function (reader, out, data) {
        for (const key of type.__values__ || []) {
          const value = data[attrs[key + sep + 'formerlySerializedAs'] || key]
          if (value === undefined) continue
          if (value === null || typeof value !== 'object') out[key] = value
          else if (out[key] instanceof cc.ValueType)
            reader._deserializeTypedObject(out[key], value, out[key].constructor)
          else reader._deserializeObjField(out, value, key, null, !!attrs[key + sep + 'saveUrlAsAsset'])
        }
        if (data._id && (out instanceof cc._BaseNode || out instanceof cc.Component)) out._id = data._id
        if (type.__values__?.includes('_$erialized')) {
          out._$erialized = JSON.parse(JSON.stringify(data))
          reader._deserializePrimitiveObject(out._$erialized, data)
        }
      }
    },
    prefab(data) {
      return (target) => {
        if (target) throw Error('Creator 不支持预制体就地重建')
        return win.cc.instantiate._clone(data, data)
      }
    },
    unsupported() {
      throw Error('Creator 不支持动态代码生成或 WebView')
    },
    install(list, refresh) {
      const registry = new Map(list)
      for (const parent of [doc.head, doc.body]) {
        const append = parent.appendChild
        parent.appendChild = function (child) {
          const result = append.call(parent, child)
          if (child.tag === 'script') {
            const key = urlKey(child.src),
              script = registry.get(key)
            if (!script) throw Error('缺少包内 Creator 脚本 ' + key)
            win.setTimeout(() => {
              refresh()
              script.call(win)
              refresh()
              emit(child, 'load', {})
            }, 0)
          }
          return result
        }
      }
    },
  }
}
