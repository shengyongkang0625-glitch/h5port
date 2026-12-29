import { transformSync } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { home, atomic, assert, slug, read, hash, json, project } from './core.mjs'
import { listing } from './listing.mjs'
import { defaults } from './catalog.mjs'
export const studioChannels = ['taptap', 'bilibili', 'leyuan', 'game4399', 'wechat', 'toutiao']
const notes = {
  canvas: '原生 Canvas 2D 可直接操作预置的 game 画布。',
  phaser:
    'Phaser 3 请用 Phaser.CANVAS、canvas: document.getElementById("game")、width:390、height:844 和音频禁用，避免二次插入画布。',
  pixi: '使用全局 PIXI。new PIXI.Application({view:document.getElementById("game"),width:390,height:844,resolution:1})。',
  three:
    '使用 window.THREE。在函数内部 const THREE=window.THREE。WebGLRenderer 复用 game 画布，setSize(390,844,false)，避免额外 DOM 覆盖层。',
}
export function create(name, o = {}) {
  const engine = o.engine || 'canvas'
  assert(Object.hasOwn(notes, engine), '--engine 请选择 canvas、phaser、pixi 或 three')
  assert(name, '用法 lightfold create 英文项目目录 --engine pixi --name 游戏名')
  const root = path.resolve(name),
    id = path.basename(root)
  assert(slug(id), '目录末段作为存档 ID，使用 2~47 位小写英文、数字、连字符或下划线')
  const title = o.name || id
  assert(title.trim() && title.length <= 60 && !/^[ -]|[<>\x00-\x1f]/.test(title), '请提供有效的游戏名')
  assert(!fs.existsSync(root), '目录已存在，请换新目录')
  const base = path.join(home, 'studio')
  const cfg = {
    id,
    name: title,
    version: '1.0.0',
    source: 'web',
    portable: true,
    orientation: 'portrait',
    studio: { format: 1, engine },
    channels: Object.fromEntries(studioChannels.map((c) => [c, structuredClone(defaults[c])])),
  }
  cfg.channels.bilibili.slug = id
  const files = new Map()
  const source = (s) => read(path.join(base, s))
  if (engine !== 'canvas') {
    const info = json(path.join(base, 'engines/manifest.json'))[engine]
    const bytes = gunzipSync(fs.readFileSync(path.join(base, 'engines', engine + '.js.gz')))
    assert(hash(bytes) === info.sha256, '引擎文件校验失败')
    const license = source('engines/' + engine + '.LICENSE.txt')
    let code = bytes.toString().replace(/\/\/# sourceMappingURL=.*$/m, '')
    if (engine === 'pixi')
      code = transformSync(code, {
        define: { Worker: 'undefined' },
        minifyWhitespace: true,
        legalComments: 'inline',
      }).code
    files.set('web/engine.js', '/*! ' + engine + ' ' + info.version + '\n' + license + '*/\n' + code)
    cfg.studio.engineVersion = info.version
  }
  files.set('h5port.json', JSON.stringify(cfg, null, 2) + '\n')
  files.set(
    'web/index.html',
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      title.replaceAll('&', '&amp;') +
      '</title><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#071728}canvas{display:block;width:100vw;height:100vh;touch-action:none}</style></head><body><canvas id="game" width="390" height="844"></canvas>' +
      (engine === 'canvas' ? '' : '<script src="engine.js"></script>') +
      '<script src="lightfold.js"></script><script src="game.js"></script></body></html>',
  )
  files.set('web/lightfold.js', source('sdk.js').replace('__GAME_ID__', id))
  files.set('web/game.js', source('sample.js'))
  files.set('h5port.d.ts', source('h5port.d.ts'))
  files.set(
    'AGENTS.md',
    source('AGENTS.md')
      .replace('__ENGINE_NOTE__', notes[engine])
      .replace('__ENGINE__', engine + ' ' + (cfg.studio.engineVersion || '')),
  )
  files.set(
    'flow.json',
    JSON.stringify(
      {
        before: ['start', 'light'],
        offer: 'charge',
        after: ['light'],
        spend: 1,
        effect: { field: 'lit', delta: 1 },
        finish: ['finish'],
      },
      null,
      2,
    ) + '\n',
  )
  files.set('.gitignore', '.h5port/\nreleases/\n')
  fs.mkdirSync(path.dirname(root), { recursive: true })
  fs.mkdirSync(root)
  for (const [key, data] of files) atomic(path.join(root, key), data)
  listing(project(root), null, 'init')
  return {
    ok: true,
    command: 'create',
    root,
    engine,
    version: cfg.studio.engineVersion,
    channels: studioChannels,
    next:
      '先读 AGENTS.md，用选定引擎创作 web/game.js 并更新 flow.json，再执行 lightfold ship --root ' +
      JSON.stringify(root),
  }
}
