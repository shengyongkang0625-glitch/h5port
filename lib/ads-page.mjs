import { channels } from './core.mjs'
const h = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const yuan = (n) => (Number.isSafeInteger(n) ? '¥' + (n / 100).toFixed(2) : '待报')
const cell = (...args) => '<tr>' + args.map((v) => '<td>' + h(v) + '</td>').join('') + '</tr>'
const table = (titles, rows) =>
  '<div class="scroll"><table><thead><tr>' +
  titles.map((t) => '<th>' + h(t) + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows +
  '</tbody></table></div>'
const name = (c) => channels[c].label
function funnel(label, f) {
  return cell(
    label,
    ...['requests', 'shows', 'rewards', 'grants', 'skips', 'errors', 'invalidAttempts'].map(
      (k) => f?.[k] ?? '—',
    ),
  )
}
export function incomePage(report) {
  const r = report,
    live = r.items.filter((i) => i.daily)
  const t = ['平台', '请求', '展示', '完播', '发奖', '跳过', '异常', '记录不完整']
  const readings = r.reads.map((i) => '<li>' + h(name(i.channel)) + '　' + h(i.message) + '</li>').join('')
  const simulated = r.simulations.map((i) => funnel(name(i.channel), i)).join('')
  const past = live
    .filter((i) => i.preview.funnel)
    .map((i) => funnel(i.label, i.preview.funnel))
    .join('')
  const history = r.history
    ?.map(
      (i) =>
        '<li>' +
        h(name(i.channel)) +
        '　使用此前核验的官方快照，采集于 ' +
        h(new Date(i.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })) +
        '（北京时间）。本次未重新获取，未写入账本。</li>',
    )
    .join('')
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><title>${h(r.game)} · 广告收益</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f4f6f7;color:#122f38;font:15px/1.6 system-ui,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums}main{max-width:1100px;margin:auto;padding:34px 24px 50px}header{padding:22px 0;border-top:4px solid #117865}b{color:#087665;letter-spacing:.09em}h1{font-size:clamp(26px,4vw,38px);margin:7px 0;overflow-wrap:anywhere}h2{font-size:18px;margin:24px 0 10px}p,small{color:#506574;margin:5px 0}small{display:block;font-size:14px}section{border-radius:12px;background:white;padding:17px 22px 22px;border:1px solid #d9e1e3;margin-bottom:18px}section h2:first-child{margin-top:0}.scroll{overflow:auto}table{width:100%;white-space:nowrap;border-collapse:collapse;text-align:right}th,td{padding:12px 10px;border-bottom:1px solid #e8eeef}th{font-weight:500;color:#426269;font-size:13px;background:#f3f8f7}td:first-child,th:first-child{text-align:left}td:first-child{font-weight:600}td{color:#1c4351}ul{padding-left:20px;margin-top:14px;overflow-wrap:anywhere}li{margin-bottom:6px}.test{border-left:4px solid #db9b30}footer{font-size:13px;color:#576877} @media(max-width:640px){main{padding:16px 10px}section{padding:14px 11px}td,th{padding:10px 8px}}</style>
<main><header><b>Lightfold　/　广告收益</b><h1>${h(r.game)}</h1><p>${h(r.start)} 至 ${h(r.end)}　·　${r.days} 天　·　人民币</p></header>
<section><h2>渠道日报与到账</h2>${live.length ? table(['平台', '已报天数', '计费展示', '区间收入', 'eCPM', '关联整账应收', '关联整账到账'], live.map((i) => cell(i.label, i.daily.coverage.complete + '/' + r.days, i.daily.impressions ?? '待报', yuan(i.daily.revenueFen), i.daily.ecpm == null ? '—' : '¥' + i.daily.ecpm.toFixed(2), yuan(i.settlement?.expectedFen), yuan(i.settlement?.paidFen))).join('')) : '<p>所选渠道未接入激励收入。</p>'}
<p>缺少日报时不补零。计费展示为零时不计算 eCPM。广告收入不代表款项到账。</p>
${live.map((i) => (i.daily.revenueFen == null && i.daily.reported ? '<small>' + h(i.label) + '　已报小计 ' + yuan(i.daily.reported.revenueFen) + '，仅计完整日报。</small>' : '')).join('')}
${readings || history ? '<ul>' + readings + history + '</ul>' : ''}</section>
<section><h2>线上广告事件</h2>${live.some((i) => i.live.funnel) ? table(t, live.map((i) => funnel(i.label, i.live.funnel)).join('')) : '<p>当前区间没有线上事件记录，无法核对发奖链路。</p>'}
${live
  .map((i) =>
    i.gaps
      .filter((g) => g.stage === 'events' && g.code !== 'NO_MATCHED_GRANT')
      .map((g) => '<p>' + h(i.label) + '　' + h(g.message) + '</p>')
      .join(''),
  )
  .join('')}</section>
<section class="test"><h2>模拟验奖 · 不计收入</h2>${past ? '<p>所选区间</p>' + table(t, past) : ''}${simulated && r.end !== r.today ? '<p>今天 ' + h(r.today) + ' · 与上方区间分开</p>' + table(t, simulated) : ''}${!past && !simulated ? '<p>暂无模拟验奖记录。</p>' : ''}<small>同一工程重复试玩会累计事件。模拟完播、跳过和异常用于排查奖励逻辑。</small></section>
<footer>${h(r.note)}　${r.items.some((i) => !i.daily) ? 'B 站 Toy 未接入激励广告。' : ''}</footer></main></html>`
}
