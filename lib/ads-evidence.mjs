import fs from 'node:fs'
import path from 'node:path'
import { local, channels, atomic, assert } from './core.mjs'
import { rootFlag } from './easy.mjs'
const h = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
function guidance(p, report, imageCount) {
  const { passed, requested, applied, existing, screens } = report
  const targets = report.items.map((item) => item.channel)
  const command = (action, to) => 'lightfold ' + action + ' --to ' + to.join(',') + rootFlag(p.root)
  if (!passed.length) {
    const mini = targets.filter((c) => c === 'wechat' || c === 'toutiao')
    if (existing)
      return {
        advice: '本次没有通过验奖的渠道。请按原绑定路线复验，另用 audit 核对本版记录。',
        next: command('ads audit', targets),
      }
    if (screens && mini.length)
      return {
        advice: '本次没有验奖截图。若停在菜单，用 ' + command('earn scan', mini) +
          ' --before "按钮文字" 复查局内画面。此参数仅用于探索。无可验证的权益时保留免费玩法。',
        next: command('earn scan', mini),
      }
    return {
      advice: '本次没有验奖截图。请先核对启动画面及上面的原因。' +
        (mini.length ? '' : 'TapTap 仅支持能追踪用尽、补充及消费的网页道具，其他玩法请保留免费入口。'),
      next: command('check --verify', targets),
    }
  }
  const partial = passed.length < requested ? '仅跟进已通过的渠道，未通过的渠道保留免费玩法。' : ''
  const complete = imageCount === passed.length * 3
  const review = complete ? '请核对截图中的发放和使用效果。' :
    imageCount ? '验奖截图不全，请复查游戏内实际效果。' : '本次没有验奖截图，请复查游戏内实际效果。'
  const action = applied || existing ? 'ads status --online' : complete ? 'ads verify --apply' : 'ads verify'
  return { advice: partial + review, next: command(action, passed) }
}

export function rewardPage(p, dir, report) {
  let imageCount = 0
  const sections = report.items
    .map((item) => {
      const { channel: c, proof: s } = item
      const head = '<h2>' + h(channels[c].label) + '</h2>'
      if (!item.ok) return head + '<p>' + h(item.reason) + '</p>'
      const reward = item.branches.find((b) => b.ad === 'reward')
      const values = [s.previous, s.credited, s.balanceAtPurchase ?? s.final]
        .map((v) => (Number.isFinite(v) ? Number(v.toFixed(3)) : '—'))
        .join(' → ')
      const detail = [
        s.effectNote,
        ...(s.effects || []),
        s.framesAfter ? '原局继续 ' + s.framesAfter + ' 帧' : '',
        s.persistence === 'no-store' ? '未证明重启后保留。' : '',
      ]
        .filter(Boolean)
        .join('　')
      const steps = [
        ['claimBefore', '领取前'],
        ['claimAfter', '模拟完播后'],
        ['shot', s.framesAfter ? '继续游戏' : '使用后'],
      ]
      const imgs = steps
        .map(([k, title]) => {
          if (!reward[k]) return ''
          const file = local(p.root, reward[k]),
            name = c + '-' + k + '.png'
          const stat = fs.lstatSync(file, { throwIfNoEntry: false })
          if (!stat) return ''
          assert(stat.isFile() && stat.size < 32 * 1024 ** 2 && file.endsWith('.png'), '验奖截图文件异常')
          fs.copyFileSync(file, path.join(dir, name), fs.constants.COPYFILE_EXCL)
          imageCount++
          return (
            '<figure><figcaption>' +
            title +
            '</figcaption><a href="' +
            name +
            '"><img src="' +
            name +
            '" alt="' +
            title +
            '"></a></figure>'
          )
        })
        .join('')
      return (
        head +
        '<strong>' +
        h(values) +
        '</strong><p>' +
        h(detail) +
        '</p><div>' +
        imgs +
        '</div><p>跳过和广告失败各发放 0 次，完播回调 ' +
        h(reward.callbacks) +
        ' 次，发放 ' +
        h(reward.grants) +
        ' 次。</p>'
      )
    })
    .join('')
  const { advice, next } = guidance(p, report, imageCount)
  const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src 'self';style-src 'unsafe-inline'">
 <title>${h(report.game)} · 玩法验奖</title><style>body{margin:30px auto;max-width:1060px;padding:0 20px;color:#1e3640;background:#f3f6f7;font:16px/1.6 system-ui,sans-serif;overflow-wrap:anywhere}h1{line-height:1.3;margin:8px 0}h2{border-top:1px solid #c2cfd4;padding-top:22px;margin:32px 0 4px}strong,small{color:#006759;font-weight:650}strong{font-size:21px}p,figcaption{color:#49626a}div{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}figure{margin:0}img{width:100%;border:1px solid #dce2e4;border-radius:8px}figcaption{font-size:14px;margin-bottom:6px}@media(max-width:670px){div{grid-template-columns:1fr}h1{font-size:24px}}</style>
 <small>Lightfold　/　本机模拟验奖　/　${h(report.version)}</small><h1>${h(report.game)}　${h(report.label)}</h1>
 <p>通过 ${report.passed.length} / ${report.requested} 个待验渠道。${imageCount ? '点图查看原尺寸。' : ''}</p><p>${h(report.note)}模拟结果不计收入。</p>
 ${sections}${report.skipped.length ? '<p>B 站 Toy 不接入激励广告。</p>' : ''}
 <h2>下一步</h2><p>${h(advice)}</p><code>${h(next)}</code></html>`
  atomic(path.join(dir, 'verification.html'), page)
  return { imageCount, advice, next }
}
