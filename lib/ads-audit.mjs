import { assert, dateBefore, day, validDay } from './core.mjs'
import { compile } from './build.mjs'
import { native } from './adapters.mjs'
import { dySummary } from './dy-events.mjs'
import { liveRewardEvents } from './income-proof.mjs'
import { unchanged } from './ads-proof.mjs'

export function auditPeriod({ days = 14, end = day() }) {
  assert(/^\d{1,3}$/.test(String(days)) && +days >= 1 && +days <= 366 &&
    validDay(end) && end >= '0002-01-01' && end <= day(),
  '请提供 1~366 天和不晚于今天的截止日 YYYY-MM-DD')
  return { start: dateBefore(Number(days) - 1, end), end }
}

// A receipt links a local build to an upload, never to a public release.
// Don't skip a more recent ambiguous upload, or compare an old application.
function upload(db, p, c, info) {
  const app = p.cfg.channels[c]
  const target = c === 'taptap' ? [app.devId, app.appId] : app.appId
  const rows = db.prepare(`SELECT at,body,status FROM uploads WHERE mode='live' AND channel=?
    AND status IN ('uploaded','confirmed','unknown','running') ORDER BY at DESC,rowid DESC`)
  for (const r of rows.iterate(c)) {
    const b = JSON.parse(r.body)
    if (JSON.stringify(b.target) !== JSON.stringify(target)) continue
    const meta = { at: r.at, version: b.version }
    if (r.status !== 'uploaded' || !b.receipt) return { ...meta, state: 'unconfirmed' }
    if (info.version !== b.version || info.sha256 !== b.sha256) return { ...meta, state: 'changed' }
    return { ...meta, state: 'matched', ...(c === 'taptap' ? { versionId: b.receipt.versionId } : {}) }
  }
  return { state: 'absent' }
}

async function tapVersion(p, receipt, bytes, api) {
  if (!receipt.versionId) return null
  try {
    const page = await (api.versions || native)(p, 'taptap', 'versions')
    const row = page.list.find(x => x.versionId === String(receipt.versionId))
    if (!row) return { state: 'not_in_page' }
    return { state: row.bytes === bytes ? 'size_matched' : 'size_mismatch',
      releasing: typeof row.release === 'boolean' ? row.release : null }
  } catch {
    return { state: 'unavailable' }
  }
}

const uploadText = {
  unconfirmed: '最近上传结果仍需到平台复核，请勿重传。',
  changed: '本地版本或包摘要与最近开发版回执不一致。',
  matched: '本地包与最近开发版回执的版本、作品和摘要一致。',
  absent: '当前作品没有可核对的本机上传回执。',
}

async function inspect(p, db, range, item, api) {
  const c = item.channel, notes = []
  if (c === 'bilibili') return { ...item, state: 'unsupported', summary: '未接入激励广告', notes }
  const live = liveRewardEvents(db, c, p.cfg.version, range.start, range.end)
  const build = { sha256: null, ads: null }
  let receipt = null, platform = null, ide = null, info
  try {
    info = compile(p, db, c).info
  } catch {
    notes.push('当前构建未通过，不能核对回执。用 lightfold check --to ' + c + ' 查看原因。')
  }
  if (info) {
    build.sha256 = info.sha256
    build.ads = info.ads
    receipt = item.bound ? upload(db, p, c, info) : { state: 'absent' }
    notes.push(uploadText[receipt.state])
    if (c === 'taptap' && item.online && receipt.state === 'matched') {
      platform = await tapVersion(p, receipt, info.bytes, api)
      if (platform?.state === 'size_matched') {
        const phase = platform.releasing === null ? '发布标记未知' : platform.releasing ? '带发布中标记' : '未标记为发布中'
        notes.push('TapTap 版本 ID 和字节数一致，' + phase + '。平台未提供包散列。')
      } else notes.push('TapTap 版本列表首页未核实对应包体，请到平台核对。')
    }
    if (c === 'toutiao') {
      ide = dySummary(p, db, info.sha256).ide
      if (ide) notes.push('官方模拟器记录（同一包）  奖励不可用 ' + ide.reward_unavailable +
        '  请求 ' + ide.ad_request + '  发奖 ' + ide.reward_grant + '。不计入 live。')
    }
    if (!info.ads) notes.push('该构建的广告开关关闭，保留免费玩法。')
  }
  const f = live.funnel
  if (!live.records) notes.push('本版没有 live 事件。请核实采集网关或导入带版本的真实事件。')
  else {
    notes.push('本版 live 事件  入口 ' + live.offers + '  点击 ' + live.clicks + '  不可用 ' + live.unavailable)
    if (f) {
      notes.push('请求 ' + f.requests + '  展示 ' + f.shows + '  完播 ' + f.rewards +
        '  匹配发奖 ' + f.matchedGrants + '  异常请求 ' + f.invalidAttempts)
      for (const gap of live.gaps) notes.push(gap.message)
    } else notes.push('未采集到本版广告请求链。')
  }
  let state = 'observed'
  if (!info) state = 'build_error'
  else if (item.online && !item.online.ready)
    state = ['BLOCKED', 'TRAFFIC_BLOCKED'].includes(item.online.code) ? 'blocked' : 'unchecked'
  else if (f?.invalidAttempts) state = 'inconsistent'
  else if (!f?.matchedGrants) state = 'missing_events'
  else if (!build.ads || receipt?.state !== 'matched' ||
    (item.online && c === 'taptap' && platform?.state !== 'size_matched')) state = 'unconfirmed'
  const summary = {
    unchecked: '账号或广告位待核对', build_error: '构建待修复', blocked: '平台条件未通过', inconsistent: '事件顺序或发奖异常',
    missing_events: '缺本版完整事件', unconfirmed: '事件与包体需复核', observed: '观察到完整客户端事件',
  }[state]
  return { ...item, state, summary, build, receipt, platform, ide, live, notes }
}

export async function auditRewards(p, db, range, status, api = {}) {
  unchanged(p)
  const items = []
  for (const item of status.items) items.push(await inspect(p, db, range, item, api))
  unchanged(p)
  const applicable = items.filter(i => i.state !== 'unsupported')
  return {
    ...range, version: p.cfg.version, items,
    ok: applicable.length > 0 && applicable.every(i => i.state === 'observed'),
    note: '仅按本机 live 账本的渠道和版本统计，事件不能定位到同版某个包或证明真机、服务端到账及广告收入。未写验奖凭据，未修改开关。',
  }
}
