import fs from 'node:fs'
import path from 'node:path'
import { crc32 } from 'node:zlib'
import { assert, channels, hash, local } from './core.mjs'
import { compile } from './build.mjs'
import { adIssues } from './diagnose.mjs'
import { parse } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'

const fields = {
  title: '名称',
  summary: '一句话简介',
  description: '游戏介绍',
  category: '类型',
  controls: '操作说明',
  orientation: '屏幕方向',
  releaseNotes: '版本说明',
  locale: '语言',
  privacyUrl: '隐私政策链接',
  supportEmail: '客服邮箱',
}
const reviews = {
  qualification: '核对当前主体、地区和游戏类别适用的资质与备案要求',
  rights: '核对游戏、素材授权和渠道发行范围',
  privacy: '核对数据采集、广告、隐私披露和适龄提示',
}
const emptyAssets = { icon: '', cover: '', screenshots: [], video: '' }
const object = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const encode = (v) => JSON.stringify(v, null, 2) + '\n'
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false })
const sensitiveName =
  /(?:^|[/. _-])(?:credentials?|password|private[-_]?key|secret|token|id_rsa|\.env|service[-_]?account)(?:[/. _-]|$)|\.(?:pem|key|p12|pfx|crt|env|sqlite|log|keystore)(?:\.|$)/i
const sensitiveText =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:access[_-]?token|client[_-]?secret|app[_-]?secret|private[_-]?key|password)["']?\s*[:=]\s*(?:"[^"\r\n]{6,}"|'[^'\r\n]{6,}'|\x60[^\x60\r\n]{6,}\x60|[a-z0-9._+%~/-]{6,}(?![a-z0-9._+%~/(~-]))|\bBearer\s+[A-Za-z0-9._~-]{12,}|https?:\/\/[^/\s]+:[^/\s]+@/i
// Input widgets may store the boolean result of comparing the type with "password".
// Only mask that exact JS literal, never similar text in comments or embedded data.
function maskInputComparisons(source) {
  if (!/['"]password['"]\s*==/.test(source)) return source
  const positions = new Set()
  try {
    const tree = parse(source, {
      ecmaVersion: 'latest',
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
    })
    walk(tree, ({ type, operator, left, right }) => {
      if (type !== 'AssignmentExpression' || operator !== '=') return
      if (left.type !== 'MemberExpression' || left.computed) return
      if (
        /^(?:password|[\w$]+Password)$/.test(left.property.name) &&
        right.type === 'BinaryExpression' &&
        ['==', '==='].includes(right.operator) &&
        right.left.value === 'password'
      )
        positions.add(right.left.start)
    })
  } catch {
    return source
  }
  return source.replace(/['"]password['"]/g, (literal, i) => (positions.has(i) ? '""' : literal))
}

// Literal, embedded URL and unquoted configuration values still go through the scanner.
export function sensitiveSource(name, value) {
  if (/\.[cm]?js$/i.test(name)) {
    value = maskInputComparisons(value)
      .replace(/\b[A-Za-z_$][\w$]*\.TYPE_PASSWORD\s*=\s*(['"])password\1(?=\s*[,;])/g, '')
      .replace(/\?\s*this\.[\w$]+Password\s*:\s*this\.[a-zA-Z_$][\w$]*(?=\s*[,);])/g, '')
      .replace(/\b((?:var|let|const)\s+)(password)\s*=\s*[a-zA-Z_$][\w$]*\.\2\s*;/g, '')
      .replace(/(^\s*\* [^\r\n]*?[?&])password=(?:secret|example)(?=['"&\s])/gm, '$1')
  }
  return sensitiveText.test(value)
}
const imageExt = /\.(png|jpe?g|webp)$/i

function safe(root, name) {
  assert(
    typeof name === 'string' &&
      !/[\\:\x00-\x1f]/.test(name) &&
      name.split('/').every((part) => part && !part.startsWith('.') && !/[. ]$/.test(part)),
    '请使用项目内普通相对路径，不能含隐藏目录、反斜杠或上级目录',
  )
  const file = local(root, name)
  // existsSync also returns false for dangling symlinks.
  for (let part = file; part !== path.resolve(root); part = path.dirname(part))
    assert(!stat(part)?.isSymbolicLink(), '不能使用符号链接')
  return file
}
function separate(p, dir) {
  const inputs = [
    p.src,
    ...[p.cfg.canvasRoot, ...p.all.map((c) => p.cfg.channels[c].project)]
      .filter(Boolean)
      .map((key) => local(p.root, key)),
  ]
  assert(
    !inputs.some((x) => {
      const a = dir.normalize().toLowerCase(),
        b = x.normalize().toLowerCase()
      return a === b || a.startsWith(b + path.sep) || b.startsWith(a + path.sep)
    }),
    '资料与输出目录必须和游戏资源目录分开',
  )
}
function scan(p, dir) {
  assert(/^(listing|assets)(?:\/|$)/.test(dir), 'assetDir 仅支持 listing/ 或 assets/ 内的目录')
  const folder = safe(p.root, dir)
  separate(p, folder)
  const found = { ...emptyAssets, screenshots: [] }
  if (!stat(folder)) return found
  assert(stat(folder).isDirectory(), '素材目录无效')
  for (const file of fs.readdirSync(folder).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
    if (file === '.DS_Store') continue
    const name = dir + '/' + file
    assert(!sensitiveName.test(name), '素材目录含疑似敏感文件，请移出')
    const info = stat(safe(p.root, name))
    if (info.isDirectory()) {
      if (/^(screenshots?|shots|截图)$/i.test(file)) {
        for (const item of fs
          .readdirSync(path.join(folder, file))
          .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
          if (item === '.DS_Store') continue
          assert(!sensitiveName.test(item), '截图目录含疑似敏感文件，请移出')
          safe(p.root, name + '/' + item)
          if (imageExt.test(item)) found.screenshots.push(name + '/' + item)
        }
      }
      continue
    }
    if (!info.isFile()) continue
    if (imageExt.test(file)) {
      if (/^(icon|logo|图标)/i.test(file)) found.icon ||= name
      else if (/^(cover|poster|封面|海报)/i.test(file)) found.cover ||= name
      else if (/^(screen|shot|截图|游戏截图)/i.test(file)) found.screenshots.push(name)
    } else if (/^(video|preview|trailer|promo|视频|预告).*\.mp4$/i.test(file)) found.video ||= name
  }
  return found
}

// Read structural dimensions, not filenames or caller-provided claims. No transcoding.
function png(b) {
  if (b.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return
  let data = false
  for (let i = 8; i + 12 <= b.length; ) {
    const size = b.readUInt32BE(i),
      end = i + 8 + size
    if (end + 4 > b.length || b.readUInt32BE(end) !== crc32(b.subarray(i + 4, end))) return
    const type = b.toString('latin1', i + 4, i + 8)
    if (i === 8 && (type !== 'IHDR' || size !== 13)) return
    if (type === 'IDAT' && size) data = true
    if (type === 'IEND' && !size && data && end + 4 === b.length)
      return [b.readUInt32BE(16), b.readUInt32BE(20)]
    i = end + 4
  }
}
function jpeg(b) {
  if (b.length < 20 || b.readUInt16BE(0) !== 0xffd8 || b.readUInt16BE(b.length - 2) !== 0xffd9) return
  let dims
  for (let i = 2; i + 4 < b.length && b[i] === 255; ) {
    while (b[i] === 255) i++
    const type = b[i++],
      size = b.readUInt16BE(i)
    if (size < 2 || i + size > b.length - 2) return
    if ([192, 193, 194].includes(type) && size >= 8) dims = [b.readUInt16BE(i + 5), b.readUInt16BE(i + 3)]
    if (type === 218 && i + size < b.length - 2) return dims
    i += size
  }
}
function webp(b) {
  if (
    b.length < 30 ||
    b.toString('latin1', 0, 4) !== 'RIFF' ||
    b.readUInt32LE(4) + 8 !== b.length ||
    b.toString('latin1', 8, 12) !== 'WEBP' ||
    b.readUInt32LE(16) + 20 > b.length
  )
    return
  const kind = b.toString('latin1', 12, 16)
  if (kind === 'VP8X' && b.length > 30) return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
  if (kind === 'VP8L' && b[20] === 47)
    return [1 + (b.readUInt16LE(21) & 16383), 1 + ((b.readUInt32LE(21) >>> 14) & 16383)]
  if (kind === 'VP8 ' && b.readUIntBE(23, 3) === 0x9d012a)
    return [b.readUInt16LE(26) & 16383, b.readUInt16LE(28) & 16383]
}
function* boxes(b) {
  for (let i = 0; i + 8 <= b.length; ) {
    let n = b.readUInt32BE(i) || b.length - i
    const header = n === 1 ? 16 : 8
    if (n === 1) n = Number(b.readBigUInt64BE(i + 8))
    if (n < header || i + n > b.length) throw Error('MP4 容器损坏')
    yield [b.toString('latin1', i + 4, i + 8), b.subarray(i + header, i + n)]
    i += n
  }
}
function mp4(b) {
  let ftyp = false,
    mdat = false,
    dims
  for (const [name, body] of boxes(b)) {
    if (name === 'ftyp' && body.length >= 8) ftyp = true
    if (name === 'mdat' && body.length) mdat = true
    if (name !== 'moov') continue
    for (const [key, track] of boxes(body)) {
      if (key !== 'trak') continue
      let tk,
        video = false
      for (const [kind, box] of boxes(track)) {
        if (kind === 'tkhd') tk = box
        if (kind === 'mdia')
          for (const [id, meta] of boxes(box))
            if (id === 'hdlr' && meta.toString('latin1', 8, 12) === 'vide') video = true
      }
      if (tk && video) {
        const matrix = tk[0] === 1 ? 52 : 40
        const w = tk.readUInt16BE(matrix + 36),
          h = tk.readUInt16BE(matrix + 40)
        dims = tk.readInt32BE(matrix) === 0 && tk.readInt32BE(matrix + 4) !== 0 ? [h, w] : [w, h]
      }
    }
  }
  if (ftyp && mdat) return dims
}
function media(p, role, file, index, budget) {
  assert(
    typeof file === 'string' && /^(?:listing|assets)\//.test(file) && !sensitiveName.test(file),
    '请选 listing/ 或 assets/ 下的普通素材，禁止敏感文件',
  )
  const full = safe(p.root, file)
  separate(p, full)
  const info = stat(full)
  assert(info?.isFile() && info.nlink === 1, '找不到素材或使用了链接')
  const ext = path.extname(file).slice(1).toLowerCase()
  assert(role === 'video' ? ext === 'mp4' : imageExt.test(file), '图片限 PNG、JPEG、WebP，视频限 MP4')
  budget.bytes += info.size
  assert(
    info.size <= (role === 'video' ? 128 : 20) * 1024 ** 2 && budget.bytes <= 240 * 1024 ** 2,
    '超出本地预算，图片 20 MiB、视频 128 MiB、合计 240 MiB',
  )
  const b = fs.readFileSync(full)
  assert(
    !b.includes('PRIVATE KEY-----') &&
      !b.includes('-----BEGIN OPENSSH') &&
      !sensitiveText.test(b.toString('latin1', 0, Math.min(b.length, 1048576))),
    '素材含疑似密钥，请移除',
  )
  let dims
  try {
    dims = { png, jpg: jpeg, jpeg, webp, mp4 }[ext](b)
  } catch {}
  assert(
    dims?.every((n) => n > 0 && n <= 65535),
    '文件格式与扩展名不符、损坏或无法读取尺寸',
  )
  const [width, height] = dims
  const base = role === 'screenshots' ? 'screenshot-' + String(index + 1).padStart(2, '0') : role
  return {
    body: b,
    entry: { role, file: 'assets/' + base + '.' + ext, width, height, bytes: b.length, sha256: hash(b) },
  }
}

function initialize(p, config) {
  assert(!stat(config), 'listing.json 已存在，不覆盖。请运行 listing check')
  const found = scan(p, 'listing')
  const data = {
    schemaVersion: 1,
    ...Object.fromEntries(Object.keys(fields).map((key) => [key, ''])),
    title: p.cfg.name,
    orientation: p.cfg.orientation,
    tags: [],
    assetDir: 'listing',
    assets: emptyAssets,
    channels: Object.fromEntries(
      p.targets.map((c) => [
        c,
        {
          reviewedVersion: '',
          qualification: 'pending',
          rights: 'pending',
          privacy: 'pending',
        },
      ]),
    ),
  }
  fs.mkdirSync(path.join(p.root, 'listing'), { recursive: true, mode: 0o700 })
  fs.writeFileSync(config, encode(data), { flag: 'wx', mode: 0o600 })
  return {
    ok: true,
    config,
    found,
    uploaded: false,
    next: '补充 listing.json 和 listing/ 素材，运行 lightfold listing check',
  }
}

function review(p, db, c, config, out) {
  const { id, version, orientation } = p.cfg
  const target = channels[c],
    app = p.cfg.channels[c],
    override = config.channels[c] ?? {}
  assert(
    object(override) && object(config.assets ?? {}) && object(override.assets ?? {}),
    '渠道和 assets 必须是对象',
  )
  const issues = [],
    warnings = [],
    assets = [],
    metadata = {},
    checks = {}
  const data = { ...config, ...override }
  for (const [key, label] of Object.entries(fields)) {
    const text = typeof data[key] === 'string' ? data[key].trim() : ''
    if (!text && (!['privacyUrl', 'supportEmail', 'locale', 'releaseNotes'].includes(key) || data[key]))
      issues.push('填写 ' + key + '（' + label + '）')
    metadata[key] = text
  }
  if (metadata.orientation !== orientation)
    issues.push('资料方向与 h5port.json 的 ' + orientation + ' 不符')
  if (metadata.title !== p.cfg.name)
    warnings.push('渠道展示名与项目名不同，构建和发布仍使用 h5port.json 的名称')
  if (metadata.privacyUrl) {
    const u = URL.parse(metadata.privacyUrl)
    if (u?.protocol !== 'https:' || u.username || u.password || u.search || u.hash) {
      issues.push('privacyUrl 请填无凭据、查询参数和片段的 HTTPS 地址')
      metadata.privacyUrl = ''
    }
  }
  if (metadata.supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(metadata.supportEmail))
    issues.push('请核对 supportEmail 格式')
  if (Array.isArray(data.tags) && data.tags.every((tag) => typeof tag === 'string' && tag.trim()))
    metadata.tags = [...new Set(data.tags.map((v) => v.trim()))]
  else issues.push('tags 请填字符串数组')
  checks.reviewedVersion = override.reviewedVersion === version ? version : null
  if (!checks.reviewedVersion)
    issues.push('人工核对完成后记录 channels.' + c + '.reviewedVersion 为 ' + version)
  for (const [key, label] of Object.entries(reviews)) {
    checks[key] = ['reviewed', 'not-applicable'].includes(override[key]) ? override[key] : 'pending'
    if (checks[key] === 'pending') issues.push('channels.' + c + '.' + key + ' 待人工' + label)
  }
  const dir = data.assetDir ?? 'listing'
  const found = scan(p, dir)
  const custom = scan(p, dir + '/' + c)
  const budget = { bytes: 0 }
  const seen = new Set()
  function write(file, body) {
    if (out) fs.writeFileSync(path.join(out, c, file), body, { flag: 'wx', mode: 0o600 })
  }
  if (out) fs.mkdirSync(path.join(out, c, 'assets'), { recursive: true, mode: 0o700 })
  for (const role of Object.keys(emptyAssets)) {
    const auto = custom[role].length ? custom[role] : found[role]
    const shared = config.assets?.[role]
    const fallback = override.assetDir || shared?.length === 0 || shared == null ? auto : shared
    const value = override.assets?.[role] ?? fallback
    const list = role === 'screenshots' ? value : value === '' ? [] : [value]
    if (!Array.isArray(list) || list.length > 100) {
      issues.push('screenshots 应为路径数组，本地最多 100 张')
      continue
    }
    for (const [index, file] of list.entries()) {
      let asset
      try {
        asset = media(p, role, file, index, budget)
      } catch (e) {
        issues.push(role + '[' + index + '] ' + e.message)
        continue
      }
      const { width, height, sha256 } = asset.entry
      if (role === 'icon' && width !== height) issues.push('请准备方形图标，当前 ' + width + '×' + height)
      if (role === 'screenshots') {
        if (width === height || height > width !== (orientation === 'portrait'))
          issues.push(asset.entry.file + ' 与游戏方向不一致')
        if (seen.has(sha256)) issues.push(asset.entry.file + ' 与之前截图重复')
        seen.add(sha256)
      }
      if (!out) asset.entry.source = file
      write(asset.entry.file, asset.body)
      assets.push(asset.entry)
    }
  }
  const icon = assets.find((x) => x.role === 'icon')
  if (!icon) issues.push('补充图标 icon')
  if (!seen.size) issues.push('补充至少一张游戏截图 screenshots')
  if (c === 'douyin') {
    if (orientation !== 'portrait') issues.push('当前小站适配器只处理竖屏')
    if ([...p.cfg.name].length > 30) issues.push('当前小站适配器检查项目名称最多 30 字')
    if (!app.taskId || app.cover) {
      const cover = assets.find((x) => x.role === 'cover')
      if (!cover || cover.width >= cover.height || cover.bytes > 10485760 || /webp$/.test(cover.file))
        issues.push('小站请提供竖版 PNG/JPEG 封面，最多 10 MiB')
      if (!app.cover || !cover || !sameFile(p, app.cover, cover))
        issues.push('在 h5port.json 设置 channels.douyin.cover，与交接封面保持一致')
    }
  }
  if (c === 'quickgame' && (!icon || !app.icon || !sameFile(p, app.icon, icon)))
    issues.push('在 h5port.json 设置 channels.quickgame.icon，与交接图标保持一致')
  if (target.format === 'h5' && p.cfg.exclusiveWeb && p.cfg.exclusiveWeb !== c)
    issues.push('与项目的网页独家配置冲突，核对前请勿对外交接')
  let pkg = null,
    compiled
  try {
    const a = compile(p, db, c)
    assert(!a.info.conversion?.rooms, '仅允许本机双窗口验证，小游戏尚未接入正式联机服务')
    for (const [name, body] of a.files) {
      assert(
        !sensitiveName.test(name) &&
          !/^(listing\.json|listing\/)/i.test(name) &&
          !Buffer.from(body).includes('PRIVATE KEY-----') &&
          (!/\.(?:json|html?|[cm]?js|txt)$/i.test(name) || !sensitiveSource(name, body.toString())),
        '疑似敏感内容或误放发行资料，请移除后再交接。文件 ' +
          (sensitiveName.test(name) ? '（名称已隐藏）' : name),
      )
    }
    if (target.format === 'mini' && a.files.has('game.json')) {
      const actual = JSON.parse(a.files.get('game.json').toString()).deviceOrientation
      if (actual && actual !== orientation) issues.push('小游戏 game.json 方向与项目不符')
    }
    warnings.push(...a.info.warnings)
    if (a.info.requestedAds) issues.push(...adIssues(p, c, a.info))
    if (c === 'leyuan' && app.reviewedSha256 && app.reviewedSha256 !== a.info.sha256)
      issues.push('233 已审摘要与本次 ZIP 不符')
    const { kind, sha256, bytes, ads, opsRev } = a.info
    pkg = { file: c + '-' + version + '.zip', kind, sha256, bytes, ads, opsRev }
    compiled = a.zip
  } catch (e) {
    issues.push(
      '未附游戏包，请运行 lightfold build --to ' +
        c +
        ' 排查。' +
        (sensitiveText.test(e.message) || /JSON|Unexpected token/.test(e.message)
          ? '检查配置和敏感内容'
          : e.message),
    )
  }
  if (pkg) write(pkg.file, compiled)
  const next = [
    ...(issues.length ? ['补齐或修复下列待办，再执行 lightfold listing check --to ' + c] : []),
    '由负责人核对平台后台当前资质、文案、素材规格、账号权限与分发范围。真机验收后再决定是否提交。',
    'lightfold doctor --to ' + c,
    c === 'taptap'
      ? '广告为可选项。先核对奖励玩法和平台资格，未满足条件时保留免费玩法。'
      : target.route,
  ]
  const item = {
    game: id,
    version,
    channel: c,
    label: target.label,
    orientation,
    metadata,
    checks,
    status: issues.length ? 'draft' : 'local-checked',
    uploaded: false,
    account: '未查验',
    package: pkg,
    assets,
    issues,
    warnings,
    next,
    url: target.url,
  }
  if (out) {
    const manifest = encode(item)
    const guide =
      [
        target.label + ' · ' + version + ' · ' + (issues.length ? '待补草案' : '本地检查通过，待人工复核'),
        '未上传、未提审。人工核对状态由填写者提供。',
        ...next,
        target.url,
        ...issues.map((i) => '待办  ' + i),
        ...warnings.map((w) => '提示  ' + w),
      ]
        .filter(Boolean)
        .join('\n') + '\n'
    write('manifest.json', manifest)
    write('NEXT.txt', guide)
    write(
      'SHA256SUMS',
      [
        ...assets,
        pkg,
        { file: 'manifest.json', sha256: hash(manifest) },
        { file: 'NEXT.txt', sha256: hash(guide) },
      ]
        .filter(Boolean)
        .map((x) => x.sha256 + '  ' + x.file + '\n')
        .join(''),
    )
  }
  return item
}

function sameFile(p, file, asset) {
  try {
    const full = safe(p.root, file)
    const info = stat(full)
    return info?.isFile() && info.size === asset.bytes && hash(fs.readFileSync(full)) === asset.sha256
  } catch {
    return false
  }
}

export function listing(p, db, action, opts = {}) {
  assert(['init', 'check', 'pack'].includes(action), '请使用 listing init、check 或 pack')
  assert(!opts.out || action === 'pack', '仅 listing pack 可传 --out')
  const file = safe(p.root, 'listing.json')
  if (action === 'init') return initialize(p, file)
  const info = stat(file)
  assert(
    info?.isFile() && info.nlink === 1 && info.size <= 262144,
    '请先运行 listing init，或核对 listing.json 文件（最多 256 KiB）',
  )
  let config
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    throw Error('listing.json 不是有效 JSON')
  }
  assert(config?.schemaVersion === 1 && object(config.channels), '请核对 listing.json 格式和 schemaVersion')
  assert(
    !sensitiveText.test(JSON.stringify(config)) && !sensitiveText.test(JSON.stringify(p.cfg)),
    '资料或项目配置中发现疑似凭据，请移除后重试',
  )
  let output
  if (action === 'pack') {
    const dir = opts.out ?? 'handoff/' + p.cfg.id + '-' + p.cfg.version + '-' + Date.now()
    output = safe(p.root, dir)
    separate(p, output)
    assert(
      !stat(output) && !/^(listing|assets)(\/|$)/i.test(dir),
      '请使用项目内未占用的输出目录，避开 listing 和 assets',
    )
    fs.mkdirSync(path.dirname(output), { recursive: true, mode: 0o700 })
    fs.mkdirSync(output, { mode: 0o700 })
  }
  try {
    const items = p.targets.map((c) => review(p, db, c, config, output))
    const complete = items.every((item) => item.status === 'local-checked')
    const result = {
      ok: complete || (!!output && items.every((item) => item.package)),
      packaged: items.filter((item) => item.package).length,
      missingPackages: items.filter((item) => !item.package).map((item) => item.channel),
      complete,
      game: p.cfg.id,
      version: p.cfg.version,
      uploaded: false,
      items,
    }
    if (output)
      fs.writeFileSync(path.join(output, 'manifest.json'), encode(result), { flag: 'wx', mode: 0o600 })
    return { ...result, output }
  } catch (e) {
    if (output) fs.rmSync(output, { recursive: true, force: true })
    throw e
  }
}

export function listingText(result) {
  const ready = result.items.filter((i) => i.status === 'local-checked').length
  const n = result.items.length
  const lines = [
    '交接资料  ·  已出包 ' + result.packaged + '/' + n + '  ·  本地资料齐备 ' + ready +
      '/' + n + '  ·  待补草案 ' + (n - ready) + '  ·  未上传、未提审',
  ]
  for (const i of result.items) {
    lines.push(i.label + '  ·  ' + (i.package ? '已出包' : '缺包') +
      '  ·  ' + (i.issues.length ? i.issues.length + ' 项待办' : '待人工复核'))
    if (result.output) lines.push('  ' + path.relative(process.cwd(), path.join(result.output, i.channel, 'NEXT.txt')))
    else for (const issue of i.issues) lines.push('  ' + issue)
    for (const warning of i.warnings) lines.push('  提醒  ' + warning)
  }
  return lines.join('\n')
}
