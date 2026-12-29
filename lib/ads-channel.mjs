import { assert, channels, dateBefore, day, validDay } from './core.mjs'
import { ingest, tx } from './store.mjs'
import { validTarget, tokenFor } from './report-profile.mjs'
import { wxAccount, wxAds } from './wx-report.mjs'
import { dymgStats, dymgReady } from './dy-report.mjs'
import { douyinPlacements } from './dy-placement.mjs'
import { tapEligibility } from './adapters.mjs'
import { failure } from './hub-evidence.mjs'
import { boundKey, unchanged } from './ads-proof.mjs'

const noMatch = '请先用 lightfold connect 绑定该作品，勿借用其他游戏的 ID。'
const dySetup = '请在 Node 24 下运行 lightfold connect --setup --to 抖音 并核对 hub dy-auth status。'
function blocked(e, c) {
  const { code, reason } = failure(e)
  if (code === 'TOKEN_EXPIRED')
    return { code, message: '抖音访问令牌已到期或即将到期。未刷新，请核对 lightfold hub dy-auth status。' }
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
  if (channels[c].ad === '禁用')
    return { ...result, code: 'UNSUPPORTED', message: 'Lightfold 未在此渠道接入激励视频。' }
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
              ? '请用 lightfold connect --to 抖音 --ad-unit 广告位ID 绑定已有激励位。'
              : r.next,
      }
    }
    const inventory = await (services.wx || wxAccount)(
      app.appId,
      (services.token || tokenFor)(p, c),
      fetch,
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
        : '请核对微信后台已有激励广告位并通过 connect --ad-unit 绑定。',
    }
  } catch (e) {
    return { ...result, ...blocked(e, c) }
  }
}
export async function pullIncome(p, db, { start, end, days }, services = {}) {
  assert(
    validDay(start) &&
      validDay(end) &&
      end < day() &&
      days >= 1 &&
      days <= 90 &&
      start === dateBefore(days - 1, end),
    '官方日报仅支持截至昨天的 1 到 90 个完整日',
  )
  const results = []
  for (const c of p.targets) {
    const app = p.cfg.channels[c]
    const add = (code, message, extra = {}) => results.push({ channel: c, code, message, ...extra })
    if (c !== 'toutiao' && c !== 'wechat') {
      add(
        'UNSUPPORTED',
        c === 'taptap' ? 'TapTap 官方 CLI 的小游戏内购与 REP 收益可用 lightfold data --to TapTap --online 查询。激励分成需另导入日报。' : '此渠道不查询激励收入。',
      )
      continue
    }
    if (!validTarget(app, c)) {
      add('UNBOUND', noMatch)
      continue
    }
    if (c === 'toutiao' && !services.dyStats && !dymgReady()) {
      add('CONFIG', dySetup)
      continue
    }
    let rows
    try {
      rows =
        c === 'toutiao'
          ? await (services.dyStats || dymgStats)(p.root, app, 'ads', { start, end })
          : await (services.wxStats || wxAds)(days, end, fetch, (services.token || tokenFor)(p, c), app.appId)
      assert(c !== 'wechat' || rows.account?.appId === app.appId, 'unknown')
      assert(
        Array.isArray(rows) &&
          rows.length <= days &&
          rows.every(
            (r) =>
              r.channel === c &&
              r.version === 'unknown' &&
              r.day >= start &&
              r.day <= end &&
              Number.isSafeInteger(r.revenueFen) &&
              Number.isSafeInteger(r.impressions),
          ),
        'unexpected',
      )
    } catch (e) {
      const b = blocked(e, c)
      add(b.code, b.message)
      continue
    }
    if (!rows.length) {
      add('NO_DATA', '官方未返回明细，本机历史未改动。')
      continue
    }
    try {
      tx(db, () => {
        unchanged(p)
        for (const r of rows) {
          const old = db
            .prepare(
              "SELECT body FROM daily WHERE source='live' AND channel=? AND day=? AND version='unknown'",
            )
            .get(c, r.day)
          const prior = JSON.parse(old?.body || '{}')
          assert(
            prior.revenueFen == null ||
              (prior.revenueFen === r.revenueFen && prior.impressions === r.impressions),
            'conflict',
          )
        }
        ingest(db, p, rows, true)
      })
      add(
        rows.length === days ? 'COMPLETE' : 'PARTIAL',
        '官方日报返回 ' + rows.length + '/' + days + ' 天。已合并到本机，未回报的日期保留原状。',
        { rows: rows.length, dates: rows.map((r) => r.day) },
      )
    } catch {
      add('CONFLICT', '目标变化、数据冲突或日报异常，本渠道整批未写入。')
    }
  }
  return results
}
