import { setting } from './compat.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { createPrivateKey } from 'node:crypto'
import { executable, native, evaluateTap, wxAds } from './adapters.mjs'
import { targetAccount } from './targets.mjs'
import { miniDataCheck } from './mini.mjs'
import { numeric, dateBefore, local } from './core.mjs'

const supported = ['wechat', 'toutiao', 'taptap', 'bilibili']
const wxId = (v) => typeof v === 'string' && /^wx[a-zA-Z0-9]{16}$/.test(v)
const ttId = (v) => typeof v === 'string' && /^tt[a-zA-Z0-9]{8,40}$/.test(v)
const adUnit = (v) => v !== 'local-test' && typeof v === 'string' && /^[a-zA-Z0-9_-]{3,128}$/.test(v)

// Project.attr may resolve to DefaultProjectAttr even on API failure. Never accept that as proof.
export function classifyWxAttr(attr) {
  if (!attr || attr.isSandbox === true) return 'unverified'
  if (attr.gameApp === true || (attr.appType === 4 && attr.gameApp !== false)) return 'game-attributes'
  return 'unverified'
}

// Only read a developer-supplied, redacted record from the local state directory.
// Never invoke mini-game SDKs merely to inspect identity. Initialization may report telemetry.
function localEvidence(p, c, id) {
  if (!p.state) return null
  try {
    const file = local(p.state, 'access-' + c + '.json')
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (!stat) return null
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4096) throw Error()
    const record = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (
      !record ||
      record.channel !== c ||
      record.appId !== id ||
      typeof record.at !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?(?:Z|[+-]\d\d:\d\d)$/.test(record.at) ||
      !Number.isFinite(Date.parse(record.at)) ||
      Date.parse(record.at) > Date.now() ||
      !record.result ||
      typeof record.result !== 'object' ||
      Array.isArray(record.result) ||
      !Object.keys(record).every((k) => ['channel', 'appId', 'at', 'result'].includes(k))
    )
      throw Error()
    const fields = c === 'wechat' ? ['gameApp', 'appType', 'isSandbox'] : ['isValid']
    if (!Object.keys(record.result).every((k) => fields.includes(k))) throw Error()
    const observed =
      c === 'wechat'
        ? classifyWxAttr(record.result)
        : record.result.isValid === true
          ? 'session-valid'
          : 'unverified'
    return { origin: 'user-record', at: record.at, observed }
  } catch {
    return { origin: 'user-record', observed: 'invalid-or-mismatched' }
  }
}

function wxKey(p, key) {
  if (!key) return 'missing'
  try {
    const file = fs.lstatSync(key)
    if (!path.isAbsolute(key) || !file.isFile() || file.nlink !== 1 || file.size > 65536) return 'invalid'
    const real = fs.realpathSync(key)
    for (const folder of [
      p.cfg.source,
      p.cfg.canvasRoot,
      ...p.all.map((c) => p.cfg.channels[c].project),
    ].filter(Boolean)) {
      const dir = path.resolve(p.root, folder)
      const root = fs.existsSync(dir) ? fs.realpathSync(dir) : dir
      if (real === root || real.startsWith(root + path.sep)) return 'inside-game'
    }
    return createPrivateKey({ key: fs.readFileSync(real), passphrase: Buffer.alloc(0) })
      .asymmetricKeyType === 'rsa'
      ? 'local-rsa'
      : 'invalid'
  } catch {
    return 'invalid'
  }
}

async function inspect(p, c, online, services) {
  const app = p.cfg.channels[c],
    issues = [],
    notes = []
  const item = { channel: c, uploadPermission: 'unverified', issues, notes }
  if (!supported.includes(c))
    return {
      ...item,
      status: 'unsupported',
      issues: ['该渠道暂未接入 access，只能使用 doctor 核对本地配置'],
    }
  const tool = services.tool(p, c)
  if (c === 'bilibili') {
    const valid = app.toyId ? numeric(app.toyId) : /^[A-Za-z0-9_-]{1,64}$/.test(app.slug || '')
    item.target = valid ? (app.toyId ? 'configured' : 'new') : 'missing-or-invalid'
    item.tool = tool ? 'found' : 'missing'
    item.identity = 'unverified'
    item.reporting = app.toyId ? 'unverified' : 'unbound'
    item.ads = 'unsupported'
    if (!valid) issues.push('请核对已有 toyId 或新建作品的 slug')
    if (!tool) issues.push('请将 B 站官方 Toy CLI 加入 PATH')
    if (online && valid && tool) {
      const account = await services.targetAccount(p, c)
      item.identity = account.status
      if (account.status !== (app.toyId ? 'matched' : 'session')) issues.push(account.message)
    }
    if (!app.toyId) notes.push('未绑定已有作品。登录只能确认会话，无法证明新建资格。')
    return { ...item, status: issues.length ? 'blocked' : online ? 'read-only' : 'local-only' }
  }
  const target =
    c === 'wechat'
      ? wxId(app.appId)
      : c === 'toutiao'
        ? ttId(app.appId)
        : numeric(app.devId) && numeric(app.appId)
  item.target = target ? 'configured' : 'missing-or-invalid'
  if (!target)
    issues.push(
      '请使用 lightfold connect --to ' + c + (c === 'taptap' ? ' --dev-id DEV_ID --app-id APP_ID' : ' --app-id APP_ID'),
    )
  item.tool = tool ? 'found' : 'missing'
  if (!tool)
    issues.push(
      c === 'wechat'
        ? '在项目安装 miniprogram-ci'
        : c === 'toutiao'
          ? '在项目安装 tt-minigame-ide-cli'
          : '确认 PATH 中有 taptap-cli',
    )
  item.identity = 'unverified'
  item.reporting = 'unverified'
  item.ads = 'unverified'
  if (c === 'taptap') {
    if (online && target && tool) {
      try {
        const result = await services.native(p, c, 'versions')
        if (Array.isArray(result.list)) item.identity = 'versions-readable'
      } catch {}
      if (item.identity === 'unverified') issues.push('无法读取此游戏的版本，请核对 TapTap 登录与应用权限')
      try {
        const ad = await services.native(p, c, 'ad')
        const state = await services.native(p, c, 'switch')
        const assessment = evaluateTap(p, ad, state)
        item.ads = assessment.issues.length ? 'blocked' : 'configured-by-platform'
        if (assessment.issues.length)
          notes.push('广告服务、广告位、风控、方向或资料开关未满足，请运行 doctor --to taptap --online')
      } catch {
        notes.push('无法确认 TapTap 广告条件')
      }
      try {
        const r = await services.native(p, c, 'stats', { days: 1, end: dateBefore(1) })
        if (r.metric === 'mini_device' && !r.warning && !r.in_error && Array.isArray(r.series))
          item.reporting = 'devices-readable'
      } catch {}
    }
    notes.push('设备日报与广告结算权限分开。版本可读也不能证明上传权限。')
  } else {
    item.adUnit = adUnit(app.adUnitId) ? 'configured' : 'missing-or-invalid'
    if (item.adUnit !== 'configured')
      notes.push('需变现时设置 channels.' + c + '.adUnitId，并核对流量主资格')
    if (c === 'wechat') {
      item.key = wxKey(p, process.env.WECHAT_PRIVATE_KEY_PATH)
      if (item.key !== 'local-rsa')
        issues.push('WECHAT_PRIVATE_KEY_PATH 需指向包体外可读取的微信上传私钥绝对路径')
      const token = setting('WX_TOKEN')
      if (!token?.trim()) item.reporting = 'missing-token'
      else if (!target || setting('WX_APP_ID') !== app.appId) item.reporting = 'binding-mismatch'
      else if (online) {
        try {
          const result = await services.wxAds(1, dateBefore(1))
          if (Array.isArray(result)) item.reporting = 'report-readable'
        } catch {}
      } else item.reporting = 'declared-only'
      if (item.reporting !== 'report-readable')
        notes.push('报表单独设置 LIGHTFOLD_WX_TOKEN 和对应 LIGHTFOLD_WX_APP_ID，核对后使用 --online 读取昨天报表')
      notes.push('在线读取报表前先核对微信广告位清单返回的 AppID。报表令牌与上传密钥独立，报表归属无法证明上传权限。')
    } else {
      item.reportingTool = services.dataTool(p.root) ? 'found' : 'missing'
      notes.push(
        'tmg 登录态只对应开发者工具。目标游戏权限和 dymg 数据授权须独立核对。为避免令牌自动刷新，不调用 dymg。',
      )
    }
    item.evidence = target ? localEvidence(p, c, app.appId) : null
    if (item.evidence?.observed === 'invalid-or-mismatched')
      issues.push('本地身份回执与项目不符或格式无效，请核对 access-' + c + '.json')
    notes.push('本机身份记录仅供核对。发行前用 publish --official 检查目标和包。')
    if (online && target && tool)
      issues.push('本次未进行小游戏发行身份在线验证。请独立核对应用身份、成员权限及上传资格。')
  }
  return { ...item, status: issues.length ? 'blocked' : online ? 'read-only' : 'local-only' }
}

export async function access(p, db, opts = {}, overrides = {}) {
  const services = { tool: executable, dataTool: miniDataCheck, native, wxAds, targetAccount, ...overrides }
  const channels = opts.to ? p.targets : p.targets.filter((c) => supported.includes(c))
  const items = []
  for (const c of channels) items.push(await inspect(p, c, !!opts.online, services))
  return {
    ok: items.length > 0 && items.every((row) => !row.issues.length),
    mode: opts.online ? 'read-only' : 'local-only',
    items,
    note: items.length
      ? 'ok 仅指发行侧本次检查无阻断。广告和报表请分别查看。没有上传、申请授权、换取令牌或写入日报。'
      : '请先启用 wechat、toutiao、taptap 或 bilibili',
  }
}
