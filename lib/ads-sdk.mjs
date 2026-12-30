import { sdkImports, sdkNames } from './compat.mjs'
import { parse } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'
import { gameSource } from './references.mjs'

const unwrap = (n) => (n?.type === 'ChainExpression' ? n.expression : n)
const member = (n) =>
  n?.type === 'MemberExpression' ? (n.computed ? n.property.value : n.property.name) : undefined

// Only report calls on the SDK or a direct alias. Source hints never produce
// reward evidence, and no user code, identifiers or arguments leave this scan.
function inspect(js, result, canvasEntry, project) {
  const tree = parse(js, {
    ecmaVersion: 'latest',
    allowAwaitOutsideFunction: true,
    allowReturnOutsideFunction: true,
    allowImportExportEverywhere: true,
  })
  function scope(root, outer) {
    const aliases = new Set(outer)
    for (const param of root.params || []) aliases.delete(param.name)
    if (canvasEntry && root.type === 'FunctionDeclaration' && root.id?.name === 'startGame' &&
        root.params[1]?.type === 'Identifier') aliases.add(root.params[1].name)
    const sdk = (n) =>
      (n?.type === 'Identifier' && aliases.has(n.name)) ||
      (project && n?.type === 'CallExpression' && n.callee.name === 'require' &&
        sdkImports.includes(n.arguments[0]?.value)) ||
      (n?.type === 'LogicalExpression' && ['||', '??'].includes(n.operator) && sdk(unwrap(n.left))) ||
      (sdkNames.includes(member(n)) && ['window', 'globalThis', 'self'].includes(n.object.name))
    walk(root, (n) => {
      if (n !== root && (n.type === 'BlockStatement' || n.params)) {
        scope(n, aliases)
        return false
      }
      if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier') {
        if (sdk(unwrap(n.init))) aliases.add(n.id.name)
        else aliases.delete(n.id.name)
      }
      if (n.type !== 'CallExpression' || !sdk(unwrap(n.callee.object))) return
      if (member(n.callee) === 'rewarded') result.playbackDetected = true
      const callback = unwrap(n.arguments[2])
      if (
        member(n.callee) === 'reward' &&
        ['ArrowFunctionExpression', 'FunctionExpression', 'Identifier', 'MemberExpression'].includes(callback?.type) &&
        callback.name !== 'undefined'
      )
        result.callbackDetected = true
    })
  }
  scope(tree, sdkNames)
}

export function sdkReadiness(files, { canvas, project } = {}) {
  const result = {
    source: 'static',
    callbackDetected: false,
    playbackDetected: false,
    partial: false,
    autoVerification: null,
  }
  for (const [name, data] of files) {
    if (!/\.(?:html?|m?js)$/i.test(name) || !data.includes('reward')) continue
    const canvasEntry = name === canvas && !project
    if (!canvasEntry && !sdkNames.some((x) => data.includes(x)) && !(project && sdkImports.some((x) => data.includes(x)))) continue
    try {
      const js = gameSource([[name, data]])
      // Avoid materializing an unbounded AST for a large minified bundle.
      if (js.length > 8 * 1024 ** 2) result.partial = true
      else inspect(js, result, canvasEntry, project)
    } catch {
      result.partial = true
    }
  }
  if (result.callbackDetected || result.playbackDetected) {
    result.autoVerification = 'unsupported'
    const method = result.callbackDetected ? 'Lightfold.reward 发奖回调' : 'Lightfold.rewarded 播放调用'
    result.message = '源码中发现 ' + method + '。静态检查不能证明完播或发奖。'
  } else if (result.partial) result.message = '部分脚本无法静态分析，请检查游戏内的激励接入。'
  return result
}
