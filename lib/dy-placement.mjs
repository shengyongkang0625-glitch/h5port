import { dymgAdInventory } from './dy-report.mjs'
import { failure } from './hub-evidence.mjs'

// Results are safe for CLI diagnostics. Do not select, configure or enable an ad.
export async function douyinPlacements(p, services = {}) {
  const app = p.cfg.channels.toutiao
  const unit = app?.adUnitId
  const configured = typeof unit === 'string' && unit !== 'local-test' && /^[a-zA-Z0-9_-]{3,128}$/.test(unit)
  const result = {
    command: 'dy-placements',
    channel: 'toutiao',
    readOnly: true,
    targetVerified: false,
    traffic: { status: 'skipped' },
    placements: { status: 'skipped', configured },
  }
  const finish = (code, next) => ({ ...result, at: new Date().toISOString(), ok: code === 'READY', code, next })
  const failed = (error) => {
    const { code, reason } = failure(error)
    return finish(code, reason)
  }
  if (!app?.appId)
    return finish('CONFIG', '请先在 channels.toutiao.appId 填写目标小游戏的 AppID。')
  let checked
  try {
    checked = await dymgAdInventory(p.root, app, services)
  } catch (error) {
    result.traffic.status = 'failed'
    return failed(error)
  }
  const { traffic, items } = checked
  result.targetVerified = true
  result.traffic = { status: 'read', ...traffic }
  if (!traffic.ready) {
    const reasons = [
      !traffic.hasPermission && '该小游戏暂不具备开通流量主的资格',
      !traffic.isBodyVerify && '主体资质尚未通过认证',
      traffic.isBlock && '平台限制中',
      traffic.needContract && '流量主协议待签署',
    ]
    return finish('TRAFFIC_BLOCKED', reasons.filter(Boolean).join('，') + '。未查询广告位。')
  }
  if (checked.failure) {
    result.placements.status = 'failed'
    return failed({ code: checked.failure })
  }
  const rewarded = items.filter((row) => row.type === '2')
  const available = rewarded.filter((row) => row.enabled && !row.banned)
  const matched = items.find((row) => row.matched)
  const usable = available.some((row) => row.matched)
  result.placements = {
    status: 'read',
    total: items.length,
    rewarded: rewarded.length,
    available: available.length,
    configured,
    matched: !!matched,
    usable,
    items,
  }
  if (usable) return finish('READY', '项目配置与已启用、未封禁的激励视频广告位匹配。仍需真机验证填充与发奖。')
  if (!available.length) return finish('NO_REWARDED_PLACEMENT', '未发现已启用且未封禁的激励视频广告位。')
  if (!configured) return finish('UNIT_REQUIRED', '请在平台核对要使用的激励视频广告位，再配置 channels.toutiao.adUnitId。')
  if (!matched) return finish('UNIT_MISMATCH', '项目配置的广告位未出现在此游戏的广告位清单中。')
  return finish('UNIT_UNAVAILABLE', '项目配置的广告位类型、开关或封禁状态不符合激励视频要求。')
}
