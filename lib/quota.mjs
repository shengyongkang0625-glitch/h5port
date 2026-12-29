import { walk } from './modules.mjs'
// An indexed pool uses N - used on screen and used < N in the input handler.
// Raising the cap keeps the index monotonic. Decreasing used would replay an item.
export function capacity(ast, source) {
  if (
    !/\b(?:hints?|skips?|shuffles?|rerolls?)\b|提示|洗牌|跳过/i.test(source) ||
    source.length > 750000 ||
    source.includes('__hpQuota')
  )
    return null
  const tests = [],
    labels = [],
    pools = new Map(),
    bindings = new Map(),
    sets = [],
    increments = []
  const role = /\b(hints?|skips?|shuffles?|rerolls?)\b|提示|洗牌|跳过/i
  walk(ast, (n) => {
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier') {
      const key = n.id.name
      bindings.set(key, (bindings.get(key) || 0) + 1)
      if (n.init?.type === 'ArrayExpression') pools.set(key, n.init.elements.length)
    }
    if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier') {
      sets.push(n)
      let v = n.right
      if (v.type === 'CallExpression' && v.callee.property?.name === 'sort') v = v.callee.object
      if (v.type === 'ArrayExpression') pools.set(n.left.name, v.elements.length)
    }
    if (n.type === 'UpdateExpression' && n.argument.type === 'Identifier') increments.push(n)
    if (n.type === 'FunctionDeclaration' && n.id && !n.params.length && !n.async && !n.generator) {
      const b = source.slice(n.body.start, n.body.end)
      if (
        b.length > 3600 ||
        !role.test(b) ||
        !/(?:innerText|textContent|setText)/.test(b) ||
        /fetch|request|payment|purchase|postMessage|send\(|\.click\(|setTimeout|setInterval|location|store|save/i.test(
          b,
        )
      )
        return
      walk(n.body, (x) => {
        if (x.type.includes('Function')) return false
        if (
          x.type === 'BinaryExpression' &&
          x.operator === '-' &&
          Number.isInteger(x.left.value) &&
          x.right.type === 'Identifier'
        )
          labels.push({ node: x, fn: n.id.name, role: b.match(role)[0] })
      })
    }
    if (
      n.type === 'IfStatement' &&
      n.test.operator === '<' &&
      n.test.left.type === 'Identifier' &&
      Number.isInteger(n.test.right.value)
    )
      tests.push(n)
  })
  const candidates = []
  for (const { node, fn, role } of labels) {
    const used = node.right.name,
      limit = node.left.value
    if (limit < 1 || limit > 50 || bindings.get(used) !== 1) continue
    const testsForKey = tests.filter((n) => n.test.left.name === used && n.test.right.value === limit)
    if (testsForKey.length !== 1) continue
    const test = testsForKey[0],
      inc = increments.filter((x) => x.argument.name === used),
      reset = sets.filter((x) => x.left.name === used)
    if (
      inc.length !== 1 ||
      inc[0].operator !== '++' ||
      inc[0].start < test.consequent.start ||
      inc[0].end > test.consequent.end ||
      reset.some((n) => n.operator !== '=' || n.right.value !== 0)
    )
      continue
    const arrays = new Set()
    walk(test.consequent, (x) => {
      if (
        x.type === 'MemberExpression' &&
        x.computed &&
        x.property.name === used &&
        x.object.type === 'Identifier'
      )
        arrays.add(x.object.name)
    })
    const pool = [...arrays][0]
    if (arrays.size !== 1 || !(pools.get(pool) > limit) || bindings.get(pool) !== 1) continue
    if (![pool, used, fn].every((k) => /^[a-zA-Z_$][\w$]*$/.test(k))) continue
    const name = /^hint|提示/i.test(role)
      ? 'hint'
      : /^skip|跳过/i.test(role)
        ? 'skip'
        : /^shuffle|洗牌/i.test(role)
          ? 'shuffle'
          : 'reroll'
    candidates.push({
      name,
      fn,
      limit,
      used,
      pool,
      edits: [node.left, test.test.right],
      reset,
      max: pools.get(pool) - limit,
    })
  }
  return candidates.length === 1 ? candidates[0] : null
}
export function raiseLimit(js, plan, pos) {
  const cap = '__hpQuota',
    k = plan.used,
    n = plan.limit,
    a = plan.pool
  const edits = plan.edits.map((x) => [x.start, x.end, '(' + n + '+' + cap + ')'])
  for (const x of plan.reset)
    edits.push([x.start, x.end, '(' + cap + '=0,' + js.slice(x.start, x.end) + ')'])
  for (const [start, end, value] of edits.sort((a, b) => b[0] - a[0]))
    js = js.slice(0, start) + value + js.slice(end)
  const hook =
    ';let ' +
    cap +
    '=0;__hp.hookGame({' +
    plan.name +
    ':[()=>' +
    n +
    '+' +
    cap +
    '-' +
    k +
    ',v=>{const next=v+' +
    k +
    ';if(!Array.isArray(' +
    a +
    ')||next<' +
    n +
    '||next>' +
    a +
    '.length)throw Error("道具池容量不足");' +
    cap +
    '=next-' +
    n +
    ';}]},[()=>' +
    plan.fn +
    '()]);\n'
  return js.slice(0, pos) + hook + js.slice(pos)
}
