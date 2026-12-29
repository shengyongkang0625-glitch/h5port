import fs from 'node:fs'
import { PNG } from 'pngjs'

// Analyse the actual simulator frame, not any texture in the input.  A
// quantised connected component identifies usable surfaces; choose several
// spatially separated interior points rather than a screen-size recipe.
export function frameMap(image, width, height, smooth = false) {
  const { data, width: iw, height: ih } = image
  const w = Math.min(iw, smooth ? 640 : 220),
    h = Math.max(1, Math.round((ih * w) / iw)),
    n = w * h
  const color = new Uint32Array(n),
    rgb = new Uint8Array(n * 3),
    owner = new Uint32Array(n)
  const pixels = (x, y) => 4 * (Math.floor(((y + 0.5) * ih) / h) * iw + Math.floor(((x + 0.5) * iw) / w))
  for (let i = 0; i < n; i++) {
    let off = pixels(i % w, Math.floor(i / w))
    for (let k = 0; k < 3; k++) rgb[3 * i + k] = data[off + k]
    color[i] = ((data[off] >> 4) << 8) | ((data[off + 1] >> 4) << 4) | (data[off + 2] >> 4)
  }
  const rows = [],
    buf = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    if (owner[i]) continue
    const key = i + 1
    let start = 0,
      len = 1,
      x1 = w,
      x2 = 0,
      y1 = h,
      y2 = 0
    buf[0] = i
    owner[i] = key
    while (start < len) {
      const j = buf[start++],
        x = j % w,
        y = (j - x) / w
      x1 = Math.min(x, x1)
      x2 = Math.max(x, x2)
      y1 = Math.min(y, y1)
      y2 = Math.max(y, y2)
      for (const k of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w]) {
        if (
          k >= 0 &&
          k < n &&
          !owner[k] &&
          (smooth
            ? Math.abs(rgb[3 * k] - rgb[3 * j]) +
                Math.abs(rgb[3 * k + 1] - rgb[3 * j + 1]) +
                Math.abs(rgb[3 * k + 2] - rgb[3 * j + 2]) <
              39
            : color[k] === color[i] ||
              Math.abs(rgb[3 * k] - rgb[3 * i]) +
                Math.abs(rgb[3 * k + 1] - rgb[3 * i + 1]) +
                Math.abs(rgb[3 * k + 2] - rgb[3 * i + 2]) <
                32)
        ) {
          owner[k] = key
          buf[len++] = k
        }
      }
    }
    if (len < Math.max(14, n * 0.00035)) continue
    const bw = x2 - x1 + 1,
      bh = y2 - y1 + 1
    const tap = [Math.round((width * (x1 + x2 + 1)) / 2 / w), Math.round((height * (y1 + y2 + 1)) / 2 / h)]
    const rect = [(x1 * width) / w, (y1 * height) / h, (bw * width) / w, (bh * height) / h].map(Math.round)
    const c = [...rgb.slice(3 * i, 3 * i + 3)]
    rows.push({
      key,
      rect,
      tap,
      c,
      share: len / n,
      fill: len / (bw * bh),
      sat: Math.max(...c) - Math.min(...c),
    })
  }
  rows.sort((a, b) => b.share - a.share)
  const planes = rows.filter(
    (a) => a.share > 0.06 && a.rect[2] > 0.38 * width && a.rect[3] > 0.31 * height && Math.max(...a.c) > 42,
  )
  const pad = Math.max(3, Math.round(0.039 * Math.min(w, h))),
    areas = []
  for (const a of planes.slice(0, 3)) {
    const options = []
    for (let y = Math.floor(h * 0.18); y < h * 0.79; y += 2)
      for (let x = Math.floor(w * 0.15); x < w * 0.85; x += 2) {
        const p = x + y * w
        if (owner[p] !== a.key) continue
        let clearance = 0
        outer: for (let radius = 1; radius <= pad * 3; radius++) {
          for (let z = -radius; z <= radius; z++) {
            if (
              [p + radius + z * w, p - radius + z * w, p + z + radius * w, p + z - radius * w].some(
                (k) => owner[k] !== a.key,
              )
            )
              break outer
          }
          clearance++
        }
        if (clearance < pad) continue
        options.push({
          tap: [Math.round((width * (x + 0.5)) / w), Math.round((height * (y + 0.5)) / h)],
          clearance: Math.round((clearance * width) / w),
          rank: Math.min(clearance, pad * 2) - Math.abs(x / w - 0.5) - Math.abs(y / h - 0.5),
          share: +a.share.toFixed(3),
          color: a.c,
        })
      }
    for (const o of options.sort((a, b) => b.rank - a.rank)) {
      if (areas.length >= 6) break
      if (areas.every((t) => distance(t.tap, o.tap) > Math.min(width, height) * 0.23)) {
        delete o.rank
        areas.push(o)
      }
    }
  }
  // Bounded, button-like colour islands. Exclude edge controls, common
  // close/reset positions, narrow labels and unrelated map-sized patches.
  const widgets = rows
    .filter(
      (a) =>
        a.sat >= 38 &&
        a.fill > 0.41 &&
        a.rect[2] >= 28 &&
        a.rect[3] >= 22 &&
        a.rect[2] / a.rect[3] > 0.72 &&
        a.rect[2] / a.rect[3] < 7 &&
        a.share < 0.14 &&
        a.tap[0] > 0.14 * width &&
        a.tap[0] < 0.86 * width &&
        a.tap[1] > 0.25 * height &&
        a.tap[1] < 0.91 * height,
    )
    .map(({ rect, tap, c, fill }) => ({ tap, rect, color: c, fill: +fill.toFixed(2) }))
    .slice(0, 20)
  const tiles = rows
    .filter(
      (a) =>
        a.fill > 0.42 &&
        a.rect[2] >= 16 &&
        a.rect[3] >= 14 &&
        a.rect[2] / a.rect[3] > 0.64 &&
        a.rect[2] / a.rect[3] < 1.65 &&
        a.share < 0.07,
    )
    .map(({ tap, rect }) => ({ tap, size: rect.slice(2) }))
    .slice(0, 240)
  return { areas, widgets, tiles }
}
export function distance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}
export function scanFrame(file, w, h) {
  if (!file || !fs.existsSync(file)) return { areas: [], widgets: [] }
  return frameMap(PNG.sync.read(fs.readFileSync(file)), w, h)
}
export function visualChange(a, b, tap, w, h) {
  if (!a || !b) return null
  const before = PNG.sync.read(fs.readFileSync(a)),
    after = PNG.sync.read(fs.readFileSync(b))
  if (before.width !== after.width || before.height !== after.height) return null
  const r = Math.max(14, Math.min(w, h) * 0.075)
  let local = 0,
    total = 0,
    scene = 0
  for (let y = 0; y < before.height; y += 2)
    for (let x = 0; x < before.width; x += 2) {
      const at = (x + y * before.width) * 4
      const changed =
        Math.abs(before.data[at] - after.data[at]) +
          Math.abs(before.data[at + 1] - after.data[at + 1]) +
          Math.abs(before.data[at + 2] - after.data[at + 2]) >
        76
      const dx = (x * w) / before.width - tap[0],
        dy = (y * h) / before.height - tap[1]
      if (dx * dx + dy * dy < r * r) {
        total++
        if (changed) local++
      }
      if (changed) scene++
    }
  return {
    nearTap: +(local / Math.max(1, total)).toFixed(4),
    frame: +((4 * scene) / before.width / before.height).toFixed(4),
  }
}
