import fs from 'node:fs'
import path from 'node:path'
import { assert, atomic, local } from './core.mjs'
import { miniHosts } from './convert.mjs'
import { open, operate } from './store.mjs'
import { playMini, recordPreview } from './play-mini.mjs'

// Only the transient config may contain a test unit. No credential, endpoint,
// campaign or previously packaged host project is used during this rehearsal.
export async function rehearseMini(p, db, record = false) {
  const targets = p.targets.filter((c) => miniHosts.includes(c))
  assert(
    targets.length &&
      p.cfg.portable &&
      !p.cfg.canvas &&
      !p.cfg.canvasRoot &&
      targets.every((c) => !p.cfg.channels[c].project),
    '演练需用原始 H5 执行 convert 创建小游戏项目',
  )
  const state = fs.mkdtempSync(path.join(p.state, 'ad-demo-'))
  const cfg = structuredClone(p.cfg)
  cfg.lobby = true
  const q = { ...p, targets, state, cfg },
    temp = open(q)
  const items = targets.map((channel) => ({ channel, status: 'passed', cases: [] }))
  const landscape = cfg.orientation === 'landscape'
  const width = landscape ? 844 : 390,
    height = landscape ? 390 : 844
  const y = Math.round(Math.max(62, Math.min(height * 0.46, height - 188))) + 24
  const tap = (offset, wait) => ({ tap: [width / 2, y + offset], wait })
  const observed = []
  try {
    for (const c of targets) {
      cfg.channels[c] = { appId: '', adUnitId: 'local-test' }
      operate(temp, c, { ads: true, multiplier: 2, announcement: '本机模拟 · 不产生收入' })
    }
    for (const ad of ['skip', 'error', 'reward']) {
      const result = await playMini(q, temp, {
        width,
        height,
        ad,
        startup: 550,
        steps: [tap(64, 220), ...(ad === 'reward' ? [tap(64, 180)] : []), tap(0, 950)],
        expect: { ad, event: 'lobby_enter' },
      })
      for (const row of result.items) {
        const item = items.find((v) => v.channel === row.channel)
        const pathToShot = row.path
          ? path.relative(p.root, path.join(p.state, 'mini-rehearsal', row.channel + '-' + ad + '.png'))
          : undefined
        if (row.path) atomic(local(p.root, pathToShot), fs.readFileSync(local(p.root, row.path)))
        const counts = row.eventCounts || {}
        const attempt = row.records?.find((e) => e.name === 'ad_request')?.attempt
        const related =
          row.records?.filter((e) => e.name.startsWith('ad_') || e.name === 'reward_grant') || []
        const pass =
          row.status === 'passed' &&
          row.ads?.length === 1 &&
          counts.ad_request === 1 &&
          counts['ad_' + ad] === 1 &&
          counts.game_ready >= 1 &&
          (ad === 'error' || counts.ad_show === 1) &&
          (counts.reward_grant || 0) === (ad === 'reward' ? 1 : 0) &&
          row.storageKeys?.includes('hp-lobby:' + p.cfg.id + ':' + row.channel) === (ad === 'reward') &&
          !!attempt &&
          related.every((e) => e.attempt === attempt)
        if (!pass) item.status = 'failed'
        item.cases.push({
          ad,
          status: pass ? 'passed' : 'failed',
          sha256: row.sha256,
          events: row.events,
          granted: counts.reward_grant || 0,
          screen: pathToShot,
          reason: pass ? undefined : row.error || '广告事件、存档与发奖次数不一致',
        })
        observed.push(row)
      }
    }
    return {
      ok: items.every((i) => i.status === 'passed'),
      scope:
        '临时副本和本机模拟广告。检查跳过、失败、完播、重复领取及进入游戏。未连接平台，未修改正式配置。',
      items,
      recorded: record ? recordPreview(p, db, observed) : undefined,
    }
  } finally {
    temp.close()
    fs.rmSync(state, { recursive: true, force: true })
  }
}
