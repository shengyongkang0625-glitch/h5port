import { atomic, hash, json, local } from './core.mjs'
import { launchLocalChrome } from './easy-verify.mjs'
import { investigate } from './explore.mjs'
import { source } from './incentives.mjs'
import { current, tx } from './store.mjs'

const mini = (c) => c === 'wechat' || c === 'toutiao'

// Preserve the visible controls needed to test the same interaction on Web.
// Keep source, game state fields, bindings and browser errors out of this summary.
function summary({ type, label, files, route, target, originalControl, confirm, proofs, branches }) {
  return {
    type,
    label,
    files,
    route,
    target,
    originalControl,
    confirm,
    branches,
    proofs: proofs.map((proof) => {
      const {
        channel,
        ok,
        previous,
        credited,
        final,
        debitObserved,
        cost,
        balanceAtPurchase,
        controlBlocked,
        controlEmpty,
        scoreRetained,
        framesAfter,
        controlStillOver,
        persistence,
      } = proof
      return {
        channel,
        ok,
        previous,
        credited,
        final,
        debitObserved,
        cost,
        balanceAtPurchase,
        controlBlocked,
        controlEmpty,
        scoreRetained,
        framesAfter,
        controlStillOver,
        persistence,
        effects: (proof.effect || [])
          .filter((v) => typeof v === 'string')
          .slice(0, 3)
          .map((v) => v.slice(0, 100)),
        effectObserved: type === 'revive' ? controlStillOver && framesAfter >= 5 : !!proof.effect?.length,
      }
    }),
  }
}

export async function adsReward(p, db, opts = {}) {
  const channels = p.targets.filter(mini)
  const existing = !!p.cfg.incentive
  const result = {
    ok: false,
    applied: false,
    existing,
    channels,
    recorded: { source: 'preview', rows: 0 },
    attempts: [],
  }
  const fail = (reason) => ({ ...result, reason })
  if (!channels.length) return fail('请在工程内选择微信或抖音小游戏验证奖励。')
  if (
    !p.cfg.portable ||
    p.cfg.canvas ||
    p.cfg.canvasRoot ||
    p.cfg.lobby ||
    channels.some((c) => p.cfg.channels[c]?.project)
  )
    return fail('仅支持从原始 H5 自动转换、未开启大厅的小游戏。')
  if (existing && !p.cfg.earnStamp) return fail('已有自定义权益，已保留。请按原绑定路线复验。')

  const bind = opts.apply === true && !existing
  const active = () => p.all.some((c) => current(db, c).ads)
  const disabled = '请先关闭所有渠道的广告，再绑定共享权益。'
  if (bind && active()) return fail(disabled)

  const config = local(p.root, 'h5port.json')
  const cfg = structuredClone(p.cfg)
  delete cfg.incentive
  delete cfg.earnStamp
  for (const c of channels) cfg.channels[c] = { appId: '', adUnitId: '' }
  const record = {
    viewport: cfg.orientation === 'landscape' ? { width: 844, height: 390 } : { width: 390, height: 844 },
    screens: [],
    attempts: [],
    candidates: [],
  }
  let chrome, stamp
  try {
    chrome = await launchLocalChrome()
    const browser = {
      newContext: (options) => chrome.newContext({ ...options, offline: true }),
    }
    stamp = await investigate(
      { ...p, cfg, targets: channels, browser, progress: opts.progress, probeOnly: opts.probeOnly },
      db,
      record,
    )
  } catch {
    return fail(chrome ? '本机游戏探测失败，请先检查原包和小游戏启动画面。' : '无法启动本机 Chrome。')
  } finally {
    await chrome?.close().catch(() => {})
  }
  result.attempts = record.attempts.map(({ type, ok, files, proofs }) => ({
    type,
    ok,
    files,
    stopped: proofs
      ?.filter((x) => !x.ok)
      .map((x) => ({
        channel: x.channel,
        reason:
          type === 'revive' && x.grantVerified && x.credited === 1 && x.final === 0 && x.overlayRemains
            ? '模拟发放 1 条生命后，观察期内生命再次归零，结算仍可见。'
            : type === 'revive'
              ? '未能确认原局继续且保留分数。'
              : '未确认游戏原控件消费及对应效果。',
      })),
  }))
  result.screens = record.screens.length
  result.candidates = record.candidates.length
  if (record.recorded) result.recorded = record.recorded
  const selected = record.selected
  if (!stamp || !selected || !record.order?.ok || (!opts.probeOnly && !result.recorded.rows)) {
    const stopped = result.attempts.flatMap((x) => x.stopped || [])[0]
    return fail(
      stopped
        ? (stopped.channel === 'wechat' ? '微信' : '抖音') +
            stopped.reason +
            '本次未绑定，可单独选择其他渠道复验。'
        : record.attempts.length
          ? '未能证明奖励在原玩法中生效。已保留原玩法。'
          : '本次未找到能验证消耗或复活效果的奖励。已保留原玩法。',
    )
  }
  if (selected.dock.controls) return fail('激励入口可能遮挡原有控件，保留原玩法。')
  if (
    existing &&
    (stamp !== p.cfg.earnStamp || JSON.stringify(selected.rule) !== JSON.stringify(p.cfg.incentive))
  )
    return fail('本次识别结果与原绑定不一致，已保留原配置。')
  result.selected = summary(selected)
  result.order = {
    ok: true,
    scope: record.order.scope,
    items: record.order.items.map(({ channel, ok, units, grants }) => ({ channel, ok, units, grants })),
  }

  const changed = '验证期间游戏脚本或配置已变化，请重新验证。'
  try {
    if (hash(JSON.stringify([(await source(p)).js, selected.rule])) !== stamp) return fail(changed)
  } catch {
    return fail(changed)
  }
  return tx(db, () => {
    if (JSON.stringify(json(config)) !== JSON.stringify(p.cfg)) return fail(changed)
    if (bind) {
      if (active()) return fail(disabled)
      const next = { ...p.cfg, incentive: selected.rule, earnStamp: stamp }
      atomic(config, JSON.stringify(next, null, 2) + '\n')
      p.cfg = next
      result.applied = true
    }
    // Let the Web verifier reuse the proven binding without serializing it
    // to the report or persisting a preview-only rule in the project.
    Object.defineProperties(result, {
      verifiedRule: { value: structuredClone(selected.rule) },
      verifiedStamp: { value: stamp },
    })
    result.ok = true
    return result
  })
}
