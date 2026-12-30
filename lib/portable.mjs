import { configFile, legacyModule, usesLegacyModule } from './compat.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { channels, collectFiles, assert, atomic, local, hash } from './core.mjs'
import { gameSource } from './references.mjs'
import { readBundle } from './import.mjs'

const rootPattern =
  /(\b(?:assetPrefix|assets?Path|assets?Root|resourceRoot|publicPath|texturePath|baseUrl|resourcePath|assets?Url|assets?BaseURL)["']?\s*[:=]\s*)(["'])(\/(?:[\w.-]+\/)+)\2/gi
function suggestions(files) {
  const result = new Map()
  const dirs = new Set()
  for (const file of files.keys()) {
    const parts = file.split('/')
    for (let n = 1; n < parts.length; n++) dirs.add(parts.slice(0, n).join('/') + '/')
  }
  for (const [file, body] of files) {
    if (!/\.m?js$/i.test(file)) continue
    for (const m of body.toString().matchAll(rootPattern)) {
      const from = m[3],
        parts = from.slice(1, -1).split('/')
      if (parts.some((v) => v === '.' || v === '..')) continue
      while (parts.length) {
        const key = parts.join('/') + '/'
        if (dirs.has(key)) {
          const item = result.get(from) || { from, to: './' + key, files: [] }
          if (!item.files.includes(file)) item.files.push(file)
          result.set(from, item)
          break
        }
        parts.shift()
      }
    }
  }
  return [...result.values()]
}
// Only new, self-contained imports can opt in. Do not remap API base URLs,
// ambiguous directories, or scripts protected by an integrity attribute.
export function mediaRoots(files) {
  const items = suggestions(files)
  if (!items.length) return {}
  const excluded = new Set()
  const mediaDirs = new Set()
  for (const [key, body] of files) {
    if (/\.html?$/i.test(key) && /\sintegrity\s*=/i.test(body.toString())) return {}
    if (/\.(?:png|jpe?g|gif|webp|avif|svg|mp3|ogg|wav|webm)$/i.test(key)) {
      const parts = key.split('/')
      for (let i = 1; i < parts.length; i++) mediaDirs.add(parts.slice(0, i).join('/') + '/')
    }
    if (!/\.m?js$/i.test(key)) continue
    for (const m of body.toString().matchAll(rootPattern)) {
      if (!/^(?:assets?|texture|resource)/i.test(m[1])) excluded.add(m[3])
    }
  }
  const counts = new Map()
  for (const row of items) counts.set(row.to, (counts.get(row.to) || 0) + 1)
  const roots = {}
  for (const { from, to } of items) {
    if (excluded.has(from) || counts.get(to) !== 1) continue
    const relative = to.slice(2)
    if (!mediaDirs.has(relative)) continue
    if ([...mediaDirs].some((d) => d.endsWith('/' + relative))) continue
    roots[from] = to
  }
  return roots
}

export function paths(p, mode = 'show') {
  const items = suggestions(collectFiles(p.src))
  assert(['show', 'apply'].includes(mode), '请用 paths show 或 paths apply')
  if (mode === 'apply') {
    assert(p.cfg.portable === true && items.length, '需要兼容工程和可定位的资源目录')
    p.cfg.assetRoots = Object.fromEntries(items.map(({ from, to }) => [from, to]))
    atomic(configFile(p.root), JSON.stringify(p.cfg, null, 2) + '\n')
  }
  return {
    items,
    applied: mode === 'apply',
    next:
      mode === 'apply'
        ? '请重新运行 build 和 smoke，检查真实资源加载。删除 assetRoots 可撤销。'
        : '请核对目标目录用途，确认后用 paths apply 记录映射。',
  }
}
export function scan(p) {
  const files = collectFiles(p.src)
  const page = files.get('index.html')?.toString() || ''
  const code = gameSource(files),
    keys = [...files.keys()].join('\n')
  const signals = []
  for (const [name, pattern] of Object.entries({
    Phaser: /\bPhaser(?:\.Game|\s*v?[0-9]|\.Scene)|Phaser\.|phaser\.io|Phaser v/i,
    'Three.js': /\bTHREE\.|threejs\.org|three\.js|THREE\.REVISION/i,
    PixiJS: /\bPIXI\.|pixijs\.com|pixi\.js|PixiJS/i,
    'Cocos Creator': /cocos2d|cocos-js|cc\.game\.|Cocos Creator/i,
    LayaAir: /Laya\.init|laya\.core|LayaAir/i,
    Egret: /egret\.runEgret|egret\.min\.js/i,
    'Unity WebGL': /createUnityInstance|unityweb|UnityLoader\.instantiate/i,
    Godot: /GodotRuntime|GODOT_CONFIG|godot\.wasm/i,
    React: /react\.transitional\.element|react-dom|react\.production|react\.element/,
    Vite: /__vite__|vite\/modulepreload|vitePreloadError|vite:preloadError|modulepreload.{0,40}relList|relList.{0,68}modulepreload/,
    WebAssembly: /\.wasm\b/,
  }))
    if (pattern.test(keys) || pattern.test(code) || pattern.test(page)) signals.push(name)
  const externals = new Set()
  for (const [k, bytes] of files) {
    if (!/\.(html?|css|js|mjs)$/i.test(k)) continue
    for (const m of bytes
      .toString()
      .matchAll(
        /(?:\bsrc\s*=|\bhref\s*=|@import\s+|url\(\s*|fetch\(\s*)\s*["']?(?:https?:)?\/\/([a-z0-9.-]+)/gi,
      )) {
      if (!['www.w3.org'].includes(m[1])) externals.add(m[1])
    }
  }
  const surfaces = []
  if (/webgl|WebGLRenderer|WebGLRenderingContext/i.test(code)) surfaces.push('WebGL')
  if (/<canvas|createElement\(["']canvas|CanvasRenderingContext/i.test(page + code)) surfaces.push('Canvas')
  if (/document\.|ReactDOM/.test(code)) surfaces.push('DOM')
  return {
    game: p.cfg.id,
    entrySHA256: hash(page),
    files: files.size,
    engines: signals,
    surfaces,
    externalHosts: [...externals].slice(0, 20),
    pathSuggestions: suggestions(files),
    portable: p.cfg.portable === true,
    lobby: p.cfg.lobby === true,
    orientation: p.cfg.orientation,
    orientationSource: p.cfg.orientationConfirmed ? 'explicit' : p.cfg.orientationSource === 'estimated' ? 'estimated' : 'default-unverified',
    notes: [
      '静态识别只说明构建特征。微信和抖音小游戏可使用 convert 尝试本地 Canvas 自动适配，其他小游戏请使用引擎导出目录。',
      ...(externals.size ? ['需验证外部依赖可达性、平台政策和隐私披露'] : []),
    ],
  }
}

// Transform verified same-package resources on the in-memory copy only.
export function normalize(files, c, warnings, roots = {}) {
  const changes = []
  const proposals = suggestions(files)
  if (['wechat', 'toutiao'].includes(c) && !Object.keys(roots || {}).length && proposals.length) {
    roots = Object.fromEntries(proposals.map((i) => [i.from, i.to]))
    warnings.push('自动将 JS 声明的绝对资源目录映射至包内同名目录。请检查 transforms 和资源加载')
  }
  assert(
    roots &&
      typeof roots === 'object' &&
      !Array.isArray(roots) &&
      Object.entries(roots).every(([from, to]) => proposals.some((v) => v.from === from && v.to === to)),
    'assetRoots 映射与当前文件不符，请先用 paths show 复核',
  )
  if (proposals.some((i) => !Object.hasOwn(roots, i.from)))
    warnings.push('JS 含绝对资源目录。请运行 paths show 核对映射，按需 paths apply 后再试玩')
  if (Object.keys(roots).length) {
    assert(
      ![...files].some(([f, b]) => /\.html?$/i.test(f) && /\sintegrity\s*=/i.test(b.toString())),
      '检测到资源完整性校验，请在原工程配置路径并重建',
    )
    for (const [file, body] of files) {
      if (!/\.m?js$/i.test(file)) continue
      const text = body.toString()
      const next = text.replace(rootPattern, (original, prefix, q, from) => {
        if (!Object.hasOwn(roots, from)) return original
        changes.push({ file, action: 'asset-root', from, to: roots[from] })
        return prefix + q + roots[from] + q
      })
      if (next !== text) files.set(file, next)
    }
  }
  for (const [file, body] of files) {
    if (!/\.(html?|css)$/i.test(file)) continue
    const src = body.toString()
    const resolve = (raw) => {
      if (!/^\/(?!\/)/.test(raw)) return raw
      const [, base, suffix] = raw.match(/^([^?#]*)(.*)$/s)
      let key
      try {
        key = decodeURIComponent(base.slice(1))
      } catch {
        throw Error('非法资源编码 ' + file)
      }
      assert(
        !/[\\\x00-\x1f]/.test(key) &&
          key.split('/').every((s) => s && s !== '.' && s !== '..') &&
          files.has(key),
        '根路径未匹配包内文件 ' + file + ' → ' + base.slice(0, 120),
      )
      const value = path.posix
        .relative(path.posix.dirname(file), key)
        .split('/')
        .map((s) => encodeURIComponent(s).replaceAll("'", '%27'))
        .join('/')
      changes.push({ file, asset: key })
      return (value.startsWith('../') ? '' : './') + value + suffix
    }
    function css(text) {
      return text.replace(
        /\/\*[\s\S]*?\*\/|((?:url\(\s*|@import\s+)["']?)(\/(?!\/)[^"')\s;]+)/gi,
        (all, start, url) => (start ? start + resolve(url) : all),
      )
    }
    const next = /\.css$/i.test(file)
      ? css(src)
      : src.replace(
          /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<(?:link|img|audio|video|source|track|input|iframe|embed)\b[^>]*>/gi,
          (tag) => {
            if (tag.startsWith('<!--')) return tag
            if (/^<style/i.test(tag)) return css(tag)
            if (
              /^<link\b/i.test(tag) &&
              /\brel=["'](?:canonical|alternate|preconnect|dns-prefetch)/i.test(tag)
            )
              return tag
            const i = tag.indexOf('>') + 1
            return (
              tag
                .slice(0, i)
                .replace(
                  /(\s(?:src|href|poster)\s*=\s*["']?)(\/(?!\/)[^\s"'>]+)/gi,
                  (_, prefix, url) => prefix + resolve(url),
                ) + tag.slice(i)
            )
          },
        )
    if (src !== next) files.set(file, next)
  }
  if (['leyuan', 'game4399'].includes(c)) {
    const body = [...files]
      .filter(([k]) => /\.(?:html?|css|m?js|json|xml)$/i.test(k))
      .map(([, b]) => b.toString())
      .join('\n')
    for (const [file, data] of [...files]) {
      const name = path.posix.basename(file)
      if (
        !/^(?:licen[sc]e|copying|notice|readme|attribution)(?:\.md)?$/i.test(name) ||
        (c === 'leyuan' && /\.md$/i.test(name))
      )
        continue
      if (
        body.includes('"' + name + '"') ||
        body.includes("'" + name + "'") ||
        body.includes('/' + name) ||
        files.has(file + '.txt')
      )
        continue
      if (Buffer.from(data.toString()).includes(0) || !Buffer.from(data.toString()).equals(Buffer.from(data)))
        continue
      files.set(file + '.txt', data)
      files.delete(file)
      changes.push({ file, action: 'retain-text', to: file + '.txt' })
    }
  }
  if (c === 'game4399') {
    for (const [key, body] of files)
      if (/\.html?$/i.test(key)) {
        const text = body.toString()
        const next = text.replace(
          /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<link\b[^>]*>/gi,
          (tag) =>
            /^<link\b/i.test(tag) &&
            /\brel\s*=\s*["'](?:shortcut )?icon["']/i.test(tag) &&
            /\bhref\s*=\s*["'][^"']+\.svg(?:[?#][^"']*)?["']/i.test(tag)
              ? ''
              : tag,
        )
        if (next !== text) files.set(key, next)
      }
    const references = [...files]
      .filter(([k]) => /\.(?:html?|css|m?js|json|svg|xml|txt)$/i.test(k))
      .map(([, v]) => v.toString())
      .join('\n')
    for (const file of [...files.keys()]) {
      if (!/\.svg$/i.test(file)) continue
      const name = path.posix.basename(file)
      if (!references.includes(name) && !references.includes(encodeURIComponent(name))) {
        changes.push({ file, action: 'omit-unreferenced-svg' })
        files.delete(file)
      }
    }
  }
  if (changes.length)
    warnings.push('兼容构建调整 ' + changes.length + ' 项，原目录未改。请核对 transforms，动态资源必须试玩')
  return changes
}

export function attach(p, c, input) {
  assert(
    ['wechat', 'toutiao', 'alipay', 'qq', 'kuaishou'].includes(c) && input,
    '请给出已启用的宿主渠道和小游戏导出目录或 ZIP',
  )
  const original = path.resolve(input)
  assert(fs.existsSync(original) && !fs.lstatSync(original).isSymbolicLink(), '导出不存在或含链接')
  const target = local(p.root, 'native/' + c)
  assert(!fs.existsSync(target), 'native/' + c + ' 已存在，请先核对版本，不覆盖')
  const isDir = fs.statSync(original).isDirectory()
  assert(isDir || fs.statSync(original).size <= 240 * 1024 * 1024, '文件超限')
  assert(!isDir || (!p.root.startsWith(original + path.sep) && original !== p.root), '不能将整个项目导入宿主')
  const files = isDir ? collectFiles(original) : readBundle(fs.readFileSync(original), 'game.js')
  assert(
    files.has('game.js') && files.has('game.json') && !files.has(legacyModule) && !files.has('lightfold.js'),
    '请提供含 game.js、game.json 的干净引擎导出',
  )
  const app = p.cfg.channels[c],
    id = app.appId || ''
  const cfg = files.has('project.config.json') ? JSON.parse(files.get('project.config.json').toString()) : {}
  const nativeId = cfg.qqappid || cfg.appid || cfg.appId
  if (nativeId && id && nativeId !== 'touristappid') assert(nativeId === id, '导出工程 AppID 与项目不匹配')
  if (!nativeId) cfg.appid = id
  if (c === 'toutiao') cfg.ttProjectType = 'microgame'
  else cfg.compileType = 'game'
  if (c === 'qq') cfg.qqappid = cfg.qqappid || cfg.appid
  files.set('project.config.json', JSON.stringify(cfg))
  const entry = files.get('game.js').toString()
  if (!usesLegacyModule(files) && !/require\(\s*['"]\.\/lightfold(?:\.js)?['"]/.test(entry))
    files.set('game.js', "require('./lightfold.js');\n" + entry)
  const staging = fs.mkdtempSync(path.join(p.root, '.link-'))
  try {
    for (const [key, bytes] of files) atomic(local(staging, key), bytes)
    collectFiles(staging)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.renameSync(staging, target)
  } finally {
    fs.rmSync(staging, { recursive: true, force: true })
  }
  app.project = 'native/' + c
  atomic(configFile(p.root), JSON.stringify(p.cfg, null, 2) + '\n')
  return {
    channel: c,
    project: app.project,
    files: files.size,
    next: '入口已加载桥接。用 require("./lightfold.js") 获取 port，绑定玩法和奖励后真机核验',
  }
}
