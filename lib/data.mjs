import fs from 'node:fs'
import path from 'node:path'
import { assert, channels, day, local } from './core.mjs'
import { easyProject, planList, rootFlag } from './easy.mjs'
import { open } from './store.mjs'
import { unchanged } from './ads-proof.mjs'
import { refresh, forReports } from './data-sources.mjs'
import { analyze, windowFor } from './data-analysis.mjs'
import { dataPage } from './data-page.mjs'
import { importData, sampleData } from './data-import.mjs'
import { executable } from './adapters.mjs'
import { cachedDoctor, cachedWechat } from './official-tools.mjs'
import { dymgReady } from './dy-report.mjs'
export const dataHelp = [
  'Lightfold 数据观测与经营大盘　·　首次接入用 lightfold init ./game.zip，在项目外加 --root game-port',
  '  lightfold data tools                          查看官方 CLI、可读指标和本机准备情况，无需工程',
  '  lightfold data check                          可信原包本机隔离启动，检查 SDK 实收事件，只写 preview',
  '  lightfold data --online --to TapTap --html 经营.html   用已授权的官方工具读取两期数据',
  '  lightfold data                                离线复看日报、事件、逐单差额和经营建议',
  '  lightfold data sample --html 演练.html         独立生成模拟数据，按提示导入补款，复看用 --source sample',
  '  lightfold data import 文件.json --source live   导入已有日报、匿名事件和账单，或指定结算 CSV',
  '  lightfold data --source preview               本机预览默认含今天，验奖和上报检查可加 --days 1 --end ' + day(),
  '  lightfold data endpoint https://metrics.example.com/port --to 微信,抖音   绑定已有网关，清除用 off',
  '可加 --to TapTap,微信,抖音,B站、--days 7、--end YYYY-MM-DD、--html 新文件.html、--json。',
  '按北京时间截至昨天，比较前后两个等长区间。--strict 在有告警或缺数时返回 2。不会创建服务、登录、上传或改平台配置。',
  '未绑定先用 lightfold connect --discover 或 lightfold connect --to TapTap --interactive。无账号也可 data sample。',
  '更新网关用 --replace，需重新出包。数据格式、权限和口径见 docs/data.md。',
].join('\n')

function tools(to) {
  const names = {
    抖音小站: 'douyin',
    快手: 'kuaishou',
    快手小游戏: 'kuaishou',
    233: 'leyuan',
    '233乐园': 'leyuan',
    支付宝: 'alipay',
    qq小游戏: 'qq',
    快游戏联盟: 'quickgame',
    快游戏: 'quickgame',
  }
  const which = to
    ? planList(to)
        .split(',')
        .map((c) => (Object.hasOwn(names, c) ? names[c] : c))
    : null
  const ready = (c) => !!executable({ root: process.cwd() }, c)
  const items = [
    [
      'taptap',
      'taptap-cli',
      ready('taptap'),
      'dashboard-stats get · 活跃、留存、商店、内购和 REP。未见激励分成日报。',
      '使用已授权的 taptap-cli，再用 connect 绑定开发者与游戏 ID。',
    ],
    [
      'toutiao',
      'dymg',
      dymgReady(),
      'analytics behavior-query 和 revenue ad-income-query · 行为、广告分成。',
      'Node 24 下用 lightfold connect --setup --to 抖音 准备，再用 lightfold hub dy-auth status 核对授权。',
    ],
    [
      'bilibili',
      'toy',
      ready('bilibili'),
      'toy stats · 作品 PV、UV 和延迟次留。' + (cachedDoctor() ? '已安装的 Toy Doctor 仅做包检查。' : ''),
      '用官方 Toy CLI 登录，确认 toy 在 PATH 并绑定 toyId。',
    ],
    [
      'wechat',
      '微信官方接口',
      null,
      '访问、留存与流量主日报。' +
        (cachedWechat() ? '本机有 miniprogram-ci，仅用于编译。' : '编译工具不提供上述日报。'),
      '复用包外服务端报表凭据。网页登录和上传密钥无法代替。',
    ],
    [
      'douyin',
      'douyin-interact-bridge-cli',
      ready('douyin'),
      'list、status · 作品和投稿状态。',
      '与抖音小游戏分开，未核实经营日报命令。',
    ],
    [
      'leyuan',
      '233',
      ready('leyuan'),
      'game/list · 绑定作品、版本和审核状态。',
      '收益按创作者中心口径核验。',
    ],
    ['alipay', 'minidev', ready('alipay'), '小游戏版本上传。', '未核实小游戏经营查询命令。'],
    ['quickgame', 'qg', ready('quickgame'), 'build、release · 构建包。', '各厂商经营口径需单独核对。'],
    ['kuaishou', '快手小游戏 IDE', null, '小游戏调试与上传。', '小程序 CLI 不直接当作小游戏报表入口。'],
    ['qq', 'QQ 开发者工具 CLI', null, '开发者工具支持命令行。', '暂未核实可直接查经营和结算。'],
  ].map(([channel, tool, installed, scope, next]) => ({
    channel,
    tool,
    installed,
    scope,
    next,
    connected: ['taptap', 'wechat', 'toutiao', 'bilibili'].includes(channel),
  }))
  assert(
    !which || which.every((c) => items.some((i) => i.channel === c)),
    '无法识别渠道，请先用 lightfold data tools 查看完整列表',
  )
  if (which) items.splice(0, items.length, ...items.filter((i) => which.includes(i.channel)))
  return { command: 'data', action: 'tools', ok: true, node: process.versions.node, items, remoteWrite: false }
}
const quote = (s) => (/^[\w./\u4e00-\u9fff-]+$/.test(s) ? s : "'" + s.replaceAll("'", "'\\''") + "'")
function dest(p, filename) {
  if (filename === undefined) return
  assert(
    /\.html?$/i.test(filename) && !fs.existsSync(filename),
    '大盘需指定未使用的 .html 文件名，避免覆盖已有记录',
  )
  const file = path.resolve(filename),
    parent = fs.realpathSync(path.dirname(file))
  for (const dir of [p.src, p.cfg.canvasRoot, ...p.all.map((c) => p.cfg.channels[c].project)].filter(
    Boolean,
  )) {
    const abs = path.resolve(p.root, dir)
    const src = fs.existsSync(abs) ? fs.realpathSync(abs) : abs
    assert(parent !== src && !parent.startsWith(src + path.sep), '请把经营大盘放到游戏资源目录之外')
  }
  return file
}
export async function dataCommand(args, opts = {}, reader) {
  const [action = 'show', arg] = args
  const reportFlags = ['days', 'end', 'html', 'strict']
  const supported = {
    tools: [],
    check: ['startup'],
    endpoint: ['replace'],
    show: [...reportFlags, 'online', 'source'],
    sample: reportFlags,
    import: [...reportFlags, 'source'],
  }
  assert(
    Object.hasOwn(supported, action) &&
      args.length === (['endpoint', 'import'].includes(action) ? 2 : args.length === 0 ? 0 : 1),
    '请用 lightfold data --help 查看用法',
  )
  const flags = ['to', 'json', ...(action === 'tools' ? [] : ['root']), ...supported[action]]
  assert(
    Object.keys(opts).every((k) => flags.includes(k)),
    '当前操作不支持该选项。请用 lightfold data --help 查看用法',
  )
  if (action === 'tools') return tools(opts.to)
  const p = easyProject(opts)
  if (action === 'endpoint' || action === 'check') {
    const { setEndpoint, checkData } = await import('./data-check.mjs')
    if (action === 'endpoint') {
      assert(opts.to, '绑定自有网关请显式指定 --to 渠道')
      return {
        command: 'data',
        action,
        remoteWrite: false,
        ...setEndpoint(p, { endpoint: arg, replace: opts.replace }),
      }
    }
    const db = open(p)
    try {
      const res = await checkData(p, db, {
        startup: opts.startup === undefined ? 1200 : Number(opts.startup),
      })
      return {
        command: 'data',
        action,
        remoteWrite: false,
        source: 'preview',
        ...res,
        next:
          'lightfold data --source preview --days 1 --end ' +
          day() +
          rootFlag(p.root) +
          ' --to ' +
          p.targets.join(','),
      }
    } finally {
      db.close()
    }
  }
  const simulation = action === 'sample' || opts.source === 'sample'
  const source = simulation ? 'preview' : (opts.source ?? 'live')
  if (action === 'import') assert(opts.source, '导入需要指定 --source live、preview 或 sample')
  // A check is recorded today. Preserve closed-day defaults for live and isolated sample ledgers.
  const range = windowFor({ ...opts, source, end: opts.end ?? (!simulation && source === 'preview' ? day() : undefined) })
  const file = dest(p, opts.html)
  const project = source === 'live' ? forReports(p) : p
  const online = await refresh(project, range, opts, reader)
  const state = simulation
    ? local(p.root, '.h5port/' + p.cfg.id + '/sample-' + range.end + '-' + range.days)
    : p.state
  if (simulation) {
    assert(range.days <= 31, '演练为 1 至 31 天，请沿用生成时的 --days 和 --end')
    if (action !== 'sample')
      assert(
        fs.existsSync(path.join(state, 'local.sqlite')),
        '尚无此日期窗口的演练，请先使用 data sample 或沿用原来的 --days 与 --end',
      )
    fs.mkdirSync(state, { recursive: true, mode: 0o700 })
  }
  const db = open({ ...p, state })
  try {
    unchanged(p)
    let sample, imported
    if (action === 'sample') sample = sampleData(p, range)
    if (sample || action === 'import')
      imported = importData(p, db, { file: sample?.file ?? path.resolve(arg), source, sample: simulation })
    const result = { ...analyze(project, db, range, online), action, imported }
    if (simulation) {
      result.source = 'sample'
      if (result.imported) result.imported.source = 'sample'
      for (const item of result.items) item.origin = '独立演练账本'
    }
    if (sample) {
      result.sample = sample
      if (sample.extra && result.items.some((i) => i.finance?.shortFen > 0))
        result.next =
          'lightfold data import ' +
          quote(path.relative(process.cwd(), sample.extra).replace(/^-/, './-')) +
          ' --source sample --days ' +
          range.days +
          ' --end ' +
          range.end +
          ' --to ' +
          p.targets.join(',') +
          rootFlag(p.root)
    }
    result.warnings = result.items.reduce((a, i) => a + i.actions.filter((x) => x.level === 'warn').length, 0)
    if (
      opts.strict &&
      result.items.some(
        (i) =>
          ['empty', 'blocked', 'partial', 'stale'].includes(i.state) ||
          i.actions.some((x) => x.level === 'warn') ||
          i.metrics.some(
            (m) =>
              ['users', 'revenue'].includes(m.key) &&
              (m.current == null || m.priorCoverage < m.priorExpected),
          ),
      )
    )
      result.ok = false
    if (file) {
      const { sample: _, next: __, ...page } = structuredClone(result)
      const flag = rootFlag(p.root)
      if (flag) for (const item of page.items) for (const a of item.actions) a.next = a.next.replace(flag, '')
      fs.writeFileSync(file, dataPage(page), { flag: 'wx', mode: 0o600 })
      result.html = path.relative(process.cwd(), file)
    }
    return result
  } finally {
    db.close()
  }
}
const money = (n) => (Number.isSafeInteger(n) ? (n / 100).toFixed(2) + ' 元' : '待核')
const stamp = (t) => new Date(t).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })
function measureText(m) {
  const fmt = (v) => (m.unit === '原值' ? v + '（平台原值）' : (m.unit === '元' ? v.toFixed(2) : v) + m.unit)
  const display =
    m.expected === 0
      ? '无适用样本'
      : m.current == null
        ? m.coverage === m.expected
          ? '不适用'
          : '待报'
        : fmt(m.current)
  const previous =
    m.priorExpected === 0
      ? '无适用样本'
      : m.previous == null
        ? (m.priorCoverage === m.priorExpected
            ? '不适用'
            : '缺报 ' + (m.priorExpected - m.priorCoverage) + ' 天') +
          '（已报 ' + m.priorCoverage + '/' + m.priorExpected + ' 天）'
        : fmt(m.previous)
  const note =
    m.change != null
      ? '，环比 ' + (m.change > 0 ? '+' : '') + m.change + '%'
      : m.previous === 0 && m.current != null
        ? '，基数为零不算增幅'
        : ''
  return (
    m.label +
    ' ' +
    display +
    (m.expected ? '（' + m.coverage + '/' + m.expected + ' 天）' : '') +
    '　上期 ' +
    previous +
    note
  )
}
export function dataText(r) {
  if (r.action === 'tools')
    return [
      'Lightfold · 官方数据入口　Node.js ' + r.node + '　只检查本机工具，未验证授权',
      ...r.items.flatMap((i) => [
        channels[i.channel].label +
          '　' +
          (i.connected ? '' : '仅工具说明 · ') +
          i.tool +
          '　' +
          (i.installed == null
            ? i.channel === 'wechat'
              ? '服务端直连'
              : '未检测安装状态'
            : i.installed
              ? '已找到'
              : '未就绪'),
        '  ' + i.scope,
        '  ' + i.next,
      ]),
    ].join('\n')
  if (['endpoint', 'check'].includes(r.action))
    return [
      r.action === 'endpoint'
        ? '后续本机构建 · 未请求网关，未修改平台'
        : '本机隔离检查 · 模拟记录不进入实账，未验证线上网关或真机',
      ...r.items.map(
        (i) =>
          channels[i.channel].label +
          '　' +
          i.message +
          (i.counts
            ? '　启动 ' +
              i.counts.session_start +
              '　开局 ' +
              i.counts.game_start +
              '　结束 ' +
              i.counts.game_finish
            : ''),
      ),
      ...(r.action === 'check' && r.items.some((i) => i.counts && (!i.counts.game_start || !i.counts.game_finish))
        ? ['开局或结束事件不完整。请在游戏内上报 game_start 和 game_finish。有路线可用 play-mini --to wechat,toutiao --journey 路线文件 --record 复查预览事件。']
        : []),
      r.next || '变更生效需重新构建。',
    ].join('\n')
  const out = [
    r.game +
      '　·　' +
      (r.source === 'sample'
        ? '独立演练，不计入实账'
        : r.source === 'preview'
          ? '本机试玩，不计入实账'
          : '正式数据') +
      '　·　' +
      (r.online ? '只读核验' : '离线查看'),
    r.start + ' 至 ' + r.end + '　对比 ' + r.priorStart + ' 至 ' + r.priorEnd + '　北京时间',
  ]
  if (r.queryCoverage) {
    const { total, attempted, completed, skipped } = r.queryCoverage
    out.push('已尝试 ' + attempted + '/' + total + ' 个渠道，有完整查询结果 ' + completed +
      (skipped.length ? '，跳过 ' + skipped.map((c) => channels[c].label).join('、') : ''))
  }
  if (r.imported)
    out.push(
      '新增日报 ' +
        r.imported.rows +
        ' 条，事件 ' +
        r.imported.events +
        ' 条，单据 ' +
        r.imported.settlements +
        ' 条，重复跳过 ' +
        r.imported.duplicates +
        ' 条。',
    )
  for (const i of r.items) {
    out.push('', i.label + '　' + i.origin + (i.fetchedAt ? '　查询于 ' + stamp(i.fetchedAt) : ''))
    if (i.note) out.push('  ' + i.note)
    const metrics = i.metrics.filter((m) =>
      [
        'users',
        'newDevices',
        'revenue',
        'impressions',
        'ecpm',
        'storePv',
        'visits',
        'newUsers',
        'iapNet',
        'rep',
        'd1',
      ].includes(m.key),
    )
    for (let j = 0; j < metrics.length; j += 2)
      out.push(
        '  ' +
          metrics
            .slice(j, j + 2)
            .map(measureText)
            .join('  ·  '),
      )
    if (i.reads.length)
      out.push(
        '  官方报表　' +
          i.reads
            .map(
              (s) =>
                s.label +
                ' ' +
                (s.state === 'failed'
                  ? '失败'
                  : s.state === 'empty'
                    ? '空'
                    : s.key === 'service'
                      ? '已读'
                      : s.count + '天'),
            )
            .join('，') +
          '（含上期）',
      )
    if (i.events.sessions != null)
      out.push(
        (r.source === 'sample' ? '  演练事件　会话 ' : '  SDK 已收　会话 ') +
          i.events.sessions +
          '　开局 ' +
          i.events.plays +
          '　结束 ' +
          i.events.finishes +
          (i.events.requests
            ? '　广告请求 ' +
              i.events.requests +
              '　展示 ' +
              i.events.shows +
              '　匹配发奖记录 ' +
              i.events.matchedGrants +
              '　广告异常 ' +
              i.events.errors
            : ''),
      )
    if (i.finance) {
      const f = i.finance
      out.push(
        '  广告账单 ' +
          f.bills +
          ' 张　整账应收 ' +
          money(f.expectedFen) +
          '　到账 ' +
          money(f.paidFen) +
          '　差额 ' +
          money(f.gapFen) +
          '　' +
          f.note,
      )
      for (const bill of f.details)
        out.push(
          '    #' +
            bill.ref +
            '　' +
            bill.start +
            ' 至 ' +
            bill.end +
            '　应收 ' +
            money(bill.expectedFen) +
            '　到账 ' +
            money(bill.paidFen) +
            '　差额 ' +
            money(bill.gapFen),
        )
    }
    for (const a of i.actions) out.push('  ' + a.title + '　' + a.detail + ' ' + a.next)
  }
  if (r.next) out.push('演练补款复查　' + r.next)
  if (r.html) out.push('查看大盘　' + r.html)
  else out.push('加 --html 新文件.html 可查看逐日趋势和完整明细。')
  return out.join('\n')
}
