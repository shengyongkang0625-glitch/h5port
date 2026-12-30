import { rewardIssue } from './ads-proof.mjs'
import { isMiniPreview } from './compat.mjs'
import { releaseIssue } from './release-proof.mjs'
import { hash, assert, channels } from './core.mjs'
import { build } from './build.mjs'
import { requirementDetails, send, checkOfficial, cover } from './adapters.mjs'
import { adIssues } from './diagnose.mjs'
import { tx } from './store.mjs'

function set(db, mode, c, key, status, body) {
  db.prepare('INSERT OR REPLACE INTO uploads VALUES(?,?,?,?,?,?)').run(
    mode,
    c,
    key,
    status,
    new Date().toISOString(),
    JSON.stringify(body),
  )
}
export function history(db, mode) {
  const stmt = mode
    ? db.prepare('SELECT * FROM uploads WHERE mode=? ORDER BY at DESC LIMIT 100')
    : db.prepare('SELECT * FROM uploads ORDER BY at DESC LIMIT 100')
  return stmt.all(...(mode ? [mode] : [])).map(({ body, ...item }) => ({ ...item, ...JSON.parse(body) }))
}
export function reconcile(db, c, key, result) {
  assert(['absent', 'uploaded'].includes(result), '请提供核实结果 absent 或 uploaded')
  return tx(db, () => {
    const row = db.prepare("SELECT * FROM uploads WHERE mode='live' AND channel=? AND k=?").get(c, key)
    assert(row && ['unknown', 'running'].includes(row.status), '只能核对结果未知或中断的上传')
    const status = result === 'absent' ? 'retryable' : 'confirmed'
    set(db, 'live', c, key, status, { ...JSON.parse(row.body), manual: true })
    return { channel: c, key, status, manual: true }
  })
}
export async function batch(p, db, cmd, opts) {
  if (opts.ide)
    assert(
      ((cmd === 'check' && opts.official && !opts.execute) || (cmd === 'publish' && !opts.official)) &&
        !opts.sandbox &&
        p.targets.length === 1 &&
        p.targets[0] === 'toutiao',
      'IDE 编译仅适用于抖音小游戏单渠道预检',
    )
  assert(
    !opts.sandbox && (!opts.execute || (cmd === 'publish' && !opts.official && !opts['dry-run'])),
    '执行参数与预检不兼容',
  )
  const mode = opts.execute ? 'live' : 'plan'
  async function one(c) {
    let key,
      started = false,
      reserved = false,
      body = {}
    try {
      const a = build(p, db, c)
      if (cmd === 'build') return { ...a.info, status: 'built' }
      if (cmd === 'check') {
        if (opts.official && ['crazygames', 'game4399', 'web', 'kuaishou', 'qq'].includes(c))
          return {
            ...a.info,
            status: 'unavailable',
            check: '只完成本地包检查，此端无自动官方预检',
            next: channels[c].route,
          }
        const level = !opts.official
          ? 'local'
          : ['wechat', 'toutiao', 'alipay', 'bilibili'].includes(c)
            ? 'tool-only'
            : c === 'quickgame'
              ? 'debug-build'
              : 'preflight'
        try {
          if (opts.ide) {
            const { checkDouyinIde } = await import('./douyin-ide.mjs')
            const result = await checkDouyinIde(p, a, opts.journey)
            return { ...a.info, ...result, status: result.ok ? 'checked' : 'failed' }
          }
          const proof = opts.official ? await checkOfficial(p, a) : {}
          const { version: sdkVersion, ...details } = proof
          return {
            ...a.info,
            status: 'checked',
            level,
            sdkVersion,
            ...details,
          }
        } catch (e) {
          return { ...a.info, status: 'failed', level: opts.ide ? 'ide' : level, error: e.message }
        }
      }
      const idePlan = mode === 'plan' && c === 'toutiao' && (opts.ide || p.cfg.officialPlan === true)
      const app = p.cfg.channels[c],
        blockers = requirementDetails(p, c, idePlan ? { ...opts, ide: true } : opts),
        issues = blockers.map(({ message }) => message)
      function add(code, message) {
        blockers.push({ code, message, fields: [] })
        issues.push(message)
      }
      function blocked(code, ...messages) {
        for (const message of messages) add(code, message)
        return { ...a.info, status: 'blocked', issues, blockers }
      }
      if (['wechat', 'toutiao'].includes(c) && isMiniPreview(a.files))
        return blocked('DIAGNOSTIC_ONLY', '禁止上传真机诊断副本或模拟奖励副本，请使用原始发行工程')
      if (idePlan && (opts.ide || app.appId)) {
        try {
          const { verifiedDirectory } = await import('./dy-develop.mjs')
          verifiedDirectory(p, a)
        } catch (e) {
          add('IDE_PROOF_REQUIRED', e.message)
        }
      }
      if (p.cfg.exclusiveWeb && channels[c].format === 'h5' && p.cfg.exclusiveWeb !== c)
        return blocked('EXCLUSIVE_CONFLICT', '与已配置 Web 独家范围冲突')
      if (a.info.conversion?.rooms)
        return blocked('LOCAL_ROOMS_ONLY', '仅支持本机房间演练，尚未接入小游戏联机服务')
      if (app.adUnitId === 'local-test')
        return blocked('TEST_AD_UNIT', '请删除本机广告占位后再上传')
      if (a.info.requestedAds) {
        const missing = adIssues(p, c, a.info)
        const unsafe = rewardIssue(p, db, c)
        if (unsafe) missing.push(unsafe)
        if (missing.length) return blocked('AD_PROOF_REQUIRED', ...missing)
      }
      if (channels[c].manual)
        return {
          ...a.info,
          status: 'handoff',
          next: channels[c].route,
          url: channels[c].url,
          uploaded: false,
        }
      if (c === 'leyuan' && app.reviewedSha256 && app.reviewedSha256 !== a.info.sha256)
        add('REVIEW_MISMATCH', '已审摘要与当前包不一致')
      const coverData = c === 'douyin' && app.cover && !issues.length ? cover(p) : null
      const target =
        c === 'taptap'
          ? [app.devId, app.appId]
          : c === 'poki'
            ? app.gameId
            : c === 'web'
              ? (() => {
                  try {
                    return new URL(app.receiver).origin + new URL(app.receiver).pathname
                  } catch {
                    return ''
                  }
                })()
              : channels[c].format === 'mini'
                ? app.appId
                : c === 'bilibili'
                  ? app.toyId || app.slug
                  : app.taskId || 'new'
      key = hash(
        JSON.stringify([
          p.cfg.id,
          c,
          p.cfg.version,
          a.info.sha256,
          target,
          p.cfg.orientation,
          p.cfg.name,
          coverData && hash(coverData),
        ]),
      )
      body = { version: p.cfg.version, sha256: a.info.sha256, target, kind: a.info.kind }
      if (mode === 'plan')
        return {
          ...a.info,
          key,
          target,
          issues,
          blockers,
          status: issues.length ? 'blocked' : 'planned',
          effect: channels[c].output,
          ...(p.cfg.officialPlan === true && ['taptap', 'wechat', 'toutiao', 'bilibili'].includes(c)
            ? {
                matchedPreflight: !issues.length && !releaseIssue(p, c, a, key, idePlan),
                ...(idePlan ? { route: 'ide' } : {}),
              }
            : {}),
        }
      if (mode === 'live') {
        const issue = releaseIssue(p, c, a, key, opts.ide)
        if (issue) add('PREFLIGHT_REQUIRED', issue)
      }
      const prior = tx(db, () => {
        const old = db
          .prepare('SELECT status,body FROM uploads WHERE mode=? AND channel=? AND k=?')
          .get(mode, c, key)
        if (old && !['failed', 'retryable'].includes(old.status)) return old
        if (issues.length) return null
        set(db, mode, c, key, 'running', body)
        reserved = true
      })
      if (prior) return { channel: c, key, ...JSON.parse(prior.body), status: prior.status, reused: true }
      if (issues.length) return { channel: c, key, status: 'blocked', issues, blockers }
      const receipt = opts.ide
        ? await (
            await import('./dy-develop.mjs')
          ).uploadIde(p, a, () => {
            started = true
          })
        : await send(
            p,
            a,
            key,
            () => {
              started = true
            },
            coverData,
          )
      const status = 'uploaded'
      body.receipt = receipt
      set(db, mode, c, key, status, body)
      return { channel: c, key, status, ...body }
    } catch (e) {
      const status = started && !e.preflightRejected ? 'unknown' : 'failed'
      if (e.task) body.task = e.task
      body.error = e.message
      if (reserved) set(db, mode, c, key, status, body)
      return { channel: c, key, status, ...body }
    }
  }
  const results = new Array(p.targets.length)
  let cursor = 0
  async function worker() {
    while (cursor < p.targets.length) {
      const i = cursor++
      results[i] = await one(p.targets[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(p.targets.length, 4) }, worker))
  const ok = results.every((r) =>
    ['handoff', 'built', 'checked', 'uploaded', 'confirmed', 'planned'].includes(r.status),
  )
  const counts = {}
  for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1
  return {
    ok,
    game: p.cfg.id,
    command: cmd,
    allUploaded: mode === 'live' && results.every((r) => ['uploaded', 'confirmed'].includes(r.status)),
    mode: cmd === 'publish' ? mode : opts.ide ? 'ide' : 'local',
    counts,
    results,
  }
}
