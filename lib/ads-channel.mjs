import { validTarget, tokenFor } from './report-profile.mjs'
import { wxAccount } from './wx-report.mjs'
import { dymgReady } from './dy-report.mjs'
import { douyinPlacements } from './dy-placement.mjs'
import { tapEligibility } from './adapters.mjs'
import { boundKey } from './ads-proof.mjs'
import { failure } from './data-errors.mjs'

const noMatch = '请先用 lightfold connect 绑定渠道 ID。'
const dySetup = '请配置经校验的 dymg 0.10.0 和 Node 24。'
function blocked(e, c) {
  const { code, reason } = failure(e)
  if (code === 'TOKEN_EXPIRED')
    return { code, message: '抖音访问令牌已到期或即将到期。请在官方工具核对授权。' }
  if (code !== 'UNKNOWN') return { code, message: reason }
  return {
    code: 'UNCONFIRMED',
    message:
      c === 'wechat'
        ? '请核对微信报表授权和对应 AppID。无需在 Lightfold 输入密钥。'
        : '未确认官方授权，请核对登录与作品权限。',
  }
}
export async function checkPlacement(p, c, services = {}) {
  const app = p.cfg.channels[c]
  const result = { channel: c, binding: boundKey(p, c), ready: false }
  if (!['taptap', 'toutiao', 'wechat'].includes(c))
    return { ...result, code: 'UNSUPPORTED', message: '此渠道不支持广告位查询。' }
  if (!validTarget(app, c)) return { ...result, code: 'UNBOUND', message: noMatch }
  try {
    if (c === 'taptap') {
      const r = await (services.tap || tapEligibility)(p)
      const ready = !r.issues.length && r.enabled === true && r.service === 'active'
      return {
        ...result,
        code: ready ? 'READY' : 'BLOCKED',
        ready,
        message: ready
          ? '平台激励服务和广告开关已核对。'
          : r.issues.map((v) => (v.startsWith('TapTap 广告服务') ? 'TapTap 广告服务不可用' : v)).join('，') ||
            '平台未确认可用。',
      }
    }
    if (c === 'toutiao') {
      if (!services.dy && !dymgReady()) return { ...result, code: 'CONFIG', message: dySetup }
      const r = await (services.dy || douyinPlacements)(p)
      const ready = !!(r.ok && r.targetVerified && r.traffic?.ready && r.placements?.usable && app.adUnitId)
      return {
        ...result,
        code: r.code,
        ready,
        available: r.placements?.available,
        message:
          r.code === 'TOKEN_EXPIRED'
            ? blocked({ code: r.code }, c).message
            : r.code === 'UNIT_REQUIRED'
              ? '请用 connect --to toutiao --ad-unit 绑定激励广告位。'
              : r.next,
      }
    }
    const inventory = await (services.wx || wxAccount)(
      app.appId,
      (services.token || tokenFor)(p, c),
      services.fetch || fetch,
      app.adUnitId,
    )
    const ready = !!(
      app.adUnitId &&
      app.adUnitId !== 'local-test' &&
      inventory.matched &&
      inventory.appId === app.appId
    )
    return {
      ...result,
      ready,
      code: ready ? 'MATCHED' : 'UNIT_UNCONFIRMED',
      message: ready
        ? '已核对广告位归属。类型、可用状态与填充仍需核验。'
        : '请核对微信已有激励广告位并用 connect --to wechat --ad-unit 绑定。',
    }
  } catch (e) {
    return { ...result, ...blocked(e, c) }
  }
}
