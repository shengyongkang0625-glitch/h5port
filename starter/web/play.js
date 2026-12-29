// The same nine-star route puzzle runs on Canvas in each host.
function startGame(canvas, port, env) {
  const pen = canvas.getContext('2d')
  const colors = ['#69f8d1', '#ffa76f', '#f8db79']
  const levels = [
    [0, 1, 2, 5, 4, 3, 6, 7, 8],
    [6, 3, 0, 1, 4, 7, 8, 5, 2],
    [4, 1, 2, 5, 8, 7, 6, 3, 0],
  ]
  let points = [],
    level = 0,
    score = 0,
    won = false,
    bonus = false,
    locked = false,
    hint = '',
    ox,
    oy,
    scale
  const circle = (x, y, r, color) => {
    pen.beginPath()
    pen.arc(x, y, r, 0, Math.PI * 2)
    pen.fillStyle = color
    pen.fill()
  }
  function text(s, x, y, size, color, bold) {
    pen.textAlign = 'center'
    pen.font = (bold ? 'bold ' : '') + size + 'px sans-serif'
    pen.fillStyle = color
    pen.fillText(s, x, y)
  }
  function star(i) {
    return [76 + (i % 3) * 104, 201 + Math.floor(i / 3) * 104]
  }
  function draw() {
    const w = env?.width || innerWidth,
      h = env?.height || innerHeight
    const ratio = Math.min(2, env?.dpr || devicePixelRatio || 1)
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
    pen.scale(ratio, ratio)
    pen.fillStyle = '#0c1530'
    pen.fillRect(0, 0, w, h)
    for (let i = 0; i < 110; i++)
      circle(
        (w * ((i * 83) % 109)) / 109,
        (h * ((i * i * 13) % 113)) / 113,
        i % 5 === 0 ? 1.4 : 0.7,
        '#324568',
      )
    const pad = env?.safe || {}
    const x1 = pad.left || 0,
      x2 = pad.right || w,
      y1 = pad.top || 0,
      y2 = pad.bottom || h
    scale = Math.min((x2 - x1) / 360, (y2 - y1) / 600, 1.35)
    ox = x1 + (x2 - x1 - scale * 360) / 2
    oy = y1 + (y2 - y1 - scale * 600) / 2
    pen.translate(ox, oy)
    pen.scale(scale, scale)
    const color = colors[level % 3],
      route = levels[level % 3]
    text('✦   星 轨 接 力   ✦', 180, 48, 30, '#fff', true)
    text(
      '第 ' + (level + 1) + ' 关     ·     ' + score + ' 分     ·     ×' + port.ops.multiplier,
      180,
      86,
      16,
      color,
      true,
    )
    text(won ? '星轨已连通！' : hint || '从闪亮的星出发，横竖走遍九颗星', 180, 131, 16, '#cfdbfd')
    for (let i = 0; i < 9; i++) {
      const [x, y] = star(i)
      circle(x, y, 29, '#213055')
      if (i === route[8]) circle(x, y, 24, '#594657')
    }
    if (points.length) {
      pen.strokeStyle = color
      pen.lineWidth = 5
      pen.beginPath()
      points.forEach((i, n) => {
        const [x, y] = star(i)
        if (n) pen.lineTo(x, y)
        else pen.moveTo(x, y)
      })
      pen.stroke()
    }
    for (let i = 0; i < 9; i++) {
      const [x, y] = star(i),
        j = points.indexOf(i)
      if (j >= 0) {
        circle(x, y, 22, color)
        text(String(j + 1), x, y + 6, 18, '#0c1530', true)
      } else if (i === route[0]) {
        circle(x, y, 24, color)
        text('起', x, y + 6, 18, '#0c1530', true)
      } else if (i === route[8]) text('终', x, y + 6, 18, '#ffd8a8', true)
      else text('✦', x, y + 8, 23, '#90aada')
    }
    text(won ? '下一关   →' : '重新连线', 180, 492, 20, color, true)
    if (won && port.canReward())
      text(bonus ? '额外积分已领取' : '▶ 看视频 · 再获一份积分', 180, 534, 16, '#ffe59a')
    const note = port.ops.announcement || '先点起点，再依次点亮相邻星星。终点留到最后。'
    text(note.slice(0, 24), 180, 566, 13, '#b2bedc')
    text(note.slice(24), 180, 584, 13, '#b2bedc')
  }
  async function tapAt(px, py) {
    if (locked) return
    const x = (px - ox) / scale,
      y = (py - oy) / scale
    if (x < 0 || x > 360 || y < 0 || y > 600) return
    if (Math.abs(x - 180) < 110 && y > 458 && y < 509) {
      if (won) level++
      won = false
      bonus = false
      points = []
      hint = ''
      draw()
      return
    }
    if (won) {
      if (!bonus && y >= 509 && y <= 550 && port.canReward()) {
        locked = true
        try {
          const result = await port.rewarded()
          if (result.granted) {
            bonus = true
            score += 100 * port.ops.multiplier
            port.track('reward_grant', result.attempt)
          }
        } finally {
          locked = false
          draw()
        }
      }
      return
    }
    const route = levels[level % 3]
    const i = route.find((n) => {
      const [a, b] = star(n)
      return Math.hypot(x - a, y - b) < 43
    })
    if (i === undefined) return
    const from = points[points.length - 1]
    hint = ''
    if (!points.length && i !== route[0]) hint = '请先点亮起点'
    else if (i === route[8] && points.length < 8) hint = '终点留到最后'
    else if (points.includes(i)) points = points.slice(0, points.indexOf(i) + 1)
    else if (
      points.length &&
      Math.abs((i % 3) - (from % 3)) + Math.abs(Math.floor(i / 3) - Math.floor(from / 3)) !== 1
    )
      hint = '每次只能横向或纵向走一格'
    else {
      if (!points.length) port.track('game_start')
      points.push(i)
      if (points.length === 9) {
        won = true
        score += 100 * port.ops.multiplier
        port.track('game_finish')
      }
    }
    draw()
  }
  if (env) {
    env.touch(tapAt)
    env.redraw = draw
  } else {
    canvas.addEventListener('pointerdown', (e) => tapAt(e.clientX, e.clientY))
    addEventListener('resize', draw)
  }
  draw()
  port.track('game_ready')
}
