import { detailLabel } from './frame-review.mjs'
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

const english = { taptap: 'TapTap', wechat: 'WeChat Games', toutiao: 'Douyin Games', bilibili: 'Bilibili Toy' }
const size = (bytes) => bytes > 1048576 ? (bytes / 1048576).toFixed(2) + ' MiB' : (bytes / 1024).toFixed(1) + ' KiB'

const checkLabels = new Map([
  ['填写 devId、appId 数字字符串','Provide your TapTap developer ID and game ID.'],
  ['填写微信小游戏 appId','Provide the WeChat mini game AppID.'],
  ['WECHAT_PRIVATE_KEY_PATH 需指向包外的上传密钥绝对路径','Keep upload keys outside the package. Set WECHAT_PRIVATE_KEY_PATH for uploads.'],
  ['需抖音小游戏 AppID','Provide your Douyin mini game AppID.'],
  ['抖音上传需使用官方 IDE 或配置旧版 CLI','Use the official Douyin IDE or configure the legacy upload CLI.'],
  ['缺少 toy','Install the Toy CLI to connect your account.'],
])

function panel({ row, file }, t, checking, links) {
  const { label, format } = channels[row.channel]
  const title = t(label, english[row.channel])
  const built = row.status === 'built'
  const failed = row.startup?.status === 'failed'
  const review = row.frameComparison?.needsReview
  const state = !built ? t('打包失败','Blocked') : review ? t('差异待查','Compare')
    : file ? t('首屏有画面','Rendered') : failed ? t('首屏失败','Failed')
    : checking ? t('待核对','Unchecked') : t('已出包','Built')
  const reason = !built ? row.reason || t('未生成渠道包。','Package unavailable.')
    : row.startup?.status === 'rendered' ? t('缺少可用的首屏截图，请重新检查。','Screenshot missing. Run the check again.')
    : row.startup?.reason || t('尚未取得本机首屏检查结果。','No first frame captured.')
  const loc = row.location
  const fileName = row.channel + '.zip'
  const preview = file
    ? `<img src="${file}" alt="${title} ${t('本机首屏截图','local first frame')}">`
    : built && !checking ? '' : `<div class="empty"><div><strong>${text(reason)}</strong>
        ${!built && loc ? `<code>${text(loc.file)} · ${t('第 ','line ')}${text(loc.line)}${t(' 行第 ', ', column ')}${text(loc.column)}${t(' 列','')}</code>` : ''}
        ${!built && row.next ? `<p>${text(row.next)}</p>` : ''}</div></div>`
  const checks = Array.isArray(row.checks) ? row.checks : []
  const notes = Array.isArray(row.review) ? row.review : []
  const hint = row.frameComparison
  const detail = hint?.detail
  const delta = detail
    ? t('细节变化涉及 ' + detail.cells + ' 个区域，网页基准为 ' + channels[hint.reference].label,
        'Local changes in ' + detail.cells + ' cells vs ' + english[hint.reference])
    : hint && supported.has(hint.reference)
    ? t('与' + channels[hint.reference].label + '相比，明显变化的色块 ', 'Changed color cells vs ' + english[hint.reference] + ' · ') +
      text(hint.changedCells) + ' / 256' : ''
  const artifact = !built ? t('未出包','No ZIP') : links ? `<a download href="${fileName}">${fileName} ↓</a>` : fileName
  return `<article>
    <header><div><h2>${title}</h2><small>${format === 'mini' ? t('小游戏 · 模拟宿主','Mini game · simulator') : t('H5 · 本机浏览器','H5 · local browser')}</small></div>
      <b class="${!built || failed ? 'bad' : review || (!file && checking) ? 'pending' : 'ok'}">${state}</b></header>
    ${preview}
    ${review ? `<p class="warning">${detail ? t('优先检查' + detailLabel(detail.region) + '的文字、按钮和动画时机。',
      'Check text, controls and animation timing near the ' + detailLabel(detail.region, true) + '.') : t('画面差异较大，先排除动画和加载时机，再看偏移、裁切和遮挡。','Frames differ. Check timing, cropping and alignment.')}</p>` : ''}
    ${notes.filter((msg) => !(review && /首屏差异较大|首屏局部差异/.test(String(msg)))).map((msg) => '<p class="warning">' + text(msg) + '</p>').join('')}
    <footer><code>${artifact}</code><small>${built && Number.isFinite(row.bytes) ? size(row.bytes) : ''}</small>
    ${built && (checks.length || delta) ? `<details><summary>${t('发行前待核对', 'Review before release')} (${checks.length + Number(!!delta)})</summary>
    <ul>${delta ? '<li>' + delta + '</li>' : ''}${checks.map((s) => `<li>${text(t(s,checkLabels.get(s) || s))}</li>`).join('')}</ul></details>` : ''}
    </footer></article>`
}

export function comparisonPage(report, lang = 'zh') {
  const en = lang === 'en'
  const t = (zh, eng) => en ? eng : zh
  const links = !!report.comparisonEnglish
  const rows = report.items.filter((r) => supported.has(r.channel)).map((row) => ({ row, file: screenshot(row, report.manifest) }))
  const built = rows.filter(({ row }) => row.status === 'built').length
  const shown = rows.filter(({ file }) => file).length
  const portrait = report.orientation === 'portrait'
  const checking = report.verificationRequested !== false
  const name = text(report.game || t('我的游戏','My game'))
  const heading = checking ? t('首屏对照','First frames') : t('出包对照','Local builds')
  const source = report.orientationSource === 'explicit' ? '' : report.orientationSource === 'estimated'
    ? t('（推断，待确认）',' (inferred)') : t('（默认，待确认）',' (default, check manually)')
  const environment = !checking
    ? t('未运行游戏。仅对可信游戏使用 Chrome 检查首屏。','Game code was not run. Only check trusted builds with Chrome.')
    : t('网页使用本机浏览器，小游戏使用模拟宿主。仅检查首屏，未验证玩法、真机表现或平台授权。',
        'Local browser and simulator captures. Gameplay, devices and platform access still need testing.')
  const next = !built ? '' : checking && shown === built ? 'h5port connect' : 'h5port check --verify'
  return `<!doctype html>
<html lang="${t('zh-CN','en')}"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name} · ${heading} · H5Port</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f5f6fb;color:#171d36;font:14px/1.45 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{max-width:1120px;margin:auto;padding:22px clamp(14px,3vw,32px)}
header,footer,.top,.metrics,.intro,.next{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.top,header,footer,.intro{justify-content:space-between}
.top{border-bottom:1px solid #dce0ec;padding-bottom:16px}
.brand,.nav{display:flex;align-items:center;gap:10px}
.brand{font-size:20px;font-weight:800;letter-spacing:-.8px}
.mark{width:30px;height:30px;background:#5044e6;color:white;border-radius:9px;display:grid;place-items:center}
.mark:before{content:"";width:19px;height:18px;background:currentColor;clip-path:polygon(0 0,23% 0,23% 37%,77% 37%,77% 0,100% 0,100% 100%,77% 100%,77% 62%,23% 62%,23% 100%,0 100%)}
.brand span{color:#58647a;font-size:14px;font-weight:500;letter-spacing:0;border-left:1px solid #ccd2df;padding-left:12px;margin-left:4px}
.nav{color:#56617c;font-size:13px}
a{color:#443ac5;text-decoration:none}a:hover{text-decoration:underline}
.metrics{gap:26px;color:#53617a;font-variant-numeric:tabular-nums;font-size:13px}
.metrics strong{display:block;color:#161e36;font-size:23px;letter-spacing:-.5px}
h1,h2,p{margin:0}
h1{font-size:clamp(26px,3vw,34px);letter-spacing:-1.2px;line-height:1.15;margin-bottom:7px}
.intro{margin:20px 0 16px}
.meta,small,.next,.info{color:#596681}
.meta,.info{font-size:13px}
.warning{color:#88480b;padding:8px 14px}
section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:16px;margin-bottom:16px}
article{border-radius:15px;background:white;overflow:hidden;box-shadow:0 3px 8px #1c284209,0 0 0 1px #dce0eb;break-inside:avoid}
article:only-child{grid-column:1/-1;width:100%;max-width:844px;justify-self:center}
article header,footer{padding:12px 14px;gap:6px}
h2{font-size:15px;letter-spacing:-.3px}
small,footer{font-size:12px}
b{font-size:11px;padding:4px 8px;border-radius:6px;font-weight:650}
.ok{background:#dff8ee;color:#087051}
.bad{background:#ffe9e1;color:#a0391d}
.pending{background:#fff1cd;color:#815009}
img{display:block;object-fit:contain;background:#101632;width:100%;aspect-ratio:844/390}
.empty{padding:20px;background:#fcf8f3;border-block:1px solid #f0e6da;color:#704a32}
.empty p,.empty code{display:block;margin-top:9px}
code{font:12px/1.5 ui-monospace,monospace}
summary{cursor:pointer;color:#596681}
ul{padding-left:18px;margin:8px 0}
details{width:100%}
.next{margin-top:10px;font-size:13px;gap:8px}
.next code{background:#e6e8f3;padding:4px 8px;border-radius:5px;color:#2a3350}
.portrait article{max-width:390px;justify-self:center;width:100%}
.portrait img{aspect-ratio:390/844}
@media(min-width:980px){.portrait{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}}
@media(max-width:670px){section{grid-template-columns:1fr}main{padding-top:16px}.metrics{gap:22px}.brand span{display:none}.top{gap:4px}.nav{font-size:12px}}
@media print{body{background:white}main{padding:0}}
</style></head>
<body><main>
<div class="top"><div class="brand"><i class="mark"></i>H5Port<span>${heading}</span></div>
<div class="nav">${t('本机生成 · 未上传','Local only · No upload')} ${links ? t('<a href="compare.en.html">English</a>','<a href="compare.html">中文</a>') : ''}</div></div>
<div class="intro"><div><h1>${name}</h1>
<p class="meta">v${text(report.version)}　·　${portrait ? t('竖屏','Portrait') : t('横屏','Landscape')}${source}${checking && shown ? ' · ' + (portrait ? '390 × 844' : '844 × 390') + t(' · 触屏模拟',' · Touch emulation') : ''}</p></div>
<div class="metrics"><span>${t('已出包','Packages')}<strong>${built} / ${rows.length}</strong></span>
<span>${t('首屏有图','First frames')}<strong>${checking ? shown + ' / ' + rows.length : t('未运行','Not run')}</strong></span></div></div>
${report.warning ? `<p class="warning">${text(report.warning)}</p>` : ''}
<section class="${portrait && checking ? 'portrait' : 'landscape'}" aria-label="${heading}">
${rows.map((row) => panel(row,t,checking,links)).join('\n')}
</section>
<p class="info">${environment}</p>
${checking && shown ? `<p class="info">${t('按键和弹窗要进游戏复查。工程内有操作路线时，可用 smoke（网页）或 play-mini（小游戏）加 --journey 路线文件。','Replay a route from the project with smoke (web) or play-mini (simulator) and --journey. Check controls and dialogs.')}</p>` : ''}
${next ? `<div class="next">${t('在工程目录运行','From your project folder')} <code>${next}</code></div>` : ''}
${report.feedback ? `<p class="info" style="margin-top:12px"><a download href="compatibility.txt">${t('下载不含游戏名与截图的反馈摘要','Download a name-free, screenshot-free compatibility note')} ↓</a></p>` : ''}
</main></body></html>\n`
}

// Public feedback starts from a strict allowlist. No raw error messages,
// project metadata, paths, screenshots, hashes, account or device identifiers.
export function compatibilityNote(report, version) {
  const versionLabel = /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/.test(version) ? version : 'local'
  const lines = ['H5Port ' + versionLabel + ' | Local compatibility check',
    'Target | Package | First frame | Visual review', '--- | --- | --- | ---']
  for (const r of report.items) {
    if (!supported.has(r.channel)) continue
    const built = r.status === 'built'
    const status = built && ['rendered','failed','unverified'].includes(r.startup?.status)
      ? r.startup.status : 'not run'
    const flag = !built ? 'inspect locally' : r.frameComparison?.needsReview ? 'compare frames' :
      r.review?.length ? 'check warnings' : 'manual check'
    lines.push([english[r.channel], built ? 'built' : 'blocked', status, flag].join(' | '))
  }
  return [...lines, '', 'Local browser / simulator only. No upload, device, gameplay or revenue verification.',
    'Optional: add the engine, an action you took and what differed. Review before sharing.',
    '请仅补充引擎、操作和实际差异。分享前复核，勿附游戏文件、账号、截图或经营数据。',''].join('\n')
}
