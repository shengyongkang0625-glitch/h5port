import { catalog } from './discover.mjs'
import { randomUUID } from 'node:crypto'
import { capacity, raiseLimit } from './quota.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { assert, atomic, json, local, collectFiles } from './core.mjs'
import { parse } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'
import { normalize } from './portable.mjs'

const field = /^[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*){0,5}$/
const blocked =
  /^(?:__.*|innerHTML|outerHTML|srcdoc|href|src|constructor|prototype|eval|Function|require|window|globalThis|process|host|document|location|wx|tt|navigator|H5Port|localStorage|sessionStorage|arguments|this|super|new|import|return|Object|Math|JSON|Proxy|Reflect|Date|setTimeout|setInterval|fetch|open|close|alert)$/i
const val = (x) =>
  typeof x === 'boolean' || Number.isSafeInteger(x) || (typeof x === 'string' && x.length < 64)
const obj = (x) => x && typeof x === 'object' && !Array.isArray(x)
export function good(k) {
  return typeof k === 'string' && field.test(k) && !k.split('.').some((s) => blocked.test(s))
}
const candidate =
  /(coin|gold|money|cash|life|lives|health|energy|ammo|hp$|score|gem|diamond|credit|star|bomb|shield|boost|hint|powerup|item|ticket|heart|pearl|reviv|inventory|tokens?|bullets?|keyCount)/i
export function ruleCheck(r) {
  assert(
    obj(r) &&
      Object.keys(r).every((k) =>
        [
          'id',
          'label',
          'intent',
          'when',
          'add',
          'set',
          'after',
          'watch',
          'component',
          'anchor',
          'offset',
          'saveKey',
          'site',
          'receiver',
          'capacity',
          'styles',
          'traceDebit',
          'trigger',
          'recovery',
        ].includes(k),
      ),
    '请检查奖励字段，参见 docs/incentives.md',
  )
  assert(
    /^[a-z][a-z0-9_-]{0,39}$/.test(r.id || '') &&
      typeof r.id === 'string' &&
      ['item', 'revive', 'double'].includes(r.intent),
    '请填写 id 和 intent (item/revive/double)',
  )
  assert(
    typeof r.label === 'string' && r.label.trim() && r.label.length <= 24 && !/[\x00-\x1f]/.test(r.label),
    'label 为实际奖励内容，最多 24 个字符',
  )
  assert(
    r.anchor === undefined || ['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(r.anchor),
    'anchor 选择 top-left、top-right、bottom-left、bottom-right',
  )
  for (const k of ['when', 'set', 'add'])
    if (r[k] !== undefined)
      assert(
        obj(r[k]) &&
          Object.entries(r[k]).every(
            ([name, v]) =>
              good(name) && (k === 'add' ? Number.isSafeInteger(v) && v >= 1 && v <= 1000000 : val(v)),
          ),
        '无效奖励字段 ' + k,
      )
  for (const k of ['after', 'watch'])
    if (r[k] !== undefined)
      assert(
        Array.isArray(r[k]) && r[k].length <= 8 && r[k].every(good),
        '请仅提供现有函数或状态名称，不能填写代码',
      )
  assert(
    r.site === undefined || (Number.isSafeInteger(r.site) && r.site >= 0 && !r.component && !r.saveKey),
    '无效的绑定作用域',
  )
  assert(r.receiver === undefined || (r.receiver === true && r.site !== undefined), '无效的实例绑定')
  assert(
    r.styles === undefined ||
      (r.intent === 'revive' &&
        Array.isArray(r.styles) &&
        r.styles.length <= 8 &&
        r.styles.every(
          (x) =>
            Array.isArray(x) &&
            x.length === 3 &&
            x.slice(0, 2).every((k) => typeof k === 'string' && /^[a-zA-Z][\w-]{0,60}$/.test(k)) &&
            typeof x[2] === 'boolean',
        )),
    '仅允许复活时切换现有元素的状态类',
  )
  assert(
    r.traceDebit === undefined ||
      (r.traceDebit === true &&
        r.site !== undefined &&
        !r.capacity &&
        !r.set &&
        Object.keys(r.add || {}).length === 1),
    '只能追踪一个已识别的权益字段',
  )
  assert(
    r.trigger === undefined ||
      (typeof r.trigger === 'string' &&
        r.trigger.length <= 100 &&
        /^(?:id|text|scene|pixi|seed):[^\x00-\x1f]+$/.test(r.trigger)),
    '无效入口条件',
  )
  assert(
    r.offset === undefined ||
      (r.anchor?.startsWith('top-') && Number.isInteger(r.offset) && r.offset > 0 && r.offset < 100),
    '相对位置需为 1 至 99 的整数',
  )
  const change = [...Object.keys(r.add || {}), ...Object.keys(r.set || {})]
  assert(
    change.length && change.length <= 8 && new Set(change).size === change.length,
    '需要 add 或 set，字段不能重复',
  )
  if (r.recovery !== undefined) {
    assert(
      r.intent === 'revive' &&
        r.site !== undefined &&
        ['brief', 'scene'].includes(r.recovery) &&
        !r.add &&
        !r.component &&
        Object.keys(r.set || {}).filter((k) => r.when?.[k] === 0 && r.set[k] === 1).length === 1,
      '恢复保护仅限耗尽生命的原局复活',
    )
  }
  assert(r.intent !== 'revive' || Object.keys(r.when || {}).length, '复活必须提供 when 作为原局死亡条件')
  assert(
    r.component === undefined || (typeof r.component === 'string' && /^[\w.-]{1,100}$/.test(r.component)),
    '组件名无效',
  )
  assert(
    r.saveKey === undefined ||
      (r.intent !== 'revive' &&
        typeof r.saveKey === 'string' &&
        /^[\w.:-]{1,100}$/.test(r.saveKey) &&
        !r.component &&
        !r.after?.length),
    '存档模式只支持单个 JSON 存档，不支持原局复活或调用函数',
  )
  const keys = [...new Set([...change, ...Object.keys(r.when || {}), ...(r.watch || [])])]
  assert(
    keys.length <= 20 && keys.every((k) => !keys.some((other) => other.startsWith(k + '.'))),
    '不要同时绑定对象及其子属性',
  )
  return { keys, change }
}
export function scopes(js, discovery) {
  const ast = parse(js, {
    ecmaVersion: 'latest',
    sourceType: 'script',
    allowReturnOutsideFunction: true,
    locations: true,
  })
  const out = []
  function visit(block, fnNode) {
    const statements = block.body
    let pos = block.type === 'Program' ? 0 : block.start + 1
    const defs = new Map(),
      fields = [],
      methods = []
    for (const st of statements) {
      if (st.directive) pos = st.end
      if (st.type === 'FunctionDeclaration' && st.id) {
        defs.set(st.id.name, 'fn')
        methods.push(st.id.name)
      }
      if (st.type !== 'VariableDeclaration') continue
      for (const d of st.declarations) {
        if (d.id.type !== 'Identifier') continue
        const k = d.id.name
        if (!good(k)) continue
        const fn = d.init?.type?.includes('Function')
        defs.set(k, fn ? 'fn' : st.kind)
        if (fn) methods.push(k)
        else if (
          st.kind !== 'const' &&
          !['ObjectExpression', 'ArrayExpression', 'NewExpression'].includes(d.init?.type)
        )
          fields.push(k)
        function flatten(obj, path, level = 0) {
          if (obj?.type !== 'ObjectExpression' || level > 3) return
          for (const prop of obj.properties) {
            if (prop.type !== 'Property' || prop.computed) continue
            const key = path + '.' + (prop.key.name ?? prop.key.value)
            if (!good(key)) continue
            if (prop.value.type === 'ObjectExpression') flatten(prop.value, key, level + 1)
            else if (prop.value.type.includes('Function')) methods.push(key)
            else fields.push(key)
          }
        }
        flatten(d.init, k)
      }
    }
    if (
      defs.size ||
      (fnNode &&
        /^(?:create|init|start|setup|reset|onLoad|initialize|constructor)$/.test(fnNode.id?.name || '')) ||
      (discovery?.instances && fnNode?.type === 'FunctionExpression')
    )
      out.push({ defs, fields, methods, pos, line: block.loc.start.line, block, fnNode })
  }
  visit(ast)
  const strings = new Map(),
    reads = [],
    props = new Set()
  walk(ast, (n) => {
    if (n.type.includes('Function') && n.body?.type === 'BlockStatement') visit(n.body, n)
    if (!discovery) return
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && typeof n.init?.value === 'string')
      strings.set(n.id.name, n.init.value)
    if (
      n.type === 'CallExpression' &&
      n.callee?.object?.name === 'localStorage' &&
      ['setItem', 'getItem'].includes(n.callee.property.name)
    )
      reads.push(n.arguments[0])
    if (
      n.type === 'MemberExpression' &&
      !n.computed &&
      n.object.type === 'Identifier' &&
      candidate.test(n.property.name)
    ) {
      const k = n.object.name + '.' + n.property.name
      if (good(k)) props.add(k)
    }
  })
  if (discovery) {
    if (discovery.instances) discovery.ast = ast
    discovery.stores = [
      ...new Set(
        reads
          .map((k) => k?.value ?? strings.get(k?.name))
          .filter((k) => typeof k === 'string' && /^[\w.:-]{1,100}$/.test(k)),
      ),
    ].slice(-32)
    discovery.properties = [...props].filter((k) => !/color|^gl\.|^_/.test(k)).slice(-80)
  }
  return out
}
export function inspectFields(js, discovery) {
  const rows = []
  for (const s of scopes(js, discovery)) {
    const matches = s.fields
      .filter((k) => candidate.test(k) && !/ColorManagement|colorKeywords|\b_mat|\b_material/i.test(k))
      .sort((a, b) => a.length - b.length)
    if (!matches.length) continue
    rows.push({
      line: s.line,
      targets: matches.slice(0, 36),
      related: s.fields
        .filter((k) => /state|running|over|playing|paused|alive|active|level|wave|round/i.test(k))
        .slice(-24),
      methods: s.methods
        .filter((k) =>
          /save|hud|refresh|update|render|draw|sync|upgrade|resume|loop|display|store|persist/i.test(k),
        )
        .slice(-30),
    })
  }
  return rows.slice(-24)
}
export function instrument(js, r) {
  const { keys, change } = ruleCheck(r)
  if (r.component || r.saveKey) return js
  if (r.capacity !== undefined) {
    const meta = { instances: true },
      opts = scopes(js, meta)
    const plan = capacity(meta.ast, js),
      s = opts[r.site]
    assert(
      r.capacity === true &&
        plan &&
        s &&
        s.defs.has(plan.used) &&
        s.defs.has(plan.pool) &&
        s.defs.get(plan.fn) === 'fn' &&
        keys.length === 1 &&
        keys[0] === plan.name &&
        r.add?.[plan.name] <= plan.max &&
        !r.after &&
        !r.receiver &&
        !r.styles &&
        r.intent === 'item',
      '道具上限与原游戏不匹配',
    )
    return raiseLimit(js, plan, s.pos)
  }
  const paths = [...keys, ...(r.after || [])]
  const metadata = r.site !== undefined ? { instances: true } : undefined
  const options = scopes(js, metadata).filter(
    (s, i) =>
      (r.site === undefined || i === r.site) &&
      paths.every((k) => (r.receiver && k.startsWith('hpActor.')) || s.defs.has(k.split('.')[0])) &&
      change.every((k) => k.includes('.') || ['let', 'var'].includes(s.defs.get(k))) &&
      (r.after || []).every((k) => k.includes('.') || s.defs.get(k) === 'fn'),
  )
  assert(
    options.length === 1,
    options.length
      ? '奖励字段命中多处作用域，请提供更多 watch 字段消歧'
      : '无法找到同一作用域的可变字段或同步方法，请检查 incentives scan。不可修改常量',
  )
  const displays = []
  if (r.trigger?.startsWith('scene:')) {
    assert(metadata?.ast && r.receiver && r.traceDebit, '场景条件仅适用于实例消费')
    walk(metadata.ast, (n) => {
      if (n.type !== 'CallExpression' || !['text', 'setText'].includes(n.callee?.property?.name)) return
      const t = n.arguments[n.callee.property.name === 'text' ? 2 : 0]
      if (t?.type !== 'TemplateLiteral' || t.expressions.length !== 1) return
      const v = t.expressions[0]
      if (
        v.type !== 'MemberExpression' ||
        v.computed ||
        v.object.type !== 'ThisExpression' ||
        'hpActor.' + v.property.name !== change[0]
      )
        return
      const [a, b] = t.quasis.map((q) => q.value.cooked)
      if (
        a &&
        typeof b === 'string' &&
        a.length + b.length < 63 &&
        /^(?:coins?|wallet|gold|credits?|金币|余额)\s*[:：]?\s*$/i.test(a) &&
        !/[\d\w]/.test(b) &&
        displays.length < 16
      )
        displays.push([a, b])
    })
  }
  const { block } = options[0]
  let pos = options[0].pos
  if (r.recovery) {
    const m = catalog(js).find((m) => m.site === r.site)
    const key = change.find((k) => r.when[k] === 0 && r.set[k] === 1)
    const edits = [],
      statements = new Set()
    walk(metadata.ast, (node) => {
      if (node.type === 'ExpressionStatement')
        statements.add(node.expression.start + ':' + node.expression.end)
    })
    const hits = m?.debits.filter((a) => a.key === key) || []
    assert(
      hits.length > 0 && hits.length <= 32 && /(?:^|\.)(?:lives|life|hearts?|hp|health)$/i.test(key),
      '生命扣减不明确',
    )
    for (const op of hits) {
      assert(
        statements.has(op.start + ':' + op.end) && /^(?:this\.)?[\w.]+\s*(?:--|-=\s*1)$/.test(op.code),
        '保护期只支持独立扣减一格生命',
      )
      const endGuard = r.recovery === 'scene' ? op.code.replace(/\s*(?:--|-=\s*1)$/, '') + '===0||' : ''
      edits.push([op.start, endGuard + '__hp.recovering()||('], [op.end, ')'])
    }
    if (r.recovery === 'scene') {
      assert(m.overlay && r.receiver, '无法确认原场景的结算图层')
      const body = m.overlay
      assert(!js.slice(body.start, body.end).includes('__hpEndFrame'), '结算标识冲突')
      edits.push(
        [body.start + 1, ';const __hpEndFrame=__hp.endBefore(this);\n'],
        [body.end - 1, ';__hp.endAfter(this,__hpEndFrame);\n'],
      )
    }
    const original = pos
    for (const [at, insert] of edits.sort((a, b) => b[0] - a[0])) {
      js = js.slice(0, at) + insert + js.slice(at)
      if (at <= original) pos += insert.length
    }
  }
  if (r.traceDebit) {
    const m = catalog(js).find((m) => m.site === r.site)
    const nodes = m?.debits.filter((x) => x.key === change[0]) || []
    assert(nodes.length && nodes.length <= 160, '无法追踪原游戏扣减')
    let end = js.length
    for (const op of nodes.sort((a, b) => b.start - a.start)) {
      assert((op.start >= pos || op.end <= pos) && op.end <= end, '扣减表达式存在歧义')
      js = js.slice(0, op.start) + '__hp.debited(' + js.slice(op.start, op.end) + ')' + js.slice(op.end)
      if (op.end <= pos) pos += '__hp.debited()'.length
      end = op.start
    }
  }
  if (r.receiver) assert(block.type === 'BlockStatement', '场景必须在实例方法中绑定')
  // Only identifiers accepted above are emitted. Values, labels and conditions remain data.
  const access = keys.map(
    (k) =>
      JSON.stringify(k) +
      ':[()=>' +
      k +
      (change.includes(k) ? ',(__hpValue)=>{' + k + '=__hpValue}' : '') +
      ']',
  )
  const calls = (r.after || []).map((k) => '()=>' + k + '()')
  if (r.trigger && r.receiver && !r.trigger.startsWith('scene:')) {
    // The shop renderer may live in a different lexical closure than the wallet.
    // Register a single synchronous UI renderer, never an arbitrary callback.
    const matches = []
    for (const s of scopes(js, { instances: true }))
      for (const st of s.block.body) {
        if (st.type !== 'VariableDeclaration') continue
        for (const d of st.declarations) {
          const name = d.id?.name,
            n = d.init
          if (
            !/^(?:render|refresh|update)(?:shop|store)(?:grid|buttons|items|list|ui)$/i.test(name) ||
            !n?.type?.includes('Function') ||
            n.params.length ||
            n.async ||
            n.generator
          )
            continue
          const b = js.slice(n.body.start, n.body.end)
          if (
            !/createElement|textContent|innerHTML/.test(b) ||
            /\b(?:fetch|send|request|purchase|location|XMLHttpRequest|eval|setInterval|open)\s*\(/.test(b)
          )
            continue
          matches.push({ at: s.pos, name })
        }
      }
    if (matches.length === 1) {
      const { at, name } = matches[0],
        hook = ';__hp.shopView(()=>' + name + '());\n'
      js = js.slice(0, at) + hook + js.slice(at)
      if (at <= pos) pos += hook.length
    }
  }
  return (
    js.slice(0, pos) +
    '\n;' +
    (r.receiver ? 'const hpActor=this;' : '') +
    '__hp.hookGame({' +
    access.join(',') +
    '},[' +
    calls.join(',') +
    (r.receiver
      ? '],()=>!hpActor.sys?.isActive || hpActor.sys.isActive(),hpActor,' + JSON.stringify(displays) + ');\n'
      : ']);\n') +
    js.slice(pos)
  )
}
export async function source(p) {
  const { scripts } = await import('./convert.mjs')
  const files = collectFiles(p.src),
    warnings = []
  const transforms = normalize(files, 'wechat', warnings, p.cfg.assetRoots)
  return scripts(files, warnings, transforms)
}
export async function incentives(p, db, cmd, file, opts) {
  assert(p.cfg.portable && !p.cfg.canvas && !p.cfg.canvasRoot, '请使用 convert 创建的原始 H5 游戏')
  if (cmd === 'scan') {
    const src = await source(p)
    const extra = { stores: [], properties: [] }
    const candidates = src.kind === 'creator3' ? [] : inspectFields(src.js, extra)
    return {
      ok: true,
      engine: src.kind || 'web',
      candidates,
      ...extra,
      hint: '候选名和属性仅供识别，核对游戏语义。组件可在 play-mini 的 components 检查。按 docs/incentives.md 配置，运行 incentives bind rule.json',
    }
  }
  if (cmd === 'bind' || cmd === 'clear') {
    const cfg = { ...p.cfg }
    delete cfg.earnStamp
    if (cmd === 'clear') delete cfg.incentive
    else {
      assert(file, '请传入项目内 JSON 文件')
      cfg.incentive = json(local(p.root, file))
      const src = await source(p)
      assert(!cfg.incentive?.component || src.kind === 'creator3', '组件绑定当前仅限 Creator 3')
      instrument(src.js, cfg.incentive)
      const { compile } = await import('./build.mjs')
      for (const c of ['wechat', 'toutiao']) if (cfg.channels[c]) compile({ ...p, cfg }, db, c)
    }
    atomic(path.join(p.root, 'h5port.json'), JSON.stringify(cfg, null, 2) + '\n')
    return {
      ok: true,
      incentive: cfg.incentive || null,
      next: 'incentives test route.json 仅模拟。已导出包未更改，正式使用需核对广告位、开启广告并重新构建',
    }
  }
  assert(cmd === 'test' && file, '用法 incentives scan | bind rule.json | test route.json | clear')
  const rule = p.cfg.incentive
  assert(rule, '请先执行 incentives bind rule.json')
  const { playMini, miniRoute, recordPreview } = await import('./play-mini.mjs')
  const { open, operate } = await import('./store.mjs')
  const targets = p.targets.filter((c) => ['wechat', 'toutiao'].includes(c))
  assert(targets.length && targets.every((c) => !p.cfg.channels[c].project), '仅限自动转换的微信、抖音小游戏')
  const input = miniRoute(typeof file === 'string' ? json(local(p.root, file)) : file)
  delete input.taps
  const at = input.steps.findIndex((s) => s.claim === true)
  assert(at >= 0, '请在路线中添加 {"claim":true}，表示真实点按激励按钮')
  const cfg = structuredClone(p.cfg)
  cfg.lobby = false
  const state = fs.mkdtempSync(path.join(p.state, 'grant-')),
    q = { ...p, targets, cfg, state, fixedBuild: new Map() },
    tmp = open(q)
  const runId = randomUUID()
  const rows = [],
    reports = []
  try {
    for (const c of targets) {
      cfg.channels[c] = { appId: '', adUnitId: 'local-test' }
      operate(tmp, c, { ads: true, multiplier: 1, announcement: '' })
    }
    for (const ad of ['skip', 'error', 'reward']) {
      p.progress?.('小游戏模拟 · ' + { skip: '跳过', error: '广告失败', reward: '重复完播与发奖' }[ad])
      const r =
        ad === 'reward' || ['shop', 'item'].includes(p.exploring?.type)
          ? { ...input, ad }
          : {
              width: input.width,
              height: input.height,
              startup: input.startup,
              steps: input.steps.slice(0, at + 1),
              safe: input.safe,
              dpr: input.dpr,
              ad,
            }
      const trial = await playMini(q, tmp, r)
      for (const t of trial.items) {
        const counts = t.eventCounts || {},
          history = t.incentive?.history || [],
          ev = history.at(-1)
        const good = ad === 'reward'
        const a = t.records?.filter((x) => x.name.startsWith('ad_') || x.name === 'reward_grant') || []
        const ok = !!(
          t.status === 'passed' &&
          counts.ad_request === 1 &&
          counts['ad_' + ad] === 1 &&
          history.length === 1 &&
          ev.ad === ad &&
          ev.granted === good &&
          ev.source === 'simulation' &&
          (counts.reward_grant || 0) === +good &&
          a.length &&
          (!good ||
            (ev.attempt === a[0].attempt && t.api?.completionCallbacks === 2 && t.duplicateBlocked)) &&
          a.every((e) => e.attempt && e.attempt === a[0].attempt)
        )
        const key = 'incentives/' + runId + '/' + t.sha256 + '/'
        for (const prop of ['before', 'claimBefore', 'claimAfter', 'path', 'reopen']) {
          if (!t[prop]) continue
          const dest = path.join(p.state, key, t.channel + '-' + ad + '-' + prop + '.png')
          atomic(dest, fs.readFileSync(local(q.root, t[prop])))
          t[prop] = path.relative(p.root, dest)
        }
        rows.push(t)
        reports.push({
          channel: t.channel,
          ad,
          ok,
          status: t.status,
          sha256: t.sha256,
          error: t.error || (!ok ? '回执、事件或游戏状态不符' : undefined),
          history,
          debits: t.incentive?.debits,
          final: t.incentive?.state,
          protectedNow: t.incentive?.protectedNow,
          events: counts,
          records: t.records,
          tracking: t.tracking,
          labels: t.finalLabels,
          saveMatched: t.saveMatched,
          storageKeys: t.storageKeys,
          before: t.before,
          claimBefore: t.claimBefore,
          claimAfter: t.claimAfter,
          shot: t.path,
          duplicateBlocked: t.duplicateBlocked,
          completionCallbacks: t.api?.completionCallbacks || 0,
          gpu: t.gpu,
          inputs: t.inputs,
          visibleAtStart: t.initial?.incentive?.visible,
          frames: t.frames,
          proof: t.proof,
          ...(p.exploring
            ? {
                initial: { screen: t.initial?.screen },
                visualHints: t.visualHints,
                effectTrace: t.effectTrace,
                grantedView: t.grantedView,
                points: t.textPoints,
                reopen: t.reopen,
                restored: t.restored,
                growth: t.growth,
              }
            : {}),
        })
      }
    }
    const sameBuild = targets.every(
      (c) => new Set(reports.filter((t) => t.channel === c).map((t) => t.sha256)).size === 1,
    )
    return {
      ok: sameBuild && reports.every((t) => t.ok),
      sameBuild,
      runId,
      scope: '仅本机，测试广告副本。字段来自游戏内存或原存档，未验证线上完播和到账。',
      items: reports,
      recorded: opts.record ? recordPreview(p, db, rows) : undefined,
    }
  } finally {
    tmp.close()
    fs.rmSync(state, { recursive: true, force: true })
  }
}
