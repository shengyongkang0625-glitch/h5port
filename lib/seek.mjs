import { PNG } from 'pngjs'

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const center = (n) => [Math.round(n.x + n.width / 2), Math.round(n.y + n.height / 2)]
export function coins(labels) {
  const amounts = labels.flatMap((t) => [...t.matchAll(/(?:^|\s)(?:coins?|金币)\s*[:：]\s*(\d+)\b/gi)])
  if (amounts.length === 1) return Number(amounts[0][1])
}

// Find small, flat, saturated components inside the actual canvas. No scene
// inspection, sprite names, palette constants or game-specific dimensions.
export function markers(image, box) {
  const { data, width: w, height: h } = image
  const min = Math.max(4, Math.min(box.width, box.height) * 0.01)
  const max = Math.min(box.width, box.height) * 0.13
  const out = [],
    colors = new Uint32Array(w * h)
  for (let y = Math.max(1, box.y); y < Math.min(h - 1, box.y + box.height); y++) {
    for (let x = Math.max(1, box.x); x < Math.min(w - 1, box.x + box.width); x++) {
      const i = y * w + x,
        r = data[i * 4],
        g = data[i * 4 + 1],
        b = data[i * 4 + 2]
      const bright = Math.max(r, g, b)
      if (bright > 136 && bright - Math.min(r, g, b) > 60)
        colors[i] = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)
    }
  }
  const stack = []
  for (let i = 0; i < colors.length; i++) {
    const color = colors[i]
    if (!color) continue
    let l = w,
      r = 0,
      t = h,
      b = 0,
      count = 0
    stack.push(i)
    colors[i] = 0
    while (stack.length) {
      const v = stack.pop(),
        x = v % w,
        y = Math.floor(v / w)
      count++
      l = Math.min(l, x)
      r = Math.max(r, x)
      t = Math.min(t, y)
      b = Math.max(b, y)
      for (const n of [v - 1, v + 1, v - w, v + w])
        if (colors[n] === color) {
          colors[n] = 0
          stack.push(n)
        }
    }
    const width = r - l + 1,
      height = b - t + 1
    if (
      width >= min &&
      height >= min &&
      width <= max &&
      height <= max &&
      Math.min(width, height) > 0.68 * Math.max(width, height) &&
      count >= 0.45 * width * height
    )
      out.push({ x: (l + r) / 2, y: (b + t) / 2, color, size: Math.max(width, height) })
  }
  return out
}
const byDistance = (p) => (a, b) => dist(a, p) - dist(b, p)
export function findTargets(first, second, box) {
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const stationary = second.filter((n) => first.some((p) => n.color === p.color && dist(n, p) < 1.5))
  const player = stationary.sort(byDistance(middle))[0]
  if (!player || dist(player, middle) > Math.min(box.width, box.height) * 0.22) return
  const groups = new Map()
  for (const p of stationary) {
    if (p.color === player.color || p.size > player.size * 1.2) continue
    if (!groups.has(p.color)) groups.set(p.color, [])
    groups.get(p.color).push(p)
  }
  const targets = [...groups.values()]
    .filter((g) => g.length >= 2 && g.length <= 40)
    .sort((a, b) => b.length - a.length)[0]
  if (targets) return { player, targets: targets.sort(byDistance(player)) }
}

export async function seek({ page, touch, shot, width, height }) {
  const read = () => page.evaluate(() => window.__mini.read())
  const base = await read(),
    labels = base.finalLabels,
    old = coins(labels)
  const keys = {}
  for (const dir of ['Left', 'Right', 'Up', 'Down']) {
    const n = base.nodes.find((n) => n.id === 'hp-key-Arrow' + dir)
    if (!n) return
    keys[dir] = center(n)
  }
  const box = base.nodes
    .filter((n) => n.tag === 'canvas' && n.width > 0 && n.height > 0)
    .sort((a, b) => b.width * b.height - a.width * a.height)[0]
  if (!box || !Number.isFinite(old)) return
  const result = {
    kind: 'seek',
    goal: '用方向键收集附近物品',
    ok: false,
    steps: [],
    beforeLabels: labels.slice(0, 50),
  }
  const frame = async () => {
    const image = PNG.sync.read(await page.screenshot({ scale: 'css' }))
    if (image.width !== width || image.height !== height) throw Error('画面与触控坐标不一致')
    return markers(image, box)
  }
  try {
    const first = await frame()
    await page.waitForTimeout(110)
    result.before = await shot('mini-decision')
    const scene = findTargets(first, await frame(), box)
    if (!scene) return { ...result, error: '未找到静止角色及同色成组物品' }
    let { player, targets } = scene
    result.choice = { player, targets: targets.slice(0, 8) }
    let speed,
      avoid,
      stuck = 0
    for (let i = 0; i < 9 && targets.length; i++) {
      const dest = targets[0]
      const dx = dest.x - player.x,
        dy = dest.y - player.y
      const horizontal = avoid ? avoid !== 'x' : Math.abs(dx) >= Math.abs(dy)
      avoid = null
      const delta = horizontal ? dx : dy
      const hold = keys[horizontal ? (dx < 0 ? 'Left' : 'Right') : dy < 0 ? 'Up' : 'Down']
      const duration = speed ? Math.max(45, Math.min(620, Math.round(Math.abs(delta) / speed))) : 145
      result.steps.push({ hold, duration, wait: 80 })
      await touch('touchStart', hold)
      try {
        await page.waitForTimeout(duration)
      } finally {
        await touch('touchEnd')
      }
      await page.waitForTimeout(80)
      const after = await read(),
        count = coins(after.finalLabels)
      if (!i) result.middle = await shot('mini-movement')
      if (
        !Number.isFinite(count) ||
        /game over|try again|重新开始|游戏结束/i.test(after.finalLabels.join(' '))
      )
        break
      if (count > old && after.touchControls?.moves > base.touchControls?.moves) {
        result.ok = true
        result.outcome = '金币 ' + old + ' → ' + count + '，已核对画面计数增加'
        return result
      }
      const next = (await frame())
        .filter((p) => p.color === player.color && p.size > player.size * 0.72)
        .sort(byDistance(player))[0]
      if (!next) break
      const moved = dist(player, next)
      if (moved < Math.max(2, player.size * 0.16)) {
        avoid = horizontal ? 'x' : 'y'
        if (++stuck >= 2) {
          targets.shift()
          stuck = 0
          avoid = null
        }
      } else if (!speed || moved > duration * speed * 0.65) {
        speed = moved / duration
        stuck = 0
      }
      player = next
    }
    result.outcome = '未观察到金币计数增加'
  } catch (e) {
    result.error = e.message.slice(0, 180)
  }
  return result
}
