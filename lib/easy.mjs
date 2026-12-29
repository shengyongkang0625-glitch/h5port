// One local intake path. No platform CLI, account or launch flow is invoked here.
import fs from 'node:fs'
import path from 'node:path'
import { home, atomic, assert, ver, collectFiles, hash, init, local, project, slug } from './core.mjs'
import { channels, defaults } from './catalog.mjs'
import { dimensions } from './explore.mjs'
import { scan, mediaRoots } from './portable.mjs'
import { open } from './store.mjs'
import { build } from './build.mjs'
import { detailLabel, reviewFrames } from './frame-review.mjs'
import { comparisonPage, compatibilityNote } from './easy-report.mjs'
import { requirements } from './adapters.mjs'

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
const mini = (c) => channels[c].format === 'mini'

export function intake(input, opts) {
  assert(opts.version === undefined || ver(opts.version), '版本号请使用 x.y.z')
  const source = path.resolve(input)
  const st = fs.lstatSync(source, { throwIfNoEntry: false })
  assert(
    st && !st.isSymbolicLink(),
    opts.en
      ? (st ? 'Symbolic link detected. Use the original file. ' : 'Game path not found (' + safe(input) + '). ') +
        'Provide an existing ZIP, standalone HTML or folder with index.html, or try lightfold init --example --en.'
      : '请检查游戏路径，提供已有的 H5 ZIP、独立 HTML 或含 index.html 的发布目录',
  )
  const stem = path.basename(source, st.isDirectory() ? '' : path.extname(source))
  const name =
    safe(stem)
      .replace(/[^a-zA-Z0-9_ .\u4e00-\u9fff-]/gu, '-')
      .replace(/^[. -]+/, '')
      .slice(0, 72) || 'game'
  const base = st.isDirectory() && process.cwd() === source ? path.dirname(source) : process.cwd()
  const root = opts.out ? path.resolve(opts.out) : path.join(base, name + '-port')
  if (fs.lstatSync(root, { throwIfNoEntry: false })) {
    const existing = fs.existsSync(path.join(root, 'h5port.json'))
    if (opts.en)
      throw Error(
        'Output path already exists (' + safe(here(root)) + '). Nothing was overwritten. ' +
          (existing ? 'For trusted games, run lightfold check --verify --en' + rootFlag(root) + '. ' : '') +
          'Use --out ./new-project to choose a new folder.',
      )
    throw Error('目录已存在，不覆盖。' +
      (existing ? '复查请用 lightfold check --verify' + rootFlag(root) + '。' : '') + '新建请加 --out 新目录')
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
      opts.en ? 'Missing index.html. Export a web build and pass its folder to lightfold init --en.' :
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
  let imported
  try {
    const made = init(root, source)
    imported = made.imported
    const web = collectFiles(path.join(root, imported.src))
    assert(!web.has('game.json') || !web.has('game.js'), '检测到小游戏宿主。请提供原始 H5 发布包。')
    const view = dimensions(web, { bundles: true })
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
      adSafety: true,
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
    atomic(made.config, JSON.stringify(cfg, null, 2) + '\n')
    return { p: project(root), imported }
  } catch (e) {
    // Only an exclusively created, incomplete project. Never remove a pre-existing directory.
    fs.rmSync(root, { recursive: true, force: true })
    if (opts.en && e.message.includes('index.html'))
      e.message = 'Check that your web build has one nonempty index.html entry point. ' + e.message
    throw e
  }
}

export function easyProject(opts) {
  const root = path.resolve(opts.root || '.')
  const cfg = local(root, 'h5port.json')
  assert(
    fs.existsSync(cfg),
    opts.en ? 'Missing h5port.json. Run lightfold check --verify --en --root PROJECT or start with lightfold init ./game.zip --en.' :
      '未找到 Lightfold 工程。请进入接入后生成的目录，或加 --root 工程目录。首次接入用 lightfold init ./game.zip',
  )
  const p = project(root, channelList(opts.to))
  p.targets = p.targets.filter((c) => firstChannels.includes(c))
  assert(p.targets.length, '工程没有可检查的首批渠道。请先使用 lightfold enable 添加渠道。')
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
  const next = dynamic
    ? '请从引擎导出不含动态求值的发布包。只有成品时，可先使用成功的网页渠道。'
    : /不存在|引用|找不到|缺少资源|外部|http|远端/.test(reason)
      ? '请把依赖和资源一并打入发布包，再用 --out 指定新工程。'
      : marker || /Canvas|DOM|WebAssembly/.test(reason)
        ? '建议先用网页包。小游戏需离线 Canvas 入口或引擎导出。'
        : '保留其他渠道产物，按提示复核发布包。'
  return { reason, location, next }
}

export async function prepareLocal(p, { verify = false, imported, startup, progress } = {}) {
  progress?.('Building local packages...')
  const features = scan(p),
    view = dimensions(collectFiles(p.src), { bundles: true })
  const db = open(p),
    builds = new Map(),
    items = []
  try {
    const delivery = local(p.root, 'delivery')
    fs.mkdirSync(delivery, { recursive: true, mode: 0o700 })
    const folder = fs.mkdtempSync(path.join(delivery, p.cfg.version + '-'))
    const relative = (file) => path.relative(p.root, file)
    for (const c of p.targets) {
      const cfg = p.cfg.channels[c]
      const row = {
        channel: c,
        label: channels[c].label,
        kind: mini(c) ? 'mini' : 'h5',
        account: 'unchecked',
        binding:
          c === 'bilibili'
            ? cfg.toyId
              ? 'configured'
              : 'new-preview'
            : cfg.appId && (c !== 'taptap' || cfg.devId)
              ? 'configured'
              : 'missing',
        checks: [],
        startup: { status: 'not-run' },
      }
      try {
        row.checks = requirements(p, c)
        if (c === 'toutiao' && row.checks.some((v) => v.includes('tt-minigame-ide-cli')))
          row.checks = row.checks.map((v) =>
            v.includes('tt-minigame-ide-cli') ? '抖音上传需使用官方 IDE 或配置旧版 CLI' : v,
          )
      } catch {
        row.checks = ['请检查渠道工具和凭据路径']
      }
      try {
        const a = build(p, db, c)
        const file = path.join(folder, c + '.zip')
        fs.writeFileSync(file, a.zip, { flag: 'wx', mode: 0o600 })
        Object.assign(row, {
          status: 'built',
          package: relative(file),
          sha256: a.info.sha256,
          bytes: a.info.bytes,
          ads: a.info.ads,
          signals: a.info.signals,
          warnings: a.info.warnings,
        })
        builds.set(c, a)
      } catch (e) {
        row.status = 'blocked'
        Object.assign(row, hint(e, p))
      }
      items.push(row)
    }
    if (verify && builds.size) {
      progress?.('Checking first frames in local Chrome and mini game simulators...')
      let results
      try {
        results = await (await import('./easy-verify.mjs')).verifyStart(p, db, builds, { startup })
      } catch {
        results = {}
      }
      for (const row of items)
        if (builds.has(row.channel)) {
          row.startup = results[row.channel] || {
            status: 'unverified',
            reason: '未获取启动证据。请确认桌面 Chrome 可用后重试。',
          }
          if (row.startup.screenshot) {
            const file = path.join(folder, row.channel + '.png')
            fs.copyFileSync(local(p.root, row.startup.screenshot), file, fs.constants.COPYFILE_EXCL)
            row.startup.screenshot = relative(file)
          }
        }
    }
    for (const row of items) {
      if (row.status !== 'built') continue
      row.review = [
        row.startup.notice,
        row.warnings?.find((w) => /实验性 WebGL/.test(w)),
        row.warnings?.find((w) => /超过 \d+ MiB/.test(w)),
      ].filter(Boolean)
    }
    if (verify) reviewFrames(items, folder)
    const rendered = items.filter((r) => r.startup.status === 'rendered').length
    const all = builds.size === items.length && (!verify || rendered === items.length)
    const root = here(p.root),
      flag = rootFlag(p.root)
    const next = []
    if (builds.size) {
      if (!verify || rendered < builds.size)
        next.push('lightfold check --verify' + flag + (verify ? ' --startup 6000' : ''))
      next.push('lightfold connect' + flag)
      if([...builds.keys()].some(c=>c!=='bilibili'))next.push('lightfold ads'+flag)
      next.push('lightfold data check' + flag)
      next.push('lightfold data' + flag + ' --html 经营.html')
      next.push('lightfold publish --official' + flag + ' --to ' + [...builds.keys()].join(','))
    }
    const report = {
      command: imported ? 'init' : 'check',
      ok: all,
      game: p.cfg.name,
      id: p.cfg.id,
      version: p.cfg.version,
      root,
      input: imported?.kind,
      files: features.files,
      engines: features.engines,
      surfaces: features.surfaces,
      resourceMappings: p.cfg.assetRoots ?? {},
      externalHosts: features.externalHosts,
      orientation: p.cfg.orientation,
      orientationSource: features.orientationSource,
      viewportHint: view.size,
      warning: view.warning,
      verificationRequested: verify,
      verifiedLocally: verify && all,
      startupMs: startup,
      comparison: relative(path.join(folder, 'compare.html')),
      feedback: relative(path.join(folder, 'compatibility.txt')),
      comparisonEnglish: relative(path.join(folder, 'compare.en.html')),
      summary: { requested: items.length, built: builds.size, blocked: items.length - builds.size, rendered },
      items,
      manifest: relative(path.join(folder, 'report.json')),
      next,
      uploaded: false,
      submitted: false,
      published: false,
      online: false,
      note: '本地包和首屏不代表可玩、账号授权、真机验收或真实广告。publish 不带 --execute 时仅预览计划。',
    }
    const version = JSON.parse(fs.readFileSync(path.join(home, 'package.json'), 'utf8')).version
    atomic(path.join(folder, 'compatibility.txt'), compatibilityNote(report, version))
    atomic(path.join(folder, 'compare.html'), comparisonPage(report))
    atomic(path.join(folder, 'compare.en.html'), comparisonPage(report, 'en'))
    atomic(path.join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    return report
  } finally {
    db.close()
  }
}

function englishSummary(r) {
  const labels = { taptap: 'TapTap', wechat: 'WeChat Games', toutiao: 'Douyin Games', bilibili: 'Bilibili Toy' }
  const states = { rendered: 'First frame rendered', failed: 'First frame failed', unverified: 'First frame unverified' }
  const n = r.summary
  const lines = [
    'Lightfold  ' + r.game + '  ·  ' + r.version,
    'Built ' + n.built + '/' + n.requested +
      (r.verificationRequested ? '  ·  First frames ' + n.rendered + '/' + n.requested : '  ·  Game code was not run.'),
    'Project  ' + r.root,
    'Local report (EN)  ' + path.join(r.root, r.comparisonEnglish),
    '',
  ]
  if (r.externalHosts.length) lines.push('Check external resources for offline use and privacy.')
  if (r.warning) lines.push('Review  ' + r.warning)
  for (const item of r.items) {
    const name = labels[item.channel] || item.channel
    if (item.status === 'blocked') {
      const loc = item.location
      lines.push(name + '  ·  Build blocked  ' + item.reason)
      if (loc) lines.push('  ' + loc.file + ' line ' + loc.line + ', column ' + loc.column)
      continue
    }
    const frame = item.startup
    lines.push(name + '  ·  ' + path.basename(item.package) + (states[frame.status] ? '  ·  ' + states[frame.status] : ''))
    if (frame.status !== 'rendered' && frame.reason) lines.push('  ' + frame.reason)
    for (const notice of item.review || []) {
      const detail = item.frameComparison?.detail
      if (detail && notice.includes('首屏局部差异'))
        lines.push('  Review  Check the ' + detailLabel(detail.region, true) + ' for shifts in controls, text or animation timing.')
      else if (notice.includes('首屏差异较大'))
        lines.push('  Review  Frames differ. Check timing, cropping and alignment.')
      else lines.push('  Review  ' + notice)
    }
  }
  lines.push('', 'Local only. Nothing was uploaded, submitted or published.')
  if (r.verificationRequested) lines.push('Review the captures. Gameplay, devices and platform access still need testing.')
  const retry = r.next.find((cmd) => cmd.startsWith('lightfold check --verify'))
  if (retry) lines.push('For trusted games only, run  ' + retry + ' --en')
  return lines
}

export function summaryText(r, en = false) {
  return (en ? englishSummary(r) : chineseSummary(r))
    .map((safeLine) => safeLine.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' '))
    .join('\n')
}

function chineseSummary(r) {
  const n = r.summary
  const lines = [
    'Lightfold  ' +
      r.game +
      '  ·  ' +
      r.version +
      '  ·  ' +
      (r.engines.join(' / ') || r.surfaces.join(' / ') || 'H5'),
    (r.orientation === 'landscape' ? '横屏' : '竖屏') +
      (r.orientationSource === 'estimated' ? '（推断，待确认）' : r.orientationSource === 'explicit' ? '' : '（默认，待确认）') +
      '  ·  已出包 ' +
      n.built +
      '/' +
      n.requested +
      (r.verificationRequested ? '  ·  本机首屏有画面 ' + n.rendered + '/' + n.requested : '  ·  未运行游戏'),
    '工程  ' + r.root,
    '本次产物  ' + path.join(r.root, path.dirname(r.manifest)),
    '',
  ]
  if (r.comparison)
    lines.push(
      (r.verificationRequested ? '首屏对照  ' : '出包对照  ') + path.join(r.root, r.comparison),
      'Local report (EN)  ' + path.join(r.root, r.comparisonEnglish),
      r.verificationRequested ? '  网页使用本机浏览器，小游戏使用模拟宿主。请看图核对启动画面，玩法和真机待验证。' : '  仅本机出包。可信游戏可用下方 check --verify 检查首屏。',
      '',
    )
  for (const [from, to] of Object.entries(r.resourceMappings))
    lines.push('发行包资源目录  ' + from + ' → ' + to)
  if (r.externalHosts.length) lines.push('发现外部资源线索，请核对离线可用性和隐私。')
  if (r.warning) lines.push(r.warning)
  for (const i of r.items) {
    const label = i.label
    if (i.status === 'blocked') {
      const loc = i.location
      lines.push(
        label + '  ·  未出包  ' + i.reason,
        '  ' +
          (loc ? '原包线索 ' + loc.file + ' 第 ' + loc.line + ' 行第 ' + loc.column + ' 列。' : '') +
          i.next,
      )
      continue
    }
    const status = {
      rendered: '本机首屏有画面',
      failed: '首屏失败',
      unverified: '首屏待核对',
      'not-run': '未运行',
    }[i.startup.status]
    const binding =
      i.binding === 'configured'
        ? '已填标识，授权待核对'
        : i.binding === 'new-preview'
          ? '可预览新建计划，已有作品请绑定'
          : '待绑定'
    lines.push(label + '  ·  ' + path.basename(i.package) + '  ·  ' + status + '  ·  ' + binding)
    if (i.startup.status !== 'rendered' && i.startup.reason) lines.push('  ' + i.startup.reason)
    for (const notice of i.review || []) lines.push('  请核对  ' + notice)
    if (i.checks.length) lines.push('  上传前  ' + i.checks.join(' · '))
  }
  lines.push(
    '',
    (r.items.some((i) => i.ads) ? '按原工程广告设置构建' : '广告默认关闭') + '。未上传、未提审、未发布。',
  )
  if (r.next.length) {
    lines.push('', '下一步')
    for (const cmd of r.next)
      lines.push('  ' + cmd + (cmd.startsWith('lightfold publish') ? '    # 官方预检和只读核对，不上传' : ''))
  }
  return lines
}
