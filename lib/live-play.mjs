import { walk } from './grid-walk.mjs'
import { seek, coins } from './seek.mjs'
import { PNG } from 'pngjs'
import { readBoard, bestMove, mirrors } from './visual-board.mjs'
import { controls } from './opportunity.mjs'
const center = (n) => [Math.round(n.x + n.width / 2), Math.round(n.y + n.height / 2)]
const ratio = /^(\d+)\s*\/\s*(\d+|∞)$/
const funds = /^(?:金币|coins?|gold)\s*[:：]?\s*(\d+)$/i
const moveText = /^(?:moves?|步数|剩余步数)\s*[:：]?\s*(\d+)$/i
const seeds = /(?:种子|seeds?)\s*[:：]?\s*(\d+)\s*(?:金币?|coins?|gold)/i
function number(labels, re) {
  const m = labels.map((s) => re.exec(s.trim())).filter(Boolean)
  if (m.length === 1) return Number(m[0][1])
}
export function intent(labels, locked, nodes = []) {
  const all = labels.join(' ')
  if (
    /https?:|sign in|log in|delete|充值|提现|支付|实名认证|付款|付款码|订阅|购买钻石|￥|checkout|payment|cash out|收款/i.test(
      all,
    )
  )
    return
  if (locked && nodes.some((n) => n.id === 'hp-touch-fire')) return 'fps'
  if (
    labels.some((s) => /keys?\s*1[-–]\d+\s+buy\s+\d+/i.test(s)) &&
    labels.some((s) => /stock\s*[×x]\s*\d+/i.test(s))
  )
    return 'stock'
  if (nodes.some((n) => n.id === 'hp-key-ArrowUp') && Number.isFinite(coins(labels))) return 'seek'
  if (
    ['Enter', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].every((code) =>
      nodes.some((n) => n.id === 'hp-key-' + code),
    ) &&
    nodes.every((n) => !['input', 'button'].includes(n.tag) || n.id?.startsWith('hp-key-')) &&
    !/shop|store|buy|confirm|购买|商店|重置|清空|删除|网络|restore|subscribe|reset|\$|pay|充值/i.test(all)
  )
    return 'walk'
  if (/mirror|镜子|反射镜/i.test(all) && /moves?|步数/i.test(all)) return 'reflect'
  if (labels.filter((t) => seeds.test(t)).length >= 2 && number(labels, funds) > 0) return 'plant'
  if (number(labels, moveText) > 0 && number(labels, ratio) === 0) return 'swap'
}
const goals = {
  walk: '从方向键进入地图并绕开障碍靠近孤立目标',
  stock: '根据商品编号、单价和原库存验证进货',
  fps: '移动、转向、开火',
  reflect: '识别镜面并改变光路',
  plant: '从空地打开种子菜单并播种',
  swap: '定位棋盘并交换相邻图块',
}
export async function livePlay({ page, touch, shot, width: w, height: h }) {
  const read = () => page.evaluate(() => window.__mini.read())
  const frame = async () => PNG.sync.read(await page.screenshot())
  const wait = (ms) => page.waitForTimeout(ms)
  const base = await read(),
    labels = base.finalLabels
  const kind = intent(labels, base.touchControls?.locked, base.nodes)
  if (kind === 'seek') return seek({ page, touch, shot, width: w, height: h })
  if (!kind) return
  const result = { kind, goal: goals[kind], ok: false, steps: [], beforeLabels: labels.slice(0, 50) }
  const tap = async (point, ms = 420) => {
    result.steps.push({ tap: point, wait: ms })
    await page.touchscreen.tap(...point)
    await wait(ms)
  }
  const hold = async (point, duration, until) => {
    result.steps.push({ ...(until ? { drag: [point, until] } : { hold: point }), duration, wait: 120 })
    await touch('touchStart', point)
    try {
      if (until)
        for (let k = 1; k <= 8; k++) {
          await wait(duration / 8)
          await touch(
            'touchMove',
            point.map((v, i) => v + ((until[i] - v) * k) / 8),
          )
        }
      else await wait(duration)
    } finally {
      await touch('touchEnd')
    }
    await wait(120)
  }
  try {
    await wait(500)
    result.before = await shot('mini-decision')
    if (kind === 'walk') return await walk({ base, tap, hold, shot, frame, wait, result })
    if (kind === 'stock') {
      const hint = /keys?\s*1[-–](\d+)\s+buy\s+(\d+)/i.exec(labels.join(' '))
      const stock = (s) => Number(/stock\s*[×x]\s*(\d+)/i.exec(s)?.[1])
      const amount = (ls) =>
        Number(/^coins?\s*(\d+)c\b/i.exec(ls.find((t) => /^coins?\s*\d+c\b/i.test(t)))?.[1])
      const options = []
      for (let i = 0; i < labels.length; i++) {
        const row = /^([1-9])\.\s+(.+)/.exec(labels[i])
        if (!row || Number(row[1]) > Number(hint[1])) continue
        const cost = Number(/^(\d+)c$/i.exec(labels[i + 2])?.[1]),
          before = stock(labels[i + 1])
        const pad = base.nodes.find((n) => n.id === 'hp-key-Digit' + row[1])
        if (pad && Number.isFinite(before) && cost > 0 && cost <= amount(labels))
          options.push({ name: labels[i], before, cost, tap: center(pad), index: row[1] })
      }
      const choice = options.sort((a, b) => a.cost - b.cost)[0]
      if (!choice) return { ...result, error: '无法核对有库存、真实标价和快捷键的商品' }
      result.choice = choice
      await tap(choice.tap, 520)
      const next = (await read()).finalLabels,
        index = next.indexOf(choice.name),
        after = stock(next[index + 1])
      result.ok =
        index >= 0 &&
        after === choice.before + Number(hint[2]) &&
        amount(labels) - amount(next) === choice.cost
      result.outcome =
        '库存 ' +
        choice.before +
        ' → ' +
        (Number.isFinite(after) ? after : '未知') +
        '，金币 ' +
        amount(labels) +
        ' → ' +
        amount(next)
    } else if (kind === 'fps') {
      const move = base.nodes.find((n) => n.id === 'hp-key-KeyW'),
        fire = base.nodes.find((n) => n.id === 'hp-touch-fire')
      const ammo = number(labels, ratio)
      if (!move || !fire || !ammo) return { ...result, error: '缺少可见方向键、开火键或唯一弹药计数' }
      await hold(center(move), 680)
      const point = (x) => [Math.round(x * w), Math.round(0.44 * h)]
      await hold(point(0.62), 360, point(0.82))
      result.middle = await shot('mini-turn')
      await hold(center(fire), 780)
      const after = await read(),
        count = number(after.finalLabels, ratio),
        a = base.touchControls,
        b = after.touchControls
      result.signals = { before: a, after: b }
      result.ok = !!(
        b?.locked &&
        b.moves > a.moves &&
        b.shots > a.shots &&
        b.lookX !== a.lookX &&
        count < ammo
      )
      result.outcome = '弹药 ' + ammo + ' → ' + (count ?? '未读到') + '，仅核对方向输入、转向输入和耗弹'
    } else if (kind === 'reflect') {
      const candidates = mirrors(await frame())
      result.diagonals = candidates
      if (!candidates.length) return { ...result, error: '未定位到镜面' }
      const prior = labels.findIndex((s) => /^(?:moves?|步数)$/i.test(s)),
        old = number(labels, ratio)
      if (prior < 0 || !Number.isFinite(old)) return { ...result, error: '无法读取初始步数或目标' }
      await tap(candidates[0].tap, 950)
      const next = (await read()).finalLabels,
        count = number(next, ratio),
        i = next.indexOf(labels[prior])
      result.ok =
        i >= 0 &&
        Number(next[i + 1]) === Number(labels[prior + 1]) + 1 &&
        count > old &&
        next.some((s) => /perfect|complete|next level|下一关|成功|通关/i.test(s))
      result.outcome =
        '目标 ' + old + ' → ' + (count ?? '未知') + '，' + (result.ok ? '已出现过关提示' : '未证实过关')
    } else {
      const grid = readBoard(await frame())
      if (!grid) return { ...result, error: '未找到足够多的等距格子' }
      result.grid = grid
      if (kind === 'swap') {
        const choice = bestMove(grid)
        if (!choice) return { ...result, error: '未找到形成三连的相邻交换' }
        result.choice = choice
        await hold(choice.from, 220, choice.to)
        await wait(1150)
        if (number((await read()).finalLabels, moveText) === number(labels, moveText)) {
          await tap(choice.from, 180)
          await tap(choice.to, 1300)
        }
        // Count-up animations and cascades continue after the gesture.
        // Require three stable nonzero samples or leave the effect unverified.
        let lastScore = 0,
          stable = 0
        for (let n = 0; n < 22 && stable < 3; n++) {
          await wait(190)
          const score = number((await read()).finalLabels, ratio)
          stable = score > 0 && lastScore === score ? stable + 1 : 0
          lastScore = score
        }
        const after = (await read()).finalLabels,
          s = number(after, ratio),
          m = number(after, moveText)
        result.ok =
          stable === 3 && s === lastScore && s > number(labels, ratio) && m === number(labels, moveText) - 1
        result.outcome =
          '得分 ' +
          number(labels, ratio) +
          ' → ' +
          (s ?? '未知') +
          '，剩余步数 ' +
          number(labels, moveText) +
          ' → ' +
          (m ?? '未知')
      } else {
        if (grid.colors !== 1) return { ...result, error: '地块已分化，无法确认空地' }
        const old = number(labels, funds)
        await tap([grid.x[0], grid.y[0]])
        const popup = await read()
        result.middle = await shot('mini-options')
        const list = controls(popup, w, h)
          .filter((b) => b.button && seeds.test(b.text) && !base.nodes.some((n) => n.text === b.text))
          .map((b) => ({ ...b, cost: Number(seeds.exec(b.text)[1]) }))
          .filter((b) => b.cost > 0 && b.cost <= old)
          .sort((a, b) => a.cost - b.cost)
        if (!list.length) return { ...result, error: '没有新出现且可负担的播种选项' }
        result.choice = list[0]
        await tap(list[0].tap, 500)
        const last = await read(),
          now = number(last.finalLabels, funds)
        result.ok =
          now === old - list[0].cost &&
          !last.nodes.some((n) => n.text === list[0].text) &&
          last.finalLabels.some((t) => t.trim() === '-' + list[0].cost || /已播种|planted/i.test(t))
        result.outcome = '种子价格 ' + list[0].cost + '，金币 ' + old + ' → ' + (now ?? '未知')
      }
    }
  } catch (e) {
    result.error = e.message.slice(0, 180)
  }
  return result
}
