import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { assert } from './core.mjs'

const roles = { admin: '管理员', publisher: '发行', ops: '运营', finance: '商业化', viewer: '观察员' }
const permissions = {
  publisher: ['plan', 'sandbox', 'review', 'handoff', 'delivered', 'task'],
  ops: ['schedule', 'reschedule', 'set', 'undo', 'daily', 'sync', 'task'],
  finance: ['daily', 'settlement', 'sync', 'task'],
  viewer: [],
}
const newToken = () => randomBytes(32).toString('base64url')
export function initTeam(out) {
  assert(out && typeof out === 'string', '请指定工作区之外的新文件 --out')
  const members = Object.entries(roles).map(([role, name]) => ({
    name,
    role,
    games: ['*'],
    token: newToken(),
  }))
  fs.writeFileSync(path.resolve(out), JSON.stringify(members, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  return {
    file: path.resolve(out),
    accounts: members.length,
    note: '本地成员文件已创建，启动前调整姓名与授权游戏。每位成员只使用自己的访问码，重启服务后配置生效。',
  }
}
function accounts(file, roots) {
  const stat = fs.lstatSync(file)
  assert(
    stat.isFile() &&
      stat.nlink === 1 &&
      stat.size <= 131072 &&
      (process.platform === 'win32' || (!(stat.mode & 0o077) && stat.uid === process.getuid())),
    '成员文件须为本人所有的私有文件',
  )
  for (const dir of roots.values()) {
    const relative = path.relative(fs.realpathSync(dir), fs.realpathSync(file))
    assert(
      relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative),
      '成员文件必须保存在所有项目之外',
    )
  }
  const members = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert(Array.isArray(members) && members.length > 0 && members.length <= 256, '成员数量无效')
  const names = new Set(),
    tokens = new Map()
  for (const m of members) {
    assert(
      m &&
        typeof m.name === 'string' &&
        m.name.trim() === m.name &&
        m.name &&
        m.name.length <= 48 &&
        !/[\p{Cc}\u2028\u2029]/u.test(m.name) &&
        !names.has(m.name) &&
        Object.hasOwn(roles, m.role),
      '姓名重复或角色无效',
    )
    assert(
      typeof m.token === 'string' && /^[\w-]{40,128}$/.test(m.token) && !tokens.has(m.token),
      '成员访问码无效或重复',
    )
    assert(
      Array.isArray(m.games) &&
        m.games.length &&
        ((m.games.length === 1 && m.games[0] === '*') || m.games.every((g) => roots.has(g))),
      '成员游戏范围无效',
    )
    names.add(m.name)
    const allowed = new Map([...roots].filter(([id]) => m.games[0] === '*' || m.games.includes(id)))
    tokens.set(m.token, { member: { role: m.role, name: m.name, label: roles[m.role] }, scope: allowed })
  }
  return tokens
}
export function teamSessions(file, roots, make) {
  const users = accounts(file, roots),
    sessions = new Map()
  function get(key) {
    for (const [k, v] of sessions) if (v.until <= Date.now()) sessions.delete(k)
    return sessions.get(key)
  }
  return {
    get,
    logout: (key) => sessions.delete(key),
    login(code) {
      const account = users.get(code)
      if (!account) return
      get('')
      if (sessions.size >= 512) sessions.delete(sessions.keys().next().value)
      const key = newToken()
      const v = {
        ...account,
        key,
        until: Date.now() + 8 * 3600000,
        handle: make(account.scope, account.member),
      }
      sessions.set(key, v)
      return v
    },
  }
}
export function authorize(member, route, input) {
  if (!member) return
  const allow = (k) => member.role === 'admin' || permissions[member.role].includes(k)
  if (['confirm', 'apply-many'].includes(route)) return // Tickets belong to one authorized session.
  if (['read-tap', 'read-many'].includes(route)) assert(member.role !== 'viewer', '观察员不能发起平台核验')
  else if (route === 'preview-read') assert(allow('daily'), '此角色不能合入日报')
  else if (route === 'zip') assert(allow('plan'), '此角色不能下载发行包')
  else {
    const jobs = route.endsWith('-many') ? input?.jobs : [input]
    assert(
      Array.isArray(jobs) &&
        jobs.length &&
        ['preview', 'preview-many', 'release', 'release-many'].includes(route),
      '不支持的团队操作',
    )
    for (const job of jobs) {
      const op = job?.input
      assert(op && allow(op.kind), '当前角色无权完成这项操作')
      if (op.kind === 'task') op.actor = member.name
    }
  }
}
export const loginPage = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Lightfold · 成员登录</title>
<style>body{display:grid;place-items:center;background:#f4f7f5;color:#113e34;font:15px system-ui;min-height:95vh}form{width:min(345px,80vw);background:white;padding:30px;border:1px solid #dfe6e2;border-radius:16px}h1{font-size:24px}p{color:#587269;line-height:1.7}input,button{font:inherit;padding:12px;border-radius:8px;width:100%;box-sizing:border-box;border:1px solid #dfe6e2}button{margin-top:16px;color:white;background:#007b5b}#warn{color:#a63626}</style>
<form><h1>Lightfold · 团队工作台</h1><p>使用本机管理员分配的个人访问码。会话有效期为 8 小时。</p><input id="code" aria-label="访问码" placeholder="个人访问码" type="password" autocomplete="off" required><button>进入工作台</button><p id="warn" role="alert"></p></form>
<script>(()=>{const form=document.querySelector('form'),state='yougang-team';async function openSession(token,resume){try{const res=await fetch(resume?'/session':'/login',{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Session':resume?token:''},body:JSON.stringify(resume?{}:{token})});if(!res.ok)throw Error();const html=await res.text();sessionStorage.setItem(state,res.headers.get('X-Hub-Session'));document.open();document.write(html);document.close()}catch{sessionStorage.removeItem(state);document.getElementById('warn').textContent='会话无效，请重新输入访问码。'}}form.onsubmit=e=>{e.preventDefault();openSession(document.getElementById('code').value,false)};const t=sessionStorage.getItem(state);if(t)openSession(t,true)})()</script></html>`
