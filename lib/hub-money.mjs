import { assert, channels, day, validDay, ver } from './core.mjs'
import { report, cohortFields, checkCohort } from './store.mjs'
import { saveSettlement, settle } from './settle.mjs'

const events = ['requests', 'shows', 'rewards', 'grants', 'matchedGrants', 'errors']
const amounts = ['impressions', 'revenueFen', 'spendFen']
const metrics = [
  ...cohortFields,
  ...amounts,
  'visits',
  'users',
  'newDevices',
  'installs',
  'otherFen',
  'settledFen',
]
const header = 'source,game,channel,type,id,billId,day,start,end,currency,amountFen,feeFen'

// A preview and a failed multi-channel import must also roll back inside an outer transaction.
function scoped(db, commit, fn) {
  db.exec('SAVEPOINT hub_money')
  let ok = false
  try {
    const result = fn()
    ok = commit
    return result
  } finally {
    if (!ok) db.exec('ROLLBACK TO hub_money')
    db.exec('RELEASE hub_money')
  }
}

// As in income-proof, require the whole chain within the selected window in arrival order.
function matches(db, source, channel, start, end, version) {
  return db
    .prepare(
      `SELECT count(*) AS n FROM (
    SELECT sid,attempt FROM events
    WHERE source=? AND channel=? AND day BETWEEN ? AND ? AND attempt IS NOT NULL
      AND (? IS NULL OR version=?)
    GROUP BY sid,attempt HAVING count(DISTINCT uid)=1 AND count(DISTINCT version)=1
      AND group_concat(name,' ' ORDER BY rowid)='ad_request ad_show ad_reward reward_grant'
      AND group_concat(name,' ' ORDER BY day,rowid)='ad_request ad_show ad_reward reward_grant'
  )`,
    )
    .get(source, channel, start, end, version || null, version || null).n
}

function accounting(row, bills, start, end, version) {
  const { issues } = row
  if (version) return issues.push('账单不分版本，无法归属到所选版本')
  const part = bills
    .filter((b) => b.channel === row.channel && b.end >= start && b.start <= end)
    .sort((a, b) => a.start.localeCompare(b.start))
  if (!part.length) return issues.push('所选日期没有可核对的账单')
  if (part.some((b) => b.start < start || b.end > end))
    return issues.push('所选日期只覆盖部分账期，无法拆分账款')
  if (part.some((b, i) => i && b.start <= part[i - 1].end))
    return issues.push('同渠道账期重叠，暂停汇总账款')
  const covered = part.reduce((n, b) => n + Date.parse(b.end) - Date.parse(b.start) + 86400000, 0)
  if (covered < Date.parse(end) - Date.parse(start) + 86400000)
    issues.push('仅汇总窗口内已有账单，部分日期未出账或缺少账单')
  if (part.some((b) => b.dailyGapFen == null)) issues.push('账期内日报不完整，无法核对账单金额')
  if (part.some((b) => b.dailyGapFen)) issues.push('账单金额与账期内广告日报不符')
  row.billedFen = part.reduce((n, b) => n + b.expectedFen, 0)
  if (part.some((b) => !b.receipts.length && b.expectedFen > 0))
    return issues.push('截至所选日期有账单缺少到账流水，到账与欠款暂无法确认')
  row.receivedFen = part.reduce((n, b) => n + b.paidFen, 0)
  row.outstandingFen = part.reduce((n, b) => n + Math.max(0, -b.gapFen), 0)
  if (row.outstandingFen) issues.push('部分应收尚未结清')
  if (part.some((b) => b.gapFen > 0)) issues.push('存在超收流水，未用于抵扣其他账单欠款')
}

export function money(p, db, opts = {}) {
  const { source = 'live', end = day(), days = 14, channel, version } = opts
  const targets = channel ? [channel] : p.targets
  assert(targets.length && targets.every((c) => p.targets.includes(c)), '渠道不在所选范围内')
  return scoped(db, true, () => {
    const stats = report(db, p, { source, end, days, channel: targets.join(','), version })
    const bills =
      source === 'demo' || version
        ? []
        : settle({ ...p, targets }, db, 'show', undefined, { source, end }).bills
    return stats.channels.map((r) => {
      const issues = []
      const row = { channel: r.channel }
      for (const k of [...events, ...amounts, 'ecpm']) row[k] = r[k]
      Object.assign(row, { billedFen: null, receivedFen: null, outstandingFen: null, issues })
      if (channels[r.channel].ad === '禁用') {
        issues.push('该渠道未适配激励广告')
        return row
      }
      if (source !== 'demo') {
        if (!(r.requests || r.shows || r.skips || r.grants || r.rewards || r.errors)) {
          for (const k of events) row[k] = null
          issues.push('没有广告事件记录')
        } else {
          row.matchedGrants = matches(db, source, r.channel, stats.start, end, version)
          if (row.matchedGrants !== row.rewards || row.matchedGrants !== row.grants)
            issues.push('部分完播或发奖缺少同一请求的完整记录')
          if (r.errors) issues.push('有广告错误回调，请核查广告位与加载情况')
        }
        accounting(row, bills, stats.start, end, version)
      } else issues.push('演示数据不计入账款')
      const data = stats.rows.filter((d) => d.channel === r.channel)
      const covered = new Set(data.filter((d) => d.revenueFen != null).map((d) => d.day)).size
      if (!covered) issues.push('缺少所选范围的计费展示和广告收入日报')
      else if (covered < days) issues.push('仅汇总已有广告日报，覆盖 ' + covered + '/' + days + ' 天')
      if (row.spendFen == null) issues.push('缺少投放成本')
      else if (data.some((d) => d.revenueFen != null && d.spendFen == null))
        issues.push('部分收入缺少对应支出，仅汇总已录入的投放成本')
      for (const k of amounts) {
        if (row[k] != null && !Number.isSafeInteger(row[k])) {
          row[k] = null
          if (k !== 'spendFen') row.ecpm = null
          issues.push('日报合计超过安全整数范围')
        }
      }
      return row
    })
  })
}

// Honor an existing per-channel app binding made by the clearing workflow.
function checkApp(p, db, source, channel) {
  if (
    source !== 'live' ||
    !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='clearing_apps'").get()
  )
    return
  const bound = db.prepare('SELECT appId FROM clearing_apps WHERE channel=?').get(channel)
  if (!bound) return
  const app = p.cfg.channels[channel]
  const id = app.appId ?? app.gameId ?? app.packageName ?? p.cfg.id
  assert(bound.appId === id, '该渠道历史账本关联的应用已变化，请核对游戏归属')
}

function daily(p, db, source, data, result) {
  assert(Array.isArray(data) && data.length && data.length <= 20000, '日报需提供 1~20000 行 JSON 数组')
  const seen = new Set(),
    checked = new Set()
  const lookup = db.prepare('SELECT body FROM daily WHERE source=? AND day=? AND channel=? AND version=?')
  const any = db.prepare('SELECT 1 FROM daily WHERE source=? AND day=? AND channel=? LIMIT 1')
  const put = db.prepare('INSERT OR REPLACE INTO daily(source,channel,day,version,body) VALUES(?,?,?,?,?)')
  for (const row of data) {
    assert(row && typeof row === 'object' && !Array.isArray(row), '日报行格式错误')
    const { game = p.cfg.id, source: origin = source, day: date, channel, version, ...fields } = row
    assert(game === p.cfg.id && origin === source, '日报来源或游戏不匹配')
    assert(
      p.targets.includes(channel) && validDay(date) && (ver(version) || version === 'unknown'),
      '日报渠道、日期或版本无效',
    )
    if (!checked.has(channel)) {
      checkApp(p, db, source, channel)
      checked.add(channel)
    }
    const key = [channel, date, version].join('/')
    assert(!seen.has(key), '同批次含重复日报行')
    seen.add(key)
    const entries = Object.entries(fields)
    assert(
      entries.length &&
        entries.every(([k, n]) => metrics.includes(k) && Number.isSafeInteger(n) && n >= 0 && n <= 1e10),
      '日报含未知指标或非负整数校验失败',
    )
    assert('impressions' in fields === 'revenueFen' in fields, '广告收入与计费展示需成对提供')
    assert(!('impressions' in fields) || channels[channel].ad !== '禁用', '该渠道不支持广告')
    assert(!fields.revenueFen || fields.impressions, '有收入时计费展示应为正数')
    const found = lookup.get(source, date, channel, version)
    if (!found) {
      const conflict =
        version === 'unknown'
          ? any.get(source, date, channel)
          : lookup.get(source, date, channel, 'unknown')
      assert(!conflict, '同日同渠道不能混合全版本与分版本报表')
    }
    const before = JSON.parse(found?.body || '{}')
    checkCohort({ ...before, ...fields }, date, source)
    const diff = entries.filter(([field, n]) => n !== before[field])
    if (!diff.length) {
      result.duplicates++
      continue
    }
    if (found) result.updated++
    else result.inserted++
    for (const [field, after] of diff) {
      if (result.changes.length < 50)
        result.changes.push({ channel, day: date, version, field, before: before[field] ?? null, after })
      result.changeCount++
    }
    put.run(source, channel, date, version, JSON.stringify({ ...before, ...fields }))
  }
  result.note = '按日期、渠道、版本更新所列指标，保留未提供的指标。差异最多列出前 50 项。'
}

// Read both sides of the import in the same savepoint. The existing settlement
// validator bounds all bill and receipt sums to exact, safe integer fen.
function ledgerTotals(db, source, channel) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='settlement'").get())
    return { billedFen: 0, receivedFen: 0, feeFen: 0 }
  return db
    .prepare(
      `SELECT
    coalesce(sum(amountFen-feeFen) FILTER (WHERE type='bill'),0) AS billedFen,
    coalesce(sum(amountFen) FILTER (WHERE type='receipt'),0) AS receivedFen,
    coalesce(sum(feeFen) FILTER (WHERE type='bill'),0) AS feeFen
    FROM settlement WHERE source=? AND channel=?`,
    )
    .get(source, channel)
}

function settlement(p, db, source, data, result) {
  assert(
    typeof data === 'string' && Buffer.byteLength(data) <= 8 * 1024 ** 2,
    '账单需为 8 MiB 以内的 CSV 文本',
  )
  const [head, ...lines] = data.replace(/^\uFEFF/, '').split(/\r?\n/)
  const parse = (s) => s.split(',').map((v) => v.trim().replace(/^"([^"]*)"$/, '$1'))
  assert(parse(head).join(',') === header && parse(head).length === 12, '账单表头应为 ' + header)
  const groups = new Map()
  let n = 0
  for (const [i, s] of lines.entries()) {
    if (!s.trim()) continue
    assert(++n <= 20000, '每批最多 20000 条单据')
    const cols = parse(s)
    const channel = cols[2]
    assert(p.targets.includes(channel), '账单渠道不在所选范围内')
    if (!groups.has(channel)) groups.set(channel, [])
    groups.get(channel).push({ at: 'CSV 第 ' + (i + 2) + ' 行', cols })
  }
  assert(n, '没有可导入的账单或到账记录')
  result.summary = []
  for (const [channel, records] of groups) {
    checkApp(p, db, source, channel)
    const before = ledgerTotals(db, source, channel)
    let saved
    try {
      saved = saveSettlement(p, db, source, channel, records)
    } catch (e) {
      // The lower-level CLI can include a bill or receipt ID in its error.
      throw Error(e.message.replace(/(单号冲突|到账早于出账) .*/, '$1'))
    }
    const after = ledgerTotals(db, source, channel)
    let from = records[0].cols[6],
      until = from
    for (const { cols } of records) {
      if (cols[6] < from) from = cols[6]
      if (cols[6] > until) until = cols[6]
    }
    result.summary.push({
      channel,
      from,
      until,
      inserted: saved.inserted,
      duplicates: saved.duplicates,
      billedFen: after.billedFen - before.billedFen,
      receivedFen: after.receivedFen - before.receivedFen,
      feeFen: after.feeFen - before.feeFen,
    })
    result.changeCount += saved.inserted
    result.inserted += saved.inserted
    result.duplicates += saved.duplicates
    const collision = db
      .prepare(
        `SELECT 1 FROM settlement WHERE source=? AND type='receipt'
          GROUP BY id HAVING count(*)>1 AND max(channel=?)=1 LIMIT 1`,
      )
      .get(source, channel)
    assert(!collision, '到账流水已登记在其他渠道')
    const overlap = db
      .prepare(
        `SELECT 1 FROM (
      SELECT start, lag(end) OVER (ORDER BY start) AS prior FROM settlement
      WHERE source=? AND channel=? AND type='bill'
    ) WHERE start<=prior LIMIT 1`,
      )
      .get(source, channel)
    assert(!overlap, '同渠道账期重叠，请核实账单')
  }
  result.note =
    '日期按本批出账日与到账日，金额仅计新增记录，应收已扣费用。重复单据跳过，同号内容冲突时整批拒绝。'
}

export function moneyImport(p, db, input) {
  const { kind, source, data, commit = false } = input || {}
  assert(
    ['daily', 'settlement'].includes(kind) &&
      ['live', 'preview'].includes(source) &&
      typeof commit === 'boolean',
    '导入类型、来源或确认参数错误',
  )
  assert(
    Object.keys(input).every((k) => ['kind', 'source', 'game', 'data', 'commit'].includes(k)),
    '导入参数含未知字段',
  )
  assert(input.game === undefined || input.game === p.cfg.id, '游戏不匹配')
  return scoped(db, commit, () => {
    const result = {
      kind,
      source,
      committed: commit,
      inserted: 0,
      updated: 0,
      duplicates: 0,
      changes: [],
      changeCount: 0,
    }
    if (kind === 'daily') daily(p, db, source, data, result)
    else settlement(p, db, source, data, result)
    result.rows = result.inserted + result.updated + result.duplicates
    result.note = (commit ? '已写入本地账本。' : '仅预览，未写入。') + result.note
    return result
  })
}
