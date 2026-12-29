import fs from 'node:fs'
import path from 'node:path'
import { archive, assert, hash, home, read } from './core.mjs'
import { instrument } from './incentives.mjs'
import { launchLocalChrome } from './easy-verify.mjs'
import { open, operate } from './store.mjs'
import { recordPreview } from './play-mini.mjs'
import { types } from './web.mjs'

// Runs in the browser. The game still owns its fields, button and update routines.
function mount(rule, create) {
  const port = window.H5Port
  if (port?.channel !== 'taptap' || !port.canReward() || port.__hpItem || !Element.prototype.checkVisibility)
    return
  let button,
    bound = false,
    ambiguous = false
  const controls = () =>
    [...document.querySelectorAll('button')].filter((el) => {
      if (el === button) return false
      const r = el.getBoundingClientRect()
      return (
        r.width > 0 &&
        r.height > 0 &&
        r.bottom > 0 &&
        r.right > 0 &&
        r.left < innerWidth &&
        r.top < innerHeight &&
        el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
    })
  const valid = () =>
    bound &&
    !ambiguous &&
    !document.hidden &&
    controls().filter(
      (el) =>
        rule.trigger === 'id:' + el.id ||
        rule.trigger === 'text:' + el.textContent.trim().replace(/\s+/g, ' '),
    ).length === 1
  const item = create(
    rule,
    port,
    window.tap,
    window,
    null,
    innerWidth,
    innerHeight,
    null,
    null,
    valid,
    new Set(),
  )
  function refresh() {
    if (!button) return
    const status = item.read()
    if (!status.visible) {
      button.style.display = 'none'
      return
    }
    // Leave every original control accessible, even when the layout changes.
    const occupied = [
      ...document.querySelectorAll('button,header,input,select,textarea,a,canvas,[role=button],h1,h2,h3'),
    ]
      .filter(
        (el) => el !== button && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
      )
      .map((el) => el.getBoundingClientRect())
    const { width, height } = status.rect
    const x = rule.anchor?.endsWith('left') ? 8 : innerWidth - width - 8
    const y = rule.anchor?.startsWith('top')
      ? 12 + ((innerHeight - height - 24) * (rule.offset || 0)) / 100
      : innerHeight - height - 12
    for (const top of [y, innerHeight - height - 12, 12, ...occupied.slice(0, 32).map((r) => r.bottom + 4)]) {
      if (top < 0 || top + height > innerHeight || x < 0 || x + width > innerWidth) continue
      if (occupied.some((r) => r.right > x && r.left < x + width && r.bottom > top && r.top < top + height))
        continue
      Object.assign(button.style, { display: 'block', left: x + 'px', top: top + 'px' })
      return
    }
    button.style.display = 'none'
  }
  port.__hpItem = {
    hookGame(fields, after) {
      if (bound) {
        ambiguous = true
        return
      }
      item.bind(fields, after)
      bound = true
    },
    debited(v) {
      item.debit()
      return v
    },
  }
  if (window.tap?.__H5PortSimulation === true) port.__hpItem.inspect = item.read
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      if (!bound || ambiguous || !document.body) return
      button = document.createElement('button')
      button.type = 'button'
      button.dataset.hpReward = rule.id
      button.textContent = '看广告 · ' + rule.label
      const { x, width, height } = item.read().rect
      button.style.cssText =
        'all:initial;display:none;position:fixed;z-index:2147483646;' +
        'box-sizing:border-box;cursor:pointer;background:#102e42;color:white;border-left:4px solid #fdd977;' +
        'border-radius:8px;text-align:center;font:bold 14px sans-serif;left:' +
        x +
        'px;width:' +
        width +
        'px;height:' +
        height +
        'px'
      for (const name of ['pointerdown', 'pointerup', 'touchstart', 'touchend'])
        button.addEventListener(name, (e) => e.stopPropagation())
      button.addEventListener('click', (e) => {
        e.stopPropagation()
        if (!e.isTrusted || !item.read().visible) return
        item.intercept('start', 1, x + 1, item.read().rect.y + 1)
        item.intercept('end', 1, x + 1, item.read().rect.y + 1)
        refresh()
      })
      document.body.append(button)
      refresh()
      setInterval(refresh, 220)
    },
    { once: true },
  )
}

// Never partially modify a game. Only a single classic script with one validated item slot is supported.
export function installWebIncentive(files, rule, stamp) {
  try {
    const key = Object.keys(rule.add || {})[0]
    if (
      !rule.traceDebit ||
      rule.intent !== 'item' ||
      rule.when?.[key] !== 0 ||
      Object.keys(rule.add).length !== 1 ||
      rule.set ||
      rule.saveKey ||
      rule.component ||
      rule.capacity ||
      rule.receiver ||
      !/^(?:id|text):/.test(rule.trigger)
    )
      return false
    const html = files.get('index.html').toString()
    const bridge = files.get('h5port.js').toString()
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    if (
      scripts.length !== 2 ||
      scripts[0][0] !== '<script src="./h5port.js"></script>' ||
      bridge.includes('__hpItem')
    )
      return false
    const [, attrs, content] = scripts[1]
    const src = attrs.match(/^\s+src=["'](?:\.\/)?([\w./-]+\.js)["']\s*$/i)?.[1]
    if ((attrs.trim() && !src) || (src && (content.trim() || src === 'h5port.js'))) return false
    const js = src ? files.get(src).toString() : content
    if (
      /\b(?:__hp|H5Port|createRewardedVideoAd)\b/.test(js) ||
      (stamp !== undefined && stamp !== hash(JSON.stringify([js, rule])))
    )
      return false
    const patched = instrument(js, rule)
      .replaceAll('__hp.hookGame(', 'window.H5Port?.__hpItem?.hookGame(')
      .replaceAll('__hp.debited(', '(window.H5Port?.__hpItem?.debited || (v=>v))(')
    if (!patched.includes('__hpItem?.hookGame(')) return false
    const create = read(path.join(home, 'runtime/mini-incentives.js')).replace('module.exports = ', '')
    const code = bridge + '\n;(' + mount.toString() + ')(' + JSON.stringify(rule) + ',\n' + create + '\n);'
    if (src) files.set(src, patched)
    else {
      const at = scripts[1].index + scripts[1][0].indexOf('>') + 1
      files.set('index.html', html.slice(0, at) + patched + html.slice(at + content.length))
    }
    files.set('h5port.js', code)
    return true
  } catch {
    return false
  }
}

function synthetic(ad) {
  window.__hpCallbacks = 0
  window.__hpRequests = 0
  window.tap = {
    __H5PortSimulation: true,
    createRewardedVideoAd() {
      window.__hpRequests++
      let close, error
      return {
        onClose(fn) {
          close = fn
        },
        onError(fn) {
          error = fn
        },
        async load() {},
        async show() {
          setTimeout(() => {
            if (ad === 'error') return error()
            for (let i = 0; i < (ad === 'reward' ? 2 : 1); i++) {
              if (ad === 'reward') window.__hpCallbacks++
              close({ isEnded: ad === 'reward' })
            }
          }, 80)
        },
      }
    },
  }
}

// Browser-only evidence. Ignore the balance and the ad control itself. Look for
// a painted gameplay highlight or the owned count next to the tapped product.
function readEffect({ x, y }) {
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    return (
      r.width > 3 &&
      r.height > 3 &&
      r.right > 0 &&
      r.bottom > 0 &&
      r.left < innerWidth &&
      r.top < innerHeight &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
  }
  let highlights = 0,
    owned = null
  for (const el of document.querySelectorAll(
    '[class*="hint" i],[class*="highlight" i],[class*="suggest" i]',
  )) {
    if (el.closest('button,header,nav') || el.childElementCount || el.textContent.trim() || !visible(el))
      continue
    const css = getComputedStyle(el)
    if (
      css.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
      css.boxShadow !== 'none' ||
      css.backgroundImage !== 'none'
    )
      highlights++
  }
  for (const button of document.querySelectorAll('button:not([data-hp-reward])')) {
    const r = button.getBoundingClientRect()
    if (x < r.left || y < r.top || x >= r.right || y >= r.bottom || !visible(button)) continue
    let box = button
    for (let depth = 0; depth < 3 && box.parentElement; depth++) {
      box = box.parentElement
      if (box.querySelectorAll('button').length !== 1) break
      for (const label of box.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')) {
        const match = label.textContent.trim().match(/(?:\bowned|已拥有|持有)\s*[:：]\s*(\d+)$/i)
        if (match && visible(label)) {
          if (owned != null) return { highlights, owned: null }
          owned = Number(match[1])
        }
      }
      if (owned != null) break
    }
  }
  return { highlights, owned }
}

function assessEffect(rows) {
  const [skip, error, reward] = rows
  const i = reward.effectTrace.findIndex((t) => t.debited)
  const controls = [skip, error].map((r) => r.effectTrace[i])
  const step = reward.effectTrace[i]
  let effect = null
  if (step && controls.every((t) => t && Math.abs(t.x - step.x) < 18 && Math.abs(t.y - step.y) < 18)) {
    for (const kind of ['highlights', 'owned']) {
      const before = step.before[kind],
        after = step.after[kind]
      if (before == null || !(after > before) || (kind === 'highlights' && before !== 0)) continue
      if (
        !controls.every(
          (t) =>
            t.before[kind] != null &&
            t.after[kind] === t.before[kind] &&
            (kind !== 'owned' || t.before.owned === before),
        )
      )
        continue
      effect = { kind, before, after, step: i + 1, controls: controls.map((t) => t.before[kind]) }
      break
    }
  }
  return {
    effect,
    effectObserved: !!effect,
    evidenceLevel: effect ? 'effect' : 'debit',
    effectNote:
      effect?.kind === 'highlights'
        ? '实际扣减的那次点按让提示标记从无到有。跳过和失败时同位置点按未新增标记，可能保留此前的提示。'
        : effect
          ? '实际扣减后，原商品旁的已拥有数量增加。跳过和失败时同位置点按未增加。'
          : '已确认原控件扣减，未能独立确认新的玩法效果。',
  }
}

async function branch(browser, files, ad, rule, selected, dir) {
  const viewport = { width: 390, height: 844 }
  const ctx = await browser.newContext({
    viewport,
    hasTouch: true,
    isMobile: true,
    offline: true,
    serviceWorkers: 'block',
    acceptDownloads: false,
  })
  const origin = 'http://127.0.0.1:12186'
  const errors = []
  const row = { channel: 'taptap', ad, ok: false }
  const timer = setTimeout(() => ctx.close().catch(() => {}), 15000)
  try {
    ctx.setDefaultTimeout(2500)
    await ctx.routeWebSocket(/.*/, (ws) => {
      errors.push('已阻止外部连接')
      return ws.close()
    })
    await ctx.route('**/*', (route) => {
      const url = new URL(route.request().url())
      const file = decodeURIComponent(url.pathname.slice(1))
      if (url.origin === origin && files.has(file))
        return route.fulfill({ body: files.get(file), contentType: types[path.extname(file)] })
      errors.push('资源缺失或已拦截联网')
      return route.abort()
    })
    const page = await ctx.newPage()
    page.on('pageerror', () => errors.push('页面脚本异常'))
    await page.addInitScript(synthetic, ad)
    await page.goto(origin + '/index.html')
    await page.evaluate(() => {
      window.__hpEvents = []
      window.H5Port.observe((name, attempt) => window.__hpEvents.push({ name, attempt }))
    })
    const read = () => page.evaluate(() => window.H5Port.__hpItem.inspect())
    const exact = (name) => page.getByRole('button', { name, exact: true })
    const byId = rule.trigger.startsWith('id:')
    const target = byId
      ? page.locator('button[id=' + JSON.stringify(rule.trigger.slice(3)) + ']')
      : exact(rule.trigger.slice(5))
    for (const name of selected?.route || []) await exact(name).tap()
    await target.scrollIntoViewIfNeeded()
    const key = Object.keys(rule.add)[0]
    if (byId) {
      for (let i = 0; i < 16 && (await read()).state?.[key] > 0; i++) {
        await target.tap()
        await page.waitForTimeout(110)
      }
    }
    const button = page.locator('button[data-hp-reward]')
    await button.waitFor({ state: 'visible' })
    const shot = async (name) => {
      if (!dir) return
      const file = path.join(dir, 'taptap-' + ad + '-' + name + '.png')
      await page.screenshot({ path: file })
      row[name] = file
    }
    row.initial = { screen: viewport }
    await shot('claimBefore')
    await button.evaluate((el) => el.click())
    assert(
      !(await read()).busy && (await page.evaluate(() => window.__hpRequests)) === 0,
      '主动点击前触发了广告',
    )
    await button.tap()
    await page.waitForFunction(() => window.H5Port.__hpItem.inspect().history.length > 0)
    const outcome = await read()
    const result = outcome.history[0]
    const good = ad === 'reward'
    assert(
      outcome.history.length === 1 &&
        result.ad === ad &&
        result.granted === good &&
        result.source === 'simulation' &&
        result.before[key] === 0 &&
        result.after[key] === (good ? rule.add[key] : 0) &&
        !outcome.fault,
      '领取结果或字段不符',
    )
    row.before = result.before
    row.after = result.after
    await shot('claimAfter')
    row.effectTrace = []
    const use = byId || !good ? target : exact(selected?.target || '')
    for (let i = 0; i < (byId ? 3 : 1); i++) {
      // Keep disabled controls disabled. Use the same physical gesture on the
      // unrewarded page instead of invoking handlers from JavaScript.
      if (!good && (await use.count()) !== 1) break
      const box = await use.boundingBox()
      if (!box) break
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      if (good) await shot('useBefore')
      const before = await page.evaluate(readEffect, point)
      const prior = await read()
      if (good) {
        assert(
          prior.debits.length === 0 && prior.state?.[key] === result.after[key],
          '点按原控件前余额已变化',
        )
        await use.tap()
      } else await page.touchscreen.tap(point.x, point.y)
      await page.waitForTimeout(140)
      const after = await page.evaluate(readEffect, point)
      const state = await read()
      const debited = state.debits.length > prior.debits.length && state.debits.at(-1) < result.after[key]
      row.effectTrace.push({ ...point, before, after, debited })
      if (!good) assert(state.state?.[key] === result.before[key], '未获奖时原控件改变了余额')
      if (debited) break
    }
    const final = await read()
    row.final = final.state
    row.debits = final.debits
    row.duplicateBlocked = good && final.used && !final.visible
    if (good) assert(row.duplicateBlocked && row.effectTrace.some((t) => t.debited), '未验证原控件实际消费')
    const events = await page.evaluate(() => ({
      records: window.__hpEvents,
      callbacks: window.__hpCallbacks,
      requests: window.__hpRequests,
    }))
    row.records = events.records.filter((e) => /^(ad_|reward_grant$)/.test(e.name))
    row.callbacks = events.callbacks
    row.grants = row.records.filter((e) => e.name === 'reward_grant').length
    const expected = ['ad_request', 'ad_show', 'ad_' + ad, ...(good ? ['reward_grant'] : [])]
    assert(
      !errors.length &&
        events.requests === 1 &&
        row.records.length === expected.length &&
        row.records.every(
          (e, i) => e.name === expected[i] && e.attempt && e.attempt === row.records[0].attempt,
        ) &&
        row.callbacks === (good ? 2 : 0),
      '事件或重复回调不符',
    )
    await shot('shot')
    row.ok = true
  } catch (e) {
    row.reason =
      errors[0] ||
      (e.name === 'TimeoutError' ? '网页未找到唯一可见的触发按钮或原消费入口' : e.message.slice(0, 180))
  } finally {
    clearTimeout(timer)
    await ctx.close()
  }
  return row
}

export async function verifyWebReward(
  p,
  db,
  { rule = p.cfg.incentive, stamp = p.cfg.earnStamp, selected, dir } = {},
) {
  const report = {
    ok: false,
    channel: 'taptap',
    source: 'simulation',
    items: [],
    effectObserved: false,
    evidenceLevel: 'unverified',
    effect: null,
  }
  let browser
  try {
    assert(
      rule?.traceDebit && p.all.includes('taptap') && !p.cfg.channels.taptap.project,
      '需要可验证消费的网页奖励规则',
    )
    const { compile } = await import('./build.mjs')
    const state = fs.mkdtempSync(path.join(p.state, 'web-reward-'))
    const local = open({ state })
    let files
    try {
      operate(local, 'taptap', { ads: true })
      const cfg = {
        ...p.cfg,
        // This isolated replay creates the first proof. It has no account,
        // endpoint or production state and is never written back to the project.
        adSafety: false,
        lobby: false,
        incentive: undefined,
        channels: { ...p.cfg.channels, taptap: {} },
      }
      files = compile({ ...p, cfg, state }, local, 'taptap').files
    } finally {
      local.close()
      fs.rmSync(state, { recursive: true, force: true })
    }
    assert(installWebIncentive(files, rule, stamp), '脚本、奖励或校验值不适合网页接入')
    files.set('h5port.js', files.get('h5port.js').replace('"simulate":false', '"simulate":true'))
    report.sha256 = hash(archive(files, 'game/'))
    if (dir) fs.mkdirSync(dir, { recursive: true })
    browser = await launchLocalChrome()
    for (const ad of ['skip', 'error', 'reward']) {
      const row = await branch(browser, files, ad, rule, selected, dir)
      report.items.push(row)
      assert(row.ok, row.reason)
    }
    const evidence = assessEffect(report.items)
    report.recorded = recordPreview(p, db, report.items)
    Object.assign(report, evidence)
    Object.assign(report.items[2], evidence)
    report.ok = true
  } catch (e) {
    report.reason = e.message
  } finally {
    await browser?.close()
  }
  return report
}
