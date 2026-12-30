import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fork } from 'node:child_process'
import { PNG } from 'pngjs'
import { cachedWechat } from '../official-tools.mjs'
import { fail, resolveTool } from './tool.mjs'

// Only the external npm installation or the reviewed cache may supply this SDK.
// Do not look up dependencies relative to a game or use NODE_PATH.
export function ciEntry(root) {
  let tool
  try {
    tool = resolveTool('miniprogram-ci', root)
  } catch (e) {
    if (e.code !== 'MISSING_TOOL') throw e
    const entry = cachedWechat()
    if (!entry) fail('WECHAT_CI_MISSING', '请在工程外安装 miniprogram-ci 2.1.31')
    return entry
  }
  try {
    const bin = fs.realpathSync(tool.file)
    const dir = path.dirname(path.dirname(bin))
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    const entry = path.join(dir, 'dist', 'index.js')
    if (
      bin !== path.join(dir, 'bin', 'miniprogram-ci.js') ||
      pkg.name !== 'miniprogram-ci' ||
      pkg.main !== 'dist/index.js' ||
      pkg.version !== '2.1.31' ||
      fs.realpathSync(entry) !== entry ||
      !fs.statSync(entry).isFile()
    )
      throw Error()
    return entry
  } catch {
    fail('VERSION_MISMATCH', '请检查 PATH 中 miniprogram-ci 的入口及版本 2.1.31')
  }
}
function checkImage(bytes) {
  const dimension = (v) => v > 0 && v <= 4096
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
    if (
      !dimension(bytes.readUInt32BE(16)) ||
      !dimension(bytes.readUInt32BE(20)) ||
      bytes.subarray(-12).toString('hex') !== '0000000049454e44ae426082'
    )
      throw Error()
    PNG.sync.read(bytes)
    return
  }
  // A JPEG must have a frame and a nonempty scan before the end marker.
  if (bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) throw Error()
  let frame = false
  for (let i = 2; i + 4 < bytes.length && bytes[i] === 0xff; ) {
    const marker = bytes[i + 1]
    const size = bytes.readUInt16BE(i + 2)
    if (size < 2 || i + 2 + size >= bytes.length - 2) throw Error()
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (size < 11 || !dimension(bytes.readUInt16BE(i + 5)) || !dimension(bytes.readUInt16BE(i + 7)))
        throw Error()
      frame = true
    }
    if (marker === 0xda && frame && size >= 8) return
    i += 2 + size
  }
  throw Error()
}

function savePreview(file, input) {
  try {
    const st = fs.lstatSync(file)
    if (!st.isFile() || st.nlink !== 1 || st.size > 4 * 1024 ** 2) throw Error()
    const data = fs.readFileSync(file)
    let image = data
    if (input.qrcodeFormat === 'base64') {
      // 2.1.31 uses this exact data URI prefix even for a PNG payload.
      const prefix = 'data:image/jpeg;base64,'
      const text = data.toString('latin1')
      image = Buffer.from(text.slice(prefix.length), 'base64')
      if (text !== prefix + image.toString('base64')) throw Error()
    }
    checkImage(image)
    fs.writeFileSync(input.qrcodeOutputDest, data, { flag: 'wx', mode: 0o600 })
  } catch {
    fail('OUTCOME_UNKNOWN', '未能校验或保存预览二维码，请核对预览状态')
  }
}

export function prepareCi(m, input, root) {
  const key = process.env.LIGHTFOLD_WECHAT_KEY_PATH
  try {
    if (
      !path.isAbsolute(input.projectPath) ||
      !/^wx[0-9a-zA-Z]{16}$/.test(input.appid) ||
      !['game.js', 'game.json'].every((f) => fs.lstatSync(path.join(root, f)).isFile())
    )
      throw Error()
    const config = path.join(root, 'project.config.json')
    if (fs.existsSync(config)) {
      const id = JSON.parse(fs.readFileSync(config, 'utf8')).appid
      if (id && id !== input.appid) fail('TARGET_CONFLICT', '工程 AppID 与调用目标不同')
    }
  } catch (e) {
    if (e.code === 'TARGET_CONFLICT') throw e
    fail('INVALID_PROJECT', '请传入小游戏工程绝对路径和正确的 AppID')
  }
  try {
    if (
      !path.isAbsolute(key) ||
      !fs.lstatSync(key).isFile() ||
      !fs.statSync(key).size ||
      fs.realpathSync(key).startsWith(fs.realpathSync(root) + path.sep)
    )
      throw Error()
  } catch {
    fail('CREDENTIAL_REQUIRED', '请用 LIGHTFOLD_WECHAT_KEY_PATH 指向工程外的上传私钥文件')
  }
  const entry = ciEntry(root)
  return async () => {
    const cwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lf-ci-')))
    // The SDK overwrites its destination. Give it only a private scratch path.
    const qr = m.operation === 'preview' ? path.join(cwd, 'preview') : undefined
    const env = { TMPDIR: cwd, TEMP: cwd, TMP: cwd, PATH: path.dirname(process.execPath) }
    for (const k of ['HOME', 'LANG', 'USERPROFILE', 'SystemRoot', 'SSL_CERT_FILE'])
      if (process.env[k]) env[k] = process.env[k]
    try {
      const result = await new Promise((resolve, reject) => {
        const p = fork(new URL('./ci-process.mjs', import.meta.url), [], {
          env,
          cwd,
          execArgv: [],
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        })
        let response
        const timeout = setTimeout(() => p.kill('SIGKILL'), 600000)
        p.once('message', (msg) => {
          response = msg
        })
        p.once('error', (e) => {
          clearTimeout(timeout)
          reject(e)
        })
        p.once('exit', (code) => {
          clearTimeout(timeout)
          if (code === 0 && response?.ok === true) return resolve(response.data)
          reject(
            Object.assign(new Error(response?.message || 'SDK exited without a result'), {
              code: response?.message ? 'PROVIDER_FAILED' : 'OUTCOME_UNKNOWN',
              providerCode: response?.code,
              rejected: response?.rejected === true,
            }),
          )
        })
        p.send({ entry, name: m.name, input: qr ? { ...input, qrcodeOutputDest: qr } : input, key })
      })
      if (qr) savePreview(qr, input)
      return result
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 2 })
    }
  }
}
