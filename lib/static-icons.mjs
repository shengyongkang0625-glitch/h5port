// Reduce a small, static subset to the same numeric path data used by inlineIcons.
// Original scripts stay untouched. All resulting markup still passes the SVG allow-list.
function basicShape(tag, source) {
  const keys = {
    rect: ['x', 'y', 'rx', 'ry', 'width', 'height'],
    circle: ['cx', 'cy', 'r'],
    ellipse: ['cx', 'cy', 'rx', 'ry'],
    line: ['x1', 'y1', 'x2', 'y2'],
  }
  const a = Object.create(null)
  let attrs = ''
  while (source.trim()) {
    const m = /^\s+([\w-]+)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/.exec(source)
    if (!m || m[1] === 'd') return
    const k = m[1],
      v = m[2] ?? m[3]
    if (keys[tag].includes(k)) {
      if (k in a || !/^-?(?:\d+\.?\d*|\.\d+)$/.test(v) || Math.abs(+v) > 1e5) return
      a[k] = Number(v)
    } else attrs += m[0]
    source = source.slice(m[0].length)
  }
  let d
  if (tag === 'rect') {
    const { x = 0, y = 0, width: w, height: h } = a
    const rx = Math.min(w / 2, a.rx ?? a.ry ?? 0),
      ry = Math.min(h / 2, a.ry ?? a.rx ?? 0)
    if (!(w > 0 && h > 0 && rx >= 0 && ry >= 0)) return
    const arc = 'A' + rx + ' ' + ry + ' 0 0 1 '
    d =
      rx && ry
        ? 'M' +
          [x + rx, y] +
          'H' +
          (x + w - rx) +
          arc +
          [x + w, y + ry] +
          'V' +
          (y + h - ry) +
          arc +
          [x + w - rx, y + h] +
          'H' +
          (x + rx) +
          arc +
          [x, y + h - ry] +
          'V' +
          (y + ry) +
          arc +
          [x + rx, y] +
          'Z'
        : 'M' + [x, y] + 'h' + w + 'v' + h + 'h-' + w + 'Z'
  } else if (tag === 'line') {
    const { x1 = 0, y1 = 0, x2 = 0, y2 = 0 } = a
    d = 'M' + [x1, y1] + 'L' + [x2, y2]
  } else {
    const { cx = 0, cy = 0, rx = a.r, ry = a.r } = a
    if (!(rx > 0 && ry > 0)) return
    const arc = 'A' + rx + ' ' + ry + ' 0 1 0 '
    d = 'M' + [cx + rx, cy] + arc + [cx - rx, cy] + arc + [cx + rx, cy] + 'Z'
  }
  return '<path' + attrs + ' d="' + d + '"/>'
}
export function staticIcons(html) {
  if (!/<svg\b/i.test(html)) return html
  return html.replace(
    /<script\b[^>]*>[\s\S]*?<\/script\s*>|<svg\b([^<>]*)>([\s\S]*?)<\/svg\s*>/gi,
    (all, root, body) => {
      if (root === undefined || body.length > 32768) return all
      root = root.replace(/\s+style=(["'])([^'"<>]*)\1/g, (match, q, s) => {
        if (!/^(?:\s*(?:fill|stroke)\s*:\s*[\w#]+\s*(?:;|$))+$/.test(s)) return match
        return s
          .split(';')
          .filter((v) => v.trim())
          .map((v) => {
            const [k, val] = v.split(':').map((x) => x.trim())
            return ' ' + k + '="' + val + '"'
          })
          .join('')
      })
      body = body.replace(
        /<(rect|circle|ellipse|line)\b([^<>]*?)\/>/g,
        (s, tag, attrs) => basicShape(tag, attrs) ?? s,
      )
      body = body.replace(
        /<g\s+transform=(["'])rotate\(([-\d.,\s]+)\)\1\s*>([\s\S]*?)<\/g\s*>/g,
        (s, q, args, content) => {
          if (!content.trim() || content.replace(/<path\b[^<>]*?\/>/g, '').trim()) return s
          return content.replace(/<path\b/g, () => '<path transform="rotate(' + args + ')"')
        },
      )
      return '<svg' + root + '>' + body + '</svg>'
    },
  )
}
