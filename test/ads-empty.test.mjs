import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PNG } from 'pngjs'
import { rewardPage } from '../lib/ads-evidence.mjs'
import { adsText } from '../lib/ads.mjs'

// Presentation fixtures only. No browser, account or reward ledger.
function render(t, items, opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-ads-empty-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = path.join(root, 'result')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(root, 'step.png'), PNG.sync.write(new PNG({ width: 1, height: 1 })))
  const report = {
    action: 'verify', game: '试玩', root, screens: 1, items, skipped: [], rows: 0, label: '',
    passed: items.filter((x) => x.ok).map((x) => x.channel), requested: items.length,
    comparison: 'result/verification.html', manifest: 'result/verification.json', ...opts,
  }
  Object.assign(report, rewardPage({ root }, dir, report))
  const html = fs.readFileSync(path.join(dir, 'verification.html'), 'utf8')
  const text = adsText(report)
  assert.ok(text.includes(report.next) && html.includes(report.next))
  assert.match(report.next, / --root /)
  assert.doesNotMatch(text + html, /ads income/)
  return { ...report, html, text }
}

const failed = (channel) => ({ channel, ok: false, reason: '未能确认原控件消费。' })
const passed = (shots) => ({
  channel: 'wechat', ok: true, proof: { previous: 0, credited: 1, final: 0 },
  branches: [{ ad: 'reward', grants: 1, callbacks: 2, ...shots }],
})
const shots = { claimBefore: 'step.png', claimAfter: 'step.png', shot: 'step.png' }

test('零通过给出小游戏进局排查方法，没有截图时不引导看图', (t) => {
  const r = render(t, ['taptap', 'wechat', 'toutiao'].map(failed))
  assert.match(r.next, /^lightfold earn scan --to wechat,toutiao /)
  assert.equal(r.imageCount, 0)
  for (const output of [r.text, r.html]) {
    assert.match(output, /未能确认原控件消费/)
    assert.match(output, /--before/)
    assert.doesNotMatch(output, /点图|查看前后|<img|--apply/)
  }
})

test('单独查网页、无法探测或已绑定时不引导重新扫描小游戏', (t) => {
  assert.match(render(t, [failed('taptap')]).next, /check --verify --to taptap /)
  assert.match(render(t, [failed('toutiao')], { screens: 0 }).next, /check --verify --to toutiao /)
  assert.match(render(t, [failed('wechat')], { existing: true }).next, /ads audit --to wechat /)
})

test('部分通过只跟进通过的渠道，已绑定则核对广告条件', (t) => {
  const items = [failed('taptap'), passed(shots)]
  const r = render(t, items)
  assert.match(r.next, /ads verify --apply --to wechat /)
  assert.match(r.html, /仅跟进已通过的渠道/)
  assert.match(r.text, /未能确认原控件消费/)
  assert.equal(r.imageCount, 3)
  assert.equal(r.html.match(/<img /g).length, 3)
  assert.match(render(t, items, { applied: true }).next, /ads status --online --to wechat /)
})

test('通过但截图缺失时说明缺项，不提示直接写入规则', (t) => {
  const none = render(t, [passed({})])
  assert.match(none.html, /没有验奖截图/)
  assert.doesNotMatch(none.text + none.html, /--apply|点图|查看前后/)
  const partial = render(t, [passed({ ...shots, shot: 'missing.png' })])
  assert.match(partial.text, /截图不全/)
  assert.equal(partial.imageCount, 2)
  assert.doesNotMatch(partial.html, /--apply|missing.png/)
})
