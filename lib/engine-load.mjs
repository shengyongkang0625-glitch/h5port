import { hash } from './core.mjs'
import { creator3Loader } from './creator3.mjs'
import { parse } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'

const id = (n, name) => n?.type === 'Identifier' && n.name === name
const field = (n, name) => n?.type === 'MemberExpression' && !n.computed && id(n.property, name)
const literal = (n) => n?.type === 'Literal' && typeof n.value === 'string'
const call = (n) => n?.type === 'CallExpression' && !n.optional
const expression = (n) => n?.type === 'ExpressionStatement' && n.expression
const assignment = (n, obj, prop) => {
  const v = expression(n)
  return v?.operator === '=' && field(v.left, prop) && id(v.left.object, obj) && v.right
}
function check(value) {
  if (!value) throw Error('动态脚本仅支持固定本地 JS 与已声明的启动回调，请先离线合并依赖')
}
function declaration(n) {
  return n?.type === 'VariableDeclaration' && n.declarations.length === 1 && n.declarations[0]
}
function createsScript(n) {
  return (
    call(n) &&
    field(n.callee, 'createElement') &&
    id(n.callee.object, 'document') &&
    n.arguments[0]?.value === 'script' &&
    n.arguments.length === 1
  )
}
function appendScript(step, tag) {
  const add = expression(step)
  check(
    call(add) &&
      field(add.callee, 'appendChild') &&
      field(add.callee.object, 'head') &&
      id(add.callee.object.object, 'document') &&
      add.arguments.length === 1 &&
      id(add.arguments[0], tag),
  )
}
function bundledScript(path, files, entry) {
  const file = path.replace(/^\.\//, '')
  check(
    /^[\w./-]+\.js$/i.test(file) &&
      !file.split('/').some((p) => !p || p.startsWith('.')) &&
      files.has(file) &&
      !entry.some((n) => n.file === file),
  )
  const source = files.get(file).toString()
  check(!scriptTag.test(source))
  entry.push({ file, sha256: hash(source) })
  // A callback or next list item runs before the normal inter-script aliases.
  let bind = ''
  if (/\b\w+\.Phaser\s*=\s*\w+\(\)/.test(source) && /\bdefine\(["']Phaser["']/.test(source))
    bind = 'var Phaser=window.Phaser;\n'
  if (/\b\w+\.PIXI\s*=\s*\w+\(\)/.test(source) && /pixi\.js - v[45]/i.test(source))
    bind = 'var PIXI=window.PIXI;\n'
  return source + '\n;\n' + bind
}
// Only async=false gives a fixed execution order for dynamically inserted
// scripts. The manifest must be the entire script and never runs at build time.
function orderedList(ast, files, entry, transforms) {
  const loop = ast.body.at(-1)
  check(!loop.await && loop.body.type === 'BlockStatement' && ast.body.length <= 2)
  const key = declaration(loop.left)?.id.name
  const list = ast.body.length === 2 ? declaration(ast.body[0]) : null
  if (ast.body.length === 2) check(ast.body[0].kind === 'const' && list && id(loop.right, list.id.name))
  const paths = list ? list.init : loop.right
  const steps = loop.body.body
  const tag = declaration(steps[0])
  check(
    key &&
      paths?.type === 'ArrayExpression' &&
      paths.elements.length &&
      paths.elements.every(literal) &&
      steps.length === 4 &&
      createsScript(tag?.init) &&
      tag.id.name &&
      key !== tag.id.name,
  )
  check(
    assignment(steps[1], tag.id.name, 'async')?.value === false &&
      id(assignment(steps[2], tag.id.name, 'src'), key),
  )
  appendScript(steps[3], tag.id.name)
  const sources = paths.elements.map((n) => bundledScript(n.value, files, entry))
  transforms.push({ action: 'local-script-list', files: sources.length })
  return sources.join('\n;\n')
}
function callback(fn, key) {
  check(fn?.type === 'ArrowFunctionExpression' && !fn.params.length && !fn.async)
  const body =
    fn.body.type === 'BlockStatement' ? fn.body.body : [{ type: 'ExpressionStatement', expression: fn.body }]
  const v = expression(body[0])
  const slot = (n) =>
    n?.type === 'MemberExpression' && n.computed && id(n.object, 'window') && id(n.property, key)
  check(
    body.length === 1 &&
      v.operator === '&&' &&
      slot(v.left) &&
      call(v.right) &&
      slot(v.right.callee) &&
      !v.right.arguments.length,
  )
}
function retry(fn, loader, src, primary, cb) {
  check(
    fn?.type === 'ArrowFunctionExpression' &&
      !fn.params.length &&
      !fn.async &&
      fn.body.type === 'BlockStatement',
  )
  const body = fn.body.body
  const last = body.at(-1)
  // An optional error label is the only effect allowed before the fallback.
  if (body.length === 2) {
    const label = expression(body[0])
    const el = label.left?.object
    check(
      label.operator === '=' &&
        field(label.left, 'textContent') &&
        call(el) &&
        field(el.callee, 'getElementById') &&
        id(el.callee.object, 'document') &&
        el.arguments.length === 1 &&
        literal(el.arguments[0]) &&
        label.right.operator === '+' &&
        literal(label.right.left) &&
        id(label.right.right, src),
    )
  }
  check(
    body.length <= 2 &&
      last?.type === 'IfStatement' &&
      last.test.operator === '===' &&
      id(last.test.left, src) &&
      id(last.test.right, primary),
  )
  const next = expression(last.consequent)
  check(
    call(next) && id(next.callee, loader) && next.arguments.length === 2 && next.arguments[1].value === cb,
  )
  const fail = expression(last.alternate)
  check(
    !last.alternate ||
      (call(fail) &&
        fail.callee.type === 'Identifier' &&
        !['eval', 'Function', 'fetch', 'importScripts'].includes(fail.callee.name) &&
        !fail.arguments.length),
  )
  return next.arguments[0]
}

const scriptTag =
  /\b(?:let|const|var)\s+[\w$]+\s*=\s*document\s*\.\s*createElement\s*\(\s*['"]script['"]\s*\)/

// Never execute loader code while resolving dependencies. Give the author a
// host and other package signals, without echoing credentials or URL parameters.
function rejectRemoteScript(url, files) {
  if (!/^(?:https?:)?\/\//i.test(url)) return
  let origin = ''
  try {
    origin = new URL(url, 'https://local.invalid').hostname.slice(0, 90)
  } catch {}
  const signals = new Set()
  for (const [file, bytes] of files) {
    if (!/\.(?:m?js|html?)$/i.test(file)) continue
    const text = bytes.toString()
    if (/\bnew\s+WebSocket\s*\(/.test(text)) signals.add('WebSocket')
    if (/\bRTCPeerConnection\b/.test(text)) signals.add('WebRTC')
    if (/<input\b[^>]*\btype\s*=\s*["']?file\b/i.test(text)) signals.add('文件选择')
    if (/<(?:input|textarea|select)\b/i.test(text)) signals.add('表单')
  }
  throw Error(
    '动态脚本仅支持固定本地 JS，已阻断远端脚本 ' +
      origin +
      (signals.size ? '。包内还检测到 ' + [...signals].join('、') : '') +
      '。请提供独立离线入口或单独适配',
  )
}

function prefix(n) {
  if (literal(n)) return n.value.trimStart()
  if (n?.type === 'TemplateLiteral') return n.quasis[0].value.cooked?.trimStart() || ''
  if (n?.type === 'BinaryExpression' && n.operator === '+') return prefix(n.left)
  return ''
}

function checkScriptSources(ast, files) {
  const tags = new Set()
  walk(ast, (n) => {
    if (n.type === 'VariableDeclarator' && createsScript(n.init)) tags.add(n.id.name)
    if (n.type === 'AssignmentExpression' && field(n.left, 'src') && tags.has(n.left.object.name))
      rejectRemoteScript(prefix(n.right), files)
    if (
      call(n) &&
      id(n.callee.object, 'document') &&
      (field(n.callee, 'write') || field(n.callee, 'writeln'))
    ) {
      const markup = prefix(n.arguments[0])
      const src = markup.match(/<script\b[^>]*\bsrc\s*=\s*["']?([^\s"'<>]+)/i)
      if (src) rejectRemoteScript(src[1], files)
      check(n.arguments.length === 1 && literal(n.arguments[0]) && !/<script\b/i.test(markup))
    }
  })
  return tags.size > 0
}

// Check the joined output too. An ordered list or IDE manifest may contain
// a second loader. Comments and strings resembling loaders are inert.
export function checkOfflineScripts(js, files) {
  if (scriptTag.test(js) || /\bdocument\s*\.\s*write(?:ln)?\s*\(/.test(js))
    check(!checkScriptSources(parse(js, { ecmaVersion: 'latest' }), files))
}

// Recognize a classic-script IIFE whose last operation loads a fixed local
// library and calls window[name](). Do not evaluate a manifest or fetch a CDN.
export function expandEngineScripts(content, files, entry, transforms, warnings, file) {
  const hasTag = scriptTag.test(content)
  if (!hasTag && !/\bdocument\s*\.\s*write(?:ln)?\s*\(/.test(content)) return content
  const ast = parse(content, { ecmaVersion: 'latest' })
  const createsTag = checkScriptSources(ast, files)
  if (creator3Loader(file, files)) return ''
  if (!createsTag || !/document\s*\.\s*head\s*\.\s*appendChild/.test(content))
    return content
  if (ast.body.at(-1)?.type === 'ForOfStatement') return orderedList(ast, files, entry, transforms)
  const invoke = expression(ast.body[0])
  check(call(invoke) && ['FunctionExpression', 'ArrowFunctionExpression'].includes(invoke.callee.type))
  const scope = invoke.callee
  const body = scope.body.body
  check(Array.isArray(body))
  const loaders = body.filter(
    (n) => n.type === 'FunctionDeclaration' && createsScript(declaration(n.body.body[0])?.init),
  )
  check(
    ast.body.length === 1 &&
      !scope.async &&
      !scope.generator &&
      !scope.params.length &&
      !invoke.arguments.length &&
      loaders.length === 1,
  )
  const loader = loaders[0],
    name = loader.id.name
  const steps = loader.body.body
  const tag = declaration(steps[0]).id.name
  const [src, key] = loader.params.map((n) => n.name)
  check(
    !loader.async &&
      !loader.generator &&
      loader.params.length === 2 &&
      tag &&
      src &&
      key &&
      [4, 5].includes(steps.length) &&
      id(assignment(steps[1], tag, 'src'), src),
  )
  callback(assignment(steps[2], tag, 'onload'), key)
  appendScript(steps.at(-1), tag)
  const start = expression(body.at(-1))
  check(call(start) && id(start.callee, name) && start.arguments.length === 2)
  const [primary, cb] = start.arguments
  check(
    literal(cb) &&
      /^[a-zA-Z_$][\w$]*$/.test(cb.value) &&
      body.some((n) =>
        ['FunctionExpression', 'ArrowFunctionExpression'].includes(assignment(n, 'window', cb.value)?.type),
      ),
  )
  const edits = [
    [loader, ''],
    [body.at(-1), 'window[' + JSON.stringify(cb.value) + ']();'],
  ]
  const uses = new Map()
  walk(scope, (n) => {
    if (n.type === 'Identifier') uses.set(n.name, (uses.get(n.name) || 0) + 1)
    if (createsScript(n)) check(n === declaration(steps[0]).init)
  })
  check(uses.get(name) === (steps.length === 5 ? 3 : 2))
  function resolve(n, drop) {
    if (literal(n)) return n.value
    check(n.type === 'Identifier')
    const d = body.find((v) => v.kind === 'const' && id(declaration(v)?.id, n.name))
    check(d && literal(declaration(d).init))
    if (drop) {
      check(uses.get(n.name) === 2)
      edits.push([d, ''])
    }
    return declaration(d).init.value
  }
  const path = resolve(primary, false)
  if (steps.length === 5) {
    const backup = retry(assignment(steps[3], tag, 'onerror'), name, src, primary.name, cb.value)
    resolve(backup, true)
    warnings.push('已固定使用包内脚本，移除载入失败时的备用地址')
  }
  for (const [n, text] of edits.sort(([a], [b]) => b.start - a.start))
    content = content.slice(0, n.start) + text + content.slice(n.end)
  const source = bundledScript(path, files, entry)
  transforms.push({ action: 'local-script-callback', file: entry.at(-1).file, callback: cb.value })
  return source + content
}
