import { parse } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'

// Pixi 7's Application.render is also present in bundles that rename the
// Application class. Match its full method body, never a comment or string.
export function pixiInspectSource(js) {
  if (js.includes('__hp.captureStage')) return js
  let ast
  try {
    ast = parse(js, { ecmaVersion: 'latest', allowReturnOutsideFunction: true })
  } catch {
    return js
  }
  const renders = [],
    apps = []
  walk(ast, (node) => {
    if (node.type === 'MethodDefinition' && node.key.name === 'render' && !node.static) {
      const body = node.value.body.body
      if (body.length !== 1 || body[0].type !== 'ExpressionStatement') return
      const call = body[0].expression
      if (
        call.type === 'CallExpression' &&
        js.slice(call.start, call.end).replace(/\s+/g, '') === 'this.renderer.render(this.stage)'
      )
        renders.push(body[0].start)
    }
    if (
      node.type === 'NewExpression' &&
      node.callee.type === 'MemberExpression' &&
      !node.callee.computed &&
      node.callee.property.name === 'Application' &&
      /^(?:window\.|globalThis\.)?PIXI$/.test(js.slice(node.callee.object.start, node.callee.object.end))
    ) {
      apps.push(node)
      return false
    }
  })
  if (renders.length === 1 && /pixi\.js\s*-\s*v7\.|@pixi\/app/i.test(js)) {
    const at = renders[0]
    return js.slice(0, at) + '__hp.captureStage(this);' + js.slice(at)
  }
  // Unbundled namespace calls. Preserve the instance even for a void hook.
  for (const { start, end } of apps.reverse())
    js = js.slice(0, start) + '((a)=>(__hp.captureStage(a),a))(' + js.slice(start, end) + ')' + js.slice(end)
  return js
}

// Injected into the local simulator. Pixi world coordinates are logical
// pixels. Return backing-store rectangles, leaving CSS and safe-area mapping
// to the host. Do not dispatch input or force a new render.
export function stagePoints(app) {
  const stage = app?.stage
  if (!stage || stage.destroyed) return []
  const view = app.view || app.renderer?.view
  const scale = app.renderer?.resolution || 1
  const width = view?.width || app.screen?.width * scale
  const height = view?.height || app.screen?.height * scale
  const events = [
    'pointertap',
    'pointerdown',
    'pointerup',
    'tap',
    'touchstart',
    'touchend',
    'click',
    'mousedown',
    'mouseup',
  ]
  const labels = [],
    buttons = []
  const boundary = app.renderer?.events?.rootBoundary
  // Pixi sets rootTarget only on first input. Supply it on a separate
  // receiver so inspecting the initial frame leaves the live target alone.
  const hit = boundary?.hitTest && Object.assign(Object.create(boundary), { rootTarget: stage })
  function bounds(n, button) {
    const a = n.hitArea,
      transform = n.worldTransform
    if (!button || !transform?.apply || !(a?.width > 0 && a.height > 0)) return n.getBounds(true)
    // A rectangular hitArea may extend beyond the artwork. Transform all
    // four corners to account for rotation, mirroring and nested scaling.
    const points = [a.x, a.x + a.width].flatMap((x) =>
      [a.y, a.y + a.height].map((y) => transform.apply({ x, y })),
    )
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y)
    const x = Math.min(...xs),
      y = Math.min(...ys)
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
  }
  function box(n, button) {
    const b = bounds(n, button)
    const x = Math.max(0, b.x * scale),
      y = Math.max(0, b.y * scale)
    const right = Math.min(width, (b.x + b.width) * scale)
    const bottom = Math.min(height, (b.y + b.height) * scale)
    if (right > x && bottom > y) return { x, y, width: right - x, height: bottom - y }
  }
  function reachable(n, b) {
    if (!hit) return true
    let t = hit.hitTest((b.x + b.width / 2) / scale, (b.y + b.height / 2) / scale)
    for (; t; t = t.parent) if (t === n) return true
    return false
  }
  function visit(n, enabled, owner) {
    if (
      !n ||
      n.destroyed ||
      n.visible === false ||
      n.renderable === false ||
      n.alpha <= 0 ||
      n.worldAlpha <= 0 ||
      n.isMask
    )
      return
    enabled = enabled && n.eventMode !== 'none'
    const interactive =
      n.eventMode === 'static' || n.eventMode === 'dynamic' || (n.eventMode == null && n.interactive)
    // A static container or pointer cursor alone need not have a handler.
    const button =
      enabled &&
      n !== stage &&
      interactive &&
      events.some((e) => n.listenerCount?.(e) > 0 || typeof n['on' + e] === 'function')
    if (button) owner = []
    if (typeof n.text === 'string' && n.text.trim()) {
      const text = n.text.trim().replace(/\s+/g, ' ')
      const b = box(n)
      if (b) {
        labels.push({ tag: 'text', text, ...b })
        owner?.push(text)
      }
    }
    for (const child of n.children || []) {
      try {
        visit(child, enabled && n.interactiveChildren !== false, owner)
      } catch {
        // Skip unsupported custom nodes without losing their siblings.
      }
    }
    if (button) {
      const b = box(n, true)
      if (b && reachable(n, b)) buttons.push({ tag: 'button', text: owner.join(' '), ...b })
    }
  }
  try {
    visit(stage, true)
  } catch {
    // An unsupported custom display object must not break host inspection.
  }
  return buttons.concat(labels)
}
