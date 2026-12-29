import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assert, channels, dateBefore, day, hash, validDay } from './core.mjs'
import { dymgGames } from './dy-report.mjs'
import { failure } from './hub-evidence.mjs'
import { accountText } from './hub-accounts.mjs'

// No game, no placeholder project. The report scope is explicit even on a blocked read.
export function douyinScope({ days, end }, douyinAccess) {
  return {
    ok: !douyinAccess,
    at: new Date().toISOString(),
    source: 'live',
    openAccounts: true,
    catalog: { toutiao: channels.toutiao.label },
    days,
    end,
    start: dateBefore(days - 1, end),
    version: '',
    errors: [],
    games: [],
    ...(douyinAccess ? { douyinAccess } : {}),
  }
}
const handle = (id) => 'dy-' + hash(id).slice(0, 16)
const needsPermission = '先确认账号有小游戏管理或协作权限，再授权官方 dymg 查询游戏列表、用户行为和广告收入。'
async function discover(selection, services) {
  let result
  try {
    result = await dymgGames(process.cwd(), services)
  } catch (error) {
    const { code, reason } = failure(error)
    return {
      state: 'blocked',
      code,
      reason,
      next:
        code === 'CONFIG'
          ? '请使用 Node.js 24，并按接入说明指定官方 dymg 0.10.0 的路径和版本。'
          : ['TOKEN_INVALID', 'TOKEN_EXPIRED', 'PERMISSION'].includes(code)
            ? needsPermission
            : '请核对官方工具和网络状态，稍后重新查询。未读取经营报表。',
    }
  }
  const { state, games } = result
  if (state !== 'logged_in')
    return {
      state,
      reason:
        state === 'expired'
          ? '本机 dymg 授权已过期，未刷新凭据。'
          : result.localOnly
            ? '本机 dymg 尚未授权，网页登录无法代替报表授权。'
            : '本机 dymg 未登录，未读取游戏列表。',
      next: needsPermission,
    }
  if (!games.length)
    return { state: 'empty', reason: '官方授权列表未返回可访问的小游戏。', next: needsPermission }
  const matches = games.filter((g) => !selection || handle(g.appId) === selection)
  if (matches.length !== 1)
    return {
      state: 'selection',
      reason: !matches.length
        ? '所选游戏不在当前授权列表中。'
        : '有多款可访问的小游戏，请指定本次要查的一款。',
      next: '在终端用 lightfold hub dy-local 游戏代号 --pull 重试，未读取任何游戏的经营报表。',
      choices: games.map(({ appId, appName }) => ({ game: handle(appId), name: appName })),
    }
  return { state: 'selected', target: matches[0] }
}

// No cookie, device-login flow or stored account profile. Delegate the actual read to
// the same verified per-game path that established workspaces use, then discard its cache.
export async function localDouyin(selection, opts, { run, render }, services = {}) {
  const end = opts.end ?? dateBefore(1)
  const days = Number(opts.days ?? 14)
  assert(opts.pull === true, '请明确指定 --pull 以只读核验抖音小游戏')
  assert(selection === undefined || /^dy-[a-f0-9]{16}$/.test(selection), '请使用授权列表中的游戏代号')
  assert(
    validDay(end) &&
      end < day() &&
      Number.isInteger(days) &&
      days >= 1 &&
      days <= 89 &&
      dateBefore(days - 1, end) >= dateBefore(89),
    '请选择最近 89 个完整自然日内的日期',
  )
  const access = await discover(selection, services)
  if (access.state !== 'selected') {
    const { choices, ...notice } = access
    const data = douyinScope({ days, end }, notice)
    const dashboard = opts.html && path.resolve(opts.html)
    if (dashboard) fs.writeFileSync(dashboard, render(data), { flag: 'wx', mode: 0o600 })
    const report = {
      command: 'hub dy-local',
      ok: false,
      readOnly: true,
      ledgerChanged: false,
      start: data.start,
      end,
      days,
      access,
      dashboard,
    }
    return report
  }
  const { appId, appName } = access.target
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-report-')))
  try {
    const cfg = {
      id: handle(appId),
      name: appName,
      version: '0.0.0',
      orientation: 'portrait',
      source: 'web',
      channels: { toutiao: { reportTool: 'dymg', appId } },
    }
    fs.writeFileSync(path.join(root, 'h5port.json'), JSON.stringify(cfg), { flag: 'wx', mode: 0o600 })
    const result = await run(['accounts', root], { ...opts, json: true, to: 'toutiao', days, end })
    return { ...result, command: 'hub dy-local', start: dateBefore(days - 1, end), gameName: appName }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}
export function douyinText(result) {
  if (!result.access) return '抖音小游戏 · ' + result.gameName + '\n' + accountText(result)
  const { reason, next, choices } = result.access
  return [
    'Lightfold · 抖音小游戏    ' + result.start + ' 至 ' + result.end,
    reason,
    ...(choices || []).map((x) => x.game + '  ' + x.name),
    next,
    ...(result.dashboard ? ['只读快照  ' + result.dashboard] : []),
  ].join('\n')
}
