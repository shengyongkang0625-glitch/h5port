import { childEnvironment } from './provider-tools.mjs'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { hash, assert } from './core.mjs'

const cache = new Map()
const converter = String.raw`
const sharp=require(process.argv[1]), input=sharp('source.webp',{limitInputPixels:24000000})
input.metadata().then(meta=>{
  if(meta.pages>1)throw Error('animated')
  return meta.hasAlpha?input.png().toFile('image.png'):input.jpeg({quality:62}).toFile('image.jpg')
}).catch(()=>process.exit(1))
`
// ImageIO generates a new timestamp in the iCCP profile per conversion.
// Keep the original compressed image payload. Strip generated metadata only.
function canonicalPng(data) {
  const pieces = [data.subarray(0, 8)]
  for (let i = 8; i < data.length; ) {
    const n = data.readUInt32BE(i) + 12
    assert(i + n <= data.length, 'PNG 数据不完整')
    if (!['iCCP', 'tIME', 'eXIf'].includes(data.toString('ascii', i + 4, i + 8)))
      pieces.push(data.subarray(i, i + n))
    i += n
  }
  return Buffer.concat(pieces)
}
function webp(bytes) {
  const key = hash(bytes)
  if (cache.has(key)) return cache.get(key)
  assert(
    bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
    '无效的 WebP 图片',
  )
  assert(!(bytes.toString('ascii', 12, 16) === 'VP8X' && bytes[20] & 2), '动画 WebP 请先拆为序列帧')
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-img-'))
  try {
    fs.writeFileSync(path.join(cwd, 'source.webp'), bytes)
    const run = (cmd, args) =>
      execFileSync(cmd, args, { cwd, env:childEnvironment(), encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] })
    let using = 'sips'
    if (process.platform === 'darwin' && fs.existsSync('/usr/bin/sips')) {
      const meta = run('/usr/bin/sips', [
        '-g',
        'hasAlpha',
        '-g',
        'pixelWidth',
        '-g',
        'pixelHeight',
        'source.webp',
      ])
      const alpha = /hasAlpha:\s*yes/i.test(meta)
      assert(
        /hasAlpha:\s*(yes|no)/i.test(meta) &&
          Number(meta.match(/pixelWidth:\s*(\d+)/)?.[1]) *
            Number(meta.match(/pixelHeight:\s*(\d+)/)?.[1]) <=
            24000000,
        '图片尺寸无效或超过 2400 万像素',
      )
      run('/usr/bin/sips', [
        '-s',
        'format',
        ...(alpha ? ['png'] : ['jpeg', '-s', 'formatOptions', '42']),
        'source.webp',
        '--out',
        alpha ? 'image.png' : 'image.jpg',
      ])
    } else {
      using = 'sharp'
      let mod
      try {
        mod = createRequire(import.meta.url).resolve('sharp')
      } catch {
        throw Error('微信资源兼容转换需要在 CLI 旁安装 sharp，请在安装 lightfold 的同一项目执行 npm i sharp')
      }
      run(process.execPath, ['-e', converter, mod])
    }
    const ext = fs.existsSync(path.join(cwd, 'image.png')) ? '.png' : '.jpg'
    const file = fs.readFileSync(path.join(cwd, 'image' + ext))
    const data = ext === '.png' && using === 'sips' ? canonicalPng(file) : file
    assert(data.length > 0, '图片转换结果为空')
    const out = { data, ext, using }
    if (cache.size < 32 && data.length < 2 * 1024 ** 2) cache.set(key, out)
    return out
  } catch (e) {
    if (e.code === 'ENOENT' || e.status != null || e.signal)
      throw Error('WebP 本地转换失败，请检查格式、像素数和转换器')
    throw e
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true })
  }
}

export function adaptImages(channel, assets, transforms, warnings) {
  const renames = new Map()
  if (channel !== 'wechat') return renames
  for (const [name, bytes] of [...assets]) {
    if (!/\.webp$/i.test(name)) continue
    const { data, ext, using } = webp(bytes)
    const dest = name.slice(0, -5) + '.lightfold' + ext
    assert(!assets.has(dest), '图片转换目标冲突 ' + dest)
    assets.set(dest, data)
    assets.delete(name)
    renames.set(name, dest)
    transforms.push({
      action: 'webp-convert',
      from: name,
      to: dest,
      using,
      bytes: data.length,
      sha256: hash(data),
    })
  }
  if (renames.size)
    warnings.push(
      '为避免微信离线编译遗漏 WebP，已将含透明通道的图片转为 PNG，其余转为有损 JPEG。请检查细节与包体',
    )
  return renames
}
