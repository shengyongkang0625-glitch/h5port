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

function page(width, body, css) {
  return layout(
    { window: { addEventListener() {} }, document: {}, events() {}, HTMLElement: class {} },
    { createCanvas: () => ({}) }, { dom: true, body, css },
    { measureText: (text) => ({ width: text.length * 8 }) }, { width, height: 800 }, () => {},
  )
}

test('min() resolves sums and differences before applying the upper bound', () => {
  for (const [viewport, expr, width] of [
    [390, '100% - 36px', 354], [768, '100% - 36px', 400],
    [360, '50% + 16px', 196], [390, 'calc(100% - 36px)', 354],
  ]) {
    const tree = page(viewport, '<main><button>Play</button></main>',
      'body{display:grid;place-items:center}main{width:min(' + expr + ',400px)}')
    const rect = tree.body.querySelector('main').getBoundingClientRect()
    assert.equal(rect.width, width)
    assert.equal(rect.left, (viewport - width) / 2)
  }
})

test('CSS width alone preserves the main canvas ratio and keeps following controls reachable', () => {
  const body = '<main><canvas width="600" height="800"></canvas><button>Play</button></main>'
  const tree = page(400, body, 'body{display:grid;place-content:center}main{width:300px}canvas{width:100%}button{height:40px}')
  const canvas = tree.body.querySelector('canvas').getBoundingClientRect()
  const button = tree.body.querySelector('button').getBoundingClientRect()
  assert.equal(canvas.height, 400)
  assert.equal(canvas.left, 50)
  assert.ok(button.top >= canvas.bottom && button.bottom <= 800)
  assert.equal(tree.hit(button.left + 5, button.top + 5).tag, 'button')
  for (const [style, expected] of [['',800], ['width:100%;height:90px',90],
    ['width:100%;aspect-ratio:2/1',200], ['width:100%;max-width:150px',200]]) {
    const t = page(400, '<canvas width="600" height="800"></canvas>', 'canvas{' + style + '}')
    assert.equal(t.body.querySelector('canvas').getBoundingClientRect().height, expected, style)
  }
})
