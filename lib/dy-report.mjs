import { setting } from './compat.mjs'
import { cachedDymg, dymgDigest } from './official-tools.mjs'
import dymgReads from './dynamic/dymg-reads.json' with { type: 'json' }
import { parseJson } from './provider-tools.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { day, dateBefore, hash, validDay } from './core.mjs'

// Only stable, allowlisted errors cross the connector boundary. Never expose HTTP or CLI error text.
const errors = {
  CONFIG: '抖音需配置有效 AppID、报表凭据或指定受支持的官方 dymg 路径和版本',
  TOKEN_INVALID: '抖音未登录或报表凭据无效',
  TOKEN_EXPIRED: '抖音授权已失效，本次未刷新凭据',
  PERMISSION: '抖音应用或账号暂无此项数据权限',
  UNPUBLISHED: '抖音小游戏尚未发布，首次发布后再核验',
  TRAFFIC_NOT_OPEN: '小游戏尚未申请开通流量主广告，开通后再核验广告收入',
  FEATURE_UNAVAILABLE: '抖音暂未开放此项功能',
  LIMIT: '抖音查询已达频率或配额限制',
  TARGET: '抖音授权列表未匹配目标或返回了其他应用',
  CONTRACT: '抖音报表格式、分页、日期或指标异常',
  NETWORK: '抖音只读查询未完成',
}
function check(condition, code = 'CONTRACT') {
  if (!condition) throw Object.assign(new Error(errors[code]), { code })
}
const validId = (id) => typeof id === 'string' && /^tt[A-Za-z0-9]{8,40}$/.test(id)
const safeCount = (value) => Number.isSafeInteger(value) && value >= 0
const validRange = (start, end) => validDay(start) && validDay(end) && start <= end && end < day()
function wrongGame(raw, id) {
  const mismatch = (record) => {
    for (const part of [record, record?.Common, record?.common])
      for (const key of ['mp_id', 'mpId', 'app_id', 'appId', 'appid', 'appID'])
        if (part?.[key] !== undefined && part[key] !== id) return true
    return false
  }
  const data = raw?.data
  return (
    mismatch(raw) ||
    mismatch(data) ||
    mismatch(data?.summary) ||
    (Array.isArray(data?.ads) && data.ads.some(mismatch)) ||
    (Array.isArray(data?.items) && data.items.some(mismatch))
  )
}
function target(record, id) {
  check(record && typeof record === 'object' && !Array.isArray(record))
  check(!wrongGame(record, id), 'TARGET')
}
function fen(value, round = false) {
  check(typeof value === 'number' || (round && typeof value === 'string'))
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value))
  check(match && (round || (match[2]?.length || 0) <= 2))
  const decimal = match[2] || ''
  const result = Number(match[1] + (decimal + '00').slice(0, 2)) + Number((decimal[2] || '0') >= '5')
  check(safeCount(result))
  return result
}
function status(code) {
  if (code === undefined || code === 0) return
  if ([28001003, 401, 1002].includes(code)) check(false, 'TOKEN_INVALID')
  if (code === 28001008) check(false, 'TOKEN_EXPIRED')
  if (code === 10009) check(false, 'UNPUBLISHED')
  if ([28001014, 28001016, 28001018, 28001019, 403, 1001, 1004].includes(code)) check(false, 'PERMISSION')
  if ([28001429, 28003017, 429].includes(code)) check(false, 'LIMIT')
  if ([28001005, 28001006].includes(code) || (code >= 500 && code <= 599)) check(false, 'NETWORK')
  check(false)
}

// https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/server/advertising-monetization-data/traffic-master-advertising-data
// The public success example has lower-case page and no BaseResp or echoed AppID.
// A successful query alone cannot attest to ownership by the current developer.
function collectAds(id, start, end, pageSize) {
  check(validId(id), 'CONFIG')
  check(validRange(start, end) && start >= dateBefore(89, end))
  let page = 0
  let total
  const seen = new Set(),
    map = new Map()
  return (raw) => {
    target(raw, id)
    const i = ++page
    check(i <= 50000 && seen.size !== total)
    for (const code of [
      raw.err_code,
      raw.errNo,
      raw.status_code,
      raw.err_no,
      raw.errcode,
      raw.errno,
      raw.error,
      raw.code,
      raw.BaseResp?.StatusCode,
      raw.base_resp?.status_code,
      raw.base_resp?.ret,
    ])
      status(code)
    const n = raw.page?.total ?? raw.Page?.total
    check(safeCount(n) && n <= 50000 && (total === undefined || total === n))
    // items is optional in the schema. Its absence is meaningful only with
    // explicit platform success AND an independently reported zero total.
    const items = raw.items === undefined && n === 0 && raw.BaseResp?.StatusCode === 0 ? [] : raw.items
    check(Array.isArray(items))
    pageSize ??= raw.page?.page_size ?? raw.Page?.page_size ?? raw.page_size ?? (items.length || 1)
    check(Number.isInteger(pageSize) && pageSize > 0 && pageSize <= 500)
    for (const pagination of [raw.page, raw.Page, raw]) {
      if (pagination === undefined) continue
      check(
        pagination &&
          (pagination.total === undefined || pagination.total === n) &&
          (pagination.page_no === undefined || pagination.page_no === i) &&
          (pagination.page_size === undefined || pagination.page_size === pageSize),
      )
    }
    total = n
    check(items.length === Math.min(pageSize, total - seen.size))
    for (const r of items) {
      target(r, id)
      const date = r.date,
        dimensions = [r.host_app, r.os, r.channel, r.ad_type]
      check(
        dimensions.every(
          (x) => safeCount(x) || (typeof x === 'string' && x.trim() === x && x.length > 0 && x.length <= 128),
        ),
      )
      const key = JSON.stringify([date, ...dimensions.map(String)])
      check(!seen.has(key) && validDay(date) && date >= start && date <= end && safeCount(r.show_pv))
      seen.add(key)
      const row = map.get(date) || {
        day: date,
        channel: 'toutiao',
        version: 'unknown',
        revenueFen: 0,
        impressions: 0,
      }
      row.impressions += r.show_pv
      row.revenueFen += fen(r.income_after_share)
      check(safeCount(row.revenueFen) && safeCount(row.impressions))
      map.set(date, row)
    }
    if (seen.size === total) return [...map.values()].sort((a, b) => a.day.localeCompare(b.day))
  }
}
export function ttExport(id, pages, start, end) {
  check(Array.isArray(pages) && pages.length > 0 && pages.length <= 50000)
  const add = collectAds(id, start, end)
  let rows
  for (const page of pages) rows = add(page)
  check(rows)
  return rows
}
export async function ttAds(id, token, start, end, fetcher = fetch) {
  check(validId(id) && typeof token === 'string' && /^[!-~]+$/.test(token), 'CONFIG')
  const add = collectAds(id, start, end, 500)
  for (let i = 1; i <= 100; i++) {
    const Page = { page_no: i, page_size: 500 }
    let response
    try {
      response = await fetcher('https://minigame.zijieapi.com/mgplatform/api/apps/ad/income/query', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: { 'content-type': 'application/json', 'access-token': token },
        body: JSON.stringify({
          Common: { 'access-token': token, mp_id: id },
          start_date: start,
          end_date: end,
          ...Page,
          Page,
        }),
      })
    } catch {
      check(false, 'NETWORK')
    }
    if (!response?.ok) {
      status(response?.status)
      check(false, 'NETWORK')
    }
    let raw
    try {
      raw = await response.json()
    } catch {
      check(false)
    }
    const rows = add(raw)
    if (rows) return rows
  }
  check(false)
}

// This is the reviewed npm bundle for @douyin-minigame/cli 0.10.0.
// No lookup on PATH, execution in game directories, or automatic package downloads.
const digest = dymgDigest
function pinned() {
  const fallback = setting('DYMG_CLI') === undefined && setting('DYMG_VERSION') === undefined
  const file = fallback ? cachedDymg() : setting('DYMG_CLI')
  const version = fallback ? '0.10.0' : setting('DYMG_VERSION')
  check(
    process.versions.node.startsWith('24.') && version === '0.10.0' && file && path.isAbsolute(file),
    'CONFIG',
  )
  try {
    const stat = fs.lstatSync(file)
    check(stat.isFile() && stat.size < 2 * 1024 ** 2, 'CONFIG')
    const bundle = fs.readFileSync(file)
    check(hash(bundle) === digest, 'CONFIG')
    return bundle
  } catch {
    check(false, 'CONFIG')
  }
}
export function dymgReady() {
  try {
    return !!pinned()
  } catch {
    return false
  }
}

// The CLI may drop the business code from stderr. Match only exact, documented
// messages at the response boundary and pass back a code without the message or log ID.
function dymgDiagnostic(command, code, message, http) {
  if ([1002, 401, 28001003, 28001008].includes(code)) return code
  if (http === 401 || http === 429) return http
  if ([429, 28001429, 28003017].includes(code)) return code
  if (code === 10009) return code
  const text = typeof message === 'string' ? message.trim() : ''
  if (text === '小游戏未发布过，没有数据') return 10009
  if (
    [
      'revenue:ad-income-query',
      'revenue:ad-income-detail',
      'revenue:traffic-status',
      'revenue:placement-list',
    ].includes(command) &&
    text === '还没有申请开通流量主广告'
  )
    return 'TRAFFIC_NOT_OPEN'
  if (code === 1004 || text === '当前功能尚未开放' || text === '当前功能尚未开放，敬请期待')
    return 'FEATURE_UNAVAILABLE'
  if (code === 1001) return code
  if (http === 403) return http
}
function dymgStatus(code) {
  if (code === 'TRAFFIC_NOT_OPEN' || code === 'FEATURE_UNAVAILABLE') check(false, code)
  status(code)
}

// The pinned CLI uses global fetch for OAuth, business queries and telemetry.
// Install this allowlist only in the isolated child, before any CLI code runs.
export function dymgReadOnly(fetcher, command, appId, diagnostic) {
  const host = 'https://developer.open-douyin.com'
  const oauth = '/mgplatform/api/apps/oauth/'
  const api = '/platform_openapi/microgame/v1/'
  return async (url, options = {}) => {
    const u = new URL(url)
    const method = options.method || 'GET'
    let allowed = false
    if (command === 'auth:status' && !u.search) {
      if (method === 'GET' && u.pathname === oauth + '.well-known/oauth-authorization-server') allowed = true
      if (method === 'POST' && u.pathname === oauth + 'auth/introspect') {
        const form = new URLSearchParams(options.body)
        allowed = form.get('token_type_hint') === 'access_token' && !form.has('grant_type')
      }
    } else if (Object.hasOwn(dymgReads, command)) {
      const route = dymgReads[command]
      const header = new Headers(options.headers).get('X-Tt-Appid')
      const matches = route.queryTarget
        ? !header &&
          u.searchParams.getAll(route.queryTarget).length === 1 &&
          u.searchParams.get(route.queryTarget) === appId
        : header === appId
      allowed =
        method === route.method &&
        u.pathname === api + route.path &&
        (method !== 'GET' || options.body == null) &&
        [...u.searchParams.keys()].every((key) => route.query?.includes(key)) &&
        (route.account ? !header : appId && matches)
      if (allowed && command === 'growth:metric-query' && options.body != null)
        allowed = !JSON.parse(options.body)?.download
    }
    if (!allowed || u.origin !== host || u.username || u.password || u.hash)
      throw Error('Blocked by read-only policy')
    const response = await fetcher(u.href, { ...options, redirect: 'error' })
    // dymg 0.10.0 prints the platform's message but can omit the error code.
    // Only signal known failures. Leave the original response for the CLI.
    if (diagnostic && command !== 'auth:status') {
      const body = await response
        .clone()
        .json()
        .catch(() => null)
      if (appId && wrongGame(body, appId)) diagnostic('TARGET')
      else if (!response.ok || body?.error !== 0) {
        const code = dymgDiagnostic(command, body?.error, body?.message, response.status)
        if (code !== undefined) diagnostic(code)
      }
    }
    return response
  }
}

function artifact(dir, file) {
  const filename = path.join(dir, file)
  const stat = fs.lstatSync(filename)
  check(stat.isFile() && stat.nlink === 1 && stat.size < 8 * 1024 ** 2)
  return parseJson(fs.readFileSync(filename, 'utf8'))
}
// Match the pinned client's user data directory, without opening credential files.
function authDirectory() {
  if (process.platform === 'darwin')
    return path.join(os.homedir(), 'Library', 'Application Support', 'dymg', 'auth')
  if (process.platform === 'win32')
    return path.join(
      process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
      'dymg',
      'Data',
      'auth',
    )
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'dymg', 'auth')
}
// In 0.10.0, status may try to refresh an access token within 60 s of expiry.
// Skip only the redundant mkdir of the verified directory, and stop before
// the exclusive lock open. Node's write restrictions remain in force.
export function dymgGuardRefresh(io, storage, lock, signal) {
  const { mkdir, open } = io
  io.mkdir = async (file, opts) =>
    file === storage && opts?.recursive === true ? undefined : mkdir(file, opts)
  io.open = async (file, flags, mode) => {
    if (file === lock && flags === 'wx') {
      signal()
      throw Error('Blocked by read-only policy')
    }
    return open(file, flags, mode)
  }
}
async function runDymg(command, args = [], id) {
  const bundle = pinned()
  const auth = command === 'auth:status'
  const storage = authDirectory()
  check(path.isAbsolute(storage) && !storage.includes('*'), 'CONFIG')
  const dirStat = fs.lstatSync(storage, { throwIfNoEntry: false })
  if (auth && !dirStat) return { success: true, state: 'logged_out', localOnly: true }
  check(dirStat?.isDirectory() && (process.platform === 'win32' || !(dirStat.mode & 0o077)), 'CONFIG')
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-dy-')))
  try {
    check(!tmp.includes('*'), 'CONFIG')
    const script = path.join(tmp, 'dymg.cjs'),
      out = path.join(tmp, 'reports')
    fs.writeFileSync(script, bundle, { mode: 0o600, flag: 'wx' })
    fs.mkdirSync(out, { mode: 0o700 })
    const env = { GAME_CLI_DISABLE_AUTO_UPDATE: 'true', TZ: 'Asia/Shanghai', TMPDIR: tmp }
    for (const key of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_DATA_HOME', 'SystemRoot'])
      if (process.env[key]) env[key] = process.env[key]
    // The official storage constructor calls mkdirSync recursively even on existing
    // directories. Skip that redundant call. The child may write only its own reports.
    const preload = [
      'import fs from "node:fs"',
      'const dymgReads=' + JSON.stringify({ [command]: dymgReads[command] }),
      wrongGame.toString(),
      dymgDiagnostic.toString(),
      'const mkdir=fs.mkdirSync',
      'fs.mkdirSync=(file,opts)=>opts?.recursive && fs.statSync(file,{throwIfNoEntry:false})?.isDirectory() ? undefined : mkdir(file,opts)',
      '(' +
        dymgGuardRefresh.toString() +
        ')(fs.promises,' +
        JSON.stringify(storage) +
        ',' +
        JSON.stringify(path.join(storage, 'token.json.refresh.lock')) +
        ',()=>process.stderr.write("[dymg-refresh-blocked]\\n"))',
      'globalThis.fetch=(' +
        dymgReadOnly.toString() +
        ')(fetch,' +
        JSON.stringify(command) +
        ',' +
        JSON.stringify(id) +
        ',code=>process.stderr.write("[dymg-code="+code+"]\\n"))',
    ].join(';')
    const parameters = [
      '--permission',
      '--allow-fs-read=' + tmp,
      '--allow-fs-read=' + storage,
      '--allow-fs-write=' + out,
      '--import',
      'data:text/javascript,' + encodeURIComponent(preload),
      script,
      '--caller',
      'codex',
      ...command.split(':'),
      ...args,
      ...(auth ? [] : ['--output-dir', out]),
    ]
    let result
    try {
      result = await promisify(execFile)(process.execPath, parameters, {
        cwd: tmp,
        env,
        timeout: 45000,
        killSignal: 'SIGKILL',
        maxBuffer: 1024 * 1024,
      })
    } catch (error) {
      // The CLI sends diagnostics to stderr alongside a private log ID.
      // Only use known conditions for classification and discard the entire text.
      const diagnostic = error?.stderr || ''
      if (diagnostic.includes('[dymg-refresh-blocked]')) {
        if (auth) return { success: true, state: 'expired', refreshBlocked: true }
        check(false, 'TOKEN_EXPIRED')
      }
      if (diagnostic.includes('Access to this API has been restricted')) check(false, 'CONFIG')
      if (diagnostic.includes('[dymg-code=TARGET]')) check(false, 'TARGET')
      if (/登录已失效|登录已过期|授权已过期/.test(diagnostic)) check(false, 'TOKEN_EXPIRED')
      if (/当前命令需要先登录|当前未登录/.test(diagnostic)) check(false, 'TOKEN_INVALID')
      const code = /\[dymg-code=(\d+|TRAFFIC_NOT_OPEN|FEATURE_UNAVAILABLE)\]/.exec(diagnostic)?.[1]
      if (code) dymgStatus(/^\d+$/.test(code) ? Number(code) : code)
      for (const line of diagnostic.split(/\r?\n/)) dymgStatus(dymgDiagnostic(command, undefined, line))
      if (/暂无权限|当前请求被拒绝/.test(diagnostic)) check(false, 'PERMISSION')
      if (/请求过于频繁|请求频率超限/.test(diagnostic)) check(false, 'LIMIT')
      check(false, 'NETWORK')
    }
    if (auth) return JSON.parse(result.stdout)
    const dirs = fs.readdirSync(out, { withFileTypes: true })
    check(dirs.length === 1 && dirs[0].isDirectory())
    const dir = path.join(out, dirs[0].name)
    return { summary: artifact(dir, 'summary.json'), raw: artifact(dir, 'raw_response.json') }
  } finally {
    fs.rmSync(tmp, { force: true, recursive: true })
  }
}
async function read(services, command, args, id) {
  try {
    return await (services.runDymg || runDymg)(command, args, id)
  } catch (error) {
    check(false, Object.hasOwn(errors, error?.code) ? error.code : 'CONTRACT')
  }
}
function data(result, command) {
  const { summary, raw } = result || {}
  check(summary?.command === command && raw?.error !== undefined)
  if (raw.error !== 0) {
    dymgStatus(dymgDiagnostic(command, raw.error, raw.message))
    status(raw.error)
  }
  check(raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data))
  return raw.data
}
function count(value) {
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value)
  check(safeCount(value))
  return value
}

// Login status describes the developer session. Its oauthAppId is *not* the game ID.
async function session(services) {
  const auth = await read(services, 'auth:status', [])
  check(auth?.success === true && ['logged_out', 'expired', 'logged_in'].includes(auth.state))
  const state = auth.state
  if (state === 'expired' && auth.refreshBlocked === true) return { state, refreshBlocked: true }
  return auth.localOnly === true && state === 'logged_out' ? { state, localOnly: true } : { state }
}
function gameName(value) {
  const name = typeof value === 'string' ? value.trim() : ''
  return !name.startsWith('-') && /^[\p{L}\p{N} _·.（）()！!？?《》：-]+$/u.test(name)
    ? name
        .slice(0, 60)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trimEnd()
    : '抖音小游戏'
}
export async function dymgGames(root, services = {}) {
  const auth = await session(services)
  if (auth.state !== 'logged_in') return auth
  const games = new Map()
  let total
  for (let page = 1; page <= 100; page++) {
    const command = 'game:game-list'
    const result = await read(services, command, ['--page-index', String(page), '--page-size', '100'])
    const report = data(result, command),
      n = count(report.total),
      list = n === 0 ? (report.list ?? []) : report.list
    const meta = result.summary.resultMeta
    check(
      n <= 10000 &&
        (total === undefined || total === n) &&
        Array.isArray(list) &&
        list.length === Math.min(100, n - games.size),
    )
    total = n
    check(
      result.summary.rowCount === list.length &&
        meta?.page === page &&
        meta.pageSize === 100 &&
        meta.returnedCount === list.length &&
        meta.total === n &&
        meta.hasMore === page * 100 < n,
    )
    for (const game of list) {
      check(validId(game?.appId) && !games.has(game.appId))
      target(game, game.appId)
      games.set(game.appId, { appId: game.appId, appName: gameName(game.appName) })
    }
    if (games.size === total) return { ...auth, games: [...games.values()] }
  }
  check(false)
}
export async function dymgAccess(root, appId, services = {}) {
  check(appId === undefined || validId(appId), 'CONFIG')
  if (appId === undefined) return { ...(await session(services)), matched: false }
  const { games, ...auth } = await dymgGames(root, services)
  if (!games) return { ...auth, matched: false }
  return { ...auth, matched: games.some((game) => game.appId === appId), total: games.length }
}
async function verifiedGame(root, id, services) {
  check(validId(id), 'CONFIG')
  const access = await dymgAccess(root, id, services)
  check(access.state === 'logged_in', access.state === 'expired' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID')
  check(access.matched, 'TARGET')
}

// Reuse the same session, ownership and response checks for a single CLI page.
// Only the native response crosses the boundary, never private output paths.
export async function dymgQuery(root, command, args, id, services = {}) {
  check(Object.hasOwn(dymgReads, command), 'CONFIG')
  if (dymgReads[command].account) {
    check(id === undefined, 'CONFIG')
    const { state } = await session(services)
    check(state === 'logged_in', state === 'expired' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID')
  } else await verifiedGame(root, id, services)
  const result = await read(services, command, args, id)
  if (id) {
    for (const part of [result?.raw, result?.summary, result?.summary?.resultMeta])
      if (part != null) target(part, id)
  }
  const report = data(result, command)
  if (id) {
    for (const group of ['list', 'series', 'result', 'summaryStats', 'detailStats', 'shareInfoList'])
      if (Array.isArray(report[group])) for (const row of report[group]) target(row, id)
  }
  return result.raw
}
// Keep raw business responses and ad identifiers inside the connector. A game
// being eligible to apply does not establish that an account has read access.
export async function dymgAdInventory(root, app, services = {}) {
  const id = app?.appId
  await verifiedGame(root, id, services)
  async function query(command) {
    const result = await read(services, command, ['--app-id', id], id)
    for (const part of [result?.raw, result?.summary, result?.summary?.resultMeta])
      if (part != null) target(part, id)
    return { report: data(result, command), count: result.summary.rowCount }
  }
  const { report } = await query('revenue:traffic-status')
  const { hasPermission, isBodyVerify, isBlock, needContract } = report
  check([hasPermission, isBodyVerify, isBlock, needContract].every((v) => typeof v === 'boolean'))
  const ready = hasPermission && isBodyVerify && !isBlock && !needContract
  const traffic = { hasPermission, isBodyVerify, isBlock, needContract, ready }
  if (!ready) return { traffic }
  try {
    const { report: list, count } = await query('revenue:placement-list')
    check(Array.isArray(list.ads) && count === list.ads.length)
    const seen = new Set()
    const items = list.ads.map((row) => {
      target(row, id)
      const { adId, type, adStatus, adBanStatus } = row
      check(
        typeof adId === 'string' &&
          /^[a-zA-Z0-9_-]{3,128}$/.test(adId) &&
          adId !== 'local-test' &&
          !seen.has(adId) &&
          typeof type === 'string' &&
          /^\d{1,3}$/.test(type) &&
          [0, 1].includes(adStatus) &&
          [0, 1].includes(adBanStatus),
      )
      seen.add(adId)
      return {
        ref: 'ad-' + hash(id + '/' + adId).slice(0, 16),
        type,
        enabled: adStatus === 1,
        banned: adBanStatus === 1,
        matched: adId === app.adUnitId,
      }
    })
    return { traffic, items }
  } catch (error) {
    // A mismatched game invalidates even the earlier status. Other errors do
    // not erase evidence of eligibility, and cannot be mistaken for zero ads.
    if (error?.code === 'TARGET') throw error
    return { traffic, failure: Object.hasOwn(errors, error?.code) ? error.code : 'CONTRACT' }
  }
}
function reportCommand(action) {
  check(['ads', 'stats'].includes(action), 'CONFIG')
  return action === 'ads' ? 'revenue:ad-income-query' : 'analytics:behavior-query'
}
export function dymgRows(result, appId, action, { start, end }) {
  check(validId(appId) && validRange(start, end), 'CONFIG')
  // Verify every echoed ID before accepting even a partial report or an empty response.
  for (const part of [result?.raw, result?.summary, result?.summary?.resultMeta])
    if (part != null) target(part, appId)
  const command = reportCommand(action)
  const report = data(result, command)
  if (report.summary != null) target(report.summary, appId)
  // Some zero-row responses omit items and instead provide an emptyReason.
  // An arbitrary missing array without this signal is still a malformed response.
  const explicitEmpty = typeof report.emptyReason === 'string' && report.emptyReason.trim().length > 0
  const items = report.items ?? (explicitEmpty ? [] : undefined)
  check(Array.isArray(items) && result.summary.rowCount === items.length + (report.summary ? 1 : 0))
  check(!items.length || !explicitEmpty)
  if (!items.length) {
    dymgStatus(dymgDiagnostic(command, 0, report.emptyReason))
    dymgStatus(dymgDiagnostic(command, 0, result.raw.message))
    const emptyCode = !explicitEmpty
      ? 'UNSPECIFIED'
      : report.emptyReason.trim() === '无样本'
        ? 'NO_SAMPLE'
        : 'OTHER'
    return Object.defineProperty([], 'emptyCode', { value: emptyCode })
  }
  const seen = new Set()
  return items
    .map((item) => {
      const date = item?.date
      check(validDay(date) && date >= start && date <= end && !seen.has(date))
      seen.add(date)
      const metrics =
        action === 'ads'
          ? { impressions: count(item.showCount), revenueFen: fen(item.incomeAfterShare, true) }
          : {
              visits: count(item.openTime),
              users: count(item.activeUser),
              ...(item.newUser == null ? {} : { newUsers: count(item.newUser) }),
              ...(item.sharePv == null ? {} : { shareViews: count(item.sharePv) }),
              ...(item.shareTime == null ? {} : { shareOpens: count(item.shareTime) }),
            }
      return { channel: 'toutiao', day: date, version: 'unknown', ...metrics }
    })
    .sort((a, b) => a.day.localeCompare(b.day))
}
export async function dymgStats(root, app, action, { start, end }, services = {}) {
  const command = reportCommand(action)
  check(validRange(start, end) && start >= dateBefore(action === 'ads' ? 364 : 89))
  const id = app?.appId
  await verifiedGame(root, id, services)
  const args = ['--app-id', id, '--start-date', start, '--end-date', end]
  return dymgRows(await read(services, command, args, id), id, action, { start, end })
}

// Login is deliberately separate from report reads. Only a direct terminal
// invocation can start OAuth. The official CLI owns its session and browser URL.
async function authCommand(args) {
  const bundle = pinned()
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-login-')))
  try {
    const file = path.join(tmp, 'dymg.cjs')
    fs.writeFileSync(file, bundle, { mode: 0o600, flag: 'wx' })
    const env = {
      GAME_CLI_DISABLE_AUTO_UPDATE: 'true',
      TMPDIR: tmp,
      TZ: 'Asia/Shanghai',
      PATH: process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin:/usr/sbin:/sbin',
    }
    for (const key of [
      'HOME',
      'USERPROFILE',
      'APPDATA',
      'LOCALAPPDATA',
      'XDG_DATA_HOME',
      'SystemRoot',
      'DISPLAY',
      'WAYLAND_DISPLAY',
      'XDG_RUNTIME_DIR',
      'DBUS_SESSION_BUS_ADDRESS',
    ])
      if (process.env[key]) env[key] = process.env[key]
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [file, '--caller', 'codex', 'auth', ...args],
      {
        env,
        cwd: tmp,
        timeout: args.includes('--resume') ? 600000 : 45000,
        killSignal: 'SIGKILL',
        maxBuffer: 512 * 1024,
      },
    )
    return JSON.parse(stdout)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
export async function dyAuth(action = 'status', services = {}) {
  const call = services.authCommand || authCommand
  const result = (state, next) => ({
    command: 'dy-auth',
    ok: ['logged_in', 'authorization_pending'].includes(state),
    state,
    next,
  })
  const loggedIn = () => result('logged_in', '报表工具已登录，应用归属和数据可用性请用 data tools 核对。')
  if (!['status', 'login', 'resume'].includes(action)) throw Error('仅支持 dy-auth status、login 或 resume')
  try {
    if (action !== 'status') {
      const checkDir = await call(['check-dir-writable'])
      if (checkDir.writable !== true || checkDir.errorCode)
        return result('blocked', '官方授权目录不可写，请核对当前用户和本机目录。')
    }
    const { state, refreshBlocked } = await session(services)
    if (state === 'logged_in') return loggedIn()
    if (action === 'status' && refreshBlocked)
      return result('expired', '访问令牌已到期或即将到期，官方工具要求刷新。本次只读检查已停止，未更新授权。')
    if (action === 'status') return result(state, '需要重新授权时运行 lightfold dy-auth login。')
    const reply = await call(
      action === 'login' ? ['login', '--no-wait', '--open-browser'] : ['login', '--resume'],
    )
    if (reply.success === true && reply.state === 'authorization_pending' && action === 'login')
      return result(
        'authorization_pending',
        '请在抖音官方页面核对范围，确认后运行 lightfold dy-auth resume。',
      )
    if (
      reply.success === true &&
      reply.state === 'logged_in' &&
      (await session(services)).state === 'logged_in'
    )
      return loggedIn()
    return result('unconfirmed', '授权未确认，请用 dy-auth status 查看状态。')
  } catch (error) {
    if (error?.code === 'CONFIG') return result('blocked', errors.CONFIG)
    if (error?.code === 'TOKEN_EXPIRED') return result('expired', errors.TOKEN_EXPIRED)
    if (/授权已取消|AUTH_ACCESS_DENIED/.test(error?.stderr || ''))
      return result('cancelled', '授权已取消，未重试。')
    if (/授权等待已超时|授权已过期|AUTH_LOGIN_TIMEOUT/.test(error?.stderr || ''))
      return result('expired', '本次授权已过期，需要时重新发起登录。')
    return result('unconfirmed', '未确认授权，请检查网络或用 dy-auth status 核对状态。')
  }
}
