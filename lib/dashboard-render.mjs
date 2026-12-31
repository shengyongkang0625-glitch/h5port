// The dashboard view is a closed, offline HTML document. It renders only
// whitelisted aggregates from store.report() (offline) or the TapTap online
// mapper; raw events, account bindings and credentials never reach this module.
import { channels as channelCatalog } from './catalog.mjs'

export const metricSpecs = [
  {
    id: 'revenue', field: 'revenueFen', label: '广告收入', kind: 'money', unit: '元',
    note: '广告收入为报表口径，不等同于结算或回款。',
  },
  { id: 'impressions', field: 'impressions', label: '计费曝光', kind: 'count', unit: '次' },
  { id: 'plays', field: 'plays', label: '游戏开局', kind: 'count', unit: '次' },
  { id: 'visits', field: 'visits', label: '访问量', kind: 'count', unit: '次' },
  { id: 'installs', field: 'installs', label: '安装量', kind: 'count', unit: '次' },
  {
    id: 'other', field: 'otherFen', label: '其他收入', kind: 'money', unit: '元',
    note: '其他收入单独列示，不与广告收入相加。',
  },
  { id: 'sessions', field: 'sessions', label: '会话数', kind: 'count', unit: '次' },
  { id: 'spend', field: 'spendFen', label: '投放消耗', kind: 'money', unit: '元' },
  {
    id: 'settled', field: 'settledFen', label: '已结算金额', kind: 'money', unit: '元',
    note: '已结算金额单独列示，不与广告收入相加。',
  },
  { id: 'storePv', mode: 'online', field: 'storePv', label: '商店浏览量', kind: 'count', unit: '次' },
  { id: 'users', mode: 'online', field: 'users', label: '活跃设备', kind: 'count', unit: '台', meta: '当日值 · 日去重活跃设备' },
  { id: 'newDevices', mode: 'online', field: 'newDevices', label: '新增设备', kind: 'count', unit: '台', meta: '当日值 · 日新增设备' },
  // iapNet's unit is not confirmed by the platform. Keep the platform value,
  // never as yuan/fen, and allow negative net values.
  { id: 'iapNet', mode: 'online', field: 'iapNet', label: '内购净收入（平台原值）', kind: 'raw', unit: '', meta: '平台原值 · 单位未确认' },
]

const sourceMeta = {
  live: { label: '正式数据', tag: 'LIVE' },
  preview: { label: '预览数据', tag: 'PREVIEW' },
  online: { label: 'TapTap 线上', tag: 'ONLINE' },
}
const MAX_METRICS = 4
const DASH = '—'

const clean = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
export const escapeHtml = (value) =>
  clean(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])

const group = (digits) => String(digits).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

export function formatCount(value) {
  const n = Number(value)
  return Number.isFinite(n) ? group(Math.round(n)) : DASH
}

export function formatMoney(fen, decimals = 2) {
  const n = Number(fen)
  if (!Number.isFinite(n)) return DASH
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(Math.round(n))
  const whole = Math.floor(abs / 100)
  const fraction = abs % 100
  if (!decimals) return sign + '¥' + group(String(whole))
  return sign + '¥' + group(String(whole)) + '.' + String(fraction).padStart(2, '0')
}

function formatCompact(value) {
  const abs = Math.abs(value)
  if (abs >= 1e8) return (value / 1e8).toFixed(1).replace(/\.0$/, '') + '亿'
  if (abs >= 1e4) return (value / 1e4).toFixed(1).replace(/\.0$/, '') + '万'
  return null
}

function axisCount(value, width) {
  const full = formatCount(value)
  if (full.length <= width) return full
  return formatCompact(value) ?? full
}

function axisMoney(fen, step, width) {
  const full = formatMoney(fen, step % 100 === 0 ? 0 : 2)
  if (full.length <= width) return full
  return (fen < 0 ? '-' : '') + '¥' + (formatCompact(Math.abs(fen) / 100) ?? String(Math.round(fen / 100)))
}

function axisValue(spec, value, step, width) {
  return spec.kind === 'money' ? axisMoney(value, step, width) : axisCount(value, width)
}

// Integer-friendly ticks that always include zero. With a negative minimum a
// signed domain is used (needed for raw iapNet); zero stays on the zero axis.
function candidateSteps(span, target) {
  const raw = span / target
  const exp = Math.floor(Math.log10(raw))
  const steps = []
  for (let k = exp - 1; k <= exp + 2; k++) {
    for (const m of [1, 2, 2.5, 5]) {
      const step = m * 10 ** k
      if (step >= 1 && Number.isInteger(step)) steps.push(step)
    }
  }
  return [...new Set(steps)]
}

export function niceScale(max, kind = 'count', min = 0) {
  const unit = kind === 'money' ? 100 : 1
  if (Number.isFinite(min) && min < 0) {
    const bottom = min
    const top = Math.max(0, Number.isFinite(max) ? max : 0)
    const span = top - bottom
    let best
    for (const step of candidateSteps(span, 4)) {
      const lo = Math.floor(bottom / step) * step
      const hi = Math.ceil(top / step) * step
      const intervals = Math.round((hi - lo) / step)
      if (intervals < 1 || intervals > 5) continue
      const score = [hi - lo, Math.abs(intervals - 4)]
      if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1]))
        best = { step, lo, hi, intervals, score }
    }
    if (!best) {
      const step = Math.max(1, Math.ceil(span / 5))
      const lo = Math.floor(bottom / step) * step
      const hi = Math.ceil(top / step) * step
      best = { step, lo, hi, intervals: Math.round((hi - lo) / step) }
    }
    const ticks = Array.from({ length: best.intervals + 1 }, (_, index) => best.lo + index * best.step)
    return { min: best.lo, max: best.hi, step: best.step, ticks }
  }
  if (!Number.isFinite(max) || max <= 0) return { max: unit, step: unit, ticks: [0, unit] }
  const target = 4
  const steps = candidateSteps(max, target)
  let best
  for (const step of steps) {
    const top = Math.ceil(max / step) * step
    const intervals = Math.round(top / step)
    if (intervals < 1 || intervals > 5) continue
    const score = [top, Math.abs(intervals - target)]
    if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1]))
      best = { step, top, intervals, score }
  }
  if (!best) {
    const step = Math.ceil(max / 5)
    const top = Math.ceil(max / step) * step
    best = { step, top, intervals: top / step }
  }
  const ticks = Array.from({ length: best.intervals + 1 }, (_, index) => index * best.step)
  return { max: best.top, step: best.step, ticks }
}

export function tickIndices(length, maxTicks) {
  if (length <= 0) return []
  if (length === 1) return [0]
  if (length <= maxTicks) return Array.from({ length }, (_, index) => index)
  return [...new Set(Array.from({ length: maxTicks }, (_, index) => Math.round((index * (length - 1)) / (maxTicks - 1))))]
}

export function lineSegments(values) {
  const segments = []
  let current = []
  for (let index = 0; index < values.length; index++) {
    if (values[index] === null || values[index] === undefined) {
      if (current.length) segments.push(current)
      current = []
    } else current.push(index)
  }
  if (current.length) segments.push(current)
  return segments
}

const valueText = (spec, value, unit = true) =>
  spec.kind === 'money' ? formatMoney(value) : spec.kind === 'raw' ? String(value) : formatCount(value) + (unit && spec.unit ? ' ' + spec.unit : '')

function metricValueHtml(spec, value) {
  if (spec.kind === 'money')
    return '<span class="cur">¥</span><span class="figure">' + escapeHtml(formatMoney(value).slice(1)) + '</span>'
  return '<span class="figure">' + escapeHtml(valueText(spec, value, false)) + '</span>' +
    (spec.unit ? '<span class="unit">' + escapeHtml(spec.unit) + '</span>' : '')
}

function coverageText(covered, days) {
  if (!covered) return '无记录'
  return '覆盖 ' + covered + '/' + days + ' 天'
}

function chartSvg(metric, report, { mobile = false } = {}) {
  const width = mobile ? 320 : 1040
  const height = mobile ? 224 : 252
  const left = mobile ? 46 : 78
  const right = mobile ? 8 : 16
  const top = mobile ? 12 : 14
  const bottom = mobile ? 30 : 34
  const tickCount = mobile ? (report.days <= 7 ? report.days : 5) : (report.days <= 7 ? report.days : 7)
  const axisFont = mobile ? 9.5 : 11
  const axisWidth = mobile ? 6 : 12
  const plotW = width - left - right
  const plotH = height - top - bottom
  const baseY = top + plotH
  const values = metric.series.map((item) => item.value)
  const finite = values.filter((value) => value !== null)
  const max = finite.length ? Math.max(...finite) : 0
  const low = finite.length ? Math.min(0, ...finite) : 0
  const scale = niceScale(max, metric.kind, low)
  const scaleMin = Number.isFinite(scale.min) ? scale.min : 0
  const x = (index) => (values.length === 1 ? left + plotW / 2 : left + (index / (values.length - 1)) * plotW)
  const y = (value) => top + plotH - ((value - scaleMin) / (scale.max - scaleMin)) * plotH
  const dateWidth = report.days > 1 && report.start.slice(0, 4) !== report.end.slice(0, 4) ? 8 : 5
  const dateLabel = (day) => (dateWidth === 8 ? day.slice(2) : day.slice(5))
  const segments = lineSegments(values)
  const lines = segments.filter((segment) => segment.length > 1).map((segment) =>
    segment.map((index, position) => (position ? 'L' : 'M') + x(index).toFixed(2) + ' ' + y(values[index]).toFixed(2)).join(' '))
  const lastIndex = values.findLastIndex((value) => value !== null)
  const marks = values.map((value, index) => {
    if (value === null) return ''
    const last = index === lastIndex
    return '<g class="trend-mark"><title>' + escapeHtml(metric.series[index].day) + ' · ' + escapeHtml(valueText(metric, value)) + '</title>' +
      '<circle class="trend-hit" cx="' + x(index).toFixed(2) + '" cy="' + y(value).toFixed(2) + '" r="' + (mobile ? 11 : 12) + '"></circle>' +
      '<circle class="trend-point' + (last ? ' is-last' : '') + '" cx="' + x(index).toFixed(2) + '" cy="' + y(value).toFixed(2) + '" r="' + (last ? (mobile ? 4.3 : 4.6) : (mobile ? 3.2 : 3.4)) + '"></circle></g>'
  }).join('')
  const grid = scale.ticks.map((tick) => {
    const yy = y(tick).toFixed(2)
    return '<line class="grid-line' + (tick === 0 ? ' zero' : '') + '" x1="' + left + '" x2="' + (width - right) + '" y1="' + yy + '" y2="' + yy + '"></line>' +
      '<text class="axis-text" x="' + (left - 10) + '" y="' + (Number(yy) + (mobile ? 3.2 : 3.6)).toFixed(2) + '" text-anchor="end" font-size="' + axisFont + '">' +
      escapeHtml(axisValue(metric, tick, scale.step, axisWidth)) + '</text>'
  }).join('')
  const xTicks = tickIndices(values.length, tickCount).map((index) => {
    const xx = x(index).toFixed(2)
    return '<line class="x-tick" x1="' + xx + '" x2="' + xx + '" y1="' + baseY + '" y2="' + (baseY + (mobile ? 3.5 : 4)) + '"></line>' +
      '<text class="axis-text" x="' + xx + '" y="' + (height - (mobile ? 10 : 10)) + '" text-anchor="middle" font-size="' + axisFont + '">' +
      escapeHtml(dateLabel(metric.series[index].day)) + '</text>'
  }).join('')
  const suffix = mobile ? 'mobile' : 'desktop'
  const titleId = 'chart-' + metric.id + '-' + suffix + '-title'
  const descId = 'chart-' + metric.id + '-' + suffix + '-desc'
  const desc = '近 ' + report.days + ' 天，' + metric.covered + ' 天有记录，' + (report.days - metric.covered) +
    ' 天无记录。' + (lastIndex < 0 ? '' : '末点 ' + metric.series[lastIndex].day + '，' + valueText(metric, values[lastIndex]) + '。')
  return '<svg class="chart-svg chart-' + suffix + '" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-labelledby="' + titleId + ' ' + descId + '">' +
    '<title id="' + titleId + '">' + escapeHtml(metric.label) + '趋势，' + escapeHtml(report.start) + ' 至 ' + escapeHtml(report.end) + '</title>' +
    '<desc id="' + descId + '">' + escapeHtml(desc) + '</desc>' +
    grid + xTicks + (lines.length ? '<path class="trend-line" d="' + lines.join(' ') + '"></path>' : '') + marks + '</svg>'
}

export function buildDashboard(report, { name = '' } = {}) {
  const online = report.online === true
  const mode = online ? 'online' : 'offline'
  const metrics = []
  for (const spec of metricSpecs) {
    if ((spec.mode ?? 'offline') !== mode) continue
    const total = report.totals?.[spec.field]
    if (total === null || total === undefined) continue
    const series = report.trend.map((day) => ({
      day: day.day,
      value: Number.isFinite(day[spec.field]) ? day[spec.field] : null,
    }))
    const covered = series.filter((item) => item.value !== null).length
    if (!covered) continue
    const metric = { ...spec, total, series, covered }
    if (online) {
      metric.meta = spec.id === 'storePv'
        ? '有记录日合计 · ' + coverageText(covered, report.days)
        : series.findLast((item) => item.value !== null).day + ' · ' + spec.meta
    }
    metrics.push(metric)
    if (metrics.length === MAX_METRICS) break
  }
  const primary = metrics[0]
  const versionVisible = report.rows.some((row) => row.version && row.version !== 'unknown')
  const channels = report.channels.map((channel, order) => {
    const rows = report.rows.filter((row) => row.channel === channel.channel)
    const days = new Set(rows.map((row) => row.day)).size
    const versions = [...new Set(rows.map((row) => row.version).filter(Boolean))]
    const known = versions.filter((version) => version !== 'unknown').sort()
    let version = null
    if (versions.length > 1)
      version = { text: '多版本', title: [...versions].sort().map((item) => (item === 'unknown' ? '未标版本' : item)).join('、') }
    else if (known.length === 1) version = { text: known[0], title: known[0] }
    return {
      id: channel.channel,
      label: channelCatalog[channel.channel]?.label ?? channel.channel,
      order,
      coverage: days,
      coverageText: days + '/' + report.days + ' 天',
      version,
      values: Object.fromEntries(metrics.map((metric) => {
        const value = channel[metric.field]
        return [metric.id, Number.isFinite(value) ? value : null]
      })),
    }
  })
  channels.sort((a, b) => {
    if (primary) {
      const av = a.values[primary.id]
      const bv = b.values[primary.id]
      const aHas = av !== null
      const bHas = bv !== null
      if (aHas !== bHas) return aHas ? -1 : 1
      if (aHas && av !== bv) return bv - av
    }
    if (a.coverage !== b.coverage) return b.coverage - a.coverage
    return a.order - b.order
  })
  const notes = [...new Set([...(report.notes ?? []), ...metrics.map((metric) => metric.note).filter(Boolean)])]
  const source = sourceMeta[report.source] ?? { label: report.source, tag: '' }
  let empty = null
  if (!report.rows.length)
    empty = online
      ? {
          reason: 'online-empty',
          message: 'TapTap 线上查询成功，但这个范围没有返回可展示的读数。',
          next: { text: '空报不会按 0 计；请在 TapTap 后台确认日期范围后，使用 --days / --end 重新查询。' },
        }
      : {
          reason: 'no-records',
          message: '这个范围还没有本地记录。',
          next: { before: '在工程目录运行', command: 'lightfold data import rows.json --source ' + report.source + ' --root . && lightfold dashboard --root . --source ' + report.source, after: '。' },
        }
  else if (!metrics.length)
    empty = online
      ? {
          reason: 'online-no-metrics',
          message: 'TapTap 线上查询成功，但没有可用于这张看板的读数。',
          next: { text: '未支持的指标不展示，也不会按 0 计；请在 TapTap 后台确认可用报表指标。' },
        }
      : {
          reason: 'no-metrics',
          message: '这个范围有记录，但没有可用于这张看板的汇总指标。',
          next: { before: '在工程目录运行', command: 'lightfold data --source ' + report.source + ' --root .', after: '，查看本地原始汇总。' },
        }
  return {
    name,
    source: report.source,
    sourceLabel: source.label,
    sourceTag: source.tag,
    start: report.start,
    end: report.end,
    days: report.days,
    metrics,
    primary: primary?.id ?? null,
    channels,
    versionVisible,
    notes,
    empty,
  }
}

function header(model) {
  return '<header class="masthead">' +
    '<div class="identity"><span class="wordmark">Lightfold</span><span class="slash" aria-hidden="true">/</span>' +
    '<h1 class="game">' + escapeHtml(model.name) + '</h1></div>' +
    '<div class="context"><span class="source-tag' + (model.source === 'preview' ? ' is-preview' : '') + '">' +
    escapeHtml(model.sourceLabel) + '<span class="source-en">' + escapeHtml(model.sourceTag) + '</span></span>' +
    '<span class="actual"><span class="actual-label">实际日期</span><span class="actual-range">' +
    escapeHtml(model.start) + ' — ' + escapeHtml(model.end) + '</span></span></div></header>'
}

function renderChart(model, metric, interactive) {
  const last = [...metric.series].reverse().find((item) => item.value !== null)
  const selected = interactive ? '' : ' is-default'
  return '<figure class="chart-panel' + selected + '" data-metric="' + metric.id + '">' +
    '<figcaption class="chart-head"><div><span class="chart-title">' + escapeHtml(metric.label) + '趋势</span>' +
    '<span class="chart-summary">最后记录 ' + escapeHtml(last.day) + ' · ' + escapeHtml(valueText(metric, last.value)) + '</span></div>' +
    '<span class="chart-coverage">' + escapeHtml(coverageText(metric.covered, model.days)) + '</span></figcaption>' +
    chartSvg(metric, model, { mobile: false }) + chartSvg(metric, model, { mobile: true }) +
    '</figure>'
}

function renderTable(model) {
  const metrics = model.metrics
  const tableClass = metrics.length === 1 ? ' class="single-metric"' : ''
  const head = '<tr><th scope="col" class="channel-col">渠道</th><th scope="col" class="num coverage-col">覆盖</th>' +
    metrics.map((metric) => '<th scope="col" class="num metric-col metric-' + metric.id + '">' + escapeHtml(metric.label) + (metric.kind !== 'money' && metric.unit ? '（' + escapeHtml(metric.unit) + '）' : '') + '</th>').join('') +
    (model.versionVisible ? '<th scope="col" class="num version-col">版本</th>' : '') + '</tr>'
  const rows = model.channels.map((channel) => {
    const cells = metrics.map((metric) => {
      const value = channel.values[metric.id]
      return '<td class="num metric-col metric-' + metric.id + '">' + (value === null
        ? '<span class="missing" title="未提供" aria-label="未提供">' + DASH + '</span>'
        : escapeHtml(valueText(metric, value, false))) + '</td>'
    }).join('')
    const version = channel.version
      ? channel.version.text === '多版本'
        ? '<span class="version" title="' + escapeHtml(channel.version.title) + '">' + escapeHtml(channel.version.text) + '</span>'
        : '<span class="version">' + escapeHtml(channel.version.text) + '</span>'
      : '<span class="missing" title="未提供" aria-label="未提供">' + DASH + '</span>'
    return '<tr><th scope="row" class="channel-cell channel-col">' + escapeHtml(channel.label) + '</th>' +
      '<td class="num coverage-col">' + escapeHtml(channel.coverageText) + '</td>' + cells +
      (model.versionVisible ? '<td class="num version-col">' + version + '</td>' : '') + '</tr>'
  }).join('')
  return '<section class="channels" aria-labelledby="channels-title">' +
    '<div class="section-head"><h2 id="channels-title">渠道对照</h2><span class="section-note">按' + escapeHtml(metrics[0].label) + '排序</span></div>' +
    '<div class="table-wrap" role="region" aria-label="渠道对照表" tabindex="0"><table' + tableClass + '><thead>' + head + '</thead><tbody>' +
    rows + '</tbody></table></div>' +
    '<p class="table-note">覆盖 = 该渠道在区间内有任一记录的天数；— 表示未提供，不按 0 计。</p></section>'
}

function styles() {
  return `
:root{--bg:#fafaf8;--panel:#fff;--ink:#181816;--muted:#5e5e58;--faint:#72726b;--line:#e7e6e1;--line-strong:#d5d3cc;--accent:#312e81;--track:#f4f3ef}
*{box-sizing:border-box}
html{background:var(--bg);-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif;font-size:14px;line-height:1.45;font-variant-numeric:tabular-nums lining-nums;font-feature-settings:"tnum" 1,"lnum" 1;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.page{width:min(1100px,calc(100% - 48px));margin:0 auto;padding:34px 0 30px}
.masthead{display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px 28px}
.identity{display:flex;align-items:baseline;flex-wrap:wrap;gap:8px;min-width:0}
.wordmark{font-size:15px;font-weight:700;letter-spacing:-.015em}
.slash{color:#c2c0b8;font-size:14px;line-height:1}
.game{margin:0;font-size:15px;font-weight:500;line-height:1.4;overflow-wrap:anywhere}
.context{display:flex;align-items:center;flex-wrap:wrap;gap:8px 14px;font-size:12px;color:var(--muted);min-height:24px}
.source-tag{display:inline-flex;align-items:center;gap:6px;padding:2px 8px;border:1px solid var(--line-strong);border-radius:2px;font-size:11.5px;font-weight:600;line-height:1.55;white-space:nowrap;color:var(--ink)}
.source-tag.is-preview{border-color:var(--accent);color:var(--accent)}
.source-en{font-size:9px;font-weight:700;letter-spacing:.12em;opacity:.7}
.actual{display:inline-flex;align-items:baseline;gap:6px;white-space:nowrap}
.actual-label{color:var(--faint);font-size:11px}
.actual-range{color:var(--muted);letter-spacing:.01em}
.upper{margin-top:28px;background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:25px 28px 18px}
.metric-input{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;opacity:0}
.metrics{display:flex}
.metric{flex:1 1 0;min-width:0;padding:0 22px;border-left:1px solid var(--line)}
.metric:first-child{border-left:0;padding-left:0}
.metric:last-child{padding-right:0}
.metrics.switchable .metric{cursor:pointer}
.kpi-label{display:block;padding-bottom:9px;border-bottom:2px solid transparent;color:var(--muted);font-size:13px;font-weight:500}
.metrics.switchable .metric:hover .kpi-label{color:var(--ink)}
.metric.is-default .kpi-label{color:var(--ink);border-bottom-color:var(--accent)}
.kpi-value{display:flex;align-items:baseline;gap:4px;margin-top:12px;color:var(--ink);font-size:34px;line-height:1.08;font-weight:600;letter-spacing:-.03em;white-space:nowrap;min-width:0}
.cur{font-size:21px;font-weight:550;letter-spacing:0}
.unit{font-size:13px;font-weight:500;color:var(--muted);letter-spacing:0;margin-left:2px}
.kpi-meta{display:block;margin-top:7px;font-size:11px;line-height:1.4;color:var(--muted);overflow-wrap:anywhere}
.charts{margin-top:22px;padding-top:15px;border-top:1px solid var(--line)}
.chart-panel{display:none;margin:0}
.chart-panel.is-default{display:block}
.chart-head{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:4px 18px;margin-bottom:2px}
.chart-title{font-size:13px;font-weight:600;letter-spacing:.005em}
.chart-summary{margin-left:8px;font-size:11.5px;color:var(--muted);white-space:nowrap}
.chart-coverage{font-size:11.5px;color:var(--muted);white-space:nowrap}
.chart-svg{display:block;width:100%;height:auto;overflow:visible}
.chart-mobile{display:none}
.grid-line{stroke:var(--line);stroke-width:1;stroke-dasharray:3 4}
.grid-line.zero{stroke:var(--line-strong);stroke-dasharray:none}
.axis-text{fill:var(--muted);font-family:inherit;font-variant-numeric:tabular-nums}
.x-tick{stroke:var(--line);stroke-width:1}
.trend-line{fill:none;stroke:var(--accent);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.trend-hit{fill:transparent;stroke:none;pointer-events:all}
.trend-point{fill:var(--panel);stroke:var(--accent);stroke-width:2}
.trend-point.is-last{fill:var(--accent)}
.method{display:flex;flex-wrap:wrap;gap:4px 18px;margin:15px 0 0;padding-top:12px;border-top:1px solid var(--line);color:var(--faint);font-size:11px;line-height:1.5}
.channels{margin-top:34px}
.section-head{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:4px 18px;margin-bottom:11px}
.section-head h2{margin:0;font-size:16px;font-weight:600;letter-spacing:-.01em}
.section-note{font-size:11.5px;color:var(--muted)}
.table-wrap{background:var(--panel);border:1px solid var(--line);border-radius:4px;overflow-x:auto}
.table-wrap:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
table{width:100%;border-collapse:separate;border-spacing:0;font-size:13px}
thead th{color:var(--muted);font-size:11px;font-weight:500;letter-spacing:.015em;text-align:left;white-space:nowrap;padding:10px 14px;border-bottom:1px solid var(--line);background:var(--panel)}
tbody th,tbody td{padding:11px 14px;background:var(--panel);vertical-align:middle}
thead th:first-child,tbody th:first-child{padding-left:18px}
thead th:last-child,tbody td:last-child{padding-right:18px}
thead th.num,td.num{text-align:right;white-space:nowrap}
tbody tr+tr>th,tbody tr+tr>td{border-top:1px solid var(--line)}
.channel-cell{text-align:left;font-weight:500;color:var(--ink);white-space:nowrap}
.version{color:var(--muted);font-size:12px}
.missing{color:var(--faint)}
.table-note{margin:9px 2px 0;color:var(--faint);font-size:11px;line-height:1.5}
.empty-shell{margin-top:28px}
.empty-panel{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:58px 32px 62px}
.empty-message{margin:0;font-size:19px;font-weight:500;letter-spacing:-.01em;color:var(--ink)}
.empty-next{margin:12px 0 0;color:var(--muted);font-size:13px;line-height:1.7}
.empty-next code{font-family:ui-monospace,"SFMono-Regular",Menlo,Consolas,monospace;font-size:12px;color:var(--ink);background:var(--track);border:1px solid #ecebe6;border-radius:2px;padding:2px 6px;overflow-wrap:anywhere}
@media (max-width:760px){
  .page{width:calc(100% - 32px);padding:22px 0 24px}
  .masthead{gap:9px 16px}
  .context{width:100%;gap:8px 12px}
  .upper{margin-top:20px;padding:20px 18px 15px}
  .metrics{flex-wrap:wrap}
  .metric{flex:1 1 50%;padding:0 0 0 17px}
  .metric:nth-child(odd){border-left:0;padding-left:0}
  .metric:nth-child(n+3){margin-top:22px}
  .kpi-value{font-size:32px;margin-top:10px}
  .charts{margin-top:19px;padding-top:13px}
  .chart-summary{display:block;margin:3px 0 0}
  .chart-coverage{white-space:normal}
  .chart-desktop{display:none}
  .chart-mobile{display:block}
  .channels{margin-top:26px}
  table{min-width:0;width:100%;table-layout:fixed}
  thead .channel-col{width:44%}
  thead .coverage-col{width:24%}
  thead .metric-col{width:32%}
  .table-wrap .metric-col,.table-wrap .version-col{display:none}
  .table-wrap table.single-metric .metric-col{display:table-cell}
  thead th,tbody th,tbody td{padding-left:10px;padding-right:10px}
  thead th:first-child,tbody th:first-child{padding-left:14px}
  .table-wrap .metric-col{padding-right:14px}
  .table-wrap thead th{white-space:normal}
  .channel-cell{white-space:normal}
  .empty-shell{margin-top:20px}
  .empty-panel{padding:40px 20px 44px}
  .empty-message{font-size:17px}
}
`
}

export function renderDashboardHtml({ name, report }) {
  const model = buildDashboard(report, { name })
  const interactive = model.metrics.length > 1
  const controls = model.metrics.map((metric) =>
    '#m-' + metric.id + ':checked~.upper .metrics label[for="m-' + metric.id + '"] .kpi-label{color:var(--ink);border-bottom-color:var(--accent)}' +
    '#m-' + metric.id + ':checked~.upper .chart-panel[data-metric="' + metric.id + '"]{display:block}' +
    '#m-' + metric.id + ':focus-visible~.upper .metrics label[for="m-' + metric.id + '"]{outline:2px solid var(--accent);outline-offset:3px}').join('') +
    (interactive ? '@media(max-width:760px){' + model.metrics.map((metric) =>
      '#m-' + metric.id + ':checked~.channels .metric-col.metric-' + metric.id + '{display:table-cell}').join('') + '}' : '')
  const title = 'Lightfold · ' + clean(name) + ' · 经营快照'
  let body
  if (model.empty) {
    const next = model.empty.next
    const nextHtml = next?.command
      ? '<p class="empty-next">' + escapeHtml(next.before) + ' <code>' + escapeHtml(next.command) + '</code>' + escapeHtml(next.after) + '</p>'
      : next?.text ? '<p class="empty-next">' + escapeHtml(next.text) + '</p>' : ''
    body = '<main class="empty-shell"><section class="empty-panel" aria-labelledby="empty-message">' +
      '<p class="empty-message" id="empty-message">' + escapeHtml(model.empty.message) + '</p>' + nextHtml + '</section></main>'
  } else {
    body = '<main>' +
      (interactive ? model.metrics.map((metric, index) =>
        '<input class="metric-input" type="radio" name="metric" id="m-' + metric.id + '" value="' + metric.id + '"' + (index === 0 ? ' checked' : '') + '>').join('') : '') +
      '<section class="upper" aria-label="核心指标与趋势">' +
      '<div class="metrics' + (interactive ? ' switchable' : '') + '">' +
      model.metrics.map((metric, index) => {
        const defaultClass = interactive ? '' : ' is-default'
        return '<label class="metric' + defaultClass + '"' + (interactive ? ' for="m-' + metric.id + '"' : '') + '>' +
          '<span class="kpi-label">' + escapeHtml(metric.label) + '</span>' +
          '<span class="kpi-value">' + metricValueHtml(metric, metric.total) + '</span>' +
          (metric.meta ? '<span class="kpi-meta">' + escapeHtml(metric.meta) + '</span>' : '') + '</label>'
      }).join('') + '</div>' +
      '<div class="charts">' + model.metrics.map((metric) => renderChart(model, metric, interactive)).join('') + '</div>' +
      '<p class="method"><span>缺失日留空，不补零；0 为已记录值。</span>' +
      model.notes.map((note) => '<span>' + escapeHtml(note) + '</span>').join('') + '</p></section>' +
      renderTable(model) + '</main>'
  }
  return '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<meta name="color-scheme" content="light">\n' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">\n' +
    '<title>' + escapeHtml(title) + '</title>\n<style>' + styles() + controls + '</style>\n</head>\n<body>\n' +
    '<div class="page">\n' + header(model) + '\n' + body + '\n</div>\n</body>\n</html>\n'
}
