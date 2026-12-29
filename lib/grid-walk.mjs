import { markers } from './seek.mjs'
const dist = (p, t) => Math.hypot(t.x - p.x, t.y - p.y)
const bright = (img, x, y) => {
  const off = 4 * (Math.round(x) + img.width * Math.round(y))
  return img.data[off] + img.data[off + 1] + img.data[off + 2]
}
// Sparse luminous objects surrounded by dark floor. Do not assume a colour,
// tile pitch, sprite id, or level layout.
export function islands(img, box) {
  const small = Math.min(box.width, box.height),
    w = img.width
  const hits = [],
    pixels = new Set()
  for (let y = box.y + 1; y < box.y + box.height - 1; y++)
    for (let x = box.x + 1; x < box.x + box.width - 1; x++) {
      if (bright(img, x, y) > 85) pixels.add(y * w + x)
    }
  while (pixels.size) {
    const seed = pixels.values().next().value
    const queue = [seed]
    pixels.delete(seed)
    let minX = w,
      maxX = 0,
      minY = img.height,
      maxY = 0,
      peak = 0
    for (let i = 0; i < queue.length; i++) {
      const k = queue[i],
        x = k % w,
        y = Math.floor(k / w)
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
      peak = Math.max(peak, bright(img, x, y))
      for (const n of [k - 1, k + 1, k - w, k + w]) if (pixels.delete(n)) queue.push(n)
    }
    const size = Math.max(maxX - minX, maxY - minY) + 1
    if (peak > 400 && size >= small * 0.03 && size < small * 0.135 && queue.length >= size * 1.2)
      hits.push({ x: (maxX + minX) / 2, y: (maxY + minY) / 2, size })
  }
  return hits
}
const directions = { Up: [0, -1], Down: [0, 1], Left: [-1, 0], Right: [1, 0] }
export async function walk({ base, tap, hold, shot, frame, wait, result }) {
  const key = (code) => base.nodes.find((b) => b.id === 'hp-key-' + code)
  const center = (n) => [Math.round(n.x + n.width / 2), Math.round(n.y + n.height / 2)]
  const box = base.nodes.find((n) => n.tag === 'canvas' && n.width >= 160 && n.height >= 160)
  if (!box) return
  await tap(center(key('Enter')), 850)
  result.middle = await shot('mini-board')
  let im = await frame()
  const sprites = markers(im, box),
    objects = islands(im, box)
  const unique = sprites.filter(
    (t) =>
      sprites.filter((s) => t.color === s.color).length === 1 &&
      objects.some((s) => dist(t, s) < s.size / 2),
  )
  if (unique.length !== 1) return { ...result, error: '未确定唯一角色和独立目标' }
  let player = unique[0]
  const others = objects.filter((t) => dist(t, player) > player.size * 2)
  if (others.length !== 1) return { ...result, error: '多个可能目标，不继续试探' }
  const goal = others[0]
  let stride = objects.find((t) => dist(t, player) < t.size / 2).size
  const start = { ...player },
    seen = [],
    blocked = [],
    trace = []
  result.trace = trace
  result.target = goal
  for (let i = 0; i < 16; i++) {
    const options = []
    for (const [dir, [dx, dy]] of Object.entries(directions)) {
      const next = { x: player.x + stride * dx, y: player.y + stride * dy }
      if (blocked.some((t) => t.dir === dir && dist(t, player) < stride / 2)) continue
      if (next.x < box.x || next.y < box.y || next.x >= box.x + box.width || next.y >= box.y + box.height)
        continue
      const penalty = seen.filter((p) => dist(next, p) < stride * 0.5).length * stride * 2.5
      const pushes = bright(im, next.x, next.y) > 85 && dist(next, goal) > 0.6 * stride
      // Don't push a block onto the target. Route around it if possible.
      const risk =
        pushes && dist({ x: next.x + stride * dx, y: next.y + stride * dy }, goal) < stride * 0.65
      if (!risk)
        options.push({ dir, next, rank: dist(next, goal) + penalty + (pushes ? 0.67 * stride : 0) })
    }
    if (!options.length) break
    const { dir, next } = options.sort((a, b) => a.rank - b.rank)[0]
    await hold(center(key('Arrow' + dir)), 80)
    await wait(195)
    let current, t
    for (let j = 0; j < 9; j++) {
      current = await frame()
      const m = markers(current, box)
        .filter((m) => m.color === start.color)
        .sort((a, b) => dist(a, next) - dist(b, next))[0]
      if (m && t && dist(t, m) < 1.25 && j >= 2) {
        t = m
        break
      }
      t = m
      await wait(115)
    }
    const reached = t && dist(t, goal) < stride * 0.55 && dist(next, goal) < stride * 0.7
    if (reached) {
      result.contact = await shot('mini-contact')
      // Transition text often animates before the next layout appears.
      // Keep the contact frame and check that the actor respawns elsewhere.
      for (let k = 0; k < 16; k++) {
        await wait(480)
        current = await frame()
        if (
          markers(current, box).some((m) => m.color === start.color && dist(m, goal) > stride) &&
          !islands(current, box).some((z) => dist(z, goal) < stride * 0.5)
        )
          break
      }
    }
    let changes = 0,
      count = 0
    for (let y = box.y; y < box.y + box.height; y += 2)
      for (let x = box.x; x < box.x + box.width; x += 2) {
        count++
        if (Math.abs(bright(im, x, y) - bright(current, x, y)) > 95) changes++
      }
    trace.push({ dir, from: player, observed: t, changed: +(changes / count).toFixed(4) })
    if (changes / count > 0.1) {
      if (
        reached &&
        seen.length >= 2 &&
        !islands(current, box).some((z) => dist(z, goal) < stride * 0.5) &&
        markers(current, box).some((m) => m.color === start.color && dist(m, goal) > stride)
      ) {
        result.ok = true
        result.outcome = '跟踪角色移动 ' + (i + 1) + ' 次。到达目标时切换画面，未核对关卡编号'
        return result
      }
      break
    }
    if (!t || reached) break
    if (dist(t, player) < 0.42 * stride) blocked.push({ ...player, dir })
    else {
      if (dist(t, next) > 0.6 * stride) break
      seen.push(player)
      stride = stride * 0.65 + dist(t, player) * 0.35
      player = t
    }
    im = current
  }
  result.outcome = result.contact
    ? '角色已触及目标，未核对新地图，请复核接触帧'
    : '跟踪到 ' + seen.length + ' 次位移，未确认目标'
  return result
}
