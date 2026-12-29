import { channels } from './catalog.mjs'
import { compile } from './build.mjs'
import { requirements, tapEligibility } from './adapters.mjs'
import { current } from './store.mjs'

export function adIssues(p, c, info) {
  const app = p.cfg.channels[c],
    channel = channels[c],
    blockers = []
  if (channel.ad === '禁用') return ['此适配器不支持激励广告']
  if (c === 'crazygames' && app.launch !== 'full')
    blockers.push('仅 Full Launch 可变现，确认后将 launch 设为 full')
  if (c === 'poki' && app.deal === 'nonexclusive') blockers.push('非独家一次性许可请单独核算，不计广告分成')
  if (!info) blockers.push('先修复构建')
  else if (!info.signals.rewarded)
    blockers.push('未检测到 .rewarded()，需要游戏内主动领取入口和完播发奖逻辑')
  if (
    channel.format === 'mini' &&
    (!app.adUnitId || app.adUnitId === 'local-test') &&
    !(c === 'quickgame' && Object.keys(app.adUnits || {}).length)
  )
    blockers.push(c === 'quickgame' ? '填写 adUnits 厂商广告位' : '填写 channels.' + c + '.adUnitId')
  return blockers
}
export function diagnose(p, db, c) {
  const channel = channels[c],
    app = p.cfg.channels[c],
    config = current(db, c)
  const issues = requirements(p, c)
  let info, error
  try {
    info = compile(p, db, c).info
  } catch (e) {
    error = e.message
    issues.unshift(error)
  }
  if (channel.format === 'h5' && p.cfg.exclusiveWeb && p.cfg.exclusiveWeb !== c)
    issues.push('与网页独家配置冲突')
  if (c === 'leyuan' && info && app.reviewedSha256 && app.reviewedSha256 !== info.sha256)
    issues.push('已审摘要与当前包不一致')
  const blockers = adIssues(p, c, info)
  if (config.ads) issues.push(...blockers.filter((v) => v !== '先修复构建'))
  if (!config.ads && channel.ad !== '禁用') blockers.push('本地激励开关关闭')
  const ad = {
    requested: config.ads,
    blockers,
    eligibility: channel.ad === '禁用' ? '不可用' : '未核验',
    next: channel.route,
  }
  return {
    channel: c,
    ...channel,
    build: info ? 'passed' : 'failed',
    buildError: error,
    bytes: info?.bytes,
    warnings: info?.warnings || [],
    signals: info?.signals,
    signalScope: '静态调用线索。请实际通关验证可点击、完播回调、发奖和存档。',
    issues,
    account: '未查验',
    monetization: ad,
    telemetry: ['web', 'taptap', 'wechat', 'toutiao'].includes(c)
      ? app.endpoint
        ? '已配置采集地址，需验证上报'
        : '未配置采集地址'
      : '无外部采集',
    release: !info ? '无法构建' : channel.manual ? '需人工交接' : issues.length ? '存在阻断' : '可预检',
  }
}
export async function doctor(p, db, online = false) {
  const rows = p.targets.map((c) => diagnose(p, db, c))
  const tap = rows.find((r) => r.channel === 'taptap')
  if (online && tap) {
    let result
    try {
      result = await tapEligibility(p)
      tap.account = '广告服务和资料读取成功'
      tap.monetization.eligibility = result.issues.length ? '未满足' : '平台配置匹配，待真机验证'
      tap.monetization.service = result.service
      tap.monetization.switch = result.enabled
    } catch (e) {
      result = { issues: ['未能核验 TapTap · ' + e.message] }
      tap.account = '核验失败'
    }
    tap.monetization.blockers.push(...result.issues)
    if (tap.monetization.requested || tap.account === '核验失败') {
      tap.issues.push(...result.issues)
      if (result.issues.length && tap.build === 'passed') tap.release = '存在阻断'
    }
  }
  return rows
}
