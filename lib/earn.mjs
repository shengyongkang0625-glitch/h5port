import path from 'node:path'
import fs from 'node:fs'
import { assert, hash, atomic, local } from './core.mjs'
import { source, ruleCheck, incentives } from './incentives.mjs'
import { catalog, attachProbe, propose } from './discover.mjs'
import { orderProof } from './order-proof.mjs'
import { businessProof } from './opportunity.mjs'
import { playMini, miniRoute } from './play-mini.mjs'

function integer(raw, lo, hi, msg) {
  const n = Number(raw)
  assert(
    /^\d+$/.test(String(raw)) && Number.isSafeInteger(n) && n >= lo && n <= hi,
    msg + ' 应为 ' + lo + ' 到 ' + hi + ' 的整数',
  )
  return n
}
export function actions(str) {
  if (!str) return []
  return str
    .trim()
    .split(/[\s+]+/)
    .map((s) => {
      const m = /^(\d+),(\d+)(?:[~>](\d+),(\d+))?(?:@(\d+))?$/.exec(s)
      assert(m, '点按写成 "195,430@500"，拖动写成 "190,600~190,200@500"，多个动作用 + 分开')
      const a = [+m[1], +m[2]],
        wait = m[5] === undefined ? 440 : +m[5]
      return m[3] ? { drag: [a, [+m[3], +m[4]]], duration: 460, wait } : { tap: a, wait }
    })
}
const gameOver =
  /try again|play again|run again|game\s*over|挑战失败|游戏结束|本局结束|你输了|再来一次|you lost|defeat/i
function amountDefault(c, item) {
  if (c.kind !== 'coins') return 1
  const prices = item.finalLabels
    .flatMap((s) =>
      [...s.matchAll(/(?:cost|price|unlock|价格|花费|解锁)[\s:：$]*(\d{1,4})\b(?![,，.]\d)/gi)].map(
        (m) => +m[1],
      ),
    )
    .filter((n) => n > 0 && n <= 500)
  return prices.length ? Math.min(...prices) : 10
}
// A visible DOM control has a box. On Canvas we only have the text origin.
export function matchTap(row, word, w, h) {
  const start =
    /^(?:[▶►▷⏵]\s*)?(?:run|play|start|start game|start running|play now|开始|开始游戏|进入游戏|立即开始)$/i
  const text = (s) => s.replace(/^[\s\[【]+|[\s\]】]+$/g, '').trim()
  const test = (s) =>
    typeof word === 'function'
      ? word(s)
      : word === 'start'
        ? start.test(text(s))
        : text(s).toLowerCase() === word.toLowerCase()
  const visible = (p) => p.x >= 1 && p.y >= 1 && p.x < w && p.y < h
  const buttons = (row.nodes || [])
    .filter((n) => n.tag === 'button' && test(n.text))
    .map((n) => ({ x: Math.floor(n.x + n.width / 2), y: Math.floor(n.y + n.height / 2) }))
    .filter(visible)
  const hits = buttons.length ? buttons : (row.textPoints || []).filter((p) => test(p.text) && visible(p))
  if (
    !hits.length &&
    word === 'start' &&
    row.finalLabels?.some((s) =>
      /(?:tap(?:\s+\w+){0,2}\s+(?:to\s+|se\s+)?start|点击(?:屏幕)?开始)/i.test(s),
    )
  )
    return [Math.floor(w / 2), Math.floor(h / 2)]
  if (hits.length === 1) return [hits[0].x, hits[0].y]
}
function freeAnchor(row, width, height) {
  const w = Math.min(172, Math.max(116, width * 0.44))
  return ['bottom-right', 'top-right', 'bottom-left', 'top-left']
    .map((anchor) => {
      const x = anchor.endsWith('right') ? width - 8 - w : 8,
        y = anchor.startsWith('top') ? 12 : height - 54
      const conflict = row.nodes.filter(
        (n) =>
          n.tag !== 'canvas' &&
          (n.tag === 'button' || n.text) &&
          n.x < x + w &&
          n.x + n.width > x &&
          n.y < y + 42 &&
          n.y + n.height > y,
      )
      const marks = (row.textPoints || []).filter(
        (p) => p.x >= x - 40 && p.x <= x + w + 40 && p.y >= y - 14 && p.y <= y + 58,
      )
      return {
        anchor,
        score: marks.length + conflict.reduce((s, n) => s + (n.tag === 'button' ? 5 : 1), 0),
      }
    })
    .sort((a, b) => a.score - b.score)[0]
}
export function evaluateActivation(result, c, opts, after) {
  const proofs = []
  for (const r of result.items.filter((t) => t.ad === 'reward')) {
    const ev = r.history[0],
      key = c.key
    const check = {
      channel: r.channel,
      key,
      grantVerified: r.ok,
      previous: ev?.before?.[key],
      credited: ev?.after?.[key],
      final: r.final?.[key],
    }
    check.decreased = !!(
      r.ok &&
      after.length &&
      (Number.isSafeInteger(check.final) || (opts.autoShop && Number.isFinite(check.final))) &&
      check.final >= 0 &&
      check.final < check.credited
    )
    check.debitObserved = !!(
      check.decreased &&
      c.debit &&
      (c.bind.capacity ||
        r.debits?.some(
          (v) => v < check.credited && (v === check.final || (opts.autoShop && v <= check.final)),
        ))
    )
    const bad = []
    if (!r.ok) bad.push(r.error || '未拿到有效回执')
    else if (c.kind === 'revive') {
      check.retained = (c.bind.watch || [])
        .filter((k) => /score$/i.test(k))
        .every((k) => ev.before[k] === ev.after[k])
      check.overlayWasVisible = (r.proof?.labels || []).some((x) => gameOver.test(x))
      check.overlayRemains = r.labels?.some((x) => gameOver.test(x))
      check.framesAfter = r.frames - r.proof.frames
      if (
        check.overlayRemains ||
        !check.retained ||
        check.final < 1 ||
        r.final?.[c.pair.k] !== c.pair.on ||
        !(check.framesAfter >= 2)
      )
        bad.push('复活后仍有结算提示、未保持原局分数或未恢复运行')
    } else if (check.decreased && !check.debitObserved)
      bad.push('检测到重置或未知扣减，没有原游戏消费逻辑的证据')
    else if (opts.spend && !check.debitObserved)
      bad.push('操作后没有观察到已发字段扣减，请检查 --after 的操作与等待时间')
    check.ok = !bad.length
    check.errors = bad
    proofs.push(check)
  }
  return proofs
}
export async function earn(p, db, action = 'auto', opts = {}) {
  assert(
    ['scan', 'auto', 'coins', 'item', 'life', 'revive'].includes(action),
    '用法 earn scan|auto|coins|item|life|revive，详见 docs/earn.md',
  )
  const targets = p.targets.filter((t) => ['wechat', 'toutiao'].includes(t))
  assert(
    targets.length &&
      p.cfg.portable &&
      !p.cfg.canvas &&
      !p.cfg.canvasRoot &&
      targets.every((t) => !p.cfg.channels[t].project),
    '需要 convert 生成的原始 H5 项目，目标为 wechat,toutiao',
  )
  assert(!opts.to || targets.length === p.targets.length, '仅可选择微信、抖音小游戏')
  assert(!p.cfg.lobby, '请从原始 H5 直接 convert，不开启入口大厅')
  assert(!opts.apply || action !== 'scan', 'scan 只读，请选择明确的权益或 auto')
  assert(!opts.apply || !p.cfg.incentive, '已有规则，不能覆盖。需要换方案时先执行 incentives clear')
  // Scan each selected host independently. Keep the first view for callers
  // using the original single-host shape, and return all results explicitly.
  if (action === 'scan' && targets.length > 1) {
    const items = []
    for (const channel of targets) {
      const result = await earn({ ...p, targets: [channel] }, db, action, { ...opts, to: channel })
      items.push(result)
    }
    return { ...items[0], items, ok: items.every((r) => r.ok),
      matched: items.some((r) => r.matched), primaryChannel: targets[0],
      mode: '本机模拟，未请求广告。各端结果见 items，顶层 view 和 offers 仅代表首个渠道。' }
  }
  const screen = /^(\d+)x(\d+)$/.exec(
    opts.screen || (p.cfg.orientation === 'portrait' ? '390x844' : '844x390'),
  )
  assert(screen, '--screen 如 390x844')
  const named = opts.before && !/^\s*\d+\s*,/.test(opts.before) ? opts.before.trim() : null
  const before = p.exploring?.before || (named ? [] : actions(opts.before)),
    after = p.exploring?.after || actions(opts.after)

  const src = await source(p)
  const route = miniRoute({
    width: +screen[1],
    height: +screen[2],
    startup: integer(
      opts.startup ?? (['creator3', 'cocos', 'laya'].includes(src.kind) ? 3400 : 1200),
      100,
      20000,
      '--startup',
    ),
    steps: before,
  })
  const cfg = structuredClone(p.cfg)
  delete cfg.incentive
  delete cfg.earnStamp
  const first = targets[0]
  let models = []
  const probe = (js) => {
    if (src.kind === 'creator3') return js
    models = catalog(js)
    return attachProbe(js, models)
  }
  const run = async () => (await playMini({ ...p, targets: [first], cfg, probe }, db, route)).items[0]
  let row = await run()
  let missed = false
  if (named && row?.status !== 'failed') {
    const tap = matchTap(row, named, route.width, route.height)
    if (!tap) missed = true
    else {
      before.push({ tap, wait: 850 })
      route.steps = [...before]
      row = await run()
    }
  }
  const base = {
    ok: false,
    actions: before,
    engine: src.engine ? 'phaser' : src.kind || 'web',
    mode: '本机模拟，未请求真实广告。默认不修改配置。',
    channel: first,
    view: {
      width: route.width,
      height: route.height,
      start: row?.before,
      shot: row?.path,
      // shot is project-relative for API consumers. screenshot is ready to
      // open from the caller's directory even when using --root elsewhere.
      screenshot: row?.path ? path.relative(process.cwd(), path.join(p.root, row.path)) : undefined,
      labels: row?.finalLabels?.slice(-32),
      buttons: row?.nodes?.filter((n) => n.tag === 'button' || n.tag === 'a').slice(0, 30),
    },
    applied: false,
  }
  if (!row || row.status === 'failed') return { ...base, error: row?.error || '启动失败' }
  if (missed)
    return {
      ...base,
      offers: [],
      error: '未找到唯一的可见按钮 ' + named + '，请查看截图并用 --before "X,Y@600" 指定坐标。',
    }
  const offers = propose(models, row)
  base.offers = offers.map(({ bind, pair, ...r }) => ({
    ...r,
    usage: r.kind === 'revive' ? 'resume' : r.debit ? 'debit-found' : 'grant-only',
    suggestedAmount: amountDefault(r, row),
  }))
  base.next =
    offers.length ? '按渠道核对候选，再用 earn coins、life、item 或 revive。多项时加 --pick 编号。' :
      '未找到候选权益。若还在菜单，用 earn scan --before "按钮文字" 查看下一屏。无安全权益时保留免费玩法。'
  if (action === 'scan') return { ...base, ok: true, matched: offers.length > 0 }
  const filtered = offers
    .filter((c) => action === 'auto' || c.kind === action)
    .filter((c) => opts.pick === undefined || c.pick === integer(opts.pick, 1, 999, '--pick'))
  if (!filtered.length)
    return {
      ...base,
      error: '未发现已初始化、可安全识别的计数或复活条件。不会修改分数、价格、计时器或未知变量。',
    }
  if (opts.pick === undefined && filtered.length > 1 && filtered[0].weight - filtered[1].weight < 3)
    return { ...base, error: '多个权益接近，请选择业务类型或传 --pick 编号。' }
  const c = filtered[0]
  if (
    p.exploring &&
    (c.key !== p.exploring.offer.key ||
      c.bind.site !== p.exploring.offer.bind.site ||
      c.kind !== p.exploring.offer.kind)
  )
    return { ...base, error: '两次识别的目标不一致' }
  if (opts.spend && c.kind !== 'revive' && !c.debit)
    return { ...base, error: '没有识别到该权益的扣减操作。不能将开局重置或自然消失作为消费。' }
  if (opts.spend && c.kind === 'revive') throw Error('复活自动核验原局，不接受 --spend')
  const amount = integer(
    opts.amount ?? amountDefault(c, row),
    1,
    c.max ?? (c.kind === 'coins' ? 10000 : c.kind === 'revive' ? 1 : 99),
    '--amount',
  )
  if (opts.spend && !after.length) {
    const buttons = base.view.buttons.filter(
      (n) => n.x >= 0 && n.y >= 0 && n.x + n.width <= route.width && n.y + n.height <= route.height,
    )
    const matches = buttons.filter((n) => {
      const matches =
        /(?:cost|price|unlock|价格|花费|解锁|^\s*[$¥￥])[\s:：$]*(\d{1,4})\b(?:\.00)?(?![,，.]\d)/i.exec(
          n.text,
        )
      if (c.kind === 'coins') return matches && Number(matches[1]) === amount
      const word = c.key
        .split('.')
        .at(-1)
        .replace(/(?:count|left|remaining|amount)$/i, '')
        .replace(/s$/i, '')
        .toLowerCase()
      return (
        c.kind === 'item' &&
        word.length >= 3 &&
        n.text.toLowerCase().includes(word) &&
        !/(?:buy|cost|purchase|充值|购买)/i.test(n.text)
      )
    })
    if (matches.length > 1) return { ...base, error: '有多个匹配的消耗按钮，请用 --after 明确指定。' }
    const button = matches[0]
    const tap = button
      ? [Math.floor(button.x + button.width / 2), Math.floor(button.y + button.height / 2)]
      : c.kind === 'coins'
        ? matchTap(
            row,
            (text) =>
              Number(
                /(?:unlock|解锁|price|价格|cost|花费)[\s:：$]*(\d{1,4})\b(?![,，.]\d)/i.exec(text)?.[1],
              ) === amount,
            route.width,
            route.height,
          )
        : null
    if (!tap)
      return { ...base, error: '没有找到匹配的可见消耗按钮。请按截图用 --after "X,Y@600" 指定使用动作。' }
    const label = button?.text || row.textPoints?.find((t) => t.x === tap[0] && t.y === tap[1])?.text
    base.autoUse = { tap, label }
    after.push({ tap, wait: 700 })
  }
  const anchor = freeAnchor(row, route.width, route.height)
  const rule = {
    id: 'auto-' + c.kind,
    intent: c.kind === 'revive' ? 'revive' : 'item',
    label:
      c.kind === 'revive'
        ? c.label
        : c.label + ' +' + amount + (p.exploring?.strategy === 'plant' ? ' · 重开地块' : ''),
    ...c.bind,
    ...(p.exploring?.gate || {}),
    anchor: opts.anchor || anchor.anchor,
  }
  if (!rule.set) rule.add = { [c.key]: amount }
  ruleCheck(rule)
  const trial = {
    ...route,
    steps: [
      ...before,
      {
        claim: true,
        duration: integer(opts.timeout ?? (c.kind === 'revive' ? 75000 : 2500), 100, 120000, '--timeout'),
        wait: c.kind === 'revive' ? (rule.recovery === 'scene' ? 3600 : rule.recovery ? 1510 : 550) : 360,
      },
      ...after,
    ],
  }
  const stamp = hash(JSON.stringify([src.js, rule]))
  const testCfg = { ...cfg, incentive: rule, earnStamp: stamp }
  const out = await incentives({ ...p, cfg: testCfg, targets }, db, 'test', trial, opts)
  const proofs = evaluateActivation(out, c, { ...opts, autoShop: p.exploring?.type === 'shop' }, after)
  if (p.exploring) businessProof(p.exploring, out, proofs)
  const order = p.exploring && out.ok && proofs.every((t) => t.ok) ? orderProof(p, rule, out, targets) : undefined
  const ok = (!order || order.ok) && out.ok && proofs.length === targets.length && proofs.every((v) => v.ok)
  const dir = 'earn/' + out.runId
  const write = (name, obj) =>
    atomic(local(p.root, dir + '/' + name + '.json'), JSON.stringify(obj, null, 2) + '\n')
  write('rule', rule)
  write('grant', trial)
  const result = {
    ...base,
    ok,
    selected: c.pick,
    kind: c.kind,
    rule,
    trial,
    proofs,
    files: dir,
    entryMayOverlap:
      !!anchor.score || row.finalLabels.length > row.nodes.filter((n) => n.text).length || !!opts.anchor,
    validation: out,
    ...(order ? { order, ...(!order.ok ? { error: '离线发奖订单复核失败' } : {}) } : {}),
    next: !ok
      ? '查看 proofs、validation.items 与按钮截图。未修改原项目规则。'
      : opts.apply
        ? '已接入本地配置，广告仍需平台广告位与运营开关，重新构建后生效。'
        : '本机验证已通过。同一命令加 --apply 可验证并绑定。',
  }
  if (ok && opts.apply) {
    assert(
      targets.length === p.all.filter((c) => ['wechat', 'toutiao'].includes(c)).length,
      '绑定前须验证项目内全部小游戏目标，去掉 --to 后重试',
    )
    const config = path.join(p.root, 'h5port.json')
    assert(
      JSON.stringify(JSON.parse(fs.readFileSync(config, 'utf8'))) === JSON.stringify(p.cfg) &&
        (await source(p)).js === src.js,
      '复测期间项目已改变，请重新运行',
    )
    atomic(config, JSON.stringify(testCfg, null, 2) + '\n')
    result.applied = true
  }
  write('result', result)
  return result
}
