import { profileRevision, reportProfile, checkProfileLocation } from './report-profile.mjs'
import { dyEmptyReason, evidence, failure, toutiaoBatch } from './hub-evidence.mjs'
import { open, tx } from './store.mjs'
import { assert, day, dateBefore, validDay, hash } from './core.mjs'
import { features, capabilities, keyFor, readiness, observe } from './hub-sources.mjs'
import { addReviews } from './reviews.mjs'

const exists = (db, t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t)
const validKeys = (item, list) =>
  item && typeof item === 'object' && !Array.isArray(item) && Object.keys(item).every((k) => list.includes(k))
function save(db, key, c, at, from, until, readings, revision) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS hub_observed (seq INTEGER PRIMARY KEY, channel TEXT, scope TEXT, feature TEXT, at TEXT, start TEXT, end TEXT, status TEXT, body TEXT)',
  )
  const put = db.prepare(
    'INSERT INTO hub_observed(channel,scope,feature,at,start,end,status,body) VALUES(?,?,?,?,?,?,?,?)',
  )
  for (const r of readings) {
    const body = r.value || { failure: r.failure }
    const protectedReport = ['wechat', 'toutiao', 'bilibili'].includes(c)
    put.run(
      c,
      key,
      r.key,
      at,
      from,
      until,
      r.status,
      JSON.stringify(protectedReport ? { ...body, profileStamp: hash(revision) } : body),
    )
    db.prepare(
      "DELETE FROM hub_observed WHERE channel=? AND feature=? AND seq NOT IN (SELECT seq FROM hub_observed WHERE channel=? AND feature=? ORDER BY seq DESC LIMIT 30) AND seq NOT IN (SELECT seq FROM hub_observed WHERE channel=? AND feature=? AND scope=? AND status='read' ORDER BY seq DESC LIMIT 1)",
    ).run(c, r.key, c, r.key, c, r.key, key)
  }
}
export function cached(p, db, c) {
  if (!exists(db, 'hub_observed')) return []
  const rows = db
    .prepare(
      'SELECT seq,feature,at,start,end,status,body FROM hub_observed WHERE channel=? AND scope=? ORDER BY seq DESC',
    )
    .all(c, keyFor(p, c))
  const reads = Object.keys(features(p, c)).flatMap((key) => {
    const group = rows.filter((r) => r.feature === key)
    if (!group.length) return []
    const top = group[0],
      success = group.find((r) => r.status === 'read'),
      value = success ? JSON.parse(success.body) : null
    const latest = JSON.parse(top.body)
    const profileChanged = !!latest?.profileStamp && latest.profileStamp !== hash(profileRevision())
    if (value) delete value.profileStamp
    const previous = group.filter((r) => r.status === 'read')[1]
    let changed = null
    if (previous && top.status === 'read') {
      const before = JSON.parse(previous.body)
      if (!value.rows) changed = JSON.stringify(before) !== success.body
      else {
        const common = new Map(before.rows.map((r) => [r.day, JSON.stringify(r)]))
        const checks = value.rows.filter((r) => common.has(r.day))
        if (checks.length) changed = checks.some((r) => JSON.stringify(r) !== common.get(r.day))
      }
    }
    return [
      {
        key,
        name:
          latest?.api === 'getGameAnalysisData'
            ? key === 'wxTrend'
              ? '小游戏日活、访问次数与注册用户'
              : '小游戏注册留存（微信统计日原值）'
            : features(p, c)[key],
        ...(latest?.api === 'getGameAnalysisData'
          ? {
              api: latest.api,
              pending: latest.pending?.length || 0,
              ...(!profileChanged && Array.isArray(latest.coverage) ? { coverage: latest.coverage } : {}),
            }
          : {}),
        at: top.at,
        status: top.status,
        proof: latest?.proof,
        ...(c === 'toutiao' && top.status === 'empty' && latest?.proof === 'authorized'
          ? { emptyReason: dyEmptyReason(latest.emptyCode) }
          : {}),
        profileChanged,
        failure: top.status === 'failed' ? failure(latest?.failure) : undefined,
        from: top.start,
        end: top.end,
        successAt: success?.at,
        successStart: value?.rows?.[0]?.day || success?.start,
        successEnd: value?.rows?.at(-1)?.day || success?.end,
        valueSource: !success ? 'none' : top.status === 'read' ? 'current' : 'cached',
        value,
        changed,
      },
    ]
  })
  return c === 'toutiao' ? toutiaoBatch(reads) : reads
}
function records(p, db, c, source) {
  if (!exists(db, 'review_log') || source === 'demo') return []
  return db
    .prepare('SELECT body FROM review_log WHERE channel=? AND source=? ORDER BY ms DESC LIMIT 100')
    .all(c, source)
    .map((r) => JSON.parse(r.body))
}
export function connection(p, db, c, source) {
  const setup = readiness(p, c)
  const reads = source === 'live' ? cached(p, db, c) : []
  const log = records(p, db, c, source)
  const latest = [
    ...new Map(
      log
        .slice()
        .reverse()
        .map((r) => [r.version, r]),
    ).values(),
  ]
  const live = latest
    .filter((r) => r.status === 'live')
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  const current = log.find((r) => r.version === p.cfg.version)
  const at = reads[0]?.at
  const account = evidence(db, c, setup, reads)
  const state = reads.length
    ? reads.every((r) => r.status === 'read') && !account.gaps && account.status !== 'changed'
      ? 'read'
      : reads.some((r) => r.status === 'read')
        ? 'partial'
        : 'failed'
    : setup.ready
      ? 'ready'
      : capabilities[c]
        ? 'missing'
        : 'manual'
  return {
    channel: c,
    ...setup,
    at,
    state,
    reads,
    current,
    live,
    log,
    capabilities: Object.values(features(p, c)),
    stale: account.stale,
    account,
  }
}
export function connectAlerts(conn, list) {
  const issue = (category, level, title, evidence, next) =>
    list.push({ category, level, title, evidence, next })
  const account = conn.account
  if (conn.expiry === 'expired' || conn.expiry === 'soon')
    issue(
      'data',
      conn.expiry === 'expired' ? 1 : 2,
      conn.expiry === 'expired' ? '报表授权已过期' : '报表授权将在一天内过期',
      conn.expiresAt,
      '在外部更新报表凭据后重新核验',
    )
  if (account?.status === 'changed')
    issue('data', 2, '渠道报表清单已更换', '上次核验针对更新前的清单', '重新核验并核对授权目标')
  if (account?.gaps)
    issue(
      'data',
      2,
      '渠道日报有缺项',
      account.gaps + ' 个指标日未返回，不按零计算',
      '先排除统计延迟并核对缺失日期',
    )
  if (account?.ledger.diffs.length)
    issue(
      'data',
      1,
      '渠道读数与正式账本不符',
      account.ledger.diffs.length + ' 项同口径差异',
      '逐日核对渠道修订，保留原账本',
    )
  if (conn.reads.some((r) => r.key === 'status' && r.status === 'read' && r.value?.failed))
    issue(
      'release',
      1,
      '渠道任务含失败信息',
      '本次小站查询返回失败原因',
      '核对平台任务详情与对应版本，再决定如何处理',
    )
  if (conn.current?.status === 'rejected')
    issue(
      'release',
      1,
      '本版有驳回记录',
      '人工登记 v' + conn.current.version + ' · ' + conn.current.note,
      '核对最新平台回执和驳回原因，指派修正后复查',
    )
  if (conn.reads.some((r) => r.status !== 'read'))
    issue(
      'data',
      2,
      '部分渠道数据未读到',
      conn.reads
        .filter((r) => r.status !== 'read')
        .map((r) => r.name + (r.failure ? ' · ' + r.failure.reason : ''))
        .join('、'),
      '区分无数据与查询失败，检查授权和时间范围',
    )
  if (conn.stale)
    issue('data', 2, '平台读数超过一天', '上次查询 ' + conn.at, '刷新渠道连接，确认最近一个完整统计日')
  const ad = conn.reads.find((r) => r.key === 'service' && r.status === 'read')?.value
  if (ad?.issues?.length)
    issue(
      'money',
      1,
      '平台广告条件未满足',
      ad.issues.join('、'),
      '核对广告服务、广告位与资料开关，未验证实际填充',
    )
  for (const r of conn.reads)
    if (r.changed)
      issue(
        'data',
        2,
        '平台读数有变化',
        r.name + (r.value.rows ? ' · 相同日期数据有修订' : ' · 与上次核验不同'),
        '核对来源、日期与当前账本，防止沿用旧报表',
      )
}
export function reviewAction(p, db, input) {
  const { kind, source, data, commit } = input
  assert(
    kind === 'review' &&
      ['live', 'preview'].includes(source) &&
      Array.isArray(data) &&
      data.length &&
      data.every((r) =>
        validKeys(r, ['game', 'source', 'channel', 'version', 'at', 'ref', 'status', 'note']),
      ),
    '回执内容或来源无效',
  )
  db.exec('SAVEPOINT hub_review')
  let ok = false
  try {
    const result = addReviews(p, db, source, data)
    ok = commit === true
    return {
      kind,
      source,
      items: data.map(({ channel, status, version, ref, note, at }) => ({
        channel,
        status,
        version,
        ref,
        note,
        at,
      })),
      ...result,
    }
  } finally {
    if (!ok) db.exec('ROLLBACK TO hub_review')
    db.exec('RELEASE hub_review')
  }
}
export function readPortfolio(
  roots,
  { getProject, inflight, audit, multiple, selectKeys },
  reader = observe,
) {
  return async (route, req) => {
    assert(
      validKeys(req, ['jobs', 'end', 'days']) &&
        Array.isArray(req.jobs) &&
        req.jobs.length &&
        req.jobs.length <= 32,
      '需选择 1 到 32 款游戏',
    )
    if ([...roots.values()].every((root) => typeof root === 'string')) checkProfileLocation(roots)
    const revision = profileRevision()
    const { end, days } = req
    const pull = route === 'read-many'
    if (pull)
      assert(
        validDay(end) && end < day() && Number.isInteger(days) && days >= 1 && days <= 90,
        '只读核验需选择已结束的 1 至 90 天',
      )
    const jobs = req.jobs.map((j) => {
      assert(
        validKeys(j, ['game', 'channels']) && roots.has(j.game) && !inflight.has(j.game),
        '未知游戏或正在执行其他操作',
      )
      const p = getProject(roots, j.game)
      assert(
        Array.isArray(j.channels) &&
          j.channels.length &&
          new Set(j.channels).size === j.channels.length &&
          j.channels.every((c) => p.all.includes(c)),
        '明确选择有效渠道',
      )
      return { ...j, p }
    })
    assert(new Set(jobs.map((j) => j.game)).size === jobs.length, '游戏重复')
    const identities = new Set()
    for (const j of jobs)
      for (const c of j.channels) {
        if (!['wechat', 'toutiao', 'bilibili'].includes(c)) continue
        const { app } = reportProfile(j.p, c)
        const id = c === 'bilibili' ? app.toyId : app.appId
        if (!id) continue
        const key = c + '/' + id
        assert(!identities.has(key), '多个游戏共用同一渠道应用标识，请核对绑定以免重复计数')
        identities.add(key)
      }
    if (!pull) {
      assert(route === 'preview-read', '仅支持核验和预览')
      const imports = []
      for (const { game, p, channels } of jobs) {
        const db = open(p)
        try {
          const data = channels.flatMap((c) => {
            const rows = cached(p, db, c)
            if (!rows.length) return []
            const setup = readiness(p, c)
            const proof = evidence(db, c, setup, rows)
            assert(!rows.some((r) => r.profileChanged), '外部报表清单已更换，请重新核验')
            assert(setup.ready && !proof.stale, '配置缺失、已过期或缓存超过一天，请重新核验')
            if (c === 'wechat' && rows.some((r) => r.key === 'wxTrend'))
              assert(proof.targetVerified, '微信访问数据尚无应用归属证明，仅支持查看，禁止合入')
            if (['bilibili', 'toutiao', 'wechat'].includes(c))
              assert(
                !proof.gaps && rows.every((r) => r.status === 'read'),
                '报表不完整，请选择有完整数据的日期重新核验',
              )
            return importable(rows).map((x) => ({ ...x, game, source: 'live' }))
          })
          if (data.length) imports.push({ game, input: { kind: 'daily', source: 'live', data } })
        } finally {
          db.close()
        }
      }
      assert(imports.length, '没有可导入的最近成功日报，请先核验')
      return multiple('preview-many', { jobs: imports }, true)
    }
    const items = []
    for (const j of jobs) inflight.add(j.game)
    try {
      for (const { game, p, channels } of jobs) {
        for (const c of channels) {
          if (profileRevision() !== revision) {
            items.push({ game, channel: c, error: '外部报表配置已变动，请重新核验' })
            continue
          }
          const scope = keyFor(p, c)
          const config = readiness(p, c)
          if (!config.ready) {
            items.push({ game, channel: c, skipped: true, reason: config.reason })
            continue
          }
          const readings = []
          let stop
          for (const key of selectKeys ? selectKeys(p, c) : Object.keys(features(p, c))) {
            if (stop) {
              readings.push({ key, status: 'failed', failure: stop })
              continue
            }
            try {
              assert(profileRevision() === revision, '配置已变动')
              const gameTrend =
                key === 'wxRetain' &&
                readings.some((r) => r.key === 'wxTrend' && r.value?.api === 'getGameAnalysisData')
              const value = await reader(p, c, key, { days, end, ...(gameTrend ? { gameTrend } : {}) })
              if (key === 'wxRetain' && !value.api) {
                const trend = readings.find((r) => r.key === 'wxTrend')?.value?.rows || []
                const bases = value.bases || {}
                delete value.bases
                if (trend.some((row) => Object.hasOwn(bases, row.day) && row.newUsers !== bases[row.day]))
                  throw Object.assign(Error('微信留存基数与新用户数不一致'), { code: 'WX_BASE' })
                value.noCohort = trend
                  .filter((row) => row.newUsers === 0 && bases[row.day] === 0)
                  .map((row) => row.day)
              }
              const noMatureDay = key === 'wxRetain' && !value.api && value.noCohort.length === days - 1
              readings.push({
                key,
                status: !noMatureDay && value.rows?.length === 0 ? 'empty' : 'read',
                value,
              })
            } catch (error) {
              const issue = failure(error)
              if (
                (c === 'taptap' && issue.code === 'TAP_TARGET') ||
                (c === 'wechat' && issue.code === 'WX_APP_MISMATCH') ||
                (c === 'toutiao' && issue.code === 'TARGET')
              ) {
                // An explicit contradiction invalidates the entire response set, even earlier successes.
                for (const r of readings) {
                  delete r.value
                  Object.assign(r, { status: 'failed', failure: issue })
                }
                stop = issue
              }
              if (
                (c === 'wechat' &&
                  ['WX_TOKEN_INVALID', 'WX_TOKEN_EXPIRED', 'WX_RATE_LIMIT', 'WX_IP'].includes(issue.code)) ||
                (c === 'toutiao' &&
                  ['TOKEN_INVALID', 'TOKEN_EXPIRED', 'LIMIT', 'UNPUBLISHED'].includes(issue.code))
              )
                stop = issue
              readings.push({ key, status: 'failed', failure: issue })
            }
          }
          const at = new Date().toISOString()
          try {
            const current = getProject(roots, game)
            assert(hash(JSON.stringify(current.cfg)) === hash(JSON.stringify(p.cfg)), '目标变化')
            assert(
              profileRevision() === revision && keyFor(current, c) === scope && readiness(current, c).ready,
              '报表绑定已变动',
            )
            const db = open(p)
            try {
              tx(db, () => {
                save(db, scope, c, at, dateBefore(days - 1, end), end, readings, revision)
                audit(
                  db,
                  'observed',
                  c +
                    ' · ' +
                    end +
                    ' · 读取 ' +
                    readings.filter((r) => r.status === 'read').length +
                    '/' +
                    readings.length +
                    ' 个接口',
                )
              })
              const reads = cached(p, db, c)
              items.push({
                game,
                channel: c,
                at,
                reads: reads.map((r) =>
                  r.status === 'read' ? r : { ...r, value: null, valueSource: 'none' },
                ),
                account: evidence(db, c, config, reads),
              })
            } finally {
              db.close()
            }
          } catch {
            items.push({ game, channel: c, error: '绑定或项目已变化，或本地缓存写入失败，请复核' })
          }
        }
      }
    } finally {
      for (const j of jobs) inflight.delete(j.game)
    }
    return {
      ok: items.every(
        (i) =>
          !i.skipped &&
          !i.error &&
          !i.account.gaps &&
          !['split', 'conflict', 'stale', 'changed'].includes(i.account.status) &&
          i.reads.length > 0 &&
          i.reads.every((r) => r.status === 'read'),
      ),
      readOnly: true,
      ledgerChanged: false,
      items,
    }
  }
}
export function importable(reads) {
  const rows = new Map()
  for (const r of reads) {
    if (!['device', 'ads', 'toy', 'behavior', 'wxTrend'].includes(r.key) || r.status !== 'read') continue
    for (const raw of r.value.rows) {
      // Reject financial fields in audience reports *before* filtering
      // display-only metrics, regardless of the order of the two reads.
      if (['behavior', 'toy', 'wxTrend'].includes(r.key))
        assert(!('revenueFen' in raw || 'impressions' in raw), '核验批次出现冲突读数')
      const x = ['wxTrend', 'behavior', 'toy'].includes(r.key)
        ? {
            day: raw.day,
            channel: raw.channel,
            version: raw.version,
            ...(raw.visits == null ? {} : { visits: raw.visits }),
            users: raw.users,
          }
        : raw
      const k = JSON.stringify([x.channel, x.version, x.day])
      const row = rows.get(k) || {}
      assert(
        Object.entries(x).every(([name, n]) => !(name in row) || row[name] === n),
        '核验批次出现冲突读数',
      )
      rows.set(k, { ...row, ...x })
    }
  }
  return [...rows.values()]
}
