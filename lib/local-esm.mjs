import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { assert, hash } from './core.mjs'
import { stripOfflineWorker, walk } from './modules.mjs'
import { parse } from './vendor/acorn.mjs'

// A module path uses plain, explicit filenames. Only leading ../ segments
// can ascend, and those can never pop the package root.
function plainFile(name) {
  return (
    /\.m?js$/i.test(name) &&
    name
      .split('/')
      .every(
        (part) => /^[\w-][\w.-]*$/.test(part) && !part.endsWith('.') && part.toLowerCase() !== 'node_modules',
      )
  )
}
function resolve(file, literal) {
  const spec = literal?.value
  assert(
    literal?.type === 'Literal' &&
      typeof spec === 'string' &&
      literal.raw.slice(1, -1) === spec &&
      /^\.{1,2}\//.test(spec),
    'ES 模块仅支持固定的包内相对 JS 路径，请去除变量、转义和外部依赖',
  )
  const base = file.split('/').slice(0, -1)
  let tail = spec
  if (spec.startsWith('./')) tail = spec.slice(2)
  else
    while (tail.startsWith('../')) {
      assert(base.length, 'ES 模块路径越界')
      base.pop()
      tail = tail.slice(3)
    }
  assert(plainFile(tail), 'ES 模块路径不明确，请只用包内相对 JS 文件名')
  return [...base, tail].join('/')
}
function dependencies(file, text, isEntry = false) {
  const links = new Map()
  let ast
  try {
    ast = parse(text, { ecmaVersion: 'latest', sourceType: 'module' })
  } catch (e) {
    throw Error('无法编译 ES 模块 ' + file + ' ' + e.message.slice(0, 120))
  }
  walk(ast, (n) => {
    if (
      ['ImportExpression', 'ImportDeclaration', 'ExportAllDeclaration', 'ExportNamedDeclaration'].includes(
        n.type,
      ) &&
      n.source
    ) {
      assert(!n.options && !n.attributes?.length, 'ES 模块暂不支持导入属性')
      links.set(n.source.value, resolve(file, n.source))
    }
  })
  // Already-bundled module scripts still go through the existing engine
  // transforms, even when their comments or strings contain "import".
  if (isEntry && !links.size) return links
  walk(ast, (n) => {
    assert(n.type !== 'MetaProperty' || n.meta.name !== 'import', 'ES 模块暂不支持 import.meta')
    if (n.type !== 'CallExpression' && n.type !== 'NewExpression') return
    const fn = n.callee
    const name =
      fn.type === 'MemberExpression' ? (fn.computed ? fn.property.value : fn.property.name) : fn.name
    assert(
      !['require', 'eval', 'Function', 'Worker', 'SharedWorker', 'WebSocket', 'importScripts'].includes(name),
      'ES 模块含动态代码、运行时依赖或联网接口 ' + file,
    )
    if (name === 'fetch')
      assert(!/^(?:[a-z]+:|\/\/)/i.test(n.arguments[0]?.value || ''), 'ES 模块含外部联网请求')
    if (name === 'createElement') assert(n.arguments[0]?.value !== 'script', 'ES 模块含动态脚本')
  })
  return links
}

export function localModules(name, raw, content, files, entry, transforms, warnings) {
  if (!/\b(?:import|export)\b/.test(content)) return content
  content = stripOfflineWorker(content, transforms)
  const first = dependencies(name, content, true)
  if (!first.size) return content
  assert(plainFile(name) && raw.replace(/^\.\//, '') === name, 'ES 模块入口需要明确的包内 JS 路径')
  const graph = new Map([[name, null]])
  // Use source order for reproducible input hashes, even for cyclic imports.
  for (const file of graph.keys()) {
    assert(files.has(file), '缺少包内 ES 模块 ' + file)
    const text = file === name ? content : files.get(file).toString()
    const links = file === name ? first : dependencies(file, text)
    graph.set(file, { text, links: [...links] })
    for (const dep of links.values()) if (!graph.has(dep)) graph.set(dep, null)
  }
  const proc = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--bundle'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
    input: JSON.stringify([...graph]),
    encoding: 'utf8',
    timeout: 20000,
    maxBuffer: 240 * 1024 ** 2,
  })
  assert(
    proc.status === 0 && proc.stdout,
    '本地 ES 模块编译失败 ' + (proc.stderr || proc.error?.message || '').slice(0, 300),
  )
  for (const [file, { text }] of graph) if (file !== name) entry.push({ file, sha256: hash(text) })
  transforms.push({ action: 'bundle-local-esm', files: graph.size })
  if (/requestPointerLock/.test(proc.stdout))
    warnings.push('检测到鼠标指针锁定。请另行适配键盘移动、触控转向和操作按钮')
  return proc.stdout
}

// esbuild plugins are asynchronous. Use a separate Node process for the sync
// CLI, passing only the validated graph. Never fall through to filesystem
// resolution, package lookup or project configuration for game dependencies.
async function bundle() {
  const { readFileSync } = await import('node:fs')
  const { build } = await import('esbuild')
  const graph = new Map(JSON.parse(readFileSync(0, 'utf8')))
  for (const row of graph.values()) row.links = new Map(row.links)
  const result = await build({
    entryPoints: [graph.keys().next().value],
    write: false,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    minifyWhitespace: true,
    logLevel: 'silent',
    treeShaking: false,
    ignoreAnnotations: true,
    tsconfigRaw: {},
    plugins: [
      {
        name: 'package-only',
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, (args) => {
            const file =
              args.kind === 'entry-point' ? args.path : graph.get(args.importer)?.links.get(args.path)
            assert(graph.has(file), '未声明的 ES 模块')
            return { path: file, namespace: 'local' }
          })
          builder.onLoad({ filter: /.*/ }, (args) => {
            assert(args.namespace === 'local' && graph.has(args.path), '仅允许载入已验证的包内脚本')
            return { contents: graph.get(args.path).text, loader: 'js' }
          })
        },
      },
    ],
  })
  assert(result.outputFiles.length === 1, 'ES 模块未能合并为单一脚本')
  process.stdout.write(result.outputFiles[0].text)
}
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--bundle')
  bundle().catch((e) => {
    process.stderr.write(e.message)
    process.exitCode = 1
  })
