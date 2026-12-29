import fs from 'node:fs'
import path from 'node:path'
import { channels, assert, read } from './core.mjs'
import { diagnose } from './diagnose.mjs'
import { current } from './store.mjs'

export function assess(p, db, goal = 'ads') {
  assert(['ads', 'h5', 'auto', 'reach'].includes(goal), '目标可选 ads、h5、auto 或 reach')
  const index = path.join(p.src, 'index.html')
  const html = fs.existsSync(index) ? read(index) : ''
  const result = []
  for (const c of p.targets) {
    const ch = channels[c],
      app = p.cfg.channels[c],
      ops = current(db, c)
    const custom = app.project && ch.format === 'mini' && c !== 'quickgame'
    const reasons = [],
      checks = []
    if (ch.format === 'h5' && !html) reasons.push('缺少 H5 入口')
    if (!custom && !p.cfg.canvas && ch.format !== 'h5') reasons.push('需要可移植 Canvas 入口或对应引擎产物')
    if (ch.format === 'h5' && p.cfg.exclusiveWeb && p.cfg.exclusiveWeb !== c)
      reasons.push('与网页独家配置冲突')
    if (goal === 'ads' && ch.ad === '禁用') reasons.push('当前无激励广告适配')
    if (goal === 'h5' && ch.format !== 'h5') reasons.push('需要独立宿主工程')
    if (goal === 'auto' && ch.manual) reasons.push('此端需人工交接')
    if (c === 'douyin' && p.cfg.orientation !== 'portrait') reasons.push('仅实现竖屏推荐流')
    if (goal === 'ads' && ch.ad !== '禁用') {
      if (!ops.ads) checks.push('确认变现资质后启用游戏内广告开关')
      if (ch.format === 'mini' && !app.adUnitId && !Object.keys(app.adUnits || {}).length)
        checks.push('补全广告位')
      if (ch.format === 'h5' && !p.cfg.canvas && !html.includes('H5Port'))
        checks.push('核对玩家主动点击的奖励入口，自动注入桥接脚本不等于已接入玩法')
    }
    const audit = diagnose(p, db, c)
    if (audit.buildError) reasons.push(audit.buildError)
    if (goal === 'ads' && ch.ad !== '禁用' && audit.signals && !audit.signals.rewarded)
      checks.push('未检测到 .rewarded() 奖励入口')
    const issues = audit.issues.filter((x) => x !== audit.buildError)
    const priority = reasons.length ? 3 : ch.manual ? 2 : issues.length || checks.length ? 1 : 0
    result.push({
      channel: c,
      name: ch.label,
      priority,
      phase: ['可做上传前检查', '补配置或授权', '人工交接', '暂不匹配'][priority],
      output: ch.output,
      ad: ch.ad,
      reasons,
      checks: [...checks, ...issues],
      next: ch.route,
      url: ch.url,
    })
  }
  return result.sort((a, b) => a.priority - b.priority)
}
export function scenario(o) {
  const numbers = ['players', 'requests', 'show-rate', 'ecpm', 'cost']
  for (const k of numbers)
    assert(typeof o[k] === 'string' && /^\d+(\.\d+)?$/.test(o[k]) && +o[k] <= 1e9, '请提供非负数字 --' + k)
  const players = +o.players,
    requests = +o.requests,
    showRate = +o['show-rate'],
    ecpm = +o.ecpm,
    cost = +o.cost
  assert(
    showRate <= 100 && Number.isInteger(players) && players > 0 && requests <= 1000,
    '日活需为正整数，展示比例为 0~100，请求次数不超过 1000',
  )
  const round = (v) => Math.round(v * 100) / 100
  const impressions = (players * requests * showRate) / 100
  const revenue = (impressions * ecpm) / 1000
  assert(Number.isSafeInteger(Math.round(revenue * 100)), '场景数值过大')
  return {
    type: '日收入情景试算，非收益承诺',
    unit: 'CNY 元',
    players,
    requestsPerPlayer: requests,
    showRate,
    ecpm,
    cost,
    impressions: round(impressions),
    revenue: round(revenue),
    contribution: round(revenue - cost),
    breakEvenEcpm: impressions ? round((cost * 1000) / impressions) : null,
    breakEvenPlayers: revenue ? Math.ceil((players * cost) / revenue) : null,
    sensitivity: [0.7, 1, 1.3].map((k) => ({
      ecpm: round(ecpm * k),
      contribution: round(revenue * k - cost),
    })),
  }
}
