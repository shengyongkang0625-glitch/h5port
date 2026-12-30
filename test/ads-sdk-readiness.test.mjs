import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sdkReadiness } from '../lib/ads-sdk.mjs'

// Static inputs only. Never evaluate the source or request an advertisement.
const scan = (js) => sdkReadiness([['main.js', js]])

test('文档中的 SDK 回调只作为静态提示，不会产生验奖结果', () => {
  const doc = readFileSync(new URL('../docs/rewards.md', import.meta.url), 'utf8')
  const js = doc.split('~~~js\n')[1].split('\n~~~')[0]
  const result = scan(js)
  assert.equal(result.source, 'static')
  assert.equal(result.callbackDetected, true)
  assert.equal(result.partial, false)
  assert.equal(result.autoVerification, 'unsupported')
  assert.equal(result.verified, undefined)
  assert.doesNotMatch(JSON.stringify(result), /round|button|receipt/)
})

test('识别多段内联脚本中的回调，并区分旧播放接口', () => {
  const html = '<script>const hp = window.Lightfold</script><script>hp?.reward("item", key, commit)</script>'
  assert.equal(sdkReadiness([['index.html', html]]).callbackDetected, true)
  const legacy = scan('globalThis.Lightfold.rewarded()')
  assert.equal(legacy.playbackDetected, true)
  assert.equal(legacy.callbackDetected, false)
  assert.match(legacy.message, /播放调用/)
})

test('忽略注释、字符串、无回调调用和同名的其他对象', () => {
  const result = scan([
    '// Lightfold.reward("item", key, grant)',
    'const text = "window.Lightfold.rewarded()"',
    'const hp = window.Lightfold',
    'hp.reward("item", key)',
    'function unrelated(hp) { hp.reward("item", key, grant) }',
  ].join('\n'))
  assert.equal(result.callbackDetected, false)
  assert.equal(result.playbackDetected, false)
  assert.equal(result.partial, false)
  assert.equal(result.autoVerification, null)
})

test('解析失败保留不确定性，不回显脚本', () => {
  const result = scan('Lightfold.reward(privateValue, ')
  assert.equal(result.partial, true)
  assert.equal(result.callbackDetected, false)
  assert.doesNotMatch(JSON.stringify(result), /privateValue/)
})
