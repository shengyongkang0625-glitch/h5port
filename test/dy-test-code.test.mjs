import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PNG } from 'pngjs'
import { testCode } from '../lib/dy-test-code.mjs'

test('开发版测试码在本地生成，拒绝外站、非 HTTPS 和异常字符', () => {
  const url = 'https://t.zijieimg.com/sample123'
  const png = PNG.sync.read(testCode(url))
  assert.ok(png.width > 200 && png.width === png.height)
  assert.equal(png.data[0], 255)
  assert.ok(png.data.includes(0))
  for (const invalid of ['http://t.zijieimg.com/test','https://t.zijieimg.com.outside.test/u', url + ' 测试', url + 'x'.repeat(2048)]) {
    assert.throws(() => testCode(invalid), /未识别/)
  }
})
