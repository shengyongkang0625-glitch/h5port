import { setting } from './compat.mjs'
import fs from 'node:fs'
import { assert, channels, day, dateBefore, local, validDay, ver } from './core.mjs'
import { tx, ingest } from './store.mjs'
import { settle, checkOwners } from './settle.mjs'
import { checkWxResponse } from './wx-report.mjs'
import { native } from './adapters.mjs'

const amount = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e10
const targetsOnly = ['wechat', 'toutiao']
const fields = ['day', 'channel', 'version', 'impressions', 'revenueFen']
const note =
  '北京时间，人民币分。窗口按广告发生日，关联整张账单并统计截至今天的流水，差额为到账减应收。仅反映已有记录，不鉴别导入文件真伪。'

export function exportRows(p, data) {
  const { channel, appId, summary, response } = data
  assert(
    typeof appId === 'string' && appId && appId === p.cfg.channels[channel]?.appId,
    '导出所属应用不匹配，请核对项目和报表 AppID',
  )
  if (channel === 'toutiao') {
    const items = response?.data?.items
    assert(
      /^tt[A-Za-z0-9]{8,40}$/.test(appId) &&
        summary?.command === 'revenue:ad-income-query' &&
        response?.error === 0 &&
        Array.isArray(items) &&
        summary.rowCount === items.length + (response.data.summary ? 1 : 0),
      '抖音小游戏报表类型、返回状态或行数异常',
    )
    for (const item of [summary, response, response.data, ...items])
      assert([item?.appId, item?.app_id, item?.appid].every((id) => id === undefined || id === appId),
        '导出所属应用不匹配')
    return items.map((i) => {
      const n = String(i?.incomeAfterShare).match(/^(\d+)(?:\.(\d+))?$/)
      assert(
        n && ['number', 'string'].includes(typeof i.showCount) && /^\d+$/.test(String(i.showCount)),
        '抖音小游戏计费展示或分成后收入缺失',
      )
      const f = (n[2] || '') + '000'
      return {
        channel,
        day: i.date,
        version: 'unknown',
        impressions: Number(i.showCount),
        revenueFen: Number(n[1]) * 100 + Number(f.slice(0, 2)) + (f[2] >= '5' ? 1 : 0),
      }
    })
  }
  assert(
    channel === 'wechat' && /^wx[A-Za-z0-9]{16}$/.test(appId) && Array.isArray(response) && response.length,
    '微信日报需提供完整分页数组',
  )
  const all = new Map(),
    seen = new Set(),
    total = response[0]?.total_num
  assert(Number.isInteger(total) && total > 0 && total <= 50000, '微信日报总数无效')
  for (const r of response) {
    checkWxResponse(r, appId)
    assert(
      r?.base_resp?.ret === 0 && r.total_num === total && Array.isArray(r.list) && r.list.length,
      '微信报表分页异常',
    )
    for (const i of r.list) {
      const key = i?.date + '/' + (i?.ad_slot ?? i?.slot_id)
      assert(
        !seen.has(key) && amount(i?.income) && amount(i?.exposure_count),
        '微信广告位重复或金额、计费展示缺失',
      )
      seen.add(key)
      const row = all.get(i.date) || {
        channel,
        day: i.date,
        version: 'unknown',
        impressions: 0,
        revenueFen: 0,
      }
      row.impressions += i.exposure_count
      row.revenueFen += i.income
      all.set(i.date, row)
    }
  }
  assert(seen.size === total, '微信日报分页缺行')
  return [...all.values()]
}

function fromFile(p, file, source) {
  const path = local(p.root, file),
    st = fs.lstatSync(path)
  assert(st.isFile() && st.size <= 8 * 1024 ** 2, '日报必须是项目内 8 MiB 以内的 JSON 文件')
  let data
  try {
    data = JSON.parse(fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw Error('广告日报 JSON 格式有误')
  }
  assert(
    data?.source === source && data.game === p.cfg.id && (!data.sample || source === 'preview'),
    '日报来源、游戏或演练标记不匹配',
  )
  assert(!!data.rows !== !!data.response, '请选择标准行或平台响应中的一种')
  if (data.rows && (data.appId !== undefined || data.channel !== undefined)) {
    assert(Array.isArray(data.rows) && data.rows.every((r) =>
      (data.channel === undefined || data.channel === r.channel) &&
      (data.appId === undefined || (data.appId && data.appId === p.cfg.channels[r.channel]?.appId))),
      '日报渠道或应用归属不匹配')
  }
  return data.rows || exportRows(p, data)
}

function save(p, db, rows, source, targets, dates) {
  assert(Array.isArray(rows) && rows.length > 0 && rows.length <= 20000, '请提供 1~20000 行广告日报')
  const datesSet = new Set(dates)
  return tx(db, () => {
    const lookup = db.prepare('SELECT version,body FROM daily WHERE source=? AND day=? AND channel=?')
    const seen = new Set(),
      changes = []
    for (const r of rows) {
      assert(
        r &&
          typeof r === 'object' &&
          Object.keys(r).every((k) => fields.includes(k)) &&
          targets.includes(r.channel) &&
          datesSet.has(r.day) &&
          (ver(r.version) || r.version === 'unknown') &&
          amount(r.impressions) &&
          amount(r.revenueFen) &&
          (r.impressions || !r.revenueFen),
        '日报日期、渠道、版本、计费展示或收入分错误，请核对查询窗口',
      )
      const id = [r.channel, r.day, r.version].join('/')
      assert(!seen.has(id), '同一文件的日期、渠道和版本重复')
      seen.add(id)
      const existing = lookup.all(source, r.day, r.channel)
      assert(
        !existing.some((e) => (e.version === 'unknown') !== (r.version === 'unknown')),
        '不能混用同日全版本和分版本广告日报',
      )
      const old = JSON.parse(existing.find((e) => e.version === r.version)?.body || '{}')
      if (old.revenueFen != null || old.impressions != null) {
        assert(
          old.revenueFen === r.revenueFen && old.impressions === r.impressions,
          '已存日报与新值冲突，请核对后按原始账单更正',
        )
        continue
      }
      changes.push(r)
    }
    if (changes.length) ingest(db, p, changes, true, source)
    checkOwners({ ...p, targets }, db, true, source)
    return { changed: changes.length, duplicates: rows.length - changes.length }
  })
}

async function sync(p, db, channel, dates, invoke, env) {
  const app = p.cfg.channels[channel]
  if (
    channel === 'wechat' &&
    (!/^wx[0-9a-zA-Z]{16}$/.test(app.appId || '') ||
      setting('WX_APP_ID', env) !== app.appId ||
      !setting('WX_TOKEN', env))
  )
    return { error: '需核对微信 AppID 和同一应用的 LIGHTFOLD_WX_APP_ID、LIGHTFOLD_WX_TOKEN' }
  if (channel === 'toutiao')
    return { error: '此次未调用 dymg，避免隐式刷新令牌。请用 audit-income 导入已导出的抖音小游戏报表。' }
  let rows
  try {
    rows = await invoke(p, channel, 'ads', { days: dates.length, end: dates.at(-1) })
  } catch {
    return { error: '平台日报未读取，请核对报表权限、工具、账号及日期' }
  }
  if (
    !Array.isArray(rows) ||
    !rows.length ||
    rows.some((r) => r?.version !== 'unknown' || r.channel !== channel)
  )
    return { error: '平台未返回有效的全版本日报' }
  const received = new Set(rows.map((r) => r.day))
  const missing = dates.filter((d) => !received.has(d))
  if (missing.length) return { error: '本次平台读取缺日，未合并零散结果', missing }
  try {
    return { status: 'read', ...save(p, db, rows, 'live', [channel], dates) }
  } catch {
    return { error: '返回值重复、异常或与本地日报冲突。请按日期核对后再同步。' }
  }
}

function inspect(db, channel, dates, source, bills, online) {
  const alerts = []
  function issue(code, message, detail = {}) {
    alerts.push({ code, message, ...detail })
  }
  if (online?.error) issue('SYNC_INCOMPLETE', online.error, { dates: online.missing })
  const start = dates[0],
    end = dates.at(-1)
  const daily = db
    .prepare(
      `SELECT day,count(*) AS n,max(version='unknown') AS allVersions,count(json_extract(body,'$.revenueFen')) AS reported,
 count(json_extract(body,'$.impressions')) AS exposures,sum(json_extract(body,'$.revenueFen')) AS revenue,
 sum(json_extract(body,'$.impressions')) AS impressions FROM daily
 WHERE source=? AND day BETWEEN ? AND ? AND channel=? GROUP BY day`,
    )
    .all(source, start, end, channel)
  // Older databases may contain overlapping all-version and per-version totals.
  const mixed = daily.filter((d) => d.allVersions && d.n > 1).map((d) => d.day)
  if (mixed.length) issue('MIXED_VERSIONS', '同日混用全版本与分版本日报，已排除这些日期', { dates: mixed })
  const complete = daily.filter((d) => !mixed.includes(d.day) && d.reported === d.n && d.exposures === d.n)
  const covered = new Set(complete.map((r) => r.day))
  const missing = dates.filter((d) => !covered.has(d))
  if (missing.length) issue('MISSING_DAILY', '缺少广告日报或部分版本缺计费数据', { dates: missing })
  function total(k) {
    if (missing.length) return null
    const n = complete.reduce((s, v) => s + v[k], 0)
    if (!Number.isSafeInteger(n)) {
      issue('UNSAFE_TOTAL', '汇总超出安全整数范围')
      return null
    }
    return n
  }
  const impressions = total('impressions'),
    revenueFen = total('revenue')
  if (impressions === 0) issue('NO_IMPRESSIONS', '窗口内计费展示为零，尚无变现证据')
  else if (revenueFen === 0) issue('NO_REVENUE', '窗口内收入为零')
  const relevant = bills.filter((b) => b.channel === channel && b.end >= start && b.start <= end)
  const uncovered = dates.filter((d) => !relevant.some((b) => b.start <= d && b.end >= d))
  if (uncovered.length)
    issue('MISSING_BILL', '广告日期未被已出账账期覆盖', { dates: uncovered })
  const overlaps = new Set()
  let prior
  for (const b of bills
    .filter((b) => b.channel === channel)
    .sort((a, b) => a.start.localeCompare(b.start))) {
    if (prior && prior.end >= b.start) {
      overlaps.add(prior.id)
      overlaps.add(b.id)
    }
    if (!prior || prior.end < b.end) prior = b
  }
  const checks = relevant.map((b) => {
    const ref = { billId: b.id }
    if (overlaps.has(b.id)) issue('OVERLAP', '同渠道账期重叠，暂停合计', ref)
    else if (b.dailyGapFen === null)
      issue('INCOMPLETE_PERIOD', '无法核对完整账期', ref)
    else if (b.dailyGapFen)
      issue('BILL_MISMATCH', '账单金额与全账期广告日报合计不符', {
        ...ref,
        billMinusDailyFen: b.dailyGapFen,
      })
    const { receipts, ...billing } = b
    if (!receipts.length && b.expectedFen > 0) {
      issue('MISSING_RECEIPT', '缺少该账单的到账流水', ref)
      billing.paidFen = billing.gapFen = null
      billing.status = '缺到账凭证'
    } else if (b.gapFen)
      issue(
        b.gapFen < 0 ? 'UNDERPAID' : 'OVERPAID',
        b.gapFen < 0 ? '到账少于应收' : '到账多于应收',
        { ...ref, gapFen: b.gapFen },
      )
    return { ...billing, receiptCount: receipts.length }
  })
  const summarize = (field) =>
    !checks.length || checks.some((b) => overlaps.has(b.id) || b[field] == null)
      ? null
      : checks.reduce((n, b) => n + b[field], 0)
  const amounts = {
    expectedFen: summarize('expectedFen'),
    paidFen: summarize('paidFen'),
    gapFen: summarize('gapFen'),
  }
  const status = online?.error ? 'sync_failed' : alerts.length ? 'attention' : 'matched'
  return {
    channel,
    status,
    online,
    coverage: { requested: dates.length, complete: complete.length },
    impressions,
    revenueFen,
    bills: checks,
    wholeBillTotals: amounts,
    alerts,
  }
}

export async function reconcile(p, db, opts = {}, invoke = native, env = process.env) {
  const { source = 'live', end = dateBefore(1), file, online = false } = opts
  const targets = opts.to?.split(',') || p.targets,
    days = Number(opts.days ?? 7)
  assert(!opts.version && !opts.replace && !opts.merge, '对账按全部版本汇总，不允许整表替换')
  assert(['live', 'preview'].includes(source), '来源仅支持 live 或 preview')
  assert(
    targets.length &&
      new Set(targets).size === targets.length &&
      targets.every((c) => p.targets.includes(c) && channels[c].ad !== '禁用'),
    '请用 --to 选择可接广告的项目渠道',
  )
  assert(
    Number.isInteger(days) &&
      days >= 1 &&
      days <= (online ? 90 : 366) &&
      validDay(end) &&
      end >= '0002-01-01' &&
      end <= day(),
    '请核对截止日及窗口天数，本地不超过 366 天，在线不超过 90 天',
  )
  assert(
    !online ||
      (!file &&
        source === 'live' &&
        opts.to &&
        end < day() &&
        targets.every((c) => targetsOnly.includes(c))),
    '在线仅限显式 --to wechat,toutiao，使用 live 及昨天以前的完整日期，不可混用文件',
  )
  const dates = Array.from({ length: days }, (_, i) => dateBefore(days - i - 1, end))
  checkOwners({ ...p, targets }, db, false, source)
  const imported = file ? save(p, db, fromFile(p, file, source), source, targets, dates) : undefined
  const reads = {}
  if (online) for (const channel of targets) reads[channel] = await sync(p, db, channel, dates, invoke, env)
  return tx(db, () => {
    const asOf = day()
    const { bills } = settle({ ...p, targets }, db, 'show', undefined, { source, end: asOf })
    const items = targets.map((c) => inspect(db, c, dates, source, bills, reads[c]))
    const count = items.reduce((n, r) => n + r.alerts.length, 0)
    return {
      ok: count === 0,
      source,
      start: dates[0],
      end,
      asOf,
      mode: online ? 'read-only-sync' : 'local',
      imported,
      alertCount: count,
      items,
      note,
    }
  })
}
export { save as saveIncome, inspect as inspectIncome }
