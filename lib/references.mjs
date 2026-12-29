import path from 'node:path'
import { assert } from './core.mjs'

// Check literal package references only. Computed URLs still need a player test.
export function checkReferences(files) {
  const keys = new Map([...files.keys()].map((k) => [k.toLowerCase(), k]))
  for (const [file, data] of files) {
    if (!/\.(?:html?|css)$/i.test(file)) continue
    function ref(value) {
      const raw = value.trim().replace(/&amp;/gi, '&')
      if (!raw || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\?)/i.test(raw)) return
      let href
      try {
        href = decodeURIComponent(raw.split(/[?#]/)[0])
      } catch {
        throw Error('无法解析资源路径 ' + file)
      }
      assert(
        !href.startsWith('/') && !href.includes('\\'),
        '请改用相对资源路径 ' + file + ' → ' + href.slice(0, 120),
      )
      const name = path.posix.join(path.posix.dirname(file), href)
      assert(!name.startsWith('../'), '资源引用越出包目录 ' + file)
      const suggestion = keys.get(name.toLowerCase())
      assert(
        files.has(name),
        (suggestion ? '资源大小写不一致，请改为 ' + suggestion : '包内缺少资源 ' + name.slice(0, 128)) +
          '（来自 ' +
          file +
          '）',
      )
    }
    function css(s) {
      for (const v of s
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .matchAll(/\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)|@import\s+["']([^"']+)["']/gi))
        ref(v[1] ?? v[2] ?? v[3] ?? v[4])
    }
    const src = data.toString()
    if (/\.css$/i.test(file)) {
      css(src)
      continue
    }
    const html = src
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/(<script\b[^>]*>)[\s\S]*?<\/script\s*>/gi, '$1')
    for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) css(m[1])
    for (const tag of html.matchAll(
      /<(script|link|img|video|audio|source|track|iframe|embed|input)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi,
    )) {
      if (
        tag[1].toLowerCase() === 'link' &&
        /\brel\s*=\s*["']?(?:canonical|alternate|dns-prefetch|preconnect)/i.test(tag[2])
      )
        continue
      for (const v of tag[2].matchAll(/\s(?:src|href|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi))
        ref(v[1] ?? v[2] ?? v[3])
    }
  }
}

// An approximate source signal, never proof of a reachable click handler.
// Avoid a regexp with nested repetition over multi-megabyte data URI strings.
export function rewardCall(code) {
  const begin = /["'`]|\/\/|\/\*/g
  let cursor = 0,
    snippet = '',
    hit
  while ((hit = begin.exec(code))) {
    snippet += code.slice(cursor, hit.index)
    const token = hit[0]
    const comment = token.startsWith('/')
    const delimiter = token === '//' ? '\n' : token === '/*' ? '*/' : token
    let pos = begin.lastIndex
    for (;;) {
      const end = code.indexOf(delimiter, pos)
      if (end < 0) {
        pos = code.length
        break
      }
      pos = end + delimiter.length
      if (comment) break
      let n = end
      while (n > 0 && code[n - 1] === '\\') n--
      if ((end - n) % 2 === 0) break
    }
    cursor = begin.lastIndex = pos
    snippet += comment ? ' ' : '""'
  }
  return /\.\s*reward(?:ed)?\s*(?:\?\.\s*)?\(/.test(snippet + code.slice(cursor))
}
export function gameSource(files) {
  const parts = []
  for (const [key, data] of files) {
    if (/\.m?js$/i.test(key)) parts.push(data.toString())
    if (/\.html?$/i.test(key)) {
      const page = data.toString().replace(/<!--[\s\S]*?-->/g, '')
      for (const script of page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) parts.push(script[1])
      for (const attr of page.matchAll(/\son(?:click|touchend|pointerup)\s*=\s*("([^"]+)"|'([^']+)')/gi))
        parts.push(attr[2] ?? attr[3])
    }
  }
  return parts.join('\n')
}
