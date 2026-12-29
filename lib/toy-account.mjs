import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { executable, parseJson } from './adapters.mjs'
import { day, dateBefore, hash, numeric, validDay } from './core.mjs'

// bilibili/toy, skills/toy/references/error-codes.md and dsh/packages/toy/src/host/service.js.
// Never relay stderr, response messages, uid, display names, or unrelated works to the caller.
const errors = {
  TOY_TOOL: '请把 B 站官方 Toy CLI 加入 PATH',
  TOY_AUTH: 'Toy 未登录或登录已失效，请在官方工具确认登录',
  TOY_PERMISSION: '当前账号缺少 Toy 权限，请在官方发布平台核对资格',
  TOY_QUERY: 'Toy 只读请求失败，请检查网络和官方工具版本',
  TOY_IDENTITY: 'Toy 账号无法确认或查询期间已切换，请核对当前账号',
  TOY_OWNER: '当前账号的 mylist 未找到配置的 toyId，请核对作品和登录账号',
  TOY_LIMIT: 'Toy 作品列表达到查询页数上限，尚未确认归属',
  TOY_PAGE: 'Toy 作品列表格式异常或分页发生变化，请重新核对',
  TOY_WINDOW: 'Toy 统计需要有效的日期区间，最长 90 天，最晚截至北京时间昨天',
  TOY_STATS: 'Toy 作品、日期或 PV/UV 数据异常',
  TOY_TARGET: '请配置有效的 B 站 toyId',
}
function ensure(ok, code) {
  if (!ok) throw Object.assign(new Error(errors[code]), { code })
}
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const count = (v) => Number.isSafeInteger(v) && v >= 0
const idOf = (v) => (numeric(v) || (count(v) && v > 0) ? String(v) : null)

function rejectFailure(code, message, fallback) {
  if ([307001, 307029].includes(code) || /登录态已失效|尚未登录|未登录|请.*toy login/.test(message))
    ensure(false, 'TOY_AUTH')
  if (/没有.*权限|无.*权限|缺少.*权限|没有.*资格|白名单|权限不足/.test(message))
    ensure(false, 'TOY_PERMISSION')
  ensure(false, fallback)
}

function payload(response, code) {
  ensure(object(response), code)
  const body = Object.hasOwn(response, 'data') ? response.data : response
  for (const obj of body === response ? [response] : [response, body]) {
    ensure(object(obj), code)
    if (
      (obj.code !== undefined && obj.code !== 0) ||
      (obj.ok !== undefined && obj.ok !== true) ||
      (obj.success !== undefined && obj.success !== true) ||
      obj.error ||
      (obj.errors != null && (!Array.isArray(obj.errors) || obj.errors.length > 0)) ||
      obj.dry_run ||
      obj.warning ||
      obj.exit_code
    )
      rejectFailure(obj.code, typeof obj.message === 'string' ? obj.message : '', code)
  }
  return body
}

const execute = promisify(execFile)
async function readOnlyCommand(tool, args, cwd) {
  // Expired sessions can trigger local cleanup by the official CLI. On macOS, forbid all file writes.
  const mac = process.platform === 'darwin'
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(?:HOME|PATH|USER|USERPROFILE|SYSTEMROOT|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|XDG_CONFIG_HOME|XDG_CACHE_HOME|XDG_STATE_HOME|LANG|LC_ALL|HTTPS?_PROXY|NO_PROXY|SSL_CERT_FILE|SSL_CERT_DIR)$/i.test(
        key,
      ),
    ),
  )
  const { stdout } = await execute(
    mac ? '/usr/bin/sandbox-exec' : tool,
    mac ? ['-p', '(version 1)(allow default)(deny file-write*)', tool, ...args] : args,
    { env, cwd, timeout: 30000, killSignal: 'SIGKILL', maxBuffer: 2 * 1024 * 1024, windowsHide: true },
  )
  return parseJson(stdout)
}

function client(p, { runner = readOnlyCommand, tool } = {}) {
  const binary = tool ?? (runner === readOnlyCommand ? executable(p, 'bilibili') : 'toy')
  ensure(binary, 'TOY_TOOL')
  return async (...args) => {
    try {
      return await runner(binary, [...args, '--json'], p.root)
    } catch (e) {
      if (e?.code === 'ENOENT') ensure(false, 'TOY_TOOL')
      rejectFailure(e?.code, typeof e?.stderr === 'string' ? e.stderr : String(e?.message ?? ''), 'TOY_QUERY')
    }
  }
}

async function identity(read) {
  const body = payload(await read('whoami'), 'TOY_IDENTITY')
  const uid = idOf(body.uid)
  ensure(uid && body.loggedIn !== false && body.logged_in !== false, 'TOY_IDENTITY')
  return uid
}

const fingerprint = (uid) => hash('bilibili:toy:' + uid).slice(0, 24)
export async function toySession(p, options) {
  return { account: fingerprint(await identity(client(p, options))) }
}

async function ownerPage(read, id, uid, maxPages) {
  const seen = new Set()
  let size = 20,
    total
  for (let page = 1; page <= maxPages; page++) {
    const data = payload(await read('mylist', '--page', String(page), '--size', String(size)), 'TOY_PAGE')
    const { list, pn = page, ps = size } = data
    ensure(data.uid === undefined || idOf(data.uid) === uid, 'TOY_IDENTITY')
    ensure(
      Array.isArray(list) &&
        pn === page &&
        count(ps) &&
        ps > 0 &&
        ps <= size &&
        (page === 1 || ps === size) &&
        list.length <= ps,
      'TOY_PAGE',
    )
    size = ps
    if (data.total !== undefined) {
      ensure(count(data.total) && (total === undefined || data.total === total), 'TOY_PAGE')
      total = data.total
    }
    for (const item of list) {
      const toy = idOf(item?.id)
      ensure(toy && !seen.has(toy), 'TOY_PAGE')
      ensure(item.uid === undefined || idOf(item.uid) === uid, 'TOY_IDENTITY')
      seen.add(toy)
    }
    ensure(total === undefined || seen.size === Math.min(page * size, total), 'TOY_PAGE')
    if (seen.has(id)) return page
    // A full page without a total cannot prove that the work is absent.
    ensure(total === undefined ? list.length === size : seen.size < total, 'TOY_OWNER')
  }
  ensure(false, 'TOY_LIMIT')
}

function windowDays(start, end) {
  ensure(validDay(start) && validDay(end) && start <= end && end < day(), 'TOY_WINDOW')
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1
  ensure(days >= 1 && days <= 90, 'TOY_WINDOW')
  return days
}

export function toyRows(id, response, start, end) {
  windowDays(start, end)
  ensure(numeric(id), 'TOY_TARGET')
  const body = payload(response, 'TOY_STATS')
  ensure(idOf(body.id) === id && Array.isArray(body.items), 'TOY_STATS')
  const seen = new Set()
  return body.items
    .map((r) => {
      ensure(
        object(r) &&
          validDay(r.date) &&
          r.date >= start &&
          r.date <= end &&
          !seen.has(r.date) &&
          count(r.pv) &&
          count(r.uv) &&
          r.uv <= r.pv,
        'TOY_STATS',
      )
      seen.add(r.date)
      // D1 is delayed by two days. Keep the original value rather than
      // guessing ratios vs percentages. Dynamic interactions are cumulative.
      const row = { day: r.date, channel: 'bilibili', version: 'unknown', visits: r.pv, users: r.uv }
      const d1 = r.retention_1d ?? r.uv_retained_1d
      if (r.date <= dateBefore(2, end) && r.uv > 0 && Number.isFinite(d1) && d1 >= 0 && d1 <= 100)
        row.toyD1 = d1
      return row
    })
    .sort((a, b) => a.day.localeCompare(b.day))
}

async function verify(p, { maxPages = 10, expectedAccount, ...options } = {}, range) {
  const id = p.cfg?.channels?.bilibili?.toyId
  ensure(numeric(id), 'TOY_TARGET')
  ensure(count(maxPages) && maxPages >= 1 && maxPages <= 100, 'TOY_LIMIT')
  const read = client(p, options)
  const uid = await identity(read)
  const account = fingerprint(uid)
  ensure(expectedAccount === undefined || expectedAccount === account, 'TOY_IDENTITY')
  const pages = await ownerPage(read, id, uid, maxPages)
  const result = { account, owned: true, pages }
  if (range) {
    const { start, end, days } = range
    const response = await read('stats', id, '--start', start, '--end', end)
    const rows = toyRows(id, response, start, end)
    const body = response.data ?? response
    ensure(body.uid === undefined || idOf(body.uid) === uid, 'TOY_IDENTITY')
    const have = new Set(rows.map((r) => r.day))
    const missingDays = Array.from({ length: days }, (_, i) => dateBefore(days - i - 1, end)).filter(
      (d) => !have.has(d),
    )
    Object.assign(result, { rows, missingDays, complete: missingDays.length === 0 })
  }
  ensure((await identity(read)) === uid, 'TOY_IDENTITY')
  return result
}

export async function toyIdentity(p, options) {
  return verify(p, options)
}

export async function toyReport(p, { start, end, days } = {}, options) {
  ensure(validDay(end) && (days === undefined || (count(days) && days >= 1 && days <= 90)), 'TOY_WINDOW')
  if (start === undefined && days !== undefined) start = dateBefore(days - 1, end)
  const length = windowDays(start, end)
  ensure(days === undefined || days === length, 'TOY_WINDOW')
  return verify(p, options, { start, end, days: length })
}
