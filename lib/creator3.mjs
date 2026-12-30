import path from 'node:path'
import { hash, assert } from './core.mjs'
import { parse } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'

// The Web template assumes SystemJS can download scripts at run time. Use
// explicit, file-scoped functions instead. Only the engine has JIT rewrites.
function staticEngine(source) {
  return source
    .replace("tryDefineGlobal('CC_SUPPORT_JIT', true)", "tryDefineGlobal('CC_SUPPORT_JIT', false)")
    .replace(
      /return Function\('target', [^\n]{1,220}funcName[^\n]{1,200}\);/,
      'return function(target){try{target[funcName]()}catch(e){legacyCC._throw(e)}};',
    )
    .replace("return Function('o', func);", 'return function(obj){Object.assign(obj,propsToReset)};')
    .replace(
      /var supportWasm = function \(\) \{[^]{1,850}?typeof WebAssembly[^]{1,600}?\}\(\);/,
      'var supportWasm = false;',
    )
    .replace(
      'return WebAssembly.instantiate(arrayBuffer, importObject);',
      'return __lightfold.creator3.unsupported();',
    )
    .replace(
      "return Function('s', 'o', 'd', 'k', sources.join(''));",
      'return __lightfold.creator3.deserialize(klass,attrs,DELIMITER,CCClass);',
    )
    .replace(
      "useDt ? Function('it', 'dt', body) : Function('it', body)",
      '__lightfold.cocos.batch(code,useDt,ensureFlag)',
    )
    .replace("Function('c', 'dt', code)", '__lightfold.cocos.invoke(code,useDt,ensureFlag)')
    .replace("Function('O', 'F', code)(this.objs, this.funcs)", '__lightfold.creator3.unsupported()')
    .replace('Function("return " + clsName)()', 'void 0')
    .replace(
      'this._createFunction = compile(this.data);',
      'this._createFunction = __lightfold.creator3.prefab(this.data, doInstantiate);',
    )
    .replace(
      /setValue: Function\('value', "this\.target[^\n]+lastPropertyKey[^\n]*\),\s*getValue: Function\("return this\.target[^\n]+lastPropertyKey[^\n]*\)/,
      'setValue:function(value){this.target[lastPropertyKey]=value}, getValue:function(){return this.target[lastPropertyKey]}',
    )
    .replace('game.onPostInfrastructureInitDelegate.add(waitForSpineWasmInstantiation);', '')
    .replace('win.eval(str);', '__lightfold.creator3.unsupported();')
}

const scriptMap = /^src\/import-map(?:\.[\da-f]+)?\.json$/i
const settingsFile = /^src\/settings(?:\.[\da-f]+)?\.json$/i
const loader = /^src\/system\.bundle(?:\.[\da-f]+)?\.js$/i
const polyfill = /^src\/polyfills\.bundle(?:\.[\da-f]+)?\.js$/i

// The same conditions gate creator3Scripts below. This file is discarded in
// its entirety and replaced by the local registry; never expand or emit it.
export function creator3Loader(file, files) {
  if (!loader.test(file)) return false
  const keys = [...files.keys()]
  return keys.some((k) => scriptMap.test(k)) && keys.some((k) => k.startsWith('cocos-js/'))
}

// Creator 3.4 puts its Promise loader in index.js, 3.8 in the engine.
// The engine's bundle downloader uses callbacks. Map both directly to the
// precompiled registry. Unknown loaders remain subject to checkOfflineScripts.
function registryLoaders(text, engine) {
  if (!/\.createElement\(['"]script['"]\)/.test(text)) return text
  const changes = []
  walk(parse(text, { ecmaVersion: 'latest' }), (n) => {
    if (n.type !== 'FunctionDeclaration' || n.async || n.generator || n.body.end - n.body.start > 2200) return
    const body = text.slice(n.body.start, n.body.end)
    const promise =
      n.params.length === 1 &&
      /^loadJs(?:List)?File$/.test(n.id.name) &&
      /new Promise\(/.test(body) &&
      body.includes('windowErrorListener') &&
      body.includes('document.head.appendChild(script)')
    const callback =
      engine &&
      n.params.length === 3 &&
      body.includes('.scriptAsyncLoading') &&
      body.includes('.body.appendChild(') &&
      body.includes('4928,')
    if ((!promise && !callback) || !n.params.every((v) => v.type === 'Identifier')) return
    const tags = body.match(/\.createElement\(['"]script['"]\)/g)
    const source = body.match(/\.src\s*=\s*([\w$]+)(?:\.replace\('#', '%23'\))?\s*[,;]/)
    const [url, , done] = n.params.map((v) => v.name)
    if (
      tags?.length !== 1 ||
      body.match(/\.src\s*=/g)?.length !== 1 ||
      source?.[1] !== url ||
      /https?:|['"]\/\/|\bfetch\s*\(|document\.write/.test(body)
    )
      return
    let run =
      'Promise.resolve().then(function(){System.script(' +
      url +
      '.replace(/^(?:game:\\/\\/local\\/|\\.\\/)/,"").split(/[?#]/)[0])})'
    if (callback) run += '.then(function(){' + done + '&&' + done + '(null)},' + done + ')'
    changes.push([n.body.start, n.body.end, '{return ' + run + '}'])
    return false
  })
  for (const [start, end, body] of changes.reverse()) text = text.slice(0, start) + body + text.slice(end)
  return text
}

// Earlier 3.x release builds inline the same engine helpers. Match the
// corresponding minified signatures, never identifiers in a user's modules.
function staticRelease(source) {
  return (
    source
      .replace(/\bnew function\(\)\{/g, 'new function StaticConstructor(){')
      .replace('.CC_SUPPORT_JIT=!0', '.CC_SUPPORT_JIT=!1')
      .replace(
        /tryCatchFunctor_EDITOR:function\(t\)\{return Function\("target",[^]{1,120}?\)\}/,
        'tryCatchFunctor_EDITOR:function(t){return function(obj){try{obj[t]()}catch(err){window.cc._throw(err)}}}',
      )
      .replace('return Function("o",u)}(this,t)', 'return function(obj){Object.assign(obj,o)}}(this,t)')
      .replace(
        'Function("s","o","d","k",r.join(""))}(0,i)',
        '__lightfold.creator3.deserialize(e,i,window.cc.Class.Attr.DELIMETER,window.cc.Class)}(0,i)',
      )
      .replace('Function("O","F",n)(this.objs,this.funcs)', '__lightfold.creator3.unsupported()')
      .replace('Function("return "+i)()', 'void 0')
      .replace(
        /this\._createFunction=\(e=\(t=this\.data\)instanceof \w+\._BaseNode&&t,new \w+\(t,e\)\.result\)/,
        'this._createFunction=__lightfold.creator3.prefab(this.data,window.cc.instantiate._clone)',
      )
      .replace('e?Function("it","dt",n):Function("it",n)', '__lightfold.cocos.batch(t,e,i)')
      .replace('Function("c","dt",t),r,i)', '__lightfold.cocos.invoke(t,e,i),r,i)')
      .replace(
        'e.import("virtual:///prerequisite-imports/"',
        'e["import"]("virtual:///prerequisite-imports/"',
      )
      // These two calls evaluate animation blend trees, not JavaScript.
      .replace('this.eval(this._weights,this._inputs)', 'this.evaluateBlend(this._weights,this._inputs)')
      .replace('if(!u[d].eval()){p=!1;break}', 'if(!u[d].evaluateBlend()){p=!1;break}')
      .replace(/\.eval=function\(/g, '.evaluateBlend=function(')
  )
}

function localModule(source, file, files) {
  assert(
    typeof source === 'string' && /^\.\.?\//.test(source) && !/[:%\\?#\x00-\x1f]/.test(source),
    'Creator 3 模块必须来自包内',
  )
  const key = path.posix.join(path.posix.dirname(file), source)
  assert(!key.startsWith('../') && files.has(key) && key.endsWith('.js'), '缺少 Creator 3 本地模块 ' + key)
  return key
}

export function creator3Scripts(files, entry, transforms, warnings) {
  const html =
    files
      .get('index.html')
      ?.toString()
      .replace(/<!--[\s\S]*?-->/g, '') || ''
  const keys = [...files.keys()]
  const map = keys.find((k) => scriptMap.test(k))
  if (!map || !keys.some((k) => k.startsWith('cocos-js/'))) return null
  const settings = keys.find((k) => settingsFile.test(k))
  assert(settings, '缺少 Creator 3 settings.json')
  const config = JSON.parse(files.get(settings))
  const version = config.CocosEngine
  assert(
    /^3\.\d+\.\d+$/.test(version) &&
      /^web-(desktop|mobile)$/.test(config.engine?.platform ?? config.platform),
    '仅支持 Creator 3 网页导出',
  )
  const assets = config.assets ?? config
  assert(
    !assets.server && !assets.remoteBundles?.length && !assets.subpackages?.length,
    'Creator 3 资源必须随包提供',
  )
  assert(
    !keys.some((k) =>
      /(?:^|\/)(?:game\.json|project\.config\.json|(?:weapp|swan-game|tt-game|web)-adapter\.js)$/i.test(k),
    ),
    '不支持已适配宿主的 Creator 3 包',
  )
  const { imports, scopes } = JSON.parse(files.get(map))
  assert(imports?.cc && !scopes, '需要 Creator 3 本地 cc 导入映射')
  const mapping = Object.entries(imports).map(([name, src]) => [name, localModule(src, map, files)])
  const main = [],
    registry = []
  let seenMap = false,
    engine = false
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const src = attrs
      .match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1]
      .replace(/^\.\//, '')
      .split(/[?#]/)[0]
    if (/\btype\s*=\s*["'](?:systemjs-importmap|importmap)["']/i.test(attrs)) {
      assert(src === map && !seenMap, '需要唯一的 Creator 3 本地 import-map.json')
      seenMap = true
    } else if (src) {
      assert(files.has(src), '缺少 Creator 3 脚本 ' + src)
      if (!loader.test(src)) main.push('System.script(' + JSON.stringify(src) + ')')
    } else if (!/application\/(?:ld\+)?json/i.test(attrs)) main.push(body)
  }
  assert(
    seenMap && entry.some((x) => loader.test(x.file)) && /\bSystem\.import\s*\(/.test(main.join('\n')),
    '无法识别 Creator 3 SystemJS 入口',
  )
  // Creator includes optional Spine payloads even for projects with no
  // skeletons. Only remove this optional subsystem in the build copy.
  const optional = keys.filter((k) => /^cocos-js\/(?:assets\/)?spine[.-].+\.(?:wasm|js|bin)$/.test(k))
  if (optional.length) {
    for (const [file, buf] of files)
      if (/^assets\/(?!internal\/).*\.(?:js|json)$/.test(file))
        assert(
          !/\bsp\.(?:Skeleton|Animation|TrackEntry)|\bspine\b/i.test(buf.toString()),
          'Creator 3 暂不支持使用 Spine 的游戏',
        )
    for (const file of optional) files.delete(file)
    transforms.push({ action: 'creator3-omit-unused-spine', files: optional.length })
    warnings.push('已略过引擎自带的可选 Spine 组件。含骨骼、WASM 或运行时插件的项目请用引擎导出')
  }
  const seen = new Set(entry.map((x) => x.file))
  for (const [file, buf] of files) {
    assert(!/\.wasm$/i.test(file), 'Creator 3 暂不支持 WASM ' + file)
    if (!/\.m?js$/i.test(file) || loader.test(file)) continue
    let text = buf.toString()
    if (polyfill.test(file))
      text = text
        .replace('Function("return this")()', 'window')
        .replace('Function("r","regeneratorRuntime = r")(r)', 'window.regeneratorRuntime=r')
    const isEngine =
      /^cocos-js\/(?:_virtual_cc-[\w-]+|cc)(?:\.[\da-f]+)?\.js$/.test(file) &&
      text.includes('.ENGINE_VERSION') &&
      text.includes(version)
    if (isEngine) {
      engine = true
      text = text.includes('legacyCC.ENGINE_VERSION') ? staticEngine(text) : staticRelease(text)
    }
    text = text.replace(/\b(module|System|_context)\.import\s*\(/g, "$1['import'](")
    assert(!/\b(?:Function|eval)\s*\(/.test(text), 'Creator 3 脚本含未识别的动态编译 ' + file)
    if (isEngine || /^index(?:\.[\da-f]+)?\.js$/.test(file)) text = registryLoaders(text, isEngine)
    registry.push('[' + JSON.stringify(file) + ',function(System){\n' + text + '\n}]')
    if (!seen.has(file)) entry.push({ file, sha256: hash(buf) })
  }
  assert(engine, '无法识别 Creator 3 引擎版本')
  transforms.push({ action: 'creator3-static-runtime', version, files: registry.length })
  const start = main.join('\n;\n').replace(/\bSystem\.import\s*\(/g, "System['import'](")
  assert(!/\b(?:Function|eval)\s*\(/.test(start), 'Creator 3 入口含动态编译')
  return {
    kind: 'creator3',
    js:
      'var global=window,wx,tt,cc,regeneratorRuntime;\nvar System=window.System=__lightfold.creator3.install([' +
      registry.join(',\n') +
      '],' +
      JSON.stringify(mapping) +
      ',function(){cc=window.cc});\n' +
      start,
  }
}
