// These views only read the filtered snapshot. Keep the bank ledger and ad reports separate.
const hubReports = (() => {
  const total = (rows, field) => {
    const value = sum(rows, field)
    return Number.isSafeInteger(value) ? value : null
  }
  const hint = (text) => '<p class="hint">' + esc(text) + '</p>'
  const sub = (text) => '<br><small>' + esc(text) + '</small>'
  const identity = (c) => link(c.g) + sub(c.label)
  const rate = (n) => (Number.isFinite(n) ? fmt(n) + '%' : '—')
  const shift = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
  const coverage = (p, k) => fmt(p[k]) + '/' + fmt(p.days) + ' 天'
  const ecpmFen = (r) =>
    r.impressions > 0 && Number.isFinite(r.revenueFen)
      ? Math.round((r.revenueFen * 1000) / r.impressions)
      : null
  const roas = (p) => (p.pairedSpendFen === 0 ? '—（支出为零）' : rate(p.fullRoas))
  const recovery = (p) => (p.recoverySpendFen === 0 ? '—（支出为零）' : rate(p.fullRecovery))
  const delta = (n) =>
    Number.isFinite(n) ? badge((n > 0 ? '+' : '') + rate(n), n > 0 ? 'ok' : n < 0 ? 'bad' : '') : '—'
  const previousEnd = () => shift(data.start, -1)
  const previousStart = (g) => g.previousStart || shift(data.start, -data.days)
  const campaigns = (c) =>
    c.insight.campaigns.filter((x) => !x.disabled && x.day <= data.end && x.end >= previousStart(c.g))
  const compare = (c) => c.insight.compare
  const current = (c) => compare(c).now
  const ledger = (c) => c.insight.receivables

  function grouped(cs, active, headers, row, summary) {
    const shown = cs.filter(active),
      hidden = cs.filter((c) => !active(c))
    if (!shown.length) return table(headers, cs.map(row))
    return (
      table(headers, shown.map(row)) +
      (hidden.length
        ? '<details class="section"><summary>' +
          esc(summary + ' · ' + hidden.length + ' 组') +
          '</summary>' +
          table(headers, hidden.map(row)) +
          '</details>'
        : '')
    )
  }

  const traffic = {
    users: '平台活跃',
    newDevices: '新增设备',
    visits: '访问量',
    installs: '安装量',
    plays: '开局次数',
  }
  function missing(c, relevant) {
    const cmp = compare(c)
    const notes = [
      ['本期', cmp.now],
      ['前期', cmp.previous],
    ].flatMap(([label, p]) =>
      p.gaps.filter((g) => g.metrics.some((k) => relevant.includes(k))).map((g) => label + ' ' + g.note),
    )
    if (!notes.length) return ''
    const item = (note) => '<br><small class="wrap">' + esc(note) + '</small>'
    return (
      item(notes[0]) +
      (notes.length > 1
        ? '<details><summary>另 ' +
          (notes.length - 1) +
          ' 处缺口</summary>' +
          notes.slice(1).map(item).join('') +
          '</details>'
        : '')
    )
  }
  function campaignNote(c, x) {
    const batch = c.g.batches?.find(
      (b) =>
        !b.undone &&
        b.kind === 'schedule' &&
        b.channels.some((ch, i) => ch === c.id && b.scheduleIds[i] === x.id),
    )
    const recorded = batch?.at || x.registered
    const late = recorded && Date.parse(recorded) > Date.parse(x.from)
    const both = x.day <= previousEnd() && x.end >= data.start
    const check = c.release.scheduleReview || c.release.opsDrift
    return (
      '<span class="wrap">' +
      esc(x.announcement || '活动 #' + x.id) +
      sub(x.day + ' 至 ' + x.end) +
      sub(recorded ? '录入 ' + date(recorded) + '（北京时间）' : '录入时间未知') +
      (late ? '<br>' + badge('开始后补录', 'warn') : '') +
      (both ? sub('两期均覆盖，不能作活动前后比较') : '') +
      sub(check ? '待核包' : '未验证实际触达') +
      '</span>'
    )
  }
  function comparisonRow(c) {
    const { now, previous, revenueChange, impressionsChange, ecpmChange, roasComparable } = compare(c)
    const pair = (fn) => fn(previous) + ' → ' + fn(now)
    const measure = (fn, k) => esc(pair(fn)) + sub(pair((p) => coverage(p, k)))
    const partial = previous.revenuePartial || now.revenuePartial
    const change = Number.isFinite(revenueChange)
      ? delta(revenueChange)
      : badge(
          partial
            ? '收入缺报 · 暂不比较'
            : previous.revenueFen === 0
              ? '前期为零'
              : now.revenueDays || previous.revenueDays
                ? '无法比较'
                : '无收入记录',
          partial ? 'warn' : '',
        )
    const ratio = (fn, k, canCompare) =>
      canCompare
        ? measure(fn, k)
        : esc('前期 ' + fn(previous)) +
          sub('本期 ' + fn(now)) +
          (partial || [previous, now].some((p) => p[k] > 0 && p[k] < p.days)
            ? sub('缺报，暂停回收比较')
            : '')
    const reported = (p) => yuan(p.revenueFen) + (p.revenuePartial && p.revenueDays ? '（已报部分）' : '')
    return [
      identity(c),
      change + missing(c, ['revenueFen', 'spendFen']),
      measure(reported, 'revenueDays'),
      esc(pair((p) => fmt(p.impressions))) +
        ' ' +
        delta(impressionsChange) +
        sub(pair((p) => yuan(ecpmFen(p)))) +
        ' ' +
        delta(ecpmChange),
      measure((p) => yuan(p.spendFen), 'spendDays'),
      ratio(roas, 'pairedDays', roasComparable),
      ratio(recovery, 'recoveryDays', previous.fullRecovery != null && now.fullRecovery != null),
      campaigns(c)
        .map((x) => campaignNote(c, x))
        .join('<br>') || '—',
    ]
  }
  function trafficTable(cs) {
    const active = (c) =>
      [compare(c).previous, current(c)].some((p) => Object.keys(traffic).some((k) => p[k] != null))
    if (!cs.some(active)) return ''
    return panel(
      '流量与获客环比',
      grouped(
        cs,
        active,
        ['游戏 / 渠道', ...Object.values(traffic)],
        (c) => {
          const cmp = compare(c),
            { previous, now } = cmp
          return [
            identity(c) + missing(c, Object.keys(traffic)),
            ...Object.keys(traffic).map((k) => {
              const cover = k === 'plays' ? 'playDays' : k + 'Days'
              const change = cmp[k === 'plays' ? 'playChange' : k + 'Change']
              const gap = [previous, now].some((p) => p.gaps.some((g) => g.metrics.includes(k)))
              const result = gap
                ? badge('缺报', 'warn')
                : previous[k] === 0
                  ? badge('前期为零')
                  : delta(change)
              return (
                esc(fmt(previous[k]) + ' → ' + fmt(now[k])) +
                ' ' +
                result +
                sub(coverage(previous, cover) + ' → ' + coverage(now, cover))
              )
            }),
          ]
        },
        '两期均无流量记录',
      ) +
        hint(
          '各项按日期、版本的已报值求和，未跨日或跨版本去重。两期记录齐全且前期为正才计算，单项下降 20% 及以上会提示。新增、安装和活跃不能推断留存或投放归因。',
        ),
    )
  }
  function comparisons(cs) {
    const rank = (c) =>
      Number.isFinite(compare(c).revenueChange) ? Math.abs(compare(c).revenueChange) : -1
    const partial = (c) => Number(compare(c).previous.revenuePartial || current(c).revenuePartial)
    const ordered = [...cs].sort((a, b) => partial(b) - partial(a) || rank(b) - rank(a))
    const count = cs.filter((c) => rank(c) >= 0).length
    const visible = (c) =>
      [compare(c).previous, current(c)].some(
        (p) => p.revenueDays || p.spendDays || p.otherFen != null || p.playDays,
      ) || campaigns(c).length > 0
    return (
      panel(
        '渠道收入环比',
        '<div class="row"><b>' +
          esc(
            '前期 ' +
              previousStart(cs[0].g) +
              ' 至 ' +
              previousEnd() +
              '　→　本期 ' +
              data.start +
              ' 至 ' +
              data.end,
          ) +
          '</b>' +
          badge(count + ' / ' + cs.length + ' 组可比 · 每期 ' + data.days + ' 天', 'info') +
          '</div>' +
          grouped(
            ordered,
            visible,
            [
              '游戏 / 渠道',
              '收入环比',
              '已报广告收入 · 覆盖',
              '计费展示 / eCPM',
              '投放支出 · 覆盖',
              '广告 ROAS',
              '已报总回收',
              '同期本地排期',
            ],
            comparisonRow,
            '两期均无收支、开局或排期',
          ) +
          hint(
            '缺报优先。两期每天均有广告收入、已知版本无收入缺口且前期金额为正才比较。覆盖按有记录的自然日计。广告 ROAS 与含其他收入的已报总回收按同日同版本配对，收支缺口未核清前不作完整回收判断。',
          ) +
          '<p class="muted">排期不能证明实际触达或效果。逐日 CSV 含两期所有日期和缺口，缺报金额留空，金额单位为分。</p>',
        '<div class="inline">' +
          btn('report-compare', '导出环比 CSV') +
          btn('report-days', '导出逐日明细 CSV') +
          '</div>',
      ) + trafficTable(cs)
    )
  }

  function bills(cs) {
    return cs.flatMap((c) =>
      ledger(c).bills.map((b) => ({
        c,
        b,
        reason: !b.full ? '账期不完整' : ledger(c).overlap ? '同渠道账期重叠' : '',
        grossFen: b.expectedFen + b.feeFen,
      })),
    )
  }
  function billRow({ c, b, reason, grossFen }) {
    const receipts = b.receipts
      .map((r) => esc(r.id + ' · ' + r.day + ' · ' + yuan(r.amountFen)))
      .join('<br>')
    return [
      identity(c),
      '<b>' +
        esc(b.id) +
        '</b>' +
        sub(b.day + ' 出账 · ' + fmt(b.age) + ' 天') +
        (local && typeof taskButton === 'function'
          ? '<br>' +
            taskButton(
              c,
              'bill/' + b.id,
              '账单 ' + b.id + ' · ' + b.status,
              '净应收 ' +
                yuan(b.expectedFen) +
                '，已知到账 ' +
                yuan(b.paidFen) +
                '，缺口 ' +
                yuan(b.shortFen) +
                '，超收 ' +
                yuan(b.overFen),
              'all',
            )
          : ''),

      badge(b.status, !b.verified || b.overFen > 0 ? 'warn' : b.shortFen > 0 ? 'bad' : reason ? '' : 'ok') +
        (reason ? sub('未汇总 · ' + reason) : ''),
      yuan(b.expectedFen),
      yuan(b.paidFen),
      yuan(b.shortFen),
      yuan(b.overFen),
      receipts || (b.verified ? '无需到账' : '缺凭证'),
      esc(b.start) + sub('至 ' + b.end),
      yuan(grossFen),
      yuan(b.feeFen),
      yuan(b.deltaFen),
    ]
  }
  function cashSummary(cs, items) {
    const rs = cs.map(ledger)
    const valid = items.filter((x) => !x.reason),
      known = total(rs, 'known'),
      missing = total(rs, 'missing')
    const knownLabel = valid.length
      ? fmt(known) + ' 张可核 · 合计 ' + fmt(valid.length) + ' 张'
      : '暂无可汇总账单'
    return grid([
      ['已知到账', yuan(total(rs, 'receivedFen')), knownLabel],
      ['已知逐单缺口', yuan(total(rs, 'shortFen')), '仅计可核账单的未结清余额'],
      [
        '缺凭证应收',
        yuan(total(rs, 'unknownFen')),
        valid.length ? fmt(missing) + ' 张缺凭证 · 付款状态未知' : '暂无可汇总账单',
      ],
      ['超收', yuan(total(rs, 'overFen')), '逐单核对，不抵扣其他账单缺口'],
    ])
  }
  function billPanel(cs, items) {
    const excluded = items.filter((x) => x.reason).length
    const unavailable = data.version
      ? '账单跨版本核对，请切换到全部版本查看账单及流水。'
      : data.source === 'demo'
        ? '演示数据不计入账款。'
        : '当前范围没有账单，请核对来源、账期和出账日期。'
    if (!items.length) return panel('逐单对账与到账凭证', hint(unavailable))
    const valid = items.filter((x) => !x.reason)
    const amounts = valid.map((x) => x.b)
    const head =
      '账单原额 ' +
      yuan(total(valid, 'grossFen')) +
      '　费用 ' +
      yuan(total(amounts, 'feeFen')) +
      '　净应收 ' +
      yuan(total(amounts, 'expectedFen')) +
      '　·　汇总 ' +
      valid.length +
      ' 张'
    return panel(
      '逐单对账与到账凭证',
      '<div class="row"><b>' +
        esc(head) +
        '</b>' +
        (excluded ? badge('排除 ' + excluded + ' 张', 'warn') : '') +
        '</div>' +
        paged('bills', items, 0) +
        (!local ? hint('只读网页中的单号和流水号已用序号替代。原始编号请在本机工作台核对。') : '') +
        hint(
          '账龄从出账日算至所选截止日，不能据此判定逾期。仅汇总完整账期，遇重叠暂停该组汇总。缺凭证的账单保留应收，到账和缺口留空。日报差额为账单原额减去账期内广告收入。导出金额单位为分。',
        ),
      '<div class="inline">' +
        btn('report-bills', '导出逐单 CSV') +
        btn('report-receipts', '导出流水 CSV') +
        '</div>',
    )
  }

  // A zero spend is an observed value. The ratio still needs a positive denominator.
  function pairing(r) {
    const income = Number.isSafeInteger(r.revenueFen),
      cost = Number.isSafeInteger(r.spendFen)
    const paired = income && cost
    const grossFen =
      income || Number.isSafeInteger(r.otherFen) ? (r.revenueFen ?? 0) + (r.otherFen ?? 0) : null
    const ratio = (amount) =>
      r.spendFen > 0 && amount != null ? Math.round((10000 * amount) / r.spendFen) / 100 : null
    const unit = (k) => (cost && r[k] > 0 ? Math.round(r.spendFen / r[k]) : null)
    return {
      paired,
      status: paired
        ? r.spendFen
          ? '已配对'
          : '已配对 · 支出为零'
        : !income && !cost
          ? '缺收入和支出'
          : !income
            ? '缺收入'
            : '缺支出',
      roas: ratio(r.revenueFen),
      grossFen,
      recovery: ratio(grossFen),
      cpiFen: unit('installs'),
      newDeviceCostFen: unit('newDevices'),
    }
  }
  function costRows(cs) {
    return cs
      .flatMap((c) =>
        c.g.rows
          .filter(
            (r) =>
              r.channel === c.id &&
              (['revenueFen', 'spendFen', 'otherFen', 'installs', 'newDevices'].some((k) => r[k] != null) ||
                rowGaps(current(c), r.day, r.version).some((g) => g.metrics.includes('revenueFen'))),
          )
          .map((r) => ({ c, r, ...pairing(r) })),
      )
      .sort((a, b) => Number(a.paired) - Number(b.paired) || b.r.day.localeCompare(a.r.day))
  }
  function costRow({ c, r, paired, status, roas, recovery, grossFen, cpiFen, newDeviceCostFen }) {
    return [
      identity(c),
      esc(r.day),
      esc(r.version === 'unknown' ? '未区分版本' : r.version),
      badge(status, paired ? (r.spendFen ? 'ok' : 'info') : 'warn'),
      yuan(r.spendFen),
      yuan(r.revenueFen) + sub('其他 ' + yuan(r.otherFen)),
      rate(roas),
      rate(recovery) + sub('已报 ' + yuan(grossFen)),
      fmt(r.installs) + sub(yuan(cpiFen)),
      fmt(r.newDevices) + sub(yuan(newDeviceCostFen)),
      fmt(r.impressions) + sub(yuan(ecpmFen(r))),
    ]
  }
  function paged(kind, rows, page) {
    const size = 50,
      first = page * size,
      next = first + size
    const bills = kind === 'bills'
    const headings = bills
      ? [
          '游戏 / 渠道',
          '账单号 / 账龄',
          '状态',
          '净应收',
          '已知到账',
          '逐单缺口',
          '超收',
          '流水号 · 日期 · 金额',
          '账期',
          '账单原额',
          '费用',
          '日报差额',
        ]
      : [
          '游戏 / 渠道',
          '日期',
          '版本',
          '广告配对',
          '投放支出',
          '广告 / 其他收入',
          '该行广告 ROAS',
          '该行总回收',
          '安装 / CPI',
          '新增设备 / 单价',
          '计费展示 / eCPM',
        ]
    const controls =
      rows.length > size
        ? '<div class="inline section">' +
          (first ? btn('report-page', '上一页', '', kind + '/' + (page - 1)) : '') +
          esc(first + 1 + '–' + Math.min(next, rows.length) + ' / ' + rows.length) +
          (next < rows.length ? btn('report-page', '下一页', '', kind + '/' + (page + 1)) : '') +
          '</div>'
        : ''
    return (
      '<div id="report-' +
      kind +
      '">' +
      controls +
      table(headings, rows.slice(first, next).map(bills ? billRow : costRow)) +
      '</div>'
    )
  }
  function costSample(sample, p) {
    const { rows, days, count, costFen, spendFen, eligibleRows } = sample
    const amount = count === 0 ? '—（分母为零）' : yuan(costFen)
    return (
      '<b>' +
      esc(amount) +
      '</b>' +
      sub(yuan(spendFen) + ' ÷ ' + fmt(count)) +
      sub(rows + '/' + eligibleRows + ' 行 · ' + days + '/' + p.days + ' 天')
    )
  }
  function costs(cs) {
    const rows = costRows(cs)
    const active = (c) =>
      [current(c), compare(c).previous].some(
        (p) => p.revenueDays || p.spendDays || p.otherFen != null || p.installsDays || p.newDevicesDays,
      )
    const paired = (n, amount, cost, k, p) =>
      sub(yuan(amount) + ' ÷ ' + yuan(cost)) + sub(n + ' 行 · ' + coverage(p, k))
    return panel(
      '投放支出与配对 ROAS',
      grouped(
        cs,
        active,
        [
          '游戏 / 渠道',
          '收支核对',
          '广告 ROAS',
          '已报总回收',
          '每安装支出 CPI',
          '每新增设备支出',
          '投放支出',
          '广告 / 其他收入',
          '未配对广告收入 / 支出',
        ],
        (c) => {
          const p = current(c)
          const gaps = missing(c, ['revenueFen', 'spendFen', 'installs', 'newDevices'])
          const missingPair = p.unmatchedRevenue.length || p.unmatchedSpend.length
          const status =
            p.revenuePartial || missingPair ? '仅已报部分' : p.pairedRows ? '已配对' : '无广告配对'
          return [
            identity(c),
            badge(status, p.revenuePartial || missingPair ? 'warn' : 'info') + gaps,
            '<b>' +
              esc(roas(p)) +
              '</b>' +
              paired(p.pairedRows, p.pairedIncomeFen, p.pairedSpendFen, 'pairedDays', p) +
              (p.roasPartial && p.pairedRows ? sub('仅样本，暂停回收判断') : ''),
            '<b>' +
              esc(recovery(p)) +
              '</b>' +
              paired(p.recoveryRows, p.recoveryIncomeFen, p.recoverySpendFen, 'recoveryDays', p) +
              (p.recoveryPartial && p.recoveryRows ? sub('仅样本，暂停回收判断') : ''),
            costSample(p.installsCost, p),
            costSample(p.devicesCost, p),
            yuan(p.spendFen),
            yuan(p.revenueFen) + sub('其他 ' + yuan(p.otherFen)),
            yuan(p.unmatchedRevenueFen) + sub(yuan(p.unmatchedSpendFen)),
          ]
        },
        '两期无收支或获客记录',
      ) +
        hint(
          '广告 ROAS 只计广告收入，已报总回收含已报其他净收入。各自按同游戏、渠道、日期和版本匹配支出。缺报时保留配对金额，支出合计为零时不算回收。',
        ) +
        hint(
          '单位支出按各自配对的支出合计 ÷ 安装或新增设备合计。覆盖按任一侧有记录的行统计，明确报零照计，分母为零留空。局部样本不能代表全期，也不能推断买量归因、付费玩家成本或利润。',
        ) +
        '<h3 class="section">每日成本明细　' +
        badge('广告收支未配对 ' + rows.filter((x) => !x.paired).length + ' 行', 'info') +
        '</h3>' +
        paged('costs', rows, 0) +
        '<p class="muted section">本期明细按单行计算，未配对行优先。导出金额单位为分。两期缺口和未配对金额见数据分析的环比 CSV。</p>',
      btn('report-costs', '导出成本明细 CSV'),
    )
  }
  function reconciliation(cs, m) {
    const cash = (name, k) =>
      name + ' ' + yuan(total(m, k)) + '（' + m.filter((x) => x[k] != null).length + ' 组）'
    return panel(
      '收入与对账',
      '<div class="inline">' +
        esc(
          [
            cash(
              cs.some((c) => current(c).revenuePartial || (c.ad !== '禁用' && !current(c).revenueDays))
                ? '广告日报收入（已报部分）'
                : '广告日报收入',
              'revenueFen',
            ),
            cash('账单应收', 'billedFen'),
            cash('整组实际到账', 'receivedFen'),
            cash('整组未结清', 'outstandingFen'),
          ].join('　'),
        ) +
        '</div>' +
        grouped(
          cs,
          (c) => ledger(c).bills.length || current(c).revenueDays || current(c).spendDays,
          [
            '游戏 / 渠道',
            '核对',
            '已知到账',
            '逐单缺口',
            '缺凭证应收',
            '超收',
            '整组应收',
            '整组到账',
            '整组未结清',
            '广告日报',
            '投放支出',
            '计费展示',
            'eCPM',
          ],
          (c) => {
            const a = ledger(c),
              r = c.money
            return [
              identity(c),
              btn('money', r.issues.length ? '待核 ' + r.issues.length + ' 项' : '查看', 'link', key(c)),
              yuan(a.receivedFen),
              yuan(a.shortFen),
              yuan(a.unknownFen) + (a.missing ? sub(a.missing + ' 张') : ''),
              yuan(a.overFen),
              yuan(r.billedFen),
              yuan(r.receivedFen),
              yuan(r.outstandingFen),
              yuan(r.revenueFen) + (current(c).revenuePartial ? sub('已报部分') : ''),
              yuan(r.spendFen),
              fmt(r.impressions),
              yuan(ecpmFen(r)),
            ]
          },
          '本期无账单和广告收支记录',
        ) +
        hint(
          '日报收入与账款分开核对，不相加。整组按游戏和渠道汇总，账期被截断或重叠时留空。有账单缺凭证时，整组到账和未结清留空，已知金额仍按单列出。',
        ),
    )
  }
  function incentives(cs) {
    return panel(
      '激励链路',
      table(
        ['游戏', '渠道', '请求', '展示', '完播', '发奖', '完整匹配', '跳过', '错误', '完播率'],
        cs.map((c) => [
          link(c.g),
          esc(c.label),
          ...['requests', 'shows', 'rewards', 'grants', 'matchedGrants'].map((k) => fmt(c.money[k])),
          fmt(c.metrics.skips),
          fmt(c.money.errors),
          pct(c.money.rewards, c.money.shows),
        ]),
      ) +
        hint(
          '完整匹配要求请求、展示、完播、发奖按序出现且标识一致。客户端事件无法证明平台计费。4399 未完成回调统一按错误处理。',
        ),
    )
  }
  function crossPeriod(cs) {
    const rows = cs.flatMap((c) => (c.insight.carry || []).map((b) => ({ c, b })))
    if (!rows.length) return ''
    return panel(
      '跨期出账、到账与待核事项',
      hint(
        '按截止日核对，包括更早账期的未结、缺凭证、超收及本期有新出账或回款的单据。下列金额不并入本期完整账款。',
      ) +
        table(
          [
            '游戏 / 渠道',
            '单号',
            '出账日',
            '状态',
            '净应收',
            '累计已知到账',
            '已知缺口',
            '超收',
            '本期到账',
            '操作',
          ],
          rows.map(({ c, b }) => [
            identity(c),
            esc(b.id),
            esc(b.day),
            esc(b.status),
            yuan(b.expectedFen),
            yuan(b.paidFen),
            yuan(b.shortFen),
            yuan(b.overFen),
            yuan(
              total(
                b.receipts.filter((r) => r.day >= data.start),
                'amountFen',
              ),
            ),
            local
              ? taskButton(
                  c,
                  'bill/' + b.id,
                  '账单 ' + b.id + ' · ' + b.status,
                  '净应收 ' + yuan(b.expectedFen) + '，已知到账 ' + yuan(b.paidFen),
                  'all',
                )
              : '—',
          ]),
        ),
    )
  }
  function finance(cs, m) {
    const items = bills(cs)
    return (
      cashSummary(cs, items) +
      crossPeriod(cs) +
      billPanel(cs, items) +
      costs(cs) +
      reconciliation(cs, m) +
      incentives(cs)
    )
  }

  // Quote every CSV field. Signed numeric deltas are trusted numbers, never text formulas.
  function csvField(v) {
    let value = String(v ?? '')
    if (!Number.isFinite(v) && /^[\s\u0000-\u001f\u200b-\u200f]*[=+\-@＝＋－＠\t\r\n]/u.test(value))
      value = "'" + value
    return '"' + value.replaceAll('"', '""') + '"'
  }
  function save(kind, fields, rows) {
    const columns = ['source', 'start', 'end', 'selectedVersion', 'game', 'name', 'channel', ...fields]
    const line = (row) => row.map(csvField).join(',') + '\r\n'
    const parts = ['\ufeff', line(columns)]
    for (const [c, ...values] of rows)
      parts.push(
        line([data.source, data.start, data.end, data.version || 'all', c.g.id, c.g.name, c.id, ...values]),
      )
    download(
      new Blob(parts, { type: 'text/csv;charset=utf-8' }),
      'lightfold-' + kind + '-' + data.source + '-' + data.end + '.csv',
    )
  }
  const measures = [
    'impressions',
    'revenueFen',
    'spendFen',
    'ecpmFen',
    'paired',
    'pairStatus',
    'roasPct',
    'grossFen',
    'recoveryPct',
    'cpiFen',
    'newDeviceCostFen',
    'unmatchedRevenueFen',
    'unmatchedSpendFen',
  ]
  function rowMeasures(r) {
    const p = pairing(r)
    return [
      r.impressions,
      r.revenueFen,
      r.spendFen,
      ecpmFen(r),
      p.paired,
      p.status,
      p.roas,
      p.grossFen,
      p.recovery,
      p.cpiFen,
      p.newDeviceCostFen,
      p.paired ? null : r.revenueFen,
      p.paired ? null : r.spendFen,
    ]
  }
  const gapIndex = new WeakMap()
  function rowGaps(p, day, version) {
    if (!gapIndex.has(p)) {
      const index = new Map()
      for (const g of p.gaps) {
        if (!index.has(g.day)) index.set(g.day, [])
        index.get(g.day).push(g)
      }
      gapIndex.set(p, index)
    }
    return (gapIndex.get(p).get(day) || []).filter(
      (g) => version == null || g.version == null || g.version === version,
    )
  }
  const gapFields = ['periodRevenuePartial', 'periodRoasPartial', 'missingMetrics', 'gapDetails']
  function gapValues(p, day, version) {
    const gaps = rowGaps(p, day, version)
    return [
      p.revenuePartial,
      p.roasPartial,
      gaps.flatMap((g) => g.metrics).join('|'),
      gaps.map((g) => g.note).join(' / '),
    ]
  }
  const dailyFields = [
    'visits',
    'users',
    'installs',
    'newDevices',
    'sessions',
    'entries',
    'plays',
    'finishes',
    'gameErrors',
    'requests',
    'shows',
    'rewards',
    'grants',
    'skips',
    'errors',
    'otherFen',
    'settledFen',
  ]
  function* dailyRows(cs) {
    for (const c of cs) {
      for (const [period, start, rows] of [
        ['previous', previousStart(c.g), c.g.previousRows],
        ['current', data.start, c.g.rows],
      ]) {
        const p = period === 'previous' ? compare(c).previous : current(c)
        const grouped = new Map()
        for (const r of rows) {
          if (r.channel !== c.id) continue
          if (!grouped.has(r.day)) grouped.set(r.day, [])
          grouped.get(r.day).push(r)
        }
        for (let i = 0; i < data.days; i++) {
          const day = shift(start, i)
          // A placeholder date has neither a fabricated version nor zero-valued metrics.
          if (!grouped.has(day)) {
            yield [
              c,
              period,
              day,
              null,
              '无记录',
              ...Array(measures.length + dailyFields.length).fill(null),
              ...gapValues(p, day, null),
            ]
            continue
          }
          for (const r of grouped.get(day))
            yield [
              c,
              period,
              day,
              r.version,
              '有记录',
              ...rowMeasures(r),
              ...dailyFields.map((k) => r[k]),
              ...gapValues(p, day, r.version),
            ]
        }
      }
    }
  }
  function compareCsv(cs) {
    const fields = [
      'revenueFen',
      'revenueDays',
      'impressions',
      'spendFen',
      'spendDays',
      'pairedRows',
      'pairedDays',
      'pairedIncomeFen',
      'pairedSpendFen',
      'plays',
      'playDays',
      'revenuePartial',
      'roasPartial',
      'unmatchedRevenueFen',
      'unmatchedSpendFen',
      'grossFen',
      'otherFen',
      'recoveryIncomeFen',
      'recoverySpendFen',
      'recoveryRows',
      'recoveryDays',
      'recoveryPartial',
      'users',
      'usersDays',
      'visits',
      'visitsDays',
      'installs',
      'installsDays',
      'newDevices',
      'newDevicesDays',
      'cpiFen',
      'newDeviceCostFen',
    ]
    const samples = ['installsCost', 'devicesCost']
    const sampleKeys = ['rows', 'eligibleRows', 'days', 'spendFen', 'count']
    const values = (p) => [
      ...fields.map((k) => p[k]),
      ecpmFen(p),
      p.fullRoas,
      p.fullRecovery,
      p.gaps.map((g) => g.note).join(' / '),
      ...samples.flatMap((s) => sampleKeys.map((k) => p[s][k])),
    ]
    const headings = (prefix) =>
      [
        ...fields,
        'ecpmFen',
        'roasPct',
        'recoveryPct',
        'gapDetails',
        ...samples.flatMap((s) => sampleKeys.map((k) => s + '_' + k)),
      ].map((k) => prefix + '_' + k)
    const changes = ['revenue', 'play', 'users', 'visits', 'installs', 'newDevices', 'impressions', 'ecpm']
    save(
      'compare',
      [
        'previousStart',
        'previousEnd',
        ...headings('previous'),
        ...headings('current'),
        ...changes.map((k) => k + 'ChangePct'),
        'roasComparable',
      ],
      cs.map((c) => {
        const cmp = compare(c)
        return [
          c,
          previousStart(c.g),
          previousEnd(),
          ...values(cmp.previous),
          ...values(cmp.now),
          ...changes.map((k) => cmp[k + 'Change']),
          cmp.roasComparable,
        ]
      }),
    )
  }
  function billCsv(items) {
    save(
      'bills',
      [
        'billId',
        'day',
        'billStart',
        'billEnd',
        'ageDays',
        'amountFen',
        'feeFen',
        'expectedFen',
        'paidFen',
        'shortFen',
        'overFen',
        'unknownFen',
        'dailyGapFen',
        'status',
        'verified',
        'included',
        'excludedReason',
        'receiptCount',
        'receipts',
      ],
      items.map(({ c, b, grossFen, reason }) => [
        c,
        b.id,
        b.day,
        b.start,
        b.end,
        b.age,
        grossFen,
        b.feeFen,
        b.expectedFen,
        b.paidFen,
        b.shortFen,
        b.overFen,
        b.verified ? null : b.expectedFen,
        b.deltaFen,
        b.status,
        b.verified,
        !reason,
        reason,
        b.receipts.length,
        JSON.stringify(b.receipts),
      ]),
    )
  }
  function click(k, v) {
    switch (k) {
      case 'report-days':
        save(
          'daily',
          ['period', 'day', 'version', 'recordStatus', ...measures, ...dailyFields, ...gapFields],
          dailyRows(lines()),
        )
        break
      case 'report-compare':
        compareCsv(lines())
        break
      case 'report-costs':
        save(
          'costs',
          ['day', 'version', ...measures, 'otherFen', 'installs', 'newDevices', ...gapFields],
          costRows(lines()).map(({ c, r }) => [
            c,
            r.day,
            r.version,
            ...rowMeasures(r),
            r.otherFen,
            r.installs,
            r.newDevices,
            ...gapValues(current(c), r.day, r.version),
          ]),
        )
        break
      case 'report-bills':
        billCsv(bills(lines()))
        break
      case 'report-receipts':
        save(
          'receipts',
          ['billId', 'receiptId', 'day', 'amountFen', 'included', 'excludedReason'],
          bills(lines()).flatMap(({ c, b, reason }) =>
            b.receipts.map((r) => [c, b.id, r.id, r.day, r.amountFen, !reason, reason]),
          ),
        )
        break
      case 'report-page': {
        if (!/^(bills|costs)\/\d+$/.test(v)) return false
        const [kind, page] = v.split('/')
        const rows = kind === 'bills' ? bills(lines()) : costRows(lines())
        $('report-' + kind).outerHTML = paged(kind, rows, Number(page))
        break
      }
      default:
        return false
    }
    return true
  }
  return { comparisons, finance, click }
})()

function compareView(cs) {
  return hubReports.comparisons(cs)
}
function financeView(cs, m) {
  return hubReports.finance(cs, m)
}
function reportClick(k, v) {
  return hubReports.click(k, v)
}
