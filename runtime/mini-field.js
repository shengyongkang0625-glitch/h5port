// Included only in an exported diagnostic copy. No stable user or session ID.
module.exports = function field(host, identity) {
  let platform = 'unknown',
    simulated = host.__LightfoldSimulation === true
  for (const key of ['getDeviceInfo', 'getSystemInfoSync']) {
    try {
      const info = host[key]?.()
      if (!info) continue
      const os = String(info.platform || '').toLowerCase()
      if (
        info.isSimulator === true ||
        /devtools|simulator|emulator|windows|macos|^win|^mac|local/i.test(os + ' ' + info.system)
      )
        simulated = true
      if (os === 'ios' || os === 'android') {
        if (platform !== 'unknown' && platform !== os) simulated = true
        platform = os
      }
    } catch {}
  }
  const base = { ...identity, platform, simulated }
  let draws = 0,
    frames = 0,
    stage = 'boot',
    failed = false,
    seen = 0
  function report(phase) {
    if (failed) return
    stage = phase
    console.log('LIGHTFOLD_FIELD ' + JSON.stringify({ ...base, phase, frames, draws }))
    if (phase === 'error') failed = true
  }
  report('boot')
  const storage = new Map()
  // Keep the original storage and any production save slots untouched.
  const offline = {
    getStorageSync: (key) => storage.get(key) ?? '',
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: (key) => storage.delete(key),
  }
  for (const key of [
    'createCanvas',
    'createImage',
    'getWindowInfo',
    'getSystemInfoSync',
    'createInnerAudioContext',
    'createWebAudioContext',
    'onTouchStart',
    'onTouchMove',
    'onTouchEnd',
    'onTouchCancel',
    'onHide',
    'onShow',
    'onError',
    'onUnhandledRejection',
  ]) {
    if (typeof host[key] === 'function') offline[key] = host[key].bind(host)
  }
  // A media URL may be assembled at run time. Keep native objects intact for drawImage.
  for (const key of ['createImage', 'createInnerAudioContext']) {
    const create = offline[key]
    if (!create) continue
    offline[key] = (...args) => {
      const media = create(...args)
      let owner = media
      while (owner && !Object.prototype.hasOwnProperty.call(owner, 'src'))
        owner = Object.getPrototypeOf(owner)
      const src = owner && Object.getOwnPropertyDescriptor(owner, 'src')
      let local = src?.value
      const reject = () => {
        report('error')
        throw Error('诊断副本只允许随包图片和音频')
      }
      try {
        Object.defineProperty(media, 'src', {
          get() {
            return src?.get ? src.get.call(media) : local
          },
          set(value) {
            if (
              typeof value !== 'string' ||
              (!/^data:(?:image|audio)\//i.test(value) &&
                /^(?:[a-z][a-z0-9+.-]*:|[\/\\]{2})/i.test(value.replace(/[\s\x00-\x1f]/g, '')))
            )
              reject()
            if (src?.set) src.set.call(media, value)
            else local = value
          },
        })
      } catch {
        reject()
      }
      return media
    }
  }
  offline.onUnhandledRejection?.(() => report('error'))
  return {
    offline,
    // Wrap only the compositor's screen context. Clearing and offscreen rendering don't count.
    context(raw) {
      const methods = new Map()
      return new Proxy(raw, {
        get(target, key) {
          const value = target[key]
          if (typeof value !== 'function') return value
          if (!methods.has(key)) {
            const paint =
              /^(drawImage|fill|stroke|fillRect|strokeRect|fillText|strokeText|putImageData)$/.test(key)
            methods.set(key, (...args) => {
              const result = value.apply(target, args)
              if (paint) draws++
              return result
            })
          }
          return methods.get(key)
        },
        set(target, key, value) {
          target[key] = value
          return true
        },
      })
    },
    frame() {
      frames++
      if (stage === 'boot' && draws) report('draw')
      if (stage === 'show' && draws > seen) report('resume')
    },
    touch() {
      if (stage === 'draw') report('touch')
    },
    visibility(hidden) {
      if (hidden && stage === 'touch') report('hide')
      else if (!hidden && stage === 'hide') {
        seen = draws
        report('show')
      } else if (hidden && stage === 'show') report('error')
    },
    error() {
      report('error')
    },
  }
}
