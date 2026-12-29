import { capacity } from './quota.mjs'
import { scopes, good } from './incentives.mjs'
import { walk } from './modules.mjs'

// Restrict inference to counters. Scores, prices, multipliers, status flags and
// real-money SDKs do not identify a spendable resource.
const clean = (k) => k.toLowerCase().replace(/_/g, '')
const excluded =
  /(?:^|\.)(?:max|min|total|best|price|cost|earned|collected|base|init|high|bonus|old|temp|delta|new|saved|initial|default|daily|starting|config|shop|leaderboard|premium|paid|bank|walletaddress|purchase|cashout|token|auth|deposit|amountdue|refund|network|balanceusd|product|iap|coupon|crypto|billing|enemy|opponent|boss|damage|foe|other|npc|monster|ai[0-9]+)/i
export function category(k) {
  if (!good(k) || excluded.test(clean(k))) return
  const v = clean(k.split('.').at(-1))
    .replace(/^(?:player|my|current|remaining|num|available)/, '')
    .replace(/(?:count|left|balance|remaining|amount|owned)$/, '')
  if (
    /^(?:coins?|gold|money|credits?|cash|golds|softcurrency|koin|funds|currency|currencyAmount|goldcoins?|nuts|scrap|ores?|silver|dollars|金币|金钱)$/.test(
      v,
    )
  )
    return 'coins'
  if (/^(?:lives|life|hearts|lifes)$/.test(v)) return 'life'
  if (
    /^(?:hints?|bombs?|rockets?|shuffles?|undos?|boosters?|hammer[s]?|swaps?|keys|tickets?|skips?|potions?|shields?|powerups?|moves|turns|steps|ammo|bullets|swords?|arrows|tools?|rerolls?|magnets?|jokers?|wildcards?|gems?|crystals?|diamonds?|energy|gun|slots?)$/.test(
      v,
    )
  )
    return 'item'
  if (/^(?:timeleft|remainingseconds|secondsleft|timeremaining)$/.test(clean(k.split('.').at(-1))))
    return 'time'
}
const spendableTotal = (k) =>
  /^(?:total)?(?:coins?|credits?|cores?|currency|gold|gems?|funds|points)$/i.test(
    clean(k.split('.').at(-1)),
  ) &&
  !/(?:enemy|boss|premium|bonus|cashout|iap|purchase|paid|bank|deposit|refund|token|gift|usd|crypto)/i.test(
    k,
  )
const relevant = (k) =>
  category(k) ||
  spendableTotal(k) ||
  /^(?:game|is|round)?(?:score|level|wave|running|playing|paused|state|phase|status|over|dead|active|alive|gameover|stage|combo|round)$/i.test(
    clean(k.split('.').at(-1)),
  )
const gameState = (k) =>
  /^(?:(?:game|round|is))?(?:state|phase|status|running|playing|alive|dead|over|gameover)$/i.test(
    clean(k.split('.').at(-1)),
  )
const live = /^(?:playing|play|running|active|ingame|in_game|game)$/i
const dead = /^(?:game[ _-]?over|over|lost|dead|failed|defeat|ended|lose)$/i
const safeMethod =
  /^(?:(?:sync|render|refresh|update|redraw)(?:hud|header|ui|display|stats|info|statusbar|labels|counters?|balance|coins?|money|lives|inventory|buttons|upgradebuttons|shopbuttons|hintui|movesui|livesui|coinsui|scoreboard|currency|moves|text|health|progression|squad)|checkUpgrades|save(?:Progress|Game|State|Data))$/i
const pathOf = (n) => {
  let k = ''
  for (; n?.type === 'MemberExpression' && !n.computed; n = n.object) k = '.' + n.property.name + k
  return (n?.type === 'ThisExpression' ? 'hpActor' : n?.type === 'Identifier' ? n.name : '#') + k
}
function target(n) {
  const v =
    n?.type === 'UnaryExpression' && n.operator === '!' && n.argument.type === 'Literal'
      ? !n.argument.value
      : n?.value
  if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 32) || Number.isSafeInteger(v))
    return v
}
function prepare(s, site) {
  return {
    site,
    s,
    keys: new Set(),
    values: new Map(),
    writes: new Set(),
    links: new Map(),
    spent: new Set(),
    debits: [],
    calls: new Set(),
    aliases: new Map(),
    methods: new Map(),
    classes: [],
    loop: false,
    receiver: false,
  }
}
export function catalog(js) {
  const meta = { instances: true }
  const all = scopes(js, meta),
    map = new Map(all.map((s, i) => [s.block, prepare(s, i)]))
  const functionNames = new Map(),
    stack = [],
    classMethods = new Map()
  function mark(e, k) {
    if (e && good(k) && relevant(k) && e.keys.size < 96) e.keys.add(k)
  }
  function put(e, k, v) {
    mark(e, k)
    if (e?.keys.has(k) && v !== undefined) {
      if (!e.values.has(k)) e.values.set(k, new Set())
      e.values.get(k).add(v)
    }
  }
  for (const m of map.values()) {
    const s = m.s
    for (const k of s.fields) mark(m, k)
    for (const d of s.block.body) {
      if (d.type === 'FunctionDeclaration' && d.id) m.methods.set(d.id.name, d)
      if (d.type !== 'VariableDeclaration') continue
      for (const a of d.declarations)
        if (a.id.type === 'Identifier') {
          const k = a.id.name
          if (a.init?.type?.includes('Function')) m.methods.set(k, a.init)
          put(m, k, target(a.init))
          if (a.init?.type === 'CallExpression' && pathOf(a.init.callee) === 'document.getElementById')
            m.aliases.set(k, a.init.arguments[0]?.value)
        }
    }
  }
  walk(meta.ast, (n) => {
    if (n.type === 'ClassBody') {
      const fns = n.body.filter(
        (v) =>
          v.type === 'MethodDefinition' &&
          !v.static &&
          (v.kind === 'method' ||
            (v.kind === 'constructor' && !/\bsuper\s*\(/.test(js.slice(v.start, v.end)))),
      )
      const entry = ['create', 'onLoad', 'start', 'initialize', 'setup', 'init', 'constructor']
        .map((k) => fns.find((v) => v.key?.name === k))
        .find(Boolean)
      const model = map.get(entry?.value?.body)
      if (model && fns.length < 150) {
        model.receiver = true
        for (const fn of fns) {
          classMethods.set(fn.value, model)
          if (
            /^(?:show|display|open)(?:gameover|defeat|loss|death)(?:screen|panel)?$/i.test(fn.key?.name) &&
            !fn.value.async &&
            !fn.value.generator &&
            fn.value.params.length === 0
          ) {
            const text = js.slice(fn.value.body.start, fn.value.body.end)
            if (
              /this\.add\.(?:text|rectangle|container)\(/.test(text) &&
              /game\s*over|defeat|you lost|游戏结束|挑战失败/i.test(text)
            )
              model.overlay = fn.value.body
          }
          if (safeMethod.test(fn.key?.name) || fn.key?.name === 'refresh')
            model.methods.set('hpActor.' + fn.key.name, fn.value)
        }
      }
    }
    if (n.type === 'MethodDefinition' || (n.type === 'Property' && n.value?.type?.includes('Function')))
      functionNames.set(n.value, n.key?.name)
    if (n.type === 'VariableDeclarator' && n.init?.type?.includes('Function'))
      functionNames.set(n.init, n.id.name)
    while (stack.length && stack.at(-1).s.block.end <= n.start) stack.pop()
    if (map.has(n)) {
      const m = map.get(n),
        fn = m.s.fnNode
      m.receiver = !!(
        fn &&
        /^(?:create|init|setup|onLoad|initialize|start)$/.test(fn.id?.name || functionNames.get(fn)) &&
        !m.s.defs.has('hpActor')
      )
      stack.push(m)
    }
    function owner(k) {
      const name = k.split('.')[0]
      for (let i = stack.length - 1; i >= 0; i--) {
        const s = stack[i]
        if (name === 'hpActor' && classMethods.has(s.s.fnNode)) return classMethods.get(s.s.fnNode)
        if (name === 'hpActor' ? s.receiver : s.s.defs.has(name)) return s
      }
    }
    if (
      n.type === 'AssignmentExpression' &&
      n.operator === '=' &&
      n.left.type === 'Identifier' &&
      typeof n.right.value === 'string' &&
      (live.test(n.right.value) ||
        dead.test(n.right.value) ||
        /^(menu|title|start|ready|paused)$/i.test(n.right.value))
    ) {
      const k = n.left.name,
        e = owner(k)
      if (e && good(k) && ['let', 'var'].includes(e.s.defs.get(k))) {
        e.keys.add(k)
        put(e, k, n.right.value)
      }
    }
    if (
      n.type === 'AssignmentExpression' &&
      n.operator === '=' &&
      n.right.type === 'Identifier' &&
      ['innerText', 'textContent'].includes(n.left.property?.name)
    ) {
      const label = n.left.object?.property?.name,
        k = n.right.name,
        e = owner(k)
      if (
        label &&
        category(label) &&
        e &&
        good(k) &&
        ['let', 'var'].includes(e.s.defs.get(k)) &&
        !category(k) &&
        !relevant(k) &&
        k.length <= 3
      ) {
        e.links.set(k, label)
        e.keys.add(k)
      }
    }
    const mut = n.type === 'AssignmentExpression' || n.type === 'UpdateExpression'
    if (mut || n.type === 'BinaryExpression' || n.type === 'MemberExpression') {
      const key = pathOf(n.left || n.argument || n)
      if (['<', '>=', '>', '<='].includes(n.operator) && good(key)) {
        const model = owner(key)
        if (model) (model.priceChecks ??= new Set()).add(key + '|' + pathOf(n.right))
      }
      if (
        n.operator === '-=' &&
        good(key) &&
        owner(key)?.priceChecks?.has(key + '|' + pathOf(n.right)) &&
        !excluded.test(clean(key)) &&
        !/score|points|life|health|hp$|xp$|time|duration|ammo|level|enemy|stock|damage|cost|price|wallet|auth|server|balance|real|usd|diamond|premium|payment|rate|counter|gem|yuan|bitcoin|token|cashout|deposit|debt|creditcard|crypto|address|moneyowed/i.test(
          key,
        ) &&
        /^(?:cost|price|fee|[a-z]+(?:Cost|Price))$/i.test(pathOf(n.right).split('.').at(-1))
      ) {
        const e = owner(key)
        if (e && !category(key)) {
          e.keys.add(key)
          ;(e.currency ??= new Set()).add(key)
        }
      }
      if (
        good(key) &&
        ((/^hpActor\.(?:hp|health)$/i.test(key) && owner(key)?.overlay) ||
          relevant(key) ||
          (mut && (key.length <= 3 || owner(key)?.currency?.has(key))))
      ) {
        const e = owner(key)
        put(e, key, target(n.right))
        if (e?.overlay && /^hpActor\.(?:health|hp)$/i.test(key)) e.keys.add(key)
        if (e && mut) {
          e.writes.add(key)
          if (
            ['-=', '--'].includes(n.operator) ||
            (n.operator === '=' &&
              n.right.type === 'BinaryExpression' &&
              n.right.operator === '-' &&
              pathOf(n.right.left) === key)
          ) {
            e.spent.add(key)
            e.debits.push({ key, start: n.start, end: n.end, code: js.slice(n.start, n.end) })
          }
        }
      }
    }
    if (
      n.type === 'CallExpression' &&
      n.callee.property?.name &&
      ['add', 'remove'].includes(n.callee.property.name)
    ) {
      const c = n.callee.object
      if (c?.property?.name !== 'classList' || typeof n.arguments[0]?.value !== 'string') return
      const id =
        c.object.type === 'CallExpression' && pathOf(c.object.callee) === 'document.getElementById'
          ? c.object.arguments[0]?.value
          : owner(c.object.name || '')?.aliases.get(c.object.name)
      const name = n.arguments[0].value
      if (![id, name].every((x) => typeof x === 'string' && /^[a-zA-Z][\w-]{0,60}$/.test(x))) return
      for (const m of stack)
        if (m.keys.size > 0 && m.classes.length < 250)
          m.classes.push([id, name, n.callee.property.name === 'add'])
    }
  })
  const plan = capacity(meta.ast, js)
  const result = []
  for (const m of map.values()) {
    // Exclude assertion fixtures and temporaries returned by object factories.
    // A retained game-state reference, when available, owns its own binding.
    if (
      m.s.fnNode &&
      m.s.block.body.filter(
        (stmt) =>
          stmt.type === 'ExpressionStatement' &&
          stmt.expression.type === 'CallExpression' &&
          /^(?:assert|expect|assertEqual|console\.assert)$/.test(pathOf(stmt.expression.callee)),
      ).length >= 2
    )
      continue
    for (const st of m.s.block.body) {
      if (st.type !== 'ReturnStatement' || st.argument?.type !== 'Identifier') continue
      const name = st.argument.name
      if (m.methods.size === 0) for (const k of m.keys) if (k.startsWith(name + '.')) m.keys.delete(k)
    }
    m.rendered = new Set()
    if (plan && m.s.defs.has(plan.used) && m.s.defs.has(plan.pool) && m.s.defs.get(plan.fn) === 'fn') {
      m.quota = plan
      m.keys.add(plan.name)
      result.push(m)
      continue
    }
    if (
      ![...m.keys].some(
        (k) =>
          (category(k) ||
            (m.overlay && /^hpActor\.(?:health|hp)$/i.test(k)) ||
            m.currency?.has(k) ||
            m.links.has(k) ||
            (spendableTotal(k) && m.spent.has(k))) &&
          (k.includes('.') || ['let', 'var'].includes(m.s.defs.get(k))),
      )
    )
      continue
    m.receiver = [...m.keys].some((k) => k.startsWith('hpActor.'))
    for (const [k, n] of m.methods) {
      if (n.params.length || n.async || n.generator || !good(k)) continue
      const body = js.slice(n.start, n.end)
      if (
        ((k === 'render' &&
          /\.disabled\s*=/.test(body) &&
          /\.textContent\s*=/.test(body) &&
          !/(?:\+\+|--|[+\-*/]=|\b(?:storage|save|post|open|location)\b)/i.test(body)) ||
          safeMethod.test(k.split('.').at(-1)) ||
          /^(?:render|refresh|update)(?:shop|store)(?:ui|grid|items)?$/i.test(k) ||
          (k === 'hpActor.refresh' && /\b(?:setText|textContent)\b/.test(body))) &&
        !/\b(?:show\w*(?:Msg|Modal|Dialog|Toast)|alert|prompt)\s*\(/i.test(body) &&
        !/\b(?:fetch|request|send|pay|purchase|confirm|submit|postMessage|XMLHttpRequest|import|location|setTimeout|setInterval)\b/.test(
          body,
        )
      ) {
        m.calls.add(k)
        if (!/^(?:hpActor\.)?save/i.test(k))
          walk(n.body, (node) => {
            if (node.type === 'MemberExpression' || node.type === 'Identifier') {
              const key = pathOf(node)
              if (m.keys.has(key)) m.rendered.add(key)
            }
          })
      }
      if (
        /^(?:loop|gameloop|frame|tick)$/i.test(k) &&
        /if\s*\(\s*(?:is|game)?(?:running|playing)\s*\)\s*\{?\s*requestAnimationFrame\s*\(/i.test(body)
      )
        m.loop = k
    }
    result.push(m)
  }
  return result.slice(-80)
}
export function attachProbe(js, models) {
  const edits = []
  for (const { keys, s, site, receiver, quota } of models) {
    if (quota) {
      edits.push([
        s.pos,
        ';__hp.inspectGame(' +
          site +
          ',{' +
          quota.name +
          ':()=>Array.isArray(' +
          quota.pool +
          ')&&' +
          quota.pool +
          '.length>' +
          quota.limit +
          '?' +
          quota.limit +
          '-' +
          quota.used +
          ':null});\n',
      ])
      continue
    }
    const list = [...keys].map((k) => JSON.stringify(k) + ':()=>' + k).join(',')
    edits.push([
      s.pos,
      '\n;{' + (receiver ? 'const hpActor=this;' : '') + '__hp.inspectGame(' + site + ',{' + list + '})}\n',
    ])
  }
  for (const [at, code] of edits.sort((a, b) => b[0] - a[0])) js = js.slice(0, at) + code + js.slice(at)
  return js
}
function findPair(m, key) {
  for (const k of m.keys) {
    if (
      (!gameState(k) &&
        !(
          m.links.has(key) &&
          [...(m.values.get(k) || [])].some((x) => /^(menu|title|paused|start)$/i.test(x))
        )) ||
      k.slice(0, k.lastIndexOf('.') + 1) !== key.slice(0, key.lastIndexOf('.') + 1)
    )
      continue
    const v = [...(m.values.get(k) || [])]
    let on = v.find((x) => live.test(x)),
      off = v.find((x) => dead.test(x))
    if (v.includes(true) && v.includes(false)) {
      on = !/(dead|over)$/i.test(k)
      off = !on
    }
    if (on !== undefined && off !== undefined) return { k, on, off }
  }
}
function switchClasses(m) {
  return m.classes
    .filter(
      ([id, name, add], i, a) =>
        a.findIndex((p) => p[0] === id && p[1] === name) === i &&
        a.some((p) => p[0] === id && p[1] === name && p[2] !== add),
    )
    .flatMap(([id, name]) => {
      if (
        /over|end|result|overlay|death|lose|gameoff|defeat/i.test(id) &&
        /^(?:hide|hidden|invisible|show|visible|active|on)$/i.test(name)
      )
        return [[id, name, /^(?:hide|hidden|invisible)$/i.test(name)]]
      if (/^(?:touch|controls|pad|hud|joystick)$/i.test(id) && /^(?:active|on|show|visible)$/i.test(name))
        return [[id, name, true]]
      return []
    })
    .slice(0, 8)
}
const itemLabel = (k) => {
  const v = clean(k.split('.').at(-1))
  for (const [re, label] of [
    [/hint/, '提示'],
    [/bomb/, '炸弹'],
    [/shuffle/, '洗牌'],
    [/undo/, '撤销'],
    [/move|step|turn/, '步数'],
    [/shield/, '护盾'],
    [/ammo|bullet/, '弹药'],
    [/slot/, '容量'],
    [/gun/, '火力'],
    [/gem|diamond/, '宝石'],
    [/energy/, '能量'],
    [/key/, '钥匙'],
  ])
    if (re.test(v)) return label
  return k.split('.').at(-1).slice(0, 14)
}
export function propose(models, row) {
  const result = []
  function add(kind, k, bind, liveValue, weight, reason, other = {}) {
    result.push({
      kind,
      key: k,
      label:
        kind === 'coins'
          ? !category(k) && !spendableTotal(k)
            ? (row.finalLabels || [])
                .map(
                  (t) =>
                    String(t)
                      .trim()
                      .match(/^([A-Za-z]{2,16})\s*[:：]?\s*\d+(?:\.\d+)?$/)?.[1],
                )
                .find((v) => v && clean(v) === clean(k.split('.').at(-1))) || '资源'
            : /cores?$/i.test(k)
              ? '核心'
              : /credits?$/i.test(k)
                ? '点数'
                : '金币'
          : kind === 'life'
            ? '生命'
            : kind === 'time'
              ? '时间'
              : kind === 'revive'
                ? '原局复活'
                : itemLabel(k),
      value: liveValue,
      weight,
      reason,
      bind,
      ...other,
    })
  }
  for (const m of models) {
    const t = row.probe?.find((e) => e.site === m.site)
    if (!t || t.instances !== 1) continue
    for (const [key, value] of Object.entries(t.state)) {
      if (m.quota) {
        if (key === m.quota.name && Number.isInteger(value) && value >= 0 && value <= m.quota.limit)
          add(
            'item',
            key,
            { site: m.site, capacity: true },
            value,
            23,
            ['界面剩余量与操作上限一致', '道具池还有未使用的内容，按顺序扩充'],
            { max: m.quota.max, debit: true },
          )
        continue
      }
      const kind =
        (m.overlay && /^hpActor\.(?:health|hp)$/i.test(key) && m.spent.has(key) && findPair(m, key)
          ? 'life'
          : category(m.links.get(key) || key)) ||
        (m.spent.has(key) && (m.currency?.has(key) || spendableTotal(key)) ? 'coins' : null)
      if (m.links.has(key) && !m.writes.has(key)) continue
      if (
        !kind ||
        kind === 'time' ||
        !Number.isSafeInteger(value) ||
        value < 0 ||
        value > 10000000 ||
        (!key.includes('.') && !['let', 'var'].includes(m.s.defs.get(key)))
      )
        continue
      const pair = findPair(m, key)
      const shopping =
        kind === 'coins' &&
        m.spent.has(key) &&
        (row.finalLabels || []).some((t) =>
          /\b(?:buy|unlock|beli|purchase)\s*[^0-9]{0,10}\d|购买.*\d|解锁.*\d/i.test(t),
        )
      const bind = { site: m.site, ...(m.receiver ? { receiver: true } : {}) }
      const calls = [...m.calls].filter((k) => !/^save/i.test(k) && (!/squad/i.test(k) || /gun/i.test(key)))
      const save = [...m.calls].filter((k) => /^save/i.test(k))
      const methods = calls.slice(0, 5).concat(save.length === 1 && kind !== 'life' ? save : [])
      const watch = Object.keys(t.state)
        .filter(
          (k) =>
            k !== key &&
            (/(?:score|level|wave|moves|combo|stage)$/i.test(k) || pair?.k === k) &&
            (!pair || k !== pair.k),
        )
        .slice(0, 5)
      if (watch.length) bind.watch = watch
      if (methods.length) bind.after = methods
      if (pair) bind.when = { [pair.k]: shopping ? t.state[pair.k] : pair.on }
      const reason = [
        '在运行中的游戏读到整数',
        ...(m.links.has(key) ? ['读取到原界面显示字段 ' + m.links.get(key)] : []),
        ...(m.writes.has(key) ? ['脚本存在写入'] : []),
        ...(m.rendered.has(key) ? ['游戏界面刷新逻辑引用该字段'] : []),
        ...(m.spent.has(key) ? ['发现扣减逻辑'] : []),
        ...(pair ? ['识别到开始与结束状态'] : []),
      ]
      if (
        /^[A-Z_]+$/.test(key) ||
        (/^\w+\./.test(key) &&
          !m.writes.has(key) &&
          !m.receiver &&
          !m.calls.size &&
          !pair &&
          !m.links.has(key))
      )
        continue
      const weight =
        10 +
        5 * Number(m.rendered.has(key)) +
        3 * Number(m.writes.has(key)) +
        6 * Number(m.spent.has(key)) +
        2 * Number(!!pair) +
        Number(!!save.length)
      if (!/^hpActor\.(?:health|hp)$/i.test(key) && (shopping || !pair || t.state[pair.k] === pair.on))
        add(kind, key, m.spent.has(key) ? { ...bind, traceDebit: true } : bind, value, weight, reason, {
          debit: m.spent.has(key),
        })
      if (kind === 'life' && pair && m.spent.has(key) && t.state[pair.k] === pair.on) {
        const classes = switchClasses(m)
        const after = calls.slice(0, 4)
        if (m.loop) after.push(m.loop)
        const revive = {
          ...bind,
          when: { [key]: 0, [pair.k]: pair.off },
          set: { [key]: 1, [pair.k]: pair.on },
          after,
        }
        if (classes.length) revive.styles = classes
        add('revive', key, revive, value, weight + 1, [...reason, '仅在耗尽生命且进入结束状态后可领'], {
          pair,
          overlay: !!m.overlay,
          guardable: m.debits
            .filter((x) => x.key === key)
            .every((x) => /^(?:this\.)?[\w.]+\s*(?:--|-=\s*1)$/.test(x.code)),
        })
      }
    }
  }
  for (const c of row.components || []) {
    if ((row.components || []).filter((o) => o.name === c.name).length !== 1) continue
    for (const k of c.fields) {
      const kind = category(k)
      if (kind && kind !== 'time')
        add(kind, k, { component: c.name }, undefined, 13, ['唯一的 Creator 场景组件', '运行时整数字段'])
    }
  }
  return result
    .sort((a, b) => b.weight - a.weight || a.key.localeCompare(b.key))
    .map((r, i) => ({ ...r, pick: i + 1 }))
}
