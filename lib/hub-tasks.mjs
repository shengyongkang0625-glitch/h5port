import { assert, hash, validDay, ver } from './core.mjs'
import { tx } from './store.mjs'

const fields = [
  'kind',
  'source',
  'channel',
  'ref',
  'version',
  'title',
  'evidence',
  'owner',
  'due',
  'actor',
  'status',
  'note',
  'rev',
  'commit',
]
const taskId = (p, source, channel, ref) => hash(JSON.stringify([p.cfg.id, source, channel, ref]))

function line(value, label, max, required = true) {
  assert(
    typeof value === 'string' &&
      value.isWellFormed() &&
      !/[\p{Cc}\u2028\u2029]/u.test(value) &&
      (!required || value.trim()) &&
      [...value.trim()].length <= max,
    label + (required ? '需填写 1 至 ' : '最多 ') + max + ' 字，请使用单行文本',
  )
  return value.trim()
}

// Each row is one immutable revision. Use insertion order even when two actions share a timestamp.
function readTasks(p, db, source, channel, ref) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hub_tasks'").get()) return []
  const query = channel
    ? 'SELECT * FROM hub_tasks WHERE source=? AND channel=? AND ref=? ORDER BY seq DESC'
    : 'SELECT * FROM hub_tasks WHERE source=? ORDER BY seq DESC'
  const tasks = new Map()
  for (const row of db.prepare(query).iterate(...(channel ? [source, channel, ref] : [source]))) {
    if (!p.all.includes(row.channel)) continue
    const { seq, ...task } = row
    const id = taskId(p, source, task.channel, task.ref)
    if (!tasks.has(id)) tasks.set(id, { id, ...task, history: [] })
    const { at, owner, due, note, actor, status, rev } = task
    tasks
      .get(id)
      .history.push({
        at,
        owner,
        due,
        note,
        actor,
        status,
        rev,
        ...(task.ref?.startsWith('duty/') ? { title: task.title } : {}),
      })
  }
  return [...tasks.values()]
}

export function taskList(p, db, source) {
  if (source === 'demo') return []
  assert(['live', 'preview'].includes(source), '待办数据来源无效')
  return readTasks(p, db, source)
}

export function taskAction(p, db, input) {
  assert(
    input?.kind === 'task' && !Array.isArray(input) && Object.keys(input).every((k) => fields.includes(k)),
    '待办操作包含不受支持的字段',
  )
  const { kind, source, channel, version, due, status, rev, commit = false } = input
  assert(typeof commit === 'boolean', '确认参数无效')
  assert(['live', 'preview'].includes(source), '待办数据来源无效')
  assert(p.all.includes(channel), '请选择已配置的渠道')
  assert(ver(version) || ['all', 'unknown'].includes(version), '待办版本无效')
  assert(validDay(due), '截止日需为有效的 YYYY-MM-DD 日期')
  assert(['open', 'working', 'review', 'done'].includes(status), '待办状态无效')
  assert(Number.isSafeInteger(rev) && rev >= 0, '待办修订号无效')
  const ref = line(input.ref, '事项引用', 240)
  const title = line(input.title, '待办标题', 100)
  const evidence = line(input.evidence === undefined ? '' : input.evidence, '依据', 500, false)
  const owner = line(input.owner, '负责人', 48)
  const actor = line(input.actor, '记录人', 48)
  const note = line(input.note === undefined ? '' : input.note, '备注', 300, false)
  assert(status !== 'done' || note, '结案需填写处理结果或凭证')

  const id = taskId(p, source, channel, ref)
  const after = {
    id,
    ref,
    channel,
    source,
    version,
    title,
    evidence,
    owner,
    due,
    actor,
    status,
    note,
    rev: rev + 1,
  }
  function run() {
    const before = readTasks(p, db, source, channel, ref)[0] ?? null
    assert((before?.rev ?? 0) === rev, '待办修订冲突，请刷新后重新核对')
    if (commit) {
      db.exec(`CREATE TABLE IF NOT EXISTS hub_tasks (
        seq INTEGER PRIMARY KEY, ref TEXT NOT NULL, channel TEXT NOT NULL, source TEXT NOT NULL,
        version TEXT NOT NULL, title TEXT NOT NULL, evidence TEXT NOT NULL, owner TEXT NOT NULL,
        due TEXT NOT NULL, status TEXT NOT NULL, at TEXT NOT NULL, actor TEXT NOT NULL,
        note TEXT NOT NULL, rev INTEGER NOT NULL, UNIQUE(source, channel, ref, rev))`)
      db.prepare(
        `INSERT INTO hub_tasks
        (ref,channel,source,version,title,evidence,owner,due,status,at,actor,note,rev)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        ref,
        channel,
        source,
        version,
        title,
        evidence,
        owner,
        due,
        status,
        new Date().toISOString(),
        actor,
        note,
        after.rev,
      )
    }
    return { kind, id, items: [{ channel, before, after }] }
  }
  return commit ? tx(db, run) : run()
}
