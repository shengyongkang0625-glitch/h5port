const tower = /塔|建筑|建造|\btowers?\b|\bturret\b|\bbuild\b|barracks|cannon|turret|炮台|弓手/i
const upgrade = /升级|强化|改良|upgrade|level up|enhance/i
const level = /(?:\blv\.?|\blevel|等级)\s*[:.]?\s*(\d+)/i
const skip = /sell|出售|卖出|销毁|回收|重置|remove|destroy|reset|解雇|购买钻石/i
const short = (b) => ({ ...b, wait: 260 })
const label = (t) => t.text.trim().slice(0, 64)
export function progressOptions({ row, buttons, offers, route, vision }) {
  const wallet = offers.find((c) => c.kind === 'coins' && c.debit)
  if (!wallet || wallet.value <= 0) return
  const palette = buttons.filter(
    (t) =>
      t.button &&
      t.price &&
      t.price <= wallet.value &&
      !skip.test(t.text) &&
      tower.test(t.text) &&
      !upgrade.test(t.text),
  )
  if (palette.length < 2 || !vision.areas.length) return
  // Ignore obscured palette entries on a level picker.
  if ((row.finalLabels || []).some((t) => /选择关卡|choose a level|select level/i.test(t))) return
  return { wallet, tool: palette.sort((a, b) => b.price - a.price)[0], areas: vision.areas.slice(0, 3) }
}
function current(result, wallet) {
  return result.offers.find((c) => c.key === wallet.key && c.bind.site === wallet.bind.site)?.value
}
export async function boardPlan(start, read, delta, trace) {
  const options = progressOptions(start)
  if (!options) return
  const { wallet, tool, areas } = options
  const choose = await read([...start.route, short(tool)], '选择建造控件')
  if (!choose || current(choose, wallet) !== wallet.value) return
  for (const site of areas) {
    if (
      choose.buttons.some(
        (b) => b.button && Math.hypot(b.tap[0] - site.tap[0], b.tap[1] - site.tap[1]) < 40,
      )
    )
      continue
    const place = { text: '放置到候选空地', role: 'place', tap: site.tap, wait: 300 }
    const build = await read([...choose.route, place], '在画面内部尝试放置')
    if (!build) break
    const cost = wallet.value - current(build, wallet),
      diff = delta(choose, build, site.tap)
    trace.push({
      kind: 'place',
      from: choose.index,
      to: build.index,
      site,
      cost,
      price: tool.price,
      diff,
      accepted: cost === tool.price && diff?.nearTap > 0.01,
    })
    if (cost !== tool.price || !(diff?.nearTap > 0.01)) continue
    let panel = await read(
      [...build.route, { ...place, text: '查看刚放置的对象', role: 'inspect' }],
      '复点并核对对象等级',
    )
    for (let i = 0; panel && i < 4; i++) {
      if (current(panel, wallet) !== wallet.value - tool.price && i === 0) break
      const buttons = panel.buttons.filter(
        (t) => t.button && t.price && upgrade.test(t.text) && !skip.test(t.text),
      )
      const stats = panel.row.finalLabels.find((s) => level.test(s))
      const balance = current(panel, wallet)
      if (buttons.length !== 1 || !stats || !Number.isSafeInteger(balance)) break
      const up = buttons[0],
        prevLevel = Number(level.exec(stats)[1])
      if (up.price > balance) {
        const offer = panel.offers.find((c) => c.key === wallet.key && c.bind.site === wallet.bind.site)
        if (up.price - balance > 500) return
        trace.push({ kind: 'shortage', at: panel.index, level: prevLevel, price: up.price, balance })
        return {
          type: 'shop',
          strategy: 'build-upgrade',
          rank: 120,
          offer,
          target: up,
          amount: up.price - balance,
          priorLevel: prevLevel,
          reason:
            '已验证放置。当前 ' +
            label({ text: stats }) +
            '，升级需 ' +
            up.price +
            '，仅补差额 ' +
            (up.price - balance),
          ...panel,
        }
      }
      const next = await read([...panel.route, { ...short(up), role: 'upgrade' }], '用现有货币验证升级')
      if (!next) break
      const paid = balance - current(next, wallet),
        newLevel = next.row.finalLabels.some((t) => Number(level.exec(t)?.[1]) === prevLevel + 1)
      trace.push({
        kind: 'upgrade',
        from: panel.index,
        to: next.index,
        price: up.price,
        cost: paid,
        level: prevLevel,
        accepted: paid === up.price && newLevel,
      })
      if (!newLevel || paid !== up.price) break
      panel = next
    }
  }
}
export function checkUpgrade(plan, row, controls) {
  if (plan.strategy !== 'build-upgrade') return true
  const matches = (r, n) => (r.labels || []).some((s) => Number(level.exec(s)?.[1]) === n)
  return (
    matches(row, plan.priorLevel + 1) &&
    controls.every((c) => matches(c, plan.priorLevel) && !matches(c, plan.priorLevel + 1))
  )
}
