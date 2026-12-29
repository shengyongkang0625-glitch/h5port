// JS adaptation of paginate, write_pages_md and extract from the MIT-licensed
// software-copyright-materials/scripts/extract_code_material.py (Fokkyp, v1.1).
// Copyright (c) 2026 Software Copyright Materials contributors.
// See vendor/software-copyright-materials.LICENSE. No upstream code is fetched at runtime.
import fs from 'node:fs'
import path from 'node:path'
import { assert, hash, local } from './core.mjs'
import { sensitiveSource } from './listing.mjs'

const upstream = 'https://github.com/Fokkyp/SoftwareCopyright-Skill/tree/16e27021623c8cbfc0a54180c1fa90e3dca7e960'
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false })
const perPage = 50
const skip = /^(?:node_modules|vendor|third[-_]?party|private|credentials?|secrets?|reports?|delivery|tests?|coverage|__tests__|engine\.js|(?:yougang|lightfold)\.js|(?:phaser|pixi|three|jquery)(?:[.-].*)?\.js)$|\.(?:min|spec|test|config|d)\.[cm]?[jt]s$/i
const credential = /(?:api[-_]?key|access[-_]?key|private[-_]?key|app[-_]?secret|secret|password|token|authorization)["']?\s*[:=]\s*(?:["'`][^"'`\r\n]+|[a-z0-9._+%~/-]{8,})|\b(?:gh[pousr]_|github_pat_|sk-[A-Za-z0-9-]{4}|AKIA)[a-z0-9_-]{12,}|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+/i

function check(name, value) {
  assert(!sensitiveSource(name, value) && !credential.test(value), '疑似含密钥或访问凭据，未生成草稿。请先清理源码。')
}

function within(root, name) {
  assert(typeof name === 'string' && name.split(/[\\/]/).every((p) =>
    p && !p.startsWith('.') && !/[\x00-\x1f:]|[. ]$/.test(p)), '请使用项目内相对路径，禁止隐藏目录或越界')
  return local(root, name)
}

function projectInput(root) {
  assert(path.isAbsolute(root) && stat(root)?.isDirectory(), '请提供项目目录的绝对路径，不能使用符号链接')
  const file = path.join(root, 'h5port.json')
  const info = stat(file)
  if (!info) {
    if (stat(path.join(root, 'index.html'))?.isFile()) return { src: root, cfg: {} }
    const folder = ['web', 'src'].find((name) => stat(path.join(root, name))?.isDirectory())
    assert(folder, '找不到 h5port.json、web、src 或 index.html')
    return { src: path.join(root, folder), cfg: {} }
  }
  assert(info.isFile() && info.nlink === 1 && info.size < 1024 ** 2, '项目配置必须为普通文件')
  let cfg
  try {
    cfg = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    throw Error('请检查 h5port.json 格式')
  }
  const src = within(root, cfg?.source)
  assert(stat(src)?.isDirectory(), '找不到游戏源码目录')
  return { src, cfg }
}

function snippets(name, text, ui) {
  if (!/\.html?$/i.test(name)) return [{ text, line: 1 }]
  const blocks = []
  let line = 1, last = 0
  const markup = text.replace(/<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi,
    (tag, attrs, body, offset) => {
      if (!body || /(?:^|\s)src\s*=/i.test(attrs)) return ''
      const type = /(?:^|\s)type\s*=\s*["']?([^\s"';]+)/i.exec(attrs)?.[1]
      if (type && !/^(?:module|(?:text|application)\/(?:java|ecma)script)$/i.test(type)) return ''
      const start = offset + tag.indexOf('>') + 1
      line += text.slice(last, start).split('\n').length - 1
      last = start
      blocks.push({ text: body, line })
      return ''
    })
  if (/^index\.html?$/i.test(name)) {
    const clean = (s) => s?.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
    ui.title = clean(markup.match(/<title\b[^>]*>([^<]{1,100})<\/title>/i)?.[1])
    ui.controls = clean(markup.match(/<canvas\b[^>]*?aria-label=["']([^"']{1,240})["']/i)?.[1])
    for (const [, label, description] of markup.matchAll(/<dt>([^<]{1,30})<\/dt>\s*<dd>([^<]{1,240})<\/dd>/gi))
      if (ui.steps.length < 16) ui.steps.push(clean(label) + '　' + clean(description))
    for (const [, attrs, body] of markup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
      const label = clean(attrs.match(/aria-label=["']([^"']+)["']/i)?.[1] || body)
      if (label && label.length <= 32 && !/\bhidden\b/i.test(attrs)) ui.buttons.add(label)
      if (ui.buttons.size >= 24) break
    }
  }
  return blocks
}

function collect(root, src) {
  const files = [], lines = [], omissions = [], ui = { buttons: new Set(), steps: [] }
  let bytes = 0, skipped = 0
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      if (entry.name.startsWith('.') || skip.test(entry.name)) { skipped++; continue }
      assert(!entry.isSymbolicLink(), '源码目录内禁止符号链接')
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (src === root && dir === root && !/^(?:src|js|scripts?|modules?)$/i.test(entry.name)) {
          skipped++
          continue
        }
        visit(file)
        continue
      }
      if (!/\.(?:html?|[cm]?[jt]sx?)$/i.test(file)) continue
      const name = path.relative(root, file).split(path.sep).join('/')
      assert(!/[\\\x00-\x1f]|(?:^|[./_-])(?:credentials?|secrets?|tokens?|password|private[-_]?key|api[-_]?key)(?:[./_-]|$)/i.test(name),
        '疑似敏感源码文件名，未生成草稿')
      const info = fs.lstatSync(file)
      assert(info.isFile() && info.nlink === 1, '仅支持普通源码文件，禁止硬链接')
      bytes += info.size
      assert(bytes <= 64 * 1024 ** 2 && files.length < 12000, '源码过多，请选择更小的自有源码目录')
      const data = fs.readFileSync(file)
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/\r\n?/g, '\n')
      check(name, name + '\n' + text)
      const ranges = []
      for (const block of snippets(path.relative(src, file), text, ui)) {
        const rows = block.text.split('\n')
        if (!rows.at(-1).trim()) rows.pop()
        const first = rows[0]?.trim() ? 0 : 1
        if (first >= rows.length) continue
        const materialStart = lines.length + 1
        for (let i = first; i < rows.length; i++) {
          const row = rows[i].replace(/data:[\w.+/-]*(?:;[\w=.-]+)*?;base64,[a-z0-9+/=_-]+/gi, (value) => {
            omissions.push({ file: name, line: block.line + i, characters: value.length })
            return '[内嵌资源已省略]'
          })
          assert(row.length <= 32768 && lines.length < 1000000, '存在超长行或压缩产物，请使用未压缩的自有源码')
          lines.push(row)
        }
        ranges.push({ start: block.line + first, end: block.line + rows.length - 1, materialStart, materialEnd: lines.length })
      }
      if (ranges.length) files.push({ file: name, sha256: hash(data), ranges })
    }
  }
  visit(src)
  assert(lines.some((s) => s.trim()), '未找到可用的 JavaScript、TypeScript 或 HTML 内联脚本')
  return { files, lines, ui, omissions, skipped }
}

// Keep original page numbers for traceability. No inserted file markers or padding.
function codePages(lines, heading) {
  const total = Math.ceil(lines.length / perPage)
  const parts = total < 60 ? [['全部', 1, total]] : [['前30页', 1, 30], ['后30页', total - 29, total]]
  const docs = {}
  for (const [label, start, end] of parts) {
    const pages = ['# ' + heading + ' · 源码草稿（' + label + '）']
    for (let page = start; page <= end; page++) {
      const code = lines.slice((page - 1) * perPage, page * perPage).join('\n')
      let fence = '```'
      for (const [run] of code.matchAll(/`{3,}/g)) if (run.length >= fence.length) fence = run + '`'
      pages.push('## 第 ' + page + ' 页\n\n' + fence + 'text\n' + code + '\n' + fence)
    }
    docs['代码-' + label + '.md'] = pages.join('\n\n') + '\n'
  }
  return docs
}

const plain = (s) => String(s).replace(/[\r\n\t]/g, ' ').replace(/[<>&`*_[\]\\]/g, (c) => '\\' + c)

export function copyrightDraft(root, out = '软著草稿') {
  const { src, cfg } = projectInput(root)
  const dest = within(root, out)
  const key = (p) => p.normalize().toLowerCase() + path.sep
  assert(src === root || !key(dest).startsWith(key(src)), '请将草稿输出到游戏源码目录之外')
  assert(!stat(dest), '输出目录已存在，不覆盖已有资料')
  const { files, lines, ui, omissions, skipped } = collect(root, src)
  const name = cfg.name || ui.title || '待确认', version = cfg.version || '待确认'
  assert([name, version].every((s) => typeof s === 'string' && s.length <= 100 && !/[\x00-\x1f]/.test(s)), '请核对名称和版本')
  check('', name + '\n' + version)
  const heading = plain(name) + ' ' + plain(version)
  const totalPages = Math.ceil(lines.length / perPage)
  const warnings = ['仅供本地复核。请检查源码归属、敏感信息、权属、版本和截图后再整理正式材料。']
  if (omissions.length) warnings.push('已标注省略的内嵌资源，共 ' + omissions.length + ' 处，详见代码提取清单。')
  if (lines.some((s) => s.length > 110)) warnings.push('长行在正式排版时可能换行，请重新核对分页。')
  const summary = { status: 'draft', sourceFiles: files.length, sourceLines: lines.length,
    totalPages, mode: totalPages < 60 ? 'all' : 'front30_back30', warnings }
  const scope = '统计游戏目录中的 JS、TS 及 HTML 内联脚本，含注释与空行。外层 HTML、CSS 及已识别的依赖不计入。每 50 个源码行分一页。'
  const fields = ['软件全称', '著作权人', '权利取得方式', '权利范围', '开发方式', '开发完成日期', '发表状态及首次发表日期',
    '开发与运行环境', '开发目的', '主要功能', '技术特点'].map((k) => '- ' + k + '　待确认')
  const docs = {
    '申请表信息.md': ['# 申请表信息草稿', '', '项目名　' + plain(name), '', '项目版本　' + plain(version),
      '', '候选源码共 ' + lines.length + ' 行，登记时请核对实际源程序量。' + scope, '',
      ...fields, '', ...warnings, ''].join('\n'),
    '操作手册.md': ['# ' + heading + ' · 操作手册草稿',
      '以下内容来自静态文件，未运行游戏。请实测后补齐操作顺序、结果与截图。',
      '## 启动与显示', '按项目配置打开游戏。' +
        (cfg.orientation === 'landscape' ? '建议横屏使用。' : cfg.orientation === 'portrait' ? '建议竖屏使用。' : '') +
        '〔待补首屏截图〕',
      '## 操作说明', plain(ui.controls || '待补充实际输入方式。'), ...ui.steps.map(plain),
      ui.buttons.size ? '页面中的按钮文字包括“' + [...ui.buttons].map(plain).join('”、“') + '”。' : '',
      '〔待补操作截图和操作后的画面变化〕', '## 结束与再次开始', '〔待核对结束条件、结果展示和重新进入步骤，补充截图〕',
    ].filter(Boolean).join('\n\n') + '\n',
    ...codePages(lines, heading),
    '代码提取清单.json': JSON.stringify({ ...summary, scope, linesPerPage: perPage, files, omissions, skipped, upstream }, null, 2) + '\n',
  }
  fs.mkdirSync(path.dirname(dest), { mode: 0o700, recursive: true })
  fs.mkdirSync(dest, { mode: 0o700 })
  for (const [file, body] of Object.entries(docs))
    fs.writeFileSync(path.join(dest, file), body, { mode: 0o600, flag: 'wx' })
  return { ...summary, out: dest, files: Object.keys(docs) }
}
