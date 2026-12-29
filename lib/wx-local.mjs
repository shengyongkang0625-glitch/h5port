import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { assert, project, dateBefore, hash, validDay, day } from './core.mjs'
import { withIssuedWechat, validTarget } from './report-profile.mjs'
import { watchSlot } from './hub-duty.mjs'
import { wxStable } from './wx-stable.mjs'
import { accountText } from './hub-accounts.mjs'

const service = 'org.h5port.wechat.report'
function macSecret(appId) {
  assert(process.platform === 'darwin', '本机钥匙串模式仅支持 macOS，其他系统可使用外部报表凭据')
  try {
    const value = execFileSync(
      '/usr/bin/security',
      ['find-generic-password', '-s', service, '-a', appId, '-w'],
      { encoding: 'utf8', timeout: 90000, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 4096 },
    )
    return value.trim()
  } catch {
    throw Error('未能读取 Lightfold 专用的微信凭据，请检查本机钥匙串项目或取消本次接入')
  }
}
function target(root) {
  const p = project(root)
  const { appId, reportTool: tool } = p.cfg.channels.wechat || {}
  assert(
    p.all.length === 1 && ['wxstats', 'wxgame'].includes(tool),
    '本机模式请使用只启用微信的报表工程，指定 wxstats 或 wxgame',
  )
  assert(validTarget({ appId }, 'wechat'), '本机报表工程缺少有效微信 AppID')
  return { game: p.cfg.id, root: p.root, appId, tool }
}
function directory(out, p) {
  assert(out && typeof out === 'string', '请用 --out 指定本机私有快照目录')
  const dir = path.resolve(out)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const s = fs.lstatSync(dir)
  const rel = path.relative(p.root, fs.realpathSync(dir))
  assert(
    (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) &&
      s.isDirectory() &&
      (process.platform === 'win32' || (s.uid === process.getuid() && !(s.mode & 0o077))),
    '快照目录须在游戏工程外，且仅本人可访问（700）',
  )
  return fs.realpathSync(dir)
}

// A date-specific marker prevents duplicate authorization prompts across processes.
// If interrupted, it suppresses today's retries without blocking the next date.
export function claimWechatDay(state, now, clock) {
  const slot = watchSlot(now, clock)
  if (!slot) return false
  try {
    fs.writeFileSync(state + '-' + slot, slot, { flag: 'wx', mode: 0o600 })
    return true
  } catch (e) {
    if (e.code === 'EEXIST') return false
    throw e
  }
}

// No background launch agent is installed. Stable issuance is never selected in response to a failed read.
export async function localWechat(root, opts, runHub, services = {}) {
  const binding = target(fs.realpathSync(root))
  const days = Number(opts.days ?? 14)
  const clock = opts.at
  assert(
    opts.pull === true &&
      (!opts.end || (validDay(opts.end) && opts.end < day())) &&
      Number.isInteger(days) &&
      days > 0 &&
      days <= 90,
    '请明确 --pull，查询截至昨日的 1 至 90 个完整日',
  )
  if (clock !== undefined) {
    assert(!opts.end, '每日模式不能指定固定截止日')
    watchSlot(Date.now(), clock)
  }
  const issue = opts['issue-stable'] === true
  if (issue)
    assert(
      !process.env.H5PORT_REPORT_KEYS && !process.env.H5PORT_WX_TOKEN,
      '本机签发和现有报表凭据必须分开使用',
    )
  const out = directory(opts.out, binding)
  const run = async () => {
    assert(
      JSON.stringify(target(binding.root)) === JSON.stringify(binding),
      '目标变化，请停止该任务并重新核对游戏',
    )
    const end = opts.end || dateBefore(1)
    const html = path.join(
      out,
      binding.game + '-' + end + '-' + Date.now() + '-' + randomUUID().slice(0, 8) + '.html',
    )
    const execute = () =>
      runHub(['accounts', binding.root], { to: 'wechat', pull: true, days, end, json: true, html })
    if (!issue) return execute()
    const { token, expiresAt } = await wxStable(
      binding.appId,
      (services.readSecret || macSecret)(binding.appId),
      { authorizeIssue: true, fetcher: services.fetcher || fetch },
    )
    return withIssuedWechat({ ...binding, token, expiresAt, revision: randomUUID() }, execute)
  }
  if (clock === undefined) {
    const result = await run()
    return opts.json ? result : accountText(result)
  }
  const state = path.join(out, '.wx-' + hash(JSON.stringify([binding, clock, days, issue])).slice(0, 24))
  console.log(JSON.stringify({ time: clock, zone: 'Asia/Shanghai', issueStable: issue, foreground: true }))
  for (;;) {
    try {
      if (claimWechatDay(state, Date.now(), clock)) {
        const result = await run()
        console.log(opts.json ? JSON.stringify(result) : accountText(result))
      }
    } catch (err) {
      console.error(
        '微信查询中止。请核对目标、凭据和目录权限，处理后可单次复查。',
        /^WX_[A-Z_]+$/.test(err.code || '') ? err.code : '',
      )
    }
    await new Promise((resolve) => setTimeout(resolve, 30000))
  }
}
