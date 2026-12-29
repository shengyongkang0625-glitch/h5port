import { notePreflight } from './release-proof.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { atomic, assert, channels, hash, local } from './core.mjs'
import { open } from './store.mjs'
import { build } from './build.mjs'
import { batch } from './release.mjs'
import { checkOfficial } from './adapters.mjs'
import { targetAccount } from './targets.mjs'
import { rootFlag } from './easy.mjs'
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
function nextStep(p, row) {
  const c = row.channel,
    suffix = rootFlag(p.root) + ' --to ' + c
  if (!row.package) return '请按构建错误复核原始发布包。'
  if (row.eligible) return 'lightfold publish' + suffix + (c === 'toutiao' ? ' --ide' : '')
  if (
    row.check.status !== 'passed' &&
    ['wechat', 'bilibili'].includes(c) &&
    (/请安装|缺少官方|入口|没有.*Doctor|CLI 命令可用/.test(row.check.detail) ||
      row.check.status === 'unavailable')
  )
    return 'lightfold connect --setup --to ' + c
  if (row.account.status === 'unbound')
    return 'lightfold connect' + suffix + (c === 'wechat' ? ' --interactive' : ' --discover')
  if (row.account.status === 'unconfirmed') return row.account.message
  if (row.check.status !== 'passed')
    return c === 'toutiao' ? 'lightfold publish --official --ide' + suffix : row.check.detail
  if (row.issues.length) return row.issues[0]
  return row.eligible ? '请先核对本次包、真实发布目标与操作影响。' : '请复核账号和发行条件。'
}

// This path has no upload option. Rebuild a second time through the existing
// planner and compare the digest, instead of merging stale reports by version.
async function inspectOne(p, db, c, folder, { ide, api }) {
  const row = {
    channel: c,
    label: channels[c].label,
    eligible: false,
    issues: [],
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
        ? row.check.status === 'passed'
          ? { status: 'matched', message: '已核对 IDE 账号、非沙盒应用和运行窗口。' }
          : { status: 'unconfirmed', message: '本次 IDE 检查未通过，未确认发行条件。' }
        : await (api.account || targetAccount)(p, c)
    const plan = (await (api.batch || batch)(oneTarget(p, c), db, 'publish', { ide: c === 'toutiao' && ide }))
      .results[0]
    row.plan = plan.status
    row.target = plan.target
    row.key = plan.key
    row.effect = plan.effect
    row.issues = [plan.error, ...(plan.issues || [])].filter(Boolean).map(clean)
    if (c === 'toutiao' && !app.appId) row.issues = ['请先绑定该游戏的抖音 AppID']
    if (c === 'toutiao' && app.appId && !ide) row.issues = ['抖音官方发行预检需加 --ide']
    row.samePackage =
      plan.sha256 === row.sha256 &&
      hash(fs.readFileSync(file)) === row.sha256 &&
      hash(fs.readFileSync(a.file)) === row.sha256
    if (!row.samePackage) row.issues.push('计划与预检包不一致，可能发生并行修改。请重新预检。')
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
  row.next = nextStep(p, row)
  return row
}
export async function preflight(p, { ide = false, api = {} } = {}) {
  assert(
    p.targets.length && p.targets.every((c) => Object.hasOwn(modes, c)),
    '请选择 TapTap、微信、抖音小游戏或 B 站 Toy',
  )
  const db = open(p)
  try {
    const configFile = local(p.root, 'h5port.json')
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
    atomic(path.join(folder, 'release.txt'), preflightText(report) + '\n')
    notePreflight(p, report)
    return report
  } finally {
    db.close()
  }
}
export function preflightText(r) {
  const { summary: s } = r
  const rows = [
    clean(r.game) + '  ·  ' + r.version + '  ·  官方预检与发行计划',
    '出包 ' +
      s.packages +
      '/' +
      s.requested +
      '  ·  官方检查通过 ' +
      s.passed +
      '/' +
      s.requested +
      '  ·  作品权限已核对 ' +
      s.matched +
      '  ·  本机发行条件满足 ' +
      s.eligible,
    r.note,
    '',
  ]
  for (const row of r.items) {
    const status = { passed: '通过', failed: '失败', unavailable: '未完成', 'not-run': '未运行' }[
      row.check.status
    ]
    rows.push(
      row.label +
        '  ·  ' +
        row.check.method +
        ' ' +
        status +
        '  ·  ' +
        (row.eligible ? '本机发行条件满足' : '发行待处理'),
    )
    if (row.target && (!Array.isArray(row.target) || row.target.some(Boolean)))
      rows.push('  目标  ' + JSON.stringify(row.target))
    if (row.check.compiledBytes)
      rows.push('  ' + row.check.compiledFiles + ' 个编译文件，共 ' + row.check.compiledBytes + ' 字节')
    if (row.check.ideEvidence) rows.push('  IDE 证据  ' + row.check.ideEvidence)
    if (row.check.detail) rows.push('  ' + row.check.detail)
    if (row.channel === 'bilibili') {
      for (const w of (row.check.warnings || []).slice(0, 3)) rows.push('  Toy 提醒  ' +
        (w.length > 280 ? w.slice(0, 270) + '…（详见 release.json）' : w))
      if (row.check.warnings?.length > 3) rows.push('  其余提醒见 release.json。')
      if (row.check.status === 'passed' && row.account.status === 'unconfirmed')
        rows.push('  Toy Doctor 仅检查 ZIP。上传另需登录 toy 客户端。')
    }
    rows.push('  ' + row.account.message)
    for (const msg of row.warnings || []) if (/实验性 WebGL|超过 \d+ MiB/.test(msg)) rows.push('  ' + msg)
    for (const msg of row.issues) rows.push('  ' + msg)
    if (row.eligible) rows.push('  复看计划  ' + row.next)
    if (
      !row.eligible &&
      row.next !== row.account.message &&
      row.next !== row.check.detail &&
      !row.issues.includes(row.next)
    )
      rows.push('  下一步  ' + row.next)
    rows.push('')
  }
  if (!r.ok)
    rows.push(
      '退出码 2  ·  ' + (s.requested - s.eligible) + ' 个渠道尚未满足发行条件。通过的预检及对应包仍然保留。',
    )
  rows.push('本批发行包和记录  ' + path.join(r.root, r.manifest))
  return rows.map((s) => s.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')).join('\n')
}
