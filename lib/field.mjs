import { lowerDouyin } from './dy-syntax.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { archive, assert, atomic, hash, home, local, read } from './core.mjs'
import { compile, sdk } from './build.mjs'
import { exportMini, miniHosts } from './convert.mjs'
import { calendar, current } from './store.mjs'
import { parse as parseJS } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'

const scope = '诊断副本的本地日志。宿主自报可被修改，不证明真机、画面正确、玩法通关或平台验收。'
const prefix = 'H5PORT_FIELD '
const sequence = ['boot', 'draw', 'touch', 'hide', 'show', 'resume']

function targets(p, o) {
  const selected = o.to ? o.to.split(',') : p.targets.filter((c) => miniHosts.includes(c))
  assert(
    selected.length &&
      new Set(selected).size === selected.length &&
      selected.every((c) => miniHosts.includes(c) && p.targets.includes(c)),
    '请选择项目内的微信或抖音小游戏渠道',
  )
  return selected
}

// Patch only an in-memory copy. A changed runtime must fail closed at export time.
function instrument(source, identity) {
  function replace(needle, value) {
    assert(source.split(needle).length === 2, '诊断挂钩不兼容，请检查小游戏运行时')
    source = source.replace(needle, () => value)
  }
  replace(
    'const screen = host.createCanvas()',
    "const __hpField = require('./hp-field.js')(host," +
      JSON.stringify(identity) +
      '); host = __hpField.offline; const screen = host.createCanvas()',
  )
  replace("const ctx = screen.getContext('2d')", "const ctx = __hpField.context(screen.getContext('2d'))")
  replace(
    'port.observe(log)',
    "port.observe((name, attempt) => { if (name === 'game_error') __hpField.error(); log(name, attempt) })",
  )
  replace(
    "emit(node, 'pointer' + name, event)",
    "emit(node, 'pointer' + name, event); if (stage === 'end') __hpField.touch()",
  )
  // Virtual keys consume touches before the pointer branch. Cancellation
  // also releases a key, but must not count as a completed touch.
  const keyup = source.match(/emit\(\s*document\s*,\s*['"]keyup['"]\s*,\s*payload\s*\)/)?.[0]
  assert(keyup, '诊断挂钩不兼容，请检查小游戏运行时')
  replace(keyup, keyup + "; if (stage === 'end') __hpField.touch()")
  replace(
    "emit(win, h ? 'blur' : 'focus', {})",
    "emit(win, h ? 'blur' : 'focus', {}); __hpField.visibility(h)",
  )
  replace('stats.frames++', 'stats.frames++; __hpField.frame()')
  return source
}

// Allow (function(global){ ... })(window) only at the top level of the
// generated window wrapper. Every reference must have a known role. A
// shadowed or reassigned parameter, including in a nested scope, fails closed.
function usesHostGlobal(game) {
  if (!/\b(?:global|wx|tt|GameGlobal)\b/i.test(game) && !game.includes('\\u')) return false
  const ast = parseJS(game, { ecmaVersion: 'latest' })
  const call = ast.body[0]?.expression?.right?.body?.body?.[0]?.argument
  const wrapper = call?.callee?.object
  if (call?.callee?.property?.name !== 'call' || wrapper?.params?.[0]?.name !== 'window') return true
  const allowed = new Set()
  for (const stmt of wrapper.body.body) {
    const expr = stmt.expression
    const fn = expr?.callee
    if (
      expr?.type !== 'CallExpression' ||
      expr.arguments.length !== 1 ||
      expr.arguments[0].name !== 'window' ||
      fn.type !== 'FunctionExpression' ||
      fn.id ||
      fn.params.length !== 1 ||
      fn.params[0].name !== 'global'
    )
      continue
    allowed.add(fn.params[0])
    allowed.add(expr.arguments[0])
    walk(fn.body, (n) => {
      if (
        n.type === 'MemberExpression' &&
        !n.computed &&
        n.object.name === 'global' &&
        !/^(?:wx|tt|GameGlobal|global|globalThis|require|process|constructor|__proto__)$/.test(
          n.property.name,
        )
      )
        allowed.add(n.object)
    })
  }
  const alias = allowed.size > 0
  let unsafe = false
  // Class declarations bind in the enclosing block, including nested methods.
  // A minifier can use "tt" for a local class. Never exempt a sibling block.
  const localNames = []
  const localValues = []
  const propertyNames = new Set()
  let fallback = false
  walk(wrapper.body, (n) => {
    if (n.type === 'BlockStatement') {
      for (const stmt of n.body) {
        if (stmt.type === 'ClassDeclaration' && stmt.id.name === 'tt')
          localNames.push({ name: 'tt', block: n })
        // Only simple lexical bindings shadow a host name throughout this
        // block. They do not authorize wx.request(), host.wx or destructuring.
        if (stmt.type === 'VariableDeclaration' && ['let', 'const'].includes(stmt.kind))
          for (const { id } of stmt.declarations)
            if (id.type === 'Identifier' && ['wx', 'tt'].includes(id.name))
              localValues.push({ name: id.name, block: n })
      }
    }
    if (!n.computed && ['wx', 'tt'].includes((n.property || n.key)?.name))
      propertyNames.add(n.property || n.key)
    if (['FunctionExpression', 'FunctionDeclaration', 'ArrowFunctionExpression'].includes(n.type))
      for (const param of n.params)
        if (param.name === 'wx' || param.name === 'tt') localNames.push({ name: param.name, block: n })
    // The generated wrapper passes the offline window as globalThis. Only
    // recognize this exact universal fallback, never a free global reference.
    if (
      n.type === 'ConditionalExpression' &&
      game.slice(n.start, n.end) ===
        'typeof globalThis!="undefined"?globalThis:typeof window!="undefined"?window:typeof global!="undefined"?global:typeof self!="undefined"?self:{}'
    ) {
      fallback = true
      allowed.add(n.alternate.test.left.argument)
      allowed.add(n.alternate.consequent)
      const branch = n.alternate.alternate
      allowed.add(branch.test.left.argument)
      allowed.add(branch.consequent)
    }
  })
  walk(wrapper.body, (n) => {
    if (n.type === 'Identifier' && ['wx', 'tt', 'GameGlobal'].includes(n.name)) {
      const inScope = ({ name, block }) => name === n.name && block.start < n.start && n.end <= block.end
      if (!localNames.some(inScope) && (propertyNames.has(n) || !localValues.some(inScope)))
        unsafe = true
    }
    if (
      n.type === 'MemberExpression' &&
      !n.computed &&
      n.property.name === 'global' &&
      !['global', 'window', 'globalThis', 'self'].includes(n.object.name)
    )
      allowed.add(n.property)
    if (n.type === 'MemberExpression' && n.object.name === 'window') allowed.add(n.object)
    if (
      n.type === 'MemberExpression' &&
      ['wx', 'tt', 'GameGlobal'].includes(n.object.name) &&
      !localNames.some(
        ({ name, block }) =>
          block.type === 'BlockStatement' &&
          name === n.object.name &&
          block.start < n.start &&
          n.end <= block.end,
      )
    )
      unsafe = true
    if (n.type === 'MemberExpression' && !n.computed && n.property.name === 'window') allowed.add(n.property)
    if (fallback && n.type === 'Identifier' && n.name === 'window' && !allowed.has(n)) unsafe = true
    if (
      n.type === 'WithStatement' ||
      (n.type === 'Identifier' &&
        ((alias && (n.name === 'arguments' || (n.name === 'window' && !allowed.has(n)))) ||
          (/^global$/i.test(n.name) && !allowed.has(n))))
    )
      unsafe = true
  })
  return unsafe
}

export function diagnostic(p, db, c) {
  const { original: files, info } = compile(p, db, c, { keepOriginal: true })
  assert(info.conversion && !info.conversion.rooms, '仅支持自动转换的离线单机 H5 小游戏')
  const game = files.get('hp-game.js').toString()
  assert(
    !usesHostGlobal(game) &&
      !/\b(?:create\w*Ad|connectSocket|downloadFile|uploadFile)\s*\(|(?:\.src\s*=|new\s+Audio\s*\()\s*['"`]?\s*(?:https?:)?\/\//i.test(
        game,
      ),
    '检测到原生接口、远端媒体或广告调用，诊断副本仅支持离线游戏',
  )
  const cfg = { ...p.cfg, channels: { [c]: {} } }
  const api = sdk({ ...p, cfg }, c, { ...current(db, c), ads: false }, false, calendar(db, c))
  files.set('hp-bridge.js', api + '\nmodule.exports=port;')
  if (files.delete('hp-sidebar.js')) {
    const entry = files.get('game.js').toString()
    const tail = ",require('./hp-sidebar.js'));"
    assert(entry.trimEnd().endsWith(tail), '无法隔离侧边栏，请检查诊断副本')
    files.set('game.js', entry.trimEnd().slice(0, -tail.length) + ');\n')
  }
  files.set('hp-field.js', read(path.join(home, 'runtime/mini-field.js')))
  const runtime = files.get('hp-runtime.js').toString()
  const base = { schema: 1, channel: c, sourceSha256: info.sha256 }
  // Exclude the digest's own slot. This fingerprint also covers the injected hooks.
  const lower = c === 'toutiao' && !!p.cfg.channels[c].appId
  files.set('hp-runtime.js', instrument(runtime, base))
  if (lower) lowerDouyin(files)
  const identity = { ...base, recipe: hash(archive(files)) }
  files.set('hp-runtime.js', instrument(runtime, identity))
  if (lower) lowerDouyin(files)
  const zip = archive(files)
  return {
    zip,
    info: {
      ...identity,
      sha256: hash(zip),
      bytes: zip.length,
      conversion: { mode: info.conversion.mode },
      diagnosticOnly: true,
      network: false,
      ads: false,
      verified: false,
      appIdConfigured: !!p.cfg.channels[c].appId,
    },
  }
}

export function exportField(p, db, o = {}) {
  const out = o.out || 'field-out'
  const result = exportMini({ ...p, targets: targets(p, o) }, db, out, diagnostic)
  Object.assign(result, {
    scope,
    verified: false,
    next: '只用诊断副本调试。首屏出现后点按游戏，切到后台再返回。将同一次运行的 H5PORT_FIELD 行保存为项目内 field.log，再用 field-read --to 单一渠道 --file field.log。勿发布副本。',
  })
  if (result.items.some((i) => i.status === 'generated'))
    atomic(local(p.root, path.join(out, 'manifest.json')), JSON.stringify(result, null, 2))
  return result
}

function parse(text, info) {
  const lines = text.trim().split(/\r?\n/)
  assert(lines.length <= sequence.length + 1, '请只提供一次运行的诊断行')
  const rows = []
  for (const line of lines) {
    assert(line.startsWith(prefix), '只接受 H5PORT_FIELD 诊断行')
    let row
    try {
      row = JSON.parse(line.slice(prefix.length))
    } catch {
      throw Error('诊断 JSON 损坏')
    }
    assert(
      row?.schema === 1 &&
        row.channel === info.channel &&
        row.sourceSha256 === info.sourceSha256 &&
        row.recipe === info.recipe,
      '渠道、原构建或诊断版本不符，请重新导出并采集',
    )
    const { platform, simulated, phase, frames, draws } = row
    assert(
      Object.keys(row).length === 9 &&
        ['ios', 'android', 'unknown'].includes(platform) &&
        typeof simulated === 'boolean' &&
        typeof phase === 'string' &&
        [frames, draws].every((n) => Number.isSafeInteger(n) && n >= 0),
      '诊断字段不合法或含多余信息',
    )
    const last = rows.at(-1)
    assert(
      !last ||
        (last.phase !== 'error' &&
          last.platform === platform &&
          last.simulated === simulated &&
          last.frames <= frames &&
          last.draws <= draws),
      '诊断来源不一致、计数倒退或异常后拼接',
    )
    assert(phase === 'error' ? !!last : phase === sequence[rows.length], '诊断阶段缺失、重复或乱序')
    if (phase === 'boot') assert(!frames && !draws, '启动时计数应为零')
    if (phase === 'draw') assert(frames && draws, '未观察到首屏绘制')
    if (phase === 'show') assert(last.frames === frames && last.draws === draws, '后台出现可见帧或绘制')
    if (phase === 'resume') assert(frames > last.frames && draws > last.draws, '恢复后帧与主屏绘制均须增加')
    rows.push({ platform, simulated, phase, frames, draws })
  }
  return rows
}

// An exported console log can be filtered in memory without creating a second file.
export function readField(p, db, o = {}, text) {
  const selected = targets(p, o)
  const inMemory = typeof text === 'string'
  assert(selected.length === 1 && (inMemory ? !o.file : o.file), '请指定单一小游戏渠道 --to 和项目内 --file field.log')
  const channel = selected[0]
  const file = inMemory ? null : local(p.root, o.file)
  const stat = file && fs.statSync(file)
  const bytes = inMemory ? Buffer.byteLength(text) : stat.size
  assert((inMemory || stat.isFile()) && bytes > 0 && bytes <= 8192, '需要非空且不超过 8 KiB 的诊断日志')
  const { info } = diagnostic(p, db, channel)
  const base = {
    channel,
    sha256: info.sourceSha256,
    diagnosticSha256: info.sha256,
    recipe: info.recipe,
    verified: false,
    uploaded: false,
    scope,
  }
  let rows
  try {
    rows = parse(inMemory ? text : read(file), info)
  } catch (e) {
    return { ...base, status: 'invalid', ok: false, reason: e.message }
  }
  const last = rows.at(-1)
  const complete = rows[5]?.phase === 'resume'
  const status =
    last.phase === 'error'
      ? 'failed'
      : last.simulated
        ? 'simulation'
        : last.platform === 'unknown'
          ? 'unknown'
          : !complete
            ? 'incomplete'
            : 'review'
  return {
    ...base,
    status,
    ok: status === 'review',
    platform: last.platform,
    complete,
    rows,
    framesAfterShow: complete ? rows[5].frames - rows[4].frames : null,
    drawsAfterShow: complete ? rows[5].draws - rows[4].draws : null,
    next:
      status === 'review'
        ? '人工核对调试来源、实机画面、玩法和前后台行为。'
        : '请检查来源、异常和阶段顺序，在设备上重新采集。模拟器日志不可用于真机验收。',
  }
}
