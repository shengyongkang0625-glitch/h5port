function mountMini(start, port, api, screen) {
  const canvas = screen || api.createCanvas()
  const vp = api.getWindowInfo ? api.getWindowInfo() : api.getSystemInfoSync()
  const touch = (fn) =>
    api.onTouchStart((e) => {
      const t = e.changedTouches?.[0] || e.touches?.[0]
      if (t) fn(t.clientX ?? t.x, t.clientY ?? t.y)
    })
  start(canvas, port, {
    width: vp.windowWidth || vp.screenWidth,
    height: vp.windowHeight || vp.screenHeight,
    dpr: vp.pixelRatio || 1,
    safe: vp.safeArea,
    touch,
  })
}
