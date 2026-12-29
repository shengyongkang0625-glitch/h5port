// Fit a repeated square lattice without knowing the grid size, origin or palette.
import { frameMap } from './vision.mjs'
function group(a, pad) {
  const groups = []
  for (const v of a.sort((x, y) => x - y)) {
    let g = groups.at(-1)
    if (!g || Math.abs(g.mean - v) > pad) groups.push((g = { mean: v, n: 0 }))
    g.mean += (v - g.mean) / ++g.n
  }
  return groups.filter((g) => g.n >= 2).map((g) => g.mean)
}
function sequences(ns, pitch) {
  return ns
    .map((x) => {
      const seq = [x]
      for (let i = 1; i < 16; i++) {
        const m = ns.find((y) => Math.abs(y - (x + pitch * i)) <= pitch * 0.17)
        if (m === undefined) break
        seq.push(m)
      }
      return seq
    })
    .filter((s) => s.length >= 3)
}
export function lattice(tiles) {
  let best = null
  const scales = new Set(tiles.map((t) => Math.round(Math.max(...t.size) / 4) * 4))
  for (const a of scales) {
    const use = tiles.filter((t) => t.size.every((n) => n > a * 0.57 && n < a * 1.23))
    if (use.length < 9) continue
    const [xx, yy] = [0, 1].map((k) =>
      group(
        use.map((t) => t.tap[k]),
        0.19 * a,
      ),
    )
    for (let p = 0.87 * a; p < a * 1.66; p += 0.022 * a) {
      const cols = sequences(xx, p),
        rows = sequences(yy, p)
      for (let x of cols)
        for (let y of rows) {
          const n = x.length * y.length
          if (n < 12 || n <= (best?.score || 0) || n > use.length * 2) continue
          const occupied = new Set()
          for (const t of use) {
            const c = x.findIndex((k) => Math.abs(t.tap[0] - k) < 0.23 * p),
              r = y.findIndex((k) => Math.abs(t.tap[1] - k) < 0.23 * p)
            if (c >= 0 && r >= 0) occupied.add(r * 100 + c)
          }
          const score = occupied.size * 0.8 + n * 0.2
          if (occupied.size >= n * 0.55 && score > (best?.score || 0))
            best = { score, x: x.map(Math.round), y: y.map(Math.round), occupied: occupied.size }
        }
    }
  }
  return best
}
const dist = (a, b) => Math.hypot(...a.map((n, i) => n - b[i]))
export function readBoard(im) {
  const grid =
    lattice(frameMap(im, im.width, im.height, true).tiles) ||
    lattice(frameMap(im, im.width, im.height).tiles)
  if (!grid) return
  const { width: w, data: d } = im,
    palette = []
  const cells = grid.y.map((y) =>
    grid.x.map((x) => {
      const i = (y * w + x) * 4,
        color = [...d.subarray(i, i + 3)]
      let id = palette.findIndex((p) => dist(p, color) < 46)
      if (id < 0) id = palette.push(color) - 1
      return id
    }),
  )
  return { ...grid, cells, colors: palette.length }
}
export function bestMove({ x, y, cells, colors }) {
  if (colors < 3 || colors > 10 || x.length < 5 || y.length < 5) return
  function line(r, c) {
    const value = cells[r][c]
    let total = 0
    for (const [dr, dc] of [
      [0, 1],
      [1, 0],
    ]) {
      let n = 1
      for (const sign of [-1, 1])
        for (let i = 1; cells[r + sign * dr * i]?.[c + sign * dc * i] === value; i++) n++
      if (n >= 3) total += n
    }
    return total
  }
  let best
  for (let i = 0; i < y.length; i++)
    for (let j = 0; j < x.length; j++) {
      if (line(i, j)) return // animation in progress, or not a match board
      for (const [r, c] of [
        [i, j + 1],
        [i + 1, j],
      ]) {
        const a = cells[i][j],
          b = cells[r]?.[c]
        if (a === b || b === undefined) continue
        cells[i][j] = b
        cells[r][c] = a
        const run = line(i, j) + line(r, c)
        cells[i][j] = a
        cells[r][c] = b
        if (run > (best?.run || 0)) best = { from: [x[j], y[i]], to: [x[c], y[r]], run }
      }
    }
  return best
}
// Look for bright diagonal segments flanked by dark pixels on both sides.
export function mirrors({ width: w, height: h, data: d }) {
  const lit = (x, y) => {
    const i = (y * w + x) * 4
    return d[i] + d[i + 1] + d[i + 2] > 440
  }
  const hits = []
  for (const dir of [-1, 1])
    for (let y = 10; y < h - 10; y++)
      for (let x = 10; x < w - 10; x++) {
        if (!lit(x, y) || lit(x - dir, y - 1)) continue
        let n = 0,
          edge = 0
        while (y + n < h - 8 && x + dir * n > 8 && x + dir * n < w - 8 && lit(x + dir * n, y + n)) {
          if (!lit(x + dir * n - 8, y + n) && !lit(x + dir * n + 8, y + n)) edge++
          n++
        }
        if (n >= 12 && edge >= 0.35 * n)
          hits.push({ tap: [x + dir * Math.floor(n / 2), y + Math.floor(n / 2)], dir, n })
      }
  const distinct = []
  for (const t of hits.sort((a, b) => b.n - a.n))
    if (distinct.every((u) => Math.hypot(t.tap[0] - u.tap[0], t.tap[1] - u.tap[1]) > t.n)) distinct.push(t)
  return distinct.sort((a, b) => a.tap[1] - b.tap[1]).slice(0, 12)
}
