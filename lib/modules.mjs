import { parse } from './vendor/acorn.mjs'
export function walk(root, visit) {
  const stack = [root]
  while (stack.length) {
    const n = stack.pop()
    if (!n?.type || visit(n) === false) continue
    for (const child of Object.values(n)) {
      if (Array.isArray(child)) {
        for (let i = child.length - 1; i >= 0; i--) if (child[i]?.type) stack.push(child[i])
      } else if (child?.type) stack.push(child)
    }
  }
}
// A mini-game cannot register a browser service worker. Only remove the guarded browser branch.
export function stripOfflineWorker(js, transforms) {
  if (!js.includes('serviceWorker') || !js.includes('workbox')) return js
  const edits = []
  let ast
  try {
    ast = parse(js, { ecmaVersion: 'latest', sourceType: 'module' })
  } catch {
    return js
  }
  walk(ast, (n) => {
    if (
      n.type === 'IfStatement' &&
      n.test.operator === 'in' &&
      n.test.left.value === 'serviceWorker' &&
      n.test.right.name === 'navigator' &&
      /import\s*\(\s*["'][^'"]*workbox-window/.test(js.slice(n.consequent.start, n.consequent.end))
    ) {
      edits.push([n.consequent.start, n.consequent.end, '{}'])
      return false
    }
  })
  if (!edits.length) return js
  walk(ast, (n) => {
    if (
      n.type === 'MetaProperty' &&
      n.meta.name === 'import' &&
      n.property.name === 'meta' &&
      !edits.some(([a, b]) => n.start >= a && n.end <= b)
    )
      edits.push([n.start, n.end, '({url:"game://local/index.html"})'])
  })
  transforms.push({ action: 'remove-browser-workbox' })
  for (const [a, b, s] of edits.sort((a, b) => b[0] - a[0])) js = js.slice(0, a) + s + js.slice(b)
  return js
}

// Webpack's global shim falls back to compiling the literal "return this".
// Resolve only that static fallback to the shimmed global. Leave all other
// runtime compilation to the existing rejection check.
export function staticGlobalFallback(js, transforms) {
  if (!/\bthis\s*\|\|\s*Function\s*\(/.test(js)) return js
  let root
  try {
    root = parse(js, { ecmaVersion: 'latest', allowReturnOutsideFunction: true })
  } catch {
    return js
  }
  const edits = []
  walk(root, (n) => {
    if (n.type !== 'LogicalExpression' || n.operator !== '||' || n.left.type !== 'ThisExpression') return
    const call = n.right
    if (call.type !== 'CallExpression' || call.arguments.length || call.optional) return
    const factory = call.callee
    if (
      factory.type !== 'CallExpression' ||
      factory.optional ||
      factory.callee.type !== 'Identifier' ||
      factory.callee.name !== 'Function' ||
      factory.arguments.length !== 1
    )
      return
    const arg = factory.arguments[0]
    const value =
      arg.type === 'Literal'
        ? arg.value
        : arg.type === 'TemplateLiteral' && !arg.expressions.length
          ? arg.quasis[0].value.cooked
          : null
    if (typeof value === 'string' && /^\s*return[ \t]+this[ \t]*;?\s*$/.test(value))
      edits.push([call.start, call.end])
  })
  if (!edits.length) return js
  for (const [start, end] of edits.sort((a, b) => b[0] - a[0]))
    js = js.slice(0, start) + 'globalThis' + js.slice(end)
  transforms.push({ action: 'static-global-fallback', count: edits.length })
  return js
}
