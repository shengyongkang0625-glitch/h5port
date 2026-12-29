import { roles, states, actionsFor, observedText, onboardingTitle, onboardingNote } from './duty-brief.mjs'
import { createHash } from 'node:crypto'
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const script = `
const tabs=[...document.querySelectorAll('nav button')], panes=[...document.querySelectorAll('section')]
function choose(i) {
  panes.forEach((s,n)=>s.hidden=n!==i)
  tabs.forEach((b,n)=>b.setAttribute('aria-pressed',String(n===i)))
  const p=panes[i]
  document.querySelector('#date').textContent=p.dataset.day
  document.querySelector('#reported').textContent=p.dataset.reporting
  filter()
}
function filter() {
  const p=panes.find(s=>!s.hidden), value=document.querySelector('#role').value
  p.querySelectorAll('[data-role]').forEach(e=>{e.hidden=value!=='all'&&e.dataset.role!==value})
  const shown=p.querySelectorAll('article:not([hidden])').length
  p.querySelector('.empty').hidden=shown>0
  p.querySelector('.count').textContent=shown+' 组'
  p.querySelector('.nochange').hidden=!!p.querySelector('.transition:not([hidden])')
}
tabs.forEach((b,i)=>b.addEventListener('click',()=>choose(i)))
document.querySelector('#role').addEventListener('change',filter)
choose(panes.length-1)
`
const csp = createHash('sha256').update(script).digest('base64')
const money = (n) => (n == null ? '未知' : '¥' + (n / 100).toFixed(2))
function card(g) {
  const a = g.items[0]
  return `<article data-role="${g.role}"><div class="eyebrow"><b>${roles[g.role]}</b> ${esc(g.name)} · ${esc(g.label)}<span class="${a.score >= 100 ? 'hot' : ''}">${esc(states[a.state])}</span></div>
    <h3>${esc(a.title)}</h3><p>${esc(a.evidence)}</p><div class="next">${esc(a.next)}</div>
    ${
      g.items.length > 1
        ? `<details><summary>另有 ${g.items.length - 1} 个相关事项</summary>${g.items
            .slice(1)
            .map(
              (x) =>
                '<p><strong>' +
                esc(x.title) +
                '</strong>　' +
                esc(x.evidence) +
                '</p><p>' +
                esc(x.next) +
                '</p>',
            )
            .join('')}</details>`
        : ''
    }</article>`
}
function pane(d) {
  const changes = d.changes.filter((x) => !['new', 'continuing'].includes(x.state))
  const rows = [
    ...new Set(
      changes.map(
        (a) =>
          `<div class="transition" data-role="${a.role}"><b>${esc(states[a.state])}</b>　${esc(a.name)} · ${esc(a.label)}<p>${esc(actionsFor(a))}</p></div>`,
      ),
    ),
  ]
  return `<section hidden data-day="${d.day}" data-reporting="${d.routes ? d.reporting + ' / ' + d.routes : '无归档'}"><div><h2>优先处理 <small class="count"></small></h2><p class="empty">${!d.routes ? '当天没有存档' : d.reporting ? '当前筛选没有待查事项，请留意覆盖范围。' : '缺日报，暂不能判断是否正常。'}</p>${d.groups.map(card).join('')}</div>
    <aside><h2>进展与复核</h2><div class="panel">${rows.join('')}<p class="nochange">暂无状态变化</p></div></aside></section>`
}
export function dutyPage(r) {
  const days = r.days || [{ day: r.end, ...r.stats, groups: r.groups, changes: r.changes }]
  const title = r.days ? '七日经营复盘' : '经营值班日报'
  const setup = r.onboarding?.length
    ? '<div class="panel"><h2>首次接入 · 可选，不计入待办</h2><p>' + onboardingNote + '</p>' +
      r.onboarding.map((hint) =>
        '<div class="next"><b>' + esc(onboardingTitle(hint)) + '</b><br><code>' + esc(hint.next) +
        '</code><br>复查　<code>' + esc(hint.recheck) + '</code></div>',
      ).join('') + '</div>'
    : ''
  const info = [
    ...r.warnings,
    ...r.errors.map((x) => x.id + ' · ' + x.error),
    ...r.pulls.map(
      (x) =>
        x.tool +
        ' · ' +
        (r.channels.find((c) => c.game === x.game)?.name || x.game) +
        ' · ' +
        (x.reason || '官方只读核验通过'),
    ),
    ...observedText(r),
  ]
  const finance = r.finance
  const peak = Math.max(1, ...days.map((d) => d.groups.length))
  const trailing = [
    ...r.followups.map((t) =>
      esc(
        t.name + ' · ' + t.title + '　' + t.owner + '　' + t.due + (t.overdue ? ' 已逾期' : '') + ' #' + t.id,
      ),
    ),
    ...(finance.bills && ['all', 'finance'].includes(r.role)
      ? [
          '相关账单 ' +
            finance.bills +
            ' 张　' +
            (finance.known
              ? '有凭证的账款尚差 ' + money(finance.shortFen) + '，超收 ' + money(finance.overFen)
              : '') +
            (finance.unverified ? '　另有 ' + finance.unverified + ' 张缺凭证，到账未知' : ''),
        ]
      : []),
  ]
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${csp}'; base-uri 'none'; form-action 'none'">
  <title>Lightfold · ${title} · ${r.end}</title>
  <style>
  *{box-sizing:border-box}body{margin:0;background:#f5f7f5;color:#152f30;font:15px/1.65 system-ui,'PingFang SC',sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}header{background:#0e3734;color:#fff}main,.wrap{max-width:1150px;padding:24px 32px;margin:auto}.top,.bar,.eyebrow{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.top{font-weight:600;letter-spacing:1px}.pill{border-radius:5px;font-size:13px;padding:3px 9px;background:#bdf4d3;color:#154c40}.top time,.eyebrow span{margin-left:auto}h1{margin:22px 0 3px;font-size:34px;letter-spacing:1px}.sub{color:#c9e6d9}.bar{justify-content:space-between;margin-top:12px}.bar strong{font-size:18px}select,button,summary{cursor:pointer;font:inherit;color:inherit}select,button{border:1px solid #d6dfdc;background:white;border-radius:9px;padding:8px 12px}nav{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;margin-bottom:24px}button{text-align:left;font-size:14px;padding:12px}button strong{display:block;font-size:21px}button[aria-pressed=true]{background:#0e594e;color:white;border-color:#0e594e}i{display:block;background:#4cb490;height:4px;border-radius:5px;margin-top:9px}button[aria-pressed=true] i{background:#b7f7c7}section{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:28px}[hidden]{display:none!important}h2{font-size:18px;margin:20px 0 12px}h3{font-size:18px;margin:12px 0 5px}small{font-size:13px;color:#657977;margin-left:6px}.eyebrow{gap:8px;font-size:14px;color:#486563}.eyebrow b,.transition b{color:#106d5b}.eyebrow span{border-radius:5px;padding:1px 8px;font-size:13px;background:#e8f3ed;color:#156051}.eyebrow .hot{background:#ffebe1;color:#a33212}article,.panel{background:white;border-radius:12px;border:1px solid #dce5e0;margin:0 0 12px;padding:19px 22px}p{margin:4px 0;color:#496561}.next{background:#eff7f3;padding:10px 12px;border-radius:6px;margin-top:13px;color:#19584e}details{margin-top:12px;font-size:14px}.transition+.transition{padding-top:14px;margin-top:14px;border-top:1px solid #e3eae6}.notice{border-left:3px solid #cb833d;padding:5px 15px;margin-bottom:12px;background:#fff9ef}footer{margin:18px 0;color:#607774;font-size:13px}button:focus-visible,summary:focus-visible,select:focus-visible{outline:3px solid #e8a653}
  @media(max-width:740px){main,.wrap{padding:18px 14px}section{display:block}nav{gap:4px}button{padding:8px 1px;font-size:11px;text-align:center}button strong{font-size:17px}h1{font-size:26px}.top{font-size:13px;gap:5px}.top time{letter-spacing:0}.bar{gap:5px}.bar strong{font-size:15px}select{padding:5px}article,.panel{padding:15px}.eyebrow{font-size:13px}.sub{font-size:14px}}
  </style></head><body><header><div class="wrap"><div class="top">Lightfold <span class="pill">${r.source === 'preview' ? '本机演练' : '正式记录'}</span><time>${r.days ? days[0].day + ' — ' : ''}${r.end}</time></div><h1>${title}</h1><div class="sub">${r.stats.games} 款游戏　${r.days ? '按日回看归档，数字表示各岗位待查组数' : '按游戏、渠道和岗位合并相关事项'}</div></div></header>
  <main>${info.length ? '<div class="notice">' + info.map(esc).join('<br>') + '</div>' : ''}
  ${setup}
  ${r.days ? '<nav aria-label="统计日">' + days.map((d) => '<button><span>' + d.day.slice(5).replace('-', '/') + '</span><strong>' + (d.routes ? d.groups.length : '—') + '</strong><i style="width:' + Math.round((d.groups.length / peak) * 100) + '%"></i></button>').join('') + '</nav>' : ''}
  <div class="bar"><strong><span id="date"></span>　有日报 <span id="reported"></span></strong>
  <select id="role" aria-label="岗位">${Object.entries({ all: '全岗位', ...roles })
    .filter(([k]) => r.role === 'all' || r.role === k)
    .map(([k, v]) => '<option value="' + k + '">' + v + '</option>')
    .join('')}</select></div>
  ${days.map(pane).join('')}
  ${trailing.length ? '<h2>截至 ' + r.end + ' 的交接</h2><div class="panel">' + trailing.join('<br>') + '</div>' : ''}
  <footer>北京时间 · 缺报不计作零。广告回收不代表利润。意见供复核，不自动调整投放、发布或结案。数据仅保存在本机。</footer>
  </main><script>${script}</script></body></html>`
}
