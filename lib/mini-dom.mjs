import { parse } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'

// An immediately invoked browser probe may opt out when offline. Keep the
// game's early return and fail closed for any unguarded transport call.
export function offlineBeacon(js, transforms, warnings) {
  if (!js.includes('sendBeacon') || !js.includes('onLine')) return js
  let ast
  try {
    ast = parse(js, { ecmaVersion: 'latest' })
  } catch {
    return js
  }
  const edits = []
  const member = (n, object, field) =>
    n?.type === 'MemberExpression' &&
    !n.computed &&
    !n.optional &&
    n.object.type === 'Identifier' &&
    n.object.name === object &&
    n.property.name === field
  for (const stmt of ast.body) {
    const call = stmt.expression
    const fn = call?.callee
    if (
      call?.type !== 'CallExpression' ||
      fn.type !== 'FunctionExpression' ||
      fn.params.length ||
      fn.async ||
      fn.generator ||
      call.arguments.length
    )
      continue
    const body = fn.body.body
    const steps = body[0]?.type === 'TryStatement' ? body[0].block.body : body
    const first = steps[0]?.declarations?.[0]
    const alias = first?.init?.type === 'Identifier' && first.init.name === 'navigator' ? first : null
    const name = alias ? alias.id.name : 'navigator'
    if (!name) continue
    let changed = false
    walk(fn.body, (n) => {
      if (
        (n.type === 'VariableDeclarator' && n !== alias && [name, 'navigator'].includes(n.id.name)) ||
        (n.type === 'AssignmentExpression' &&
          ([name, 'navigator'].includes(n.left.name) || member(n.left, name, 'onLine')))
      )
        changed = true
    })
    if (changed) continue
    const guard = steps.findIndex(
      (n) =>
        n.type === 'IfStatement' &&
        n.test.operator === '===' &&
        member(n.test.left, name, 'onLine') &&
        n.test.right.type === 'Literal' &&
        n.test.right.value === false &&
        n.consequent.type === 'ReturnStatement',
    )
    if (guard < 0) continue
    for (const step of steps.slice(guard + 1)) {
      if (step.type !== 'IfStatement' || !member(step.test, name, 'sendBeacon')) continue
      const send = step.consequent.expression
      if (
        send?.type === 'CallExpression' &&
        member(send.callee, name, 'sendBeacon') &&
        send.arguments.every((arg) => arg.type === 'Identifier' || arg.type === 'Literal')
      )
        edits.push([send.start, send.end])
    }
  }
  if (edits.length) {
    transforms.push({ action: 'offline-beacon-guard', count: edits.length })
    warnings.push('游戏检测到离线状态后会跳过上报。小游戏没有接入浏览器 Beacon 或外部网络')
    for (const [from, to] of edits.reverse()) js = js.slice(0, from) + 'false' + js.slice(to)
  }
  return js
}

// Only local native controls, without submission, external I/O or payment hooks.
// Unknown attributes and malformed controls fall back to the existing rejection.
export function localControls(body, js, warnings, transforms) {
  const controls = body.match(/<(?:input|select|textarea)\b[^>]*>/gi) || []
  if (!controls.length || controls.length !== (body.match(/<(?:input|select|textarea)\b/gi) || []).length)
    return false
  const source = body + '\n' + js
  if (
    /<(?:form|iframe|object|embed)\b|\b(?:formaction|formmethod|formtarget|form)\s*=|https?:\/\//i.test(
      source,
    ) ||
    /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|BroadcastChannel|sendBeacon|FormData|requestPayment|PaymentRequest|wx|tt|WebTransport|RTCPeerConnection)\b|\.submit\s*\(/i.test(
      source,
    ) ||
    /payment|checkout|password|passcode|paypal|stripe|alipay|weixinpay|credit[-_ ]?card|card[-_ ]?(?:number|no)|cc-(?:number|exp|csc)|\bcvv\b|支付|银行卡|密码|充值/i.test(
      source,
    )
  )
    return false
  for (const tag of controls) {
    const fields = tag.match(/^<(input|textarea|select)\b([\s\S]*?)\/?\s*>$/)
    if (!fields) return false
    let attrs = fields[2].trim()
    const seen = new Set()
    while (attrs) {
      const attr = attrs.match(/^([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?(?:\s+|$)/)
      if (!attr || seen.has(attr[1])) return false
      const [, key, double, single, raw] = attr
      const value = double ?? single ?? raw ?? ''
      seen.add(key)
      if (key === 'type') {
        if (fields[1] !== 'input' || !['text', 'checkbox'].includes(value)) return false
      } else if (key === 'autocomplete') {
        if (value !== 'off') return false
      } else if (
        !/^(?:id|class|name|style|title|value|placeholder|maxlength|rows|cols|checked|disabled|readonly|aria-[\w-]+|data-[\w-]+)$/.test(
          key,
        )
      )
        return false
      attrs = attrs.slice(attr[0].length)
    }
  }
  warnings.push('仅支持本机文字、复选和单选下拉控件。下拉框点按切换，宿主键盘、长文本和存档导入需真机验证')
  if (/\b(?:confirm|prompt|alert)\s*\(/.test(js))
    warnings.push('浏览器原生确认或输入对话框需单独适配，相关操作尚不可用')
  transforms.push({ action: 'local-dom-controls', count: controls.length })
  return true
}

// Detect a local React client build. A marker alone may just come from a dependency.
export function miniDOM(body, js, warnings, transforms, rooms) {
  if (
    !rooms &&
    /<(?:form|input|textarea|select)\b/i.test(body) &&
    /\bnew\s+(?:WebSocket|BroadcastChannel)\s*\(/.test(js)
  ) {
    const deps = ['表单与宿主键盘']
    if (/\bnew\s+WebSocket\s*\(/.test(js)) deps.push('WebSocket 服务地址、域名及会话')
    if (/\bnew\s+BroadcastChannel\s*\(/.test(js)) deps.push('BroadcastChannel 跨窗口通信')
    if (/WebGLRenderer|WebGL2RenderingContext|webgl2/i.test(js)) deps.push('WebGL 与界面合成')
    throw Error('无法自动适配，请分别处理' + deps.join('、'))
  }
  if (!/react\.transitional\.element|react-dom|react\.production|react\.element/.test(js)) {
    if (
      !/<canvas\b/i.test(body) &&
      !/(?:getContext\s*\(|createElement\(\s*["']canvas)/.test(js) &&
      /<button\b/i.test(body) &&
      /(?:addEventListener\(\s*['"]click|\.onclick\s*=)/.test(js) &&
      /textContent|innerText|innerHTML/.test(js)
    ) {
      warnings.push('简单 DOM 游戏通过画布重绘，需逐一验证按钮、滚动与文字')
      transforms.push({ action: 'render-dom-canvas', framework: 'native' })
      return true
    }
    return false
  }
  if (!/\bcreateRoot\b/.test(js) || !/\brender\s*\(/.test(js) || !/<(?:div|main|section)\b/i.test(body))
    throw Error('React DOM 需要随包提供 createRoot 和本地挂载节点')
  warnings.push(
    '实验性 React DOM 画布重绘，仅支持常用文字、按钮、简单布局和页面滚动。外部字体、导图分享、复杂 SVG、表单及浏览器扩展功能需另行适配',
  )
  transforms.push({ action: 'render-dom-canvas', framework: 'react' })
  return true
}

// Move a single interpolated ID out of an inline call into a data attribute.
// Only the declared function and an optional boolean enter the compiled handler.
// Runtime values remain data and never become executable source.
export function localClickHandlers(js, handlers, transforms) {
  const declared = new Set(
    Array.from(js.matchAll(/^function\s+([A-Za-z_]\w*)\s*\([^()]*\)\s*\{/gm), (m) => m[1]),
  )
  let count = 0
  const code = js.replace(/\bonclick\s*=\s*"([^"\r\n]{1,240})"/g, (source, text) => {
    if (!/\$\{|['"]\s*\+/.test(text)) return source
    const call = /^([A-Za-z_]\w*)\((.+?)(?:,\s*(true|false))?\)$/.exec(text)
    const reject = () => {
      throw Error('动态内联事件无法静态编译，请使用 addEventListener')
    }
    if (
      !call ||
      !declared.has(call[1]) ||
      /^(?:eval|Function|constructor|__proto__|setTimeout|setInterval|require|import|fetch)$/.test(call[1])
    )
      reject()
    const [, name, argument, flag] = call
    const string = /^'(\$\{[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?\})'$/.exec(argument)
    if (!string && !/^(?:\$\{[A-Za-z_]\w*\}|'\s*\+\s*[A-Za-z_]\w*\s*\+\s*')$/.test(argument)) reject()
    const key = 'lightfold-local-' + ++count
    const guard = string ? '/^[a-zA-Z0-9_-]{1,80}$/' : '/^(?:0|[1-9]\\d{0,8})$/'
    const arg = string ? 'v' : '+v'
    handlers[key] =
      'function(event){var v=this.getAttribute("data-lightfold-arg");if(typeof v==="string"&&' +
      guard +
      '.test(v))return ' +
      name +
      '(' +
      arg +
      (flag ? ',' + flag : '') +
      ')}'
    return 'onclick="' + key + '" data-lightfold-arg="' + (string?.[1] || argument) + '"'
  })
  if (count) transforms.push({ action: 'local-click-id', count })
  return code
}
// The same bounded path decoder runs in the converter and on the host.
// Preserve relative and repeated segments without relying on browser Path2D.
export function iconPath(d) {
  if (typeof d !== 'string' || d.length > 4096 || !/^\s*[Mm]/.test(d)) return
  const tokens = d.match(/[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:e[+-]?\d+)?|[^\s,]/gi)
  const ops = []
  let i = 0,
    x = 0,
    y = 0,
    startX = 0,
    startY = 0,
    command
  const sizes = { M: 2, L: 2, H: 1, V: 1, A: 7, Q: 4, C: 6, Z: 0 }
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i])) command = tokens[i++]
    if (!command || ops.length >= 512) return
    const kind = command.toUpperCase()
    const count = sizes[kind]
    if (count == null || i + count > tokens.length) return
    const a = tokens.slice(i, i + count).map(Number)
    if (!a.every((v) => Math.abs(v) <= 1e5)) return
    i += count
    const rel = command !== kind
    if (rel) {
      if (kind === 'V') a[0] += y
      else
        for (let j = kind === 'A' ? 5 : 0; j < count; j += 2) {
          a[j] += x
          if (j + 1 < count) a[j + 1] += y
        }
    }
    if (kind === 'Z') {
      ops.push(['closePath'])
      x = startX
      y = startY
      command = null
      continue
    }
    if (kind === 'H') a.push(y)
    if (kind === 'V') a.unshift(x)
    if (kind === 'A') {
      let [rx, ry, angle, large, sweep, endX, endY] = a
      if (![0, 1].includes(large) || ![0, 1].includes(sweep) || rx < 0 || ry < 0) return
      if (x === endX && y === endY) continue
      if (!rx || !ry) ops.push(['lineTo', endX, endY])
      else {
        // SVG endpoint to center conversion in the unit circle's frame.
        const phi = (angle * Math.PI) / 180
        const c = Math.cos(phi),
          s = Math.sin(phi)
        let u = (c * (x - endX) + s * (y - endY)) / (2 * rx)
        let v = (c * (y - endY) - s * (x - endX)) / (2 * ry)
        const norm = Math.hypot(u, v)
        if (!(norm > 0 && Number.isFinite(norm))) return
        if (norm > 1) {
          rx *= norm
          ry *= norm
          u /= norm
          v /= norm
        }
        const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / (u * u + v * v) - 1))
        const cx = v * k,
          cy = -u * k
        const mx = (x + endX) / 2 + c * rx * cx - s * ry * cy
        const my = (y + endY) / 2 + s * rx * cx + c * ry * cy
        if (![mx, my, rx, ry].every((n) => Math.abs(n) <= 1e6)) return
        ops.push([
          'ellipse',
          mx,
          my,
          rx,
          ry,
          phi,
          Math.atan2(v - cy, u - cx),
          Math.atan2(-v - cy, -u - cx),
          !sweep,
        ])
      }
    } else {
      const name = { M: 'moveTo', C: 'bezierCurveTo', Q: 'quadraticCurveTo' }[kind] || 'lineTo'
      ops.push([name, ...a])
    }
    x = a[a.length - 2]
    y = a[a.length - 1]
    if (kind === 'M') {
      startX = x
      startY = y
      command = rel ? 'l' : 'L'
    }
  }
  return ops
}

// Accept only local paint data, with no URL, event, script, style or embedded content.
export function inlineIcons(markup, warnings, transforms) {
  if (!/<svg\b/i.test(markup)) return
  let index = 0
  const reject = () => {
    throw Error(
      'index.html 第 ' +
        index +
        ' 个 SVG 图标无法转换。仅支持带 viewBox 的本地 SVG path 图标，请将复杂图形转为包内图片',
    )
  }
  const check = (source, root) => {
    const seen = new Set()
    while (source.trim()) {
      const m = /^\s+([\w-]+)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/.exec(source)
      if (!m || seen.has(m[1])) reject()
      const key = m[1],
        value = (m[2] ?? m[3]).trim()
      seen.add(key)
      source = source.slice(m[0].length)
      if (key === 'd' && !root) {
        if (!iconPath(value)) reject()
      } else if (key === 'transform' && !root) {
        const args = /^rotate\(([-\d.,\s]+)\)$/
          .exec(value)?.[1]
          .trim()
          .split(/[\s,]+/)
        if (
          !args ||
          ![1, 3].includes(args.length) ||
          args.some((v) => !/^-?(?:\d+\.?\d*|\.\d+)$/.test(v) || Math.abs(Number(v)) > 1e5)
        )
          reject()
      } else if (key === 'viewBox' && root) {
        const parts = value.split(/[\s,]+/).map(Number)
        if (parts.length !== 4 || parts.some((v) => !(Math.abs(v) <= 1e5)) || parts[2] <= 0 || parts[3] <= 0)
          reject()
      } else if (key === 'xmlns' && root) {
        if (value !== 'http://www.w3.org/2000/svg') reject()
      } else if (key === 'fill' || key === 'stroke') {
        if (!/^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|[a-z]+)$/i.test(value)) reject()
      } else if (key === 'stroke-width' || key === 'opacity' || (root && /^(?:width|height)$/.test(key))) {
        if (!/^(?:\d+\.?\d*|\.\d+)(?:px|%)?$/.test(value)) reject()
      } else if (key === 'stroke-linecap' || key === 'stroke-linejoin') {
        if (!/^(?:round|square|butt|miter|bevel)$/.test(value)) reject()
      } else if (!/^(?:id|class|aria-label|aria-hidden|focusable|role)$/.test(key) || /[=&]/.test(value))
        reject()
    }
    if (!seen.has(root ? 'viewBox' : 'd')) reject()
  }
  let count = 0
  // Check the markup as it was before extraction. A script inside SVG must never
  // become a document startup script. Ignore literal markup in game scripts.
  const tags =
    /<script\b[^>]*>[\s\S]*?<\/script\s*>|<link\b(?:[^>"']|"[^"]*"|'[^']*')*>|<svg\b([^<>]*)>([\s\S]*?)<\/svg\s*>|<\/?svg\b/gi
  for (const match of markup.matchAll(tags)) {
    if (/^<(script|link)\b/i.test(match[0])) continue
    index++
    if (match[1] == null || ++count > 256 || match[2].length > 32768) reject()
    check(match[1], true)
    let body = match[2].trim()
    if (!body) reject()
    while (body) {
      const path = /^<path\b([^<>]*?)(?:\/>|>\s*<\/path\s*>)/.exec(body)
      if (!path) reject()
      check(path[1], false)
      body = body.slice(path[0].length).trim()
    }
  }
  if (count) {
    transforms.push({ action: 'inline-svg-paths', count })
    warnings.push('内联 SVG 图标使用 2D 画布路径重绘，请核对图标、颜色与触控位置')
  }
}
