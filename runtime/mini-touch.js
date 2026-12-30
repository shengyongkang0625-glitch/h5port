// Pointer Lock lives inside the emulated document. No host cursor or browser
// permission is involved. Ordinary touches stay with the game until it locks.
module.exports = function touchLook(document, emit, now, W, H, mode = false) {
  const arrows = mode === true || mode === 'wasd'
  const stats = { locked: false, moves: 0, shots: 0, lookX: 0, lookY: 0 }
  const fingers = new Map()
  const held = new Set()
  let target = arrows ? document : null,
    unlocking = false
  const r = Math.min(arrows ? 21 : 28, W / 14, H / 17)
  const cx = r * (arrows ? 3.15 : 4)
  const cursor = mode === true
  const names = cursor
    ? ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']
    : ['KeyW', 'KeyA', 'KeyS', 'KeyD']
  let cy, fire, escape, pads
  const button = (code, text, x, y, size = r) => ({
    tag: 'button',
    id: code ? 'lightfold-key-' + code : 'lightfold-touch-fire',
    code,
    text,
    x: x - size,
    y: y - size,
    width: size * 2,
    height: size * 2,
  })
  // Pick a free slot once the first in-game HUD is painted. Keep it stable
  // throughout the lock, including when a timer or ammo counter changes.
  function place(nodes) {
    const hud = nodes.filter(
      (n) =>
        n.width > 0 &&
        n.height > 0 &&
        n.width * n.height < (W * H) / 4 &&
        (n.text || n.tag === 'canvas' || n.tag === 'button' || n.height < r),
    )
    function choose(options) {
      const covered = (b) =>
        hud.reduce(
          (sum, n) =>
            sum +
            Math.max(0, Math.min(n.x + n.width, b.x + b.width) - Math.max(n.x, b.x) + 3) *
              Math.max(0, Math.min(n.y + n.height, b.y + b.height) - Math.max(n.y, b.y) + 3),
          0,
        )
      return options.map((b) => ({ b, score: covered(b) })).sort((a, b) => a.score - b.score)[0].b
    }
    const pad = choose([6, 7, 8, 5].map((i) => button('', '', cx, H - i * r, r * 3)))
    cy = pad.y + pad.height / 2
    fire = choose([4, 5, 6, 7, 3].map((i) => button(null, '开火', W - r * 3, H - i * r, r * 1.5)))
    escape = choose([0.5, 0.33, 0.67, 0.2, 0.8].map((x) => button('Escape', 'Ⅱ', W * x, r * 1.45)))
    pads = [
      button(names[0], '↑', cx, cy - r * 2),
      button(names[1], '←', cx - r * 2, cy),
      button(names[2], '↓', cx, cy + r * 2),
      button(names[3], '→', cx + r * 2, cy),
    ]
    if (!arrows) pads.push(fire, escape)
  }
  const hit = (pad, x, y) => x >= pad.x && x < pad.x + pad.width && y >= pad.y && y < pad.y + pad.height
  function directions(x, y) {
    const dx = x - cx,
      dy = y - cy
    const codes = []
    if (Math.abs(dx) > Math.max(r / 2, Math.abs(dy) * 0.45)) codes.push(names[dx < 0 ? 1 : 3])
    if (Math.abs(dy) > Math.max(r / 2, Math.abs(dx) * 0.45)) codes.push(names[dy < 0 ? 0 : 2])
    return codes
  }
  function key(code, down) {
    if (down) {
      held.add(code)
      if (code !== 'Escape') stats.moves++
    } else held.delete(code)
    const keyCode = cursor
      ? [38, 37, 40, 39][names.indexOf(code)]
      : code === 'Escape'
        ? 27
        : code.charCodeAt(3)
    emit(target || document, down ? 'keydown' : 'keyup', {
      code,
      key: cursor || code === 'Escape' ? code : code.slice(3).toLowerCase(),
      which: keyCode,
      keyCode,
      repeat: false,
      timeStamp: now(),
    })
  }
  function mouse(type, dx = 0, dy = 0) {
    const node = target
    const e = {
      clientX: W / 2,
      clientY: H / 2,
      pageX: W / 2,
      pageY: H / 2,
      movementX: dx,
      movementY: dy,
      button: 0,
      buttons: held.has('fire') ? 1 : 0,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      which: 1,
      timeStamp: now(),
    }
    if (type !== 'click') emit(node, 'pointer' + type, e)
    if (node === target) emit(node, type === 'click' ? type : 'mouse' + type, e)
  }
  // Combine fingers before emitting transitions. Releasing one finger cannot
  // cancel another finger holding the same control.
  function sync(click = false) {
    const next = new Set()
    for (const f of fingers.values()) {
      if (f.zone === 'pad') for (const code of directions(f.x, f.y)) next.add(code)
      if (f.zone === 'fire') next.add('fire')
    }
    for (const code of [...held]) {
      if (next.has(code)) continue
      if (code === 'fire') {
        held.delete(code)
        mouse('up')
        if (click && target) mouse('click')
      } else key(code, false)
    }
    for (const code of next) {
      if (held.has(code) || !target) continue
      if (code === 'fire') {
        held.add(code)
        stats.shots++
        mouse('down')
      } else key(code, true)
    }
  }
  function release() {
    fingers.clear()
    sync()
  }
  function unlock() {
    if (arrows) return release()
    if (!target || unlocking) return
    unlocking = true
    try {
      release()
    } finally {
      target = null
      stats.locked = false
      unlocking = false
    }
    emit(document, 'pointerlockchange', {})
  }
  async function lock(node) {
    if (target === node || document.hidden || unlocking) return
    if (target) unlock()
    target = node
    pads = null
    stats.locked = true
    emit(document, 'pointerlockchange', {})
  }
  if (!arrows) {
    Object.defineProperty(document, 'pointerLockElement', { get: () => target })
    document.exitPointerLock = unlock
  }
  function touch(stage, id, x, y) {
    if (!target) return false
    if (stage === 'start') {
      if (fingers.get(id)?.ended) {
        fingers.delete(id)
        sync(true)
        if (!target) return true
      }
      if (!pads) place([])
      if (!arrows && hit(escape, x, y)) {
        key('Escape', true)
        if (target) unlock()
        return true
      }
      const zone =
        !arrows && hit(fire, x, y)
          ? 'fire'
          : Math.max(Math.abs(x - cx), Math.abs(y - cy)) < 3 * r
            ? 'pad'
            : 'look'
      if (arrows && zone !== 'pad') return false
      fingers.set(id, { x, y, zone })
      sync()
      return true
    }
    const f = fingers.get(id)
    if (!f) return false
    if (stage === 'move') {
      const dx = x - f.x,
        dy = y - f.y
      f.x = x
      f.y = y
      if (f.zone === 'pad') sync()
      else if (dx || dy) {
        stats.lookX += dx
        stats.lookY += dy
        mouse('move', dx, dy)
      }
    } else if (stage === 'end' && f.zone === 'fire' && !f.sampled) {
      // A tap can start and end between two frames. Games polling the button
      // must see it down for one update. Cancels and unlocks still release now.
      f.ended = true
    } else {
      fingers.delete(id)
      sync(stage === 'end' && f.zone === 'fire')
    }
    return true
  }
  function draw(ctx, tree) {
    if (!target) return
    for (const [id, f] of fingers) {
      if (f.ended) {
        fingers.delete(id)
        sync(true)
        if (!target) return
      } else f.sampled = true
    }
    if (!pads) place(tree.inspect())
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 1.5
    for (const b of pads) {
      const radius = b.width / 2,
        x = b.x + radius,
        y = b.y + radius
      const pressed = held.has(b.code || 'fire')
      ctx.beginPath()
      ctx.arc(x, y, radius - 1, 0, Math.PI * 2)
      ctx.fillStyle = pressed ? '#007585' : b === fire ? 'rgba(128,32,17,.74)' : 'rgba(8,22,40,.62)'
      ctx.fill()
      ctx.strokeStyle = pressed ? 'white' : b === fire ? '#ffb09a' : 'rgba(197,237,255,.76)'
      ctx.stroke()
      ctx.fillStyle = '#fff'
      ctx.font = 'bold ' + Math.round(r * (b === fire ? 0.7 : 0.95)) + 'px sans-serif'
      ctx.fillText(b.text, x, y)
    }
    ctx.restore()
  }
  return {
    lock: arrows ? null : lock,
    unlock,
    release,
    touch,
    draw,
    stats,
    nodes: () => (target && pads ? pads : []),
  }
}
