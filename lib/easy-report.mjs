import { channels } from './catalog.mjs'

const supported = new Set(['taptap', 'wechat', 'toutiao', 'bilibili'])
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const text = (value) =>
  String(value ?? '')
    .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/[&<>"']/g, (c) => entities[c])

// Only the four known sibling image names can become a URL. Never interpolate a report path.
function screenshot(row, manifest) {
  const shot = row.startup?.screenshot
  if (row.status !== 'built' || row.startup?.status !== 'rendered' || typeof shot !== 'string') return
  const file = row.channel + '.png'
  const name = shot.replaceAll('\\', '/')
  if (name === file || name === './' + file) return file
  const dir = /^delivery\/[a-zA-Z0-9][\w.-]*\//.exec(name)?.[0]
  if (
    dir &&
    name === dir + file &&
    (!manifest || String(manifest).replaceAll('\\', '/') === dir + 'report.json')
  )
    return file
}

function panel({ row, file }) {
  const { label, format } = channels[row.channel]
  const built = row.status === 'built'
  const failed = row.startup?.status === 'failed'
  const state = !built ? '打包失败' : file ? '首屏有画面' : failed ? '首屏失败' : '首屏待核对'
  const reason = !built
    ? row.reason || '未生成渠道包。'
    : row.startup?.status === 'rendered'
      ? '缺少可用的首屏截图，请重新检查。'
      : row.startup?.reason || '尚未取得本机首屏检查结果。'
  const loc = row.location
  const preview = file
    ? `<img src="${file}" alt="${label}本机首屏截图">`
    : `<div class="empty"><div><strong>${text(reason)}</strong>
       ${!built && loc ? `<code>${text(loc.file)} · 第 ${text(loc.line)} 行第 ${text(loc.column)} 列</code>` : ''}
       ${!built && row.next ? `<p>${text(row.next)}</p>` : ''}</div></div>`
  const checks = Array.isArray(row.checks) ? row.checks : []
  const issues =
    built && checks.length
      ? `<details><summary>发行前待核对（${checks.length}）</summary>
       <ul>${checks.map((s) => `<li>${text(s)}</li>`).join('')}</ul></details>`
      : ''
  return `<article>
    <header><h2>${label}</h2><span>${format === 'mini' ? '模拟宿主' : '本机浏览器'}</span>
      <b class="${file ? 'ok' : !built || failed ? 'bad' : 'pending'}">${state}</b></header>
    ${preview}
    ${Array.isArray(row.review) ? row.review.map((msg) => '<p class="warning" style="padding:0 12px">' + text(msg) + '</p>').join('') : ''}
    <footer><code>${built ? row.channel + '.zip' : '未出包'}</code>${issues}</footer>
  </article>`
}

export function comparisonPage(report) {
  const rows = report.items
    .filter((r) => supported.has(r.channel))
    .map((row) => ({ row, file: screenshot(row, report.manifest) }))
  const built = rows.filter(({ row }) => row.status === 'built').length
  const shown = rows.filter(({ file }) => file).length
  const portrait = report.orientation === 'portrait'
  const name = text(report.game || '我的游戏')
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name} · 首屏对照 · 游港</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f2f5f8;color:#182a3c;font:14px/1.55 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{max-width:1160px;margin:auto;padding:26px clamp(14px,3vw,34px)}
header,footer,.top,.metrics{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.top,footer{justify-content:space-between}
.brand{display:flex;align-items:center;gap:9px;color:#12645e;font-weight:700;letter-spacing:.09em}
.brand:before{content:"";width:7px;height:7px;background:#087970;border-radius:2px;box-shadow:9px 0 #30b2a2,0 9px #30b2a2,9px 9px #087970;margin:0 10px 9px 0}
.metrics{gap:20px;color:#475e71;font-variant-numeric:tabular-nums}
.metrics strong{color:#142b42;font-size:18px;margin-left:6px}
h1,h2,p{margin:0}
h1{font-size:clamp(23px,3vw,32px);letter-spacing:-.02em;line-height:1.3;margin:10px 0 5px}
.meta,.info{color:#506476}
.meta{font-size:13px}
.info{margin-top:4px}
.warning{color:#844904;margin-top:5px}
section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:16px;margin-top:20px}
article{border-radius:14px;background:white;overflow:hidden;box-shadow:0 2px 6px #1c374010,0 0 0 1px #dfe6ea;break-inside:avoid}
article:only-child{grid-column:1/-1;width:100%;max-width:844px;justify-self:center}
article header,footer{padding:11px 16px;gap:6px 12px}
h2{font-size:16px}
header span,footer{font-size:12px;color:#53697c}
b{font-size:12px;padding:3px 9px;border-radius:7px;margin-left:auto;font-weight:600}
.ok{background:#ddf5ed;color:#006346}
.bad{background:#fce7e2;color:#9d341d}
.pending{background:#fff1cd;color:#7a4f00}
img,.empty{width:100%;aspect-ratio:844/390}
img{display:block;object-fit:contain;background:#111a24}
.empty{display:grid;place-items:center;padding:24px;background:#fcf8f3;border-block:1px solid #f0e6da;color:#704a32}
.empty strong{display:block;font-size:16px;text-wrap:balance}
.empty p,.empty code{display:block;margin-top:9px}
code{font:13px/1.5 ui-monospace,monospace}
summary{cursor:pointer}
ul{padding-left:18px;margin:6px 0}
details[open]{width:100%;font-size:13px}
.portrait article{max-width:390px;justify-self:center;width:100%}
.portrait img,.portrait .empty{aspect-ratio:390/844}
@media(min-width:960px){.portrait{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}.portrait header span{display:none}}
@media(max-width:670px){section{grid-template-columns:1fr}main{padding-top:16px}.top{gap:5px}.metrics{gap:12px}article header,footer{padding:9px 12px}}
@media print{body{background:white}main{padding:0}}
</style></head>
<body><main>
<div class="top"><div class="brand">游港 · 首屏对照</div>
<div class="metrics"><span>已出包<strong>${built} / ${rows.length}</strong></span><span>首屏有图<strong>${shown} / ${rows.length}</strong></span></div></div>
<h1>${name}</h1>
<p class="meta">v${text(report.version)}　·　${portrait ? '竖屏' : '横屏'}${report.orientationSource === 'estimated' ? '（自动判断）' : ''}</p>
<p class="info">网页使用本机浏览器，小游戏使用模拟宿主。仅检查首屏，未验证玩法、真机表现或平台授权。</p>
${report.warning ? `<p class="warning">${text(report.warning)}</p>` : ''}
<section class="${portrait ? 'portrait' : 'landscape'}" aria-label="各渠道首屏">
${rows.map(panel).join('\n')}
</section></main></body></html>\n`
}
