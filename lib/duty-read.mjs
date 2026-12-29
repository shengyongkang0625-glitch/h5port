import { assert, project, dateBefore } from './core.mjs'
import { forReports } from './data-sources.mjs'
import { readPortfolio } from './hub-connect.mjs'
import { reportProfile } from './report-profile.mjs'
import { features, readiness } from './hub-sources.mjs'
import { staleRead } from './hub-evidence.mjs'

// Keep each authorised application independent. Work from one timestamp and
// one proof of ownership, even when the previous CLI call read more metrics.
const proof = {
  taptap: ['application'],
  wechat: ['inventory', 'issued'],
  toutiao: ['authorized'],
  bilibili: ['owner'],
}
const tools = {
  taptap: 'taptap-cli',
  wechat: '微信报表接口',
  toutiao: 'dymg',
  bilibili: 'toy',
  douyin: 'douyin-interact-bridge-cli',
  leyuan: '233',
}
const keys = (p, c) =>
  c === 'taptap'
    ? ['service', 'versions', 'device', 'store', 'iap', 'retention']
    : Object.keys(features(p, c))
const essentials = {
  taptap: ['service', 'device', 'versions'],
  toutiao: ['ads', 'behavior'],
  wechat: ['ads', 'wxTrend'],
  bilibili: ['toy'],
  douyin: ['status'],
  leyuan: ['listing'],
}
function checked(c, reads, end, at) {
  const batch = reads.filter((x) => x.at === at && x.end === end && !x.profileChanged && !staleRead(x.at))
  const owned =
    !proof[c] || batch.some((r) => ['read', 'empty'].includes(r.status) && proof[c].includes(r.proof))
  const good = batch.filter((r) => r.status === 'read' && r.valueSource === 'current')
  const failed = batch.find((r) => r.status === 'failed')
  const gap = batch.find(
    (r) =>
      essentials[c]?.includes(r.key) &&
      (r.status !== 'read' || (r.value?.rows && !r.value.rows.some((x) => x.day === end))),
  )
  const reason =
    failed?.failure?.reason ||
    (!batch.length
      ? '快照过期、绑定有变或日期不符'
      : !owned
        ? '作品归属未核实，读数已隔离'
        : gap
          ? gap.name + '未覆盖统计日'
          : !good.length
            ? '平台未返回有效记录'
            : '')
  return { reads: owned ? good : [], reason }
}
export async function readDuty(roots, jobs, end, opts, reader) {
  const pulls = [],
    bound = [],
    targets = new Set()
  function getProject(map, id) {
    const p = forReports(project(map.get(id)))
    assert(p.cfg.id === id, '工程绑定已改变，请重新核对')
    return p
  }
  if (opts.online) {
    for (const { game, channels } of jobs) {
      const p = getProject(roots, game)
      const selected = []
      for (const c of channels) {
        const setup = readiness(p, c),
          { app, invalid } = reportProfile(p, c)
        if (!setup.bound) {
          if (opts.to || invalid)
            pulls.push({
              game, channel: c, skipped: true, reason: setup.reason, tool: tools[c],
              // No query was attempted. Keep the coverage gap without recording a failed read.
              ...(!invalid ? { unbound: true, reads: [] } : {}),
            })
          continue
        }
        const key = c + '/' + (app.appId || app.toyId || app.gameCode || app.taskId)
        assert(!targets.has(key), '多个游戏共用同一渠道应用，请先核对绑定')
        targets.add(key)
        selected.push(c)
      }
      if (selected.length) bound.push({ game, channels: selected })
    }
    if (bound.length) {
      const read = readPortfolio(
        roots,
        { getProject, inflight: new Set(), audit: () => {}, selectKeys: keys },
        reader,
      )
      const run = async (jobs) => (await read('read-many', { jobs, days: 14, end })).items
      for (let offset = 0; offset < bound.length; offset += 32) {
        const items = await run(bound.slice(offset, offset + 32))
        for (let result of items) {
          const { game, channel: c } = result
          const failures = result.reads?.filter((r) => r.at === result.at && r.status === 'failed')
          const retry =
            !!failures?.length &&
            failures.every((r) => ['NETWORK', 'WX_HTTP', 'WX_BUSY'].includes(r.failure?.code))
          if (retry) result = (await run([{ game, channels: [c] }]))[0]
          const { error, reason, at, reads, skipped } = result
          const status = checked(c, reads || [], end, at)
          const tool =
            c === 'toutiao' && reportProfile(getProject(roots, game), c).app.reportTool !== 'dymg'
              ? '抖音报表接口'
              : tools[c]
          pulls.push({
            game,
            channel: c,
            tool,
            at,
            skipped,
            retried: retry,
            reason: error || reason || status.reason,
            reads: reads
              ?.filter((r) => r.at === at)
              .map((r) => ({ key: r.key, status: r.status, days: r.value?.rows?.length })),
          })
        }
      }
    }
  }
  const filterLink = (game, c, link) => {
    if (opts.source === 'preview')
      return { ...link, expiry: undefined, account: undefined, reads: [], state: 'local' }
    const actual = pulls.find((x) => x.game === game && x.channel === c)
    if (actual?.unbound) return { ...link, reads: [], stale: false, account: undefined }
    const at = opts.online
      ? actual?.at
      : link.reads
          .map((x) => x.at)
          .sort()
          .at(-1)
    const current = checked(c, link.reads, end, at)
    const reason = actual?.reason || ((actual || at) && current.reason)
    const unavailable = !!actual && !actual.at
    return {
      ...link,
      at,
      reads: unavailable ? [] : current.reads,
      stale: false,
      state: reason ? 'failed' : at ? 'read' : link.state,
      failedReason: reason,
      account: undefined,
    }
  }
  return { pulls, filterLink, resolveProject: opts.source === 'preview' ? undefined : forReports }
}
