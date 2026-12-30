import fs from 'node:fs'
import path from 'node:path'
import { inflateRawSync, crc32 } from 'node:zlib'
import { assert, atomic, collectFiles, hash, local } from './core.mjs'
const limit = 240 * 1024 ** 2
const utf8 = new TextDecoder('utf-8', { fatal: true })

// Read only a plain, single-volume web distribution. Never extract paths supplied
// by an archive to their final destination before validating the entire bundle.
export function readBundle(bytes, entryName = 'index.html', inspect) {
  const short = (n) => bytes.readUInt16LE(n)
  const word = (n) => bytes.readUInt32LE(n)
  let end = bytes.length - 22
  for (; end >= Math.max(0, bytes.length - 65557); end--)
    if (word(end) === 0x06054b50 && end + 22 + short(end + 20) === bytes.length) break
  assert(end >= Math.max(0, bytes.length - 65557), 'ZIP 目录缺失或损坏')
  let i = word(end + 16)
  const count = short(end + 10),
    central = i
  assert(
    !word(end + 4) && count === short(end + 8) && count > 0 && count <= 12000 && i + word(end + 12) === end,
    '仅支持单卷普通 ZIP，最多 12000 项',
  )
  const files = new Map(),
    paths = new Set()
  let size = 0
  for (let n = 0; n < count; n++) {
    assert(i + 46 <= end && word(i) === 0x02014b50, 'ZIP 目录损坏')
    const flags = short(i + 8),
      method = short(i + 10),
      checksum = word(i + 16),
      packed = word(i + 20),
      len = word(i + 24)
    const nameLength = short(i + 28),
      offset = word(i + 42),
      type = short(i + 40) & 0xf000
    assert(
      !(flags & ~0x080e) && [0, 8].includes(method) && !short(i + 34) && [0, 0x8000, 0x4000].includes(type),
      '不支持加密、链接、特殊文件或该 ZIP 压缩方式',
    )
    const key = bytes.subarray(i + 46, i + 46 + nameLength)
    i += 46 + nameLength + short(i + 30) + short(i + 32)
    assert(i <= end && key.length > 0 && key.length < 2048, 'ZIP 文件名长度异常')
    const name = utf8.decode(key)
    const parts = name.replace(/\/$/, '').split('/')
    const meta = parts[0] === '__MACOSX' || parts.at(-1) === '.DS_Store'
    const ignored =
      entryName === 'index.html' &&
      (['.rec', '.gitkeep'].includes(parts.at(-1)) || (parts.at(-1) === '.nojekyll' && len === 0)) &&
      !name.endsWith('/')
    assert(
      parts.every(
        (v, i) =>
          v &&
          v !== '.' &&
          v !== '..' &&
          (meta || (ignored && i === parts.length - 1) || !v.startsWith('.')) &&
          !/[\\:\x00-\x1f]|[. ]$/.test(v),
      ),
      'ZIP 路径不安全或含隐藏文件',
    )
    const alias = parts.join('/').normalize('NFC').toLowerCase()
    assert(!paths.has(alias), 'ZIP 文件名重复或大小写冲突')
    paths.add(alias)
    assert(
      offset + 30 <= central &&
        word(offset) === 0x04034b50 &&
        flags === short(offset + 6) &&
        method === short(offset + 8) &&
        short(offset + 26) === key.length &&
        key.equals(bytes.subarray(offset + 30, offset + 30 + nameLength)),
      'ZIP 本地文件头不匹配',
    )
    const start = offset + 30 + nameLength + short(offset + 28)
    size += len
    assert(start + packed <= central && size <= (inspect?.maxUnpackedBytes ?? limit), 'ZIP 越界或超过解压上限')
    if (meta || name.endsWith('/')) continue
    const raw = bytes.subarray(start, start + packed)
    const body = method === 8 ? inflateRawSync(raw, { maxOutputLength: Math.max(1, len) }) : raw
    assert(body.length === len && crc32(body) === checksum, 'ZIP 校验失败，请重新导出')
    if (!ignored) files.set(name, inspect ? body.length : body)
  }
  assert(i === end, 'ZIP 目录长度不一致')
  if (inspect) {
    assert(files.size > 0 && (!inspect.rootEntry || files.get(inspect.rootEntry) > 0), 'ZIP 缺少根目录入口')
    return
  }
  let prefix = ''
  if (!files.has(entryName)) {
    const entries = [...files.keys()].filter(
      (k) => k.endsWith('/' + entryName) && (entryName === 'index.html' || k.split('/').length === 2),
    )
    const depth = Math.min(...entries.map((k) => k.split('/').length))
    const roots = entries.filter((k) => k.split('/').length === depth)
    assert(roots.length === 1, '请选择发布 ZIP，根或唯一的游戏目录须含 ' + entryName + '。源码 ZIP 请先构建')
    prefix = roots[0].slice(0, -entryName.length)
    assert(
      [...files.keys()].every((k) => k.startsWith(prefix)),
      '请仅保留游戏所在的顶层目录',
    )
  }
  return new Map([...files].map(([k, v]) => [k.slice(prefix.length), v]))
}

export function importGame(root, source) {
  const relative = path.resolve(root, source)
  const file = fs.existsSync(relative) ? relative : path.resolve(source)
  assert(fs.existsSync(file), '找不到输入文件或目录。可用绝对路径、项目内路径或当前目录路径')
  const meta = fs.lstatSync(file)
  assert(!meta.isSymbolicLink(), '拒绝符号链接')
  const inside = file.startsWith(root + path.sep)
  let files, src, kind
  if (meta.isDirectory()) {
    assert(file !== root && !root.startsWith(file + path.sep), '请选一个独立的发布目录，不能包含项目根目录')
    if (inside) src = path.relative(root, file)
    files = collectFiles(inside ? local(root, src) : file)
    kind = 'directory'
  } else {
    assert(meta.isFile() && meta.size <= limit, '仅支持小于等于 240 MiB 的 HTML 或 ZIP')
    const bytes = fs.readFileSync(inside ? local(root, path.relative(root, file)) : file)
    if (/\.zip$/i.test(file)) {
      kind = 'zip'
      files = readBundle(bytes)
      for (const k of files.keys()) if (/\.(?:css|m?js)\.map$/i.test(k)) files.delete(k)
    } else {
      assert(/\.html?$/i.test(file), '请给独立 HTML、发布 ZIP 或含 index.html 的目录')
      kind = 'html'
      files = new Map([['index.html', bytes]])
    }
  }
  const entry = files.get('index.html')
  assert(entry?.length, '需要入口 index.html')
  const html = utf8.decode(entry)
  if (kind === 'html')
    assert(
      !/<(?:script|img|link|audio|video|source)\b[^>]*?\b(?:src|href)\s*=\s*["'](?![a-z]+:|\/\/|#)[^"']+["']/i.test(
        html,
      ),
      '单文件包含本地外部引用，请改用包含资源的目录或 ZIP',
    )
  const title = html.match(/<title\b[^>]*>\s*([^<]{1,90})<\/title>/i)?.[1].trim()
  if (!src) {
    src = 'web'
    const out = local(root, src)
    assert(!fs.existsSync(out), 'web 目录已存在，请指定一个新项目目录')
    const staging = fs.mkdtempSync(path.join(root, '.import-'))
    try {
      for (const [key, v] of files) atomic(local(staging, key), v)
      collectFiles(staging)
      fs.renameSync(staging, out)
    } finally {
      fs.rmSync(staging, { recursive: true, force: true })
    }
  }
  return {
    src,
    kind,
    files: files.size,
    entryBytes: entry.length,
    entrySha256: hash(entry),
    title: title && !title.startsWith('-') ? title.slice(0, 60) : undefined,
  }
}

// Large classic scripts can be moved byte for byte. Do not reinterpret data:
// URLs (games may parse the base64 manually using atob).
export function slimToy(files, warnings) {
  const page = files.get('index.html').toString()
  if (Buffer.byteLength(page) <= 1048576) return
  const reduced = page.replace(/<script\s*>([\s\S]*?)<\/script\s*>/gi, (whole, body) => {
    if (body.length < 32768 || /\bdocument\.currentScript\b/i.test(body)) return whole
    const key = 'lightfold-inline-' + hash(body).slice(0, 18) + '.js'
    assert(!files.has(key) || files.get(key).toString() === body, 'Toy 脚本文件名冲突')
    files.set(key, body)
    return '<script src="./' + key + '"></script>'
  })
  if (page !== reduced) {
    warnings.push('Toy 已将大段内联脚本原样拆到同目录 JS，请复测加载、音效与首屏')
    files.set('index.html', reduced)
  }
  assert(
    Buffer.byteLength(reduced) <= 1048576,
    'Toy 入口超过 1 MiB，请外置图片、音频或带属性的内联脚本，再通过 channels.bilibili.project 指向精简目录',
  )
}
