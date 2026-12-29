// Douyin's sidebar is optional at runtime. No navigation on startup and no grant on navigation success.
module.exports = function createSidebar(tt, { id, W, H, left = 0, top = 0, safeArea }) {
  const key = 'hp-sidebar-badge:' + id
  const originX = Math.max(0, (safeArea?.left || 0) - left) + 12
  const originY = Math.max(0, (safeArea?.top || 0) - top) + 50
  const cx = W / 2,
    cy = H / 2
  const held = new Map()
  let earned = false,
    supported = false,
    open = false,
    dismissed = false,
    failed = false,
    waiting = false,
    persisted = false
  function returned(info) {
    if (info?.launch_from !== 'homepage' || info.location !== 'sidebar_card' || earned) return
    earned = true
    dismissed = false
    open = false
    waiting = false
    try {
      tt.setStorageSync(key, 1)
      persisted = true
    } catch {}
  }
  try {
    earned = persisted = tt.getStorageSync(key) === 1
  } catch {}
  try {
    tt.onShow(returned)
  } catch {}
  try {
    returned(tt.getLaunchOptionsSync())
  } catch {}
  try {
    if (typeof tt.navigateToScene === 'function')
      tt.checkScene({
        scene: 'sidebar',
        success(res) {
          supported = res?.isExist === true
        },
        fail() {
          supported = false
        },
      })
  } catch {}
  function navigate() {
    if (waiting || !supported || earned) return
    open = false
    waiting = true
    function fail() {
      waiting = false
      failed = true
      open = !earned
    }
    try {
      tt.navigateToScene({
        scene: 'sidebar',
        success() {
          waiting = false
        },
        fail,
      })
    } catch {
      fail()
    }
  }
  const visible = () => !dismissed && (earned || supported) && W >= 240 && H >= 216
  function target(x, y) {
    if (!open) return x >= originX && x <= originX + 92 && y >= originY && y <= originY + 32 ? 'badge' : null
    if (Math.abs(x - cx) <= 94 && Math.abs(y - cy - 38) <= 19) return earned ? 'close' : 'go'
    return 'close'
  }
  function intercept(stage, id, x, y) {
    if (stage === 'start') {
      if (!visible()) {
        dismissed = true
        return false
      }
      const hit = target(x, y)
      // Leave the game full-screen and free of overlays once play begins.
      if (!hit) {
        dismissed = true
        return false
      }
      held.set(id, hit)
      return true
    }
    if (!held.has(id)) return false
    if (stage === 'move') return true
    const hit = held.get(id)
    held.delete(id)
    if (stage === 'end' && visible() && hit === target(x, y)) {
      if (hit === 'badge') {
        open = true
        failed = false
      }
      if (hit === 'go') navigate()
      if (hit === 'close') open = false
    }
    return true
  }
  function draw(ctx) {
    if (!visible()) return
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    function box(x, y, w, h, color) {
      ctx.fillStyle = color
      ctx.fillRect(x + 3, y, w - 6, h)
      ctx.fillRect(x, y + 3, w, h - 6)
    }
    function text(s, x, y, color, size, width) {
      ctx.fillStyle = color
      ctx.font = 'bold ' + size + 'px sans-serif'
      ctx.fillText(s, x, y, width)
    }
    box(originX, originY, 92, 32, '#102f58')
    box(originX + 7, originY + 9, 14, 14, '#ffcc53')
    text(earned ? '★' : '+', originX + 14, originY + 16, '#15324c', 12, 14)
    text(earned ? '回归之星' : '侧边栏礼', originX + 55, originY + 16, '#fff4cb', 13, 62)
    if (open) {
      const w = Math.min(308, W - 24)
      ctx.fillStyle = 'rgba(5,16,38,0.54)'
      ctx.fillRect(0, 0, W, H)
      box(cx - w / 2, cy - 100, w, 200, '#102f58')
      text(earned ? '★  回归之星  ★' : '侧边栏有礼', cx, cy - 70, '#ffda67', 20, w - 14)
      text(
        earned
          ? '已解锁专属纪念徽章'
          : failed
            ? '跳转失败，可重试或手动进入'
            : '从首页侧边栏点本游戏图标返回',
        cx,
        cy - 33,
        'white',
        14,
        w - 20,
      )
      text(
        earned
          ? persisted
            ? '保存在本机，启动时展示'
            : '本次有效，未能写入本机'
          : '解锁本机「回归之星」纪念徽章',
        cx,
        cy - 9,
        '#cde7ff',
        13,
        w - 20,
      )
      box(cx - 94, cy + 19, 188, 38, '#ffda67')
      text(earned ? '知道了' : '前往侧边栏', cx, cy + 38, '#152c47', 16, 180)
      if (!earned) text('暂不前往', cx, cy + 79, 'white', 13, 150)
    }
    ctx.restore()
  }
  return {
    draw,
    intercept,
    reset() {
      held.clear()
      open = false
      waiting = false
    },
  }
}
