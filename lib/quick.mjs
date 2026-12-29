import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { crc32, deflateSync, inflateRawSync } from 'node:zlib'

const execute = promisify(execFile)
function check(ok, msg) {
  if (!ok) throw Error(msg)
}
const signature = Buffer.from('89504e470d0a1a0a', 'hex')
const u32 = (n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}

// Original placeholder for a debug build. Supply an approved icon before distribution.
function debugIcon() {
  const size = 256,
    pixels = Buffer.alloc(size * (size * 3 + 1))
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = Math.abs(x - 128),
        dy = Math.abs(y - 128)
      const star = Math.sqrt(dx) + Math.sqrt(dy) < 10
      const orbit = Math.abs(Math.hypot(x - 128, y - 128) - 93) < 3
      const dot = Math.hypot(x - 196, y - 64) < 15
      pixels.writeUIntBE(
        dot ? 0xffc477 : star ? 0x69f8d1 : orbit ? 0x607aca : 0x0c1530,
        y * (size * 3 + 1) + 1 + x * 3,
        3,
      )
    }
  function chunk(kind, body) {
    const data = Buffer.concat([Buffer.from(kind), body])
    return Buffer.concat([u32(body.length), data, u32(crc32(data))])
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', Buffer.concat([u32(size), u32(size), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
function iconData(root, icon) {
  if (!icon) return debugIcon()
  check(
    typeof icon === 'string' && /\.png$/i.test(icon) && !path.isAbsolute(icon),
    '快游戏图标需为项目内 PNG',
  )
  let file = path.resolve(root)
  for (const item of icon.split(/[\\/]/)) {
    check(item !== '..' && item, '快游戏图标不能跨目录')
    file = path.join(file, item)
    check(!fs.lstatSync(file).isSymbolicLink(), '快游戏图标不能是符号链接')
  }
  const stat = fs.statSync(file)
  check(stat.isFile() && stat.size <= 4 * 1024 * 1024, '快游戏图标需为不超过 4 MiB 的 PNG')
  const data = fs.readFileSync(file)
  check(
    data.length >= 45 &&
      data.subarray(0, 8).equals(signature) &&
      data.toString('ascii', 12, 16) === 'IHDR' &&
      data.readUInt32BE(16) > 0 &&
      data.readUInt32BE(16) === data.readUInt32BE(20),
    '快游戏图标应为方形 PNG',
  )
  return data
}
function validate(app) {
  check(
    typeof app?.packageName === 'string' &&
      app.packageName.length <= 150 &&
      /^(?:[a-zA-Z][a-zA-Z0-9_]*\.){2,}minigame$/.test(app.packageName),
    '请填写联盟包名，例如 com.example.minigame',
  )
  check(
    Number.isSafeInteger(app.versionCode) && app.versionCode > 0 && app.versionCode <= 2147483647,
    '快游戏 versionCode 需为正整数',
  )
}
export function quickFiles(app, cfg, code, root) {
  validate(app)
  check(typeof code === 'string' && code.trim(), '快游戏入口为空')
  check(['portrait', 'landscape'].includes(cfg.orientation), '请配置横屏或竖屏')
  const manifest = {
    package: app.packageName,
    name: cfg.name,
    icon: '/image/logo.png',
    versionName: cfg.version,
    versionCode: app.versionCode,
    type: 'game',
    minPlatformVersion: 1160,
    allianceVersion: 1300,
    orientation: cfg.orientation,
    deviceOrientation: cfg.orientation,
    config: { logLevel: 'off', debug: false },
  }
  return new Map([
    ['src/game.js', code],
    ['src/manifest.json', JSON.stringify(manifest, null, 2)],
    ['src/image/logo.png', iconData(root, app.icon)],
  ])
}
export function quickCheck(root) {
  const paths = []
  try {
    paths.push(createRequire(path.resolve(root, 'package.json')).resolve('@quick-game/cli/bin/qg'))
  } catch {}
  for (const part of (process.env.PATH || '').split(path.delimiter)) {
    if (path.isAbsolute(part)) paths.push(path.join(part, 'qg'))
  }
  for (const file of paths) {
    try {
      const bin = fs.realpathSync(file)
      const meta = JSON.parse(
        fs.readFileSync(path.resolve(path.dirname(bin), '../package.json'), 'utf8'),
      )
      if (meta.name === '@quick-game/cli' && fs.statSync(bin).isFile()) return bin
    } catch {}
  }
  return null
}

// Verify the content of the RPK emitted by this invocation, including the actual build type.
function verify(bytes, app) {
  const end = bytes.length - 22,
    invalid = '联盟调试 RPK 结构不完整'
  check(end >= 0 && bytes.readUInt32LE(end) === 0x06054b50, invalid)
  let cursor = bytes.readUInt32LE(end + 16),
    manifest
  const entries = new Set()
  while (cursor < end) {
    check(bytes.readUInt32LE(cursor) === 0x02014b50, invalid)
    const length = bytes.readUInt16LE(cursor + 28),
      start = cursor + 46
    const name = bytes.toString('utf8', start, start + length)
    check(
      !entries.has(name) &&
        !name.startsWith('/') &&
        !name.includes('..') &&
        !/\.(pem|key|p12)$/i.test(name),
      invalid,
    )
    entries.add(name)
    if (name === 'manifest.json') {
      const offset = bytes.readUInt32LE(cursor + 42)
      check(bytes.readUInt32LE(offset) === 0x04034b50, invalid)
      const data = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28)
      const compressed = bytes.subarray(data, data + bytes.readUInt32LE(cursor + 20))
      const body =
        bytes.readUInt16LE(cursor + 10) === 8
          ? inflateRawSync(compressed, { maxOutputLength: 65536 })
          : compressed
      check(crc32(body) === bytes.readUInt32LE(cursor + 16), invalid)
      manifest = JSON.parse(body.toString('utf8'))
    }
    cursor = start + length + bytes.readUInt16LE(cursor + 30) + bytes.readUInt16LE(cursor + 32)
  }
  check(
    cursor === end &&
      entries.size === bytes.readUInt16LE(end + 10) &&
      ['main.js', 'game.js', 'alliance_adapter.js', 'image/logo.png'].every((name) => entries.has(name)),
    invalid,
  )
  check(
    manifest?.package === app.packageName &&
      Number(manifest.versionCode) === app.versionCode &&
      Number(manifest.allianceVersion) === 1300 &&
      manifest.buildType === 'dev',
    '联盟调试 RPK 的包名、版本或构建类型不符',
  )
}
export async function quickBuild(root, dir, app) {
  validate(app)
  const tool = quickCheck(root)
  check(tool, '请在项目中安装 @quick-game/cli@1.9.0')
  // Use a fresh workspace. Avoid loading a project's build hooks, keys or an old dist file.
  const work = fs.mkdtempSync(path.join(dir, '.qg-'))
  try {
    for (const item of ['src/game.js', 'src/manifest.json', 'src/image/logo.png']) {
      const source = path.join(dir, item),
        dest = path.join(work, item)
      check(fs.realpathSync(source) === path.join(fs.realpathSync(dir), item), '快游戏输入不得包含链接')
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.copyFileSync(source, dest)
    }
    const config = JSON.parse(fs.readFileSync(path.join(work, 'src/manifest.json'), 'utf8'))
    check(
      config.package === app.packageName && config.versionCode === app.versionCode,
      '快游戏配置与当前包不符',
    )
    const env = {
      PATH: process.env.PATH,
      HOME: work,
      USERPROFILE: work,
      TMPDIR: work,
      CI: '1',
      NO_UPDATE_NOTIFIER: '1',
    }
    try {
      await execute(process.execPath, [tool, 'build'], {
        cwd: work,
        timeout: 120000,
        killSignal: 'SIGKILL',
        maxBuffer: 4 * 1024 * 1024,
        env,
      })
    } catch {
      throw Error('联盟调试打包失败，请核对 @quick-game/cli 版本与 src/game.js')
    }
    const file = path.join(work, 'dist', app.packageName + '.rpk')
    check(
      fs.existsSync(file) && fs.lstatSync(file).isFile(),
      '未找到新生成的联盟 RPK，请核对构建日志和 manifest.json',
    )
    const bytes = fs.readFileSync(file)
    verify(bytes, app)
    return bytes
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}
