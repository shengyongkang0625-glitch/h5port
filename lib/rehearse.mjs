import { open, operate, report } from './store.mjs'
import { player, start } from './web.mjs'
import { assert, channels, hash, atomic, local } from './core.mjs'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
export async function rehearse(p) {
  assert(p.cfg.lobby, '请在 h5port.json 设 lobby 为 true，或用 onboard --lobby 接入入口页')
  const selected = p.targets.filter((c) => ['taptap', 'leyuan', 'game4399'].includes(c))
  assert(selected.length, '请选择 taptap、leyuan 或 game4399。其它渠道没有通用入口激励')
  let chromium
  try {
    chromium = createRequire(path.join(p.root, 'package.json'))('playwright-core').chromium
  } catch {
    throw Error('请在项目安装 playwright-core 和本机 Chrome，详见 README')
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-try-'))
  const q = { ...p, state: temp },
    db = open(q),
    srv = player(q, db, 'preview')
  let browser
  try {
    const url = await start(srv, 0)
    browser = await chromium.launch({ channel: 'chrome' })
    const items = []
    for (const c of selected) {
      let ctx
      try {
        operate(db, c, { announcement: '本机奖励验证', ads: true, multiplier: 2 })
        const viewport =
          p.cfg.orientation === 'landscape' ? { width: 844, height: 390 } : { width: 390, height: 844 }
        ctx = await browser.newContext({
          viewport,
          isMobile: true,
          hasTouch: true,
          serviceWorkers: 'block',
          acceptDownloads: false,
        })
        await ctx.routeWebSocket(/.*/, (ws) => ws.close())
        await ctx.route('**/*', (route) =>
          route
            .request()
            .url()
            .startsWith(url + '/')
            ? route.continue()
            : route.abort(),
        )
        const page = await ctx.newPage()
        page.setDefaultTimeout(5500)
        const errors = [],
          questions = []
        page.on('pageerror', (e) => errors.push(e.name))
        page.on('dialog', async (d) => {
          if (!d.message().includes('本地模拟广告')) {
            await d.dismiss()
            return
          }
          questions.push(questions.length === 1)
          if (questions.at(-1)) await d.accept()
          else await d.dismiss()
        })
        const entry = url + '/play/' + c + '/'
        const r = await page.goto(entry)
        assert(r.ok(), '请先修复编译阻断，执行 doctor --to ' + c)
        await page.locator('#reward').waitFor({ state: 'visible' })
        const box = await page.locator('#reward').boundingBox()
        assert(box && box.y >= 0 && box.y + box.height <= viewport.height, '入口按钮没有完整显示在首屏')
        await page.locator('#reward').click()
        await page.waitForFunction(() => document.querySelector('#note')?.textContent.includes('跳过'))
        assert(!(await page.locator('#balance').isVisible()), '跳过后仍然发奖')
        await page.locator('#reward').click()
        await page.waitForFunction(() => document.querySelector('#balance')?.textContent.endsWith('× 2'))
        const shot = local(
          p.root,
          path.relative(p.root, path.join(p.state, 'rehearsal', c + '-reward.png')),
        )
        atomic(shot, await page.screenshot())
        await page.reload()
        await page.waitForFunction(() =>
          document.querySelector('#note')?.textContent.includes('今天已领取'),
        )
        assert(!(await page.locator('#reward').isVisible()) && questions.length === 2, '重启后不应重复领券')
        await page.locator('#enter').click()
        await page.waitForURL('**/hp-play.html')
        await page.waitForTimeout(700)
        const t = report(db, q, { source: 'preview', channel: c, days: 2 }).totals
        assert(
          t.requests === 2 &&
            t.shows === 2 &&
            t.skips === 1 &&
            t.rewards === 1 &&
            t.matchedGrants === 1 &&
            t.grants === 1 &&
            t.entries === 1,
          '回调、发奖或进入游戏未能对齐',
        )
        assert(!errors.length, '网页异常 ' + errors.join(','))
        items.push({
          channel: c,
          status: 'passed',
          requests: t.requests,
          skips: t.skips,
          rewards: t.rewards,
          grants: t.matchedGrants,
          entries: t.entries,
          shot: path.relative(p.root, shot),
        })
      } catch (e) {
        items.push({ channel: c, status: 'failed', reason: e.message.split('\n')[0].slice(0, 180) })
      } finally {
        await ctx?.close()
      }
    }
    return {
      ok: items.every((i) => i.status === 'passed'),
      mode: '独立临时库，本机模拟激励，无平台调用及收入',
      items,
      skipped: p.targets.filter((c) => !selected.includes(c)),
    }
  } finally {
    await browser?.close()
    srv.close()
    db.close()
    fs.rmSync(temp, { recursive: true, force: true })
  }
}
