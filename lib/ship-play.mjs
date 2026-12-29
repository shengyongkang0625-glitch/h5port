import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual as equal } from 'node:util'
import { assert, hash } from './core.mjs'
import { readBundle } from './import.mjs'
import { playMini } from './play-mini.mjs'
import { types } from './web.mjs'

export function validateFlow(f) {
  const id = (x) => typeof x === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(x)
  const delay = (n) => Number.isInteger(n) && n >= 0 && n <= 10000
  const free = !Object.hasOwn(f ?? {}, 'offer')
  for (const k of free ? ['before', 'finish'] : ['before', 'after', 'finish']) {
    assert(
      Array.isArray(f?.[k]) &&
        f[k].length <= 64 &&
        f[k].every((a) => id(a) || delay(a) || (id(a?.id) && delay(a.wait ?? 180))),
      '请检查 flow.json 的 ' + k + ' 动作，每步最多等待 10 秒',
    )
  }
  if (free) {
    assert(
      f.before.some((a) => typeof a !== 'number') &&
        ['after', 'spend', 'effect'].every((k) => !Object.hasOwn(f, k)),
      '无广告路线需要真实开局和结算动作',
    )
    return f
  }
  assert(
    f.before.some((a) => typeof a !== 'number') &&
      f.after.some((a) => typeof a !== 'number') &&
      id(f.offer) &&
      id(f.effect?.field) &&
      Number.isFinite(f.effect.delta) &&
      f.effect.delta !== 0 &&
      Number.isSafeInteger(f.spend) &&
      f.spend >= 0,
    'flow.json 必须有真实的开局、激励、消费或续玩动作，独立玩法数值变化与消耗量',
  )
  return f
}
function stub({ c, ad, key, carry }) {
  if (carry) localStorage.setItem(key, JSON.stringify(carry))
  window.callbacks = 0
  window.observations = []
  let port
  Object.defineProperty(window, 'H5Port', {
    configurable: true,
    get() {
      return port
    },
    set(value) {
      port = value
      port.observe((name, attempt) => window.observations.push({ name, attempt }))
    },
  })
  if (ad === 'off') return
  function end(fn) {
    setTimeout(() => {
      for (let i = 0; i < (ad === 'reward' ? 2 : 1); i++) {
        if (ad === 'reward') window.callbacks++
        fn()
      }
    }, 50)
  }
  if (c === 'taptap')
    window.tap = {
      createRewardedVideoAd() {
        let close, error
        return {
          onClose(fn) {
            close = fn
          },
          onError(fn) {
            error = fn
          },
          load: async () => {},
          show: async () => end(() => (ad === 'error' ? error() : close({ isEnded: ad === 'reward' }))),
        }
      },
    }
  if (c === 'game4399')
    window.h5api = {
      playAd(fn) {
        fn({ code: 10000 })
        end(() => fn({ code: ad === 'reward' ? 10001 : 10002 }))
      },
    }
  if (c === 'leyuan')
    window.MetaH5Ad = {
      isAdSupport: (n, fn) => fn({ code: 0, data: 1 }),
      showAd(n, fn) {
        fn({ code: 0, data: { type: 1, status: 0 } })
        end(() => fn({ code: ad === 'error' ? 1 : 0, data: { type: 1, status: ad === 'reward' ? 4 : 1 } }))
      },
    }
}

async function inWeb({ browser, build, c, ad, key, carry, guided }) {
  const files = readBundle(build.zip),
    origin = 'http://127.0.0.1:12186'
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
    acceptDownloads: false,
  })
  const errors = []
  try {
    await ctx.routeWebSocket(/.*/, (ws) => ws.close())
    await ctx.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (
        ad !== 'off' &&
        [
          'https://cdn.233xyx.com/h5ad/metah5ad_v1.min.js',
          'https://h.api.4399.com/h5mini-2.0/h5api-interface.php',
        ].includes(url.href)
      )
        return route.fulfill({ contentType: 'application/javascript', body: '' })
      const file = decodeURIComponent(url.pathname.slice(1))
      if (url.origin === origin && files.has(file))
        return route.fulfill({
          body: files.get(file),
          contentType: types[path.extname(file).toLowerCase()] || 'application/octet-stream',
        })
      errors.push('资源缺失或外部依赖 ' + url.pathname.slice(0, 80))
      return route.abort()
    })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(stub, { c, ad, key, carry })
    await page.goto(origin + '/index.html', { timeout: 15000 })
    const play = await guided({ page })
    const stats = await page.evaluate(() => ({
      records: window.observations.filter((e) => e.name !== 'game_ready'),
      callbacks: window.callbacks,
    }))
    assert(!errors.length, errors[0])
    return { play, ...stats }
  } catch (e) {
    throw Error(errors[0] || e.message)
  } finally {
    await ctx.close()
  }
}

export async function exercise({ p, db, build, browser, dir, flow, c, ad, carry, ops }) {
  fs.mkdirSync(dir, { recursive: true })
  const key = 'yougang:' + p.cfg.id + ':' + c,
    mini = ['wechat', 'toutiao'].includes(c)
  const row = {
    channel: c,
    ad,
    player: carry ? 'returning' : 'new',
    ok: false,
    sha256: hash(build.zip),
    steps: [],
  }
  async function guided({ page }) {
    const read = () =>
      page.evaluate((mini) => (mini ? window.__mini.read().studio : window.H5Port?.inspectGame?.()), mini)
    const shot = (name) => page.screenshot({ path: path.join(dir, name + '.png'), timeout: 6000 })
    async function wait(test, why) {
      const until = Date.now() + 3400
      let v
      do {
        v = await read()
        if (v && test(v)) return v
        await page.waitForTimeout(70)
      } while (Date.now() < until)
      throw Error(why + '，当前可点 ' + (v?.controls.map((b) => b.id).join('/') || '无'))
    }
    async function steps(actions) {
      for (const a of actions) {
        if (typeof a === 'number') {
          await page.waitForTimeout(a)
          continue
        }
        const id = a.id || a
        const scene = await wait((s) => !s.busy && s.controls.some((b) => b.id === id), '找不到控件 ' + id)
        const b = scene.controls.find((b) => b.id === id)
        assert(b.x >= 0 && b.x < 390 && b.y >= 0 && b.y < 844, '控件超出屏幕 ' + id)
        await page.touchscreen.tap(b.x, b.y)
        row.steps.push(id)
        await page.waitForTimeout(a.wait ?? 180)
      }
    }
    const initial = await wait((v) => v.controls.length, '游戏未通过 connect 和 ui 注册交互')
    assert(initial.channel === c && initial.version === p.cfg.version, '运行包版本或渠道不一致')
    assert(
      initial.ops.ads === (ad !== 'off') &&
        initial.ops.multiplier === ops.multiplier &&
        initial.ops.announcement === ops.announcement,
      '运营配置未到达 SDK',
    )
    assert(Object.keys(initial.persist).length, '缺少持久字段 persist')
    if (carry)
      assert(
        initial.restored && Object.entries(carry).every(([k, v]) => initial.persist[k] === v),
        '旧版存档未继承，请检查持久字段名、类型与游戏 ID',
      )
    if (ad === 'off') await shot('start')
    if (!flow.offer) assert(ad === 'off', '未声明激励')
    await steps(flow.before)
    const before = await read()
    assert(before.round > 0, '未记录开局')
    if (ad === 'reward') await shot('offer')
    let claimed, usage
    if (ad === 'off') {
      assert(
        !before.offers.length && !before.controls.some((x) => x.id === flow.offer),
        '广告关闭时仍有入口',
      )
      await steps(flow.finish)
      await wait((v) => !v.running, '无广告时未正常结算')
    } else {
      assert(before.offers.includes(flow.offer), '奖励条件未触发 ' + flow.offer)
      await steps([flow.offer])
      claimed = await wait((s) => !s.busy && s.last?.id === flow.offer, '未收到激励结果')
      const r = claimed.last
      assert(
        r.before === before.state[r.field] && r.after === claimed.state[r.field],
        '发奖前后发生额外资源变动',
      )
      if (ad === 'reward') {
        assert(
          r.granted && r.after === r.before + r.amount && !claimed.offers.includes(flow.offer),
          '完播未正确发奖或仍能重复领取',
        )
        await shot('grant')
        await steps(flow.after)
        const final = await read(),
          f = flow.effect.field
        usage = {
          field: f,
          before: claimed.state[f],
          after: final.state[f],
          spent: r.after - final.state[r.field],
        }
        assert(
          f !== r.field &&
            Number.isFinite(usage.before) &&
            Number.isFinite(usage.after) &&
            usage.after - usage.before === flow.effect.delta &&
            usage.spent === flow.spend,
          '未证明奖励能用于玩法 ' + JSON.stringify(usage),
        )
      } else assert(!r.granted && r.before === r.after, '跳过或失败后资源变化')
    }
    const final = await read()
    assert(final.storageOK, '存档读写失败')
    let saved
    if (ad === 'off') {
      saved = await page.evaluate(
        ({ mini, key }) =>
          JSON.parse(
            (mini ? new Map(window.__mini.snapshot()).get(key) : localStorage.getItem(key)) || 'null',
          ),
        { mini, key },
      )
      assert(equal(saved, final.persist), '本机存档与声明字段不一致')
    }
    if (['off', 'reward'].includes(ad)) await shot('end')
    return {
      ops: initial.ops,
      initial: initial.persist,
      restored: initial.restored,
      saved,
      before: before.state,
      claim: claimed?.last,
      usage,
      final: final.state,
    }
  }
  try {
    let result
    if (mini) {
      const m = await playMini(
        {
          ...p,
          targets: [c],
          browser,
          studioRun: { saved: carry ? [[key, JSON.stringify(carry)]] : [] },
          fixedBuild: new Map([[c, { ...build, dir }]]),
          guided,
        },
        db,
        { width: 390, height: 844, startup: 550, steps: [], ad: ad === 'off' ? 'skip' : ad },
      )
      const item = m.items[0]
      assert(m.ok, item.error || '小游戏模拟失败')
      assert(item.inputs > 0, '未触发实际触摸输入')
      result = { play: item.play, records: item.records, callbacks: item.api.completionCallbacks || 0 }
    } else result = await inWeb({ browser, build, c, ad, key, carry, guided })
    Object.assign(row, result)
    const count = (name) => row.records.filter((e) => e.name === name).length
    assert(count('game_start') > 0 && !count('game_error'), '未检测到开局或存在错误')
    const ads = row.records.filter((e) => e.name.startsWith('ad_') || e.name === 'reward_grant')
    if (ad === 'off') assert(count('game_finish') && !ads.length, '缺少结算事件或出现广告事件')
    else {
      if (c === 'game4399' && ad === 'skip')
        row.note = '未完成统一映射为 ad_error，不能分别识别主动跳过和故障'
      const expected = ad === 'skip' && c === 'game4399' ? 'error' : ad
      assert(
        count('ad_request') === 1 &&
          count('ad_' + expected) === 1 &&
          ads.filter((e) => /^ad_(reward|skip|error)$/.test(e.name)).length === 1 &&
          ads[0].attempt &&
          ads.every((e) => e.attempt === ads[0].attempt),
        '广告事件链不完整 ' + ads.map((e) => e.name),
      )
      assert(count('reward_grant') === (ad === 'reward' ? 1 : 0), '游戏发奖次数不符')
      if (ad === 'reward') assert(count('ad_show') === 1 && row.callbacks === 2, '未覆盖重复完播回调')
    }
    row.ok = true
  } catch (e) {
    row.error = e.message.split('\n')[0].slice(0, 300)
  }
  return row
}
