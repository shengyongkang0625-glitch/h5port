import { rewardPage } from './ads-evidence.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { assert, atomic, channels, dateBefore, day, local } from './core.mjs'
import { easyProject, rootFlag } from './easy.mjs'
import { open, current, ingest, tx } from './store.mjs'
import { validTarget } from './report-profile.mjs'
import { compile } from './build.mjs'
import { adsIncome, incomeText } from './ads-income.mjs'
import { checkPlacement, pullIncome } from './ads-channel.mjs'
import { sourceKey, sourceSnapshot, evidence, remember, branchesOK, changeSwitch, unchanged, selfManaged, selfManagedNote } from './ads-proof.mjs'
import { sdkReadiness } from './ads-sdk.mjs'

export const adsHelp = [
  'Lightfold 广告接入  ·  从可信 H5 包开始，项目之外加 --root 工程目录',
  '  lightfold ads                 静态检查游戏内激励接入，查看各渠道验奖、广告位和本机开关',
  '  lightfold ads verify --apply  自动试玩、模拟跳过/异常/重复完播，证实能使用才绑定玩法。去掉 --apply 只验证',
  '  lightfold data --help         官方经营数据、日趋势、逐单对账和演练补款',
  '  lightfold ads income          查看真实日报、到账与模拟漏斗。可加 --days 14、--end 日期、--html 收益.html',
  '  lightfold ads audit [--online]   对比本版包、开发版回执与本地 live 事件，默认近 14 天。加 --online 核对资格和 TapTap 包状态',
  '  lightfold ads status --online 只读核对已绑定作品的广告条件',
  '  lightfold ads income --online 只读查询抖音、微信已结束的日报并合入本机，冲突时保留原记录',
  '  lightfold connect --to 微信 --ad-unit 你的激励视频广告位ID    仅填写已有位置，先绑定作品',
  '  lightfold ads on --to 微信 --online     核对已绑定位置和玩法，只开启本机后续构建',
  '  lightfold ads off --to 微信             本机后续构建关闭激励',
  '可选 --to TapTap,微信,抖音,B站 和 --json。网络查询须有相应授权，命令不会创建广告位或修改平台设置。',
  '只给可信游戏运行 verify。模拟广告不会产生收入，不能替代真机验证。',
].join('\n')
const mini = (c) => c === 'wechat' || c === 'toutiao'
const label = (c) => channels[c].label
const clean = (v) =>
  String(v ?? '')
    .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .slice(0, 260)
const relative = (p, file) => path.relative(p.root, file)
const follow = (p, cmd) => 'lightfold ' + cmd + rootFlag(p.root)
const unmask = ({ binding, ...safe }) => safe

async function status(p, db, opts, api) {
  const { key: src, files } = sourceSnapshot(p)
  const detected = sdkReadiness(files)
  const items = []
  for (const c of p.targets) {
    const app = p.cfg.channels[c],
      bound = validTarget(app, c),
      enabled = current(db, c).ads
    const proof = evidence(p, db, c, src)
    const sdk = c === 'bilibili' || app.project || (mini(c) && p.cfg.canvasRoot) ? null : detected
    const unit = mini(c) ? !!(app.adUnitId && app.adUnitId !== 'local-test') : null
    const online = opts.online ? unmask(await checkPlacement(p, c, api)) : null
    let next
    if (c === 'taptap' && p.cfg.incentive?.intent === 'revive')
      next = '网页端尚不支持自动复活，保留免费重玩。'
    else if (c === 'bilibili') next = '此适配器不接入激励广告，原玩法保留。'
    else if (bound && online && !online.ready) next = online.message
    else if (!proof.verified && sdk?.autoVerification === 'unsupported')
      next = selfManagedNote
    else if (!proof.verified) next = follow(p, 'ads verify --to ' + c)
    else if (!bound)
      next = follow(p, 'connect --to ' + c + (c === 'wechat' ? ' --interactive' : ' --discover'))
    else if (unit === false) next = follow(p, 'connect --to ' + c + ' --ad-unit 广告位ID')
    else if (!enabled || !proof.activated) next = follow(p, 'ads on --to ' + c + ' --online')
    else next = follow(p, 'publish --official --to ' + c + (c === 'toutiao' ? ' --ide' : ''))
    items.push({ channel: c, bound, unit, enabled, ...proof, sdk, online, next })
  }
  return {
    items,
    ok: !opts.online || items.filter((i) => i.online.code !== 'UNSUPPORTED').every((i) => i.online.ready),
  }
}
function webSummary(p, web, rule) {
  const k = Object.keys(rule.add || {})[0]
  const n = (v) => (Number.isFinite(v?.[k]) ? v[k] : null)
  const shot = (v) => (v ? relative(p, path.isAbsolute(v) ? v : path.resolve(p.root, v)) : undefined)
  const items = web.items.map((r) => ({
    channel: r.channel,
    ad: r.ad,
    ok: r.ok,
    grants: r.grants,
    callbacks: r.callbacks,
    duplicateBlocked: r.duplicateBlocked,
    effectObserved: r.ad === 'reward' && web.effectObserved === true,
    evidenceLevel: r.ad === 'reward' ? web.evidenceLevel : undefined,
    effect: r.ad === 'reward' ? web.effect : null,
    useBefore: shot(r.useBefore),
    effectNote: r.ad === 'reward' ? clean(web.effectNote) : undefined,
    debitObserved: r.ad === 'reward' && !!r.debits?.length,
    previous: n(r.before),
    credited: n(r.after),
    final: n(r.final),
    claimBefore: shot(r.claimBefore),
    claimAfter: shot(r.claimAfter),
    shot: shot(r.shot),
  }))
  return {
    ok: web.ok && web.effectObserved && branchesOK(items),
    items,
    rows: web.recorded?.rows || 0,
    reason:
      web.ok && !web.effectObserved
        ? '已观察到原控件扣减，未独立确认玩法效果。此端不启用激励。'
        : web.ok
          ? undefined
          : rule.intent === 'revive'
            ? '网页端尚未支持自动复活，请保留免费重玩。小游戏复活单独核验。'
            : !rule.traceDebit || rule.confirm || !Object.values(rule.when || {}).includes(0)
              ? '网页端仅自动接入可追踪、用尽后补充的道具。其他奖励保留免费玩法。'
              : '网页端缺少可唯一确认的原生控件或消费效果。保留免费玩法，详见 docs/monetization.md。',
  }
}
async function verify(p, db, opts) {
  const { adsReward } = await import('./ads-reward.mjs')
  const snap = sourceSnapshot(p)
  const src = snap.key
  if (selfManaged(p, p.targets, snap.files))
    return { ok: false, code: 'SELF_MANAGED_REWARD', reason: selfManagedNote, applied: false }
  const chosen = p.targets.filter((c) => c !== 'bilibili')
  assert(chosen.length, 'B 站 Toy 适配器不支持激励广告。请选择微信、抖音或 TapTap。')
  const isolated = chosen.length === 1 && chosen[0] === 'taptap'
  // The simulator discovers effects on a private mini conversion. A web-only
  // project must also pass a separate browser replay before any binding is saved.
  const work = isolated ? { ...p, targets: ['wechat'] } : p
  const started = Date.now()
  const progress = opts.json
    ? null
    : (msg) => process.stderr.write('[' + Math.round((Date.now() - started) / 1000) + ' 秒] ' + msg + '\n')
  progress?.('正在本机隔离环境试玩，不请求真实广告。完整核验可能需要几分钟。')
  const timer = opts.json
    ? null
    : setInterval(() => progress('等待局内条件及对照结果，验证仍在进行。未调用真实广告。'), 30000)
  let result
  try {
    result = await adsReward(work, db, { apply: opts.apply && !isolated, probeOnly: isolated, progress })
  } finally {
    clearInterval(timer)
  }
  const passed = []
  const delivery = local(p.root, 'delivery')
  fs.mkdirSync(delivery, { recursive: true, mode: 0o700 })
  const dir = fs.mkdtempSync(path.join(delivery, p.cfg.version + '-rewards-'))
  const selected = result.selected
  if (result.ok) {
    for (const c of chosen.filter(mini)) {
      const proof = selected.proofs.find((x) => x.channel === c)
      if (proof?.ok && proof.effectObserved && branchesOK(selected.branches.filter((x) => x.channel === c)))
        passed.push(c)
    }
  }
  let web
  if (chosen.includes('taptap') && result.ok) {
    progress?.('正在独立复验 TapTap 网页的激励与原游戏操作')
    const { verifyWebReward } = await import('./ads-web.mjs')
    const rule = result.verifiedRule ?? p.cfg.incentive
    if (rule) {
      const test = await verifyWebReward(p, db, {
        dir,
        selected,
        rule,
        stamp: result.verifiedStamp ?? p.cfg.earnStamp,
      })
      web = webSummary(p, test, rule)
      if (web.ok) passed.push('taptap')
    }
  }
  if (isolated && passed.length && opts.apply && !result.existing) {
    tx(db, () => {
      unchanged(p)
      assert(
        src === sourceKey(p) &&
          !p.all.some((c) => current(db, c).ads) &&
          result.verifiedRule &&
          result.verifiedStamp,
        '工程已变化或广告开启，未写入奖励',
      )
      const next = { ...p.cfg, incentive: result.verifiedRule, earnStamp: result.verifiedStamp }
      atomic(local(p.root, 'h5port.json'), JSON.stringify(next, null, 2) + '\n')
      p.cfg = next
      result.applied = true
    })
  }
  if (opts.apply || result.existing) remember(p, db, chosen, passed, src)
  const rows = chosen.map((c) => {
    const ok = passed.includes(c)
    const proof =
      c === 'taptap'
        ? web?.items.find((x) => x.ad === 'reward')
        : selected?.proofs.find((x) => x.channel === c)
    const branches = c === 'taptap' ? web?.items : selected?.branches.filter((x) => x.channel === c)
    return {
      channel: c,
      ok,
      proof,
      branches,
      reason: ok ? undefined : result.reason || (c === 'taptap' && web?.reason) || '本渠道未完成玩法验证。',
    }
  })
  const report = {
    ok: passed.length === chosen.length,
    passed,
    root: path.relative(process.cwd(), p.root) || '.',
    requested: chosen.length,
    items: rows,
    skipped: p.targets.filter((c) => !chosen.includes(c)),
    applied: result.applied,
    existing: result.existing,
    game: p.cfg.name,
    version: p.cfg.version,
    source: 'preview',
    sourceKey: src,
    at: new Date().toISOString(),
    screens: result.screens,
    label: clean(selected?.label),
    type: selected?.type,
    rows: result.recorded.rows + (web?.rows || 0),
    comparison: relative(p, path.join(dir, 'verification.html')),
    manifest: relative(p, path.join(dir, 'verification.json')),
    attempts: result.attempts,
    note: '本机模拟，没有请求平台广告。未修改广告开关，未上传、提审或发布。',
  }
  Object.assign(report, rewardPage(p, dir, report))
  atomic(path.join(dir, 'verification.json'), JSON.stringify(report, null, 2) + '\n')
  return report
}
// Reuse only matching verified snapshots in this project's own hub. Never
// combine two sources for a channel or persist the report into the ledger.
async function withHistory(p, db, range, report) {
  const history = []
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hub_observed'").get())
    return { report, history }
  const { connection } = await import('./hub-connect.mjs')
  db.exec('SAVEPOINT ads_snapshot')
  try {
    for (const i of report.items) {
      const c = i.channel
      if (!mini(c) || !i.daily || i.daily.coverage.complete) continue
      if (
        db
          .prepare("SELECT 1 FROM daily WHERE channel=? AND source='live' AND day BETWEEN ? AND ?")
          .get(c, report.start, report.end)
      )
        continue
      const read = connection(p, db, c, 'live').reads.find((x) => x.key === 'ads')
      if (
        !read ||
        read.profileChanged ||
        read.status !== 'read' ||
        read.valueSource !== 'current' ||
        read.value?.proof !== (c === 'wechat' ? 'inventory' : 'authorized') ||
        !Number.isFinite(Date.parse(read.successAt)) ||
        !Array.isArray(read.value.rows)
      )
        continue
      const rows = read.value.rows.filter((v) => v.day >= report.start && v.day <= report.end)
      if (
        !rows.length ||
        !rows.every(
          (v) =>
            v.channel === c &&
            v.version === 'unknown' &&
            v.day >= read.successStart &&
            v.day <= read.successEnd &&
            Number.isSafeInteger(v.revenueFen) &&
            Number.isSafeInteger(v.impressions),
        )
      )
        continue
      ingest(
        db,
        p,
        rows.map(({ channel, day, version, impressions, revenueFen }) => ({
          channel,
          day,
          version,
          impressions,
          revenueFen,
        })),
        true,
      )
      history.push({ channel: c, at: read.successAt, rows: rows.length, source: 'hub', historical: true })
    }
    return { report: history.length ? adsIncome(p, db, range) : report, history }
  } finally {
    db.exec('ROLLBACK TO ads_snapshot;RELEASE ads_snapshot')
  }
}
async function income(p, db, opts, api) {
  const range = { days: opts.days, from: opts.from, toDate: opts.end || dateBefore(1) }
  let report = adsIncome(p, db, range)
  const reads = opts.online ? await pullIncome(p, db, report, api) : []
  const cached = opts.online
    ? { report: adsIncome(p, db, range), history: [] }
    : await withHistory(p, db, range, report)
  report = cached.report
  const today = adsIncome(p, db, { days: 1, toDate: day() })
  const simulations = today.items
    .filter((i) => i.preview.funnel)
    .map((i) => ({ channel: i.channel, ...i.preview.funnel }))
  const ok =
    !opts.online ||
    (reads.some((x) => x.code === 'COMPLETE') &&
      reads.every((x) => ['UNSUPPORTED', 'COMPLETE'].includes(x.code)))
  if (opts.online)
    report.note = report.note.replace(
      '仅查看本机已有记录',
      '展示本机汇总，查询失败的渠道保留已有日报，不能视为本次联网结果',
    )
  return { ok, ...report, reads, simulations, today: day(), history: cached.history }
}
export async function ads(action = 'status', opts = {}, api = {}) {
  const options = {
    status: ['online'],
    audit: ['online', 'days', 'end'],
    verify: ['apply'],
    on: ['online'],
    off: [],
    income: ['online', 'days', 'from', 'end', 'html'],
  }
  if (action === 'verify' && opts.before !== undefined)
    throw Error('请将 --before 用于画面排查，例如 lightfold earn scan --before "按钮文字"。ads verify 不接受该选项。')
  assert(Object.hasOwn(options, action), '请用 lightfold ads --help 查看支持的操作')
  assert(
    Object.keys(opts).every(
      (k) =>
        ['to', 'root', 'json', ...options[action]].includes(k) &&
        (typeof opts[k] !== 'string' || opts[k].trim()),
    ),
    '广告命令参数有误，请运行 lightfold ads --help。禁止与发布、预览或执行参数混用。',
  )
  if (opts.html) {
    assert(/\.html?$/i.test(opts.html) && !fs.existsSync(opts.html), '收益页需选择尚不存在的 .html 文件')
  }
  const p = easyProject(opts)
  if (opts.html) {
    const dest = path.resolve(opts.html)
    const parent = fs.realpathSync(path.dirname(dest)),
      src = fs.existsSync(p.src) ? fs.realpathSync(p.src) : p.src
    assert(parent !== src && !parent.startsWith(src + path.sep), '收益页不可放入游戏源目录')
  }
  const db = open(p)
  try {
    let data
    if (action === 'audit') {
      const { auditRewards, auditPeriod } = await import('./ads-audit.mjs')
      const period = auditPeriod(opts)
      const summary = await status(p, db, opts, api)
      data = await auditRewards(p, db, period, summary, api)
    }
    if (action === 'status') data = await status(p, db, opts, api)
    if (action === 'verify') data = await verify(p, db, opts)
    if (action === 'income') data = await income(p, db, opts, api)
    if (['on', 'off'].includes(action)) {
      assert(
        opts.to && p.targets.length === 1 && p.targets[0] !== 'bilibili',
        '请用 --to 选择一个支持激励的渠道',
      )
      const c = p.targets[0],
        on = action === 'on'
      assert(!on || opts.online, '开通本机激励前必须加 --online 只读核对广告条件')
      const snap = on ? sourceSnapshot(p) : null
      const src = snap?.key
      const e = on ? evidence(p, db, c, src) : null
      if (on && !e.verified && selfManaged(p, [c], snap.files))
        return { command: 'ads', action, game: p.cfg.name, remoteWrite: false, ok: false,
          code: 'SELF_MANAGED_REWARD', channel: c, enabled: current(db, c).ads, reason: selfManagedNote }
      const proof = on && e.verified ? await checkPlacement(p, c, api) : null
      if (on && (!e.verified || !proof?.ready))
        data = {
          ok: false,
          channel: c,
          enabled: current(db, c).ads,
          reason: !e.verified
            ? '此渠道缺少当前版本的奖励验证，请先运行 ' + follow(p, 'ads verify --apply')
            : proof.message,
        }
      else data = { ok: true, ...changeSwitch(p, db, c, on, proof, src, compile) }
    }
    const result = {
      command: 'ads',
      action,
      game: p.cfg.name,
      root: path.relative(process.cwd(), p.root) || '.',
      remoteWrite: false,
      ...data,
    }
    if (opts.html) {
      const { incomePage } = await import('./ads-page.mjs')
      fs.writeFileSync(opts.html, incomePage(result), { flag: 'wx', mode: 0o600 })
      result.html = opts.html
    }
    return result
  } finally {
    db.close()
  }
}
const number = (n) => (Number.isFinite(n) ? Number(n.toFixed(3)) : '—')
export function adsText(r) {
  const lines = [clean(r.game) + '  ·  Lightfold 商业化']
  if (r.code === 'SELF_MANAGED_REWARD') return lines.concat(r.reason).join('\n')
  if (r.action === 'audit') {
    lines.push('版本 ' + r.version + '  ·  ' + r.start + ' 至 ' + r.end + '（北京时间）')
    for (const i of r.items) {
      lines.push('', label(i.channel) + '  ·  ' + i.summary)
      if (i.online) lines.push('  ' + i.online.message)
      if (i.sdk?.message) lines.push('  ' + i.sdk.message)
      for (const note of i.notes) lines.push('  ' + note)
    }
    return lines.concat('', r.note).join('\n')
  }
  if (r.action === 'status') {
    for (const i of r.items) {
      lines.push(
        '',
        label(i.channel) +
          '  ·  ' +
          (i.channel === 'bilibili'
            ? '不支持'
            : i.verified
              ? '玩法已验证'
              : i.attempted
                ? '需重新验奖'
                : '未验奖') +
          '  ·  本机广告' +
          (i.enabled ? '开启' : '关闭'),
      )
      if (i.channel !== 'bilibili')
        lines.push(
          '  ' +
            (i.bound ? '已绑定作品' : '待绑定作品') +
            (i.unit == null ? '' : i.unit ? '，已填广告位' : '，缺广告位'),
        )
      if (i.sdk?.message) lines.push('  ' + i.sdk.message)
      if (i.online && i.next !== i.online.message) lines.push('  ' + i.online.message)
      lines.push('  ' + i.next)
    }
    lines.push('本机开关只作用于之后的构建。只读核验不能确认真机填充。')
  } else if (r.action === 'verify') {
    lines.push(
      '玩法验证 ' +
        r.passed.length +
        '/' +
        r.requested +
        '  ' +
        r.label +
        '  ·  ' +
        (r.applied ? '已写入本机奖励规则' : r.existing ? '保留原有规则' : '未绑定'),
    )
    for (const i of r.items) {
      if (!i.ok) {
        lines.push(label(i.channel) + '  ' + clean(i.reason))
        continue
      }
      const p = i.proof
      lines.push(
        label(i.channel) +
          '  ' +
          [p.previous, p.credited, p.balanceAtPurchase ?? p.final].map(number).join(' → ') +
          (p.framesAfter
            ? '  原局续玩 ' + p.framesAfter + ' 帧'
            : p.effectObserved
              ? '  已观察到玩法效果'
              : '  已验证原控件扣减') +
          '  ·  跳过和异常不发，重复完播只发一次',
      )
      if (p.scoreRetained && p.controlStillOver) lines.push('  保留原分数，未领奖的对照仍在结算画面。')
      if (p.effects?.length) lines.push('  ' + p.effects.map(clean).join(' · '))
      if (p.effectNote) lines.push('  ' + clean(p.effectNote))
      if (p.persistence === 'no-store') lines.push('  未证明重启后保留。')
    }
    if (r.skipped.length) lines.push('B 站 Toy 不接入激励，保留免费玩法。')
    lines.push((r.imageCount ? '验奖结果与截图  ' : '验奖结果  ') + path.join(r.root, r.comparison))
    lines.push(
      r.note,
      '本次模拟记录 ' + r.rows + ' 条  ·  核验明细  ' + path.join(r.root, r.manifest),
      r.advice,
      '下一步  ' + r.next,
    )
    if (!r.ok) lines.push('退出码 2 表示部分或全部玩法未验过，未通过的渠道不能用这次结果开广告。')
    if (r.passed.length) lines.push('模拟不证明真实收入或真机效果。')
  } else if (r.action === 'income') {
    for (const i of r.history)
      lines.push(
        label(i.channel) +
          '  历史快照，采集于 ' +
          new Date(i.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) +
          ' 北京时间。本次未联网，未改账本。',
      )
    for (const row of r.reads) lines.push(label(row.channel) + '  ' + row.message)
    lines.push(incomeText(r))
    if (r.simulations.length) {
      lines.push('', '今日模拟回调  ' + r.today + '  ·  独立统计，不计收入')
      for (const i of r.simulations)
        lines.push(
          label(i.channel) +
            '  完播 ' +
            i.rewards +
            '  发奖 ' +
            i.grants +
            '  跳过 ' +
            i.skips +
            '  异常 ' +
            i.errors,
        )
    }
    if (r.items.some((i) => i.channel === 'taptap' && i.daily?.revenueFen == null))
      lines.push(
        'TapTap 经营与内购可用 lightfold data --to TapTap --online' +
          rootFlag(path.resolve(r.root)) +
          '。激励分成需单独导入真实日报，格式见 docs/data.md。',
      )
    if (r.html) lines.push('收益页  ' + r.html)
  } else
    lines.push(
      label(r.channel) +
        '  ' +
        (r.ok
          ? '本机后续构建广告已' + (r.enabled ? '开启，请重新进行官方预检。' : '关闭。')
          : '开关未变更。' + r.reason) +
        ' 未修改平台设置。',
    )
  return lines.join('\n')
}
