import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../runtime/mini-layout.js', import.meta.url), 'utf8')
const layout = runInNewContext(source + '\n;module.exports', { module: {} })

test('表格按钮按单元格文字对齐方式排列，点按区域跟随按钮', () => {
  const body = '<table><tr><td><button id="a">A</button><button id="b">B</button></td></tr></table>'
  const css = 'td{padding:0 8px}button{width:40px;height:32px}'
  for (const [align, x] of [['right', 152], ['left', 8]]) {
    const tree = layout(
      { window: { addEventListener() {} }, document: {}, events() {}, HTMLElement: class {} }, {},
      { dom: true, body, css: css + 'table{text-align:' + align + '}' },
      { measureText: (text) => ({ width: text.length * 8 }) },
      { width: 240, height: 120 }, () => {},
    )
    assert.equal(tree.body.querySelector('#a').getBoundingClientRect().left, x)
    assert.equal(tree.hit(x + 20, 16).id, 'a')
    assert.equal(tree.hit(x + 60, 16).id, 'b')
    assert.notEqual(tree.hit(120, 16).tag, 'button')
  }
})
