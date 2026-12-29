import { channels } from './core.mjs'
const e = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const number = (n) => (Number.isFinite(n) ? Number(n.toFixed(3)) : '—')
function shot(file, name) {
  if (!file || !/^[a-z0-9_./-]+\.png$/i.test(file) || file.includes('..')) return ''
  return `<a href="${e(file)}"><img loading="lazy" src="${e(file)}" alt="${e(name)}"><span>${e(name)}</span></a>`
}
export function exploreView(d) {
  const t = d.selected
  const paid = t?.branches.filter((x) => x.ad === 'reward') || []
  const caption = { shop: '商店补差', item: '道具耗尽', revive: '原局复活' }[t?.type] || '暂不接入'
  const paths = t ? [...t.route, '模拟完播', t.target, t.confirm].filter(Boolean) : []
  const results = paid
    .map((r) => {
      const proof = t.proofs.find((p) => p.channel === r.channel)
      const branch = t.branches.filter((x) => x.channel === r.channel)
      const persisted = {
        'no-store': '没有读到可复查的本地存档',
        'not-confirmed': '重开未能确认同一权益',
        'visible-again': '重开后仍可见同一权益',
        unavailable: '重开复验失败',
      }[proof.persistence]
      const ui = {
        updated: '已观察到余额刷新',
        stale: '界面仍显示原余额，请核对刷新逻辑',
        ambiguous: '多处余额含义不清',
        'not-observed': '未读到独立余额标签',
      }[proof.balanceUI]
      const description =
        proof.effect?.join(' · ') ||
        (t.type === 'revive'
          ? '结算已退出，恢复 ' +
            proof.framesAfter +
            ' 帧' +
            (proof.recovery ? '，已过 ' + (proof.recovery === 'scene' ? '3' : '1.1') + ' 秒保护期' : '')
          : '原道具次数已扣减，未核实独立效果')
      return `<article><h3>${e(channels[r.channel].label)}</h3><div class="n">${[proof.previous, proof.credited, proof.balanceAtPurchase ?? proof.final].map(number).join(' → ')}</div><strong>${e(description)}</strong><p>${e([ui, persisted].filter(Boolean).join(' · '))}</p><div class="shots">${shot(r.claimBefore, '领取前')}${shot(r.claimAfter, '完播后')}${shot(r.shot, t.type === 'revive' ? '恢复运行' : '操作后')}${shot(r.reopen, '带存档重开')}</div>
     <details><summary>跳过、报错和重复回调</summary>
      ${branch.map((b) => `<p>${{ reward: '模拟完播', skip: '中途退出', error: '广告异常' }[b.ad]}　回调 ${e(b.callbacks)} 次　发奖 ${e(b.grants)} 次</p>`).join('')}
      <div class="shots">${branch
        .filter((b) => b.ad !== 'reward')
        .map((b) => shot(b.shot, b.ad === 'skip' ? '跳过后' : '报错后'))
        .join('')}</div>
      <p>验奖副本 SHA-256</p><code>${e(r.sha256)}</code></details></article>`
    })
    .join('')
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(d.game)} · Lightfold</title>
 <style>*{box-sizing:border-box}body{margin:auto;max-width:1140px;padding:4vw 3vw;background:#f2f4f3;color:#162f35;font:16px/1.65 system-ui,sans-serif}header,article{border-radius:18px;padding:clamp(18px,3vw,35px);overflow-wrap:anywhere;min-width:0}header{background:#103438;color:#f2fff9;border-top:5px solid #68e4b1}article{background:white}header b,header a{color:#8ef8c8}h1{font-size:clamp(26px,4vw,44px);line-height:1.25;margin:12px 0}h2{margin:32px 0 12px}h3{margin:0}.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,406px),1fr));gap:14px}.n{font-size:30px;font-weight:700;color:#006555;margin:.4em 0}article p{color:#526668}a{color:#066251;text-underline-offset:4px}summary{cursor:pointer;font-weight:600;margin-top:16px}.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:10px}.shots a{font-size:14px}.shots img{display:block;width:100%;height:215px;object-fit:contain;background:#102b32;border-radius:8px}code{font-size:12px;overflow-wrap:anywhere}footer{margin:22px 0;color:#53676d}</style>
 <header><b>Lightfold　/　自主探索　 ·　本机模拟</b><h1>${e(d.game)}</h1>${e(caption)}　·　${e(d.engine || '未识别')}　·　${d.screens.length} 个画面<p>${e(t?.reason || d.reason || d.releaseError)}</p>${d.viewport?.warning ? `<p>${e(d.viewport.warning)}</p>` : ''}${paths.length ? `<p>${paths.map(e).join('　→　')}</p>` : ''}
 <a href="explore.json">完整证据</a>　${d.events ? '<a href="preview.html">预览大盘</a>' : ''}　${t ? `<a href="${e(t.files)}/result.json">发奖记录</a>` : ''}</header>
 ${
   t
     ? `<h2>模拟奖励与原游戏操作</h2><p>数值依次为领取前、领取后、扣款瞬间或操作后。点击截图查看原图。</p><div class="pair">${results}</div>
 <p>模拟订单核验${d.order?.ok ? '通过' : '未通过'}。独立完播凭证由本地测试生成。${t.dock.score ? '点位附近有原界面内容，需人工复核遮挡。' : ''}</p>`
     : ''
 }
 <h2>探索路线</h2><article><div class="shots">${d.screens.map((s) => shot(s.shot, s.via.join(' → ') || '启动')).join('')}</div>${d.attempts
   .filter((a) => !a.ok)
   .map((a) => `<p>未采纳　${e(a.error)}</p>`)
   .join('')}</article>
 ${
   d.runtime
     ? `<h2>关闭广告的交付包实跑</h2>
 <p>${e(d.runtime.goal?.join(' → ') || '从启动页开始')}　·　${e(d.runtime.error || '只核对本机绘制与已记录动作，未覆盖完整对局。')}</p>
 <div class="pair">${d.runtime.items
   .map(
     (c) => `<article><h3>${e(channels[c.channel].label)} · ${c.ok ? '模拟运行正常' : '未通过'}</h3>
 <b>${e(c.play?.goal || '检查触控路线与末帧')}</b>
 <p>${e(c.error || c.play?.error || c.play?.outcome || c.labels?.slice(0, 5).join(' · '))}</p>
 <p>${c.play ? (c.play.ok ? '玩法反馈已确认' : '未确认玩法效果') : ''}　${c.match ? '交付 ZIP 摘要一致' : '包摘要异常'}</p>
 <div class="shots">${shot(c.play?.before, '操作前')}${shot(c.play?.middle, '中间画面')}${shot(c.play?.contact, '触及目标')}${shot(c.shot, '末帧')}</div></article>`,
   )
   .join('')}</div>`
     : ''
 }
 <h2>交付包与发行条件</h2><p>${d.packaged ? '交付包已关闭广告，验奖使用单独的模拟副本。' : '未完成双端交付，请先解决下列阻断。'}未上传、提审、投放或确认收入。</p>
 <div class="pair">${(d.delivery || [])
   .map(
     (
       c,
     ) => `<article><h3>${e(channels[c.channel].label)}</h3><p>${c.match && c.checked ? '收包、检查和计划的摘要一致' : '交付未通过'}　·　${e(c.level || '预检未完成')}</p>
 ${c.file ? `<a href="${e(c.file)}">本机交付包</a><p><code>${e(c.sha256)}</code></p>` : ''}<p>${e(c.error || c.issues?.join(' · ') || c.plan)}</p></article>`,
   )
   .join('')}</div>
 <footer>${e(d.releaseError || '请核对横竖屏、按钮位置、存档、平台账号、广告位和真机记录。')}</footer></html>`
}
