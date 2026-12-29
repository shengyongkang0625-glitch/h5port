import fs from 'node:fs'
import path from 'node:path'
import { assert, atomic, dateBefore, day, hash, project, validDay } from './core.mjs'
import { projects, snapshot, actions } from './hub.mjs'
import { planList } from './easy.mjs'
import { runDuty } from './hub-duty.mjs'
import { readDuty } from './duty-read.mjs'
import { loadInbox } from './duty-inbox.mjs'
import { briefDuty, dutyText, roles } from './duty-brief.mjs'
import { keyFor } from './hub-sources.mjs'
import { dutyPage } from './duty-page.mjs'
import { forReports } from './data-sources.mjs'

export const dutyHelp = [
  'Lightfold · 多游戏值班　指定一个或多个游戏工程或它们的上一级目录。默认统计北京时间昨天。',
  'lightfold duty ./games                          查本机账本，保存日报和变化',
  'lightfold duty ./games --online                 只读已绑定渠道，优先用现有官方 CLI，不登录、不续期',
  'lightfold duty ./games --role 运营 --all        展开全部。可选 发行、运营、商业化，--to TapTap,微信,抖音,B站',
  'lightfold duty week ./games                     按当时的归档复盘最近七天，空档不补造',
  'lightfold duty watch ./games --at 09:00 --online --out ./日报    每日自动执行，前台运行，Ctrl+C 停',
  'lightfold duty assign 编号 ./games --owner 小林 --due YYYY-MM-DD    本机跟进，编号不含 #',
  'lightfold duty close 编号 ./games --note 处理结果                 手动结案，不会屏蔽持续风险',
  '已有报表可加 --inbox 收件目录 --source preview 或 live，仅读取其中统计日 YYYY-MM-DD 子目录的标准 JSON 与 CSV，并写入对应本地账本。',
  '可用 --end YYYY-MM-DD 指定完整统计日。--out 私有目录 输出本地交接报告。--json 输出结构化结果。',
  'watch --once 检查一次到点就执行，适用于已有调度器。--strict 在高优先级、逾期或无日报时返回 2。',
  '详细说明见 docs/duty.md，查工具用 lightfold data tools。',
].join('\n')

function parameters(args, options) {
  const list = args.slice()
  const mode = ['week', 'watch', 'assign', 'close'].includes(list[0]) ? list.shift() : 'daily'
  const follow = ['assign', 'close'].includes(mode)
  const ticket = follow ? list.shift() : null
  const allowed = [
    'root',
    'to',
    'source',
    'json',
    ...(mode === 'watch' ? ['at', 'once'] : ['end']),
    ...(follow
      ? ['note', 'role', ...(mode === 'assign' ? ['owner', 'due'] : [])]
      : ['role', 'out', 'all', 'strict']),
    ...(['watch', 'daily'].includes(mode) ? ['online', 'inbox'] : []),
  ]
  assert(
    Object.keys(options).every((k) => allowed.includes(k)),
    '选项不适用于该操作，请查看 lightfold duty --help',
  )
  const opts = { ...options, ticket, mode }
  assert(!opts.root || !list.length, '请选择目录或 --root')
  if (opts.inbox !== undefined)
    assert(opts.inbox && opts.source && !opts.to, '导入需指定 --source preview 或 live，使用完整游戏渠道范围')
  opts.source ??= 'live'
  assert(
    ['live', 'preview'].includes(opts.source) && (!opts.online || opts.source === 'live'),
    '只支持 live 或 preview，演练禁止联网',
  )
  if (opts.end !== undefined)
    assert(validDay(opts.end) && opts.end < day(), '仅支持北京时间昨天及以前的完整日')
  if (opts.role !== undefined) {
    opts.role = Object.entries(roles).find(([k, v]) => [k, v].includes(opts.role))?.[0]
    assert(opts.role, '请选择发行、运营或商业化')
  }
  if (opts.to !== undefined) {
    const aliases = new Map([
      ['抖音小站', 'douyin'],
      ['233', 'leyuan'],
      ['233乐园', 'leyuan'],
      ['4399', 'game4399'],
    ])
    opts.to = planList(opts.to)
      .split(',')
      .map((c) => aliases.get(c) || c)
      .join(',')
    assert(opts.to, '请选择具体渠道')
  }
  if (follow)
    assert(
      /^[a-f0-9]{10}$/.test(ticket || '') &&
        (mode === 'assign' ? opts.owner?.trim() && (!opts.due || validDay(opts.due)) : opts.note?.trim()),
      '请填写正确的事项编号、负责人或结案说明',
    )
  assert(opts.out === undefined || opts.out.trim(), '请指定报告目录')
  return { opts, paths: list.length ? list : [opts.root || '.'] }
}
export async function dutyCommand(args, options = {}, reader) {
  const { opts, paths } = parameters(args, options)
  const roots = projects(paths)
  const watch = opts.mode === 'watch'
  const profile = () =>
    [...roots].map(([game, root]) => {
      const p = opts.source === 'live' ? forReports(project(root)) : project(root)
      return [root, game, p.cfg.id, p.all.map((c) => keyFor(p, c))]
    })
  const signature = hash(JSON.stringify(profile()))
  const prepare = async (end, jobs) => {
    assert(signature === hash(JSON.stringify(profile())), '值班工程或绑定有变，请核对后重启')
    const inbox = opts.inbox ? loadInbox(roots, { ...opts, end }) : undefined
    const batch = await readDuty(roots, jobs, end, opts, reader)
    assert(signature === hash(JSON.stringify(profile())), '查询期间绑定发生变化，请重新核验')
    return { ...batch, inbox }
  }
  const present = (r, batch, out) => {
    const result = briefDuty(roots, r, opts, batch)
    if (opts.ticket) return result
    result.text = dutyText(result, opts.all)
    if (out) {
      const prefix = path.join(
        out,
        r.source +
          '-' +
          r.end +
          (opts.mode === 'week' ? '-week' : '') +
          (opts.role ? '-' + opts.role : '') +
          (opts.to ? '-' + opts.to.replaceAll(',', '-') : ''),
      )
      atomic(prefix + '.html', dutyPage(result))
      atomic(prefix + '.json', JSON.stringify(result, null, 2))
      atomic(prefix + '.txt', result.text + '\n')
      atomic(
        prefix + '-alerts.json',
        JSON.stringify(
          {
            end: r.end,
            source: r.source,
            ok: result.ok,
            changes: result.alerts,
            overdue: result.followups.filter((t) => t.overdue),
            warnings: result.warnings,
            errors: result.errors,
          },
          null,
          2,
        ),
      )
    }
    return result
  }
  return runDuty(
    roots,
    {
      ...opts,
      pull: opts.online,
      watchScope: hash(
        JSON.stringify([signature, opts.inbox && path.resolve(opts.inbox), opts.role, opts.all, opts.strict]),
      ),
    },
    watch ? 'watch' : opts.mode === 'daily' ? 'duty' : 'week',
    { snapshot, actions, prepare, present },
  )
}
