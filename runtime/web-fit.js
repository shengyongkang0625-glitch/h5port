// Keep the engine's layout size, backing store, DOM order and event targets.
// In particular, changing clientWidth can make resizeTo relayout a fixed scene.
window.addEventListener(
  'load',
  () =>
    requestAnimationFrame(() => {
      const canvases = document.querySelectorAll('canvas')
      if (canvases.length !== 1 || !window.CSS?.supports('zoom', '0.5')) return
      const canvas = canvases[0],
        box = canvas.parentElement,
        frame = box.parentElement
      const { body, documentElement: root } = document
      const content = (el) => [...el.children].filter((child) => !child.matches('script,style,link'))
      const plain = (el) => {
        const css = getComputedStyle(el)
        return css.position === 'static' && css.transform === 'none' && Number(css.zoom) === 1
      }
      if (!frame || box === body || box.childElementCount !== 1 || !box.matches('div,section,main')) return
      // On touch devices some engines append an accessibility focus target
      // outside the frame. Keep it focusable and in place. A visible sibling,
      // including a floating overlay, must still disable this transformation.
      const outsideControl = (el) => {
        if (!el.matches('button,[role="button"]') || getComputedStyle(el).position !== 'absolute')
          return false
        const r = el.getBoundingClientRect()
        return r.width <= 24 && r.height <= 24 && r.right < 0 && r.bottom < 0
      }
      if (
        frame !== body &&
        (frame.parentElement !== body || content(body).some((el) => el !== frame && !outsideControl(el)))
      )
        return
      if (![body, frame, box, canvas].every(plain) || getComputedStyle(frame).display !== 'block') return
      const size = box.computedStyleMap?.()
      if (size && ['width', 'height'].some((key) => size.get(key)?.unit !== 'px')) return
      if (
        !canvas.width ||
        !canvas.height ||
        box.clientWidth !== canvas.width ||
        box.clientHeight !== canvas.height ||
        canvas.offsetWidth !== canvas.width ||
        canvas.offsetHeight !== canvas.height
      )
        return

      // Only reflow a simple row of text/controls around one static game.
      const kids = content(frame)
      const index = kids.indexOf(box)
      const rows = Math.max(index, kids.length - index - 1)
      if (rows > 3 || [...frame.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return
      for (const el of kids) {
        if (el === box) continue
        if (
          !plain(el) ||
          !el.matches('h1,h2,h3,p,div,span,button,a,small') ||
          el.querySelector(':not(a,small,b,em,span,strong,br)') ||
          el.textContent.length > 200
        )
          return
      }

      if (!document.querySelector('meta[name="viewport" i]')) {
        const meta = document.createElement('meta')
        meta.name = 'viewport'
        meta.content = 'width=device-width,initial-scale=1'
        document.head.append(meta)
      }
      const style = document.createElement('style')
      document.head.append(style)
      frame.setAttribute('data-lightfold-frame', '')
      box.setAttribute('data-lightfold-board', '')
      const parent = '[data-lightfold-frame]',
        game = '[data-lightfold-board]'
      const cells = kids
        .map((el, i) => {
          if (el === box) return ''
          const n = [...frame.children].indexOf(el) + 1
          return `${parent}>:nth-child(${n}){grid-column:${i < index ? 1 : 3};grid-row:${i < index ? i + 2 : i - index + 1}}`
        })
        .join('\n')
      const columns = `
    body {margin:0}
    ${parent} {display:grid;grid-template-columns:1fr auto 1fr;grid-template-rows:1fr repeat(${rows},auto) 1fr;
      align-items:center;min-height:100vh;min-height:100dvh;gap:8px}
    ${game} {grid-column:2;grid-row:1/-1;margin:0 !important}
    ${parent}>:not(${game}) {justify-self:center;margin:0;max-width:92%;overflow-wrap:anywhere}
    ${parent}>h1 {font-size:1.2em}
    ${parent}>button {min-height:44px}
    ${cells}`
      function fit() {
        // Measure the original flow after rotation. Never hide overflow or
        // disable user zoom when controls or translated text need extra room.
        style.textContent = ''
        const w = root.clientWidth,
          h = root.clientHeight
        const total = frame.getBoundingClientRect().bottom
        if (total <= h && box.offsetWidth <= frame.clientWidth) return
        const wide = rows && w >= 540 && w >= h * 1.2 && total > h
        const sides = wide ? Math.min(304, w * 0.46) : Math.max(0, w - frame.clientWidth)
        const above = wide ? 0 : Math.max(0, total - box.offsetHeight)
        const scale = Math.max(
          0.25,
          Math.min(1, (w - sides - 4) / box.offsetWidth, (h - above - 8) / box.offsetHeight),
        )
        style.textContent =
          `${game}{zoom:${scale};margin-inline:auto !important}${game}>canvas{display:block}` +
          (wide ? columns : '')
      }
      fit()
      window.addEventListener('resize', fit)
    }),
  { once: true },
)
