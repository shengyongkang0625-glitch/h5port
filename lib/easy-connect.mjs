import { rootFlag } from './easy.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { assert, atomic, channels, json, local, numeric } from './core.mjs'
import { validTarget } from './report-profile.mjs'

const required = {
  wechat: ['appId'],
  toutiao: ['appId'],
  taptap: ['devId', 'appId'],
  bilibili: ['toyId'],
}
const flags = { appId: 'app-id', devId: 'dev-id', toyId: 'toy-id', adUnitId: 'ad-unit' }
const labels = {
  appId: 'AppID',
  devId: '开发者 ID',
  toyId: '已有作品 Toy ID',
  adUnitId: '激励视频广告位 ID（可选）',
}
const present = (v) => v != null && v !== ''
const mini = (c) => c === 'wechat' || c === 'toutiao'
function valid(c, key, value) {
  if (key === 'adUnitId')
    return typeof value === 'string' && value !== 'local-test' && /^[a-zA-Z0-9_-]{3,128}$/.test(value)
  return mini(c) ? validTarget({ appId: value }, c) : numeric(value)
}
function hint(c, key) {
  if (key === 'adUnitId') return '3 至 128 位字母、数字、下划线或连字符，不能用本地测试位'
  if (c === 'wechat') return 'wx 后接 16 位字母或数字'
  if (c === 'toutiao') return 'tt 后接 8 至 40 位字母或数字'
  return '1 至 23 位正整数，首位不能为 0'
}

// Production rows are keyed by game and channel, often without an application ID.
// A sandbox upload or an offline playtest must not prevent a first binding.
function guardHistory(p, channel, replacing) {
  const file = local(p.root, path.join('.h5port', p.cfg.id, 'local.sqlite'))
  if (!fs.existsSync(file)) return
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const stat = fs.lstatSync(file + suffix, { throwIfNoEntry: false })
    assert(!stat || (stat.isFile() && stat.nlink === 1), '项目账本必须是独立普通文件')
  }
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((r) => r.name),
    )
    const live = ['daily', 'events', 'settlement', 'clearing_batches', 'review_log', 'hub_tasks']
    const other = ['clearing_apps', 'hub_observed', 'review_reads', 'hub_assignments']
    if (replacing) other.push('changes', 'campaigns')
    for (const t of [...live, ...other, 'uploads']) {
      if (!tables.has(t)) continue
      const filter = live.includes(t) ? " AND source='live'" : t === 'uploads' ? " AND mode='live'" : ''
      assert(
        !db.prepare('SELECT 1 FROM ' + t + ' WHERE channel=?' + filter + ' LIMIT 1').get(channel),
        channels[channel].label + '已有发行或运营记录，为避免混用历史数据，请从原始 H5 包另建工程绑定',
      )
    }
  } finally {
    db.close()
  }
}

function terminal() {
  assert(
    process.stdin.isTTY && process.stderr.isTTY,
    '--interactive 需要交互终端，也可用 --to 和 ID 参数直接绑定',
  )
  const rl = createInterface({ input: process.stdin, output: process.stderr, historySize: 0 })
  const stop = new AbortController()
  rl.once('SIGINT', () => rl.close())
  rl.once('close', () => stop.abort())
  process.stderr.write('只填公开 ID，勿粘贴密钥或令牌。回车跳过，Ctrl+C 取消全部修改。\n')
  return {
    ask: (prompt) => rl.question(prompt, { signal: stop.signal }),
    close: () => rl.close(),
  }
}

async function edit(c, app, fields, opts, ask) {
  const replace = opts['replace-binding'] === true
  const keys = mini(c) ? [...required[c], 'adUnitId'] : required[c]
  const values = {}
  for (const key of fields) {
    assert(keys.includes(key), channels[c].label + '不支持 --' + flags[key])
    const value = opts[flags[key]]
    assert(valid(c, key, value), labels[key] + ' 应为 ' + hint(c, key))
    values[key] = value
  }
  if (ask) {
    for (const key of keys) {
      if (key in values || (present(app[key]) && !replace)) continue
      const prompt = channels[c].label + ' · ' + labels[key] + '  '
      let value = (await ask(prompt)).trim()
      while (value && !valid(c, key, value))
        value = (await ask(hint(c, key) + '，请重填或回车跳过\n' + prompt)).trim()
      if (value) values[key] = value
      else if (key !== 'adUnitId' && !valid(c, key, app[key]) && !fields.length) return
    }
  }
  const changed = Object.keys(values).filter((k) => app[k] !== values[k])
  if (!changed.length) return
  assert(replace || !changed.some((k) => present(app[k])), '已有不同 ID，确认改绑请加 --replace-binding')
  const identity = changed.some((k) => k !== 'adUnitId')
  const replacing = changed.some((k) => k !== 'adUnitId' && present(app[k]))
  if (replacing && c === 'taptap')
    assert(values.devId && values.appId, '改绑 TapTap 请同时提供 --dev-id 和 --app-id')
  assert(
    validTarget({ ...app, ...values }, c),
    c === 'taptap' ? '请同时提供 --dev-id 和 --app-id' : '请先绑定 --app-id',
  )
  if (replacing) {
    for (const k of ['reportTool', 'endpoint', 'analytics', 'adUnits', 'adUnitId']) delete app[k]
    if (mini(c)) app.adUnitId = ''
  }
  Object.assign(app, values)
  return { identity, replacing }
}

export async function connect(p, opts = {}, io = {}) {
  const targets = p.targets.filter((c) => Object.hasOwn(required, c))
  assert(!opts.to || targets.length === p.targets.length, 'connect 仅支持 wechat、toutiao、taptap、bilibili')
  assert(targets.length, '请先启用渠道，例如 lightfold enable wechat,toutiao,taptap,bilibili')
  const analytics = Object.hasOwn(opts, 'analytics')
  if (analytics) {
    assert(
      opts.to === 'toutiao' &&
        targets.length === 1 &&
        targets[0] === 'toutiao' &&
        !opts.interactive &&
        !opts.discover &&
        !opts.setup,
      '--analytics 仅支持直接指定 connect --to 抖音',
    )
    assert(['on', 'off'].includes(opts.analytics), '--analytics 需指定 on 或 off')
  }
  const fields = Object.keys(flags).filter((k) => Object.hasOwn(opts, flags[k]))
  assert(!fields.length || (opts.to && targets.length === 1), '传入 ID 时请用 --to 指定一个渠道')
  assert(!opts['replace-binding'] || fields.length || opts.interactive, '改绑请提供新 ID 或加 --interactive')
  const cfg = structuredClone(p.cfg)
  const changed = [],
    replaced = []
  const tty = opts.interactive && !io.ask ? terminal() : null
  try {
    for (const c of targets) {
      const app = cfg.channels[c]
      assert(!Array.isArray(app), channels[c].label + '配置应为对象')
      const update = await edit(c, app, fields, opts, opts.interactive && (io.ask || tty.ask))
      if (analytics) {
        assert(validTarget(app, c), '请先绑定抖音小游戏 AppID，或同时指定 --app-id')
        const enabled = opts.analytics === 'on'
        if (!update && app.analytics === enabled) continue
        app.analytics = enabled
      } else if (!update) continue
      if (update?.identity) guardHistory(p, c, update.replacing)
      if (update?.replacing) replaced.push(c)
      changed.push(c)
    }
  } catch (error) {
    if (error.name === 'AbortError') throw Error('已取消，未写入任何绑定')
    throw error
  } finally {
    tty?.close()
  }
  if (changed.length) {
    const file = local(p.root, 'h5port.json')
    const stat = fs.lstatSync(file)
    assert(stat.isFile() && stat.nlink === 1, '项目配置必须是独立普通文件')
    assert(JSON.stringify(json(file)) === JSON.stringify(p.cfg), '项目配置已变化，请重新运行 connect')
    atomic(file, JSON.stringify(cfg, null, 2) + '\n')
    p.cfg = cfg
  }
  const root = rootFlag(p.root)
  const items = targets.map((channel) => {
    const app = cfg.channels[channel]
    const missing = required[channel].filter((k) => !valid(channel, k, app[k]))
    const bound = !missing.length
    const invalid = missing.some((k) => present(app[k]))
    const next =
      'lightfold ' +
      (bound ? 'publish' : 'connect') +
      ' --to ' +
      channel +
      root +
      (bound ? '' : ' --interactive' + (invalid ? ' --replace-binding' : ''))
    const item = { channel, label: channels[channel].label, bound, missing, next }
    if (channel === 'toutiao' && Object.hasOwn(app, 'analytics')) item.analytics = app.analytics === true
    if (mini(channel))
      item.adUnit = valid(channel, 'adUnitId', app.adUnitId)
        ? 'configured'
        : present(app.adUnitId)
          ? 'invalid'
          : 'missing'
    return item
  })
  return {
    ok: true,
    command: 'connect',
    changed,
    replaced,
    items,
    data: items.some((i) => i.bound)
      ? 'lightfold data --online' +
        root +
        ' --to ' +
        items
          .filter((i) => i.bound)
          .map((i) => i.channel)
          .join(',')
      : 'lightfold data tools',
    authorization: 'unverified',
    note: analytics
      ? '仅保存本地配置，未联网或核验权限。埋点仅适用于已登记的 hp_gameplay 和 hp_rewarded，旧包需重新构建。'
      : '仅检查本地公开 ID，未联网、登录或核验权限。下方 publish 只预览计划。',
    discover: targets.some((c) => ['taptap', 'toutiao'].includes(c) && !cfg.channels[c].appId)
      ? 'lightfold connect --discover' + root + (targets.length === 1 ? ' --to ' + targets[0] : '')
      : undefined,
    recheck: changed.length ? 'lightfold check --verify' + root : undefined,
  }
}

export function connectText(result) {
  const lines = [result.note]
  if (result.discover) lines.push('已在官方工具登录可查找作品  ' + result.discover)
  for (const row of result.items) {
    const status = row.bound
      ? result.changed.includes(row.channel)
        ? '已保存本地绑定'
        : '已绑定本地 ID'
      : row.channel === 'bilibili'
        ? '新作品可先预览计划，已有作品需 Toy ID。上传还需 toy 工具'
        : '待填 ' + row.missing.map((k) => labels[k]).join('、')
    const ads = { configured: '已填广告位', missing: '广告位可选', invalid: '广告位无效' }
    const events = row.analytics === undefined ? '' : ' · 埋点' + (row.analytics ? '已开启' : '已关闭')
    lines.push(row.label + '  ' + status + (row.adUnit ? ' · ' + ads[row.adUnit] : '') + events)
    if (result.replaced.includes(row.channel)) lines.push('  已清除原应用的报表、采集与广告位配置。')
    lines.push('  ' + row.next)
  }
  if (result.data) lines.push('经营数据  ' + result.data)
  if (result.recheck) lines.push('旧包未更新。可信游戏可重新出包并验证首屏  ' + result.recheck)
  return lines.join('\n')
}
