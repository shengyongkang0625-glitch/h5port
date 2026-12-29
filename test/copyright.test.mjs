import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { copyrightDraft } from '../lib/copyright.mjs'
import { hash } from '../lib/core.mjs'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-copyright-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (file, body) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), body)
  }
  write('h5port.json', JSON.stringify({ name: '测试游戏', version: '1.2.0', source: 'web', channels: {
    wechat: { appSecret: 'never-export-config' },
  } }))
  return { root, write }
}
const read = (result, file) => fs.readFileSync(path.join(result.out, file), 'utf8')

test('大型单文件游戏仅提取内联脚本，保留真实行号并标记资源省略', (t) => {
  const { root, write } = fixture(t)
  const html = [
    '<style>canvas{display:block}</style><canvas aria-label="按空格跳跃"></canvas>',
    '<button>开始</button><dt>移动</dt><dd>拖动摇杆</dd>',
    '<script type="application/json">{"external":true}</script>',
    '<!-- <script>ignored()</script> --><script src="other.js"></script>',
    '<script>throw Error("没有执行")</script><script type="module">',
    'const bg = "data:image/png;base64,' + 'A'.repeat(2400000) + '"',
    'const code = "```"',
    '</script>',
  ].join('\r\n')
  write('web/index.html', html)
  write('web/vendor/other.js', 'vendorOnly()')
  write('web/game.min.js', 'compressed()')
  write('web/.env', 'api_key=never-export-env')
  const draft = copyrightDraft(root)
  assert.equal(draft.status, 'draft')
  assert.equal(draft.sourceLines, 3)
  assert.equal(draft.mode, 'all')
  const code = read(draft, '代码-全部.md')
  assert.match(code, /throw Error/)
  assert.match(code, /\[内嵌资源已省略\]/)
  assert.match(code, /````text/)
  assert.doesNotMatch(code, /external|ignored|vendorOnly|compressed|canvas|base64|AAAAA/)
  assert.match(read(draft, '操作手册.md'), /按空格跳跃[\s\S]+拖动摇杆[\s\S]+开始/)
  assert.match(read(draft, '申请表信息.md'), /著作权人\s+待确认/)
  assert.doesNotMatch(draft.files.map((f) => read(draft, f)).join(''), /never-export|全部权利|原始取得/)
  const manifest = JSON.parse(read(draft, '代码提取清单.json'))
  assert.equal(manifest.files[0].sha256, hash(html))
  assert.deepEqual(manifest.files[0].ranges.map((r) => [r.start, r.end]), [[5, 5], [6, 7]])
  assert.equal(manifest.omissions[0].line, 6)
  assert.equal(fs.readFileSync(path.join(root, 'web/index.html'), 'utf8'), html)
  assert.throws(() => copyrightDraft(root), /不覆盖/)
  assert.equal(read(draft, '代码-全部.md'), code)
})

test('多文件项目按原始页码分卷，不夹入中段或填充源码行', (t) => {
  const { root, write } = fixture(t)
  write('web/first.js', Array.from({ length: 3000 }, (_, n) => 'f(' + (n + 1) + ')').join('\n'))
  write('web/last.ts', 'const end: number = 1\n')
  const draft = copyrightDraft(root, 'docs/v1')
  assert.equal(draft.sourceFiles, 2)
  assert.equal(draft.sourceLines, 3001)
  assert.equal(draft.totalPages, 61)
  const first = read(draft, '代码-前30页.md')
  const last = read(draft, '代码-后30页.md')
  for (const text of [first, last]) {
    assert.equal(text.match(/^## 第 /gm).length, 30)
    assert.doesNotMatch(text, /第 31 页|f\(1501\)|f\(1550\)/)
  }
  assert.match(first, /f\(1500\)/)
  assert.match(last, /第 32 页[\s\S]+f\(1551\)[\s\S]+第 61 页[\s\S]+const end/)
})

test('阻止跨目录、源文件覆盖及链接，不读取项目外文件', (t) => {
  const { root, write } = fixture(t)
  write('web/main.js', 'launch()')
  for (const out of ['../escape', root, 'web/drafts', 'WEB/drafts', '.h5port/output'])
    assert.throws(() => copyrightDraft(root, out), /项目内|游戏源码/)
  fs.symlinkSync(path.join(root, 'web'), path.join(root, 'linked'), 'dir')
  assert.throws(() => copyrightDraft(root, 'linked/draft'), /链接/)
  fs.symlinkSync(path.join(root, 'h5port.json'), path.join(root, 'web/link.js'))
  assert.throws(() => copyrightDraft(root), /链接/)
  write('h5port.json', '{"source":"../outside"}')
  assert.throws(() => copyrightDraft(root), /项目内/)
  assert(!fs.existsSync(path.join(root, '软著草稿')))
})

test('生成前检查整份源码中的凭据，异常中不回显原文', (t) => {
  const { root, write } = fixture(t)
  for (const value of ['const apiKey = "hidden-value"', 'appSecret: "hidden-value"',
    'const url = "/game?api_key=hidden-value"',
    '-----BEGIN PRIVATE KEY-----', 'Bearer hidden-value-abcdefgh', 'const token = "hidden-value"']) {
    write('web/main.js', 'init()\n'.repeat(1600) + value + '\nrun()'.repeat(1600))
    assert.throws(() => copyrightDraft(root), (e) => /密钥/.test(e.message) && !e.message.includes('hidden-value'))
    assert(!fs.existsSync(path.join(root, '软著草稿')))
  }
})

test('普通 HTML 项目收集根入口和脚本目录，不导出无关目录', (t) => {
  const { root, write } = fixture(t)
  fs.unlinkSync(path.join(root, 'h5port.json'))
  write('index.html', '<title>测试</title><script>boot()</script>')
  write('src/main.js', 'function boot() {}')
  write('private/data.js', 'ignored()')
  write('other/config.js', 'ignored()')
  const draft = copyrightDraft(root)
  assert.equal(draft.sourceLines, 2)
  assert.match(read(draft, '代码-全部.md'), /boot\(\)\nfunction boot/)
  assert.match(read(draft, '申请表信息.md'), /测试/)
  assert.doesNotMatch(read(draft, '代码-全部.md'), /ignored/)
})
