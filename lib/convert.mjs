import { staticIcons } from './static-icons.mjs'
import { checkOfflineScripts, expandEngineScripts } from './engine-load.mjs'
import { localModules } from './local-esm.mjs'
import { collectLayaScripts } from './laya-modern.mjs'
import { instrument } from './incentives.mjs'
import { creator3Scripts } from './creator3.mjs'
import { stripOfflineWorker, staticGlobalFallback, walk } from './modules.mjs'
import { parse } from './vendor/acorn.mjs'
import { cocosData, cocosScripts } from './cocos.mjs'
import {
  iconPath,
  inlineIcons,
  localClickHandlers,
  localControls,
  miniDOM,
  offlineBeacon,
} from './mini-dom.mjs'
import { engines } from './engines.mjs'
import { pixiInspectSource, stagePoints } from './pixi-inspect.mjs'
import { adaptImages } from './mini-media.mjs'
import path from 'node:path'
import fs from 'node:fs'
import { Script } from 'node:vm'
import { assert, atomic, channels, hash, home, local, read } from './core.mjs'
import { normalize } from './portable.mjs'
import { readBundle } from './import.mjs'

export const miniHosts = ['wechat', 'toutiao']
const runtime = (n) => read(path.join(home, 'runtime', n + '.js'))
const globals =
  'window document navigator location self globalThis performance screen localStorage sessionStorage innerWidth innerHeight devicePixelRatio Image Audio AudioContext webkitAudioContext HTMLElement HTMLCanvasElement HTMLImageElement HTMLButtonElement HTMLIFrameElement SVGElement EventTarget HTMLVideoElement HTMLAudioElement ImageBitmap OffscreenCanvas Element Event CustomEvent TouchEvent PointerEvent MouseEvent KeyboardEvent MutationObserver ResizeObserver Node addEventListener removeEventListener dispatchEvent getComputedStyle requestAnimationFrame cancelAnimationFrame setTimeout clearTimeout setInterval clearInterval atob btoa fetch XMLHttpRequest matchMedia H5Port WebGLRenderingContext WebGL2RenderingContext CanvasRenderingContext2D'.split(
    ' ',
  )
const pattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
function syntax(s, name) {
  try {
    new Script(s, { filename: name })
  } catch (e) {
    throw Error(
      name +
        ' 无法作为本地脚本编译，先做单文件 bundle，排除 import、export、顶层 await 和变量冲突。' +
        e.message.slice(0, 90),
    )
  }
}
export function scripts(files, warnings, transforms) {
  let markup = files.get('index.html')?.toString()
  assert(markup, '需要 index.html')
  markup = markup.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript\s*>/gi, '')
  markup = markup.replace(/<!--[\s\S]*?-->/g, '')
  markup = staticIcons(markup)
  const originalMarkup = markup
  let css = '',
    code = [],
    entry = [],
    dataBlocks = []
  markup = markup.replace(pattern, (_, attrs, content) => {
    const type = attrs.match(/\btype\s*=\s*["']?([^'"\s>]+)/i)?.[1]
    if (
      /^(?:systemjs-importmap|importmap)$/i.test(type) &&
      [...files.keys()].some((k) => /^src\/import-map(?:\.[\da-f]+)?\.json$/i.test(k)) &&
      [...files.keys()].some((k) => k.startsWith('cocos-js/'))
    )
      return ''
    if (type?.toLowerCase() === 'application/ld+json') return ''
    if (type?.toLowerCase() === 'application/json') {
      const key = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i)?.[1]
      if (key) {
        JSON.parse(content)
        dataBlocks.push([key, content])
      }
      return ''
    }
    if (type && !/^(?:module|(?:application|text)\/(?:javascript|ecmascript))$/i.test(type))
      throw Error('不支持的脚本类型 ' + type + '，请先离线合并依赖')
    const src = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i)
    let name = 'inline-' + entry.length
    if (src) {
      name = decodeURIComponent((src[1] || src[2] || src[3]).split(/[?#]/)[0].replace(/^\.\//, ''))
      assert(
        !/^(?:[a-z]+:|\/)/i.test(name) && files.has(name),
        '脚本必须随包提供，缺少本地 JS ' + name.slice(0, 100),
      )
      content = files.get(name).toString()
    }
    if (/\basync\b/.test(attrs)) warnings.push('异步脚本按文档顺序打包，请核对载入顺序')
    entry.push({ file: name, sha256: hash(content) })
    if (src && type?.toLowerCase() === 'module')
      content = localModules(name, src[1] || src[2] || src[3], content, files, entry, transforms, warnings)
    content = expandEngineScripts(content, files, entry, transforms, warnings, name)
    code.push(content)
    // Older Browserify builds embed the package metadata without a version banner.
    if (
      /\b[\w$]+\.PIXI\s*=\s*[\w$]+\(\)/.test(content) &&
      (/pixi\.js - v[345]\./i.test(content) ||
        /\bname["']?\s*:\s*["']pixi\.js["']\s*,\s*["']?version["']?\s*:\s*["'][345]\.\d+\.\d+/.test(content))
    )
      code.push('var PIXI = window.PIXI')
    if (
      !/\b(?:var|const|let)\s+Phaser\s*=/.test(content) &&
      /\b\w+\.Phaser\s*=\s*\w+\(\)/.test(content) &&
      /\bdefine\(["']Phaser["']/.test(content)
    )
      code.push('var Phaser = window.Phaser')
    return ''
  })
  assert(code.length, '未找到可执行的本地 JS')
  markup = markup.replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>|<link\b[^>]*>/gi, (s, body) => {
    if (body != null) css += body + '\n'
    else if (/\bstylesheet\b/i.test(s)) {
      const file = s
        .match(/href=["']([^"']+)/)?.[1]
        .replace(/^\.\//, '')
        .split(/[?#]/)[0]
      if (/^https:\/\/fonts\.googleapis\.com\//.test(file || '')) {
        warnings.push('外部字体改用宿主字体，需核对排版')
        return ''
      }
      assert(file && files.has(file), '请将外部样式表纳入本地构建')
      css += files.get(file).toString() + '\n'
    }
    return ''
  })
  // Classic scripts share window bindings in browsers. A mini-game module
  // has a private global, so mirror only plain exports consumed by later scripts.
  for (let i = 0; i < code.length - 1; i++) {
    if (code[i].length > 200000) continue
    const later = code.slice(i + 1).join('\n')
    for (const name of new Set(
      [...code[i].matchAll(/(?:^|\n)\s*window\.([A-Za-z_][A-Za-z0-9_]{2,60})\s*=(?!=)/g)].map((m) => m[1]),
    )) {
      if (
        !new RegExp('\\b' + name + '\\b').test(later) ||
        new RegExp('\\b(?:let|const|var|class|function)\\s+' + name + '\\b').test(code.join('\n'))
      )
        continue
      if (globals.includes(name)) continue
      try {
        parse('var ' + name, { ecmaVersion: 'latest' })
      } catch {
        continue
      }
      code[i] += '\n;var ' + name + '=window.' + name + ';'
    }
  }
  let js = code.join('\n;\n')
  js = collectLayaScripts(js, files, entry, transforms)
  js = stripOfflineWorker(js, transforms)
  js = staticGlobalFallback(js, transforms)
  js = offlineBeacon(js, transforms, warnings)
  const result = creator3Scripts(files, entry, transforms, warnings) || engines(js, transforms, warnings)
  js = result.js
  const kind = result.kind
  if (kind === 'cocos') js = cocosScripts(js, files, entry, transforms)
  checkOfflineScripts(js, files)
  // Valid standalone HTML can omit both body tags. Document metadata must
  // never turn into overlay text or push the main canvas out of the viewport.
  const body =
    markup.match(/<body\b[^>]*>([\s\S]*?)(?:<\/body\s*>|<\/html\s*>|$)/i)?.[1] ??
    markup.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '')
      .replace(/<!doctype\b[^>]*>|<\/?(?:html|head|body)\b[^>]*>|<(?:base|meta)\b[^>]*>/gi, '')
      .replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/gi, '')
  const rooms =
    /\bnew\s+BroadcastChannel\s*\(/.test(js) && /\blocation\.protocol\s*===?\s*['"]file:['"]/.test(js)
  const fields = body.match(/<input\b[^>]*>/gi) || []
  const plainFields =
    rooms &&
    fields.length > 0 &&
    fields.every((t) => !/\btype\s*=/i.test(t) || /\btype\s*=\s*(['"])text\1/i.test(t))
  if (rooms) {
    warnings.push('仅离线双窗口验证。需要独立的房间后端、会话与网络适配，正式交付已锁定')
    transforms.push({ action: 'local-broadcast-preview' })
  }
  const dom = miniDOM(body, js, warnings, transforms, rooms)
  inlineIcons(originalMarkup, warnings, transforms)
  const nativeControls =
    dom &&
    !rooms &&
    transforms.some((t) => t.action === 'render-dom-canvas' && t.framework === 'native') &&
    localControls(body, js, warnings, transforms)
  assert(
    !/<(?:video|iframe|form|object|embed)\b/i.test(body) &&
      (nativeControls || (!/<(?:textarea|select)\b/i.test(body) && (!fields.length || plainFields))),
    '依赖浏览器表单、SVG、视频或内嵌页面，需拆出独立的游戏画布和本地交互',
  )
  assert(!/__vue_app__/.test(js), '当前构建依赖完整 DOM 组件框架，请先导出独立的 Canvas 玩法入口')
  assert(
    dom || /<canvas\b/i.test(body) || /\.getContext\s*\(|createElement\(\s*['"]canvas/.test(js),
    '没有发现 Canvas 玩法。纯网页布局请先导出 Canvas 入口',
  )
  assert(
    // JavaScript is case-sensitive. "new function() {}" instantiates a static
    // function expression, whereas Function(code) compiles source at runtime.
    !/\b(?:eval|Function)\s*\(/.test(js),
    '检测到动态代码生成 (eval / Function)，请使用构建期预编译或引擎的无动态求值版本',
  )
  assert(
    !/\b(?:WebAssembly\.|import\s*[.(]|new\s+(?:Shared)?Worker\b)/.test(js) &&
      (!/\brequire\s*\(/.test(js) ||
        (kind === 'pixi' &&
          /function\(require,\s*module,\s*exports\)/.test(js) &&
          js.includes('MODULE_NOT_FOUND'))),
    '含运行时模块、WASM 或 Worker，请先构建为单一自包含 JS',
  )
  assert(
    (rooms || !/\bnew\s+WebSocket/.test(js)) &&
      !/\bfetch\s*\(\s*["'`]\s*(?:https?:|\/\/)/i.test(js) &&
      !/\bnew\s+(?:RTCPeerConnection|EventSource|WebTransport)\b|\.\s*sendBeacon\s*\(/.test(js),
    '需单独适配联网接口、合法域名和会话',
  )
  assert(
    !/\b(?:wx|tt|GameGlobal)\b(?:["'`]\s*\])?\s*(?:\??\.\s*|(?:\?\.\s*)?\[\s*["'`])(?:request|requestPayment|downloadFile|uploadFile|connectSocket)\b/.test(
      body + '\n' + js,
    ),
    '检测到宿主原生接口请求，请改为离线资源或单独适配',
  )
  const webgl = /\b(?:WebGLRenderer|WebGL2RenderingContext|webgl2)\b/i.test(js)
  const engine = /phaser\.io|Phaser v|Phaser\.|Phaser\s+[0-9]/i.test(js)
  const layers = (body.match(/<(?:button|div|article|section|nav|p)\b/gi) || []).length
  if (webgl && !engine && layers > 3) {
    assert(
      kind && /webgl2|threejs\.org|pixijs|Laya\.|cocos2d/i.test(js),
      '多层 DOM + WebGL 合成需要单独适配，请将外层交互并入主画布',
    )
    warnings.push('实验性 WebGL 图层合成。请在宿主中核对 GPU 画面和界面控件，必须另验真机')
  }
  if (engine) warnings.push('引擎模式优先使用 2D 渲染，核对 GPU 专属效果、字体和坐标映射')
  if (/<img\b/i.test(body) || /url\s*\(/i.test(css))
    warnings.push(
      '检测到 HTML 图片或 CSS 背景图。仅保证通过 Image API 加载的画布资源，页面图层图片需单独适配',
    )
  if (layers)
    warnings.push(
      '包含页面图层。提供常用定位、文字、按钮、进度条和简单弹窗的画布重绘。复杂 CSS 动效、滤镜、无障碍与滚动需另行验收',
    )
  const handlers = {}
  if (nativeControls) js = localClickHandlers(js, handlers, transforms)
  for (const m of (body + '\n' + js).matchAll(
    /\bon(click|pointerdown|pointerup|touchstart|touchend)\s*=\s*(["'])(.{1,240}?)\2/gi,
  )) {
    const text = m[3].trim()
    assert(!/[\x60]|\$\{/.test(text), '动态内联事件无法静态编译，请使用 addEventListener')
    if (!Object.hasOwn(handlers, text)) handlers[text] = 'function(event){' + text + '\n}'
  }
  assert(!/<(?:img|audio)\b[^>]*src\s*=\s*["']?(?:https?:|\/\/)/i.test(body), '外部媒体需改为随包资源')
  return { body, js, entry, css, engine, webgl, layers, handlers, dataBlocks, kind, dom, rooms }
}

function localData(js, assets, transforms, warnings, kind) {
  if (!/\bfetch\b/.test(js) && kind !== 'laya' && kind !== 'pixi') return
  const data = Object.create(null)
  let bytes = 0,
    files = 0
  for (const [name, buffer] of assets) {
    if (
      !/\.(?:json|txt|text|csv)$/i.test(name) &&
      !(kind === 'laya' && /\.(?:ls|lh|atlas|scene|prefab|lmat)$/i.test(name))
    )
      continue
    if (buffer.length > 128 * 1024 || bytes + buffer.length > 512 * 1024 || files >= 128) {
      warnings.push('超出本地 fetch 资源预算，无法读取 ' + name)
      continue
    }
    let text
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    } catch {
      warnings.push('本地 fetch 仅支持 UTF-8，无法读取 ' + name)
      continue
    }
    data[name] = text
    files++
    bytes += buffer.length
    if (!/(?:^|[./])(?:COPYING|NOTICE|LICENSE)(?:\.txt)?$/i.test(name)) assets.delete(name)
  }
  if (files) transforms.push({ action: 'embed-local-data', files, bytes })
  return data
}

// Accept only explicit arrow cases on a keydown listener's own event.
// A switch on game state, a comment or an unrelated numeric table is insufficient.
function legacyCursorKeys(js) {
  if (!/\bkeydown\b/.test(js) || !/\.(?:keyCode|which)\b/.test(js)) return
  let ast
  try {
    ast = parse(js, { ecmaVersion: 'latest', allowReturnOutsideFunction: true })
  } catch {
    return
  }
  let keys
  walk(ast, (n) => {
    if (keys || n.type !== 'CallExpression' || n.callee.property?.name !== 'addEventListener') return
    const [event, listener] = n.arguments
    const arg = listener?.params?.[0]?.name
    if (event?.value !== 'keydown' || !arg) return
    walk(listener.body, (node) => {
      if (/Function/.test(node.type)) return false
      if (node.type !== 'SwitchStatement') return
      const target = node.discriminant
      if (target.object?.name !== arg || !['keyCode', 'which'].includes(target.property?.name)) return
      const codes = new Set(node.cases.map((c) => c.test?.value))
      if ([37, 38, 39, 40].every((v) => codes.has(v))) {
        keys = []
        if (codes.has(13)) keys.push('Enter')
        if (codes.has(27)) keys.push('Escape')
      }
    })
  })
  return keys
}

export function autoBuild(p, c, files, sdk, warnings, transforms) {
  assert(miniHosts.includes(c), '自动适配目前仅面向微信和抖音小游戏')
  const app = p.cfg.channels[c]
  transforms.push(...normalize(files, c, warnings, p.cfg.assetRoots))
  const src = scripts(files, warnings, transforms)
  const assets = new Map()
  const extract = (s) =>
    s.replace(/data:image\/(webp|jpeg|png|gif);base64,([A-Za-z0-9+/]{64,}={0,2})/gi, (_, ext, encoded) => {
      const bytes = Buffer.from(encoded, 'base64')
      const name = 'hp-images/' + hash(bytes).slice(0, 20) + '.' + ext.toLowerCase().replace('jpeg', 'jpg')
      assert(!files.has(name), '内置资源名冲突')
      assets.set(name, bytes)
      return name
    })
  let js = extract(src.js),
    body = extract(src.body),
    css = extract(src.css)
  if (assets.size) transforms.push({ action: 'extract-images', files: assets.size })
  for (const [k, v] of files) {
    if (
      /^(?:hp-(?:creator3|sidebar|blend|field|incentives|bridge|runtime|game|layout|env|laya|gpu|cocos|touch)\.js|game\.json|project\.config\.json)$/i.test(
        k,
      )
    )
      throw Error('与生成工程文件同名 ' + k)
    if (/\.(?:html?|css|m?js)$/i.test(k)) continue
    if (
      /(?:^|\/)(?:LICENSE|NOTICE|COPYING)$/i.test(k) &&
      !files.has(k + '.txt') &&
      !js.includes('"' + k + '"') &&
      !js.includes("'" + k + "'")
    ) {
      assets.set(k + '.txt', v)
      transforms.push({ action: 'license-text', file: k })
      continue
    }
    if (/\.webmanifest$/i.test(k) && !js.includes(k)) {
      transforms.push({ action: 'drop-web-manifest', file: k })
      continue
    }
    assets.set(k, v)
  }
  if (c === 'wechat') {
    const fonts = css.match(/@font-face\s*\{[^}]*\}/gi) || []
    const plain = css.replace(/@font-face\s*\{[^}]*\}/gi, '')
    for (const k of assets.keys()) {
      if (
        !/\.woff2?$/i.test(k) ||
        !fonts.some((block) => block.includes(path.posix.basename(k))) ||
        [plain, js, body].some((v) => v.includes(path.posix.basename(k)))
      )
        continue
      assets.delete(k)
      transforms.push({ action: 'fallback-font', file: k })
    }
    if (transforms.some((t) => t.action === 'fallback-font')) {
      css = plain
      warnings.push('微信已将仅用于 CSS 的 WOFF 字体切换到系统字体，请检查字宽与换行')
    }
  }
  const rename = adaptImages(c, assets, transforms, warnings)
  for (const [from, to] of rename) {
    if (!js.includes(from) && !body.includes(from) && !css.includes(from))
      throw Error('发现动态 WebP 路径，请在打包前改为直接引用 ' + from)
    js = js.replaceAll(from, () => to)
    body = body.replaceAll(from, () => to)
    css = css.replaceAll(from, () => to)
  }
  const bindings = p.cfg.bindings || {}
  assert(
    typeof bindings === 'object' &&
      !Array.isArray(bindings) &&
      Object.entries(bindings).every(
        ([k, v]) =>
          ['startClick', 'finishVisible'].includes(k) &&
          typeof v === 'string' &&
          v.length > 0 &&
          v.length <= 256,
      ),
    '请检查 bindings 的 startClick 与 finishVisible',
  )
  const config = {
    id: p.cfg.id,
    channel: c,
    title: p.cfg.name,
    orientation: p.cfg.orientation,
    fitSafe: p.cfg.fitSafe === true,
    body,
    css,
    engine: src.engine,
    kind: src.kind,
    dom: src.dom,
    rooms: src.rooms,
    webgl: src.webgl,
    bindings,
    lobby: p.cfg.lobby === true,
  }
  // Phaser itself contains pointer-lock helpers even in keyboard-only games.
  if (src.engine && /\.\s*createCursorKeys\s*\(/.test(js)) {
    config.touchLook = 'arrows'
    transforms.push({ action: 'cursor-key-touch' })
  } else if (!src.engine && /\brequestPointerLock\b/.test(js) && /\bmovement[XY]\b/.test(js)) {
    config.touchLook = true
    transforms.push({ action: 'pointer-lock-touch' })
    warnings.push('游戏请求锁定鼠标后，方向键模拟 WASD，拖动转向，开火键模拟鼠标左键。请另验真机和其他快捷键')
  } else if (!src.engine && !src.kind && /\bkeydown\b/.test(js)) {
    const keys = []
    if (
      /\bArrowDown\b/.test(js) &&
      /\bEnter\b/.test(js) &&
      /(?:up\s*\/\s*down|menuSelection|shopSelection)/i.test(js)
    )
      keys.push('ArrowUp', 'ArrowDown', 'Enter', 'Escape')
    for (const m of body.matchAll(/\[([A-Z])\]\s*(?:shop|store|inventory|商店|背包)/gi)) {
      const key = 'Key' + m[1].toUpperCase()
      if (js.includes(key) && !keys.includes(key)) keys.push(key)
    }
    for (const m of js.matchAll(/(?:^|[\s·])([A-Z])\s+(?:shop|store|inventory|商店|背包)\b/gim)) {
      const key = 'Key' + m[1].toUpperCase()
      if (js.includes(key) && !keys.includes(key)) keys.push(key)
    }
    if (keys.length && /['"]Digit['"]\s*\+/.test(js) && /stock\s*(?:[×x]|\\xD7|\\u00d7)/i.test(js)) {
      for (let i = 1; i <= 5; i++) keys.push('Digit' + i)
    }
    if (keys.length) config.touchKeys = keys.slice(0, 6)
  }
  if (!config.touchLook && !config.touchKeys && (!src.kind || src.kind === 'pixi')) {
    const keys = legacyCursorKeys(js)
    if (keys) {
      config.touchLook = 'arrows'
      config.touchKeys = keys
      transforms.push({ action: 'legacy-cursor-key-touch', keys })
      warnings.push('数字键码方向键已映射为触屏方向盘，其他键盘操作和按键时长需另验')
    }
  }
  if (src.dataBlocks.length) config.blocks = src.dataBlocks
  if (['cocos', 'creator3'].includes(src.kind)) Object.assign(config, cocosData(assets, transforms))
  else config.data = localData(js, assets, transforms, warnings, src.kind)
  if (p.probe) js = p.probe(js)
  if (p.cfg.incentive) {
    if (p.cfg.earnStamp)
      assert(
        p.cfg.earnStamp === hash(JSON.stringify([src.js, p.cfg.incentive])),
        '自动接入后游戏脚本或奖励已变更，请先 incentives clear，再 earn 复验',
      )
    js = instrument(js, p.cfg.incentive)
    config.incentive = p.cfg.incentive
    transforms.push({ action: 'in-game-incentive', intent: p.cfg.incentive.intent })
    warnings.push('局内激励仅适用于低价值本机权益。需核验现有游戏字段、广告位与发放条件')
  }
  if (src.kind === 'pixi') {
    const inspected = pixiInspectSource(js)
    if (inspected !== js) transforms.push({ action: 'pixi-stage-inspect' })
    js = inspected
  }
  const declarations =
    'var onresize,onkeydown,onkeyup,onload,onblur,onfocus,ontouchstart,ontouchend,ontouchmove,onmousedown,onmouseup,onmousemove;\n'
  const params = src.rooms
    ? globals.concat('WebSocket', 'BroadcastChannel', 'URLSearchParams', 'crypto')
    : globals.slice()
  if (/\bnew\s+(?:(?:window|globalThis|self)\.)?OffscreenCanvas\s*\(/.test(js)) {
    config.offscreen = true
    transforms.push({ action: 'offscreen-canvas-2d' })
    warnings.push(
      '离屏画布使用宿主 2D 缓存画布，单边最多 16384 像素，总计最多 2400 万像素。位图转移、导出、分享和宿主显存上限需另验',
    )
  }
  if (/\bhistory\.(?:replaceState|pushState)\s*\(/.test(js)) {
    config.history = true
    params.push('history')
    transforms.push({ action: 'local-hash-history' })
  }
  if (!src.rooms && /\bnew\s+URLSearchParams\s*\(/.test(js)) {
    config.query = true
    params.push('URLSearchParams')
  }
  const program =
    'module.exports=function(__hp){return (function(' +
    params.join(',') +
    ',require,exports,module){\n' +
    (js.trimStart().match(/^['"]use strict['"]/) ? '"use strict";\n' : '') +
    declarations +
    js +
    '\n;__hp.register({' +
    Object.entries(src.handlers)
      .map(([key, fn]) => JSON.stringify(key) + ':' + fn)
      .join(',') +
    '},{onresize,onkeydown,onkeyup,onload,onblur,onfocus,ontouchstart,ontouchend,ontouchmove,onmousedown,onmouseup,onmousemove});\n}).call(__hp.window,' +
    params.map((k) => '__hp.' + k).join(',') +
    ');};\n'
  syntax(program, 'hp-game.js')
  files.clear()
  for (const [k, v] of assets) files.set(k, v)
  files.set('hp-bridge.js', sdk + '\nmodule.exports=port;')
  files.set('hp-gpu.js', runtime('mini-gpu'))
  if (c === 'toutiao' && /globalCompositeOperation/.test(js) && /['"](?:multiply|screen)['"]/.test(js)) {
    config.blend = true
    files.set('hp-blend.js', runtime('mini-blend'))
    transforms.push({ action: 'probe-canvas-blend', modes: ['multiply', 'screen'] })
    warnings.push('真机不支持正片叠底或滤色时会降低叠加层透明度以保留底图，色调可能有差异')
  }
  if (['cocos', 'creator3'].includes(src.kind)) files.set('hp-cocos.js', runtime('mini-cocos'))
  if (src.kind === 'laya' || src.kind === 'pixi') files.set('hp-laya.js', runtime('mini-laya'))
  if (src.kind === 'creator3') files.set('hp-creator3.js', runtime('mini-creator3'))
  if (config.incentive) files.set('hp-incentives.js', runtime('mini-incentives'))
  if (config.touchLook) files.set('hp-touch.js', runtime('mini-touch'))
  const stageInspector = src.kind === 'pixi' ? stagePoints.toString() + '\n' : ''
  files.set('hp-runtime.js', stageInspector + runtime('mini-runtime'))
  const icons = /<svg\b/i.test(body) || /<svg\b/i.test(js)
  files.set('hp-layout.js', (icons ? iconPath.toString() + '\n' : '') + runtime('mini-layout'))
  files.set('hp-game.js', program)
  const sidebar = c === 'toutiao' && !!app.appId
  if (sidebar) {
    files.set('hp-sidebar.js', runtime('mini-sidebar'))
    transforms.push({ action: 'douyin-sidebar', reward: 'local-badge' })
  }
  files.set(
    'game.js',
    "const start=require('./hp-runtime.js');\nconst port=require('./hp-bridge.js');\nstart(" +
      channels[c].host +
      ",port,require('./hp-game.js')," +
      JSON.stringify(config) +
      (sidebar ? ",require('./hp-sidebar.js')" : '') +
      ');\n',
  )
  files.set('game.json', JSON.stringify({ deviceOrientation: p.cfg.orientation, showStatusBar: false }))
  files.set(
    'project.config.json',
    JSON.stringify({
      appid: app.appId || 'touristappid',
      projectname: p.cfg.id,
      setting: { es6: true, minified: true },
      ...(c === 'wechat' ? { compileType: 'game' } : { ttProjectType: 'microgame' }),
    }),
  )
  if (!app.appId) warnings.push('未绑定 AppID，当前为本地工程。不得拿其他应用代替')
  const unpackedBytes = [...files.values()].reduce((n, b) => n + Buffer.byteLength(b), 0)
  if (unpackedBytes > 4 * 1024 ** 2) warnings.push('工程超过 4 MiB，实测平台限额，按需拆分资源')
  return {
    source: src.js,
    incentive: config.incentive?.intent,
    renderer: src.engine ? 'phaser' : src.kind,
    rooms: src.rooms,
    mode: src.dom ? 'dom-canvas' : src.engine ? 'engine-canvas' : src.layers ? 'canvas-ui' : 'canvas',
    inputs: src.entry,
    layers: src.layers,
    unpackedBytes,
    extracted: transforms.filter((x) => x.action === 'extract-images').reduce((n, x) => n + x.files, 0),
    bindings: Object.keys(bindings),
    lobby: config.lobby,
    validation: '仅生成工程，需 play-mini、官方工具与真机验收',
  }
}

export function exportMini(p, db, out, compile) {
  const dest = local(p.root, out || 'mini-out')
  assert(!fs.existsSync(dest), '输出目录已存在，请换 --out 新目录')
  for (const dir of [
    p.src,
    p.state,
    ...[p.cfg.canvasRoot, ...p.all.map((c) => p.cfg.channels[c].project)]
      .filter(Boolean)
      .map((d) => local(p.root, d)),
  ])
    assert(
      dest !== dir && !dest.startsWith(dir + path.sep) && !dir.startsWith(dest + path.sep),
      '输出目录与资源或状态重叠',
    )
  const root = fs.mkdtempSync(path.join(p.root, '.convert-'))
  try {
    const items = p.targets.map((channel) => {
      try {
        const a = compile(p, db, channel)
        assert(a.info.conversion, '只能导出从当前 H5 自动生成的工程')
        const files = readBundle(a.zip, 'game.js')
        for (const [f, data] of files) atomic(local(root, channel + '/' + f), data)
        atomic(local(root, channel + '.zip'), a.zip)
        return { ...a.info, status: 'generated', dir: path.relative(p.root, path.join(dest, channel)) }
      } catch (e) {
        return { channel, status: 'blocked', reason: e.message }
      }
    })
    const ok = items.every((i) => i.status === 'generated')
    const result = {
      ok,
      game: p.cfg.id,
      items,
      uploaded: false,
      next: items.some((i) => i.conversion?.rooms)
        ? '仅本机验证。按 docs/play-mini.md 编写 pair 路线，正式联机未接入，已阻断交接。'
        : ok
          ? '运行 play-mini --to ' + p.targets.join(',') + '，检查截图后写入触控路线并再次验收'
          : '检查每端 reason，在 web 副本或上游构建中修复。对当前项目重新运行 convert --out 新目录',
    }
    if (items.some((i) => i.status === 'generated')) {
      atomic(path.join(root, 'manifest.json'), JSON.stringify(result, null, 2))
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.renameSync(root, dest)
    }
    return result
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}
