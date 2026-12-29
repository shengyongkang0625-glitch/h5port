import { checkUpgrade } from './planner.mjs'
// Classify actions from the last visible frame. No per-title recipes.
const risky =
  /[¥￥€£]|\$\s*\d|https?:|www\.|subscribe|restore|cash.?out|payment|pay.?pal|paypal|checkout|delete|restart|reboot|reset|sign\s?(?:in|up)|log\s?in|connect|redeem|donate|wallet|refill|premium|gift.?card|bitcoin|real.?money|usd|cny|充值|支付|重置|登录|分享|提现|删|联网|排行榜|赞助|watch\s+(?:an?\s+)?ad|看广告|订阅|vip\b|facebook|discord|telegram|multiplayer|online|settings|export|import|leaderboard|ad.?free/i
const strip = (v) =>
  String(v || '')
    .replace(/\s+/g, ' ')
    .trim()
export const plain = (v) =>
  strip(v)
    .replace(/^[^\p{L}\d$]+|[^\p{L}\d)]+$/gu, '')
    .toLowerCase()
export function nav(text) {
  if (risky.test(text) || text.length > 64) return
  const t = plain(text)
  if (
    /^(?:shop|store|market|workshop|garage|armory|armoury|upgrades?|boosters?|power[ -]?ups?|equipment|inventory|item store|shopkeeper|customize|skins?|weapons?|道具|道具商店|商城|商店|车库|升级|装备|背包|商场|仓库|购买道具|技能)(?:$|[ (])/i.test(
      t,
    )
  )
    return 'shop'
  if (
    /^(?:play(?: game| now)?|start(?: game| run| running| playing)?|new game|run|begin(?: adventure)?|continue|select|choose|enter|enter game|start mission|battle|fight|go|开始(?:游戏|挑战)?|继续|进入(?:游戏)?|闯关|普通模式|单人(?:模式)?|立即开始|mulai(?: lari)?|campaign|adventure|easy|classic|normal|single player|level 1|第一关|next|ok|got it|skip tutorial|知道了|跳过教程)$/.test(
      t,
    )
  )
    return 'play'
  if (/^(?:buy|purchase|unlock|购买|解锁|upgrade|升级|beli|acquire|recruit)(?:\s|$|\d)/i.test(t))
    return 'offer'
}
const itemNames = [
  [/hint|提示|线索/i, /hint|提示|线索/i],
  [/bomb|炸弹/i, /bomb|炸弹/i],
  [/shuffle|洗牌/i, /shuffle|洗牌/i],
  [/undo|撤销/i, /undo|撤销/i],
  [/potion|药水/i, /potion|heal|药水|治疗/i],
  [/skip|跳过/i, /skip|跳过/i],
  [/hammer|锤/i, /hammer|锤/i],
  [/shield|护盾/i, /shield|护盾/i],
  [/booster|boost|加速/i, /boost|加速/i],
  [/reroll|重抽/i, /reroll|重抽/i],
]
export function price(s) {
  if (
    !s ||
    s.length > 100 ||
    risky.test(s) ||
    /[¥￥€£]|\$\s*\d|\d[,.]\d{3}|\d\.(?!00\b)\d|[-−]\s*\d|%/.test(s)
  )
    return
  const explicit =
    /(?:^|[^\d.,])(\d{1,5})\s*(?:g\b|gold\b|coins?\b|credits?\b|cores?\b|金币|🪙|💰)|(?:\bx\d+|\+\d+\))\s*[:：—-]\s*(\d{1,5})\b/iu.exec(
      s,
    )
  if (explicit) {
    const n = Number(explicit[1] || explicit[2])
    return n > 0 && n <= 10000 ? n : undefined
  }
  const m =
    /(?:^|\s)(?:unlock|buy|purchase|need|price|costs?|upgrade|beli|解锁|价格|花费|购买|消耗|升级|金币|售价|🪙|💰|\$|coins?|gold)[^0-9]{0,12}(\d{1,5})\b|(?:^|\D)(\d{1,5})\s*(?:g\b|gold\b|coins?\b|credits?\b|cores?\b|金币|🪙|💰)/iu.exec(
      strip(s).replace(/^[\[\s]+/, '') + (s.endsWith('🪙') ? ' 🪙' : ''),
    )
  const n = Number(m?.[1] || m?.[2])
  if (Number.isInteger(n) && n > 0 && n <= 10000) return n
}
export function controls(row, w, h) {
  const results = []
  function add(t, x, y, node) {
    const text = strip(t)
    if (!text || text.length > 110 || risky.test(text) || !(x > 0 && x < w && y > 0 && y < h)) return
    if (
      results.some(
        (b) => plain(b.text) === plain(text) && Math.abs(b.tap[0] - x) < 26 && Math.abs(b.tap[1] - y) < 21,
      )
    )
      return
    results.push({
      text,
      tap: [Math.floor(x), Math.floor(y)],
      role:
        nav(text) ||
        (!risky.test(node?.id || '') &&
        /^(?:(?:btn|button|game)[-_])?(?:start|play|begin)(?:[-_](?:btn|button|game))?$/i.test(
          node?.id || '',
        ) &&
        /^(?:start|play|begin|enter|go|开始|进入|出发)(?:\b|游戏)/i.test(plain(text))
          ? 'play'
          : undefined),
      price: price(text),
      id: node?.id || undefined,
      source: node?.source,
      button: !!node,
    })
  }
  for (const n of row.nodes || [])
    if (n.tag === 'button' || n.tag === 'a') add(n.text, n.x + n.width / 2, n.y + n.height / 2, n)
  for (const t of row.textPoints || []) if (t.source !== 'pixi') add(t.text, t.x, t.y)
  if (
    !results.some((c) => c.role === 'play') &&
    row.finalLabels?.some(
      (s) => !risky.test(s) && /(?:tap(?:\s+\w+){0,2}\s+(?:to\s+|se\s+)?start|点击(?:屏幕)?开始)/i.test(s),
    )
  )
    add('Start', w / 2, h / 2)
  for (const b of results) {
    if (
      /^(?:zen|endless|adventure mode|休闲|经典|无尽|闯关|冒险|开始经营)$/i.test(plain(b.text)) ||
      (/^btn[-_]?guide$|^start[-_]?tutorial$/i.test(b.id || '') &&
        !/跳过|跳转|外部|更多|back/i.test(b.text))
    )
      b.role = 'play'
    if (
      plain(b.text) === '1' &&
      row.finalLabels?.some((s) => /choose (?:a )?level|select (?:a )?level|选择关卡|选择等级/i.test(s))
    )
      b.role = 'play'
    if (/^(?:click|tap|press) (?:here )?to (?:start|begin|play)$|^点击开始$/i.test(plain(b.text))) {
      b.role = 'play'
      b.tutorial = true
    }
    if (
      /^(?:expert|hard|困难|专家)$/i.test(plain(b.text)) &&
      row.finalLabels?.some((s) => /difficulty|难度/i.test(s))
    )
      b.role = 'play'
  }
  const buttons = results.filter((t) => t.button)
  if (
    row.finalLabels?.some((t) =>
      /选择关卡|select (?:a )?(?:level|stage)|choose (?:a )?(?:level|stage)/i.test(t),
    )
  ) {
    for (const b of buttons
      .filter((b) => !b.role && !b.price && !/lock|锁|🔒|返回|back|quit|exit|close/i.test(b.text))
      .slice(0, 2))
      b.role = 'play'
  }
  const pad = (code) => buttons.find((b) => b.id === 'hp-key-' + code)
  const prompt = row.finalLabels?.some(
    (s) =>
      /\b(?:click|tap) or press (?:space|enter) to (?:open|start|play|begin)\b/i.test(s) && !risky.test(s),
  )
  if (prompt)
    results.push({
      text: '点击开始',
      tap: [Math.round(w / 2), Math.round(h / 2)],
      role: 'play',
      tutorial: true,
    })
  else
    for (const label of row.finalLabels || []) {
      const match = /(?:^|[\s·])([A-Z])\s+(shop|store|inventory)\b/i.exec(label)
      const btn = match && pad('Key' + match[1].toUpperCase())
      if (btn && !risky.test(label)) results.push({ ...btn, text: match[2], role: 'shop' })
    }
  const nameInputs = (row.nodes || []).filter(
    (n) =>
      n.tag === 'input' &&
      /^(?:player[-_]?)?(?:nick[-_]?)?name(?:[-_]?(?:input|entry|field))?$/i.test(n.id || ''),
  )
  if (
    nameInputs.length === 1 &&
    row.finalLabels?.some((t) => /choose (?:your )?name|your nickname|输入昵称|玩家名|起个名字/i.test(t))
  ) {
    const n = nameInputs[0]
    const submit = buttons.find((b) => b.role === 'play' && /start|continue|ok|开始|确定/i.test(b.text))
    if (submit) {
      submit.prefix = [
        {
          tap: [Math.floor(n.x + n.width / 2), Math.floor(n.y + n.height / 2)],
          text: '聚焦本地昵称',
          wait: 180,
        },
        { action: { type: 'Guest' }, text: '试用昵称', wait: 200 },
      ]
      submit.intro = true
      for (const b of results) if (b !== submit) b.role = undefined
    }
  }
  const enter = pad('Enter'),
    down = pad('ArrowDown')
  if (enter && down) {
    const list = results.filter((t) => !t.button).sort((a, b) => a.tap[1] - b.tap[1])
    const selected = list.find((t) => /^[>▶►→]/.test(t.text))
    const choices = list.filter((t) => t.role === 'play' || t.role === 'shop' || t === selected)
    if (selected) {
      for (const [i, b] of choices.slice(choices.indexOf(selected)).entries()) {
        if (i > 3) break
        b.prefix = Array.from({ length: i }, () => down)
        b.tap = enter.tap
      }
      if (selected.price && /buy|购买|解锁/i.test(selected.text)) {
        selected.role = 'offer'
        for (const b of list) if (b !== selected && b.price) b.price = undefined
      }
    }
  }
  for (const t of row.finalLabels || []) {
    const key = /^\[([a-z])\]\s*(shop|store|inventory|商店|背包)$/i.exec(strip(t))
    if (key && pad('Key' + key[1].toUpperCase()))
      results.push({ ...pad('Key' + key[1].toUpperCase()), text: key[2], role: 'shop' })
  }
  for (const b of buttons) {
    if (b.role === 'offer' && !b.price) {
      const near = results.filter(
        (t) =>
          t.price &&
          !t.button &&
          (Math.abs(t.tap[1] - b.tap[1]) < 27 ||
            (Math.abs(t.tap[0] - b.tap[0]) < 46 && Math.abs(t.tap[1] - b.tap[1]) < 39)) &&
          Math.abs(t.tap[0] - b.tap[0]) < widthLimit(w),
      )
      if (new Set(near.map((t) => t.price)).size === 1) b.price = near[0].price
    }
  }
  return results
}
function widthLimit(w) {
  return Math.min(225, w * 0.62)
}
export function opportunities(row, offers, controls, path) {
  const plans = []
  const scope = path.at(-1)?.role
  for (const c of offers) {
    if (c.kind === 'revive' && c.pair && c.value > 0 && c.value <= 10) {
      plans.push({
        type: 'revive',
        rank: 85,
        offer: c,
        reason: '等生命耗尽和结算状态同时成立，再提供原局复活',
      })
    }
    if (!c.debit || !Number.isSafeInteger(c.value) || c.value < 0) continue
    if (c.kind === 'coins') {
      const opts = controls.filter(
        (b) =>
          b.price &&
          b.price > c.value &&
          b.price - c.value <= 500 &&
          (b.role === 'offer' ||
            (b.button && !/sell|balance|持有|出售|剩余|余额/i.test(b.text)) ||
            /unlock|解锁|purchase|升级|buy|购买|beli/i.test(b.text)),
      )
      for (const b of opts.sort((a, b) => a.price - b.price).slice(0, 3)) {
        const amount = b.price - c.value
        plans.push({
          type: 'shop',
          rank: 100 - amount / 1000 + (c.label === '资源' ? -1 : 0) + (scope === 'shop' ? 3 : 0),
          offer: c,
          target: b,
          amount,
          reason: '商品价格 ' + b.price + '，当前余额 ' + c.value + '，只补足差额 ' + amount,
        })
      }
    }
    if (c.kind === 'item' && c.value <= 6) {
      const alias = itemNames.find(([key]) => key.test(c.key) || key.test(c.label))
      const action = controls.find(
        (b) =>
          alias?.[1].test(b.text) &&
          !b.price &&
          !/cost|buy|unlock|花费|购买|解锁/i.test(b.text) &&
          (b.button || b.text.length <= 22),
      )
      if (action)
        plans.push({
          type: 'item',
          rank: 92,
          offer: c,
          target: action,
          amount: 1,
          reason: '先用完原有道具，确认耗尽后再增加一次，并使用原操作',
        })
    }
  }
  return plans.sort((a, b) => b.rank - a.rank)
}
export function placement(row, target, width, height) {
  const w = Math.min(172, Math.max(116, width * 0.44)),
    h = 42
  const spots = ['bottom-right', 'bottom-left', 'top-right', 'top-left'].map((anchor) => ({ anchor }))
  if (target?.price)
    for (const offset of [10, 90, 20, 80, 30, 70, 40, 60, 50])
      for (const side of ['right', 'left']) spots.push({ anchor: 'top-' + side, offset })
  return spots
    .map(({ anchor, offset }) => {
      const x = anchor.endsWith('right') ? width - 8 - w : 8,
        y = offset ? 12 + ((height - 66) * offset) / 100 : anchor.startsWith('top') ? 12 : height - 54
      const inside = (a, b, dx = 0, dy = 0) =>
        a >= x - dx && b >= y - dy && a < x + w + dx && b < y + h + dy
      const controls = (row.nodes || []).filter(
        (n) =>
          ['button', 'input', 'a'].includes(n.tag) &&
          n.x < x + w &&
          n.x + n.width > x &&
          n.y < y + h &&
          n.y + n.height > y,
      ).length
      const marks = (row.textPoints || []).filter((n) =>
        inside(n.x, n.y, Math.min(130, n.text.length * 5), 11),
      ).length
      const covered = target && inside(...target.tap, 18, 16)
      return {
        anchor,
        ...(offset ? { offset } : {}),
        controls,
        marks,
        score: (covered ? 1000 : 0) + controls * 20 + marks,
      }
    })
    .sort((a, b) => a.score - b.score)[0]
}
const status =
  /selected|unlocked|equip(?:ped)?\b|owned|purchased|bought|acquired|active|sold out|maxed|已选|拥有|装备中|已解锁|已购|获得|成功|dipakai|berhasil|aktif|pakai|已使用|(?:level|lv|owned|qty|持有|等级|数量|库存|you hold)\D*\d/i
const simplify = (t) => strip(t).replace(/\s/g, '').toLowerCase()
function compareLabels(a, b) {
  const old = new Set((a.labels || []).map(simplify))
  const diff = []
  for (const t of b.points || []) {
    if (
      !status.test(t.text) ||
      risky.test(t.text) ||
      /\b(?:inactive|unowned|insufficient|not\s+(?:yet\s+)?(?:owned|unlocked|equipped|active|selected|purchased)|failed|unavailable|denied|cannot)\b|未拥有|未解锁|未购买|未成功|失败|不足|未获得/i.test(
        t.text,
      )
    )
      continue
    const v = simplify(t.text)
    const at = (a.points || []).some(
      (p) => simplify(p.text) === v && Math.abs(t.x - p.x) < 12 && Math.abs(t.y - p.y) < 14,
    )
    if (!at && (!old.has(v) || /selected|equipped|已选|dipakai/i.test(t.text))) diff.push(t)
  }
  return diff
}
export function businessProof(plan, results, proofs) {
  for (const proof of proofs) {
    const group = results.items.filter((r) => r.channel === proof.channel)
    const paid = group.find((r) => r.ad === 'reward'),
      controls = group.filter((r) => r.ad !== 'reward')
    const bad = (msg) => {
      proof.ok = false
      proof.errors.push(msg)
    }
    if (!paid?.ok || controls.length !== 2 || !controls.every((r) => r.ok)) {
      bad('未完成对照分支')
      continue
    }
    const target = plan.target
    const start = paid.grantedView
    if (plan.type === 'shop') {
      const controlsIntact = controls.every((t) => t.final?.[proof.key] === t.history[0].before[proof.key])
      const changes = compareLabels(start, paid).filter(
        (t) =>
          !controls.some((c) =>
            compareLabels(c.grantedView, c).some((v) => simplify(v.text) === simplify(t.text)),
          ),
      )
      const adjacent = changes.filter((t) => Math.abs(t.y - target.tap[1]) < 100)
      const balanceLabels = (start.labels || []).filter(
        (t) =>
          /^(?:coins?|wallet|gold|credits?|余额|金币|purse|资金)\s*[:：]?\s*(?:💰|🪙)?\s*\d+(?:\s*(?:g|💰|🪙))?$/iu.test(
            t.trim(),
          ) ||
          (plain(t).split(' ')[0] === proof.key.split('.').at(-1).toLowerCase() && /\s\d+$/.test(t)),
      )
      const visible = balanceLabels.map((t) => Number(t.match(/\d+/)[0]))
      proof.balanceUI = !visible.length
        ? 'not-observed'
        : visible.includes(proof.credited)
          ? 'updated'
          : visible.includes(proof.previous)
            ? 'stale'
            : 'ambiguous'
      proof.balanceLabels = balanceLabels
      const nowButton = start.buttons?.find(
        (b) =>
          target.tap[0] >= b.x &&
          target.tap[0] < b.x + b.width &&
          target.tap[1] >= b.y &&
          target.tap[1] < b.y + b.height,
      )
      if (nowButton?.text && nowButton.text.length <= 90) proof.buttonAfterGrant = strip(nowButton.text)
      if (!checkUpgrade(plan, paid, controls)) bad('升级后等级未增加或两条对照的等级发生变化')
      proof.cost = target.price
      proof.balanceAtPurchase = paid.debits?.[0]
      proof.controlBlocked = controlsIntact
      proof.effect = (adjacent.length ? adjacent : changes).map((t) => t.text).slice(0, 5)
      if (plan.strategy === 'plant') {
        proof.growth = paid.growth
        const count = (t) => (t.growth?.[0] === 1 ? t.growth[1] : null)
        if (count(paid) !== 2 || !controls.every((t) => count(t) === 1))
          bad('存档中没有唯一的同类新增地块，或对照也有变化')
        else proof.effect = ['同一种子的已播地块 1 → 2']
      }
      if (
        !controlsIntact ||
        proof.previous !== plan.offer.value ||
        proof.credited !== target.price ||
        !proof.debitObserved ||
        proof.credited - (paid.debits?.[0] ?? proof.final) !== target.price ||
        !proof.effect.length
      )
        bad('购买未同时满足两条对照不扣款、原价扣款和新获得权益的界面变化')
      const restart = paid.restored
      proof.persistence = !restart
        ? 'no-store'
        : !restart.healthy
          ? 'unavailable'
          : (adjacent.length ? adjacent : changes).some((t) =>
                restart.points.some(
                  (p) =>
                    simplify(t.text) === simplify(p.text) &&
                    ((Math.abs(t.y - p.y) < 15 && Math.abs(t.x - p.x) < 25) ||
                      (!start.labels.some((q) => simplify(q) === simplify(t.text)) &&
                        restart.points.filter((q) => simplify(t.text) === simplify(q.text)).length === 1)),
                ),
              )
            ? 'visible-again'
            : 'not-confirmed'
    } else if (plan.type === 'item') {
      proof.emptyBefore = proof.previous === 0
      const used = (paid.labels || []).filter(
        (t) =>
          /hint\s*\d+\s*[:：]|提示.*[:：]|shuffle[ds]|已使用|revealed|used\b/i.test(t) &&
          !start.labels.includes(t),
      )
      proof.effect = used.filter((s) => !controls.some((c) => c.labels?.includes(s))).slice(0, 3)
      proof.controlEmpty = controls.every((c) => c.final?.[proof.key] === 0)
      const usedMarker = (row) =>
        row.effectTrace?.some(
          (t, i, a) => i > 0 && a[i - 1].markers === 0 && t.markers > 0 && a[i - 1].value > t.value,
        )
      if (paid.effectTrace) proof.effectTrace = paid.effectTrace
      if (
        paid.visualHints > 0 &&
        (paid.effectTrace
          ? usedMarker(paid) && controls.every((c) => !usedMarker(c))
          : controls.every((c) => c.visualHints === 0))
      )
        proof.effect.push('新增可见提示标记 ' + paid.visualHints + ' 个')
      if (!proof.effect.length || !proof.controlEmpty) bad('缺少区别于对照组的道具使用效果')
      if (!proof.emptyBefore || !proof.debitObserved || proof.final !== 0)
        bad('没有在原次数耗尽后使用新增道具')
    } else if (plan.type === 'revive') {
      const pair = plan.offer.pair
      proof.scoreFields = (plan.offer.bind.watch || []).filter((k) => /score$/i.test(k))
      proof.scoreRetained = proof.scoreFields.length ? proof.retained : null
      proof.recovery = plan.gate?.recovery
      if (proof.recovery && paid.protectedNow !== false) bad('复活后未观察到保护期结束')
      proof.controlStillOver = controls.every(
        (c) => c.final?.[pair.k] === pair.off && c.final?.[proof.key] === 0,
      )
      if (!proof.controlStillOver || proof.framesAfter < 5 || proof.previous !== 0)
        bad('复活失败分支未停留在结算态或游戏没有继续')
    }
  }
  return proofs
}
