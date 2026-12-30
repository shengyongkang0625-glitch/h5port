import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { archive, hash } from '../lib/core.mjs'
import { launchLocalChrome } from '../lib/easy-verify.mjs'
import { miniRoute, playMini } from '../lib/play-mini.mjs'

const view = { width: 320, height: 568, startup: 100 }
test('小游戏路线只接受显式动作和受支持的断言', () => {
  const steps = [{ hold: [20, 30] }, { drag: [[40, 50], [60, 70]] }, { lifecycle: 'show' }]
  assert.deepEqual(miniRoute({ ...view, steps }).steps, steps)
  for (const route of [{ steps: [{ claim: true }] }, { steps: [{ follow: 'target' }] }, { state: {} }])
    assert.throws(() => miniRoute({ ...view, ...route }))
  assert.throws(() => miniRoute({ ...view, taps: [[320, 40]] }))
})

test('按外部路线点按，再逐项检查文字、存档和本地广告回调', {
  skip: process.env.LIGHTFOLD_TEST_CHROME !== '1',
}, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-mini-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const browser = await launchLocalChrome()
  t.after(() => browser.close())
  const code = `
    const ctx = tt.createCanvas().getContext('2d')
    ctx.fillRect(0, 0, 20, 20)
    tt.onTouchStart(({ touches: [point] }) => {
      if (point.x !== 100 || point.y !== 120) return
      const ad = tt.createRewardedVideoAd()
      ad.onClose(({ isEnded }) => {
        if (!isEnded) return
        tt.setStorageSync('result', { done: true })
        ctx.fillText('ok', 100, 120)
      })
      ad.show()
    })
  `
  const zip = archive(new Map([['game.js', Buffer.from(code)]]))
  const build = { dir: root, zip, info: { sha256: hash(zip) } }
  const p = { root, browser, targets: ['toutiao'], fixedBuild: new Map([['toutiao', build]]) }
  const route = {
    ...view, ad: 'reward', taps: [[100, 120, 150]],
    save: { key: 'result', field: 'done', equals: true },
    expect: { canvasText: 'ok', finalText: 'ok', ad: 'reward' },
  }
  fs.writeFileSync(path.join(root, 'route.json'), JSON.stringify(route))
  const [item] = (await playMini(p, null, 'route.json')).items
  assert.equal(item.status, 'passed', item.error)
  assert.equal(item.inputs, 2)
  assert.deepEqual(item.ads, ['reward'])
  assert.equal(item.saveMatched, true)
  const [wrong] = (await playMini(p, null, { ...route, taps: [[10, 10, 100]] })).items
  assert.equal(wrong.status, 'failed')
  assert.equal(wrong.saveMatched, false)
})
