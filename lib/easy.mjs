import { configName, hasProject } from './compat.mjs'
// One local intake path. No platform CLI, account or launch flow is invoked here.
import fs from 'node:fs'
import path from 'node:path'
import { englishBuild } from './english.mjs'
import { home, atomic, assert, ver, collectFiles, hash, init, local, project, slug } from './core.mjs'
import { channels, defaults } from './catalog.mjs'
import { parse } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'
import { mediaRoots } from './portable.mjs'
import { open } from './store.mjs'
import { build } from './build.mjs'

export const firstChannels = ['taptap', 'wechat', 'toutiao', 'bilibili']
const aliases = new Map(
  Object.entries({
    tap: 'taptap',
    wx: 'wechat',
    微信: 'wechat',
    微信小游戏: 'wechat',
    dy: 'toutiao',
    抖音: 'toutiao',
    抖音小游戏: 'toutiao',
    'douyin-game': 'toutiao',
    b站: 'bilibili',
    b站toy: 'bilibili',
    bili: 'bilibili',
    toy: 'bilibili',
  }),
)
export function planList(raw) {
  return raw
    .split(/[,，]/)
    .map((v) => v.trim().toLowerCase())
    .map((v) => aliases.get(v) || v)
    .join(',')
}
export function channelList(raw) {
  if (raw === undefined) return
  const selected = planList(raw).split(',')
  assert(
    selected.every((v) => firstChannels.includes(v)) && new Set(selected).size === selected.length,
    '请选择不重复的渠道，如 --to TapTap,微信,抖音,B站。抖音小游戏用 toutiao，douyin 是抖音小站，需单独接入。',
  )
  return selected.join(',')
}
const safe = (s) =>
  String(s)
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim()
const quote = (s) => (/^[\w./\u4e00-\u9fff-]+$/.test(s) ? s : "'" + s.replaceAll("'", "'\\''") + "'")
const here = (root) => path.relative(process.cwd(), root) || '.'
export const rootFlag = (root) =>
  here(root) === '.' ? '' : ' --root ' + quote(here(root).replace(/^-/, './-'))
// npx users may have no global binary. Keep follow-up commands on the same version.
const version = JSON.parse(fs.readFileSync(path.join(home, 'package.json'), 'utf8')).version
const cli = process.env.npm_command === 'exec' ? 'npx -y lightfold-cli@' + version : 'lightfold'
const mini = (c) => channels[c].format === 'mini'

export function dimensions(files) {
  const html = files.get('index.html')?.toString() || ''
  const list = []
  let mouseLook = false
  function consider(a, b, priority) {
    const w = +a,
      h = +b
    if (w >= 240 && h >= 240 && w <= 4096 && h <= 4096) list.push({ w, h, priority })
  }
  for (const [tag] of html.matchAll(/<canvas\b[^>]*>/gi))
    consider(/\bwidth\s*=\s*["']?(\d+)/i.exec(tag)?.[1], /\bheight\s*=\s*["']?(\d+)/i.exec(tag)?.[1], 5)
  for (const [k, b] of files) {
    if (/(?:^|\/)settings(?:\.[\w-]+)?\.json$/i.test(k) && b.length < 2 * 1024 * 1024) {
      try {
        const settings = JSON.parse(b.toString())
        const size = settings?.designResolution ?? settings?.screen?.designResolution
        if (size) consider(size.width, size.height, 6)
      } catch {}
    }
    if (!/\.(?:html?|[cm]?js)$/i.test(k) || b.length > 6 * 1024 * 1024) continue
    const t = b.toString()
    // A numeric stage initializer is stronger evidence than example sizes
    // in an engine library or an orientation meta tag in a web template.
    if (/\bLaya\s*\.\s*init\s*\(\s*\d/.test(t)) {
      const sources = /\.html?$/i.test(k)
        ? [...t.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map((m) => m[1])
        : [t]
      for (const source of sources) {
        try {
          walk(parse(source, { ecmaVersion: 'latest', sourceType: 'module' }), (n) => {
            if (
              n.type !== 'CallExpression' ||
              n.callee?.type !== 'MemberExpression' ||
              n.callee.computed ||
              n.callee.object.name !== 'Laya' ||
              n.callee.property.name !== 'init'
            )
              return
            const [w, h] = n.arguments
            if (typeof w?.value === 'number' && typeof h?.value === 'number') consider(w.value, h.value, 8)
          })
        } catch {}
      }
    }
    if (/\b(?:requestPointerLock|pointerLockElement)\b/.test(t)) mouseLook = true
    for (const m of t.matchAll(
      /\b((?:(?:GAME|BASE|CANVAS|SCREEN|DESIGN|WORLD)_?)?)(W(?:IDTH)?)\s*[:=]\s*(\d{3,4})\b.{0,60}?\b\1H(?:EIGHT)?\s*[:=]\s*(\d{3,4})\b/gis,
    ))
      consider(m[3], m[4], m[1] ? 4 : 2)
  }
  const best = list.sort((a, b) => b.priority - a.priority || b.w * b.h - a.w * a.h)[0]
  const landscape = best
    ? best.w > best.h
    : mouseLook ||
      (/keydown/.test(html) && /innerWidth/.test(html)) ||
      /orientation\s*:\s*landscape|landscape(?:-primary)?["']\)/i.test(html)
  return {
    orientation: landscape ? 'landscape' : 'portrait',
    size: best ? [best.w, best.h] : null,
  }
}

export function intake(input, opts = {}) {
  assert(opts.version === undefined || ver(opts.version), '版本号请使用 x.y.z')
  const source = path.resolve(input)
  const st = fs.lstatSync(source, { throwIfNoEntry: false })
  assert(
    st && !st.isSymbolicLink(),
    opts.en
      ? (st ? 'Symbolic link detected. Use the original file. ' : 'Game path not found (' + safe(input) + '). ') +
        'Provide an existing ZIP, standalone HTML or folder with index.html, or try ' + cli + ' init --example --en.'
      : '请检查游戏路径，提供已有的 H5 ZIP、独立 HTML 或含 index.html 的发布目录',
  )
  const stem = path.basename(source, st.isDirectory() ? '' : path.extname(source))
  const name =
    safe(stem)
      .replace(/[^a-zA-Z0-9_ .\u4e00-\u9fff-]/gu, '-')
      .replace(/^[. -]+/, '')
      .slice(0, 72) || 'game'
  const base = st.isDirectory() && process.cwd() === source ? path.dirname(source) : process.cwd()
  const root = opts.out ? path.resolve(opts.out) : path.join(base, opts.example ? 'lightfold-example' : name + '-port')
  if (fs.lstatSync(root, { throwIfNoEntry: false })) {
    const existing = hasProject(root)
    if (opts.en)
      throw Error(
        'Output path already exists (' + safe(here(root)) + '). Nothing was overwritten. ' +
          (existing ? 'For trusted games, run ' + cli + ' check --verify --en' + rootFlag(root) + '. ' : '') +
          'Use --out ./new-project to choose a new folder.',
      )
    throw Error('目录已存在，不覆盖。' +
      (existing ? '复查请用 ' + cli + ' check --verify' + rootFlag(root) + '。' : '') + '新建请加 --out 新目录')
  }
  if (st.isDirectory()) {
    let ancestor = path.dirname(root)
    while (!fs.existsSync(ancestor) && ancestor !== path.dirname(ancestor)) ancestor = path.dirname(ancestor)
    const parent = fs.realpathSync(ancestor)
    const relative = path.relative(fs.realpathSync(source), parent)
    assert(
      relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative),
      opts.en ? 'Use --out to choose a new folder outside the game folder.' :
        '输出不能放在输入游戏里。请从上级目录接入，或用 --out 指定独立目录。',
    )
    assert(
      fs.existsSync(path.join(source, 'index.html')),
      opts.en ? 'Missing index.html. Export a web build and pass its folder to ' + cli + ' init --en.' :
        '请提供含 index.html 的 H5 发布目录。若拿到的是源码，请先导出网页版本。',
    )
  }
  const selected = channelList(opts.to)?.split(',') || firstChannels
  if (opts.name !== undefined)
    assert(
      safe(opts.name) && !safe(opts.name).startsWith('-') && opts.name.length <= 60,
      '请提供 1 到 60 字的游戏名称',
    )
  if (opts.orientation !== undefined)
    assert(['portrait', 'landscape'].includes(opts.orientation), '请使用 --orientation landscape 或 portrait')
  fs.mkdirSync(path.dirname(root), { recursive: true })
  fs.mkdirSync(root, { mode: 0o700 })
  try {
    const { config, imported } = init(root, source)
    const web = collectFiles(path.join(root, imported.src))
    assert(!web.has('game.json') || !web.has('game.js'), '检测到小游戏宿主。请提供原始 H5 发布包。')
    const view = dimensions(web)
    const stable = name
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36)
    const id =
      (slug(stable) ? stable : 'game') +
      '-' +
      hash(JSON.stringify([...web].map(([k, b]) => [k, hash(b)]))).slice(0, 9)
    const title = /^(?:(?:https?:)?\/\/)?(?:[\w-]+\.)+[a-z]{2,}\/?$/i.test(imported.title ?? '')
      ? name
      : imported.title
    const cfg = {
      id,
      name: safe(opts.name ?? title ?? name) || name.slice(0, 60),
      version: opts.version ?? '1.0.0',
      officialPlan: true,
      sdkOnly: true,
      source: imported.src,
      orientation: opts.orientation || view.orientation,
      orientationConfirmed: !!opts.orientation,
      orientationSource: opts.orientation ? 'explicit' : view.size || view.orientation === 'landscape' ? 'estimated' : 'default-unverified',
      portable: true,
      fitViewport: true,
      lobby: false,
      channels: Object.fromEntries(
        selected.map((c) => [c, c === 'bilibili' ? { ...defaults[c], slug: id } : { ...defaults[c] }]),
      ),
    }
    cfg.name = cfg.name.slice(0, 60)
    const mapped = mediaRoots(web)
    if (Object.keys(mapped).length) cfg.assetRoots = mapped
    atomic(config, JSON.stringify(cfg, null, 2) + '\n')
    return { p: project(root), imported }
  } catch (e) {
    // Only an exclusively created, incomplete project. Never remove a pre-existing directory.
    fs.rmSync(root, { recursive: true, force: true })
    throw e
  }
}

export function easyProject(opts = {}, settings) {
  const root = path.resolve(opts.root || '.')
  const cfg = local(root, configName(root))
  assert(
    fs.existsSync(cfg),
    opts.en ? 'Missing lightfold.json. Run ' + cli + ' check --verify --en --root PROJECT or start with ' + cli + ' init ./game.zip --en.' :
      '未找到 Lightfold 工程。请进入接入后生成的目录，或加 --root 工程目录。首次接入用 ' + cli + ' init ./game.zip',
  )
  const p = project(root, channelList(opts.to), settings)
  p.targets = p.targets.filter((c) => firstChannels.includes(c))
  assert(p.targets.length, '工程没有可检查的首批渠道。')
  return p
}

function hint(error, p) {
  const reason = safe(error.message || error).slice(0, 300)
  const dynamic = /eval\s*\/\s*Function/.test(reason)
  const marker = dynamic
    ? /\b(?:eval|Function)\s*\(/
    : /表单|内嵌页面/.test(reason)
      ? /<(?:iframe|video|select|textarea|form|object|embed)\b/i
      : null
  let location
  if (marker) {
    for (const [name, value] of collectFiles(p.src)) {
      if (!/\.(?:m?js|html?)$/i.test(name)) continue
      const s = value.toString(),
        m = marker.exec(s)
      if (m) {
        const start = s.slice(0, m.index)
        location = { file: name, line: start.split('\n').length, column: m.index - start.lastIndexOf('\n') }
        break
      }
    }
  }
  return { reason, location, code: error.code || 'BUILD_BLOCKED' }
}

export async function prepareLocal(p, { verify = false, imported, startup, progress, en = false } = {}) {
  assert(
    startup === undefined || (verify && Number.isInteger(startup) && startup >= 500 && startup <= 15000),
    '--startup 需和 --verify 一起使用，等待时间 500 到 15000 毫秒',
  )
  progress?.('Building local packages...')
  const db = open(p)
  try {
    const delivery = local(p.root, 'delivery')
    fs.mkdirSync(delivery, { recursive: true, mode: 0o700 })
    const folder = fs.mkdtempSync(path.join(delivery, p.cfg.version + '-'))
    const relative = (file) => path.relative(p.root, file)
    const builds = new Map()
    const items = p.targets.map((channel) => {
      const row = {
        channel,
        label: channels[channel].label,
        kind: mini(channel) ? 'mini' : 'h5',
        startup: { status: 'not-run' },
      }
      try {
        const built = build(p, db, channel)
        const file = path.join(folder, channel + '.zip')
        fs.writeFileSync(file, built.zip, { flag: 'wx', mode: 0o600 })
        builds.set(channel, built)
        const { sha256, bytes, warnings } = built.info
        return { ...row, status: 'built', package: relative(file), sha256, bytes, warnings }
      } catch (error) {
        return { ...row, status: 'blocked', ...hint(error, p) }
      }
    })
    if (verify && builds.size) {
      progress?.('Checking first frames in local Chrome and mini game simulators...')
      const { verifyStart } = await import('./easy-verify.mjs')
      const results = await verifyStart(p, db, builds, { startup })
      for (const row of items) {
        if (!builds.has(row.channel)) continue
        row.startup = results[row.channel]
        if (row.startup.screenshot) {
          const file = path.join(folder, row.channel + '.png')
          fs.copyFileSync(local(p.root, row.startup.screenshot), file, fs.constants.COPYFILE_EXCL)
          row.startup.screenshot = relative(file)
        }
      }
    }
    const rendered = items.filter((r) => r.startup.status === 'rendered').length
    const ok = builds.size === items.length && (!verify || rendered === items.length)
    const report = {
      command: imported ? 'init' : 'check',
      ok,
      game: p.cfg.name,
      id: p.cfg.id,
      version: p.cfg.version,
      root: here(p.root),
      input: imported?.kind,
      orientation: p.cfg.orientation,
      orientationSource: p.cfg.orientationSource,
      resourceMappings: p.cfg.assetRoots ?? {},
      verificationRequested: verify,
      verifiedLocally: verify && ok,
      startupMs: startup,
      summary: { requested: items.length, built: builds.size, blocked: items.length - builds.size, rendered },
      items,
      manifest: relative(path.join(folder, 'report.json')),
      uploaded: false,
      submitted: false,
      published: false,
      online: false,
    }
    if (en) englishBuild(report)
    atomic(path.join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    return report
  } finally {
    db.close()
  }
}

export function summaryText(r, en = false) {
  const { built, requested, rendered } = r.summary
  const frames = r.verificationRequested
    ? (en ? 'First frames ' : '本机首帧 ') + rendered + '/' + requested
    : en ? 'Game code was not run.' : '未运行游戏'
  const lines = [
    'Lightfold  ' + r.game + '  ·  ' + r.version,
    (en ? 'Built ' : '已出包 ') + built + '/' + requested + '  ·  ' + frames,
    path.join(r.root, r.manifest),
  ]
  for (const row of r.items) {
    const loc = row.location
    const name = row.label
    if (row.status === 'blocked') {
      lines.push(name + '  ' + row.reason + (loc ? '  ' + loc.file + ':' + loc.line + ':' + loc.column : ''))
      continue
    }
    lines.push(name + '  ' + path.join(r.root, row.package))
    if (row.startup.screenshot) lines.push(path.join(r.root, row.startup.screenshot))
    if (row.startup.reason) lines.push(row.startup.reason)
  }
  const warned = r.items.filter((item) => item.warnings?.length).map((item) => item.label)
  if (warned.length)
    lines.push((en ? 'Review warnings in report.json for ' : '查看 report.json 中的渠道警告  ') + warned.join(', '))
  lines.push(en ? 'Local only. Nothing was uploaded, submitted or published.' : '仅在本机处理，未上传、未提审、未发布。')
  if (built && r.command === 'init') {
    const target = built === requested ? '' :
      ' --to ' + r.items.filter((item) => item.status === 'built').map((item) => item.channel).join(',')
    if (target && r.items.some((item) => item.code === 'CANVAS_REQUIRED'))
      lines.push(en ? 'To rebuild only the working targets, add' + target + ' --out ./web-only (choose a new folder).' :
        '仅重跑成功的渠道时加' + target + ' --out ./web-only（请选择新目录）。')
    lines.push((en ? 'Check local packages  ' : '复查已生成的包  ') + cli + ' check' +
      rootFlag(path.resolve(r.root)) + target + (en ? ' --en' : '') + ' --json')
  }
  return lines.map(safe).join('\n')
}
