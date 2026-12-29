import { playMini } from './play-mini.mjs'
import { rehearseMini } from './rehearse-mini.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { channels } from './core.mjs'
import { listing } from './listing.mjs'
import { smoke } from './smoke.mjs'
import { rehearse } from './rehearse.mjs'
import { batch } from './release.mjs'

export async function verify(p, db, opts = {}) {
  const zip = await batch(p, db, 'build', {})
  const delivery = await batch(p, db, 'publish', { sandbox: true })
  const available = zip.results.filter((r) => r.status === 'built').map((r) => r.channel)
  const playable = available.filter((c) => channels[c].format === 'h5')
  const converted = zip.results.filter((r) => r.status === 'built' && r.conversion).map((r) => r.channel)
  let mini, miniAds
  const trials = playable.filter((c) => p.cfg.lobby && ['taptap', 'leyuan', 'game4399'].includes(c))
  const issues = []
  let materials, game, ads
  if (fs.existsSync(path.join(p.root, 'listing.json'))) {
    try {
      materials = listing(p, db, 'check')
    } catch (e) {
      issues.push('首发资料 ' + e.message)
    }
  } else issues.push('缺少 listing.json，请先运行 listing init')
  if (playable.length) {
    try {
      game = await smoke({ ...p, targets: playable }, db, opts.journey)
    } catch (e) {
      issues.push('试玩 ' + e.message)
    }
  }
  if (converted.length) {
    const q = { ...p, targets: converted }
    try {
      mini = await playMini(q, db, opts.journey)
    } catch (e) {
      issues.push('小游戏试玩 ' + e.message)
    }
    if (p.cfg.lobby)
      try {
        miniAds = await rehearseMini(q, db)
      } catch (e) {
        issues.push('小游戏入口奖励 ' + e.message)
      }
  }
  if (trials.length) {
    try {
      ads = await rehearse({ ...p, targets: trials })
    } catch (e) {
      issues.push('入口奖励 ' + e.message)
    }
  }
  const items = zip.results.map((r) => {
    const c = r.channel,
      lookup = (i) => i?.find((v) => v.channel === c)
    const bundle = lookup(materials?.items),
      receipt = lookup(delivery.results),
      runtime = lookup(game?.results) || lookup(mini?.items),
      reward = lookup(ads?.items) || lookup(miniAds?.items)
    const same = Boolean(
      r.sha256 &&
        r.sha256 === bundle?.package?.sha256 &&
        r.sha256 === receipt?.sha256 &&
        r.sha256 === runtime?.sha256,
    )
    const blockers = []
    if (r.status !== 'built') blockers.push(r.error || '构建失败')
    if (receipt?.status !== 'simulated') blockers.push('缺本机模拟回执')
    if (r.conversion?.rooms) blockers.push('当前游戏只支持同机双窗口，需接入正式联机服务')
    if (!bundle?.package)
      blockers.push(
        bundle?.issues?.find((i) => i.startsWith('未附游戏包')) ||
          '未核对交接 ZIP，请运行 listing check --to ' + c,
      )
    if (!playable.includes(c) && !converted.includes(c))
      blockers.push('未完成网页试玩。非网页端需在对应宿主验收')
    else if (runtime?.status !== 'passed')
      blockers.push(runtime?.error || '未证明玩法，请提供 --journey 和业务断言')
    if ((trials.includes(c) || (converted.includes(c) && p.cfg.lobby)) && reward?.status !== 'passed')
      blockers.push(reward?.reason || '入口奖励未通过')
    if (!same && r.sha256 && bundle?.package && runtime?.sha256)
      blockers.push('构建、交接、试玩或模拟回执摘要不同')
    return {
      channel: c,
      status: same && !blockers.length ? 'passed' : 'blocked',
      sha256: r.sha256,
      hashesMatch: same,
      receipt: receipt?.status,
      reused: !!receipt?.reused,
      listing: bundle?.status || 'missing',
      outstanding: bundle?.issues?.length,
      gameplay: runtime?.status,
      proof: runtime?.pair
        ? 'local-pair'
        : runtime?.changeOnly
          ? 'region-only'
          : runtime?.status === 'passed'
            ? 'assertions'
            : undefined,
      before: runtime?.before,
      transition: runtime?.transition,
      transitionSha: runtime?.transitionSha,
      beforeSha: runtime?.beforeSha,
      afterSha: runtime?.afterSha,
      shot: runtime?.path,
      pair: runtime?.pair,
      changedPixels: runtime?.changedPixels,
      idleChange: runtime?.idleChange,
      finalLabels: runtime?.finalLabels,
      events: runtime?.eventCounts,
      gpu: runtime?.gpu,
      reward: reward?.status || '未测试',
      blockers,
      warnings: [...new Set([...(r.warnings || []), ...(runtime?.warnings || [])])],
    }
  })
  return {
    ok: !issues.length && items.every((r) => r.status === 'passed'),
    command: 'verify',
    scope:
      '仅本地玩法与打包链路。小游戏使用本机模拟宿主，入口奖励在独立副本模拟。账号、真机、真实平台收包和计费均未核实。',
    materialsComplete: !!materials?.complete,
    counts: { selected: items.length, passed: items.filter((i) => i.status === 'passed').length },
    issues,
    items,
  }
}
