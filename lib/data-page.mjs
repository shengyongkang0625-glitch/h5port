import { createHash } from 'node:crypto'

const css = `
:root{--ink:#133b36;--sub:#55706d;--line:#dee8e4;--green:#007b61;--mint:#e5f5ed;--amber:#90501b;--wash:#f3f7f5;--pad:24px}
*{box-sizing:border-box}
body{margin:0;background:var(--wash);color:var(--ink);font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
h1,h2,h3,p{margin:0}
h1{font-size:clamp(24px,3vw,32px);line-height:1.3;letter-spacing:-.02em}
h2{font-size:18px;line-height:1.45}
h3{font-size:15px}
p,small,.sub,footer{color:var(--sub);font-size:13px}
small{font-size:12px}
button,select{background:white;font:inherit;color:inherit;cursor:pointer;border:none;transition:background-color .15s,color .15s}
button{padding:0}
button:focus-visible,select:focus-visible,summary:focus-visible,[tabindex]:focus-visible{outline:3px solid #1c9e96;outline-offset:3px}
button:hover,summary:hover{color:var(--green)}
select{font-weight:550;max-width:100%;min-width:158px;padding:7px 12px;border:1px solid #d3e0db;border-radius:8px}
[hidden]{display:none!important}
.wrap{width:min(1180px,92%);margin:auto}
.line,.group{display:flex;align-items:center;justify-content:space-between;gap:12px}
.group{justify-content:flex-start}
.line{flex-wrap:wrap}
header{position:sticky;top:0;z-index:5;background:#103f38;color:white}
header .wrap{min-height:64px}
.brand{font-size:20px;letter-spacing:2px}
.brand span{font-size:15px;letter-spacing:1px;padding-left:15px;border-left:1px solid #518077}
#active{color:#e0f4eb;font-size:13px}
#mode{font-size:13px;font-weight:600;color:#0b483a;background:#b5f2d0;padding:4px 12px;border-radius:6px;white-space:nowrap}
#mode.sim{background:#ffe2b5;color:#663609}
main{padding-top:31px}
#period{display:grid;grid-template-columns:auto auto;gap:1px 12px;font-size:13px}
#period span{font-weight:600}
#period :nth-child(n+3){font-weight:400;color:var(--sub)}
nav{display:flex;gap:28px;border-bottom:1px solid #d5e2db;margin-top:16px;overflow:auto}
nav button{background:none;font-weight:550;white-space:nowrap;padding:11px 2px;color:var(--sub);border-bottom:3px solid transparent;font-size:15px}
nav button[aria-pressed=true]{color:var(--green);border-color:currentColor}
nav button:before,.status:before{content:"";display:inline-block;width:7px;height:7px;margin:0 8px 2px 0;background:var(--dot,#859d98);border-radius:50%}
.fresh,.local{--dot:#10a67c}
.partial,.stale,.cached{--dot:#df952f}
.blocked{--dot:#bd563f}
#source{margin:14px 0 18px}
#source .group{flex-wrap:wrap;gap:9px 14px}
.status{font-size:13px;font-weight:600}
.status.stale,.status.partial,.status.blocked,.status.cached,.warn{color:var(--amber)}
#note{margin-top:5px}
summary{cursor:pointer;color:var(--green);font-weight:550;font-size:13px}
details{margin:4px 0 0}
#reads{padding:10px 16px;border-left:3px solid #c6d8cf;margin-top:8px;background:white}
#reads p+p{margin-top:6px}
#cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:14px}
.panel,.kpi{border:1px solid var(--line);border-radius:14px;background:white;min-width:0;box-shadow:0 2px 5px #0f392c04}
.panel{padding:var(--pad)}
.kpi{text-align:left;padding:17px 20px;display:grid;gap:4px;color:var(--sub)}
.kpi:hover{border-color:#77b6a1}
.kpi strong{font:650 clamp(22px,2.3vw,30px)/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums;color:var(--ink);letter-spacing:-.03em;overflow-wrap:anywhere}
.kpi .line{gap:3px 8px}
.kpi .value{align-items:end}
.kpi .value svg{width:70px;height:33px;margin-bottom:4px;color:var(--green)}
.rise{color:#007459}.fall{color:#b04428}
.kpi[aria-pressed=true]{background:#104e43;border-color:#104e43;color:#daf0e8}
.kpi[aria-pressed=true] strong{color:white}
.kpi[aria-pressed=true] .value svg,.kpi[aria-pressed=true] .rise{color:#85f2bc}
.kpi[aria-pressed=true] .fall{color:#ffcbad}
.kpi[aria-pressed=true] small{color:#cce6de}
.grid{display:grid;grid-template-columns:minmax(0,2.1fr) minmax(300px,1fr);gap:16px;margin-top:16px}
#trend{scroll-margin-top:82px}
#trend h2{display:inline-flex;gap:9px;align-items:center}
#trend h2 svg{color:var(--green)}
#toggle{font-size:13px;border-radius:8px;background:var(--wash);padding:7px 13px}
#toggle:hover{background:var(--mint)}
#legend{margin:15px 0 0;gap:6px 24px;flex-wrap:wrap;font-size:13px}
#legend span:before{content:"";display:inline-block;width:20px;margin:0 7px 4px 0;border-bottom:3px solid var(--green)}
#legend span:last-child:before{border-bottom:2px dashed #7b92af}
#legend b{margin-left:8px}
#graph{height:236px;margin:6px 0;position:relative;display:grid;place-items:center;touch-action:pan-y}
#graph svg{display:block;width:100%;height:100%;position:absolute;inset:0;overflow:visible}
#graph text{font:12px -apple-system,BlinkMacSystemFont,sans-serif;fill:var(--sub)}
#graph .empty{text-align:center;background:#f8faf9;padding:30px;max-width:100%;width:100%;border-radius:10px}
#metricNote{margin-top:8px}
#actions{overflow:auto;max-height:455px}
.suggest{margin-top:17px;padding-top:16px;border-top:1px solid var(--line)}
.suggest h3{display:flex;align-items:baseline;gap:9px}
.suggest h3:before{content:"";width:8px;height:8px;flex:none;border-radius:50%;background:var(--dot,#4978ac)}
.suggest.warn{--dot:#d58c2e}
.suggest.good{--dot:#16a27e}
.suggest p{margin:6px 0 0 17px}
.suggest .next{color:var(--ink);font-weight:550}
.scroll{overflow:auto;max-height:355px;margin-top:15px}
table{width:100%;border-collapse:separate;border-spacing:0;text-align:right;font-size:13px;white-space:nowrap}
th,td{border-bottom:1px solid #e8eeeb;padding:10px 12px}
th{background:#f4f8f6;color:var(--sub);font-weight:500;position:sticky;top:0;z-index:2}
td:first-child,th:first-child{text-align:left;position:sticky;left:0}
th:first-child{z-index:3}
td:first-child{background:white}
tr:hover td,.chosen td,.chosen td:first-child{background:#eff8f4}
td button{background:transparent;color:var(--green);font-weight:600}
td button:hover{text-decoration:underline}
#metrics{margin-top:16px}
#metrics .scroll{max-height:none}
#metrics h3,#events h3{margin:18px 0 8px}
#metrics h3+div{margin-top:4px}
#metrics p{margin-top:8px}
#bottom{grid-template-columns:1fr 1fr}
#events .track{display:grid;grid-template-columns:5em 1fr minmax(48px,auto);align-items:center;gap:15px;margin-top:9px;font-size:13px;text-align:right}
.track span{text-align:left}
.track svg{width:100%;height:11px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:16px 10px;margin:18px 0}
#money details{margin-top:18px}
#money td:first-child{white-space:pre-line;min-width:100px}
#money .scroll{margin:6px 0}
.stats b{display:block;font-size:18px}
#money .stats{grid-template-columns:1fr 1fr}
#money .stats>div:nth-child(2) b{color:var(--green)}
footer{padding:22px 0 36px}
@media(max-width:1050px){#cards{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.kpi{padding:14px}.kpi .value svg{width:48px}.grid{grid-template-columns:minmax(0,1.9fr) minmax(265px,1fr)}:root{--pad:18px}}
@media(max-width:840px){.grid,#bottom{grid-template-columns:1fr}#actions{max-height:none}#cards{grid-template-columns:repeat(2,minmax(0,1fr))}nav{gap:20px}#cards .value svg{width:64px}#legend{gap:4px 16px}}
@media(max-width:610px){
:root{--pad:15px}.wrap{width:calc(100% - 28px)}header .wrap{min-height:55px}.brand{gap:7px;font-size:17px}.brand svg{width:28px}.brand span{display:none}#mode{padding:3px 8px;font-size:12px}header .group{gap:8px}
main{padding-top:20px}#period{font-size:12px}nav{margin-top:7px;gap:15px}nav button{font-size:14px}nav button:before{display:none}
#cards .value svg{display:none}.kpi{padding:10px 12px;font-size:13px}.kpi .line{gap:2px 5px}.kpi small{font-size:11px}
#source .group{gap:4px 10px}#source{margin:10px 0 12px}
h2{font-size:16px}#trend .line,.grid{gap:10px}.grid,#metrics{margin-top:10px}#graph{height:203px}#graph text{font-size:10px}
#trend .group{gap:7px}select{min-width:0;width:clamp(140px,calc(100vw - 247px),205px);padding-inline:7px}#legend{font-size:12px;gap:4px 14px}
th,td{padding:9px}#metrics .line{gap:3px}#metrics td:first-child{max-width:118px;white-space:normal}
.stats b{font-size:16px}footer .line{gap:4px}}
@media(max-width:375px){nav{gap:12px}nav button{font-size:13px}#active{font-size:12px}#cards{gap:7px}.kpi{padding:10px}.kpi strong{font-size:19px}}
`

// Keep the snapshot read-only. Only this function executes in the browser.
// Text from games, imports and upstream responses never enters HTML markup.
function dashboard() {
  const byId = (id) => document.getElementById(id)
  const report = JSON.parse(byId('snapshot').textContent)
  const { days, end } = report
  const simulated = report.source !== 'live'
  const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 })
  const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' })
  const amount = (n, unit = '') =>
    !Number.isFinite(n)
      ? '—'
      : unit === '元'
        ? currency.format(n)
        : format.format(n) + (unit === '%' ? '%' : '')
  const moneyFen = (n) => (Number.isSafeInteger(n) ? amount(n / 100, '元') : '—')
  const stamp = (time) => {
    if (!time || !Number.isFinite(Date.parse(time))) return '时间未知'
    return new Date(Date.parse(time) + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
  }
  // Dates in the snapshot are already local calendar days.
  const dates = Array.from({ length: 2 * days }, (_, i) =>
    new Date(Date.parse(end) - (days * 2 - i - 1) * 86400000).toISOString().slice(0, 10),
  )
  const short = (day) => day.slice(5).replace('-', '/')
  const status = new Map(
    Object.entries({
      fresh: '已更新',
      cached: '使用缓存',
      partial: '部分缺报',
      blocked: '读取受阻',
      empty: '暂无数据',
      local: '本机记录',
      stale: '数据已过期',
    }),
  )
  const add = (parent, tag, text, cls) => {
    const el = document.createElement(tag)
    if (text != null) el.textContent = text
    if (cls) el.className = cls
    parent.append(el)
    return el
  }
  const clear = (id) => {
    const el = byId(id)
    el.replaceChildren()
    return el
  }
  const draw = (parent, tag, attrs, text) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value)
    if (text != null) el.textContent = text
    parent.append(el)
    return el
  }
  const heading = (m) => m.label + (m.unit ? ' · ' + m.unit : '')
  const coverage = (m) =>
    m.expected === 0 ? '无成熟样本' : (m.coverage ?? 0) + '/' + (m.expected ?? days) + ' 天'
  const delta = (parent, m) => {
    const n = m.change
    if (m.priorExpected === 0) return add(parent, 'small', '上期无成熟样本')
    if (m.priorCoverage < m.priorExpected)
      return add(parent, 'small', '上期已报 ' + m.priorCoverage + '/' + m.priorExpected + ' 天')
    if (m.previous === 0) return add(parent, 'small', '上期为零，不算涨幅')
    if (!Number.isFinite(n)) return add(parent, 'small', '暂无可比值')
    return add(parent, 'b', (n > 0 ? '+' : '') + amount(n, '%'), n > 0 ? 'rise' : n < 0 ? 'fall' : '')
  }
  function table(parent, labels) {
    const t = add(add(parent, 'div', null, 'scroll'), 'table')
    const tr = add(add(t, 'thead'), 'tr')
    labels.forEach((label) => (add(tr, 'th', label).scope = 'col'))
    return add(t, 'tbody')
  }
  // A gap ends the path. Isolated values still get a visible point.
  function line(svg, values, x, y, color, previous, mini) {
    let path = ''
    values.forEach((n, i) => {
      if (Number.isFinite(n)) path += (Number.isFinite(values[i - 1]) ? 'L' : 'M') + x(i) + ',' + y(n)
    })
    if (!path) return
    draw(svg, 'path', {
      d: path,
      stroke: color,
      fill: 'none',
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
      'stroke-width': previous ? 2 : mini ? 1.8 : 2.8,
      'stroke-dasharray': previous ? '5 6' : 'none',
    })
    values.forEach((n, i) => {
      const alone = !Number.isFinite(values[i - 1]) && !Number.isFinite(values[i + 1])
      if (!Number.isFinite(n) || (!alone && (mini || days > 21))) return
      draw(svg, 'circle', {
        cx: x(i),
        cy: y(n),
        r: mini ? 2 : previous ? 2.7 : 3.7,
        fill: mini ? color : 'white',
        stroke: color,
        'stroke-width': mini ? 0 : 2,
      })
    })
  }
  let item,
    metric,
    daily = false,
    position = days - 1
  function graph() {
    if (!metric || daily) return
    const panel = clear('graph')
    panel.onkeydown = null
    const values = metric.values
    const valid = values.filter(Number.isFinite)
    const legend = clear('legend')
    if (!valid.length) {
      add(panel, 'p', '两期均无逐日记录，暂时无法绘制趋势。', 'empty')
      return
    }
    const width = panel.clientWidth,
      height = panel.clientHeight
    const svg = draw(panel, 'svg', {
      width,
      height,
      role: 'img',
      'aria-label': metric.label + ' 本期与上期趋势',
    })
    const max = Math.max(0, ...valid)
    // Keep at least a quarter of the full range when both lines sit high.
    const min = Math.min(...valid, max * 0.75)
    const tick = (max - min || 1) / 4
    const magnitude = 10 ** Math.floor(Math.log10(tick))
    const step = [1, 2, 2.5, 5, 10].find((n) => n * magnitude >= tick) * magnitude
    const lo = Math.floor(min / step) * step,
      hi = Math.ceil((max || (min ? 0 : 1)) / step) * step
    const label = (n) => (Math.abs(n) >= 10000 ? amount(n / 10000) + '万' : amount(Number(n.toPrecision(8))))
    const left = Math.max(26, 10 + 7 * Math.max(label(lo).length, label(hi).length))
    const right = width - 19,
      base = height - 30
    const x = (i) => (days > 1 ? left + ((right - left) * i) / (days - 1) : (left + right) / 2)
    const y = (n) => base - ((base - 18) * (n - lo)) / (hi - lo)
    for (let i = 0; i <= Math.round((hi - lo) / step); i++) {
      const v = lo + i * step
      draw(svg, 'line', {
        x1: left,
        x2: right,
        y1: y(v),
        y2: y(v),
        stroke: '#dfe9e5',
        'stroke-dasharray': v ? '3 4' : 'none',
      })
      draw(svg, 'text', { x: left - 9, y: y(v) + 4, 'text-anchor': 'end' }, label(v))
    }
    const count = Math.min(days, Math.max(2, Math.floor((right - left) / (width < 400 ? 36 : 52)) + 1))
    for (let i = 0; i < count; ++i) {
      const j = count === 1 ? 0 : Math.round((i * (days - 1)) / (count - 1))
      draw(svg, 'text', { x: x(j), y: height - 6, 'text-anchor': 'middle' }, short(dates[days + j]))
    }
    const guide = draw(svg, 'line', { y1: 14, y2: base, stroke: '#9cb7ad', 'stroke-dasharray': '3 3' })
    line(svg, values.slice(0, days), x, y, '#829ab9', true)
    line(svg, values.slice(days), x, y, '#008469', false)
    function inspect(i) {
      position = i
      guide.setAttribute('x1', x(i))
      guide.setAttribute('x2', x(i))
      legend.replaceChildren()
      for (const k of [days + i, i]) {
        const span = add(legend, 'span', (k >= days ? '本期 ' : '上期 ') + short(dates[k]))
        add(span, 'b', amount(values[k], metric.unit))
      }
    }
    inspect(position)
    svg.onpointermove = svg.onpointerdown = (e) => {
      const ratio = (e.clientX - svg.getBoundingClientRect().left - left) / (right - left)
      inspect(Math.max(0, Math.min(days - 1, Math.round(ratio * (days - 1)))))
    }
    panel.onkeydown = (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        inspect(Math.min(days - 1, Math.max(0, position + (e.key === 'ArrowLeft' ? -1 : 1))))
      }
    }
  }
  function trend() {
    byId('toggle').textContent = daily ? '查看趋势' : '日明细'
    byId('graph').hidden = byId('legend').hidden = daily
    const t = clear('daily')
    t.hidden = !daily
    if (!daily) return graph()
    const rows = table(t, ['本期日期', '本期值', '上期日期', '上期值'])
    for (let i = days - 1; i >= 0; i--) {
      const tr = add(rows, 'tr')
      for (const k of [days + i, i]) {
        add(tr, 'td', dates[k])
        add(tr, 'td', amount(metric.values[k], metric.unit))
      }
    }
  }
  function select(m) {
    metric = m
    byId('choose').selectedIndex = item.metrics.indexOf(m)
    for (const button of byId('cards').children)
      button.setAttribute('aria-pressed', button.dataset.key === m.key)
    for (const row of byId('metrics').querySelectorAll('tbody tr'))
      row.classList.toggle('chosen', row.dataset.key === m.key)
    byId('metricNote').textContent = [
      m.expected === 0 ? '本期没有已成熟且有样本的新增群组。' : '本期已报 ' + coverage(m),
      m.priorExpected === 0 ? '上期没有已成熟且有样本的新增群组。' : '',
      m.note,
      '缺报显示为「—」，零值照实显示。',
    ]
      .filter(Boolean)
      .join('　')
    trend()
  }
  function indicators() {
    const cards = clear('cards'),
      options = clear('choose'),
      rows = clear('groups')
    const ms = item.metrics
    byId('metrics').hidden = !ms.length
    byId('trendTools').hidden = !ms.length
    if (!ms.length) {
      metric = null
      clear('daily')
      clear('legend')
      byId('graph').hidden = false
      clear('graph').onkeydown = null
      add(byId('graph'), 'p', '本渠道还没有可展示的日报。', 'empty')
      clear('metricNote')
      return
    }
    const regular = ms.filter((m) => !m.key.startsWith('iap') && m.key !== 'rep')
    const priority = ['users', 'newDevices', 'revenue', 'impressions', 'visits', 'storePv', 'ecpm']
    const rank = (m) =>
      (Number.isFinite(m.current) ? 0 : m.coverage ? 20 : 40) +
      (priority.includes(m.key) ? priority.indexOf(m.key) : 10)
    const top = regular
      .slice()
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 4)
    for (const m of ms) add(options, 'option', heading(m))
    for (const m of top) {
      const button = add(cards, 'button', null, 'kpi')
      button.dataset.key = m.key
      const head = add(button, 'span', null, 'line')
      add(head, 'span', m.label)
      add(head, 'small', m.unit)
      const value = add(button, 'span', null, 'line value')
      const pending = m.current == null && m.expected > m.coverage && m.key !== 'ecpm'
      const headline = m.key === 'users' && m.current >= 1 ? Number(m.current.toFixed(2)) : m.current
      add(value, 'strong', pending ? '待报' : amount(headline, m.unit))
      const values = m.values.slice(days)
      const valid = values.filter(Number.isFinite)
      if (valid.length) {
        const low = Math.min(...valid),
          high = Math.max(...valid)
        const svg = draw(value, 'svg', { viewBox: '0 0 70 33', 'aria-hidden': true })
        line(
          svg,
          values,
          (i) => (days === 1 ? 35 : 4 + (62 * i) / (days - 1)),
          (n) => (high === low ? 16 : 29 - ((n - low) * 24) / (high - low)),
          'currentColor',
          false,
          true,
        )
      }
      const foot = add(button, 'span', null, 'line')
      add(
        foot,
        'small',
        m.expected === 0 ? '暂无样本' : m.coverage < m.expected ? '已报 ' + coverage(m) : '较上期',
      )
      delta(foot, m)
      button.onclick = () => select(m)
    }
    for (const [title, list] of [
      ['', regular],
      ['TapTap 内购 · 平台原值', ms.filter((m) => m.key.startsWith('iap'))],
      ['REP · 独立指标', ms.filter((m) => m.key === 'rep')],
    ]) {
      if (!list.length) continue
      if (title) add(rows, 'h3', title)
      const body = table(rows, ['指标', '本期', '上期', '变化', '本期已报', '上期已报'])
      for (const m of list) {
        const tr = add(body, 'tr')
        tr.dataset.key = m.key
        const button = add(add(tr, 'td'), 'button', heading(m) + ' ›')
        button.onclick = () => {
          select(m)
          byId('trend').scrollIntoView({ block: 'start' })
          options.focus({ preventScroll: true })
        }
        add(tr, 'td', amount(m.current, m.unit))
        add(tr, 'td', amount(m.previous, m.unit))
        delta(add(tr, 'td'), m)
        add(tr, 'td', coverage(m))
        add(
          tr,
          'td',
          m.priorCoverage == null ? '—' : coverage({ coverage: m.priorCoverage, expected: m.priorExpected }),
        )
      }
      if (title) add(rows, 'p', '按平台原值单列，不与广告收入合计。')
    }
    select(top[0] || ms[0])
  }
  function evidence() {
    const headline = clear('origin')
    add(
      headline,
      'b',
      item.state === 'local' ? item.origin : status.get(item.state) || '未确认',
      'status ' + (status.has(item.state) ? item.state : ''),
    )
    if (item.state !== 'local') add(headline, 'span', item.origin, 'sub')
    if (item.state === 'local') add(headline, 'span', '报表生成于 ' + stamp(report.at), 'sub')
    if (item.fetchedAt) add(headline, 'span', '采集于 ' + stamp(item.fetchedAt), 'sub')
    const scope = report.source === 'live' && item.reads.length
      ? '平台日报按绑定作品核对，可能包含旧版本，不能直接归因于本地候选包。'
      : ''
    byId('note').textContent = [scope, item.note].filter(Boolean).join(' ')
    const reads = clear('reads')
    byId('sources').hidden = !item.reads.length
    for (const r of item.reads) {
      const label =
        r.state === 'read'
          ? '已读' + (r.key === 'service' ? '' : ' ' + r.count + ' 天')
          : r.state === 'empty'
            ? '暂无记录'
            : '读取失败'
      add(reads, 'p', [r.label, label, r.reason].filter(Boolean).join('　'))
    }
    const actions = clear('suggestions')
    for (const a of item.actions) {
      const div = add(actions, 'div', null, 'suggest ' + (['warn', 'good'].includes(a.level) ? a.level : ''))
      add(div, 'h3', a.title)
      if (a.detail) add(div, 'p', a.detail)
      if (a.next) add(div, 'p', a.next, 'next')
    }
    if (!item.actions.length) add(actions, 'p', '暂无建议。请核对数据覆盖范围后再判断变化。', 'suggest')
  }
  function breakdown() {
    const events = clear('events')
    const e = item.events || {}
    const groups = [
      [
        '游戏',
        [
          ['会话', e.sessions],
          ['开局', e.plays],
          ['结束', e.finishes],
        ],
      ],
      [
        '激励广告',
        [
          ['请求', e.requests],
          ['展示', e.shows],
          ['完播', e.rewards],
          ['匹配发奖', e.matchedGrants],
        ],
      ],
    ]
    if (Object.values(e).some(Number.isFinite)) {
      for (const [name, list] of groups) {
        if (!list.some(([, n]) => Number.isFinite(n))) continue
        add(events, 'h3', name)
        const max = Math.max(1, ...list.map(([, n]) => n ?? 0))
        for (const [label, n] of list) {
          const row = add(events, 'div', null, 'track')
          add(row, 'span', label)
          const svg = draw(row, 'svg', { 'aria-hidden': true })
          if (Number.isFinite(n)) {
            draw(svg, 'rect', { width: '100%', height: 11, rx: 3, fill: '#edf4f1' })
            draw(svg, 'rect', { width: (100 * n) / max + '%', height: 11, rx: 3, fill: '#13816c' })
          }
          add(row, 'b', amount(n))
        }
      }
      const stats = add(events, 'div', null, 'stats')
      for (const [label, n] of [
        ['游戏异常', e.gameErrors],
        ['全部发奖', e.grants],
        ['记录不完整', e.invalidAttempts],
        ['广告尝试', e.attempts],
        ['广告跳过', e.skips],
        ['广告异常', e.errors],
      ])
        add(add(stats, 'div', label, 'sub'), 'b', amount(n))
      add(events, 'p', '仅计本期已记录的事件，同一会话可能多次开局。广告展示事件与平台计费展示分开统计。')
    } else
      add(
        events,
        'p',
        item.channel === 'bilibili'
          ? 'Toy 读取平台访问统计，本适配器不注入自有采集。'
          : '本期没有事件记录，无法核对开局与发奖。',
        'suggest',
      )
    const money = clear('money')
    const f = item.finance
    if (simulated) add(money, 'p', '仅供演练，金额不代表实际收入或到账。', 'warn')
    if (f) {
      const stats = add(money, 'div', null, 'stats')
      for (const [label, value] of [
        ['整账应收', moneyFen(f.expectedFen)],
        ['实际到账', moneyFen(f.paidFen)],
        ['少收', moneyFen(f.shortFen)],
        ['多收', moneyFen(f.overFen)],
        ['账单数', amount(f.bills)],
        ['未平账单', amount(f.unmatched)],
      ])
        add(add(stats, 'div', label, 'sub'), 'b', value)
      if (Number.isFinite(f.gapFen)) add(money, 'h3', '到账减应收　' + moneyFen(f.gapFen))
      if (f.note) add(money, 'p', f.note)
      if (f.details?.length) {
        const detail = add(money, 'details')
        add(detail, 'summary', '逐笔核对账单')
        const rows = table(detail, [
          '账期',
          '匿名索引',
          '应收',
          '到账',
          '到账减应收',
          '账单减日报',
          '流水笔数',
        ])
        for (const b of f.details) {
          const tr = add(rows, 'tr')
          add(tr, 'td', b.start + '\n' + b.end)
          add(tr, 'td', /^[a-f0-9]{8}$/i.test(b.ref) ? b.ref : '—')
          for (const n of [b.expectedFen, b.paidFen, b.gapFen, b.dailyGapFen]) add(tr, 'td', moneyFen(n))
          add(tr, 'td', amount(b.receiptCount))
        }
        add(detail, 'p', '账单可能跨期。日报广告收入、整账应收和到账金额分别核对。')
      }
    } else {
      add(
        money,
        'p',
        item.channel === 'bilibili' ? 'B 站 Toy 未接入激励广告。' : '暂无关联广告账单，尚不能确认到账金额。',
        'suggest',
      )
    }
  }
  function show(channel) {
    item = channel
    byId('actions').scrollTop = 0
    position = days - 1
    daily = false
    byId('active').textContent = item.label
    for (const [i, b] of Array.from(byId('channels').children).entries())
      b.setAttribute('aria-pressed', report.items[i] === channel)
    evidence()
    indicators()
    breakdown()
  }
  byId('mode').textContent = report.source === 'sample' ? '独立演练' : simulated ? '本机试玩' : '正式记录'
  byId('mode').classList.toggle('sim', simulated)
  byId('title').textContent = report.game
  byId('current').textContent = report.start + ' — ' + report.end
  byId('range').textContent = '本期 ' + days + ' 天'
  byId('prior').textContent = report.priorStart + ' — ' + report.priorEnd
  byId('at').textContent = '生成于 ' + stamp(report.at) + ' · 北京时间'
  byId('choose').onchange = (event) => select(item.metrics[event.target.selectedIndex])
  byId('toggle').onclick = () => {
    daily = !daily
    trend()
  }
  for (const c of report.items) {
    const button = add(byId('channels'), 'button', c.label, status.has(c.state) ? c.state : '')
    button.onclick = () => show(c)
  }
  if (!report.items.length) {
    clear('body')
    add(byId('body'), 'p', '尚未选择渠道。', 'panel')
    return
  }
  show(report.items.find((c) => c.metrics.some((m) => Number.isFinite(m.current))) || report.items[0])
  new ResizeObserver(graph).observe(byId('graph'))
}

// The report can gain private diagnostic fields without adding them to the HTML.
const fields = [
  'game',
  'source',
  'days',
  'start',
  'end',
  'priorStart',
  'priorEnd',
  'at',
  'items',
  'channel',
  'label',
  'origin',
  'fetchedAt',
  'state',
  'note',
  'metrics',
  'key',
  'unit',
  'current',
  'previous',
  'change',
  'coverage',
  'expected',
  'values',
  'events',
  'priorCoverage',
  'priorExpected',
  'attempts',
  'skips',
  'errors',
  'details',
  'ref',
  'dailyGapFen',
  'receiptCount',
  'sessions',
  'plays',
  'finishes',
  'gameErrors',
  'requests',
  'shows',
  'rewards',
  'grants',
  'matchedGrants',
  'invalidAttempts',
  'finance',
  'bills',
  'expectedFen',
  'paidFen',
  'gapFen',
  'shortFen',
  'overFen',
  'unmatched',
  'actions',
  'level',
  'title',
  'detail',
  'next',
  'reads',
  'count',
  'reason',
]
const hash = (text) => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'"
const script = '(' + dashboard.toString() + ')()'
export function dataPage(report) {
  const snapshot = JSON.stringify(report, fields).replaceAll('<', '\\u003c')
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; style-src ${hash(css)}; script-src ${hash(script)}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Lightfold · 经营大盘</title><style>${css}</style></head>
<body><header><div class="wrap line"><div class="group brand">
<svg viewBox="0 0 40 40" width="34" aria-hidden="true"><rect x="1" y="1" width="38" height="38" rx="12" fill="#bbf5cf"/><path d="M9 23l10-15v15zm13 0V12l9 11zM8 26h24l-6 6H14z" fill="#10483f"/></svg>
<strong>Lightfold</strong><span>经营大盘</span></div>
<div class="group"><span id="active" aria-live="polite"></span><b id="mode"></b></div></div></header>
<main class="wrap">
<noscript>请在允许本地 JavaScript 的浏览器中打开经营大盘。</noscript>
<div class="line"><h1 id="title"></h1><div id="period"><span id="range"></span><time id="current"></time><span>上期</span><time id="prior"></time></div></div>
<nav id="channels" aria-label="选择渠道"></nav>
<div id="body">
<div id="source"><div id="origin" class="group"></div><p id="note"></p>
<details id="sources"><summary>查看读取明细</summary><div id="reads"></div></details></div>
<div id="cards" role="group" aria-label="核心指标"></div>
<div class="grid">
<section class="panel" id="trend"><div class="line"><h2>
<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M3 4v16h18M6 14l5-6 4 4 6-8"/></svg>指标趋势</h2>
<div id="trendTools" class="group"><select id="choose" aria-label="选择趋势指标"></select><button id="toggle"></button></div></div>
<div id="legend" class="group"></div>
<div id="graph" tabindex="0" aria-label="左右方向键查看不同日期，或选择日明细"></div>
<div id="daily"></div><p id="metricNote"></p></section>
<section class="panel" id="actions"><h2>行动建议</h2><div id="suggestions"></div></section>
</div>
<section class="panel" id="metrics"><div class="line"><h2>全部指标</h2><small>选择指标查看趋势与日明细</small></div>
<div id="groups"></div><p>样本少时，个别玩家就可能明显改变比率。请先核对样本量与已报天数，再判断变化。</p></section>
<div class="grid" id="bottom"><section class="panel"><h2>本期事件漏斗</h2><div id="events"></div></section>
<section class="panel"><h2>广告账单与到账</h2><div id="money"></div></section></div>
</div>
<footer><div class="line"><span>各渠道独立统计，缺报不补零。</span><span id="at"></span></div></footer>
</main>
<script type="application/json" id="snapshot">${snapshot}</script><script>${script}</script>
</body></html>`
}
