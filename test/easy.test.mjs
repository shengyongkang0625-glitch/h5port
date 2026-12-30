import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { home, archive, hash } from '../lib/core.mjs'
import { readBundle } from '../lib/import.mjs'
import { scripts } from '../lib/convert.mjs'
import { staticGlobalFallback } from '../lib/modules.mjs'
import { dimensions } from '../lib/easy.mjs'

const html =
  '<title>小岛</title><canvas width="960" height="540"></canvas><script>const pen=document.querySelector("canvas").getContext("2d");pen.fillRect(20,20,300,150)</script>'
const make = (entry = html) => new Map([['index.html', Buffer.from(entry)]])
function env(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hp16-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = (...xs) => path.join(root, ...xs)
  function run(status, ...args) {
    const r = spawnSync(process.execPath, [path.join(home, 'bin/lightfold.mjs'), ...args, '--json'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 30000,
      env: { ...process.env, NODE_NO_WARNINGS: '1' },
    })
    assert.equal(r.status, status, [r.stderr, r.stdout, r.error].join('\n'))
    return JSON.parse(r.stdout)
  }
  return { file, run }
}

test('多层目录 ZIP 一次出四包。保留原件和各包摘要，重复接入不覆盖', (t) => {
  const { file, run } = env(t)
  const raw = archive(make(), 'game/release/dist/')
  fs.writeFileSync(file('小 岛.zip'), raw)
  const r = run(0, 'init', '小 岛.zip')
  assert.deepEqual(r.summary, { requested: 4, built: 4, blocked: 0, rendered: 0 })
  assert.equal(r.root, '小 岛-port')
  assert.equal(r.game, '小岛')
  assert.equal(r.orientation, 'landscape')
  assert.equal(r.verifiedLocally, false)
  assert.equal(r.verificationRequested, false)
  assert.equal(r.online, false)
  assert.equal(r.uploaded, false)
  assert.equal(r.submitted, false)
  assert.equal(r.published, false)
  assert.ok(!('next' in r))
  assert.deepEqual(JSON.parse(fs.readFileSync(file(r.root, r.manifest))), r)
  for (const row of r.items) {
    const bytes = fs.readFileSync(file(r.root, row.package))
    assert.equal(hash(bytes), row.sha256)
    assert.equal(row.startup.status, 'not-run')
    assert.ok(!('review' in row))
    const entry = row.kind === 'mini' ? 'game.js' : 'index.html'
    assert.ok(readBundle(bytes, entry).has(entry))
  }
  const before = fs.readFileSync(file(r.root, 'lightfold.json'))
  assert.match(run(1, 'init', '小 岛.zip').error, /不覆盖/)
  assert.deepEqual(fs.readFileSync(file(r.root, 'lightfold.json')), before)
  assert.deepEqual(fs.readFileSync(file('小 岛.zip')), raw)
  assert.equal(fs.readFileSync(file(r.root, 'web/index.html'), 'utf8'), html)
  assert.ok(
    !fs.readdirSync(file(r.root), { recursive: true }).some((k) => /\.(?:command|bat|sh|exe)$/.test(k)),
  )
})
test('选择中文渠道、绑定、预览，已有工程不依赖手工改配置', (t) => {
  const { file, run } = env(t)
  fs.mkdirSync(file('dist'))
  fs.writeFileSync(file('dist', 'index.html'), html)
  const r = run(
    0,
    'init',
    'dist',
    '--to',
    'TapTap，抖音',
    '--name',
    '海岛',
    '--out',
    'project',
    '--orientation',
    'portrait',
  )
  assert.deepEqual(
    r.items.map((x) => x.channel),
    ['taptap', 'toutiao'],
  )
  assert.equal(r.orientation, 'portrait')
  assert.equal(r.game, '海岛')
  const args = ['connect', '--root', r.root, '--to', 'TapTap']
  assert.equal(run(0, ...args).items[0].bound, false)
  assert.equal(run(1, ...args, '--dev-id', '111', '--app-id', 'not-an-id').ok, false)
  assert.equal(run(0, ...args).items[0].bound, false)
  const ok = run(0, ...args, '--dev-id', '111', '--app-id', '222')
  assert.deepEqual(ok.changed, ['taptap'])
  assert.equal(ok.authorization, 'unverified')
  assert.equal(run(0, ...args).items[0].bound, true)
  const plan = run(2, 'publish', '--root', r.root, '--to', 'TapTap,抖音')
  assert.equal(plan.mode, 'plan')
  assert.equal(plan.results[1].channel, 'toutiao')
  assert.equal(plan.results[1].status, 'blocked')
  const { issues, blockers } = plan.results[1]
  assert.ok(blockers.some((b) => b.code === 'INVALID_TARGET' && b.fields.includes('appId')))
  assert.deepEqual(blockers.map((b) => b.message), issues)
  assert.deepEqual(fs.readdirSync(file('dist')), ['index.html'])
})
test('局部失败保留可用包，全阻断时保留错误详情，不伪报首屏验证', (t) => {
  const { file, run } = env(t)
  fs.writeFileSync(file('test.html'), html.replace('const pen', 'eval("hello");const pen'))
  const r = run(2, 'init', 'test.html')
  assert.equal(r.summary.built, 2)
  assert.equal(r.items.find((i) => i.channel === 'wechat').location.file, 'index.html')
  const failed = run(2, 'check', '--root', r.root, '--to', '微信,抖音', '--verify', '--startup', '6000')
  assert.equal(failed.verifiedLocally, false)
  assert.equal(failed.verificationRequested, true)
  assert.equal(failed.summary.rendered, 0)
  assert.ok(failed.items.every((i) => i.startup.status === 'not-run'))
  assert.ok(failed.items.every((i) => i.status === 'blocked' && i.reason))
  assert.ok(fs.existsSync(file(r.root, r.manifest)))
})
test('拒绝不安全输入或参数，空缺入口不污染目录，无来源时不创建脚手架', (t) => {
  const { file, run } = env(t)
  fs.mkdirSync(file('source'))
  fs.writeFileSync(file('source', 'untouched.js'), 'ok')
  assert.match(run(1, 'init', 'source').error, /index.html/)
  assert.deepEqual(fs.readdirSync(file('source')), ['untouched.js'])
  fs.writeFileSync(file('source', 'index.html'), html)
  assert.match(run(1, 'init', 'source', '--out', 'source/bad').error, /独立/)
  fs.symlinkSync(file('source'), file('alias'), 'dir')
  assert.match(run(1, 'init', 'source', '--out', 'alias/bad').error, /独立/)
  for (const args of [
    ['--execute'],
    ['--official'],
    ['--to', '微信,wx'],
    ['--to', 'douyin'],
    ['--startup', '9', '--verify'],
    ['--startup', '6000'],
  ])
    assert.equal(run(1, 'init', 'source', ...args).ok, false)
  assert.ok(!fs.existsSync(file('source-port')))
  fs.writeFileSync(file('bad.zip'), archive(make().set('private.pem', 'do-not-use')))
  assert.match(run(1, 'init', 'bad.zip').error, /敏感/)
  assert.ok(!fs.existsSync(file('bad-port')))
  assert.throws(() =>
    readBundle(
      archive(
        new Map([
          ['a/index.html', '1'],
          ['b/index.html', '2'],
        ]),
      ),
    ),
  )
  assert.throws(() =>
    readBundle(
      archive(
        new Map([
          ['a/game/index.html', '1'],
          ['b/random', '2'],
        ]),
      ),
    ),
  )
  run(1, 'init', 'old')
  assert.ok(!fs.existsSync(file('old')))
})
test('仅求全局对象的打包器字面量回退可以替换，保留其他动态代码拒绝', () => {
  const expressions = [
    'this||Function("return this")()',
    'this || Function(' + String.fromCharCode(96) + 'return this' + String.fromCharCode(96) + ')()',
  ]
  for (const code of expressions) assert.match(staticGlobalFallback(code, []), /globalThis$/)
  for (const code of [
    'this||Function(code)()',
    'this||Function("return this.foo")()',
    'x||Function("return this")()',
  ]) {
    assert.equal(staticGlobalFallback(code, []), code)
    assert.throws(() => scripts(make(html.replace('const pen', code + ';const pen')), [], []), /动态代码/)
  }
  assert.equal(
    dimensions(
      make().set(
        'src/settings.json',
        Buffer.from('{"screen":{"designResolution":{"width":600,"height":1080}}}'),
      ),
    ).orientation,
    'portrait',
  )
})
test('静态 SVG 基础形状和旋转组规约，不允许外部资源、脚本和复杂样式', () => {
  const icon =
    '<svg viewBox="0 0 24 24" style="fill:currentColor;stroke:none"><rect x="2" y="1" width="20" height="15" rx="3"/><g transform="rotate(-30 8 8)"><ellipse cx="8" cy="8" rx="2" ry="4"/><line x2="4" y2="8"/></g><circle cx="4" cy="4" r="3"/></svg>'
  const game = scripts(make(icon + html), [], [])
  assert.equal(game.body.match(/<path\b/g).length, 4)
  assert.equal(game.body.match(/transform="rotate/g).length, 2)
  for (const bad of [
    '<circle r="2" onload="bad()"/>',
    '<rect width="12" height="22" href="a"/>',
    '<g transform="rotate(NaN)"><circle r="2"/></g>',
    '<rect width="3" height="3" style="fill:url(x)"/>',
  ]) {
    assert.throws(
      () => scripts(make(icon + icon.replace('</svg>', bad + '</svg>') + html), [], []),
      /第 2 个 SVG/,
    )
  }
})
test(
  '从 CLI 验收到复查不同批次，截图与本次各渠道 ZIP 一起保留',
  { skip: !process.env.LIGHTFOLD_TEST_CHROME },
  (t) => {
    const { file, run } = env(t)
    fs.writeFileSync(file('view.html'), html)
    const r = run(0, 'init', 'view.html', '--verify', '--to', '微信,B站')
    const again = run(0, 'check', '--root', r.root, '--verify', '--startup', '750', '--to', '微信')
    assert.notEqual(r.manifest, again.manifest)
    for (const report of [r, again]) {
      assert.equal(report.verifiedLocally, true)
      assert.ok(fs.existsSync(file(r.root, report.manifest)))
      for (const i of report.items) assert.ok(fs.statSync(file(r.root, i.startup.screenshot)).size > 200)
    }
  },
)
test('只有唯一包内媒体目录可以应用资源前缀，不映射路由或完整性保护的脚本', async (t) => {
  const { mediaRoots } = await import('../lib/portable.mjs')
  const src = 'const config={assetPrefix:"/release/old/sprites/"}'
  const files = make(html.replace('<script>', '<script src="cfg.js"></script><script>'))
    .set('sprites/boot.png', 'content')
    .set('cfg.js', src)
  assert.deepEqual(mediaRoots(files), { '/release/old/sprites/': './sprites/' })
  assert.deepEqual(mediaRoots(new Map(files).set('extras/sprites/b.png', '2')), {})
  assert.deepEqual(mediaRoots(new Map(files).set('index.html', '<script integrity="x"></script>')), {})
  assert.deepEqual(mediaRoots(new Map(files).set('cfg.js', src.replace('assetPrefix', 'baseUrl'))), {})
  assert.deepEqual(mediaRoots(new Map(files).set('cfg.js', src + ';let baseUrl="/release/old/sprites/"')), {})
  const { file, run } = env(t)
  fs.writeFileSync(file('files.zip'), archive(files))
  const r = run(0, 'init', 'files.zip', '--to', 'TapTap,B站')
  for (const row of r.items) {
    const js = readBundle(fs.readFileSync(file(r.root, row.package)))
      .get('cfg.js')
      .toString()
    assert.match(js, /\.\/sprites\//)
  }
  assert.equal(fs.readFileSync(file(r.root, 'web/cfg.js'), 'utf8'), src)
})

test('舞台尺寸优先于网页模板和引擎示例，网址标题回退到包名', (t) => {
  const { file, run } = env(t)
  const code =
    '<title>www.engine.example</title><meta screenorientation="landscape"><canvas width="960" height="512"></canvas><script>/* Laya.init(2020,1080) */ Laya.init(380,800,Laya.WebGL)</script>'
  const view = dimensions(make(code))
  assert.deepEqual(view.size, [380, 800])
  fs.writeFileSync(file('射击.html'), code)
  const r = run(0, 'init', '射击.html', '--to', 'TapTap')
  assert.equal(r.game, '射击')
  assert.equal(r.orientation, 'portrait')
})

test('direct paths and --example use local intake without executing game code by default', (t) => {
  const { file, run } = env(t)
  fs.writeFileSync(file('小 岛.zip'), archive(make()))
  fs.writeFileSync(file('single.HTML'), html)
  fs.mkdirSync(file('Web Build'))
  fs.writeFileSync(file('Web Build','index.html'), html)
  for (const arg of ['小 岛.zip', file('single.HTML'), './Web Build', '--example']) {
    const r = run(0, arg)
    assert.equal(r.command, 'init')
    assert.deepEqual(r.summary, { requested: 4, built: 4, blocked: 0, rendered: 0 })
    assert.equal(r.verificationRequested, false)
    assert.equal(r.online || r.uploaded || r.submitted || r.published, false)
  }
})

test('shortcuts reject missing paths, extra inputs, legacy scaffold and publishing flags', (t) => {
  const { file, run } = env(t)
  fs.writeFileSync(file('game.html'), html)
  for (const args of [['./absent'], ['game.html', 'game.html'], ['./abc', '--source', '.'],
    ['game.html', '--execute'], ['game.html','--example'], ['publish', '--example']]) {
    assert.equal(run(1, ...args).ok, false)
  }
  assert.deepEqual(fs.readdirSync(file()), ['game.html'])
})
