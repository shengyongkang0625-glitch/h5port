import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sensitiveSource } from '../lib/listing.mjs'

test('输入控件的类型比较只赋值布尔量，兼容压缩代码与严格相等', () => {
  for (const source of [
    'function apply(t){this.style().password="password"==t,this.type=t}',
    "field.password = 'password' === input.type",
    'field.asPassword = "password" === t',
    'a.password="password"==t,b.password="password"===t',
  ]) assert.equal(sensitiveSource('widget.min.js', source), false, source)
})

test('比较表达式不豁免同文件凭据、字面赋值、文本或语法不明的代码', () => {
  const comparison = 'field.password="password"==kind;'
  for (const source of [
    'account.password = "password"',
    "account.password = 'hidden-value'",
    'account.password = unquotedValue',
    'account.password = "hidden-value" == t',
    'const password = "hidden-value"',
    'const config = {access_token: "hidden-value"}',
    'const url = "https://user:hidden-value@example.test/"',
    'const key = "-----BEGIN PRIVATE KEY-----"',
    'const auth = "Bearer hidden-value-abcdefgh"',
    'const text = \'field.password="password"==kind\'',
    '/* field.password="password"==kind */',
  ]) assert.equal(sensitiveSource('widget.min.js', comparison + source), true, source)
  assert.equal(sensitiveSource('widget.js', comparison + 'if ('), true)
  assert.equal(sensitiveSource('config.txt', comparison), true)
  assert.equal(sensitiveSource('config.json', '{"password":"password"}'), true)
})

test('交接包草案清楚区分 ZIP 成功和资料未齐', async () => {
  const { listingText } = await import('../lib/listing.mjs')
  const result = {packaged:1, items:[{channel:'taptap',label:'TapTap',package:{},status:'draft',issues:['资质'],warnings:[]}]}
  assert.match(listingText(result), /已出包 1\/1.*资料齐备 0\/1.*待补草案 1/)
  assert.match(listingText(result), /资质/)
  assert.match(listingText({...result,output:process.cwd()}), /taptap[/\\]NEXT.txt/)
})
