import { cachedWechat, cachedDoctor } from './official-tools.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { channels, assert, home, local, atomic, hash, numeric, dateBefore, validDay } from './core.mjs'
import { stage } from './build.mjs'

import { quickCheck, quickBuild } from './quick.mjs'
import { leyuanCheck, leyuanUpload } from './leyuan.mjs'
import { miniCheck, miniUpload } from './mini.mjs'
import { dymgStats } from './dy-report.mjs'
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
  const name = channels[c].tool
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue
    const file = path.join(dir, name)
    try {
      fs.accessSync(file, fs.constants.X_OK)
      if (fs.statSync(file).isFile()) return file
    } catch {}
  }
  return null
}
export const parseJson = (s) =>
  JSON.parse(s.trim(), (key, v, context) =>
    typeof v === 'number' && Number.isInteger(v) && !Number.isSafeInteger(v) ? context.source : v,
  )
export function run(tool, args, cwd) {
  return new Promise((resolve, reject) => {
    if (!tool) return reject(new Error('缺少官方工具，运行 doctor 检查'))
    const env = { ...process.env, MINIGAME_HELPER_DISABLE_AUTO_UPDATE: '1' }
    for (const k of [
      'H5PORT_UPLOAD_TOKEN',
      'H5PORT_ALIPAY_KEY_PATH',
      'H5PORT_WX_TOKEN',
      'H5PORT_REPORT_KEYS',
      'WECHAT_PRIVATE_KEY',
      'WECHAT_PRIVATE_KEY_PATH',
    ])
      delete env[k]
    execFile(
      tool,
      args,
      { cwd, env, timeout: 750000, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024 },
      (err, out) => {
        let data
        try {
          data = parseJson(out)
        } catch {}
        if (
          err ||
          !data ||
          data.ok === false ||
          data.success === false ||
          data.error ||
          data.errors?.length
        ) {
          const code = err?.code ?? data?.exit_code
          const msg =
            code === 4 && tool.includes('douyin')
              ? '需要抖音小站登录和使用资格'
              : code === 6 && tool.includes('douyin')
                ? '平台处理异常，先核对任务状态'
                : err?.killed
                  ? '执行超时，请核对平台状态'
                  : '官方工具未返回有效成功回执，请用官方工具核对'
          const error = new Error(path.basename(tool) + ' ' + msg + (code ? ' (' + code + ')' : ''))
          if (data?.task_id) error.task = String(data.task_id)
          reject(error)
        } else resolve(data)
      },
    )
  })
}
export function requirements(p, c, options = {}) {
  const app = p.cfg.channels[c],
    issues = []
  if (channels[c].manual) return ['需在平台交接，' + channels[c].route]
  if (c === 'poki' && !app.gameId) issues.push('需 Poki gameId，核对授权范围')
  if (c === 'leyuan' && !app.reviewedSha256)
    issues.push('先以 233 官方工具检查兼容性，再填写对应的 reviewedSha256')
  if (c === 'toutiao' && !/^tt[A-Za-z0-9]{8,40}$/.test(app.appId || '')) issues.push('需抖音小游戏 AppID')
  if (c === 'alipay' && !/^[0-9]{12,24}$/.test(app.appId || '')) issues.push('需支付宝小游戏 AppID')
  if (c === 'web')
    try {
      receiver(app)
    } catch (e) {
      issues.push(e.message)
    }
  if (!(options.ide && c === 'toutiao') && !executable(p, c)) issues.push('缺少 ' + channels[c].tool)
  if (c === 'taptap' && (!numeric(app.appId) || !numeric(app.devId)))
    issues.push('填写 devId、appId 数字字符串')
  if (c === 'bilibili' && (app.toyId ? !numeric(app.toyId) : !/^[A-Za-z0-9_-]{1,64}$/.test(app.slug || '')))
    issues.push('填写 slug 或已有 toyId')
  if (c === 'douyin') {
    if ([...p.cfg.name].length > 30) issues.push('标题不得超过 30 字')
    if (app.taskId && !/^[a-zA-Z0-9_-]{1,90}$/.test(app.taskId)) issues.push('核对 taskId')
    if (!app.taskId && !app.cover) issues.push('新建任务需竖版封面 cover')
    if (app.cover)
      try {
        cover(p)
      } catch {
        issues.push('请核对 cover，须为项目内 PNG/JPG 竖图，≤10 MiB')
      }
  }
  if (c === 'wechat') {
    if (!/^wx[a-zA-Z0-9]{16}$/.test(app.appId || '')) issues.push('填写微信小游戏 appId')
    const key = process.env.WECHAT_PRIVATE_KEY_PATH
    if (
      !key ||
      !path.isAbsolute(key) ||
      !fs.existsSync(key) ||
      !fs.statSync(key).isFile() ||
      fs.realpathSync(key).startsWith(p.src + path.sep)
    )
      issues.push('WECHAT_PRIVATE_KEY_PATH 需指向包外的上传密钥绝对路径')
  }
  return issues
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
const ids = (a) => ['--dev-id', a.devId, '--app-id', a.appId]
const positiveTarget = (a) => assert(numeric(a.devId) && numeric(a.appId), '请先设置正确的 devId 和 appId')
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
  const checker = c === 'bilibili' && (process.env.H5PORT_TOY_DOCTOR || cachedDoctor())
  const bundleCheck = c === 'leyuan' && process.env.H5PORT_233_CHECK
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
        findings: warnings.map((x) => String(x.message).length > 4096 ? String(x.message).slice(0, 4096) + '…（已截断）' : String(x.message)),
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
export async function native(p, c, action, { days = 7, end = dateBefore(1), dry = false } = {}) {
  assert(Number.isInteger(days) && days > 0 && days <= 90 && validDay(end), '最长 90 天，请核对日期')
  assert(channels[c]?.native.includes(action), '该渠道不支持此原生操作，请运行 channels 查看')
  const app = p.cfg.channels[c],
    tool = executable(p, c)
  if (c === 'taptap') {
    positiveTarget(app)
    const page = { page: 1, page_size: 20 }
    const [command, data] = {
      ad: ['game-service ad-config get'],
      switch: ['app get-module', { module_id: 'package' }],
      versions: ['package-management list-h5-packages', page],
      sign: ['game-sign list-activities', page],
      news: ['whats-new list', page],
      gallery: ['image-gallery list-activities', page],
      stats: [
        'dashboard-stats get',
        { metric: 'mini_device', start_date: dateBefore(days - 1, end), end_date: end },
      ],
    }[action]
    const args = [...command.split(' '), ...ids(app), '--json']
    if (data) args.push('--data', JSON.stringify(data))
    if (dry) args.push('--dry-run')
    const r = await run(tool, args, p.root)
    if (dry) {
      assert(r.ok && r.dry_run, '原生预演失败')
      return { action, dry: true }
    }
    const v = r.data?.result
    assert(
      r.ok && !r.dry_run && r.data.status === 'completed' && v && v.ok !== false && !v.in_error,
      '平台未完成或数据暂不可用',
    )
    if (action === 'versions')
      return {
        total: v.total,
        page: v.page,
        pageSize: v.page_size,
        list: v.list.map((r) => ({
          versionId: String(r.package_id),
          release: r.is_releasing,
          bytes: r.file_size,
          orientation: r.screen_orientation,
          risk: r.version_risk_audit?.review_status,
        })),
      }
    if (action === 'switch')
      return { revision: v.revision, enabled: v.fields?.miniapp_ad_enabled?.current_value ?? null }
    if (action === 'ad')
      return {
        app_id: v.app_id,
        status: v.status,
        status_reason: v.status_reason,
        selected_space_id: v.selected_space_id,
        screen_orientation: v.screen_orientation,
        risk_blocked: v.risk_blocked,
      }
    return v
  }
  if (c === 'poki') {
    assert(
      [app.teamId, app.gameId].every((v) => typeof v === 'string' && /^[a-zA-Z0-9_-]+$/.test(v)),
      '请设置 teamId、gameId',
    )
    assert(tool, '未安装 Poki CLI')
    const args = [
      'data',
      'run',
      action === 'earnings' ? 'game-earnings' : 'game-gameplays',
      '--team',
      app.teamId,
      '--game',
      app.gameId,
      '--from-date',
      dateBefore(days - 1, end),
      '--to-date',
      end,
      '--format',
      'json',
    ]
    if (dry) args.push('--validate-only')
    return run(
      tool.endsWith('.js') ? process.execPath : tool,
      tool.endsWith('.js') ? [tool, ...args] : args,
      p.root,
    )
  }
  assert(!dry, 'dry-run 仅用于 TapTap 或 Poki 原生命令')
  if (c === 'bilibili') {
    assert(numeric(app.toyId), '需已有 toyId')
    return run(
      tool,
      action === 'stats'
        ? ['stats', app.toyId, '--start', dateBefore(days - 1, end), '--end', end, '--json']
        : ['video', 'list', app.toyId, '--json'],
      p.root,
    )
  }
  if (c === 'douyin') {
    assert(/^[A-Za-z0-9_-]{1,90}$/.test(app.taskId || ''), '请配置 taskId')
    const r = await run(tool, ['status', '--task', app.taskId, '--json'], p.root)
    return {
      task: app.taskId,
      stage: r.task?.stage_text,
      publish: r.task?.publish_status_text || r.publish_status_text,
      fail: r.task?.fail_reason,
    }
  }
  if (c === 'toutiao') return dymgStats(p.root, app, action, { start: dateBefore(days - 1, end), end })
  assert(
    /^wx[a-zA-Z0-9]{16}$/.test(app.appId || '') && app.appId === process.env.H5PORT_WX_APP_ID,
    '请核对该游戏报表令牌对应的 H5PORT_WX_APP_ID',
  )
  return wxAds(days, end)
}
import { wxAds } from './wx-report.mjs'
export { wxAds }
