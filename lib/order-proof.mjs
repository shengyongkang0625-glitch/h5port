import { assert } from './core.mjs'
import { openRewards } from './rewards.mjs'

const channels = ['wechat', 'toutiao']
const scope =
  '仅本机内存演练。请求标识和奖励差额取自所选渠道模拟试玩，订单、玩家和独立完播凭证由测试构造。未连接广告平台或业务服务端，未实际发货。'

// Read only the immediate post-claim state. A later purchase or revived round
// may legitimately spend the reward before the last frame of the trial.
function inspect(rule, rows, used) {
  assert(
    rows.length === 3 && rows[0].sha256 && rows.every((r) => r.sha256 === rows[0].sha256),
    '需要同一构建的三条试玩分支',
  )
  const revive = rule.intent === 'revive'
  const changes = revive ? rule.set : rule.add
  const fields = Object.keys(changes || {})
  const attempts = {}
  let delta
  for (const ad of ['skip', 'error', 'reward']) {
    const row = rows.find((r) => r.ad === ad)
    const ev = row?.history?.[0]
    const completed = ad === 'reward'
    assert(
      row?.ok === true &&
        row.status === 'passed' &&
        row.history?.length === 1 &&
        ev?.ad === ad &&
        ev.intent === rule.intent &&
        ev.source === 'simulation' &&
        ev.granted === completed,
      ad + ' 分支未通过模拟试玩',
    )
    const records = row.records.filter((e) => e.name.startsWith('ad_') || e.name === 'reward_grant')
    const attempt = records[0]?.attempt
    const expected = ['ad_request', 'ad_show', 'ad_' + ad]
    if (completed) expected.push('reward_grant')
    if (ad === 'error' && records.length === 2) expected.splice(1, 1)
    const eventNames = ['ad_request', 'ad_show', 'ad_skip', 'ad_error', 'ad_reward', 'reward_grant']
    assert(
      typeof attempt === 'string' &&
        /^[a-zA-Z0-9_.:-]{1,128}$/.test(attempt) &&
        !used.has(attempt) &&
        records.length === expected.length &&
        records.every((e, i) => e.name === expected[i] && e.attempt === attempt) &&
        eventNames.every((name) => (row.events?.[name] ?? 0) === Number(expected.includes(name))) &&
        (ev.attempt === undefined || ev.attempt === attempt) &&
        (!completed ||
          (ev.attempt === attempt && row.duplicateBlocked === true && row.completionCallbacks === 2)),
      ad + ' 缺少唯一、顺序匹配的试玩请求或防重复回调记录',
    )
    used.add(attempt)
    attempts[ad] = attempt
    const { before, after } = ev
    assert(
      Object.entries(rule.when || {}).every(([k, v]) => before[k] === v),
      ad + ' 分支未满足奖励条件',
    )
    assert(
      fields.length && fields.every((k) => Object.hasOwn(before, k) && Object.hasOwn(after, k)),
      '缺少奖励前后字段',
    )
    if (!completed) {
      assert(
        fields.every((k) => before[k] === after[k]),
        ad + ' 分支发生了发奖变更',
      )
      continue
    }
    let field
    if (revive) {
      assert(!rule.add && fields.every((k) => after[k] === changes[k]), '复活后状态与规则不符')
      const lives = fields.filter((k) => before[k] === 0 && after[k] === 1)
      assert(lives.length === 1, '无法唯一核实复活生命值从 0 变为 1')
      field = lives[0]
    } else {
      assert(!rule.set && fields.length === 1, '需要单个可量化的奖励字段')
      field = fields[0]
    }
    const units = after[field] - before[field]
    assert(
      [before[field], after[field], units].every(Number.isSafeInteger) &&
        units > 0 &&
        units === (revive ? 1 : changes[field]),
      '实测奖励差额与规则不符',
    )
    delta = { field, before: before[field], after: after[field], units }
  }
  return { ...delta, attempts }
}

function rehearse(p, rule, channel, trial) {
  const { units, attempts } = trial
  const order = {
    game: p.cfg.id,
    version: p.cfg.version,
    channel,
    intent: rule.intent,
    key: 'trial-' + rule.id,
  }
  const player = 'trial-owner',
    other = 'trial-other'
  const proofs = new Map()
  const now = () => 1000000
  const ledger = openRewards({ simulation: true, now, lookup: (a) => proofs.get(a) })
  const receipt = { ...order, source: 'simulation', verified: false, attempt: attempts.reward }
  const checks = []
  function check(name, reason, patch = {}, account = player) {
    const result = ledger.grant(account, { ...receipt, ...patch }, () => true)
    const ok =
      result.reason === reason &&
      result.changed === (reason === 'granted') &&
      result.granted === (reason === 'granted' || reason === 'already_granted')
    checks.push({ name, ...result, ok })
  }
  try {
    ledger.issue(player, order, units)
    check('skip', 'unverified', { attempt: attempts.skip })
    check('error', 'unverified', { attempt: attempts.error })
    check('clientOnly', 'unverified')
    // A separate fixture supplies the simulated server completion. Never use
    // client-side ad_reward or reward_grant as an independent verification.
    const completion = {
      ...order,
      player,
      attempt: attempts.reward,
      completed: true,
      endedAt: now(),
      eventId: 'fixture-' + channel,
    }
    proofs.set(completion.attempt, completion)
    check('wrongChannel', 'ineligible', { channel: channels.find((c) => c !== channel) })
    check('wrongPlayer', 'ineligible', {}, other)
    ledger.issue(other, order, units)
    check('wrongOwnerWithOrder', 'unverified', {}, other)
    check('reward', 'granted')
    check('repeat', 'already_granted')
    check('differentAttempt', 'duplicate', { attempt: attempts.skip })
    // Deliberately bind the same synthetic event to another order to exercise
    // the ledger's unique-event guard independently of the owner checks.
    const replay = { key: order.key + '-second', attempt: 'replay-' + channel }
    ledger.issue(player, { ...order, key: replay.key }, units)
    proofs.set(replay.attempt, { ...completion, ...replay })
    check('eventReplay', 'replay', replay)
    const rows = ledger.grants(player, order.game)
    const ok =
      checks.every((c) => c.ok) &&
      rows.length === 1 &&
      rows[0].units === units &&
      rows[0].attempt === attempts.reward &&
      rows[0].key === order.key &&
      rows[0].channel === channel &&
      ledger.grants(other, order.game).length === 0
    return { channel, ok, ...trial, attempt: attempts.reward, checks, grants: rows.length }
  } finally {
    ledger.close()
  }
}

export function orderProof(p, rule, validation, targets = channels) {
  assert(
    targets.length && new Set(targets).size === targets.length && targets.every((c) => channels.includes(c)),
    '请使用微信或抖音小游戏目标',
  )
  const used = new Set()
  const items = targets.map((channel) => {
    try {
      assert(
        validation?.ok === true &&
          validation.sameBuild === true &&
          Array.isArray(validation.items) &&
          validation.items.length === 3 * targets.length,
        '所选渠道均需通过三分支试玩',
      )
      const trial = inspect(
        rule,
        validation.items.filter((r) => r.channel === channel),
        used,
      )
      return rehearse(p, rule, channel, trial)
    } catch (e) {
      return { channel, ok: false, units: null, error: e.message }
    }
  })
  return { ok: items.every((i) => i.ok), scope, items }
}
