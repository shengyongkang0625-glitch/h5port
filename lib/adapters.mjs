import { setting } from './compat.mjs'
import { cachedWechat, cachedDoctor } from './official-tools.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { findTool, run } from './provider-tools.mjs'
export { run, parseJson } from './provider-tools.mjs'
import { ids, positiveTarget } from './providers/taptap.mjs'
import { native } from './api.mjs'
export { native }
import { createRequire } from 'node:module'
import { channels, assert, home, local, atomic, hash, numeric, dateBefore, validDay } from './core.mjs'
import { stage } from './build.mjs'

import { quickCheck, quickBuild } from './quick.mjs'
import { leyuanCheck, leyuanUpload } from './leyuan.mjs'
import { miniCheck, miniUpload } from './mini.mjs'
import { pokiCheck, pokiUpload } from './poki.mjs'
import { sendWeb, receiver } from './web.mjs'
export function executable(p, c) {
  if (c === 'poki') return pokiCheck(p.root)
  if (c === 'quickgame') return quickCheck(p.root)
  if (c === 'leyuan') return leyuanCheck(p.root)
  if (c === 'web') return 'HTTP PUT'
  if (['toutiao', 'alipay'].includes(c)) return miniCheck(p.root, c)
  if (c === 'wechat') {
    const cached = cachedWechat()
    if (cached) return cached
    const resolve = createRequire(path.join(p.root, 'package.json')).resolve
    try {
      return resolve('miniprogram-ci')
    } catch {
      return null
    }
  }
  return findTool(channels[c].tool)
}
export function requirementDetails(p, c, options = {}) {
  const app = p.cfg.channels[c],
    issues = []
  const add = (code, message, ...fields) => issues.push({ code, message, fields })
  if (channels[c].manual) return [{ code: 'MANUAL_HANDOFF', fields: [], message: '需在平台交接，' + channels[c].route }]
  if (c === 'poki' && !app.gameId) add('INVALID_TARGET', '需 Poki gameId，核对授权范围', 'gameId')
  if (c === 'leyuan' && !app.reviewedSha256)
    add('REVIEW_REQUIRED', '先以 233 官方工具检查兼容性，再填写对应的 reviewedSha256', 'reviewedSha256')
  if (c === 'toutiao' && !/^tt[A-Za-z0-9]{8,40}$/.test(app.appId || '')) add('INVALID_TARGET', '需抖音小游戏 AppID', 'appId')
  if (c === 'alipay' && !/^[0-9]{12,24}$/.test(app.appId || '')) add('INVALID_TARGET', '需支付宝小游戏 AppID', 'appId')
  if (c === 'web')
    try {
      receiver(app)
    } catch (e) {
      add('INVALID_RECEIVER', e.message, 'receiver')
    }
  if (!(options.ide && c === 'toutiao') && !executable(p, c)) add('MISSING_TOOL', '缺少 ' + channels[c].tool)
  if (c === 'taptap' && (!numeric(app.appId) || !numeric(app.devId)))
    add('INVALID_TARGET', '填写 devId、appId 数字字符串', 'devId', 'appId')
  if (c === 'bilibili' && (app.toyId ? !numeric(app.toyId) : !/^[A-Za-z0-9_-]{1,64}$/.test(app.slug || '')))
    add('INVALID_TARGET', '填写 slug 或已有 toyId', 'slug', 'toyId')
  if (c === 'douyin') {
    if ([...p.cfg.name].length > 30) add('INVALID_TITLE', '标题不得超过 30 字', 'name')
    if (app.taskId && !/^[a-zA-Z0-9_-]{1,90}$/.test(app.taskId)) add('INVALID_TARGET', '核对 taskId', 'taskId')
    if (!app.taskId && !app.cover) add('INVALID_COVER', '新建任务需竖版封面 cover', 'cover')
    if (app.cover)
      try {
        cover(p)
      } catch {
        add('INVALID_COVER', '请核对 cover，须为项目内 PNG/JPG 竖图，≤10 MiB', 'cover')
      }
  }
  if (c === 'wechat') {
    if (!/^wx[a-zA-Z0-9]{16}$/.test(app.appId || '')) add('INVALID_TARGET', '填写微信小游戏 appId', 'appId')
    const key = process.env.WECHAT_PRIVATE_KEY_PATH
    if (
      !key ||
      !path.isAbsolute(key) ||
      !fs.existsSync(key) ||
      !fs.statSync(key).isFile() ||
      fs.realpathSync(key).startsWith(p.src + path.sep)
    )
      add('UPLOAD_KEY_REQUIRED', 'WECHAT_PRIVATE_KEY_PATH 需指向包外的上传密钥绝对路径', 'WECHAT_PRIVATE_KEY_PATH')
  }
  return issues
}
export function requirements(p, c, options = {}) {
  return requirementDetails(p, c, options).map(({ message }) => message)
}
export function cover(p) {
  const name = p.cfg.channels.douyin.cover
  const file = local(p.root, name)
  assert(/\.(png|jpe?g)$/i.test(file) && fs.statSync(file).size <= 10485760, '请检查抖音封面大小和格式')
  const b = fs.readFileSync(file)
  const isPng = b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
  let w, h
  if (isPng) {
    w = b.readUInt32BE(16)
    h = b.readUInt32BE(20)
  } else if (b.readUInt16BE(0) === 0xffd8) {
    for (let i = 2; i + 9 < b.length && b[i] === 255; ) {
      if ([192, 193, 194].includes(b[i + 1])) {
        h = b.readUInt16BE(i + 5)
        w = b.readUInt16BE(i + 7)
        break
      }
      i += 2 + b.readUInt16BE(i + 2)
    }
  }
  assert(w > 0 && h > w && isPng === /\.png$/i.test(file), '需要竖版 PNG/JPG')
  return b
}
export function tapArgs(p, k, dry) {
  const app = p.cfg.channels.taptap
  positiveTarget(app)
  return [
    'upload-h5-package',
    'package.zip',
    ...ids(app),
    '--screen-orientation',
    p.cfg.orientation === 'portrait' ? '1' : '0',
    '--idempotency-key',
    'hp-' + k.slice(0, 48),
    dry ? '--dry-run' : '--yes',
    '--json',
  ]
}
export function toyArgs(p) {
  const app = p.cfg.channels.bilibili
  return app.toyId
    ? ['update', app.toyId, 'package.zip', '--json']
    : [
        'create',
        'package.zip',
        '--title',
        p.cfg.name,
        '--slug',
        app.slug,
        '--category',
        'GAME',
        '--visibility',
        'link-only',
        '--json',
      ]
}
async function prepareFeed(dir, tool, a) {
  const invoke = (...args) => run(tool, [...args, '--json'], dir)
  const template = await invoke('template', 'sample', '--engine', 'canvas')
  assert(template.ok === true, '未拿到官方模板')
  for (const file of ['douyin-interact-bridge-sdk.js', '.dy/dy.d.ts']) {
    const src = path.join(dir, 'sample', file)
    assert(fs.existsSync(src), '官方模板变更，请核对 ' + file)
    atomic(path.join(dir, 'game', file), fs.readFileSync(src))
  }
  assert((await invoke('check', 'game')).ok === true, '互动内容校验失败')
  const pack = await invoke('pack', 'game', '--out', 'ready.zip')
  const bytes = fs.readFileSync(path.join(dir, 'ready.zip'))
  assert(pack.ok === true && pack.sha256 === hash(bytes), '官方包摘要不一致')
  assert(bytes.length < 50 * 1024 * 1024, '抖音互动包需小于 50 MiB')
  const actions = {
    feed_only: true,
    steps: [
      {
        id: 'first-tap',
        name: '推荐流单次点按',
        scene: 'feed',
        canvas_point: { x: 0.5, y: 0.5 },
        gesture: { type: 'tap' },
        expect: { scene: 'feed' },
      },
    ],
  }
  atomic(path.join(dir, 'actions.json'), JSON.stringify(actions))
  const preview = await invoke(
    'preview',
    'ready.zip',
    '--no-open',
    '--port',
    '0',
    '--scene',
    'feed',
    '--selftest-browser',
    'auto',
    '--actions',
    'actions.json',
  )
  assert(
    preview.ok === true && preview.selftest?.startup === 'passed' && preview.selftest?.actions === 'passed',
    '推荐流启动或点按自检未通过',
  )
  const file = path.join(a.dir, 'douyin-' + pack.sha256 + '.zip')
  atomic(file, bytes)
  return { officialSha: pack.sha256, officialFile: path.basename(file) }
}
export async function checkOfficial(p, a) {
  const c = a.info.channel,
    tool = executable(p, c)
  if (['crazygames', 'game4399', 'web', 'kuaishou', 'qq'].includes(c))
    throw Error('仅本地校验，' + channels[c].route)
  const checker = c === 'bilibili' && (setting('TOY_DOCTOR') || cachedDoctor())
  const bundleCheck = c === 'leyuan' && setting('233_CHECK')
  if (checker || bundleCheck)
    assert(
      path.isAbsolute(checker || bundleCheck) && fs.statSync(checker || bundleCheck).isFile(),
      '请提供官方检查工具绝对路径',
    )
  else assert(tool, '请安装 ' + channels[c].tool)
  const dir = stage(p, a)
  try {
    if (checker) {
      const slug = p.cfg.channels[c].slug || p.cfg.id
      assert(/^[A-Za-z0-9_-]{1,64}$/.test(slug), '请设置有效的 B 站 slug')
      const check = await run('python3', ['-I', checker, 'package.zip', '--slug', slug, '--json'], dir)
      assert(check.ok === true && Array.isArray(check.findings), 'B 站静态包检查结果不完整')
      const warnings = check.findings.filter((x) => x.severity === 'WARN')
      return {
        level: 'static-package',
        check: 'Toy Doctor 离线包体检查，警告 ' + warnings.length + ' 条，未验证账号或服务端',
        findings: warnings.map((x) =>
          String(x.message).length > 4096
            ? String(x.message).slice(0, 4096) + '…（已截断）'
            : String(x.message),
        ),
      }
    }
    if (c === 'taptap') {
      const archiveOnly = !p.cfg.channels[c].appId && !p.cfg.channels[c].devId
      const args = archiveOnly
        ? [
            'upload-h5-package',
            'package.zip',
            '--screen-orientation',
            p.cfg.orientation === 'portrait' ? '1' : '0',
            '--dry-run',
            '--json',
          ]
        : tapArgs(p, a.info.sha256, true)
      const result = await run(tool, args, dir)
      const pre = result.data?.archive_preflight
      assert(
        result.ok && result.dry_run && pre?.entrypoint === 'game/index.html' && !pre.violations?.length,
        'TapTap 预检未通过',
      )
      if (archiveOnly) assert(result.data.networkRequests === 0, '仅预期离线归档检查')
      return {
        check: archiveOnly ? 'dry-run · 只检查 ZIP，未绑定游戏或验证账号' : 'dry-run',
        entry: pre.entrypoint,
        networkRequests: result.data.networkRequests,
      }
    }
    if (c === 'poki') return await pokiUpload(p.root, dir, p.cfg.channels[c], p.cfg.version, null, true)
    if (c === 'leyuan') return await leyuanUpload(p.root, dir, p.cfg.channels[c], p.cfg.version, null, true)
    if (c === 'quickgame') {
      const bytes = await quickBuild(p.root, path.join(dir, 'game'), p.cfg.channels[c])
      const file = path.join(a.dir, 'debug.rpk')
      atomic(file, bytes)
      return { debugRPK: path.relative(p.root, file), rpkSha: hash(bytes), check: 'qg build 调试包' }
    }
    if (['wechat', 'toutiao'].includes(c))
      return await (await import('./official-mini.mjs')).officialMini(c, tool, dir)
    if (c === 'alipay') return { check: '本地项目结构和工具路径，账号及密钥未验证' }
    if (c === 'douyin') return await prepareFeed(dir, tool, a)
    if (c === 'bilibili') {
      const help = await run(tool, ['--help-json'], dir)
      assert(JSON.stringify(help).includes('create'), '未发现 Toy create 命令')
      return { check: 'CLI 命令可用，本地包检查已执行。未验证账号和服务端接收' }
    }
    throw Error('当前渠道无可用的官方预检入口')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
export async function send(p, a, k, mark, coverData) {
  const c = a.info.channel,
    app = p.cfg.channels[c],
    tool = executable(p, c)
  const dir = stage(p, a)
  try {
    if (c === 'poki') return await pokiUpload(p.root, dir, app, p.cfg.version, mark)
    if (c === 'leyuan') return await leyuanUpload(p.root, dir, app, p.cfg.version, mark)
    if (c === 'web') return await sendWeb(p, a, k, mark)
    if (['toutiao', 'alipay'].includes(c)) return await miniUpload(p.root, c, dir, app, p.cfg.version, mark)
    assert(['taptap', 'bilibili', 'douyin', 'wechat'].includes(c), '此端仅支持人工交接')
    if (c === 'taptap') {
      const pre = await run(tool, tapArgs(p, k, true), dir)
      assert(
        pre.dry_run &&
          pre.ok &&
          pre.data?.archive_preflight?.entrypoint === 'game/index.html' &&
          !pre.data.archive_preflight.violations?.length,
        'TapTap 包预检失败',
      )
      if (a.info.ads) {
        const requireAd = await tapEligibility(p)
        assert(!requireAd.issues.length, requireAd.issues.join(' · '))
      }
      mark()
      const r = await run(tool, tapArgs(p, k, false), dir)
      assert(r.ok && !r.dry_run && r.data?.h5VersionId, '需核实 H5 开发版 ID')
      return {
        step: '开发版',
        versionId: String(r.data.h5VersionId),
        task: r.data.cliTaskId,
        bound: r.data.boundMainPackage,
      }
    }
    if (c === 'bilibili') {
      mark()
      const r = await run(tool, toyArgs(p), dir)
      const url = r.preview_url || r.data?.preview_url
      assert(url && new URL(url).protocol === 'https:', '需核实预览地址')
      return { step: '预览', url }
    }
    if (c === 'douyin') {
      const result = await prepareFeed(dir, tool, a)
      const args = ['upload', 'game', '--title', p.cfg.name, '--json']
      if (app.cover) {
        const file = 'cover' + path.extname(app.cover)
        atomic(path.join(dir, file), coverData)
        args.push('--cover', file)
      }
      if (app.taskId) args.push('--task', app.taskId)
      mark()
      const r = await run(tool, args, dir)
      assert(r.ok && r.task_id, '需核实任务 ID')
      return {
        ...result,
        step: '任务上传',
        task: String(r.task_id),
        version: r.version,
        style: r.style_check?.status,
        url: r.url,
      }
    }
    mark()
    const r = await run(
      process.execPath,
      [
        path.join(home, 'lib/wx-runner.cjs'),
        tool,
        'upload',
        app.appId,
        p.cfg.version,
        process.env.WECHAT_PRIVATE_KEY_PATH,
      ],
      dir,
    )
    assert(r.ok === true && r.uploaded, '需核实微信开发版本')
    return { step: '开发版', version: p.cfg.version, appId: app.appId }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
export async function tapEligibility(p) {
  const [ad, state] = await Promise.all([native(p, 'taptap', 'ad'), native(p, 'taptap', 'switch')])
  return evaluateTap(p, ad, state)
}
export function evaluateTap(p, ad, state) {
  const issues = []
  if (String(ad.app_id) !== p.cfg.channels.taptap.appId) issues.push('广告服务返回的游戏编号不匹配')
  if (ad.status !== 'active')
    issues.push('TapTap 广告服务不可用 · ' + (ad.status_reason || ad.status || '未知'))
  if (ad.risk_blocked) issues.push('平台存在风控限制')
  if (!ad.selected_space_id) issues.push('无可用的选中广告位')
  if (
    ad.screen_orientation == null ||
    String(ad.screen_orientation) !== (p.cfg.orientation === 'portrait' ? '1' : '0')
  )
    issues.push('广告方向与游戏不符或无法确认')
  const value = state.enabled
  const enabled =
    value === true || value === 'true' ? true : value === false || value === 'false' ? false : null
  if (!enabled) issues.push(enabled === false ? '当前资料版本的广告开关已关闭' : '当前资料版本未确认广告开关')
  return { issues, service: ad.status, enabled }
}

export function tapStats(v, days, end = dateBefore(1)) {
  assert(
    v?.metric === 'mini_device' && !v.in_error && Array.isArray(v.series) && v.series.length <= days,
    '没有有效的 TapTap 设备日报',
  )
  const from = dateBefore(days - 1, end)
  assert(!v.period || (v.period.start_date === from && v.period.end_date === end), 'TapTap 设备日报日期不符')
  return v.series.map(({ timestamp, values }) => {
    assert(validDay(timestamp) && timestamp >= from && timestamp <= end, 'TapTap 返回的统计日期超出请求范围')
    const row = { day: timestamp, channel: 'taptap', version: 'unknown' }
    for (const [key, field] of [
      ['active_device_num', 'users'],
      ['new_active_device_num', 'newDevices'],
    ]) {
      if (values?.[key] == null) continue
      assert(Number.isSafeInteger(values[key]) && values[key] >= 0, '设备指标无效')
      row[field] = values[key]
    }
    assert(row.users != null || row.newDevices != null, '设备指标缺失，未写入')
    return row
  })
}
export { wxAds } from './wx-report.mjs'
