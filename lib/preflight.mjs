import { configName } from './compat.mjs'
import { notePreflight } from './release-proof.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { atomic, assert, channels, hash, local } from './core.mjs'
import { open } from './store.mjs'
import { build } from './build.mjs'
import { batch } from './release.mjs'
import { checkOfficial } from './adapters.mjs'
import { targetAccount } from './targets.mjs'
import { checkDouyinIde } from './douyin-ide.mjs'

const clean = (v) => sanitized(v).slice(0, 280)
const sanitized = (v) =>
  String(v || '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')

const modes = {
  taptap: 'TapTap ZIP 预检',
  wechat: '微信禁网编译',
  toutiao: '抖音 IDE 编译与启动',
  bilibili: 'Toy Doctor 包检查',
}
export function passed(c, result) {
  if (!result || result.ok === false || result.uploaded || result.error) return false
  if (c === 'wechat')
    return (
      result.level === 'offline-compile' &&
      result.sdk === 'miniprogram-ci' &&
      result.compiled === true &&
      result.compiledFiles >= 2 &&
      result.compiledBytes > 0
    )
  if (c === 'toutiao')
    return (
      result.ok === true &&
      result.sdk === 'douyinide' &&
      result.level === 'ide' &&
      result.compiled === true &&
      result.targetVerified === true &&
      result.uploaded === false &&
      result.runtimeContext?.windowConfirmed === true &&
      result.runtimeContext?.compileAction === 'compile' &&
      result.runtimeContext?.evidenceBaseline?.errors === 0 &&
      !!result.runtimeContext?.runtimeAnchor
    )
  if (c === 'bilibili') return result.level === 'static-package' && Array.isArray(result.findings)
  return c === 'taptap' && result.entry === 'game/index.html' && result.networkRequests === 0
}
function proof(c, r) {
  const result = {
    status: passed(c, r) ? 'passed' : r.level === 'tool-only' || r.skipped ? 'unavailable' : 'failed',
    method: modes[c],
    detail: clean(r.error || r.check),
    compiled: r.compiled === true,
  }
  if (c === 'toutiao') {
    if (r.code === 'IDE_TIMEOUT') {
      result.code = r.code
      result.failedCommand = r.failedCommand
    }
    result.targetVerified = r.targetVerified === true
    result.ideEvidence = r.ideEvidence
    result.consoleErrors = r.runtimeContext?.evidenceBaseline?.errors
    result.requestCount = r.runtimeContext?.evidenceBaseline?.requests
  }
  if (c === 'wechat' && result.compiled)
    Object.assign(result, {
      sdk: r.sdk,
      version: r.version,
      compiledFiles: r.compiledFiles,
      compiledBytes: r.compiledBytes,
      excludedFiles: r.excludedFiles,
    })
  if (c === 'bilibili' && r.findings) result.warnings = r.findings.map(sanitized)
  if (c === 'taptap') Object.assign(result, { entry: r.entry, networkRequests: r.networkRequests })
  return result
}
async function inspect(p, c, a, ide, api) {
  const bound = !!p.cfg.channels[c].appId
  if (c === 'toutiao') {
    if (!bound) return proof(c, { skipped: true, check: '缺少对应小游戏 AppID，已跳过官方 IDE。' })
    if (!ide) return proof(c, { skipped: true, check: '仅对可信游戏加 --ide 才会在官方工具运行。' })
    return proof(c, await (api.ide || checkDouyinIde)(p, a))
  }
  const r = await (api.check || checkOfficial)(p, a)
  if (!r.level) r.level = c === 'taptap' ? 'archive' : 'tool-only'
  return proof(c, r)
}
const oneTarget = (p, c) => ({ ...p, targets: [c] })
function accountOK(c, row) {
  if (c === 'wechat') return row.status === 'configured'
  return row.status === 'matched' || (c === 'bilibili' && row.status === 'session')
}
// This path has no upload option. Rebuild a second time through the existing
// planner and compare the digest, instead of merging stale reports by version.
async function inspectOne(p, db, c, folder, { ide, api }) {
  const row = {
    channel: c,
    label: channels[c].label,
    eligible: false,
    issues: [],
    blockers: [],
    check: { status: 'not-run', method: modes[c] },
    account: { status: 'unchecked', message: '未核验' },
    uploaded: false,
  }
  const app = p.cfg.channels[c]
  try {
    const a = build(p, db, c)
    const file = path.join(folder, c + '.zip')
    fs.writeFileSync(file, a.zip, { flag: 'wx', mode: 0o600 })
    row.sha256 = a.info.sha256
    row.package = path.relative(p.root, file)
    row.bytes = a.info.bytes
    row.warnings = a.info.warnings.map(clean)
    try {
      row.check = await inspect(p, c, a, ide, api)
    } catch (e) {
      row.check = proof(c, { error: clean(e.message) })
    }
    row.account =
      c === 'toutiao' && ide && app.appId
        ? row.check.targetVerified
          ? { status: 'matched', message: '已核对 IDE 账号和非沙盒应用。编译与窗口状态见 check。' }
          : { status: 'unconfirmed', message: '本次 IDE 检查未通过，未确认发行条件。' }
        : await (api.account || targetAccount)(p, c)
    const plan = (await (api.batch || batch)(oneTarget(p, c), db, 'publish', { ide: c === 'toutiao' && ide }))
      .results[0]
    row.plan = plan.status
    row.target = plan.target
    row.key = plan.key
    row.effect = plan.effect
    row.blockers = (plan.blockers || []).map(({ code, fields, message }) => ({ code, fields, message: clean(message) }))
    row.issues = [plan.error, ...(plan.issues || [])].filter(Boolean).map(clean)
    if (c === 'toutiao' && !app.appId) row.issues = ['请先绑定该游戏的抖音 AppID']
    if (c === 'toutiao' && app.appId && !ide) {
      row.issues = ['抖音官方发行预检需加 --ide']
      row.blockers = [{ code: 'IDE_REQUIRED', fields: ['ide'], message: row.issues[0] }]
    }
    row.samePackage =
      plan.sha256 === row.sha256 &&
      hash(fs.readFileSync(file)) === row.sha256 &&
      hash(fs.readFileSync(a.file)) === row.sha256
    if (!row.samePackage) {
      const message = '计划与预检包不一致，可能发生并行修改。请重新预检。'
      row.issues.push(message)
      row.blockers.push({ code: 'PACKAGE_MISMATCH', fields: [], message })
    }
    row.eligible =
      row.samePackage &&
      row.check.status === 'passed' &&
      accountOK(c, row.account) &&
      row.plan === 'planned' &&
      !!row.key &&
      !row.issues.length
  } catch (e) {
    row.issues.push(clean(e.message))
  }
  return row
}
export async function preflight(p, { ide = false, api = {} } = {}) {
  assert(
    p.targets.length && p.targets.every((c) => Object.hasOwn(modes, c)),
    '请选择 TapTap、微信、抖音小游戏或 B 站 Toy',
  )
  const db = open(p)
  try {
    const configFile = local(p.root, configName(p.root))
    const before = hash(fs.readFileSync(configFile))
    assert(
      JSON.stringify(JSON.parse(fs.readFileSync(configFile))) === JSON.stringify(p.cfg),
      '配置已变化，请重试',
    )
    const delivery = local(p.root, 'delivery')
    fs.mkdirSync(delivery, { recursive: true, mode: 0o700 })
    const folder = fs.mkdtempSync(path.join(delivery, p.cfg.version + '-preflight-'))
    const items = []
    for (const c of p.targets) items.push(await inspectOne(p, db, c, folder, { ide, api }))
    assert(before === hash(fs.readFileSync(configFile)), '预检期间工程配置已修改，结果作废，请重试')
    const summary = {
      requested: items.length,
      packages: items.filter((r) => r.package).length,
      passed: items.filter((r) => r.check.status === 'passed').length,
      matched: items.filter((r) => r.account.status === 'matched').length,
      eligible: items.filter((r) => r.eligible).length,
    }
    const report = {
      command: 'publish',
      mode: 'official-plan',
      ok: summary.eligible === items.length,
      game: p.cfg.name,
      id: p.cfg.id,
      version: p.cfg.version,
      createdAt: new Date().toISOString(),
      root: path.relative(process.cwd(), p.root) || '.',
      manifest: path.relative(p.root, path.join(folder, 'release.json')),
      summary,
      items,
      uploaded: false,
      submitted: false,
      published: false,
      note: '官方包检查、账号可读权限、发行条件分别核对。微信禁网编译不验证账号。预检未上传、未提审、未发布。',
    }
    atomic(path.join(folder, 'release.json'), JSON.stringify(report, null, 2) + '\n')
    notePreflight(p, report)
    return report
  } finally {
    db.close()
  }
}
export function preflightText(r) {
  const { eligible, requested } = r.summary
  const rows = [
    r.game + '  ·  ' + r.version + '  ·  满足本机发行条件 ' + eligible + '/' + requested,
    r.note,
    path.join(r.root, r.manifest),
  ]
  for (const item of r.items) {
    rows.push(item.label + '  ' + item.check.method + '  ' + item.check.status + '  ' + item.account.message)
    if (item.package) rows.push(path.join(r.root, item.package))
    if (item.target) rows.push('目标  ' + JSON.stringify(item.target))
    if (item.check.detail) rows.push(item.check.detail)
    if (item.check.ideEvidence) rows.push(item.check.ideEvidence)
    rows.push(...(item.check.warnings || []), ...(item.warnings || []), ...item.issues)
  }
  return rows.map(sanitized).join('\n')
}
