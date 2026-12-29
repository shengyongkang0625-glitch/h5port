import { dateBefore } from './core.mjs'

const messages = {
  TAP_TARGET: '广告服务返回的作品与所绑定的 TapTap 游戏不符，已拦截本次结果',
  TAP_METRIC: 'TapTap 未返回预期指标或日期，请核对报表口径和可用权限',
  TOY_TOOL: '未安装 B 站官方 Toy CLI',
  TOY_AUTH: 'Toy 未登录或登录已失效',
  TOY_PERMISSION: '需核对 Toy 作品权限',
  TOY_QUERY: 'Toy 查询失败，请检查连接和工具版本',
  TOY_IDENTITY: 'Toy 账号身份异常或查询期间切换账号',
  TOY_OWNER: '当前账号作品列表未找到目标 toyId',
  TOY_LIMIT: '作品列表超过查询范围，归属未确认',
  TOY_PAGE: '作品列表分页不一致',
  TOY_WINDOW: 'Toy 查询范围无效',
  TOY_STATS: '作品标识、日期或 PV/UV 异常',
  TOY_TARGET: '缺有效 toyId',
  WX_APP_MISMATCH: '微信返回的 AppID 与目标不符，本批数据已拦截',
  WX_TREND: '微信访问趋势的日期或数据异常',
  WX_BASE: '日趋势新用户数与留存基数不一致，本批不显示留存',
  WX_RETAIN: '微信留存的日期、分母或回访人数异常',
  WX_GAME_ONLY: '微信 61502，该小游戏需使用专用分析接口',
  WX_GAME_METRIC: '小游戏指标或查询粒度不适用',
  WX_GAME_DATA: '小游戏分析的日期、指标或分组异常',
  WX_NOT_READY: '微信数据尚未就绪，请稍后核验',
  WX_DATE: '请核对微信报表日期范围',
  WX_FORMAT: '微信报表格式异常',
  WX_BUSY: '微信服务暂时繁忙，请稍后重试',
  WX_HTTP: '微信接口连接异常',
  WX_API: '微信接口返回错误，请检查权限和接口状态',
  WX_APP_UNVERIFIED: '缺少广告位归属信息',
  WX_TOKEN_INVALID: '微信令牌无效',
  WX_TOKEN_EXPIRED: '微信令牌已失效，请在外部更新',
  WX_PERMISSION: '微信报表权限不足',
  WX_RATE_LIMIT: '微信接口限流',
  WX_IP: '请核对出口 IP 白名单',
  WX_NOT_PUBLISHER: '微信返回无效流量主，请核对流量主资格，收入未知',
  WX_SUMMARY: '微信日报与汇总不符',
  WX_PAGINATION: '微信报表分页不完整',
  WX_NETWORK: '微信报表连接失败',
  WX_UNIT: '微信收入单位异常',
  WX_DUPLICATE: '微信报表维度重复',
  WX_AMOUNT: '微信金额或展示量异常',
  TOKEN_INVALID: '抖音未登录或报表令牌无效',
  TOKEN_EXPIRED: '抖音授权已失效，请在外部更新',
  PERMISSION: '抖音报表权限不足',
  UNPUBLISHED: '抖音小游戏尚未发布，首次发布后再核验',
  TRAFFIC_NOT_OPEN: '小游戏尚未申请开通流量主广告，开通后再核验广告收入',
  FEATURE_UNAVAILABLE: '抖音暂未开放此项功能',
  LIMIT: '抖音查询限流',
  TARGET: '抖音授权或返回的应用与目标不符，本批数据已拦截',
  CONTRACT: '抖音报表格式、分页、日期或金额异常',
  NETWORK: '抖音只读查询失败',
  CONFIG: '请核对抖音报表凭据或 dymg 版本',
  UNKNOWN: '未能核验，请检查工具、账号、报表结构和权限',
}
export function failure(error) {
  const code = typeof error?.code === 'string' && Object.hasOwn(messages, error.code) ? error.code : 'UNKNOWN'
  return { code, reason: messages[code] }
}
export function dyEmptyReason(code) {
  if (code === 'NO_SAMPLE') return '所选日期无样本。'
  if (code === 'UNSPECIFIED') return '平台未返回数据，也未说明原因。'
  return '平台未返回数据，具体原因请在抖音后台核对。'
}
// Older caches can contain one successful module next to a contradictory
// AppID, or records from separate requests. Never combine them as one proof.
export function toutiaoBatch(reads) {
  if (!reads.length) return reads
  const { at, from, end } = reads.reduce((a, b) => (Date.parse(b.at) > Date.parse(a.at) ? b : a))
  const mismatch = reads.some((r) => r.at === at && r.failure?.code === 'TARGET')
  return reads.map((r) => {
    const historical =
      r.at !== at ||
      r.from !== from ||
      r.end !== end ||
      (r.status === 'read' &&
        ((r.valueSource && r.valueSource !== 'current') || (r.successAt && r.successAt !== at)))
    if (!mismatch && !historical) return r
    return {
      key: r.key,
      name: r.name,
      at,
      from,
      end,
      profileChanged: r.profileChanged,
      status: 'failed',
      failure: failure({ code: mismatch ? 'TARGET' : 'CONTRACT' }),
      valueSource: 'none',
      value: null,
      changed: null,
    }
  })
}
const modes = {
  issued: '微信按指定 AppID 签发的凭据可读该应用数据',
  owner: 'Toy 当前账号的作品列表与统计匹配',
  inventory: '广告位清单与 AppID 匹配',
  authorized: '账号授权游戏列表匹配',
  request: '按指定 AppID 查询成功，归属未独立核实',
  application: '广告服务返回的应用匹配',
  listing: '作品列表匹配',
  scoped: '仅确认目标查询可读',
}
const daily = {
  ads: ['impressions', 'revenueFen'],
  device: ['users', 'newDevices'],
  behavior: ['visits', 'users'],
  toy: ['visits', 'users'],
}
const other = {
  wxTrend: ['users', 'visits', 'opens', 'newUsers'],
  wxRetain: ['d1', 'd3', 'd7'],
  retention: ['d1', 'd3', 'd7'],
  conversion: ['startRate'],
  store: ['storePv'],
  duration: ['durationRaw'],
  favorites: ['favorites'],
  launcher: ['launchRate'],
}
export const staleRead = (at) =>
  !Number.isFinite(Date.parse(at)) ||
  Date.now() - Date.parse(at) > 86400000 ||
  Date.parse(at) > Date.now() + 60000
function compare(db, channel, reads) {
  const checks = [],
    diffs = []
  let matched = 0,
    unrecorded = 0,
    split = 0
  const find = db.prepare("SELECT version,body FROM daily WHERE source='live' AND channel=? AND day=?")
  for (const r of reads) {
    const gameApi = r.api === 'getGameAnalysisData'
    const names =
      gameApi && r.key === 'wxTrend'
        ? ['users', 'gameVisits', 'registrations']
        : gameApi && r.key === 'wxRetain'
          ? ['regNextRaw', 'regSevenRaw']
          : daily[r.key] || other[r.key]
    if (!names || r.status === 'failed') continue
    const rows = r.status === 'read' ? r.value?.rows || [] : []
    const byDay = new Map(rows.map((row) => [row.day, row]))
    for (const field of names) {
      const last =
        !gameApi && ['retention', 'wxRetain'].includes(r.key)
          ? dateBefore(Number(field.slice(1)), r.end)
          : r.end
      const missing = [],
        excluded = []
      let expected = 0,
        zeros = 0
      for (let d = last; d >= r.from; d = dateBefore(1, d)) {
        if (!gameApi && r.key === 'wxRetain' && r.status === 'read' && r.value?.noCohort?.includes(d)) {
          excluded.push(d)
          continue
        }
        expected++
        const value = byDay.get(d)?.[field]
        if (value == null) {
          missing.push(d)
          continue
        }
        if (value === 0) zeros++
        if (!daily[r.key] && !(r.key === 'wxTrend' && ['users', 'visits'].includes(field))) continue
        const local = find.all(channel, d)
        if (local.some((t) => t.version !== 'unknown')) {
          split++
          continue
        }
        const old = local.length ? JSON.parse(local[0].body)[field] : null
        if (old == null) unrecorded++
        else if (value === old) matched++
        else diffs.push({ day: d, metric: field, platform: value, ledger: old, delta: value - old })
      }
      checks.push({
        key: r.key,
        metric: field,
        expected,
        present: expected - missing.length,
        zeros,
        missing: missing.reverse(),
        ...(excluded.length ? { noCohort: excluded.reverse() } : {}),
      })
    }
  }
  return { checks, ledger: { matched, unrecorded, split, diffs } }
}
export function evidence(db, c, setup, reads) {
  if (c === 'toutiao') reads = toutiaoBatch(reads)
  const at = reads[0]?.at
  const changed = reads.some((r) => r.profileChanged)
  const stale = !!at && reads.some((r) => staleRead(r.at))
  const current = reads.filter((r) => r.at === at)
  const failed = current.filter((r) => r.status === 'failed')
  const success = current.filter((r) => r.status === 'read' || r.status === 'empty')
  const mode =
    success.find((r) => r.proof && r.proof !== 'scoped')?.proof ||
    (success.some((r) => r.key === 'listing') ? 'listing' : success.length ? 'scoped' : null)
  const { checks, ledger } = compare(db, c, current)
  const gaps = checks.reduce((n, t) => n + t.missing.length, 0)
  const verified =
    !!mode && ['owner', 'inventory', 'authorized', 'application', 'listing', 'issued'].includes(mode)
  const status = !setup.ready
    ? 'blocked'
    : !at
      ? 'pending'
      : changed
        ? 'changed'
        : stale
          ? 'stale'
          : !success.length
            ? 'failed'
            : failed.length
              ? 'partial'
              : !current.some((r) => r.status === 'read' && (r.key !== 'wxRetain' || r.value?.rows?.length))
                ? 'empty'
                : gaps
                  ? 'incomplete'
                  : ledger.diffs.length
                    ? 'conflict'
                    : ledger.split
                      ? 'split'
                      : verified
                        ? 'verified'
                        : 'readable'
  const label = {
    changed: '清单已更新，待重核',
    blocked: '缺接入条件',
    pending: '待联网核验',
    stale: '核验已过期',
    failed: '查询失败',
    partial: '部分可读',
    empty: '平台无数据',
    incomplete: '日报有缺项',
    conflict: '账本有差异',
    split: '版本口径待核对',
    verified: '目标与数据已核验',
    readable: '可读，归属待核',
  }[status]
  const next = !setup.ready
    ? setup.reason
    : changed
      ? '报表清单已更换，重新核验后再合入'
      : failed[0]?.failure?.reason ||
        (!at || stale
          ? '只读核验所选渠道'
          : ledger.diffs.length
            ? '先复核逐日差异，账本未改动'
            : ledger.split
              ? '请将全版本与分版本口径分开核对'
              : gaps
                ? '检查统计延迟和缺报日期'
                : !verified
                  ? '请在官方后台独立确认目标'
                  : ledger.unrecorded
                    ? '有数据尚未入账，按需预览'
                    : '按原周期复核')
  return {
    status,
    label,
    at,
    stale,
    targetVerified: verified && setup.ready && !stale && !changed,
    verified: status === 'verified',
    proof: modes[mode] || '缺少本次归属证据',
    next,
    checks,
    gaps,
    ledger,
    failures: failed.map((r) => ({ key: r.key, ...(r.failure || failure()) })),
  }
}
