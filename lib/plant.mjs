// A price belongs to a named seed. Ignore the preview of today's resale
// value, which may change each time we reopen the game.
export function product(text) {
  const m = /^([\p{L}\d-]{1,18})\s+(种子|seeds?)\s*[:：]?\s*(\d{1,4})\s*(金币|gold|coins?)(?=\s|$)/iu.exec(
    text,
  )
  if (!m || /[¥￥€$]|删除|充值|支付|现金|实付|付费|购买钻石|checkout|cash|pay|subscribe/i.test(text)) return
  return { prefix: m[0], price: Number(m[3]), name: m[1] }
}
export async function plantPlan(start, grid, read, trace) {
  const wallet = start.offers.find((c) => c.kind === 'coins' && c.debit && c.value > 0)
  if (!wallet || !grid || grid.colors !== 1) return
  const plot = (i) => ({ tap: [grid.x[i], grid.y[0]], text: '选取空地 ' + (i + 1), wait: 380 })
  const balance = (s) => s?.offers.find((c) => c.key === wallet.key && c.bind.site === wallet.bind.site)
  const screen = await read([...start.route, plot(0)], '从重复格子寻找地块菜单')
  if (balance(screen)?.value !== wallet.value) return
  const products = (s) =>
    s.buttons
      .filter((t) => t.button && product(t.text) && !start.buttons.some((u) => u.text === t.text))
      .map((t) => ({ ...t, ...product(t.text) }))
      .filter((t) => t.price > 0)
  const choice = products(screen)
    .filter((t) => t.price <= wallet.value && t.price * 2 > wallet.value)
    .sort((a, b) => b.price - a.price)[0]
  if (!choice) return
  const paid = await read(
    [...screen.route, { ...choice, text: '播种 ' + choice.name, wait: 540 }],
    '核对首块地种子成本',
  )
  if (balance(paid)?.value !== wallet.value - choice.price || products(paid).length) return
  const next = await read([...paid.route, plot(1)], '在另一地块复查同一种子的价格')
  const offer = balance(next)
  if (!offer || offer.value !== wallet.value - choice.price) return
  const options = products(next).filter((t) => t.prefix === choice.prefix)
  if (options.length !== 1) return
  const target = options[0],
    amount = target.price - offer.value
  if (amount <= 0 || amount > 500) return
  trace.push({
    kind: 'plant',
    from: start.index,
    to: next.index,
    price: target.price,
    balance: offer.value,
    grid: { x: grid.x, y: grid.y },
    accepted: true,
  })
  return {
    ...next,
    type: 'shop',
    strategy: 'plant',
    rank: 114,
    offer,
    target,
    amount,
    reason: '首块地已扣 ' + target.price + '。第二块地同一种子还差 ' + amount,
  }
}
// Only aggregate counts leave the simulator. A single nonempty string in a
// repeated record array identifies a potential saved item. Reject ambiguity.
export function growth(before, after) {
  const groups = (entries) => {
    const out = new Map()
    for (let [id, v] of entries || []) {
      if (typeof v === 'string')
        try {
          v = JSON.parse(v)
        } catch {
          continue
        }
      if (!v || typeof v !== 'object') continue
      for (const [k, rows] of Object.entries(v)) {
        if (
          !Array.isArray(rows) ||
          rows.length < 3 ||
          rows.length > 1024 ||
          !rows.every((r) => r && typeof r === 'object' && !Array.isArray(r))
        )
          continue
        for (const key of Object.keys(rows[0]).slice(0, 30)) {
          const vals = rows.map((r) => r[key])
          if (!vals.every((x) => x == null || typeof x === 'string')) continue
          const items = vals.filter(Boolean)
          if (items.length && new Set(items).size === 1)
            out.set(JSON.stringify([id, k, key, items[0]]), vals.map(Boolean))
        }
      }
    }
    return out
  }
  const a = groups(before),
    b = groups(after),
    pairs = []
  for (const [k, prev] of a) {
    const now = b.get(k)
    if (!now || now.length !== prev.length || prev.some((x, i) => x && !now[i])) continue
    pairs.push([prev.filter(Boolean).length, now.filter(Boolean).length])
  }
  return pairs.length === 1 ? pairs[0] : null
}
