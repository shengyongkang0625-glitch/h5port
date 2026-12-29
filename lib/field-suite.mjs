import fs from 'node:fs'
import path from 'node:path'
import { assert, atomic, hash, json, local, read } from './core.mjs'
import { compile } from './build.mjs'
import { exportField, readField } from './field.mjs'
import { miniRoute } from './play-mini.mjs'

const channels = ['wechat', 'toutiao']
const scope = '仅核对本地诊断记录。日志无法认证设备，画面、操作、前后台恢复均须人工复核。勿发布诊断包。'
const base = { command: 'field-suite', schema: 1, verified: false, uploaded: false, scope }
const sha = (file) => hash(fs.readFileSync(file))
const serialize = (data) => JSON.stringify(data, null, 2) + '\n'

function pair(items) {
  assert(
    Array.isArray(items) && items.length === 2 && channels.every((c) => items.some((i) => i?.channel === c)),
    '需要微信和抖音各一条构建记录',
  )
  return channels.map((c) => items.find((i) => i.channel === c))
}

function journey(report) {
  const { width, height } = report.viewport
  const screens = report.screens.filter((s) => s.steps?.length && s.steps.length === s.via?.length)
  const match = (goal) => screens.find((s) => JSON.stringify(s.via) === JSON.stringify(goal))
  const screen = match(report.runtime?.goal) || match(report.selected?.route) || screens[0]
  const steps = screen?.steps || [{ tap: [Math.floor(width / 2), Math.floor(height / 2)] }]
  assert(
    steps.every((s) => s && (s.tap || s.hold || s.drag || s.type === 'Guest')),
    '探索路线含非离线触控动作',
  )
  const actions = steps.map((s, i) => {
    const gesture = s.tap
      ? '点按 ' + s.tap
      : s.drag
        ? '拖动 ' + s.drag.join(' → ')
        : s.hold
          ? '按住 ' + s.hold
          : '输入测试昵称 Guest'
    const text = String(screen?.via[i] || '在画面内点按一次，观察操作是否生效')
      .replace(/[\r\n]/g, ' ')
      .slice(0, 100)
    return text + '（' + gesture + '）'
  })
  const route = {
    width,
    height,
    startup: 1200,
    steps: [...steps, { lifecycle: 'hide', wait: 300 }, { lifecycle: 'show', wait: 650 }],
  }
  const target = report.selected?.target
  if (
    typeof target === 'string' &&
    target.length &&
    screen?.labels?.includes(target) &&
    !report.screens[0]?.labels?.includes(target)
  ) {
    route.expect = { finalText: target }
    actions.push('检查是否出现「' + target + '」')
  }
  const play = report.runtime?.items?.[0]?.play
  const goal = play?.goal || play?.outcome
  if (typeof goal === 'string')
    actions.push(
      '根据实际画面完成「' + goal.replace(/[\r\n]/g, ' ').slice(0, 160) + '」。随机布局请自行判断位置。',
    )
  miniRoute(route)
  return { route, actions }
}

function generate(p, db, o, file) {
  const report = json(file)
  assert(
    report.command === 'explore' &&
      report.uploaded === false &&
      report.packaged === true &&
      report.game === p.cfg.name &&
      Array.isArray(report.screens),
    '需要当前项目已打包的 explore.json',
  )
  const dest = local(p.root, o.out)
  assert(!fs.existsSync(dest), '输出目录已存在，请换 --out 新目录')
  assert(path.relative(p.root, dest).split(path.sep)[0] !== 'delivery', '请勿写入发行目录')
  const { route, actions } = journey(report)
  const delivery = pair(report.delivery)
  for (const row of delivery) {
    const c = row.channel
    assert(
      row.checked &&
        row.match &&
        row.file === 'delivery/' + c + '.zip' &&
        sha(local(p.root, row.file)) === row.sha256,
      c + ' 发行 ZIP 与探索记录不符',
    )
    assert(
      compile(p, db, c).info.sha256 === row.sha256,
      c + ' 当前构建与发行 ZIP 不符。请使用相同版本、源码和配置，或重新运行 explore',
    )
  }
  const result = exportField(p, db, { to: channels.join(','), out: o.out })
  if (!result.ok)
    return { ...result, ...base, status: 'blocked', next: '检查各端 reason，未生成双端验收清单。' }
  const items = pair(result.items).map((item, i) => {
    assert(item.sourceSha256 === delivery[i].sha256, '导出时构建发生变化，请重新生成')
    return { ...item, status: 'pending', zip: item.dir + '.zip', log: 'logs/' + item.channel + '.log' }
  })
  const checklist = [
    '核实测试手机和渠道，确认应用 AppID 已获授权。清空控制台，冷启动诊断工程，核对首屏。',
    '按下列顺序操作。坐标参考 ' + route.width + ' × ' + route.height + '，以手机实际控件为准。',
    ...actions.map((a) => '  · ' + a),
    '确认画面内有完整按下和松开，检查操作与音效。切到后台，返回后检查画面与操作是否恢复。',
    '每端仅保留同一次运行的全部 H5PORT_FIELD 行，原样按顺序保存，勿附其他控制台信息。',
  ]
  const suite = {
    ...base,
    game: p.cfg.id,
    ok: true,
    status: 'pending',
    items,
    checklist,
    file: path.join(o.out, 'suite.json'),
    logs: path.join(o.out, 'logs'),
    next: '按 CHECKLIST.txt 分端采集，再用 field-suite --file 指定 suite.json，--logs 指定日志目录。',
  }
  fs.mkdirSync(path.join(dest, 'logs'), { mode: 0o700 })
  atomic(
    path.join(dest, 'CHECKLIST.txt'),
    [
      scope,
      ...items.flatMap((i) => [
        '',
        i.channel + '  ' + (i.appIdConfigured ? '请核实 AppID 授权' : '未绑定 AppID，仅供本地检查'),
        '工程 ' + i.channel + '/    日志 ' + i.log,
        ...checklist.map((line) => (line.startsWith(' ') ? line : '[ ] ' + line)),
      ]),
    ].join('\n') + '\n',
  )
  atomic(path.join(dest, 'journey.json'), serialize(route))
  atomic(path.join(dest, 'suite.json'), serialize(suite))
  return suite
}

// Route by the first record only. readField validates every line and rebuilds
// the current diagnostic. Never include console content or filenames in errors.
function summarize(p, db, o, file) {
  const suite = json(file)
  assert(
    suite.command === base.command &&
      suite.schema === 1 &&
      suite.game === p.cfg.id &&
      suite.verified === false &&
      suite.uploaded === false,
    '请提供当前项目的 suite.json',
  )
  const candidates = { wechat: [], toutiao: [] }
  const directory = local(p.root, o.logs)
  let unrelated = 0
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.log')) {
      unrelated++
      continue
    }
    const relative = path.join(o.logs, entry.name)
    const target = local(p.root, relative)
    const size = fs.statSync(target).size
    if (!size || size > 8192) {
      unrelated++
      continue
    }
    try {
      const first = read(target).trim().split(/\r?\n/, 1)[0]
      if (!first.startsWith('H5PORT_FIELD ')) throw Error()
      const { channel } = JSON.parse(first.slice('H5PORT_FIELD '.length))
      if (!channels.includes(channel)) throw Error()
      candidates[channel].push(relative)
    } catch {
      unrelated++
    }
  }
  const items = pair(suite.items).map((i) => {
    const c = i.channel,
      files = candidates[c]
    const row = { channel: c, count: files.length, verified: false }
    if (!files.length) return { ...row, status: 'missing' }
    if (files.length !== 1) return { ...row, status: 'duplicate' }
    const result = readField(p, db, { to: c, file: files[0] })
    const zip = local(p.root, path.join(path.dirname(o.file), c + '.zip'))
    const source = local(p.root, 'delivery/' + c + '.zip')
    if (
      result.sha256 !== i.sourceSha256 ||
      result.diagnosticSha256 !== i.sha256 ||
      !fs.existsSync(zip) ||
      sha(zip) !== i.sha256 ||
      !fs.existsSync(source) ||
      sha(source) !== i.sourceSha256 ||
      result.recipe !== i.recipe
    )
      return { ...row, status: 'invalid', reason: '当前构建、发行 ZIP 或诊断版本与清单不符' }
    const { rows, scope, ...summary } = result
    return { ...row, ...summary }
  })
  const review = items.filter((i) => i.status === 'review').length
  const ok = review === 2 && !unrelated
  return {
    ...base,
    game: p.cfg.id,
    ok,
    status: ok ? 'review' : 'pending',
    items,
    review,
    unrelated,
    next: ok
      ? '请分别核实手机来源、首屏、操作和恢复表现。'
      : '请检查各端状态，日志目录只保留每端一次完整诊断。模拟记录不能用于真机复核。',
  }
}

export function fieldSuite(p, db, o = {}) {
  assert(
    o.file && !o.to && !!o.out !== !!o.logs && channels.every((c) => p.targets.includes(c)),
    '需要双端项目及 --file，生成用 --out，汇总用 --logs',
  )
  const file = local(p.root, o.file)
  return o.logs ? summarize(p, db, o, file) : generate(p, db, o, file)
}
