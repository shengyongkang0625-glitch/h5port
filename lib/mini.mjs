// Verified against tt-minigame-ide-cli 2.1.2, minidev 2.2.5 and @douyin-minigame/cli 0.10.0.
import { fork } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'

// The legacy API shares the same read-only restrictions as the account connector.
export { dymgStats as miniStats } from './dy-report.mjs'

const self = fileURLToPath(import.meta.url)
const ensure = (ok, msg) => {
  if (!ok) throw new Error(msg)
}
const requireFrom = (root) => createRequire(path.resolve(root, 'package.json'))
const validId = (c, id) =>
  typeof id === 'string' &&
  (c === 'toutiao' ? /^tt[0-9a-zA-Z]{8,40}$/.test(id) : c === 'alipay' && /^[0-9]{12,24}$/.test(id))
const cleanEnv = () => {
  const env = { ...process.env, GAME_CLI_DISABLE_AUTO_UPDATE: 'true' }
  for (const k of [
    'H5PORT_UPLOAD_TOKEN',
    'H5PORT_WX_TOKEN',
    'WECHAT_PRIVATE_KEY',
    'WECHAT_PRIVATE_KEY_PATH',
    'H5PORT_ALIPAY_KEY_PATH',
  ])
    delete env[k]
  return env
}

export function miniCheck(root, c) {
  const pkg = c === 'toutiao' ? 'tt-minigame-ide-cli' : c === 'alipay' ? 'minidev' : null
  if (!pkg) return null
  try {
    return requireFrom(root).resolve(pkg)
  } catch {
    return null
  }
}
// Discovery only. A project dependency or PATH entry never authorizes execution.
export function miniDataCheck(root) {
  try {
    return requireFrom(root).resolve('@douyin-minigame/cli/dist/cli.js')
  } catch {}
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue
    try {
      const file = path.join(dir, 'dymg')
      fs.accessSync(file, fs.constants.X_OK)
      if (fs.statSync(file).isFile()) return file
    } catch {}
  }
  return null
}

// Use IPC so that SDK logs (including progress updates, identities or QR URLs)
// cannot be mistaken for an upload receipt or passed through to the caller.
if (process.argv[1] === self && process.argv[2] === '--mini-worker' && process.send) {
  const finish = (status) => process.send({ status }, () => process.exit(0))
  process.on('disconnect', () => process.exit(1))
  process.once('message', async ({ tool, c, appId, version, key }) => {
    try {
      const sdk = createRequire(import.meta.url)(tool)
      const project = path.resolve('game')
      const tt = c === 'toutiao'
      if (tt) {
        if (typeof sdk.upload !== 'function' || typeof sdk.checkSession !== 'function') return finish('api')
        if ((await sdk.checkSession())?.isValid !== true) return finish('auth')
      } else if (c !== 'alipay' || typeof sdk.minidev?.upload !== 'function') return finish('api')
      // Wait for the parent to persist the pending operation before the SDK can upload.
      const commit = await new Promise((resolve) => {
        process.once('message', resolve)
        process.send({ status: 'ready' })
      })
      if (commit !== 'upload') return finish('cancel')
      if (tt) {
        let confirmed = false
        const r = await sdk.upload({
          project: { path: project },
          version,
          changeLog: 'Lightfold ' + version,
          mixType: 1,
          qrcode: { format: null },
          copyToClipboard: false,
          needUploadSourcemap: false,
          updateStatus: (s) => {
            if (s?.uploadSuccess === true) confirmed = true
          },
        })
        // With QR generation disabled the SDK returns empty shortUrl and originSchema.
        if (
          !confirmed ||
          r?.useCache !== false ||
          r.success === false ||
          r.error ||
          !r.passJson ||
          typeof r.passJson !== 'object' ||
          Array.isArray(r.passJson)
        )
          return finish('unknown')
      } else {
        const r = await sdk.minidev.upload({
          appId,
          project,
          version,
          clientType: 'alipay',
          isGame: true,
          experience: false,
          versionDescription: 'Lightfold ' + version,
          ...(key ? { identityKeyPath: key } : {}),
        })
        if (r?.version !== version || r.experienceQrCodeUrl || r.success === false || r.error)
          return finish('unknown')
      }
      finish('uploaded')
    } catch {
      finish('failure')
    }
  })
}

export async function miniUpload(root, c, dir, app, version, mark) {
  const tool = miniCheck(root, c),
    appId = app?.appId
  ensure(tool, '找不到项目内官方小游戏工具')
  ensure(validId(c, appId) && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version), '请核对小游戏 AppID、版本')
  const game = path.resolve(dir, 'game')
  for (const f of ['game.js', 'game.json'])
    ensure(fs.lstatSync(path.join(game, f)).isFile(), '缺少小游戏入口')
  const config = path.join(game, 'project.config.json')
  if (c === 'toutiao' || fs.existsSync(config)) {
    const p = JSON.parse(fs.readFileSync(config, 'utf8'))
    if (c === 'toutiao')
      ensure(p.appid === appId && p.ttProjectType === 'microgame', '抖音小游戏工程 AppID 或项目类型不符')
    else ensure((p.appid ?? appId) === appId && (p.appId ?? appId) === appId, '支付宝小游戏工程 AppID 不符')
  }
  const key = c === 'alipay' ? process.env.H5PORT_ALIPAY_KEY_PATH : undefined
  if (key) {
    ensure(
      path.isAbsolute(key) &&
        fs.lstatSync(key).isFile() &&
        !fs.realpathSync(key).startsWith(fs.realpathSync(dir) + path.sep),
      '支付宝身份密钥需为工程包之外的文件绝对路径',
    )
    const settings = path.resolve(root, 'h5port.json')
    if (fs.existsSync(settings)) {
      const src = JSON.parse(fs.readFileSync(settings, 'utf8')).source
      if (src)
        ensure(
          !fs.realpathSync(key).startsWith(fs.realpathSync(path.resolve(root, src)) + path.sep),
          '支付宝身份密钥不可放入游戏源目录',
        )
    }
  }
  return new Promise((resolve, reject) => {
    const child = fork(self, ['--mini-worker'], {
      cwd: dir,
      env: cleanEnv(),
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    let marked = false,
      done = false
    const finish = (err) => {
      if (done) return
      done = true
      clearTimeout(timer)
      child.kill('SIGKILL')
      if (err) reject(err)
      else resolve({ step: '开发版', version, appId })
    }
    const failed = (status) => {
      const msg = marked
        ? '上传结果未确认，请先在平台核对版本，避免重复上传'
        : status === 'auth'
          ? '请先用 tmg 登录抖音小游戏'
          : status === 'api'
            ? '官方上传接口不匹配，请核对工具版本'
            : '小游戏工具校验失败，请核对依赖和登录状态'
      finish(new Error(msg))
    }
    const timer = setTimeout(() => failed('timeout'), 750000)
    child.on('error', () => failed('error'))
    child.once('exit', () => failed('exit'))
    child.on('message', (r) => {
      if (done) return
      if (r?.status === 'ready' && !marked) {
        try {
          mark()
          marked = true
          child.send('upload')
        } catch (e) {
          finish(e)
        }
      } else if (r?.status === 'uploaded' && marked) finish()
      else failed(r?.status)
    })
    child.send({ tool, c, appId, version, key })
  })
}
