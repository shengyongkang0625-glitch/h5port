// Isolated child. Inspect the SDK-validated snapshot without running its scripts.
// No CLI project, credential store, uploader, server or game code is loaded.
const { createRequire } = require('node:module')
const { Readable } = require('node:stream')
const inlineScript = new Error(
  'ZIP 入口 index.html 含可执行内联脚本，小红书容器会拦截。请把脚本移到包内 .js 文件并通过 src 引用。',
)

// Walk start tags once. Quoted attributes, comments and raw text can all contain
// apparent script tags. Only an exact src attribute makes the script external.
function hasInlineScript(html) {
  const open = /<!--|<([a-z][^\s/>]*)/gi
  const attr = /[\s/]+|>|([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?|./y
  const executable =
    /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script(?:1\.[0-5])?|text\/(?:jscript|livescript))$/i
  let tag
  while ((tag = open.exec(html))) {
    if (!tag[1]) {
      const end = html.indexOf('-->', open.lastIndex)
      if (end < 0) break
      open.lastIndex = end + 3
      continue
    }
    const name = tag[1].toLowerCase()
    let external = false,
      type,
      part
    attr.lastIndex = open.lastIndex
    while ((part = attr.exec(html)) && part[0] !== '>') {
      const key = part[1]?.toLowerCase()
      if (key === 'src') external = true
      if (key === 'type') type ??= (part[2] ?? part[3] ?? part[4] ?? '').split(';', 1)[0].trim()
    }
    if (!part) break
    open.lastIndex = attr.lastIndex
    if (!['style', 'title', 'textarea', 'script'].includes(name)) continue
    const close = new RegExp('</' + name + '(?=[\\s/>])[^>]*>', 'gi')
    close.lastIndex = open.lastIndex
    const end = close.exec(html)
    if (!end) break
    if (
      name === 'script' &&
      !external &&
      (!type || executable.test(type)) &&
      /\S/.test(html.slice(open.lastIndex, end.index))
    )
      return true
    open.lastIndex = close.lastIndex
  }
  return false
}

async function inspectEntry(coreEntry, bytes) {
  const JSZip = createRequire(coreEntry)('jszip')
  const zip = await JSZip.loadAsync(bytes, { createFolders: false })
  const stream = zip.file('index.html').nodeStream('nodebuffer')
  const chunks = []
  let size = 0
  // Match the SDK's maximum expanded size, including for compressed input.
  for await (const chunk of new Readable().wrap(stream)) {
    size += chunk.length
    if (size > 30 * 1024 * 1024) throw new Error('ZIP 解压后不能超过 30 MiB')
    chunks.push(chunk)
  }
  if (hasInlineScript(Buffer.concat(chunks, size).toString('utf8'))) throw inlineScript
}

async function check(entry, action, args) {
  const coreEntry = createRequire(entry).resolve('@skillbuilder/minitool-core')
  const core = require(coreEntry)
  if (action === 'upload-check') {
    const { type, format, size, md5, sha256, bytes } = await core.inspectMiniToolFile(args.file, args.type)
    if (type === 'pkg') await inspectEntry(coreEntry, bytes)
    return { valid: true, scope: 'file-only', type, format, size, md5, sha256 }
  }
  const input = { ...args, source: 'thirdAgent' }
  const normalized =
    action === 'submit-check'
      ? core.parseMiniToolReview(input)
      : core.parseMiniToolInput(
          action === 'preview-check' ? core.miniToolPreviewSchema : core.miniToolEditSchema,
          input,
        )
  return {
    valid: true,
    scope: 'parameters-only',
    fields: Object.keys(normalized).filter((k) => k !== 'source'),
  }
}
module.exports = { hasInlineScript }
if (require.main === module) {
  const [entry, action, raw] = process.argv.slice(2)
  const args = JSON.parse(raw)
  check(entry, action, args).then(
    (data) => console.log(JSON.stringify({ ok: true, data })),
    (error) => {
      // Surface official diagnostics without paths, payloads or exception text.
      const message = error?.message ?? ''
      if (error === inlineScript)
        return console.log(
          JSON.stringify({ ok: false, code: 'INLINE_SCRIPT', reason: message, fields: ['file'] }),
        )
      const reason =
        /^(?:ZIP |图片仅支持|上传文件|文件不是有效的 ZIP )[\p{Script=Han} A-Za-z0-9.、，]{1,80}$/u.test(
          message,
        )
          ? message
          : undefined
      const fields =
        error?.code === 'INVALID_ARGS'
          ? [
              ...new Set(
                message
                  .split('；')
                  .map((s) => s.split(':')[0])
                  .filter((k) => Object.hasOwn(args, k.split('.')[0]) && /^[a-zA-Z0-9.]+$/.test(k)),
              ),
            ]
          : []
      console.log(JSON.stringify({ ok: false, reason, fields }))
    },
  )
}
