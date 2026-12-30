import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { iconPath } from '../lib/mini-dom.mjs'

const source = readFileSync(new URL('../runtime/mini-layout.js', import.meta.url), 'utf8')
const layout = runInNewContext(source + '\n;module.exports', { module: {}, iconPath })

// Record actual paints as well as boxes. A label can be present in inspect()
// even if an opaque decoration is painted over it.
function render(body, css) {
  const paints = [], clicks = []
  const ctx = {
    save() {}, restore() {}, translate() {}, scale() {},
    beginPath() { this.path = [] },
    rect(...args) { this.path.push(['rect', ...args]) },
    arc(x, y, r) { this.path.push(['arc', x, y, r]) },
    moveTo() {}, lineTo() {}, closePath() {},
    fill() { paints.push({ color: this.fillStyle, path: this.path }) },
    measureText(text) { return { width: text.length * 8 } },
    fillText(text, x, y) { paints.push({ text, x, y, font: this.font }) },
  }
  const tree = layout(
    { window: {}, document: {}, events() {} }, {}, { body, css }, ctx,
    { width: 400, height: 240 },
    (node, type) => clicks.push([node.id, type]),
  )
  tree.draw()
  return { tree, paints, clicks }
}

test('静态容器内的绝对定位按钮以外层定位区域右缘为准，点按命中按钮', () => {
  const { tree, clicks } = render(
    '<section><div><button id="exit">退出</button></div></section>',
    `section { position:absolute; left:30px; top:10px; width:280px; height:160px }
     button { position:absolute; right:12px; top:8px; width:36px; height:36px }`,
  )
  const box = tree.body.querySelector('#exit').getBoundingClientRect()
  assert.equal(box.right, 298)
  assert.equal(box.top, 18)
  tree.hit(280, 36).click()
  assert.deepEqual(clicks, [['exit', 'click']])
  assert.notEqual(tree.hit(302, 36).id, 'exit')
})

test('自动宽度按钮的背景依照最终尺寸内缩，负层级装饰留在文字下方', () => {
  const { tree, paints } = render(
    '<button id="tag">地图</button>',
    `button { position:absolute; left:20px; top:10px; min-width:72px; height:32px;
              background:#111; transform:translateX(10px) }
     button::before { content:""; position:absolute; inset:5px 4px; z-index:-1; background:#222 }`,
  )
  assert.deepEqual(paints.map(p => p.color ?? p.text), ['#111', '#222', '地图'])
  assert.deepEqual(paints[1].path, [['rect', 34, 15, 64, 22]])
  assert.equal(tree.inspect().filter(n => n.id === 'tag').length, 1)
  assert.equal(tree.hit(66, 26).id, 'tag')
})

test('圆形纵向按钮依次绘制背景、继承圆角的装饰、图标和下方标题', () => {
  const { tree, paints } = render(
    `<button><svg viewBox="0 0 10 10"><path d="M0 0H10V10Z" fill="#333"/></svg>
      <span>收藏</span></button>`,
    `button { position:relative; display:flex; flex-direction:column; align-items:center; justify-content:center;
              width:64px; height:64px; isolation:isolate; border-radius:50%; background:#111 }
     button::before { content:""; position:absolute; inset:4px; z-index:-1;
                      border-radius:inherit; background:#222 }
     svg { width:20px; height:20px }`,
  )
  assert.deepEqual(paints.map(p => p.color ?? p.text), ['#111', '#222', '#333', '收藏'])
  assert.deepEqual(paints[1].path, [['arc', 32, 32, 28]])
  const icon = tree.body.querySelector('svg').getBoundingClientRect()
  assert.equal(icon.left, 22)
  assert.ok(icon.bottom < paints[3].y && paints[3].y < 64)
  assert.equal(paints[3].x, 32)
})

test('calc 的标量乘法可用于可变触控尺寸和字体', () => {
  const { tree, paints } = render(
    '<button id="pad">放大</button>',
    `button { --unit:48px; width:calc(1.5 * var(--unit)); height:calc(2 * 10%);
              font-size:calc(.25 * var(--unit)) }`,
  )
  const box = tree.body.querySelector('#pad').getBoundingClientRect()
  assert.equal(box.width, 72)
  assert.equal(box.height, 48)
  assert.match(paints[0].font, /\b12px\b/)
  assert.equal(tree.hit(70, 46).id, 'pad')
})

test('相邻元素选择器和有独立尺寸的空伪元素绘制开关指示', () => {
  const { paints } = render('<div><i></i><i></i></div>',
    'div{width:100px;height:30px}i{position:absolute;left:10px;width:12px;height:12px;background:#111}'+
    'i+i{left:70px}i + i::after{content:"";display:block;width:6px;height:6px;background:#aaa}')
  assert.deepEqual(paints.map(p => p.color), ['#111', '#111', '#aaa'])
  assert.deepEqual(paints[2].path, [['rect',70,0,6,6]])
})

test('grid 内只有宽度和纵横比的伪元素保留尺寸，点击仍命中控件', () => {
  const { tree, paints } = render('<button id="switch"></button>',
    'button{display:grid;place-items:center;width:100px;height:80px;padding:0;background:#333}' +
    'button::after{content:"";width:20%;aspect-ratio:1;border-radius:50%;background:#aaa}')
  assert.deepEqual(paints.find((p) => p.color === '#aaa')?.path, [['arc',50,40,10]])
  assert.equal(tree.hit(50, 40).id, 'switch')
})
