import fs from 'node:fs'
import { assert, channels, day, dateBefore, local, validDay, ver } from './core.mjs'
import { tx, ingest } from './store.mjs'
import { settle } from './settle.mjs'
import { native } from './adapters.mjs'

const amount = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e10
const targetsOnly = ['wechat', 'toutiao']
const fields = ['day', 'channel', 'version', 'impressions', 'revenueFen']
const heading = 'source,game,channel,type,id,billId,day,start,end,currency,amountFen,feeFen'
const note =
  '北京时间，人民币分。窗口按广告发生日，关联整张账单并统计截至今天的流水，差额为到账减应收。仅反映已有记录，不鉴别导入文件真伪。'

function example(p, targets, dates, source) {
  assert(source === 'preview', '样例仅支持 --source preview')
  const files = ['ad-daily.preview.json', 'ad-cash.preview.csv', 'ad-extra.preview.csv']
  const rows = [],
    cash = [heading],
    extra = [heading]
  for (const channel of targets) {
    for (const d of dates)
      rows.push({ channel, day: d, version: 'unknown', impressions: 1000, revenueFen: 1500 })
    const common = ['preview', p.cfg.id, channel],
      last = dates.at(-1),
      amount = dates.length * 1500
    cash.push([...common, 'bill', 'sample-01', '', last, dates[0], last, 'CNY', amount, 100].join(','))
    cash.push(
      [...common, 'receipt', 'sample-R1', 'sample-01', last, '', '', 'CNY', amount - 500, ''].join(','),
    )
    extra.push([...common, 'receipt', 'sample-R2', 'sample-01', last, '', '', 'CNY', 400, ''].join(','))
  }
  const contents = [
    JSON.stringify({ source, sample: true, game: p.cfg.id, rows }, null, 2),
    cash.join('\n'),
    extra.join('\n'),
  ]
  assert(
    files.every((f) => !fs.lstatSync(local(p.root, f), { throwIfNoEntry: false })),
    '演练文件已存在，不覆盖',
  )
  for (const [i, f] of files.entries())
    fs.writeFileSync(local(p.root, f), contents[i] + '\n', { flag: 'wx', mode: 0o600 })
  return {
    ok: true,
    source,
    files,
    days: dates.length,
    start: dates[0],
    end: dates.at(-1),
    note: '仅生成演练文件。先导入 ad-cash.preview.csv 和广告日报，再导入 ad-extra.preview.csv 复查补款。',
  }
}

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
  return data.rows || exportRows(p, data)
}

function save(p, db, rows, source, targets, dates) {
  assert(Array.isArray(rows) && rows.length > 0 && rows.length <= 20000, '请提供 1~20000 行广告日报')
  const datesSet = new Set(dates)
  return tx(db, () => {
    const lookup = db.prepare('SELECT version,body FROM daily WHERE source=? AND day=? AND channel=?')
    const put = db.prepare(
      "INSERT OR REPLACE INTO daily(source,day,channel,version,body) VALUES('preview',?,?,?,?)",
    )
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
      if (source === 'preview')
        put.run(
          r.day,
          r.channel,
          r.version,
          JSON.stringify({ ...old, impressions: r.impressions, revenueFen: r.revenueFen }),
        )
    }
    if (source === 'live' && changes.length) ingest(db, p, changes, true)
    return { changed: changes.length, duplicates: rows.length - changes.length }
  })
}

async function sync(p, db, channel, dates, invoke, env) {
  const app = p.cfg.channels[channel]
  if (
    channel === 'wechat' &&
    (!/^wx[0-9a-zA-Z]{16}$/.test(app.appId || '') ||
      env.H5PORT_WX_APP_ID !== app.appId ||
      !env.H5PORT_WX_TOKEN)
  )
    return { error: '需核对微信 AppID 和同一应用的 H5PORT_WX_APP_ID、H5PORT_WX_TOKEN' }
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
      `SELECT day,count(*) AS n,count(json_extract(body,'$.revenueFen')) AS reported,
 count(json_extract(body,'$.impressions')) AS exposures,sum(json_extract(body,'$.revenueFen')) AS revenue,
 sum(json_extract(body,'$.impressions')) AS impressions FROM daily
 WHERE source=? AND day BETWEEN ? AND ? AND channel=? GROUP BY day`,
    )
    .all(source, start, end, channel)
  const complete = daily.filter((d) => d.reported === d.n && d.exposures === d.n)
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
  else if (revenueFen === 0) issue('NO_REVENUE', '窗口内收入为零，请核对广告填充、分成与报表延迟')
  const relevant = bills.filter((b) => b.channel === channel && b.end >= start && b.start <= end)
  const uncovered = dates.filter((d) => !relevant.some((b) => b.start <= d && b.end >= d))
  if (uncovered.length)
    issue('MISSING_BILL', '广告日期未被已出账账期覆盖，请核对出账周期', { dates: uncovered })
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
      issue('INCOMPLETE_PERIOD', '无法核对完整账期，请补日报或核对金额范围', ref)
    else if (b.dailyGapFen)
      issue('BILL_MISMATCH', '账单金额与全账期广告日报合计不符', {
        ...ref,
        billMinusDailyFen: b.dailyGapFen,
      })
    if (b.gapFen)
      issue(
        b.gapFen < 0 ? 'UNDERPAID' : 'OVERPAID',
        b.gapFen < 0 ? '到账少于应收，可能尚未结清' : '到账多于应收，请排查重复流水',
        { ...ref, gapFen: b.gapFen },
      )
    const { receipts, ...billing } = b
    return { ...billing, receiptCount: receipts.length }
  })
  const summarize = (field) =>
    !checks.length || checks.some((b) => overlaps.has(b.id))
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
  if (file === 'init') return example(p, targets, dates, source)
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
