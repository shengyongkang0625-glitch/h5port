// The original game owns the fields. No secondary wallet or eval.
module.exports = function create(r, port, host, win, ctx, W, H, safe, reload, valid, spent, history = []) {
  const changed = Object.keys(r.add || {}).concat(Object.keys(r.set || {}))
  const keys = [...new Set(changed.concat(Object.keys(r.when || {}), r.watch || []))]

  const debits = []
  let protectedUntil = 0
  let binding = null,
    busy = false,
    fault = '',
    pressed = null
  const w = Math.min(172, Math.max(116, W * 0.44)),
    h = 42
  const anchor = r.anchor || 'bottom-right'
  const x = anchor.endsWith('left') ? (safe?.left || 0) + 8 : (safe?.right || W) - w - 8
  const upper = (safe?.top || 0) + 12,
    lower = (safe?.bottom || H) - h - 12
  const y = anchor.startsWith('top') ? upper + ((lower - upper) * (r.offset || 0)) / 100 : lower
  const rect = { x, y, width: w, height: h }
  function fromRoot(root, storage) {
    function field(k) {
      const parts = k.split('.'),
        leaf = parts.pop()
      let owner = root
      for (const p of parts) {
        if (!Object.prototype.hasOwnProperty.call(owner, p)) throw Error('未找到 ' + p)
        owner = owner[p]
      }
      if (!storage && typeof owner[leaf] === 'undefined') throw Error('未找到 ' + k)
      return [owner, leaf]
    }
    const slots = {}
    for (const k of keys) {
      const [o, l] = field(k)
      slots[k] = [
        () => (storage && o[l] === undefined && Object.hasOwn(r.add || {}, k) ? 0 : o[l]),
        (v) => {
          o[l] = v
        },
      ]
    }
    const after = (r.after || []).map((k) => {
      const [o, l] = field(k)
      return () => o[l]()
    })
    return { slots, after, root }
  }
  function current() {
    if (r.component) {
      const cc = win.cc,
        scene = cc?.director?.getScene?.()
      if (!scene) return
      const list = scene
        .getComponentsInChildren(cc.Component)
        .filter((c) => cc.js.getClassName(c) === r.component)
      if (list.length !== 1) return
      return fromRoot(list[0])
    }
    if (r.saveKey) {
      const v = JSON.parse(win.localStorage.getItem(r.saveKey) || '{}')
      if (!v || Array.isArray(v) || typeof v !== 'object') throw Error('只支持 JSON 对象存档')
      return fromRoot(v, true)
    }
    if (binding?.active && !binding.active()) return
    return binding
  }
  function snapshot(b) {
    const s = {}
    for (const k of keys) {
      const v = b.slots[k][0]()
      if (
        !(
          (r.watch?.includes(k) && !changed.includes(k) && Number.isFinite(v)) ||
          (r.traceDebit &&
            spent.has(r.id) &&
            Number.isFinite(v) &&
            v >= 0 &&
            v < Number.MAX_SAFE_INTEGER) ||
          Number.isSafeInteger(v) ||
          typeof v === 'boolean' ||
          (typeof v === 'string' && v.length <= 96)
        )
      )
        throw Error('字段未初始化或非整数、布尔、短文本 ' + k)
      s[k] = v
    }
    return s
  }
  const eligible = (s) => !!s && Object.entries(r.when || {}).every(([k, v]) => s[k] === v)
  function state() {
    try {
      const b = current()
      return b ? snapshot(b) : null
    } catch (e) {
      return null
    }
  }
  function delta(s) {
    const next = { ...s, ...r.set }
    for (const [k, v] of Object.entries(r.add || {})) {
      if (!Number.isSafeInteger(s[k]) || !Number.isSafeInteger(s[k] + v)) return null
      next[k] = s[k] + v
    }
    return changed.some((k) => s[k] !== next[k]) ? next : null
  }
  function read() {
    const s = state()
    return {
      id: r.id,
      rect,
      state: s,
      visible: valid() && port.canReward() && !busy && !spent.has(r.id) && eligible(s) && !!delta(s),
      busy,
      debits,
      protectedNow: Date.now() < protectedUntil,
      used: spent.has(r.id),
      history,
      fault,
    }
  }
  async function claim() {
    if (!read().visible) return
    const begin = current(),
      before = snapshot(begin),
      next = delta(before)
    let after = before
    busy = true
    try {
      const result = await port.reward(r.intent, r.id, (receipt) => {
        if (!valid() || spent.has(r.id) || Date.now() >= receipt.expiresAt) return false
        const target = current()
        if (
          !target ||
          (r.component && target.root !== begin.root) ||
          (!r.component && !r.saveKey && begin !== target)
        )
          return false
        const live = snapshot(target)
        if (!eligible(live) || changed.some((k) => before[k] !== live[k])) return false
        const old = r.saveKey && win.localStorage.getItem(r.saveKey)
        const changedClasses = []
        try {
          for (const k of changed) target.slots[k][1](next[k])
          if (r.saveKey) win.localStorage.setItem(r.saveKey, JSON.stringify(target.root))
          for (const [id, name, enable] of r.styles || []) {
            const n = win.document.getElementById(id)
            if (!n) throw Error('缺失复活页面节点')
            changedClasses.push([n, name, n.classList.contains(name)])
            n.classList[enable ? 'add' : 'remove'](name)
          }
          for (const apply of target.after) if (apply()?.then) throw Error('不支持异步回调')
          after = snapshot(current())
          if (changed.some((k) => after[k] !== next[k])) throw Error('游戏字段回读不一致')
          if (r.recovery) protectedUntil = Date.now() + (r.recovery === 'scene' ? 3000 : 1100)
          spent.add(r.id)
          return true
        } catch (e) {
          fault = e.message
          for (const [n, name, enabled] of changedClasses.reverse())
            try {
              n.classList[enabled ? 'add' : 'remove'](name)
            } catch {}
          if (r.saveKey) {
            if (old == null) win.localStorage.removeItem(r.saveKey)
            else win.localStorage.setItem(r.saveKey, old)
          } else
            for (const k of changed)
              try {
                target.slots[k][1](live[k])
              } catch {}
          return false
        }
      })
      after = state()
      history.push({
        ad: result.granted ? 'reward' : result.reason,
        source: host.__H5PortSimulation === true ? 'simulation' : 'client',
        intent: r.intent,
        attempt: result.receipt?.attempt,
        granted: result.granted,
        before,
        after,
        changed,
        expected: next,
      })
      if (history.length > 16) history.shift()
      if (result.granted && r.saveKey) reload()
    } catch (e) {
      fault = e.message
    } finally {
      busy = false
    }
  }
  return {
    recovering() {
      return Date.now() < protectedUntil
    },
    debit() {
      if (!r.traceDebit || busy || !spent.has(r.id) || debits.length >= 128) return
      const k = changed[0],
        balance = state()?.[k]
      if (Number.isSafeInteger(balance) && balance >= 0) debits.push(balance)
    },
    bind(slots, after, active) {
      binding = { slots, after, active }
    },
    get paused() {
      return busy
    },
    read,
    draw() {
      if (!read().visible) return
      ctx.save()
      ctx.fillStyle = '#102e42'
      ctx.fillRect(x, y, w, h)
      ctx.fillStyle = '#fdd977'
      ctx.fillRect(x, y, 4, h)
      ctx.fillStyle = 'white'
      ctx.font = 'bold 14px sans-serif'
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.fillText('看广告 · ' + r.label, x + w / 2 + 2, y + h / 2, w - 16)
      ctx.restore()
    },
    intercept(stage, id, px, py) {
      if (busy) return true
      const hit = px >= x && px < x + w && py >= y && py < y + h
      if (stage === 'start' && hit && read().visible) {
        pressed = id
        return true
      }
      if (pressed == null || pressed !== id) return false
      if (stage === 'end' || stage === 'cancel') {
        pressed = null
        if (stage === 'end' && hit)
          claim().catch((e) => {
            fault = e.message
            busy = false
          })
      }
      return true
    },
  }
}
