import { parse } from './vendor/acorn.mjs'
import { walk } from './modules.mjs'
import { plantPlan } from './plant.mjs'
import { PNG } from 'pngjs'
import { readBoard } from './visual-board.mjs'
import { intent, livePlay } from './live-play.mjs'
import { scanFrame, visualChange } from './vision.mjs'
import { boardPlan } from './planner.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { init, collectFiles, assert, project, atomic, hash } from './core.mjs'
import { open } from './store.mjs'
import { defaults } from './catalog.mjs'
import { listing } from './listing.mjs'
import { batch } from './release.mjs'
import { source } from './incentives.mjs'
import { earn } from './earn.mjs'
import { page, payload } from './board.mjs'
import { catalog, attachProbe, propose } from './discover.mjs'
import { exploreView } from './explore-view.mjs'
import { incomeProof } from './income-proof.mjs'
import { playMini, recordPreview } from './play-mini.mjs'
import { controls, opportunities, placement, plain } from './opportunity.mjs'

const write = (root, file, data) => atomic(path.join(root, file), JSON.stringify(data, null, 2) + '\n')
export function dimensions(files, { bundles = false } = {}) {
  const html = files.get('index.html')?.toString() || ''
  const list = []
  let mouseLook = false
  function consider(a, b, priority) {
    const w = +a,
      h = +b
    if (w >= 240 && h >= 240 && w <= 4096 && h <= 4096) list.push({ w, h, priority })
  }
  for (const [tag] of html.matchAll(/<canvas\b[^>]*>/gi))
    consider(/\bwidth\s*=\s*["']?(\d+)/i.exec(tag)?.[1], /\bheight\s*=\s*["']?(\d+)/i.exec(tag)?.[1], 5)
  for (const [k, b] of files) {
    if (bundles && /(?:^|\/)settings(?:\.[\w-]+)?\.json$/i.test(k) && b.length < 2 * 1024 * 1024) {
      try {
        const settings = JSON.parse(b.toString())
        const size = settings?.designResolution ?? settings?.screen?.designResolution
        if (size) consider(size.width, size.height, 6)
      } catch {}
    }
    if (!/\.(?:html?|[cm]?js)$/i.test(k) || b.length > (bundles ? 6 * 1024 * 1024 : 500000)) continue
    const t = b.toString()
    // A numeric stage initializer is stronger evidence than example sizes
    // in an engine library or an orientation meta tag in a web template.
    if (bundles && /\bLaya\s*\.\s*init\s*\(\s*\d/.test(t)) {
      const sources = /\.html?$/i.test(k)
        ? [...t.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map((m) => m[1])
        : [t]
      for (const source of sources) {
        try {
          walk(parse(source, { ecmaVersion: 'latest', sourceType: 'module' }), (n) => {
            if (
              n.type !== 'CallExpression' ||
              n.callee?.type !== 'MemberExpression' ||
              n.callee.computed ||
              n.callee.object.name !== 'Laya' ||
              n.callee.property.name !== 'init'
            )
              return
            const [w, h] = n.arguments
            if (typeof w?.value === 'number' && typeof h?.value === 'number') consider(w.value, h.value, 8)
          })
        } catch {}
      }
    }
    if (/\b(?:requestPointerLock|pointerLockElement)\b/.test(t)) mouseLook = true
    for (const m of t.matchAll(
      /\b((?:(?:GAME|BASE|CANVAS|SCREEN|DESIGN|WORLD)_?)?)(W(?:IDTH)?)\s*[:=]\s*(\d{3,4})\b.{0,60}?\b\1H(?:EIGHT)?\s*[:=]\s*(\d{3,4})\b/gis,
    ))
      consider(m[3], m[4], m[1] ? 4 : 2)
  }
  const best = list.sort((a, b) => b.priority - a.priority || b.w * b.h - a.w * a.h)[0]
  const landscape = best
    ? best.w > best.h
    : mouseLook ||
      (/keydown/.test(html) && /innerWidth/.test(html)) ||
      /orientation\s*:\s*landscape|landscape(?:-primary)?["']\)/i.test(html)
  return {
    orientation: landscape ? 'landscape' : 'portrait',
    ...(mouseLook ? { warning: '检测到鼠标锁定操作，需核对触屏移动、转向和攻击。' } : {}),
    size: best ? [best.w, best.h] : null,
    width: landscape ? 844 : 390,
    height: landscape ? 390 : 844,
  }
}
const step = (button, wait = button.wait || 520) =>
  button.action ? { ...button.action, wait } : { tap: button.tap, wait }
const summary = (r) => ({
  ok: r.ok,
  error: r.error || r.proofs?.flatMap((p) => p.errors).join(' · ') || undefined,
  files: r.files,
  proofs: r.proofs,
})
export async function investigate(p, db, record, { apply = false } = {}) {
  const src = await source(p)
  record.engine = src.engine
    ? 'phaser'
    : src.kind || (/\bWebGLRenderer\b/.test(src.js) && /\bPerspectiveCamera\b/.test(src.js) ? 'three' : 'web')
  let models = []
  const probe = (js) => {
    if (src.kind === 'creator3') return js
    models = catalog(js)
    return attachProbe(js, models)
  }
  const launch = {
    width: record.viewport.width,
    height: record.viewport.height,
    startup: ['creator3', 'cocos', 'laya'].includes(src.kind) ? 3400 : 1200,
  }
  const q = { ...p, targets: [p.targets[0]], probe, fixedBuild: new Map() }
  const run = async (steps) => (await playMini(q, db, { ...launch, steps })).items[0]
  record.launch = launch
  const queue = [[]],
    seen = new Set(),
    plans = [],
    enqueued = new Set()
  const { width, height } = launch
  record.planning = []
  const shotFile = (r) => (r.path ? path.join(p.root, r.path) : null)
  const delta = (a, b, tap) => visualChange(shotFile(a.row), shotFile(b.row), tap, width, height)
  async function read(route, goal) {
    const i = record.screens.length
    if (i >= 15) return null
    const row = await run(route.map((b) => step(b)))
    const buttons = controls(row, width, height)
    const offers = row.status === 'failed' ? [] : propose(models, row)
    const brief = {
      index: i,
      via: route.map((t) => t.text),
      steps: route.map((t) => step(t)),
      shot: row.path,
      labels: row.finalLabels?.slice(0, 36),
      buttons: buttons.filter((b) => b.button || b.role || b.price).slice(0, 18),
      offers: offers.map(({ label, value, kind, key, debit, weight }) => ({
        label,
        value,
        kind,
        key,
        debit,
        weight,
      })),
      error: row.error,
    }
    const { tiles, ...vision } = scanFrame(shotFile(row), width, height)
    brief.intent = intent(row.finalLabels || [], row.touchControls?.locked, row.nodes)
    record.screens.push({ ...brief, vision, goal })
    if (i === 0 || i % 4 === 3) p.progress?.('已检查 ' + (i + 1) + ' 个游戏画面，寻找可验证的权益')
    if (row.status === 'failed') return null
    return { row, buttons, offers, route, index: i, vision }
  }
  let boardAttempted = false
  for (let j = 0; queue.length && j < 9; j++) {
    const observed = await read(queue.shift(), '观察入口与资源')
    if (!observed) continue
    const { row, buttons, offers, route, index: i } = observed
    if (!boardAttempted && record.screens[i].intent === 'plant' && route.length && row.path) {
      const found = await plantPlan(
        observed,
        readBoard(PNG.sync.read(fs.readFileSync(shotFile(row)))),
        read,
        record.planning,
      )
      if (found) {
        const dock = placement(found.row, found.target, width, height)
        if (dock.score < 1000) {
          plans.push({ ...found, dock })
          break
        }
      }
    }
    if (!boardAttempted && observed.vision.areas.length) {
      const n = record.screens.length
      const found = await boardPlan(observed, read, delta, record.planning)
      if (record.screens.length > n) boardAttempted = true
      if (found) {
        const dock = placement(found.row, found.target, width, height)
        if (dock.score < 1000) {
          plans.push({ ...found, dock })
          break
        }
      }
    }
    const fingerprint = JSON.stringify([
      buttons.map((b) => plain(b.text).replace(/\d+/g, '#')).slice(0, 40),
      offers.map((c) => c.kind + ' ' + c.key),
    ])
    if (seen.has(fingerprint)) continue
    seen.add(fingerprint)
    for (const plan of opportunities(row, offers, buttons, route)) {
      if (plan.type === 'revive' && buttons.some((c) => c.tutorial)) continue
      const dock = placement(row, plan.target, width, height)
      if (dock.score >= 1000) continue
      plans.push({ ...plan, dock, route, row, index: i })
    }
    if (
      plans.some(
        (c) => c.type === 'item' || (c.type === 'shop' && c.route.at(-1)?.role === 'shop' && c.amount <= 100),
      )
    )
      break
    if (route.filter((b) => !b.action && !b.intro && b.role).length >= 4) continue
    const links = buttons.filter(
      (b) =>
        ['shop', 'play'].includes(b.role) && !b.price && !route.some((s) => plain(s.text) === plain(b.text)),
    )
    const priority = (b) =>
      b.tutorial
        ? 6
        : /^(expert|hard|困难|专家)$/i.test(b.text)
          ? plain(b.text) === 'expert'
            ? 5
            : 4
          : b.role === 'shop'
            ? /^(?:shop|item store|store|商店|商城|道具商店)\b/i.test(plain(b.text))
              ? 3
              : 2
            : 1
    for (const link of links.sort((a, b) => priority(b) - priority(a)).slice(0, 4)) {
      const next = route.concat(link.prefix || [], link)
      const signature = link.role + ':' + plain(link.text) + ':' + link.tap
      if (enqueued.has(signature)) continue
      enqueued.add(signature)
      queue.push(next)
      queue.sort((a, b) => priority(b.at(-1)) - priority(a.at(-1)) || a.length - b.length)
    }
    if (plans.some((t) => t.type === 'revive') && record.engine === 'phaser') break
    if (plans.length && queue.every((path) => path.at(-1).role !== 'shop')) break
  }
  plans.sort((a, b) => b.rank - a.rank)
  record.candidates = plans.map(({ type, index, rank, reason, dock, target, offer }) => ({
    type,
    index,
    rank,
    reason,
    dock,
    target,
    label: offer.label,
  }))
  const attempted = new Set()
  for (const plan of plans) {
    const { offer: c, target, route, type, dock } = plan
    const key = type + ':' + c.key + ':' + (target?.price || target?.text)
    if (attempted.has(key) || attempted.size >= 3) continue
    attempted.add(key)
    p.progress?.(
      '正在验证' +
        ({ shop: '购买', item: '道具', revive: '原局复活' }[type] || '使用') +
        '效果' +
        (type === 'revive' ? '，需要等到游戏自然结束' : '，对照无奖励路径'),
    )
    const before = route.map((b) => step(b)),
      after = []
    const gate = dock.offset ? { offset: dock.offset } : {}
    if (type === 'revive' && c.guardable) gate.recovery = c.overlay ? 'scene' : 'brief'
    let amount = plan.amount || 1
    if (type === 'item') {
      // Use the original control repeatedly. Some buttons alternate between
      // showing and hiding the tool. Check the counter instead of guessing.
      let left = c.value
      for (let k = 0; k < 3 && left > 0; k++) {
        for (let j = 0; j < left; j++) before.push(step(target, 320))
        const test = await run(before)
        const v = propose(models, test).find((t) => t.key === c.key && t.bind.site === c.bind.site)
        if (!v || v.value > left || test.status === 'failed') break
        if (v.value === left && k >= 2) break
        left = v.value
      }
      if (left !== 0) {
        record.attempts.push({ type, ok: false, error: '未能自动用完原有道具' })
        continue
      }
      gate.when = { ...c.bind.when, [c.key]: 0 }
      if (target.id) gate.trigger = 'id:' + target.id
      after.push(step(target, 500))
      if (before.length > route.length + c.value) after.push(step(target, 450))
    }
    if (type === 'shop') {
      gate.when = { ...c.bind.when, [c.key]: c.value }
      if (plan.strategy === 'plant') gate.trigger = 'seed:' + target.prefix
      else if (target.source === 'pixi') gate.trigger = 'pixi:' + target.text
      else if (target.button) gate.trigger = target.id ? 'id:' + target.id : 'text:' + target.text
      else if (record.engine === 'phaser' && c.bind.receiver) gate.trigger = 'scene:' + target.text
      if (plan.strategy === 'plant') {
        const cell = route.at(-1)
        after.push(step(cell, 260), step(cell, 380))
        plan.confirm = '重新打开地块后选择种子'
      }
      after.push(step(target, 780))
      // Learn a confirmation step only by observing a second affordable item
      // on this very screen. Replay from fresh storage in each actual trial.
      const peers = controls(plan.row, width, height).filter(
        (t) => t.button && t.role === 'offer' && t.price && t.price <= c.value,
      )
      if (target.button && target.role === 'offer' && peers.length) {
        const sample = peers.sort((a, b) => b.price - a.price)[0]
        const modal = await run([...before, step(sample)])
        const prompt = controls(modal, width, height).filter(
          (b) => b.button && /^(?:accept|confirm|确定购买|确认购买|确认)$/i.test(plain(b.text)),
        )
        const still = propose(models, modal).find((t) => t.key === c.key && t.bind.site === c.bind.site)
        if (
          still?.value === c.value &&
          prompt.length === 1 &&
          !(modal.finalLabels || []).some((t) =>
            /支付|充值|paypal|credit card|wallet address|支付宝|[¥￥£€$]\s*\d/i.test(t),
          )
        ) {
          after.push(step(prompt[0], 700))
          plan.confirm = prompt[0].text
        }
      }
    }
    plan.gate = gate
    const opts = {
      before: '',
      after: '',
      amount,
      pick: c.pick,
      spend: type !== 'revive',
      anchor: dock.anchor,
      apply,
      record: false,
      timeout: type === 'revive' ? 120000 : 2800,
      screen: width + 'x' + height,
      startup: launch.startup,
    }
    const possible = { ...p, exploring: { ...plan, before, after } }
    try {
      const r = await earn(possible, db, c.kind, opts)
      record.attempts.push({ type, index: plan.index, ...summary(r) })
      if (r.ok && (r.applied || !apply)) {
        record.recorded = p.probeOnly
          ? { source: 'preview', rows: 0 }
          : recordPreview(p, db, r.validation.items)
        record.order = r.order
        record.selected = {
          type,
          strategy: plan.strategy,
          label: r.rule.label,
          reason: plan.reason,
          route: route.map((t) => t.text),
          target: r.proofs[0].buttonAfterGrant || target?.text,
          originalControl: target?.text,
          confirm: plan.confirm,
          dock,
          files: r.files,
          proofs: r.proofs,
          trial: r.trial,
          rule: r.rule,
          branches: r.validation.items.map((t) => ({
            channel: t.channel,
            ad: t.ad,
            ok: t.ok,
            sha256: t.sha256,
            grants: t.events.reward_grant || 0,
            callbacks: t.completionCallbacks,
            duplicateBlocked: t.duplicateBlocked,
            claimBefore: t.claimBefore,
            claimAfter: t.claimAfter,
            shot: t.shot,
            reopen: t.reopen,
          })),
        }
        return hash(JSON.stringify([src.js, r.rule]))
      }
    } catch (e) {
      record.attempts.push({ type, index: plan.index, error: e.message, ok: false })
    }
  }
  record.reason =
    record.attempts.at(-1)?.error ||
    record.screens[0]?.error ||
    '探索范围内没有可证明使用效果的奖励。保持游戏原有玩法。'
}
async function replay(p, db, record) {
  const fixedBuild = new Map()
  for (const item of record.delivery) {
    const zip = fs.readFileSync(path.join(p.root, item.file))
    assert(hash(zip) === item.sha256, '交付 ZIP 摘要变化')
    const dir = path.join(p.root, 'runtime', item.channel)
    fs.mkdirSync(dir, { recursive: true })
    fixedBuild.set(item.channel, { dir, zip, info: { sha256: item.sha256 } })
  }
  const picked = record.selected,
    trial = picked?.trial.steps
  const good = record.screens.filter((s) => !s.error)
  const ranked = good.sort((a, b) => b.steps.length - a.steps.length)
  const screen =
    ranked.find((s) => s.intent && !/^level 1$/i.test(s.via.at(-1))) ||
    ranked.find((s) => s.intent) ||
    ranked[0]
  const steps = trial
    ? trial.slice(
        0,
        trial.findIndex((t) => t.claim),
      )
    : screen?.steps || []
  const goal = picked?.route || screen?.via || []
  const test = await playMini({ ...p, fixedBuild, guided: picked ? null : livePlay }, db, {
    ...record.launch,
    steps,
  })
  const items = test.items.map((t) => {
    const match = t.sha256 === record.delivery.find((d) => d.channel === t.channel)?.sha256
    const ok = !!(match && t.status !== 'failed' && t.draws && t.visible)
    return {
      channel: t.channel,
      ok,
      match,
      sha256: t.sha256,
      error: t.error,
      shot: t.path,
      visible: t.visible,
      draws: t.draws,
      inputs: t.inputs,
      labels: t.finalLabels?.slice(0, 40),
      play: t.play,
    }
  })
  return { ok: items.length === 2 && items.every((t) => t.ok), steps, goal, items }
}
export async function explore(input, opts = {}) {
  assert(input, '用法 lightfold explore game.zip [--out 新目录] [--official]')
  const src = path.resolve(input)
  assert(fs.existsSync(src) && !fs.lstatSync(src).isSymbolicLink(), '请选择原始 H5 文件、ZIP 或目录')
  const root = path.resolve(opts.out || path.basename(src, path.extname(src)) + '-port')
  assert(!fs.existsSync(root), '目标已存在，请使用 --out 新目录，保留上次证据')
  assert(!root.startsWith(src + path.sep), '输出目录不能在输入之内')
  init(root, src)
  const p = project(root)
  const viewport = dimensions(collectFiles(p.src))
  Object.assign(p.cfg, {
    orientation: viewport.orientation,
    orientationConfirmed: false,
    portable: true,
    lobby: false,
  })
  for (const c of ['wechat', 'toutiao']) p.cfg.channels[c] = structuredClone(defaults[c])
  write(root, 'h5port.json', p.cfg)
  const pr = project(root, 'wechat,toutiao'),
    db = open(pr)
  const record = {
    command: 'explore',
    game: p.cfg.name,
    root,
    viewport,
    ok: false,
    uploaded: false,
    mode: '本机隔离模拟，不启用真实广告。',
    screens: [],
    attempts: [],
    candidates: [],
  }
  try {
    try {
      await investigate(pr, db, record, { apply: true })
    } catch (e) {
      record.reason = e.message
    }
    const final = project(root, 'wechat,toutiao')
    listing(final, db, 'init')
    const sandbox = await batch(final, db, 'publish', { sandbox: true })
    const check = await batch(final, db, 'check', { official: !!opts.official })
    const plan = await batch(final, db, 'publish', {})
    record.delivery = check.results.map((c, i) => ({
      channel: c.channel,
      sha256: c.sha256,
      ads: c.ads,
      bytes: c.bytes,
      level: c.level,
      sdk: c.sdk,
      sdkVersion: c.sdkVersion,
      checked: c.status === 'checked',
      compiled: c.compiled,
      sandbox: sandbox.results[i].status,
      match: !!c.sha256 && c.sha256 === sandbox.results[i].sha256 && c.sha256 === plan.results[i].sha256,
      plan: plan.results[i].status,
      issues: plan.results[i].issues,
      error: c.error || sandbox.results[i].error,
    }))
    for (const item of record.delivery) {
      const built = check.results.find((x) => x.channel === item.channel)
      if (!item.match || !built.path || !item.checked) continue
      const zip = fs.readFileSync(path.join(root, built.path))
      assert(hash(zip) === item.sha256, '交付前构建摘要发生变化')
      item.file = 'delivery/' + item.channel + '.zip'
      atomic(path.join(root, item.file), zip)
      if (record.selected)
        item.trialSha256 = record.selected.branches.find((b) => b.channel === item.channel)?.sha256
    }
    record.packaged = record.delivery.every(
      (x) => x.file && x.checked && x.sandbox === 'simulated' && x.match,
    )
    if (record.packaged && record.launch) {
      try {
        record.runtime = await replay(final, db, record)
      } catch (e) {
        record.runtime = { ok: false, error: e.message, items: [] }
      }
    }
    record.ok =
      !!record.selected && record.packaged && record.order?.ok === true && record.runtime?.ok === true
    record.income = {
      preview: incomeProof(final, db, { source: 'preview' }),
      live: incomeProof(final, db, { source: 'live' }),
    }
    const report = payload(final, db, { source: 'preview', days: 14 })
    atomic(path.join(root, 'preview.html'), page(report))
    record.events = Object.fromEntries(
      ['requests', 'shows', 'skips', 'errors', 'rewards', 'matchedGrants', 'revenueFen'].map((k) => [
        k,
        report.stats.totals[k],
      ]),
    )
    record.next =
      '检查 explore.html、preview.html 和发行草稿。真实投放前还需核对平台资质、账号、广告位、真机和存档。'
  } catch (e) {
    record.releaseError = e.message
    record.ok = false
  } finally {
    db.close()
  }
  write(root, 'explore.json', record)
  atomic(path.join(root, 'explore.html'), exploreView(record))
  return record
}
