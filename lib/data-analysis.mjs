import { hash, channels, day, dateBefore, assert, validDay } from './core.mjs'
import { incomeProof } from './income-proof.mjs'
import { report } from './store.mjs'
import { checkOwners } from './data-import.mjs'
import { addSnapshot } from './data-sources.mjs'
import { rootFlag } from './easy.mjs'

export function windowFor(opts) {
  const days = Number(opts.days ?? 7),
    end = opts.end ?? dateBefore(1),
    source = opts.source ?? 'live'
  assert(['live', 'preview'].includes(source), '请选择 live 或 preview')
  assert(
    Number.isInteger(days) && days > 0 && days <= (opts.online ? 45 : 183),
    '请选 1 至 183 天，联网含上期合计不超过 90 天',
  )
  assert(
    validDay(end) && end >= '2017-01-01' && end <= (source === 'live' ? dateBefore(1) : day()),
    '请选择已结束的北京时间自然日，演练可选今天',
  )
  assert(!(opts.online && source !== 'live'), '联网核验只读取正式数据')
  return {
    source,
    days,
    end,
    start: dateBefore(days - 1, end),
    priorEnd: dateBefore(days, end),
    priorStart: dateBefore(2 * days - 1, end),
    today: day(),
  }
}
const round = (v, n = 2) => Number(v.toFixed(n))
const total = (list) => (list.length && list.every(Number.isFinite) ? list.reduce((a, v) => a + v, 0) : null)
const intact = (v) => (Number.isSafeInteger(v) ? v : null)
const amount = (fen) => (Number.isSafeInteger(fen) ? (fen / 100).toFixed(2) + ' 元' : '待核')
const safe = (v) => String(v).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ')
function measures(c, rows, range, points, proofs) {
  const { days, end } = range
  const dates = Array.from({ length: days * 2 }, (_, i) => dateBefore(days * 2 - 1 - i, end))
  const list = dates.map((d) => ({ ...points.get(d), day: d }))
  const missing = new Set(
    proofs.flatMap((p) =>
      p.gaps
        .filter((g) => ['MISSING_VERSION', 'MISSING_DAILY'].includes(g.code))
        .flatMap((g) => g.dates || []),
    ),
  )
  for (const [i, dt] of dates.entries()) {
    const data = list[i]
    const cutoff = i < days ? range.priorEnd : range.end
    const subset = rows.filter((v) => v.day === dt)
    const daily = subset.filter((v) =>
      [
        'users',
        'visits',
        'newDevices',
        'cohortSize',
        'revenueFen',
        'otherFen',
        'impressions',
        'installs',
        'spendFen',
        'settledFen',
      ].some((k) => v[k] != null),
    )
    const mixed = daily.length > 1 && daily.some((v) => v.version === 'unknown')
    if (!mixed) {
      for (const k of [
        'users',
        'newDevices',
        'visits',
        'installs',
        'otherFen',
        'impressions',
        'revenueFen',
        'spendFen',
      ]) {
        if (['users', 'newDevices'].includes(k) && daily.length > 1) continue
        if (['impressions', 'revenueFen'].includes(k) && missing.has(dt)) continue
        const n = intact(total(daily.map((x) => x[k])))
        if (n != null) data[k] = n
      }
      if (data.revenueFen != null) data.revenue = data.revenueFen / 100
      if (data.spendFen != null) data.spend = data.spendFen / 100
      if (data.otherFen != null) data.other = data.otherFen / 100
      if (data.impressions > 0 && data.revenueFen != null)
        data.ecpm = round((data.revenueFen * 10) / data.impressions)
      if (daily.length === 1 && daily[0].cohortSize > 0)
        for (const n of [1, 3, 7]) {
          const row = daily[0]
          if (row['returnedD' + n] != null && c !== 'taptap' && c !== 'wechat') {
            data['d' + n] = (100 * row['returnedD' + n]) / row.cohortSize
            data.cohortSize = row.cohortSize
          }
        }
    }
    // A previous daily row without matching events is unknown, never zero.
    const sdk = subset.filter((v) => v.sessions != null)
    for (const k of ['sessions', 'plays', 'finishes', 'gameErrors'])
      data[k] = intact(total(sdk.map((x) => x[k])))
    if (c === 'taptap' && data.users === 0)
      for (const k of ['startRate', 'launchRate', 'durationRaw']) delete data[k]
    if (dt > dateBefore(2, cutoff)) delete data.toyD1
    for (const n of [1, 3, 7])
      if (
        dt > dateBefore(n, cutoff) ||
        (c === 'taptap' && data.newDevices === 0) ||
        (c === 'wechat' && data.newUsers === 0)
      )
        delete data['d' + n]
  }
  const out = []
  function add(key, label, unit, mode = 'sum', note = '', always = false) {
    if (!always && !list.some((x) => x[key] != null)) return
    const maturity = key === 'toyD1' ? 2 : /^d[137]$/.test(key) ? Number(key[1]) : 0
    const part = (b) => {
      const endDate = list[b + days - 1].day
      // Compare equally aged cohorts. Exclude known zero-size cohorts, never
      // manufacture a rate from an unreported or not-yet-mature denominator.
      const block = list.slice(b, b + days)
      const eligible = block.filter(
        (x) =>
          !maturity ||
          (x.day <= dateBefore(maturity, endDate) &&
            (c === 'taptap' ? x.newDevices : c === 'wechat' ? x.newUsers : x.cohortSize) !== 0),
      )
      const good = eligible.filter((x) => Number.isFinite(x[key]))
      const sum = total(good.map((x) => x[key]))
      let val =
        good.length === eligible.length && sum != null && Math.abs(sum) <= Number.MAX_SAFE_INTEGER
          ? sum
          : null
      if (mode === 'avg' && val != null) val = round(val / good.length, 2)
      if (mode === 'latest') val = good.at(-1)?.[key] ?? null
      if (mode === 'ecpm') {
        const imp = total(block.map((x) => x.impressions)),
          fen = total(block.map((x) => x.revenueFen))
        val = imp > 0 && fen != null ? round((fen * 10) / imp) : null
      }
      if (mode === 'sum' && val != null) val = round(val, 6)
      return { value: val, coverage: good.length, expected: eligible.length, asOf: good.at(-1)?.day }
    }
    const now = part(days),
      was = part(0)
    const current = now.value,
      previous = was.value
    const change =
      previous > 0 && current != null && mode !== 'latest' && !maturity
        ? round(((current - previous) * 100) / previous)
        : null
    out.push({
      key,
      label,
      unit,
      current,
      previous,
      change,
      coverage: now.coverage,
      expected: now.expected,
      priorCoverage: was.coverage,
      priorExpected: was.expected,
      values: list.map((x) => x[key] ?? null),
      note: mode === 'latest' ? '最新有值日 ' + (now.asOf || '无') + '。' + note : note,
    })
  }
  const ads = channels[c].ad !== '禁用'
  add(
    'users',
    c === 'taptap' ? '日均活跃设备' : c === 'bilibili' ? '日均访客' : '日均活跃用户',
    c === 'taptap' ? '台' : '人',
    'avg',
    '各日人数或设备数的平均值，不跨日去重。多版本无法去重时留空。',
    true,
  )
  add('newDevices', '新增设备', '台', 'sum', '按日新增相加，未对跨版本设备去重。', c === 'taptap')
  add('newUsers', c === 'toutiao' ? '新增用户' : '新增访问用户', '人')
  add('shareViews', '分享次数', '次')
  add('shareOpens', '分享带来的打开', '次')
  add('visits', c === 'toutiao' ? '打开次数' : '访问量', '次', 'sum', '按渠道原始口径。', c === 'bilibili')
  if (ads) {
    add('revenue', '广告收入', '元', 'sum', '计费日报，缺日或缺版本不推算整期收入。', true)
    add('impressions', '计费展示', '次', 'sum', '渠道计费口径，不能用客户端展示替代。', true)
    add('ecpm', '广告 eCPM', '元', 'ecpm', '整期广告收入 ÷ 计费展示 × 1000。展示为零时不计算。', true)
  }
  add('storePv', '商店详情页浏览', '次')
  add('favorites', '商店收藏', '次', 'latest', '保留平台每日原值。')
  add('startRate', '小游戏启动率', '%', 'latest', '无活跃设备日不解读转化。')
  add('launchRate', '启动按钮完成率', '%', 'latest', '仅看小游戏形态。')
  add('durationRaw', '游戏时长均值', '原值', 'latest', '沿用平台原值，单位待核。')
  for (const n of [1, 3, 7])
    add(
      'd' + n,
      n === 1 ? '次日留存' : n + ' 日留存',
      '%',
      'latest',
      '取最近成熟且有样本的新增群组。未成熟日不推断。',
      c === 'taptap' && points.size > 0,
    )
  add('toyD1', 'Toy 次日留存', '原值', 'latest', '较访问数据延迟两日。保留官方数值，不推断百分比。')
  add('gameVisits', '小游戏访问', '次')
  add('registrations', '注册用户', '人')
  add('opens', '打开次数', '次')
  add('regNextRaw', '注册次留', '原值', 'latest', '微信小游戏统计日口径。')
  add('regSevenRaw', '注册七留', '原值', 'latest', '微信小游戏统计日口径。')
  for (const [k, title] of [
    ['iapFee', '内购支付'],
    ['iapRefund', '内购退款'],
    ['iapNet', '内购收入'],
    ['rep', 'REP 推广收益'],
  ])
    add(k, title, '原值', 'sum', '平台逐日原值，单位未明示，不换算为元，不计入广告分成或到账。')
  add('adImpression', '投放展现', '次', 'sum', '商店推广，不能当作游戏内计费展示。')
  add('adClick', '投放点击', '次')
  add('adConversion', '投放下载及预约', '次')
  add('spend', '支出', '元')
  add('other', '其他收入', '元')
  add('installs', '安装', '次')
  for (const [k, title] of [
    ['sessions', '会话'],
    ['plays', '开局'],
    ['finishes', '结束'],
    ['gameErrors', '游戏错误'],
  ])
    add(k, 'SDK ' + title, '次', 'sum', '按已有事件计算，缺某日记录则整期留空。')
  return out
}
function eventSummary(rows, proof) {
  const data = rows.filter((v) => v.sessions != null)
  const e = {}
  for (const k of ['sessions', 'plays', 'finishes', 'gameErrors']) e[k] = total(data.map((v) => v[k]))
  for (const k of [
    'attempts',
    'requests',
    'shows',
    'rewards',
    'grants',
    'skips',
    'errors',
    'matchedGrants',
    'invalidAttempts',
  ])
    e[k] = proof.funnel?.attempts ? proof.funnel[k] : null
  return e
}
function finances(proof) {
  if (!proof.daily) return null
  const bills = proof.bills || []
  const gaps = proof.gaps.map((g) => g.code)
  const overlap = gaps.includes('OVERLAP')
  const absent = proof.gaps.filter((g) => g.code === 'MISSING_VERSION').flatMap((g) => g.dates)
  const issues = bills.filter(
    (x) => x.gapFen !== 0 || x.dailyGapFen !== 0 || absent.some((d) => d >= x.start && d <= x.end),
  )
  const base = bills.length && !overlap
  const sum = (fn) => (base ? intact(total(bills.map(fn))) : null)
  const shortFen = sum((b) => (b.gapFen == null ? null : Math.max(0, -b.gapFen)))
  const overFen = sum((b) => (b.gapFen == null ? null : Math.max(0, b.gapFen)))
  const note = !bills.length
    ? '没有账单，到账和差额未知。'
    : overlap
      ? '账期重叠，暂停汇总。'
      : [
          gaps.includes('MISSING_RECEIPT') ? '缺少到账流水，不推断少收。' : '',
          gaps.includes('MISSING_BILL') ? '窗口内部分日期无账单。' : '',
          absent.length ? '展示所属版本缺日报，不能确认账单已对平。' : '',
          gaps.includes('INCOMPLETE_PERIOD') ? '对应整账期的日报不全。' : '',
          gaps.includes('BILL_MISMATCH') ? '日报与账单金额不符。' : '',
          '按相关整张账单核对，到账截至今天。',
        ]
          .filter(Boolean)
          .join('')
  return {
    bills: bills.length,
    expectedFen: sum((b) => b.expectedFen),
    paidFen: sum((b) => b.paidFen),
    gapFen: sum((b) => b.gapFen),
    shortFen,
    overFen,
    unmatched: overlap ? bills.length : issues.length,
    note,
    details: bills.map(({ id, start, end, expectedFen, paidFen, gapFen, dailyGapFen, receiptCount }) => ({
      ref: hash(proof.channel + '/' + id).slice(0, 8),
      start,
      end,
      expectedFen,
      paidFen,
      gapFen,
      dailyGapFen,
      receiptCount,
    })),
  }
}
function advice(p, c, range, metrics, e, finance, source, proof, priorProof) {
  const rows = [],
    add = (level, title, detail, next) => rows.push({ level, title, detail, next })
  const live = range.source === 'live'
  const cmds = ' --to ' + c + rootFlag(p.root)
  const link = 'lightfold connect' + cmds + ' --interactive'
  const metric = (k) => metrics.find((m) => m.key === k)
  const gap = (k) => proof.gaps.find((g) => g.code === k)
  const ad = metric('revenue'),
    imp = metric('impressions'),
    price = metric('ecpm')
  const usage = metric('users'),
    activity = total(usage.values.slice(range.days))
  const service = source.reads.find((x) => x.key === 'service')
  const target = source.reads.find((x) => x.state === 'failed')
  if (source.state === 'blocked' || target)
    add(
      'warn',
      '本次渠道数据未全部取得',
      source.note || target?.reason || '缺少可读取的报表。',
      !source.bound
        ? link
        : c === 'toutiao'
          ? '核对 lightfold hub dy-auth status 和游戏报表权限。'
          : '核对当前作品、授权、指标和统计日期。',
    )
  if (source.unverified)
    add(
      'warn',
      '渠道数据归属待核',
      '本次尚未证实数据属于所绑定的作品，未并入日报。',
      '先核对账号与作品标识，确认官方权限后重新读取。',
    )
  if (source.state === 'stale')
    add(
      'warn',
      '当前为历史快照',
      '上次采集已超过 24 小时，不能作为当天最新读数。',
      'lightfold data --online' + cmds,
    )
  if (source.split || source.conflicts)
    add('warn', '平台与本机口径待核对', source.note, '复核同日数据和版本维度，保留有凭证的一方。')
  if (source.iapMismatch)
    add(
      'warn',
      '内购收入需要复核',
      '有日期的支付扣除退款后与平台收入不同。',
      '在官方内购报表核对退款发生日、口径与调整项。',
    )
  if (e.invalidAttempts)
    add(
      'warn',
      '发奖链路不完整',
      e.invalidAttempts +
        ' 条广告请求存在缺失或顺序异常。' +
        (gap('MISSING_GRANT') ? '包含完播后未见发奖记录。' : ''),
      '先核对跨日、重复通知与客户端采集，再查服务端发货凭证。勿直接补发。',
    )
  if (e.gameErrors)
    add(
      'warn',
      '本期记录到游戏错误',
      e.gameErrors + ' 条错误事件。',
      '先核对受影响版本和终端，再复现开局或结算。',
    )
  if (finance?.bills) {
    if (gap('OVERLAP')) add('warn', '账期有重叠', '整账合计暂停。', '检查重复账单与账期范围。')
    if (gap('MISSING_RECEIPT'))
      add(
        'warn',
        '缺少到账流水',
        '有账单尚未关联流水，无法判断实际差额。',
        '取得收款记录并核对出账周期后再导入。',
      )
    if (gap('BILL_MISMATCH') || gap('INCOMPLETE_PERIOD') || gap('MISSING_VERSION'))
      add('warn', '账单和日报尚未对平', finance.note, '按整张账单日期检查缺报、分成和调整项。')
    const short = finance.details.filter((b) => b.gapFen < 0),
      over = finance.details.filter((b) => b.gapFen > 0)
    if (!gap('OVERLAP') && (short.length || over.length)) {
      const parts = [
        '少收 ' + amount(intact(short.reduce((s, b) => s - b.gapFen, 0))),
        '多收 ' + amount(intact(over.reduce((s, b) => s + b.gapFen, 0))),
      ]
      add(
        'warn',
        live ? '逐单存在到账差额' : '演练中存在到账差额',
        parts.filter((_, i) => (i ? over.length : short.length)).join('，') +
          '。逐单核对，不能相抵，差额不等于逾期。',
        live ? '核对对应账期、手续费和后续流水。' : '导入同批补款文件，确认差额归零。',
      )
    }
  }
  if (ad?.change != null && ad.change <= -15) {
    const similar = price.change != null && Math.abs(price.change) < 5
    const fewer = imp.change != null && imp.change <= -10
    const observed =
      e.requests &&
      priorProof.funnel?.requests &&
      e.shows / e.requests < priorProof.funnel.shows / priorProof.funnel.requests
    const focus =
      fewer && similar
        ? '计费展示减少，eCPM 相近'
        : price.change != null && price.change <= -10
          ? '每千次展示收益下降'
          : '收入组成发生变化'
    add(
      'warn',
      '广告收入下降 ' + Math.abs(ad.change) + '%',
      focus + '。' + (observed ? '已有事件中，展示占请求的比例也下降。' : ''),
      fewer && similar
        ? '先按版本检查广告请求、展示失败和入口触达，核实前不增加广告频次。'
        : '先查渠道计费展示、分成变化与流量构成。',
    )
  }
  if (usage.current != null && usage.priorCoverage < usage.priorExpected)
    add(
      'info',
      '缺少完整的活跃对比期',
      '上期只覆盖 ' + usage.priorCoverage + ' / ' + usage.priorExpected + ' 天，不计算增幅。',
      live && source.bound ? '重新拉取两个完整周期。' : '补齐上期日报，避免把缺报当零。',
    )
  if (usage.current == null) {
    add(
      'info',
      '活跃数据不完整',
      '本期有 ' + usage.coverage + ' / ' + range.days + ' 天可读，无法判断活跃趋势。',
      live
        ? source.bound
          ? '使用已授权的官方报表核对缺失日期。'
          : link
        : '导入本渠道的演练日报后比较两期。',
    )
  } else if (activity < 30) {
    const days = usage.values
      .slice(range.days)
      .map((n, i) => (n > 0 ? dateBefore(range.days - i - 1, range.end) : null))
      .filter(Boolean)
    add(
      'info',
      '活跃样本少，暂缓判断转化',
      activity +
        (c === 'taptap' ? ' 个活跃设备日' : ' 个活跃人日') +
        '，' +
        (days.length === 1 ? '仅 ' + days[0] + ' 有活跃。' : '有活跃的日期共 ' + days.length + ' 天。'),
      '先核对入口曝光、商店访问和真实玩家启动，积累样本后再判断留存。',
    )
  } else if (usage.change != null && usage.change <= -15)
    add(
      'warn',
      '日均活跃下滑 ' + Math.abs(usage.change) + '%',
      '上期 ' + usage.previous + '，本期 ' + usage.current + '。',
      '先查看新增与成熟留存，区分新增减少和回访减少。',
    )
  if (service?.reason && service.state === 'read' && service.reason !== '已读取广告条件')
    add('info', 'TapTap 广告条件未满足', service.reason, '先核对服务资格、已选广告位和开关，保留免费玩法。')
  if (ad && ad.current == null) {
    add(
      'info',
      '激励广告收入待核',
      '有 ' +
        ad.coverage +
        ' / ' +
        range.days +
        ' 天完整日报。' +
        (c === 'taptap' ? '内购、REP 和商店广告投放不计作游戏内广告分成。' : ''),
      c === 'taptap'
        ? '有对应激励分成日报时再通过 data import 导入。'
        : '核对平台报表权限、计费展示和收入日期。',
    )
  } else if (ad?.current > 0 && (!finance?.bills || gap('MISSING_BILL')))
    add(
      'info',
      '部分广告收入尚无对应账单',
      '日报与到账按不同凭证核对。',
      '待平台出账后导入对应整期账单和流水。',
    )
  if (c !== 'bilibili') {
    if (e.sessions == null || !e.sessions)
      add(
        'info',
        '未见会话启动记录',
        p.cfg.channels[c].endpoint
          ? '已配置采集地址，本期未核实会话上报。'
          : '未接入自有采集地址，仍可独立看平台日报。',
        '对可信原包运行 lightfold data check' + cmds + '，有自有网关可用 data endpoint 接入。',
      )
    else if (!e.plays || !e.finishes)
      add(
        'info',
        '会话不等于完整一局',
        '已收到 ' + e.sessions + ' 次会话，未完整观察开局和结束。',
        '有对局的游戏请核对 game_start、game_finish 的真实触发时机，放置类优先看实际目标事件。',
      )
  }
  if (finance?.bills && !finance.unmatched && !gap('MISSING_BILL'))
    add('good', '本期关联账单逐张对平', finance.bills + ' 张账单，已核对日报、费用及到账。', '留存原始凭证。')
  return rows.length
    ? rows
    : [
        {
          level: 'info',
          title: '继续观察渠道表现',
          detail: '当前规则未识别出需要优先处理的异常。',
          next: '结合近期版本和运营活动复核趋势。',
        },
      ]
}
export function analyze(p, db, range, online) {
  // Finance, events and time series use the same SQLite snapshot. Platform
  // reports can be reconciled here without silently changing anyone's ledger.
  db.exec('SAVEPOINT data_read')
  try {
    if (range.source === 'live') checkOwners(p, db)
    const info = p.targets.map((c) => addSnapshot(p, db, c, range, online))
    const { source, end, days, priorEnd } = range
    const rows = report(db, p, { source, days: days * 2, end, channel: p.targets.join(',') }).rows
    const now = incomeProof(p, db, { source, days, end }).items
    const prior = incomeProof(p, db, { source, days, end: priorEnd }).items
    const items = p.targets.map((c, i) => {
      const data = rows.filter((r) => r.channel === c),
        s = info[i],
        proof = now[i]
      const metrics = measures(c, data, range, s.points, [proof, prior[i]])
      const events = eventSummary(
        data.filter((r) => r.day >= range.start),
        proof,
      )
      const finance = finances(proof)
      const eventDays = new Set(
        data.filter((r) => r.day >= range.start && r.sessions != null).map((r) => r.day),
      ).size
      const actions = advice(p, c, range, metrics, events, finance, s, proof, prior[i])
      const state = s.state === 'empty' && (eventDays || finance?.bills) ? 'local' : s.state
      return {
        channel: c,
        label: channels[c].label,
        origin: s.origin,
        state,
        fetchedAt: s.fetchedAt,
        note: [
          s.note,
          eventDays && eventDays < days
            ? '事件仅覆盖 ' + eventDays + ' / ' + days + ' 天，漏斗展示已收记录。'
            : '',
        ]
          .filter(Boolean)
          .join(' '),
        bound: s.bound,
        targetVerified: s.targetVerified,
        configured: !!p.cfg.channels[c].endpoint,
        reads: s.reads,
        metrics,
        events,
        eventDays,
        finance,
        actions,
        conflicts: s.conflicts,
        split: s.split,
        rejected: s.rejected,
      }
    })
    const attempted = online ? items.filter((i) => online.some((o) => o.channel === i.channel)) : []
    const completed = attempted.filter((i) => i.state === 'fresh' && i.reads.some((r) => r.count > 0))
    const onlineOK = !online || (attempted.length > 0 && completed.length === attempted.length)
    const coverage = online ? {
      total: items.length, attempted: attempted.length, completed: completed.length,
      skipped: items.filter((i) => !attempted.includes(i)).map((i) => i.channel),
    } : undefined
    return {
      command: 'data',
      ok: onlineOK,
      game: safe(p.cfg.name),
      gameId: p.cfg.id,
      at: new Date().toISOString(),
      online: !!online,
      queryCoverage: coverage,
      remoteWrite: false,
      ...range,
      items,
    }
  } finally {
    db.exec('ROLLBACK TO data_read;RELEASE data_read')
  }
}
