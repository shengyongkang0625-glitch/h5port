function mountFeed(start, port, canvas) {
  const ready = dy.deferFeedReady()
  let visible = false,
    started = false,
    area
  const feed = {
    width: innerWidth,
    height: innerHeight,
    dpr: devicePixelRatio,
    touch: (fn) =>
      canvas.addEventListener('pointerup', (e) => {
        const x = e.clientX,
          y = e.clientY
        if (
          visible &&
          !area.avoidAreas?.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
        )
          fn(x, y)
      }),
  }
  function layout() {
    if (!visible || !area) return
    feed.width = innerWidth
    feed.height = innerHeight
    const safe = area.safeArea || {}
    let left = safe.left || 0,
      right = safe.right ?? innerWidth,
      top = safe.top || 0,
      bottom = safe.bottom ?? innerHeight
    for (const r of area.avoidAreas || []) {
      if (r.left >= right || r.right <= left || r.top >= bottom || r.bottom <= top) continue
      const options = [
        [left, top, r.left, bottom],
        [r.right, top, right, bottom],
        [left, top, right, r.top],
        [left, r.bottom, right, bottom],
      ]
      const score = ([x, y, x2, y2]) => Math.min((x2 - x) / 360, (y2 - y) / 600)
      const next = options.sort((a, b) => score(b) - score(a))[0]
      if (score(next) > 0) [left, top, right, bottom] = next
    }
    feed.safe = { top, left, right, bottom }
    if (started) feed.redraw?.()
    else {
      started = true
      Promise.resolve(start(canvas, port, feed))
        .then(() => requestAnimationFrame(() => ready()))
        .catch(() => console.error('推荐流游戏启动失败，未通知宿主就绪'))
    }
  }
  const sub = dy.watchSafeArea((snapshot) => {
    area = snapshot
    layout()
  })
  dy.onLifecycleChange((s) => {
    visible = s.visible
    layout()
  })
  window.addEventListener('resize', layout)
  window.addEventListener('pagehide', () => sub?.unsubscribe())
}
