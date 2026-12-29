import fs from 'node:fs'
import path from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'
import { assert, slug, validDay, numeric } from './core.mjs'

const supported = ['wechat', 'toutiao', 'bilibili']
// Used only by the separate opt-in local provider. Never pass secrets via child env or the hub page.
const issued = new AsyncLocalStorage()
export function withIssuedWechat(binding, task) {
  return issued.run(Object.freeze({ ...binding }), task)
}
export function validTarget(a, c) {
  if (c === 'wechat' || c === 'toutiao')
    return (
      typeof a.appId === 'string' &&
      (c === 'wechat' ? /^wx[A-Za-z0-9]{16}$/ : /^tt[A-Za-z0-9]{8,40}$/).test(a.appId)
    )
  if (c === 'taptap') return numeric(a.appId) && numeric(a.devId)
  if (c === 'bilibili') return numeric(a.toyId)
  if (c === 'leyuan') return typeof a.gameCode === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(a.gameCode)
  if (c === 'douyin') return typeof a.taskId === 'string' && /^[A-Za-z0-9_-]{1,90}$/.test(a.taskId)
  return false
}
function outside(root, file) {
  const rel = path.relative(fs.realpathSync(root), file)
  return rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)
}
export function checkProfileLocation(roots) {
  const file = process.env.H5PORT_REPORT_KEYS
  if (!file || !fs.existsSync(file)) return
  const location = fs.realpathSync(file)
  assert(
    [...roots.values()].every((root) => outside(root, location)),
    '报表清单必须位于全部游戏工程之外',
  )
}
export function profileRevision() {
  if (issued.getStore()) return issued.getStore().revision
  const file = process.env.H5PORT_REPORT_KEYS
  if (!file) return 'environment'
  try {
    const stat = fs.lstatSync(file, { bigint: true })
    return [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs].join('.')
  } catch {
    return 'unavailable'
  }
}
function load(root, file) {
  try {
    assert(path.isAbsolute(file) && outside(root, fs.realpathSync(file)) && fs.lstatSync(file).isFile())
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
    try {
      const stat = fs.fstatSync(fd)
      assert(
        stat.isFile() &&
          stat.nlink === 1 &&
          stat.size <= 131072 &&
          (process.platform === 'win32' || (!(stat.mode & 0o077) && stat.uid === process.getuid())),
      )
      const entries = JSON.parse(fs.readFileSync(fd, 'utf8'))
      assert(
        Array.isArray(entries) &&
          entries.every(
            (x) =>
              x &&
              supported.includes(x.channel) &&
              (!Object.hasOwn(x, 'game') || slug(x.game)) &&
              Object.keys(x).every((k) =>
                [
                  'game',
                  'channel',
                  ...(x.channel === 'bilibili' ? ['toyId'] : ['appId', 'token', 'expiresAt', 'reportTool']),
                ].includes(k),
              ) &&
              (!Object.hasOwn(x, 'reportTool') ||
                (x.channel === 'toutiao' && ['dymg', 'openapi'].includes(x.reportTool)) ||
                (x.channel === 'wechat' && ['wxgame', 'wxstats'].includes(x.reportTool))),
          ),
      )
      return entries
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    throw Error('报表清单无效。请使用工程外本人所有的普通文件、绝对路径和仅本人可读写权限，核对 JSON 格式')
  }
}
function expiry(value) {
  if (value === undefined || value === '') return { expiry: 'unknown' }
  assert(
    typeof value === 'string' &&
      validDay(value.slice(0, 10)) &&
      /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,3})?(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(
        value,
      ) &&
      Number.isFinite(Date.parse(value)),
    '到期时间须注明日期、时分秒和时区',
  )
  const ms = Date.parse(value) - Date.now()
  return {
    expiresAt: new Date(value).toISOString(),
    expiry: ms <= 0 ? 'expired' : ms <= 86400000 ? 'soon' : 'valid',
  }
}
function resolve(p, c, needSecret = false) {
  const a = p.cfg.channels[c]
  if (!supported.includes(c)) return { app: a }
  const local = issued.getStore()
  if (local && c === 'wechat') {
    assert(
      p.cfg.id === local.game &&
        p.root === local.root &&
        a.appId === local.appId &&
        a.reportTool === local.tool &&
        validTarget(a, c),
      '本机凭据与目标项目不匹配，已停止',
    )
    const validity = expiry(local.expiresAt)
    const reason = validity.expiry === 'expired' ? '微信服务端凭据已过期' : undefined
    if (needSecret) {
      assert(!reason, reason)
      return local.token
    }
    return { app: a, origin: 'wxStable', ...validity, reason }
  }
  const key = c === 'bilibili' ? 'toyId' : 'appId'
  const file = process.env.H5PORT_REPORT_KEYS
  const list = file ? load(p.root, file) : []
  const pinned = list.filter((x) => x.channel === c && x.game === p.cfg.id)
  assert(pinned.length <= 1, '报表清单中同一游戏和渠道重复')
  const slot = pinned[0]
  const id = slot?.[key] || a[key]
  const matches = id ? list.filter((x) => x.channel === c && x[key] === id) : []
  assert(
    matches.length <= 1 && (!matches.length || !matches[0].game || matches[0].game === p.cfg.id),
    '报表凭据重复绑定或指定了其他游戏',
  )
  assert(!slot?.[key] || !a[key] || slot[key] === a[key], '报表清单与工程的应用绑定冲突，请核对目标')
  const entry = slot || matches[0]
  assert(!entry?.reportTool || !a.reportTool || a.reportTool === entry.reportTool, '报表工具与工程不一致')
  const app = entry ? { ...a, [key]: id, ...(entry.reportTool ? { reportTool: entry.reportTool } : {}) } : a
  if (c === 'wechat' && app.reportTool)
    assert(['wxgame', 'wxstats'].includes(app.reportTool), '微信报表类型无效')
  if (c === 'bilibili' || (c === 'toutiao' && app.reportTool === 'dymg')) {
    assert(!entry?.token, '官方登录与报表令牌须分开使用')
    return { app, origin: slot ? 'profile' : 'project' }
  }
  const env = !file && c === 'wechat' && process.env.H5PORT_WX_APP_ID === id
  const token = env ? process.env.H5PORT_WX_TOKEN : entry?.token
  const result = {
    app,
    origin: slot ? 'profile' : 'project',
    ...expiry(env ? process.env.H5PORT_WX_EXPIRES_AT : entry?.expiresAt),
  }
  const valid = typeof token === 'string' && /^[\x21-\x7e]{1,8192}$/.test(token)
  const distinct = !file || list.filter((x) => x.token === token).length === 1
  if (!valid || !distinct) result.reason = valid ? '同一令牌被多个应用复用' : '缺少匹配此 AppID 的报表令牌'
  if (c === 'wechat' && valid && (/^\d+$/.test(token) || /^(?:https?:|token=|cookie:)/i.test(token)))
    result.reason = '不能使用网页登录参数，请配置该应用已有的服务端接口调用凭据'
  if (result.expiry === 'expired') result.reason = '报表令牌已过期，请在外部更新'
  if (needSecret) {
    assert(validTarget(app, c) && !result.reason, result.reason || '请填写有效的小游戏 AppID')
    return token
  }
  return result
}
export function tokenFor(p, c) {
  assert(['wechat', 'toutiao'].includes(c), '仅适用于小游戏报表')
  const value = resolve(p, c, true)
  assert(typeof value === 'string', '此通道使用官方授权')
  return value
}
// Never expose secrets to snapshots, exports, the CLI or project configuration.
export function reportProfile(p, c) {
  try {
    return resolve(p, c)
  } catch (error) {
    return { app: {}, invalid: true, reason: error.message }
  }
}
export function writeTemplate(roots, entries, out) {
  const file = path.resolve(out)
  assert(
    path.isAbsolute(out) &&
      [...roots.values()].every((root) => outside(root, fs.realpathSync(path.dirname(file)))),
    '请提供全部工程之外的绝对路径',
  )
  const rows = entries
    .filter(({ c }) => supported.includes(c))
    .map(({ game, p, c }) => {
      const a = p.cfg.channels[c]
      return {
        game,
        channel: c,
        ...(c === 'bilibili'
          ? { toyId: a.toyId || '' }
          : {
              appId: a.appId || '',
              ...(c === 'toutiao' ? { reportTool: a.reportTool || 'openapi' } : {}),
              ...(c === 'wechat' && a.reportTool ? { reportTool: a.reportTool } : {}),
              token: '',
              expiresAt: '',
            }),
      }
    })
  assert(rows.length, '请选择已接入的微信、抖音小游戏或 B 站')
  try {
    fs.writeFileSync(file, JSON.stringify(rows, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  } catch {
    throw Error('模板未写入。请确认目录可写并使用新文件名，不覆盖现有文件')
  }
  return {
    ok: true,
    rows: rows.length,
    offline: true,
    note: '已生成空白授权清单。只在本机填写，再将绝对路径设为 H5PORT_REPORT_KEYS。',
  }
}
