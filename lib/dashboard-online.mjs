// TapTap online reads are a read-only dataCommand result. This module only
// maps the supported daily aggregates into the dashboard display model; it
// never queries a platform, writes the ledger, or turns an empty/failed read
// into zero.
import { dateBefore, validDay } from './core.mjs'

const SUPPORTED_READS = ['store', 'device', 'iap']
const FIELDS = [
  { read: 'store', field: 'storePv', label: '商店浏览量', signed: false },
  { read: 'device', field: 'users', label: '活跃设备', signed: false },
  { read: 'device', field: 'newDevices', label: '新增设备', signed: false },
  { read: 'iap', field: 'iapNet', label: '内购净收入（平台原值）', signed: true },
]

const fail = (message, code = 'ONLINE_QUERY_FAILED') => {
  throw Object.assign(Error(message), { code })
}

function validRange(result) {
  const { start, end, days } = result
  return (
    typeof start === 'string' &&
    typeof end === 'string' &&
    validDay(start) &&
    validDay(end) &&
    Number.isInteger(days) &&
    days >= 1 &&
    days <= 366 &&
    start === dateBefore(days - 1, end)
  )
}

export function onlineTapTapReport(result) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.items))
    fail('未取得有效的 TapTap 线上只读回执', 'ONLINE_DATA')
  if (result.items.length !== 1)
    fail('TapTap 线上回执必须只包含 taptap 单渠道', 'ONLINE_DATA')
  const item = result.items[0]
  if (!item || item.channel !== 'taptap' || !Array.isArray(item.reads))
    fail('TapTap 线上回执的渠道或结构无效', 'ONLINE_DATA')
  if (!validRange(result)) fail('TapTap 线上回执的日期范围无效', 'ONLINE_DATA')

  if (!item.reads.length && item.ok === false)
    fail('无法读取 TapTap 数据，请用 data tools --to taptap 检查工程绑定、官方 CLI 和账号权限', 'ONLINE_QUERY_FAILED')

  const reads = new Map()
  for (const read of item.reads) {
    if (!read || typeof read.key !== 'string') fail('TapTap 线上回执包含无效读取项', 'ONLINE_DATA')
    if (reads.has(read.key)) fail('TapTap 线上回执包含重复读取项：' + read.key, 'ONLINE_DATA')
    reads.set(read.key, read)
  }

  for (const key of SUPPORTED_READS) {
    const read = reads.get(key)
    if (!read) fail('TapTap 线上回执缺少读取项：' + key, 'ONLINE_DATA')
    if (read.status === 'failed' || read.failure) {
      const code = read.failure?.code ? '（' + read.failure.code + '）' : ''
      fail('TapTap 线上读取失败：' + key + code, 'ONLINE_QUERY_FAILED')
    }
    if (!['read', 'empty'].includes(read.status))
      fail('TapTap 线上读取状态无效：' + key, 'ONLINE_DATA')
    if (read.status === 'read' && !Array.isArray(read.value?.rows))
      fail('TapTap 线上读取缺少日报行：' + key, 'ONLINE_DATA')
  }

  const { start, end, days } = result
  const dates = Array.from({ length: days }, (_, index) => dateBefore(days - 1 - index, end))
  const dayIndex = new Map(dates.map((day, index) => [day, index]))
  const series = new Map(FIELDS.map((field) => [field.field, Array(days).fill(null)]))

  for (const field of FIELDS) {
    const read = reads.get(field.read)
    if (read.status === 'empty') continue
    const seen = new Set()
    for (const row of read.value.rows) {
      if (!row || typeof row !== 'object' || !dayIndex.has(row.day))
        fail('TapTap 线上日报日期超出查询范围', 'ONLINE_DATA')
      if (seen.has(row.day)) fail('TapTap 线上日报存在重复日期', 'ONLINE_DATA')
      seen.add(row.day)
      const value = row[field.field]
      if (value === null || value === undefined) continue
      if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER ||
          (!field.signed && (!Number.isInteger(value) || value < 0)))
        fail('TapTap 线上读数无效：' + field.label, 'ONLINE_DATA')
      series.get(field.field)[dayIndex.get(row.day)] = value
    }
  }

  const present = []
  const emptyLabels = []
  for (const field of FIELDS) {
    if (series.get(field.field).some((value) => value !== null)) present.push(field)
    else emptyLabels.push(field.label)
  }

  const trend = dates.map((day, index) => {
    const row = { day }
    for (const field of FIELDS) row[field.field] = series.get(field.field)[index]
    return row
  })
  const totals = {}
  for (const field of present) {
    const values = series.get(field.field)
    // Page views are additive. Keep device counts and unconverted IAP at
    // the last reported date for each series, including explicit zeroes.
    const recorded = values.filter((value) => value !== null)
    totals[field.field] = field.field === 'storePv'
      ? recorded.reduce((sum, value) => sum + value, 0)
      : recorded.at(-1)
    if (Math.abs(totals[field.field]) > Number.MAX_SAFE_INTEGER) fail('TapTap 合计超出安全整数范围', 'ONLINE_DATA')
  }
  const rows = dates
    .filter((_, index) => FIELDS.some((field) => series.get(field.field)[index] !== null))
    .map((day) => ({ day, channel: 'taptap', version: 'unknown' }))
  const channels = [{
    channel: 'taptap',
    ...Object.fromEntries(present.map((field) => [field.field, totals[field.field]])),
  }]

  const notes = [
    'TapTap 线上只读查询；仅展示设备、商店浏览与内购净收入，未支持的指标不展示。',
    '活跃设备为日去重值；最近一日值不是期间总人数。',
    '内购净收入为平台原值，单位未确认，未换算成人民币。',
  ]
  const unsupportedFailed = [...reads.values()]
    .filter((read) => !SUPPORTED_READS.includes(read.key) && (read.status === 'failed' || read.failure))
    .map((read) => read.key + (read.failure?.code ? '（' + read.failure.code + '）' : ''))
  if (unsupportedFailed.length)
    notes.push('部分未展示指标查询失败：' + unsupportedFailed.join('、') + '；本页不会用 0 代替。')
  else if (result.ok === false || item.ok === false)
    notes.push('上游结果标记为部分失败；本页只展示已成功读取的 TapTap 指标，不会用 0 代替缺失值。')
  if (!present.length && (unsupportedFailed.length || result.ok === false || item.ok === false))
    fail('TapTap 查询部分失败，且没有可展示的指标。请用 data --online --to taptap 查看各项状态。')
  if (present.length && emptyLabels.length)
    notes.push('本次空报或未提供、未按 0 计：' + emptyLabels.join('、') + '。')

  return {
    online: true,
    source: 'online',
    start,
    end,
    days,
    rows,
    channels,
    totals,
    trend,
    notes,
  }
}
