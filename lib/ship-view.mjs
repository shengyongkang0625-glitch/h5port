import { channels } from './catalog.mjs'
const esc = (x) =>
  String(x ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export function renderShip(r) {
  const n = r.tests.filter((t) => t.play?.claim?.granted).length
  const profiles = r.previous ? ['returning', 'new'] : ['new']
  const li = (x) => '<li>' + esc(x) + '</li>'
  function replay(c, player) {
    const tests = r.tests.filter((t) => t.channel === c && t.player === player)
    const off = tests.find((t) => t.ad === 'off').play,
      t = tests.find((t) => t.ad === 'reward')
    const dir = 'replay/' + (r.previous && player === 'new' ? 'fresh/' : '') + c + '/'
    const a = t?.play.claim,
      u = t?.play.usage
    const shot = ([name, label]) =>
      '<figure><a href="' +
      dir +
      name +
      '.png"><img loading="lazy" src="' +
      dir +
      name +
      '.png" alt="' +
      label +
      '"></a><figcaption>' +
      label +
      '</figcaption></figure>'
    return (
      `<details><summary>` +
      (player === 'new' ? '首次进入' : '从 ' + esc(r.previous) + ' 恢复') +
      '　' +
      tests.length +
      ' 条路线通过</summary>' +
      '<p>无广告结算存档　' +
      esc(JSON.stringify(off.initial)) +
      ' → ' +
      esc(JSON.stringify(off.saved)) +
      '</p>' +
      (t
        ? '<p>模拟完播　' +
          esc(a.field) +
          ' ' +
          a.before +
          ' → ' +
          a.after +
          '，2 次回调，1 次入账。使用 ' +
          u.spent +
          ' 后 ' +
          esc(u.field) +
          ' ' +
          u.before +
          ' → ' +
          u.after +
          '。' +
          (c === 'game4399' ? '未完播统一记为 ad_error，无法区分跳过与故障。' : '跳过和失败均未发奖。') +
          '</p>'
        : '<p>只验无广告主流程。</p>') +
      '<div class="shots">' +
      [
        ['off/start', '首次画面'],
        ['off/end', '无广告结算'],
        ...(t
          ? [
              ['reward/offer', '自愿入口'],
              ['reward/grant', '模拟到账'],
              ['reward/end', '使用之后'],
            ]
          : []),
      ]
        .map(shot)
        .join('') +
      '</div></details>'
    )
  }
  return (
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Lightfold · ` +
    esc(r.name) +
    ' ' +
    esc(r.version) +
    `</title>
 <style>*{box-sizing:border-box}body{background:#f4f5f1;color:#20382e;font:15px/1.68 system-ui,sans-serif;margin:0}main{margin:auto;max-width:1030px;padding:28px 4vw}header,article{padding:24px;border-radius:20px;background:white;margin:15px 0}header{color:#e9fff1;background:#113b35}header a{color:#b1f8cd}h1,h2,p{margin:5px 0 12px}small,.muted{color:#557269}a,summary{color:#066c5c;font-weight:600;cursor:pointer}summary{padding:10px 0;border-top:1px solid #e2eee6}.shots{display:flex;gap:8px;overflow:auto}figure{margin:0;text-align:center;flex:0 0 18.8%;min-width:130px}img{width:100%;border-radius:10px}p,li{overflow-wrap:anywhere}ul{padding-left:18px}small{display:block;overflow-wrap:anywhere}</style>
 <main><header>Lightfold / 本地版本交付　·　` +
    esc(r.engine) +
    `<h1>` +
    esc(r.name) +
    '　' +
    esc(r.version) +
    `</h1><p>6 个无广告交付包　·　` +
    r.tests.length +
    ' 条触屏路线　·　' +
    n +
    ` 次模拟发奖</p>沙盒回执与交付包摘要一致。已通过本机检查，尚未上传或送审。广告测试使用隔离副本，未产生真实收入。<p><a href="preview.html">查看模拟大盘</a>　　 <a href="report.json">验收明细 JSON</a></p></header>` +
    r.channels
      .map((row) => {
        const c = row.channel,
          b = row.check
        return (
          '<article><h2>' +
          esc(channels[c].label) +
          '　<a href="' +
          c +
          '.zip">下载 ZIP ↗</a></h2><p>' +
          esc(row.ops.announcement || '无活动公告') +
          '　积分 ×' +
          esc(row.ops.multiplier) +
          '　·　' +
          (row.bytes / 1024).toFixed(1) +
          ' KiB</p>' +
          '<p class="muted">官方工具　' +
          (b ? esc([b.status, b.level, b.detail || b.error].filter(Boolean).join(' · ')) : '未请求') +
          '</p>' +
          profiles.map((player) => replay(c, player)).join('') +
          '<details><summary>渠道待办　' +
          esc({ draft: '资料草稿', 'local-checked': '资料已本地检查' }[row.listing.status]) +
          ' · ' +
          esc(
            { blocked: '发行受阻', planned: '已生成计划', handoff: '需人工交接' }[row.plan.status] ||
              row.plan.status,
          ) +
          '</summary><ul>' +
          [
            ...(b?.findings || []),
            ...(row.monetization?.issues || []),
            ...(row.plan.issues || []),
            ...(row.listing.issues || []),
            ...(row.warnings || []),
          ]
            .map(li)
            .join('') +
          '</ul><small>SHA-256　' +
          esc(row.sha256) +
          '</small></details></article>'
        )
      })
      .join('') +
    '</main></html>'
  )
}
