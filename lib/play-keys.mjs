import { parse } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'

// Detect keyboard movement only when help, keydown, keyup and the four
// directional reads agree. Keep unrelated single-letter menu shortcuts out.
export function movementKeys(js) {
  if (!/\bWASD\b/i.test(js) || !/\bkeyup\b/.test(js)) return
  let tree
  try {
    tree = parse(js, { ecmaVersion: 'latest', allowReturnOutsideFunction: true })
  } catch {
    return
  }
  const labels = [],
    held = new Map(),
    actions = new Set(),
    tracked = {}
  walk(tree, (n) => {
    if (n.type === 'Literal' && typeof n.value === 'string' && n.value.length < 480) labels.push(n.value)
    if (n.type === 'MemberExpression' && n.computed && n.object.name && /^[wasd]$/.test(n.property.value)) {
      const seen = held.get(n.object.name) || new Set()
      seen.add(n.property.value)
      held.set(n.object.name, seen)
    }
    if (n.type !== 'CallExpression' || (n.callee.name || n.callee.property?.name) !== 'addEventListener')
      return
    const [event, handler] = n.arguments
    const param = handler?.params?.[0]?.name
    if (!param || !['keydown', 'keyup'].includes(event?.value)) return
    const down = event.value === 'keydown'
    const keyRef = (expr) =>
      expr?.callee?.property?.name === 'toLowerCase' &&
      expr.callee.object?.property?.name === 'key' &&
      expr.callee.object.object?.name === param
    let alias
    const isKey = (expr) => keyRef(expr) || (alias && expr?.name === alias)
    walk(handler.body, (node) => {
      if (/Function/.test(node.type)) return false
      if (node.type === 'VariableDeclarator' && keyRef(node.init)) alias = node.id.name
      if (
        node.type === 'AssignmentExpression' &&
        node.left.computed &&
        isKey(node.left.property) &&
        node.right.value === down
      )
        tracked[event.value] = node.left.object?.name
      if (
        down &&
        node.type === 'BinaryExpression' &&
        ['==', '==='].includes(node.operator) &&
        isKey(node.left)
      )
        actions.add(node.right.value)
    })
  })
  if (
    !tracked.keydown ||
    tracked.keydown !== tracked.keyup ||
    held.get(tracked.keydown)?.size !== 4 ||
    !labels.some((s) => /\bWASD\b/i.test(s)) ||
    !actions.has('enter') ||
    !actions.has('escape')
  )
    return
  const shortcuts = new Map()
  for (const text of labels) {
    for (const m of text.matchAll(/\b([A-Z])\s+([A-Za-z]{2,20})\b/g)) {
      if (
        actions.has(m[1].toLowerCase()) &&
        !/[wasd]/i.test(m[1]) &&
        !/save|load|reset|delete|exit|quit|buy|pay/i.test(m[2])
      )
        shortcuts.set(m[1], m[2])
    }
  }
  const priority = (word) => (/^(?:interact|talk|trade|shop|pack|bag|inventory|map)$/i.test(word) ? 0 : 1)
  const ordered = [...shortcuts].sort((a, b) => priority(a[1]) - priority(b[1]))
  if (!ordered.length) return
  return ['Enter', 'Escape', ...ordered.map(([k]) => 'Key' + k)]
}
