import path from 'node:path'
import fs from 'node:fs'
import { chromium } from 'playwright-core'
import { atomic, assert, hash, json, local, project, read, ver } from './core.mjs'
import { current, effective, open, operate } from './store.mjs'
import { multiOps } from './bulk.mjs'
import { page, payload } from './board.mjs'
import { batch } from './release.mjs'
import { listing } from './listing.mjs'
import { compile } from './build.mjs'
import { studioChannels } from './create.mjs'
import { recordPreview } from './play-mini.mjs'
import { adIssues } from './diagnose.mjs'
import { channels } from './catalog.mjs'
import { renderShip } from './ship-view.mjs'
import { exercise, validateFlow } from './ship-play.mjs'

const format = (x) => JSON.stringify(x, null, 2) + '\n'
function compare(a, b) {
  const u = a.split('.').map(Number),
    v = b.split('.').map(Number)
  return u[0] - v[0] || u[1] - v[1] || u[2] - v[2]
}
function adBuild(p, db, c) {
  const q = { ...p, cfg: structuredClone(p.cfg) }
  q.cfg.channels[c].adUnitId = 'local-test'
  delete q.cfg.channels[c].endpoint
  db.exec('SAVEPOINT ad_test')
  try {
    operate(db, c, { ads: true })
    return compile(q, db, c)
  } finally {
    db.exec('ROLLBACK TO ad_test;RELEASE ad_test')
  }
}
export async function ship(root, opts = {}) {
  const p = project(root),
    { cfg, targets } = p,
    version = opts.version ?? cfg.version
  assert(
    cfg.studio?.format === 1 &&
      targets.length === studioChannels.length &&
      targets.every((c) => studioChannels.includes(c)),
    'ship 适用于 create 创建的六端项目',
  )
  assert(
    ver(version) && version.split('.').every((n) => String(+n) === n) && compare(version, cfg.version) >= 0,
    '版本应为不低于当前版本的 x.y.z',
  )
  const config = local(root, 'h5port.json'),
    raw = read(config)
  const releases = local(root, 'releases'),
    dest = local(root, 'releases/' + version)
  const db = open(p)
  let dir,
    promoted = false,
    changed = false
  const r = {
    name: cfg.name,
    ok: false,
    command: 'ship',
    mode: 'local',
    game: cfg.id,
    version,
    engine: cfg.studio.engine,
    channels: [],
    tests: [],
  }
  try {
    db.exec('BEGIN IMMEDIATE')
    const previous = fs.existsSync(releases)
      ? fs.readdirSync(releases).filter(ver).sort(compare).at(-1)
      : null
    assert(
      !fs.existsSync(dest) && (!previous || compare(version, previous) > 0),
      '交付版本已存在或较低，请用 --version 设置更高版本，已有快照会保留。只改资料可直接运行 listing check',
    )
    const prior = previous ? json(local(root, 'releases/' + previous + '/report.json')) : null
    if (prior) assert(prior.ok && prior.game === cfg.id && prior.version === previous, '上一版报告不匹配')
    r.previous = previous || null
    const flow = validateFlow(json(local(root, 'flow.json')))
    const returning = flow.returning ? validateFlow({ ...flow, ...flow.returning }) : flow
    assert(returning.offer === flow.offer, 'returning 应与首玩路径验证同一激励')
    r.flow = flow
    cfg.version = version
    assert(
      targets.every((c) => !current(db, c).ads),
      'ship 交付包保持广告关闭，已配置广告的工程请使用现有单渠道验收流程',
    )
    dir = fs.mkdtempSync(path.join(p.state, 'ship-'))
    if (opts.announcement !== undefined || opts.multiplier !== undefined)
      r.ops = multiOps(p, db, 'set', null, {
        to: targets.join(','),
        announcement: opts.announcement,
        multiplier: opts.multiplier,
      })
    const jobs = []
    for (const c of targets) {
      const a = compile(p, db, c),
        ops = effective(db, c)
      assert(!a.info.ads, '交付包广告开关异常')
      atomic(path.join(dir, c + '.zip'), a.zip)
      const saved = prior?.tests.find((t) => t.channel === c && t.ad === 'off' && t.ok)?.play.saved
      if (prior) assert(saved && Object.keys(saved).length, '上一版缺失存档 ' + c)
      r.channels.push({
        channel: c,
        monetization: {
          simulation: !!flow.offer && c !== 'bilibili',
          status: c === 'bilibili' ? 'unsupported' : 'disabled',
          issues: [
            ...adIssues(p, c, a.info),
            ...(c === 'bilibili'
              ? []
              : [flow.offer ? '交付包激励关闭，广告资格和真实回调未核验' : '未选择激励点位']),
          ],
          next: channels[c].route,
        },
        sha256: a.info.sha256,
        bytes: a.zip.length,
        ads: false,
        ops: { announcement: ops.announcement, multiplier: ops.multiplier },
        warnings: a.info.warnings,
      })
      const build = c !== 'bilibili' && flow.offer ? adBuild(p, db, c) : null
      for (const carry of prior ? [saved, undefined] : [undefined]) {
        const base = { c, ops, carry, flow: carry ? returning : flow }
        jobs.push({ ...base, build: a, ad: 'off' })
        if (build) for (const ad of ['reward', 'skip', 'error']) jobs.push({ ...base, build, ad })
      }
    }
    const browser = await chromium.launch({
      channel: 'chrome',
      args: [
        '--disable-background-networking',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--host-resolver-rules=MAP * ~NOTFOUND',
        '--autoplay-policy=no-user-gesture-required',
      ],
    })
    let next = 0
    async function work() {
      while (next < jobs.length) {
        const i = next++,
          job = jobs[i]
        r.tests[i] = await exercise({
          ...job,
          p,
          db,
          browser,
          dir: path.join(dir, 'replay', ...(!job.carry && prior ? ['fresh'] : []), job.c, job.ad),
        })
      }
    }
    try {
      await Promise.all([work(), work(), work()])
    } finally {
      await browser.close()
    }
    const failures = r.tests.filter((t) => !t.ok)
    assert(
      !failures.length,
      [
        ...new Set(
          failures.map(
            (t) =>
              (t.player === 'new' ? '新玩家' : '回流玩家') + ' ' + t.channel + '/' + t.ad + ' ' + t.error,
          ),
        ),
      ].join('\n'),
    )
    r.events = recordPreview(
      p,
      db,
      r.tests.map((t) => ({ ...t, initial: { screen: [390, 844] } })),
    )
    const sandbox = await batch(p, db, 'publish', { sandbox: true })
    const plan = await batch(p, db, 'publish', {})
    const official = opts.official ? await batch(p, db, 'check', { official: true }) : null
    if (!fs.existsSync(path.join(root, 'listing.json'))) listing(p, db, 'init')
    const listingCheck = listing(p, db, 'check')
    for (const row of r.channels) {
      const c = row.channel,
        match = (x) => x.channel === c
      const test = r.tests.find((t) => match(t) && t.ad === 'off')
      const receipt = sandbox.results.find(match),
        live = plan.results.find(match),
        check = official?.results.find(match),
        l = listingCheck.items.find(match)
      assert(
        receipt?.status === 'simulated' &&
          test.sha256 === row.sha256 &&
          receipt.sha256 === row.sha256 &&
          hash(fs.readFileSync(path.join(dir, c + '.zip'))) === row.sha256 &&
          (!l.package?.sha256 || l.package.sha256 === row.sha256),
        '包体与验收、沙盒回执或提审清单不一致 ' + c,
      )
      row.sandbox = { status: receipt.status, sha256: receipt.sha256 }
      row.plan = { status: live.status, issues: live.issues }
      row.listing = { status: l.status, issues: l.issues }
      if (check?.sha256) assert(check.sha256 === row.sha256, '官方检查包和交付包不一致 ' + c)
      if (check)
        row.check = {
          findings: check.findings,
          level: check.level,
          status: check.status,
          sha256: check.sha256,
          detail: check.check,
          compiled: check.compiled,
          compiledFiles: check.compiledFiles,
          networkRequests: check.networkRequests,
          error: check.error,
        }
    }
    atomic(path.join(dir, 'preview.html'), page(payload(p, db, { source: 'preview', days: 14, version })))
    assert(read(config) === raw, '验收期间配置已变动，请重试')
    r.ok = true
    r.summary =
      version +
      ' 本机交付成功 · 6 份无广告 ZIP · ' +
      jobs.length +
      ' 条本机路线' +
      (flow.offer ? ' · 5 个渠道模拟激励，4399 未完播统一按失败处理' : ' · 未设计激励') +
      (previous ? ' · 已核对新玩家和 ' + previous + ' 老玩家的存档' : '') +
      (opts.official
        ? '\n官方工具 · ' +
          r.channels
            .map((x) => x.channel + ' ' + (x.check.status === 'checked' ? x.check.level : x.check.status))
            .join('，')
        : '') +
      '\n未上传、未送审、没有真实广告或收入。上线待办见 ' +
      path.join(dest, 'index.html') +
      '\n模拟大盘 ' +
      path.join(dest, 'preview.html')
    atomic(path.join(dir, 'index.html'), renderShip(r))
    atomic(path.join(dir, 'report.json'), format(r))
    fs.mkdirSync(releases, { recursive: true })
    fs.renameSync(dir, dest)
    promoted = true
    if (json(config).version !== version) {
      atomic(config, format(cfg))
      changed = true
    }
    db.exec('COMMIT')
    return r
  } catch (e) {
    if (db.isTransaction) db.exec('ROLLBACK')
    if (changed) atomic(config, raw)
    if (promoted) fs.renameSync(dest, dir)
    if (!dir) throw e
    r.ok = false
    r.error = e.message
    r.summary = '未交付，运营改动未生效。' + e.message + '\n排错记录 ' + path.join(dir, 'report.json')
    atomic(path.join(dir, 'report.json'), format(r))
    return r
  } finally {
    db.close()
  }
}
