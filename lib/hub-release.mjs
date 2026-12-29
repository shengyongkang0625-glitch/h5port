import fs from 'node:fs'
import path from 'node:path'
import { assert, hash, local, channels, validDay, ver } from './core.mjs'
import { batch } from './release.mjs'
import { listing } from './listing.mjs'
import { requirements } from './adapters.mjs'
import { build } from './build.mjs'
import { current, calendar, effective, tx } from './store.mjs'

const exists = (db, name) =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)

const validSha = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false, bigint: true })
const stamp = (s) => s && [s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs].join('/')
const unique = (issues) => [...new Set(issues.filter((i) => typeof i === 'string' && i))]
const state = (p, name) => local(p.root, path.relative(p.root, path.join(p.state, name)))
const snapshotDir = (p) => 'releases/' + p.cfg.version + '/'
function zipFile(p, channel, sha, source) {
  assert(p.targets.includes(channel) && validSha(sha), '渠道或包摘要无效')
  if (source === 'snapshot') return local(p.root, snapshotDir(p) + channel + '.zip')
  if (source === 'sandbox') return state(p, 'sandbox/' + channel + '/' + sha + '.zip')
  assert(source === 'workspace', '未生成可下载的本地包')
  const filename = channel + (channel === 'douyin' ? '-input' : '') + '.zip'
  return state(p, 'builds/' + channel + '/' + sha + '/' + filename)
}

// Cache reads only while the exact file and its change time are unchanged.
// Downloads always hash the bytes actually returned to the caller.
const digests = new Map()
function verifyFile(p, channel, sha, source, bytes, download = false) {
  const file = zipFile(p, channel, sha, source)
  const info = stat(file)
  assert(
    info?.isFile() && info.nlink === 1n && info.size === BigInt(bytes) && info.size <= 256n * 1024n ** 2n,
    '本地 ZIP 缺失或长度不匹配',
  )
  const key = stamp(info)
  if (!download && digests.get(file)?.key === key && digests.get(file).sha === sha) return
  const data = fs.readFileSync(file)
  assert(data.readUInt32LE(0) === 0x04034b50 && hash(data) === sha, '本地 ZIP 摘要不匹配')
  if (digests.size >= 512) digests.clear()
  digests.set(file, { key, sha })
  return data
}

function report(p) {
  try {
    const file = local(p.root, snapshotDir(p) + 'report.json')
    const info = stat(file)
    if (!info) return []
    assert(info.isFile() && info.nlink === 1n && info.size <= 32n * 1024n ** 2n, '交付报告无效')
    const r = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert(
      r.ok === true && r.game === p.cfg.id && r.version === p.cfg.version && Array.isArray(r.channels),
      '交付报告与游戏不符',
    )
    return r.channels
  } catch {
    return null
  }
}

// A cheap invalidation key, never an assertion of package integrity. Shared
// source directories are walked once per refresh, without reading asset bytes.
function fingerprints(p, db) {
  const trees = new Map()
  function tree(dir) {
    if (trees.has(dir)) return trees.get(dir)
    const entries = []
    function visit(file) {
      const s = stat(file)
      entries.push([path.relative(p.root, file), stamp(s)])
      if (s?.isDirectory()) {
        for (const name of fs.readdirSync(file).sort()) visit(path.join(file, name))
      }
    }
    visit(dir)
    const token = hash(JSON.stringify(entries))
    trees.set(dir, token)
    return token
  }
  return (c) => {
    const app = p.cfg.channels[c]
    const root = app.project || (channels[c].format !== 'h5' && p.cfg.canvasRoot)
    return hash(
      JSON.stringify([
        p.cfg,
        current(db, c),
        calendar(db, c),
        tree(root ? local(p.root, root) : p.src),
        tree(local(p.root, 'listing.json')),
        tree(local(p.root, 'listing')),
        tree(local(p.root, 'assets')),
        ...[app.cover, app.icon].filter(Boolean).map((name) => tree(local(p.root, name))),
      ]),
    )
  }
}

function base(p, channel) {
  return {
    channel,
    version: p.cfg.version,
    sha256: null,
    bytes: 0,
    source: 'none',
    plan: 'unchecked',
    issues: [],
    ads: false,
    sandbox: false,
    online: 'unknown',
    listing: fs.existsSync(path.join(p.root, 'listing.json')) ? 'unchecked' : 'missing',
    shipped: false,
    verified: false,
  }
}

function status(p, db, targets, key = fingerprints(p, db)) {
  const snapshots = report(p)
  const cached = exists(db, 'hub_release')
    ? db.prepare('SELECT body FROM hub_release WHERE channel=? AND version=?')
    : null
  const assignments = exists(db, 'hub_assignments')
    ? db.prepare('SELECT * FROM hub_assignments WHERE channel=? ORDER BY seq DESC LIMIT 1')
    : null
  const closed = exists(db, 'hub_delivered')
    ? db.prepare('SELECT at,reference FROM hub_delivered WHERE assignment=?')
    : null
  return targets.map((c) => {
    const row = base(p, c)
    try {
      const assigned = assignments?.get(c)
      if (assigned) {
        const { owner, due, note } = assigned
        row.assignment = { owner, due, note, stale: true }
        const done = closed?.get(assigned.seq)
        if (done) row.assignment.done = done
      }
      const snap = snapshots?.find((s) => s?.channel === c)
      const issues = []
      if (!snapshots) issues.push('当前版本的交付报告无法核验')
      if (snap) {
        row.shipped = true
        if (validSha(snap.sha256)) row.snapshotSha256 = snap.sha256
        try {
          verifyFile(p, c, snap.sha256, 'snapshot', snap.bytes)
          row.verified = true
        } catch {
          issues.push('交付快照 ZIP 缺失或与报告不符')
        }
      }
      const saved = cached?.get(c, p.cfg.version)
      if (saved) {
        const { fingerprint, item } = JSON.parse(saved.body)
        if (item.channel === c && item.version === p.cfg.version && fingerprint === key(c)) {
          if (item.sha256) {
            verifyFile(p, c, item.sha256, 'workspace', item.bytes)
            row.source = 'workspace'
            row.sha256 = item.sha256
            row.bytes = item.bytes
            row.ads = !!item.ads
          }
          row.plan = item.plan
          row.listing = item.listing || row.listing
          row.issues = item.issues
          if (item.error) row.error = item.error
        } else issues.push('工作区已变化，请重新生成本地计划')
      } else if (row.verified) {
        Object.assign(row, {
          source: 'snapshot',
          sha256: snap.sha256,
          bytes: snap.bytes,
          ads: !!snap.ads,
          plan: snap.plan?.status || 'unchecked',
          listing: snap.listing?.status || 'unchecked',
          issues: [...(snap.plan?.issues || []), ...(snap.listing?.issues || [])],
        })
      }
      if (row.verified && row.sha256 === snap.sha256 && snap.check?.sha256 === row.sha256) {
        row.check = { status: snap.check.status, level: snap.check.level }
      }
      if (row.source === 'snapshot' && snap?.ops) {
        const now = effective(db, c)
        row.opsDrift =
          now.announcement !== snap.ops.announcement ||
          now.multiplier !== snap.ops.multiplier ||
          !!now.ads !== row.ads
        row.scheduleReview = calendar(db, c, true).length > 0
        if (row.scheduleReview) issues.push('旧快照没有排期摘要，请核对当前排期，必要时重建静态包')
        if (row.opsDrift) issues.push('运营配置与交付快照不同，静态包需重建')
      }
      if (row.sha256) {
        const receipt = db
          .prepare(
            "SELECT 1 FROM uploads WHERE mode='sandbox' AND status='simulated' AND channel=? AND json_valid(body) AND json_extract(body,'$.sha256')=? AND json_extract(body,'$.version')=?",
          )
          .get(c, row.sha256, row.version)
        if (
          receipt ||
          (row.verified && snap.sandbox?.status === 'simulated' && snap.sandbox.sha256 === row.sha256)
        ) {
          try {
            verifyFile(p, c, row.sha256, 'sandbox', row.bytes)
            row.sandbox = true
          } catch {
            issues.push('本机收包副本缺失或摘要不一致')
          }
        }
      }
      if (row.listing === 'missing') issues.push('缺少 listing.json，请准备上架资料')
      const missing = requirements(p, c)
      if (missing.length && row.plan === 'planned') row.plan = 'blocked'
      row.issues = unique([...row.issues, ...issues, ...missing])
      if (assigned && !row.error && row.sha256) {
        row.assignment.stale =
          assigned.version !== row.version ||
          assigned.sha256 !== row.sha256 ||
          assigned.fingerprint !== key(c)
      }
      return row
    } catch (e) {
      return { ...row, plan: 'failed', error: e.message, issues: [...row.issues, e.message] }
    }
  })
}

export function releaseStatus(p, db) {
  return status(p, db, p.targets)
}

function validateTargets(p, targets) {
  assert(
    Array.isArray(targets) &&
      targets.length &&
      new Set(targets).size === targets.length &&
      [...targets].every((c) => p.targets.includes(c)),
    '请明确选择已配置的渠道，不能重复',
  )
}

export function handoff(p, db, input) {
  assert(
    input?.kind === 'handoff' &&
      Object.keys(input).every((k) => ['kind', 'channels', 'owner', 'due', 'note', 'commit'].includes(k)),
    '交接安排参数无效',
  )
  const { kind, channels: targets, due, commit = false } = input
  validateTargets(p, targets)
  assert(typeof commit === 'boolean', '确认参数无效')
  assert(validDay(due), '计划交接日需为有效的 YYYY-MM-DD 日期')
  const plain = (s, max) =>
    typeof s === 'string' && !/[\u0000-\u001f\u007f]/u.test(s) && [...s.trim()].length <= max
  assert(plain(input.owner, 48) && input.owner.trim(), '请填写 1 至 48 字的负责人')
  assert(plain(input.note, 300), '备注最多 300 字，请使用单行文本')
  const owner = input.owner.trim(),
    note = input.note.trim()
  function run() {
    const key = fingerprints(p, db)
    const items = status(p, db, targets, key).map(({ channel, version, sha256, error }) => {
      assert(validSha(sha256) && !error, channel + ' 缺少可核验的本地包，请先生成发行计划')
      return { channel, version, sha256, owner, due, note }
    })
    if (commit) {
      db.exec('SAVEPOINT hub_handoff')
      try {
        db.exec(`CREATE TABLE IF NOT EXISTS hub_assignments (
          seq INTEGER PRIMARY KEY, channel TEXT, version TEXT, sha256 TEXT,
          fingerprint TEXT, at TEXT, owner TEXT, due TEXT, note TEXT)`)
        const insert = db.prepare(`INSERT INTO hub_assignments
          (channel,version,sha256,fingerprint,at,owner,due,note) VALUES(?,?,?,?,?,?,?,?)`)
        const at = new Date().toISOString()
        for (const { channel, version, sha256 } of items)
          insert.run(channel, version, sha256, key(channel), at, owner, due, note)
        db.exec('RELEASE hub_handoff')
      } catch (e) {
        db.exec('ROLLBACK TO hub_handoff; RELEASE hub_handoff')
        throw e
      }
    }
    return { kind, items }
  }
  return commit ? tx(db, run) : run()
}

export function markDelivered(p, db, input) {
  const { kind, channels, reference, commit = false } = input
  validateTargets(p, channels)
  assert(kind === 'delivered' && typeof commit === 'boolean', '操作参数无效')
  assert(
    typeof reference === 'string' &&
      reference.trim() &&
      [...reference.trim()].length <= 100 &&
      !/[\u0000-\u001f\u007f]/.test(reference),
    '请填写 1 至 100 字的本地交接记录',
  )
  return tx(db, () => {
    const rows = status(p, db, channels)
    const items = rows.map(({ channel, version, sha256, assignment }) => {
      assert(
        assignment && !assignment.stale && !assignment.done,
        '仅可回填当前版本已指派、未完成且无需重核的任务',
      )
      const { seq } = db
        .prepare('SELECT seq FROM hub_assignments WHERE channel=? ORDER BY seq DESC LIMIT 1')
        .get(channel)
      return {
        channel,
        version,
        sha256,
        owner: assignment.owner,
        due: assignment.due,
        note: reference.trim(),
        seq,
      }
    })
    if (commit) {
      db.exec(
        'CREATE TABLE IF NOT EXISTS hub_delivered (assignment INTEGER PRIMARY KEY, at TEXT, reference TEXT)',
      )
      const put = db.prepare('INSERT INTO hub_delivered VALUES(?,?,?)'),
        at = new Date().toISOString()
      for (const i of items) put.run(i.seq, at, i.note)
    }
    return { kind, items }
  })
}
export function handoffHistory(p, db) {
  if (!exists(db, 'hub_assignments')) return []
  const closed = exists(db, 'hub_delivered')
    ? db.prepare('SELECT at,reference FROM hub_delivered WHERE assignment=?')
    : null
  return db
    .prepare(
      'SELECT seq,at,channel,version,sha256,owner,due,note FROM hub_assignments ORDER BY seq DESC LIMIT 200',
    )
    .all()
    .filter((h) => p.all.includes(h.channel))
    .map(({ seq, ...h }) => ({ ...h, done: closed?.get(seq) }))
}
export function historicalZip(p, db, channel, sha, version) {
  validateTargets(p, [channel])
  assert(validSha(sha) && ver(version), '版本或摘要无效')
  const r = releaseHistory(p, db).find(
    (h) => h.channel === channel && h.version === version && h.sha256 === sha && h.sandbox,
  )
  assert(r?.bytes, '找不到可核验的历史收包记录')
  return verifyFile(p, channel, sha, 'sandbox', r.bytes, true)
}

export function releaseZip(p, db, channel, sha256) {
  assert(p.targets.includes(channel) && validSha(sha256), '渠道或包摘要无效')
  const [row] = status(p, db, [channel])
  assert(row.sha256 === sha256 && !row.error, '本地包已变化，请刷新后重试')
  return verifyFile(p, channel, sha256, row.source, row.bytes, true)
}

// A receipt describes a local simulation. It cannot establish plan readiness
// or publication. A reused receipt keeps its original event in the timeline.
export function releaseHistory(p, db) {
  const marks = p.targets.map(() => '?').join(',')
  const logged = exists(db, 'hub_release_events')
  const rows = logged
    ? db
        .prepare(
          `SELECT channel,version,sha256,at,kind,plan,sandbox,bytes
    FROM hub_release_events WHERE channel IN (${marks}) ORDER BY at DESC,seq DESC LIMIT 200`,
        )
        .all(...p.targets)
        .map((r) => ({ ...r, sandbox: !!r.sandbox }))
    : []
  const old = db.prepare(`SELECT channel,at,status,body FROM uploads AS u
    WHERE mode='sandbox' AND status IN ('simulated','failed') AND channel IN (${marks})
    AND json_valid(body) ${
      logged
        ? `AND NOT EXISTS (SELECT 1 FROM hub_release_events e
      WHERE e.receipt=u.k AND e.channel=u.channel AND e.receipt_at=u.at)`
        : ''
    }
    ORDER BY at DESC,rowid DESC LIMIT 200`)
  for (const { channel, at, status, body } of old.iterate(...p.targets)) {
    const { version, sha256, bytes } = JSON.parse(body) || {}
    if (!ver(version) || !validSha(sha256) || !Number.isFinite(Date.parse(at))) continue
    let size = Number.isSafeInteger(bytes) && bytes > 0 ? bytes : 0
    if (!size) {
      try {
        const s = stat(zipFile(p, channel, sha256, 'sandbox'))
        if (s?.isFile() && s.nlink === 1n && s.size <= 256n * 1024n ** 2n) size = Number(s.size)
      } catch {
        /* A missing or unsafe copy does not erase an old receipt. */
      }
    }
    rows.push({
      channel,
      version,
      sha256,
      at,
      kind: 'sandbox',
      plan: 'unchecked',
      sandbox: status === 'simulated',
      bytes: size,
    })
  }
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 200)
}

async function prepare(p, db, c, kind, event) {
  const q = { ...p, targets: [c] }
  const item = { channel: c, version: p.cfg.version, issues: [] }
  try {
    // Never forward request options. Only the loopback receiver can be selected.
    const [plan] = (await batch(q, db, 'publish', { execute: false, sandbox: false })).results
    assert(!plan.error, plan.error)
    // The exclusive-web guard may omit build metadata even after a successful build.
    const info = plan.sha256 ? plan : build(q, db, c).info
    Object.assign(item, {
      sha256: info.sha256,
      bytes: info.bytes,
      ads: !!info.ads,
      plan: plan.status,
      issues: plan.issues || [],
    })
    if (fs.existsSync(path.join(p.root, 'listing.json'))) {
      try {
        const [review] = listing(q, db, 'check').items
        item.listing = review.status
        item.issues.push(...review.issues)
        assert(!review.package || review.package.sha256 === info.sha256, '资料引用的包与构建不一致')
      } catch (e) {
        item.listing = 'failed'
        item.issues.push(e.message)
      }
    }
    if (kind === 'sandbox') {
      state(p, 'sandbox/' + c)
      const [receipt] = (await batch(q, db, 'publish', { execute: false, sandbox: true })).results
      if (receipt.key && !receipt.reused) {
        event.receipt = receipt.key
        event.at = db
          .prepare("SELECT at FROM uploads WHERE mode='sandbox' AND channel=? AND k=?")
          .get(c, receipt.key)?.at
      }
      assert(
        receipt.status === 'simulated' && receipt.sha256 === info.sha256,
        receipt.error || '本机收包与构建摘要不一致',
      )
      verifyFile(p, c, info.sha256, 'sandbox', info.bytes)
    }
  } catch (e) {
    item.error = e.message
    item.plan ||= 'failed'
    item.issues.push(e.message)
  }
  return item
}

export async function releaseAction(p, db, input) {
  assert(
    input &&
      ['plan', 'sandbox'].includes(input.kind) &&
      Object.keys(input).every((k) => ['kind', 'channels'].includes(k)),
    '仅允许本地计划或本机模拟收包',
  )
  const { kind, channels: targets } = input
  validateTargets(p, targets)
  db.exec(
    'CREATE TABLE IF NOT EXISTS hub_release(channel TEXT,version TEXT,body TEXT,PRIMARY KEY(channel,version))',
  )
  db.exec(`CREATE TABLE IF NOT EXISTS hub_release_events (
    seq INTEGER PRIMARY KEY, channel TEXT, version TEXT, sha256 TEXT, at TEXT,
    kind TEXT, plan TEXT, sandbox INTEGER, bytes INTEGER, receipt TEXT, receipt_at TEXT);
    CREATE INDEX IF NOT EXISTS hub_receipt ON hub_release_events(receipt,channel,receipt_at)`)
  const append = db.prepare(`INSERT INTO hub_release_events
    (channel,version,sha256,at,kind,plan,sandbox,bytes,receipt,receipt_at) VALUES(?,?,?,?,?,?,?,?,?,?)`)
  const save = db.prepare('INSERT OR REPLACE INTO hub_release VALUES(?,?,?)')
  const key = fingerprints(p, db)
  for (const c of targets) {
    const event = {}
    let item, fingerprint
    try {
      fingerprint = key(c)
      item = await prepare(p, db, c, kind, event)
    } catch (e) {
      item = { channel: c, version: p.cfg.version, plan: 'failed', error: e.message, issues: [e.message] }
    }
    tx(db, () => {
      save.run(c, p.cfg.version, JSON.stringify({ item, fingerprint }))
      append.run(
        c,
        item.version,
        item.sha256 || null,
        new Date().toISOString(),
        kind,
        item.plan,
        Number(kind === 'sandbox' && !item.error),
        item.bytes || 0,
        event.receipt || null,
        event.at || null,
      )
    })
  }
  const items = status(p, db, targets)
  const ok = items.every(
    (r) => !r.error && (kind === 'sandbox' ? r.sandbox : ['planned', 'handoff'].includes(r.plan)),
  )
  return { ok, items }
}
