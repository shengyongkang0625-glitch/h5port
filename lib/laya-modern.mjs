import { hash } from './core.mjs'

const bootstrap =
  /^\s*function\s+loadLib\s*\(\s*url\s*\)\s*\{\s*var\s+script\s*=\s*document\.createElement\(\s*['"]script['"]\s*\)\s*;\s*script\.async\s*=\s*false\s*;\s*script\.src\s*=\s*url\s*;\s*document\.body\.appendChild\(script\)\s*;?\s*\}/
export function collectLayaScripts(js, files, entry, transforms) {
  if (!bootstrap.test(js) || !/\blaya\.core(?:\.min)?\.js/i.test(js)) return js
  // Accept only the IDE's ordered, literal list. Never execute the manifest.
  let rest = js.replace(bootstrap, '')
  const out = [],
    scripts = new Set()
  while (rest.length) {
    const space = /^(?:[\s,;]+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)/.exec(rest)
    const orient = /^window\.screenOrientation\s*=\s*["'][a-z_]+["']/i.exec(rest)
    const load = /^loadLib\s*\(\s*(["'])(?:\.\/)?([\w.\-/]+\.js)\1\s*\)/.exec(rest)
    const token = space || orient || load
    if (!token) throw Error('LayaAir 入口仅支持静态 loadLib 清单')
    rest = rest.slice(token[0].length)
    if (orient) out.push(orient[0])
    if (!load) continue
    const file = load[2]
    if (file.split('/').some((p) => !p || p.startsWith('.')) || !files.has(file) || scripts.has(file))
      throw Error('LayaAir 脚本缺失、重复或路径非法 ' + file)
    if (/(?:mini|adapter)\.js$/i.test(file)) throw Error('请提供 LayaAir 网页导出')
    scripts.add(file)
    const code = files.get(file).toString()
    entry.push({ file, sha256: hash(code) })
    out.push(code)
  }
  transforms.push({ action: 'laya-load-lib', files: scripts.size })
  return out.join('\n;\n')
}

// Only edit the Laya core script. The compiler checks all remaining scripts
// for unsupported constructs after these exact helper substitutions.
export function adaptModernLaya(js, transforms, warnings) {
  const parts = js.split('\n;\n')
  const index = parts.findIndex(
    (s) =>
      /window\.Laya\s*=\s*\(?function\s*\(/.test(s) && /\.WorkerLoader\s*=/.test(s) && /\.init\s*=/.test(s),
  )
  if (index < 0) return js
  let core = parts[index]
  const version = /\.version\s*=\s*["']([23]\.\d+\.[\w.\-]+)["']/.exec(core)?.[1]
  if (!version) return js
  const counts = {}
  function patch(name, re, repl) {
    core = core.replace(re, (...m) => {
      counts[name] = (counts[name] || 0) + 1
      return typeof repl === 'function' ? repl(...m) : repl
    })
  }
  patch(
    'url',
    /([\w$]+)\.rootPath\s*=\s*\1\._basePath\s*=\s*[\w$]+\._getUrlPath\(\)/,
    (_, v) => v + '.rootPath=' + v + '._basePath=""',
  )
  patch('memory', /void 0!==window\.WebAssembly\?window\.WebAssembly\.Memory:null/g, 'null')
  patch(
    'worker',
    /new Worker\(\s*(?:[\w$]+\.workerLoaderLib\s*\|\|\s*)?[\w$]+\.workerPath\s*\)/g,
    '(function(){throw Error("LayaAir Worker unavailable")})()',
  )
  patch(
    'definition',
    /static changeDefinition\((\w+),\s*(\w+)\)\s*\{\s*window\.Laya\[\1\]\s*=\s*\2;\s*var (\w+)\s*=\s*\1\s*\+\s*["']=classObj["'];\s*window(?:\.eval|\[["']eval["']\])\(\3\);?\s*\}/g,
    'static changeDefinition(){throw Error("LayaAir dynamic classes unavailable")}',
  )
  patch(
    'script',
    /static _runScript\((\w+)\)\s*\{\s*return [\w$]+\.window\[[\w$]+\._evcode\]\(\1\);?\s*\}/g,
    'static _runScript(){throw Error("LayaAir dynamic scripts unavailable")}',
  )
  const config = /window\.Config\s*=/.test(core) ? ',Config=window.Config' : ''
  parts[index] = core + '\n;__lightfold.layaCanvas=true;var Worker,Laya=window.Laya' + config + ';'
  const d3 = parts.findIndex((s, i) => i > index && /window\.Laya3D\s*=/.test(s) && /\.ILaya3D\s*=/.test(s))
  if (d3 !== -1) {
    parts[d3] += '\n;var Laya3D=window.Laya3D,Config3D=window.Config3D;'
    counts.namespace3D = 1
  }
  transforms.push({ action: 'laya-modern-webgl', version, counts })
  warnings.push(
    'LayaAir ' +
      version +
      ' 实验性 WebGL 转换，仅加载本地资源。Worker、WASM 和动态脚本不支持，需另验真机。',
  )
  return parts.join('\n;\n')
}
