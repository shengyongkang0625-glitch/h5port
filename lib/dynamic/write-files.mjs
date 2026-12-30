import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readBundle } from '../import.mjs'
import { checkReferences } from '../references.mjs'
import { fail } from './primitives.mjs'

// Early rejection of common extension mismatches. The native tool remains
// responsible for the full image, build or archive format.
function header(ext, bytes) {
  const hex = bytes.subarray(0, 12).toString('hex')
  switch (ext) {
    case '.bmp': return hex.startsWith('424d')
    case '.mov': case '.mp4': return ['ftyp', 'moov', 'wide', 'mdat'].includes(bytes.subarray(4, 8).toString('ascii'))
    case '.png': return hex.startsWith('89504e470d0a1a0a')
    case '.jpeg': case '.jpg': return hex.startsWith('ffd8ff')
    case '.webp': return hex.startsWith('52494646') && hex.endsWith('57454250')
    case '.gif': return /^474946383[79]61/.test(hex)
    case '.xlsx': case '.zip': case '.apk': return hex.startsWith('504b0304')
    case '.html': return !bytes.includes(0) && /^\s*</.test(bytes.toString('utf8'))
    default: return true
  }
}

// Bounded streaming keeps native package uploads out of the JS heap.
// The exact same descriptor supplies the hash and (on dispatch) the copy.
export function fingerprint(file, limit, field = 'file', ext, target, rule) {
  let fd, out
  try {
    if (!fs.lstatSync(file).isFile()) throw Error()
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0))
    const before = fs.fstatSync(fd)
    if (!Number.isSafeInteger(limit) || !before.isFile() || before.size < 1 || before.size > limit) throw Error()
    if (target) out = fs.openSync(target, 'wx', 0o600)
    const hash = createHash('sha256')
    // Archive and single-page validation use the same bytes as the digest.
    // The ZIP validator discards each inflated file after its CRC check.
    const inspect = rule?.maxUnpackedBytes || rule?.singlePage || rule?.codeList
    const buffer = Buffer.allocUnsafe(inspect ? before.size : Math.min(before.size, 1024 * 1024))
    let n = 0
    while (n < before.size) {
      const start = inspect ? n : 0
      const read = fs.readSync(fd, buffer, start, Math.min(buffer.length, before.size - n))
      if (!read) throw Error()
      const bytes = buffer.subarray(start, start + read)
      if (!n && ext && !header(ext, bytes)) throw Error()
      if (!n && rule?.width && (bytes.readUInt32BE(16) !== rule.width || bytes.readUInt32BE(20) !== rule.height))
        fail('INVALID_ARGUMENT', '图片尺寸须为 ' + rule.width + ' × ' + rule.height, [field])
      if ((ext === '.csv' || ext === '.txt') && bytes.includes(0)) throw Error()
      hash.update(bytes)
      if (out !== undefined && fs.writeSync(out, bytes) !== read) throw Error()
      n += read
    }
    if (rule?.maxUnpackedBytes) {
      try {
        readBundle(buffer, 'index.html', rule)
      } catch {
        fail('INVALID_ARGUMENT', '请核对 ZIP 结构、解压上限' + (rule.rootEntry ? '和根目录入口 ' + rule.rootEntry : ''), [field])
      }
    }
    if (rule?.singlePage) {
      try {
        checkReferences(new Map([[rule.fileName, buffer]]))
      } catch {
        fail('INVALID_ARGUMENT', '单文件构建不能引用其他本地文件，请先内联资源', [field])
      }
    }
    if (rule?.codeList && !buffer.toString('utf8').replace(/^\uFEFF/, '').trimEnd()
        .split(/\r?\n/).every((s) => /^[a-zA-Z0-9_-]{1,100}$/.test(s)))
      fail('INVALID_ARGUMENT', '请提供无表头单列文本，每行 1 至 100 个英文字母、数字、下划线或连字符', [field])
    const after = fs.fstatSync(fd)
    if (after.size !== n || after.ctimeMs !== before.ctimeMs || after.mtimeMs !== before.mtimeMs)
      fail('LOCAL_FILE_CHANGED', '读取期间文件已变化，请重新预演', [field])
    return { bytes: n, sha256: hash.digest('hex') }
  } catch (e) {
    if (['INVALID_ARGUMENT', 'LOCAL_FILE_CHANGED'].includes(e.code)) throw e
    fail('INVALID_ARGUMENT', '请提供大小和格式合规的非空普通文件，不接受符号链接', [field])
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
    if (out !== undefined) fs.closeSync(out)
  }
}

export function inspectFile(rule, args, target) {
  const { field, extensions, fileName, maxBytes } = rule
  const file = args[field]
  if (typeof file !== 'string' || !path.isAbsolute(file) || /[\p{Cc}]/u.test(file) ||
      /^[.@-]|[:\\]/.test(path.basename(file)) || (fileName && path.basename(file) !== fileName))
    fail('INVALID_ARGUMENT', '请指定符合 Schema 的文件绝对路径', [field])
  const extension = path.extname(file).toLowerCase()
  if (!extensions.includes(extension)) fail('INVALID_ARGUMENT', '不支持该文件扩展名', [field])
  return { field, extension, ...fingerprint(file, maxBytes, field, extension, target, rule) }
}

export function stageFile(rule, args, expected) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-file-'))
  const dispose = () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2 })
  try {
    const dest = path.join(dir, path.basename(args[rule.field]))
    const copy = inspectFile(rule, args, dest)
    if (copy.sha256 !== expected.sha256 || copy.bytes !== expected.bytes)
      fail('LOCAL_FILE_CHANGED', '文件与计划不符，请重新预演', [rule.field])
    return { args: { ...args, [rule.field]: dest }, dispose }
  } catch (err) {
    dispose()
    throw err
  }
}

export function checkDestination({ field, format }, args) {
  const file = args[field]
  try {
    if (!path.isAbsolute(file) || /[\p{Cc}]/u.test(file) || path.extname(file).toLowerCase() !== '.' + format) throw Error()
    if (!fs.lstatSync(path.dirname(file)).isDirectory()) throw Error()
    const parent = fs.realpathSync(path.dirname(file))
    const st = fs.statSync(parent)
    if (!st.isDirectory() || (process.platform !== 'win32' && (st.mode & 0o002) && !(st.mode & 0o1000))) throw Error()
    fs.accessSync(parent, fs.constants.W_OK)
    const destination = path.join(parent, path.basename(file))
    if (fs.lstatSync(destination, { throwIfNoEntry: false })) throw Error()
    return destination
  } catch {
    fail('INVALID_ARGUMENT', '请指定尚不存在的 .' + format + ' 绝对路径，父目录必须可写', [field])
  }
}

// Only reviewed fields can leave the process, never the full upstream
// envelope. Private results are written only on an explicit, confirmed path.
export async function saveOutput(destination, rule, binding, body) {
  let bytes
  if (rule.format === 'png') {
    const text = body.qrText
    if (typeof text !== 'string' || !/^[!-~]{1,1024}$/.test(text)) throw Error('Invalid QR data')
    const { qrImage } = await import('../dy-test-code.mjs')
    bytes = qrImage(text)
  } else {
    const value = {}
    for (const [key, source] of Object.entries(binding.privateFields)) {
      const v = source.split('.').reduce((o, k) => o && Object.hasOwn(o, k) ? o[k] : undefined, body)
      if (typeof v !== 'string' || !v || v.length > 2048 || /[\s?#@\\]/.test(v)) throw Error('Invalid result')
      if (key !== 'activation_code_oss_key' && !/^https:\/\/[A-Za-z0-9.-]+\//.test(v)) throw Error('Invalid URL')
      value[key] = v
    }
    bytes = Buffer.from(JSON.stringify(value) + '\n')
  }
  fs.writeFileSync(destination, bytes, { flag: 'wx', mode: 0o600 })
  return { field: rule.field, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}
