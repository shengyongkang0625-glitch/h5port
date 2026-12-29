import { assert } from './core.mjs'
import { playMini } from './play-mini.mjs'

export function deviceProfiles(orientation) {
  assert(['portrait', 'landscape'].includes(orientation), '项目方向需为 portrait 或 landscape')
  const landscape = orientation === 'landscape'
  return [
    ['compact', 320, 568, 1, 0],
    ['notch', 375, 812, 2, 44],
    ['tall', 430, 932, 3, 59],
  ].map(([profile, w, h, dpr, inset]) => ({
    profile,
    width: landscape ? h : w,
    height: landscape ? w : h,
    dpr,
    safe: !inset ? [0, 0, 0, 0] : landscape ? [0, inset, 21, inset] : [inset, 0, 34, 0],
  }))
}

function inspectEdges(nodes, { width, height, safe }) {
  const [top, right, bottom, left] = safe
  const outside = []
  let inspected = 0
  for (const n of nodes || []) {
    // Background canvases and layout containers may intentionally span the viewport.
    if (n.tag === 'canvas' || (!n.text && n.tag !== 'button' && n.tag !== 'a')) continue
    if (![n.x, n.y, n.width, n.height].every(Number.isFinite) || n.width <= 0 || n.height <= 0) continue
    inspected++
    const edges = []
    if (n.y < top) edges.push('top')
    if (n.x + n.width > width - right) edges.push('right')
    if (n.y + n.height > height - bottom) edges.push('bottom')
    if (n.x < left) edges.push('left')
    if (edges.length) outside.push({ ...n, edges })
  }
  return { inspected, outside }
}

const count = (n) => Number.isSafeInteger(n) && n >= 0
function growth(start, atShow, end) {
  return [start, atShow, end].every(count) && start <= atShow && atShow <= end ? end - atShow : null
}
const validScreen = (a) => Array.isArray(a) && a.length === 2 && a.every((n) => count(n) && n > 0)

// The frame source is the host's animation callback, which may also run while
// hidden. Only callbacks and main-screen writes *after* Show are evidence here.
export function deviceObservation(profile, row) {
  const first = row.initial || {}
  const framesAfterShow = growth(first.frames, row.framesAtShow, row.frames)
  const drawsAfterShow = growth(first.draws, row.drawsAtShow, row.draws)
  const listeners = row.api?.onHide > 0 && row.api?.onShow > 0
  const detail =
    first.visible === true &&
    row.visible === true &&
    first.draws > 0 &&
    row.draws > 0 &&
    validScreen(first.screen) &&
    validScreen(row.screen)
  const before = inspectEdges(first.nodes, profile),
    after = inspectEdges(row.nodes, profile)
  const outside = before.outside.length + after.outside.length
  const safeArea = {
    before,
    after,
    status: outside ? 'review' : before.inspected && after.inspected ? 'sampled' : 'unverified',
  }
  const warnings = []
  if (outside) warnings.push('可观测的文字或控件边界超出安全区，请对照首尾截图复核')
  const scale = validScreen(row.screen)
    ? [row.screen[0] / profile.width, row.screen[1] / profile.height]
    : null
  if (scale?.some((n) => Math.abs(n - profile.dpr) > 0.01))
    warnings.push('主画布像素倍率与模拟 DPR 不同，请复核清晰度和缩放策略')
  let status = 'observed',
    reason = '首尾画面有细节，回到前台后宿主帧回调和主屏绘制计数均增长'
  if (
    row.status === 'failed' ||
    row.error ||
    row.errors?.length ||
    row.missing?.length ||
    row.blocked?.length ||
    row.eventCounts?.game_error ||
    first.eventCounts?.game_error
  ) {
    status = 'failed'
    reason = row.error || row.errors?.[0] || '宿主报错、资源缺失、网络依赖被阻断或游戏报告异常'
  } else if (framesAfterShow === 0) {
    status = 'no-frames'
    reason = '回到前台后采样期内未观察到新增帧回调，按需绘制的静态画面也可能出现此结果'
  } else if (
    !detail ||
    framesAfterShow === null ||
    drawsAfterShow === null ||
    !listeners ||
    !drawsAfterShow
  ) {
    status = 'unverified'
    reason = !detail
      ? '首屏或恢复后的有效绘制证据不足'
      : !listeners
        ? '未观察到宿主同时注册前后台监听'
        : drawsAfterShow === 0
          ? '有帧回调但未观察到主屏新增绘制'
          : '缺少可靠的恢复时刻计数，无法确认恢复后的增长'
  }
  return {
    ...profile,
    channel: row.channel,
    status,
    reason,
    sha256: row.sha256,
    before: row.before,
    path: row.path,
    initial: { screen: first.screen, visible: first.visible, frames: first.frames, draws: first.draws },
    screen: row.screen,
    visible: row.visible,
    gpu: row.gpu,
    display: row.display,
    scale,
    listeners,
    frames: row.frames,
    draws: row.draws,
    framesAtShow: row.framesAtShow,
    drawsAtShow: row.drawsAtShow,
    framesAfterShow,
    drawsAfterShow,
    safeArea,
    warnings,
    errors: row.errors,
    missing: row.missing,
    blocked: row.blocked,
  }
}

export async function devices(p, db, o = {}) {
  const selected = o.to ? o.to.split(',') : p.targets
  assert(
    selected.every((c) => p.targets.includes(c)) && new Set(selected).size === selected.length,
    '请选择项目中已配置且不重复的渠道',
  )
  const targets = selected.filter((c) => ['wechat', 'toutiao'].includes(c))
  assert(targets.length, '请指定微信或抖音小游戏 --to wechat,toutiao')
  const items = []
  const steps = [
    { lifecycle: 'hide', wait: 250 },
    { lifecycle: 'show', wait: 650 },
  ]
  for (const device of deviceProfiles(p.cfg.orientation)) {
    const { profile, ...viewport } = device
    const result = await playMini({ ...p, targets }, db, { ...viewport, startup: 2150, steps })
    for (const channel of targets) {
      const row = result.items.find((item) => item.channel === channel)
      items.push(deviceObservation(device, row || { channel, error: '未返回该渠道的模拟结果' }))
    }
  }
  const summary = {
    total: items.length,
    observed: 0,
    unverified: 0,
    'no-frames': 0,
    failed: 0,
    safeAreaReview: 0,
    safeAreaUnverified: 0,
  }
  const changedBuilds = targets.filter((channel) => {
    const builds = items.filter((item) => item.channel === channel && item.sha256)
    return new Set(builds.map((item) => item.sha256)).size > 1
  })
  for (const item of items) {
    summary[item.status]++
    if (item.safeArea.status === 'review') summary.safeAreaReview++
    if (item.safeArea.status === 'unverified') summary.safeAreaUnverified++
    if (changedBuilds.includes(item.channel))
      item.warnings.push('该渠道在不同尺寸下使用了不同构建，请固定代码和配置后再比较')
  }
  return {
    ok: summary.observed === summary.total,
    scope:
      '本机 Chrome 模拟小游戏宿主，仅检查画面和前后台恢复。没有操作玩法、连接平台或验证真机。安全区只抽查可见文字和控件节点。',
    orientation: p.cfg.orientation,
    steps,
    summary,
    changedBuilds,
    items,
    skipped: selected.filter((c) => !targets.includes(c)),
  }
}
