import { PNG } from 'pngjs'
import fs from 'node:fs'
import path from 'node:path'

// Coarse RGB cells ignore subpixel lettering. This is a review hint, never a
// compatibility verdict. Animations, loads and aspect ratios can all differ.
export function frameGrid(buffer) {
  const { width, height, data } = PNG.sync.read(buffer)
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

export function reviewFrames(items, folder) {
  const rendered = items.filter((i) => i.startup.status === 'rendered' && i.startup.screenshot)
  const ref = rendered.find((i) => i.kind === 'h5')
  if (!ref || rendered.length < 2) return
  const load = (r) => frameGrid(fs.readFileSync(path.join(folder, r.channel + '.png')))
  const grid = load(ref)
  for (const r of rendered) {
    if (r === ref) continue
    const result = compareGrids(grid, load(r))
    r.frameComparison = { reference: ref.channel, ...result }
    if (result.needsReview)
      r.review.push('与' + ref.label + '首屏差异较大。先排除动画或加载时机，再检查画面偏移、裁切和遮挡。')
  }
}
