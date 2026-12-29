import { PNG } from 'pngjs'
import fs from 'node:fs'
import path from 'node:path'

// Coarse RGB cells ignore subpixel lettering. This is a review hint, never a
// compatibility verdict. Animations, loads and aspect ratios can all differ.
export function frameGrid(buffer) {
  const { width, height, data } = Buffer.isBuffer(buffer) ? PNG.sync.read(buffer) : buffer
  const sums = new Float64Array(16 * 16 * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const cell = (Math.floor(16 * y / height) * 16 + Math.floor(16 * x / width)) * 4
      const pixel = (y * width + x) * 4
      for (let i = 0; i < 3; i++) sums[cell + i] += data[pixel + i]
      sums[cell + 3]++
    }
  for (let j = 0; j < sums.length; j += 4)
    for (let i = j; i < j + 3; i++) sums[i] /= sums[j + 3] || 1
  return sums
}

export function compareGrids(ref, grid) {
  let count = 0
  for (let i = 0; i < ref.length; i += 4) {
    let distance = 0
    for (let k = 0; k < 3; k++) distance += Math.abs(ref[i+k] - grid[i+k])
    if (distance > 90) count++
  }
  return { changedCells: count, totalCells: 256, needsReview: count >= 52 }
}

// A displaced button can be invisible to 16×16 averages. Discount a one-pixel
// displacement in either direction. Count a pixel once, even if both sides differ.
export function compareDetails(a, b) {
  const { width, height } = a
  if (width !== b.width || height !== b.height) return null
  const cells = new Uint32Array(256)
  const regions = new Uint32Array(9)
  const distance = (p, i, q, j) =>
    Math.abs(p[i] - q[j]) + Math.abs(p[i+1] - q[j+1]) + Math.abs(p[i+2] - q[j+2])
  const matchesNear = (p, i, q, x, y) => {
    for (let v = Math.max(0, y-1); v <= Math.min(height-1, y+1); v++)
      for (let u = Math.max(0, x-1); u <= Math.min(width-1, x+1); u++)
        if (distance(p, i, q, (v * width + u) * 4) <= 90) return true
    return false
  }
  let changed = 0
  for (let y=0; y<height; y++)
    for (let x=0; x<width; x++) {
      const i = (y * width + x) * 4
      if (distance(a.data, i, b.data, i) <= 90) continue
      if (matchesNear(a.data,i,b.data,x,y) && matchesNear(b.data,i,a.data,x,y)) continue
      changed++
      cells[Math.floor(16*y/height)*16 + Math.floor(16*x/width)]++
      regions[Math.floor(3*y/height)*3 + Math.floor(3*x/width)]++
    }
  const pixels = width * height
  const clusters = cells.filter(n => n >= Math.max(3, pixels / 256 * 0.03)).length
  if (changed < pixels * 0.005 || clusters < 8) return null
  const peak = regions.indexOf(Math.max(...regions))
  return { region: peak, changedPixels: changed, totalPixels: pixels, cells: clusters }
}

export function detailLabel(region, en = false) {
  const labels = en
    ? ['top left', 'top center', 'top right', 'middle left', 'center', 'middle right', 'bottom left', 'bottom center', 'bottom right']
    : ['左上', '上方中央', '右上', '左侧中部', '中央', '右侧中部', '左下', '下方中央', '右下']
  return labels[region]
}

export function reviewFrames(items, folder) {
  const rendered = items.filter((i) => i.startup.status === 'rendered' && i.startup.screenshot)
  const ref = rendered.find((i) => i.kind === 'h5')
  if (!ref || rendered.length < 2) return
  const load = (r) => PNG.sync.read(fs.readFileSync(path.join(folder, r.channel + '.png')))
  const base = load(ref)
  const grid = frameGrid(base)
  for (const r of rendered) {
    if (r === ref) continue
    const image = load(r)
    const result = compareGrids(grid, frameGrid(image))
    const detail = !result.needsReview && compareDetails(base, image)
    if (detail) {
      result.detail = detail
      result.needsReview = true
    }
    r.frameComparison = { reference: ref.channel, ...result }
    if (result.needsReview)
      r.review.push(detail
        ? '与' + ref.label + '首屏局部差异集中在' + detailLabel(detail.region) + '。请核对按钮、文字与动画时机。'
        : '与' + ref.label + '首屏差异较大。先排除动画或加载时机，再检查画面偏移、裁切和遮挡。')
  }
}
