import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { deflateRawSync, crc32 } from 'node:zlib'

export const home = fileURLToPath(new URL('../', import.meta.url))
import { channels } from './catalog.mjs'
export { channels }
export const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}
export const read = (p) => fs.readFileSync(p, 'utf8')
export const json = (p) => JSON.parse(read(p))
export const hash = (d) => createHash('sha256').update(d).digest('hex')
export const ver = (v) => typeof v === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v)
export const numeric = (s) => typeof s === 'string' && /^[1-9]\d{0,22}$/.test(s)
export const slug = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9_-]{1,46}$/.test(s)
export const validDay = (s) =>
  typeof s === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  !isNaN(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s)
export const day = (timestamp = Date.now()) => new Date(timestamp + 28800000).toISOString().slice(0, 10)
export const dateBefore = (n, end = day()) => day(Date.parse(end) - n * 86400000)
export function atomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.' + randomUUID()
  fs.writeFileSync(tmp, content, { flag: 'wx', mode: 0o600 })
  fs.renameSync(tmp, file)
}
import { importGame } from './import.mjs'
export function init(root, source) {
  fs.mkdirSync(root, { recursive: true })
  const dest = path.join(root, 'h5port.json')
  assert(!fs.existsSync(dest), '项目已存在，不覆盖 h5port.json')
  let imported
  if (source) {
    imported = importGame(root, source)
    const cfg = json(path.join(home, 'starter/h5port.json'))
    const key = path
      .basename(root)
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .slice(0, 46)
    cfg.id = slug(key) ? key : 'game-' + hash(root).slice(0, 9)
    cfg.name = imported.title || '我的游戏'
    cfg.source = imported.src
    cfg.channels.bilibili.slug = cfg.id
    delete cfg.canvas
    cfg.channels = Object.fromEntries(
      Object.entries(cfg.channels).filter(([c]) => channels[c].format === 'h5'),
    )
    atomic(dest, JSON.stringify(cfg, null, 2) + '\n')
  } else {
    assert(
      !fs.existsSync(path.join(root, 'web')) && !fs.existsSync(path.join(root, 'reports.json')),
      '已有文件。接入已有项目请使用 init --source <目录>',
    )
    for (const name of ['web', 'reports.json', 'h5port.json'])
      fs.cpSync(path.join(home, 'starter', name), path.join(root, name), {
        recursive: true,
        errorOnExist: true,
        force: false,
      })
  }
  return { config: dest, imported, next: 'lightfold doctor --root ' + JSON.stringify(root) }
}
export function local(root, relative) {
  assert(typeof relative === 'string' && relative && !path.isAbsolute(relative), '路径必须相对于项目目录')
  const full = path.resolve(root, relative)
  assert(full.startsWith(root + path.sep), '禁止跨目录读取或打包整个项目')
  let cur = root
  for (const part of path.relative(root, full).split(path.sep)) {
    cur = path.join(cur, part)
    if (fs.existsSync(cur)) assert(!fs.lstatSync(cur).isSymbolicLink(), '禁止符号链接 ' + part)
  }
  return full
}
export function project(root, filter) {
  const cfg = json(path.join(root, 'h5port.json'))
  assert(
    !cfg.exclusiveWeb || channels[cfg.exclusiveWeb]?.format === 'h5',
    'exclusiveWeb 需填已知的 H5 渠道名',
  )
  assert(slug(cfg.id) && ver(cfg.version), '游戏 id 请用小写字母、数字、_ 或 -，版本用 x.y.z')
  assert(
    typeof cfg.name === 'string' && cfg.name.trim() && cfg.name.length <= 60 && !/^[-]/.test(cfg.name),
    '游戏名称不合法',
  )
  assert(['portrait', 'landscape'].includes(cfg.orientation), 'orientation 应为 portrait 或 landscape')
  const all = Object.keys(cfg.channels)
  assert(
    all.length &&
      all.every(
        (k) => Object.hasOwn(channels, k) && cfg.channels[k] && typeof cfg.channels[k] === 'object',
      ),
    '请检查 channels 配置',
  )
  const targets = filter ? filter.split(',') : all
  assert(
    targets.length && targets.every((k) => all.includes(k)) && new Set(targets).size === targets.length,
    '渠道无效或重复，可选 ' + all.join(','),
  )
  const state = local(root, '.h5port/' + cfg.id)
  const src = local(root, cfg.source)
  assert(!src.startsWith(path.join(root, '.h5port')), '不可打包状态目录')
  fs.mkdirSync(state, { recursive: true, mode: 0o700 })
  return { root, cfg, src, state, targets, all }
}
export function collectFiles(root) {
  const files = new Map()
  let size = 0
  function visit(prefix) {
    for (const item of fs
      .readdirSync(path.join(root, prefix), { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = prefix + item.name
      if (
        item.name === '.DS_Store' ||
        (['.gitkeep', '.nojekyll'].includes(item.name) &&
          item.isFile() &&
          fs.statSync(path.join(root, name)).size === 0)
      )
        continue
      assert(
        !item.name.startsWith('.') && !/[\\\x00-\x1f]/.test(name) && !item.isSymbolicLink(),
        '请移除隐藏文件、链接或异常文件名 ' + name,
      )
      assert(
        !/^(node_modules|h5port\.json|project\.private\.config\.json|credentials?\.json|package(-lock)?\.json)$/i.test(
          item.name,
        ) && !/\.(pem|p12|key|pfx|crt|map|env|sqlite|log|tgz)$/i.test(name),
        '发布目录含敏感文件或开发文件 ' + name,
      )
      if (item.isDirectory()) {
        visit(name + '/')
        continue
      }
      assert(item.isFile(), '未知文件 ' + name)
      const file = path.join(root, name)
      size += fs.statSync(file).size
      assert(size <= 240 * 1024 ** 2 && files.size < 12000, '超出本地打包预算（240 MiB / 12000 文件）')
      const data = fs.readFileSync(file)
      assert(
        !data.includes('-----BEGIN PRIVATE KEY-----') && !data.includes('-----BEGIN RSA PRIVATE KEY-----'),
        '发现私钥 ' + name,
      )
      files.set(name, data)
    }
  }
  visit('')
  return files
}
// Classic ZIP, UTF-8 names, fixed DOS date. No dependency on system zip or filesystem mtimes.
export function archive(files, prefix = '') {
  let offset = 0
  const data = [],
    index = []
  for (const key of [...files.keys()].sort()) {
    const name = Buffer.from(prefix + key),
      raw = Buffer.from(files.get(key)),
      packed = deflateRawSync(raw)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(0x800, 6)
    head.writeUInt16LE(8, 8)
    head.writeUInt16LE(33, 12)
    head.writeUInt32LE(crc32(raw), 14)
    head.writeUInt32LE(packed.length, 18)
    head.writeUInt32LE(raw.length, 22)
    head.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    entry.writeUInt16LE(20, 4)
    head.copy(entry, 6, 4, 30)
    entry.writeUInt32LE(offset, 42)
    index.push(entry, name)
    data.push(head, name, packed)
    offset += head.length + name.length + packed.length
  }
  const central = Buffer.concat(index),
    end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(files.size, 8)
  end.writeUInt16LE(files.size, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...data, central, end])
}
