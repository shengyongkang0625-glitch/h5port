import fs from 'node:fs'
import path from 'node:path'
import { assert, day, project, validDay } from './core.mjs'
import { open } from './store.mjs'
import { moneyImport } from './hub-money.mjs'
import { reviewAction } from './hub-connect.mjs'

const header = 'source,game,channel,type,id,billId,day,start,end,currency,amountFen,feeFen'
const columns = (s) => s.split(',').map((x) => x.trim().replace(/^"([^"]*)"$/, '$1'))
function readFiles(folder, end, source, roots) {
  const base = fs.realpathSync(folder)
  const dir = path.join(base, end)
  const st = fs.lstatSync(dir, { throwIfNoEntry: false })
  if (!st) return { missing: true, files: 0, groups: new Map() }
  assert(st.isDirectory(), '按统计日设置普通目录 YYYY-MM-DD，不支持符号链接')
  const files = fs
    .readdirSync(dir)
    .filter((f) => !f.startsWith('.') && /\.(csv|json)$/i.test(f))
    .sort()
  assert(files.length <= 64, '每日最多支持 64 份输入')
  let bytes = 0
  const groups = new Map()
  const take = (game, origin, date) => {
    assert(origin === source && roots.has(game), '输入游戏或分区不匹配')
    assert(validDay(date) && date <= end, '有晚于值班统计日的记录，请按到达日期归档')
    if (!groups.has(game)) groups.set(game, { daily: [], review: [], settlement: [] })
    return groups.get(game)
  }
  for (const f of files) {
    const file = path.join(dir, f),
      stat = fs.lstatSync(file)
    bytes += stat.size
    assert(
      stat.isFile() && stat.size <= 8 * 1024 ** 2 && bytes <= 24 * 1024 ** 2,
      '输入需为普通文件，单文件至多 8 MiB，合计至多 24 MiB',
    )
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    if (/\.csv$/i.test(f)) {
      const [h, ...lines] = raw.split(/\r?\n/).filter((s) => s.trim())
      assert(h && columns(h).join(',') === header && lines.length, '请核对账单 CSV 表头和记录')
      for (const line of lines) {
        const cells = columns(line)
        assert(cells.length === 12, '请核对账单 CSV 列数')
        take(cells[1], cells[0], cells[6]).settlement.push(line)
      }
    } else {
      let rows
      try {
        rows = JSON.parse(raw)
      } catch {
        throw Error('请核对值班输入 JSON 格式')
      }
      if (!Array.isArray(rows)) rows = [rows]
      assert(rows.length, '输入文件为空')
      for (const r of rows) {
        assert(r && typeof r === 'object' && !Array.isArray(r), '请使用 Lightfold 标准日报或发行回执')
        const review = Object.hasOwn(r, 'status')
        if (review) assert(typeof r.at === 'string' && Number.isFinite(Date.parse(r.at)), '回执时间无效')
        const g = take(r.game, r.source, review ? day(Date.parse(r.at)) : r.day)
        g[review ? 'review' : 'daily'].push(r)
      }
    }
  }
  return { files: files.length, missing: !files.length, groups }
}

// Validate under one lock per project. Daily reports are additive only. A correction
// to a known figure must use the explicit preview/approval flow, even after row 50.
export function loadInbox(roots, { inbox, source, end }) {
  const { groups, files, missing } = readFiles(inbox, end, source, roots)
  const counts = { files, missing, daily: 0, review: 0, settlement: 0, duplicates: 0 }
  if (!groups.size) return counts
  const opened = [],
    receipts = new Map()
  try {
    for (const [id, root] of [...roots].sort(([a], [b]) => a.localeCompare(b))) {
      const p = project(root)
      assert(p.cfg.id === id, '工程已改变，请重新检查')
      const db = open(p)
      opened.push({ id, p, db })
      db.exec('BEGIN IMMEDIATE')
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='settlement'").get()) {
        for (const row of db
          .prepare("SELECT id,channel FROM settlement WHERE source=? AND type='receipt'")
          .iterate(source)) {
          const target = id + '/' + row.channel
          if (receipts.has(row.id) && receipts.get(row.id) !== target) receipts.set(row.id, null)
          else receipts.set(row.id, target)
        }
      }
    }
    for (const { id, p, db } of opened) {
      const group = groups.get(id)
      if (!group) continue
      for (const line of group.settlement) {
        const [, , channel, type, ref] = columns(line)
        if (type !== 'receipt') continue
        const target = id + '/' + channel
        assert(!receipts.has(ref) || receipts.get(ref) === target, '跨游戏或渠道发现同一流水编号，请复核归属')
        receipts.set(ref, target)
      }
      const find = db.prepare('SELECT body FROM daily WHERE source=? AND day=? AND channel=? AND version=?')
      for (const row of group.daily) {
        const old = find.get(source, row.day, row.channel, row.version)
        if (!old) continue
        for (const [k, v] of Object.entries(JSON.parse(old.body)))
          assert(
            !Object.hasOwn(row, k) || v == null || row[k] === v,
            '日报与已有数值冲突。请先通过 hub intake 核对修订',
          )
      }
      group.review.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      for (const [kind, rows] of Object.entries(group)) {
        if (!rows.length) continue
        const data = kind === 'settlement' ? [header, ...rows].join('\n') : rows
        const fn = kind === 'review' ? reviewAction : moneyImport
        const r = fn(p, db, { source, kind, data, commit: true })
        counts[kind] += rows.length - r.duplicates
        counts.duplicates += r.duplicates
      }
    }
    for (const { db } of opened) db.exec('COMMIT')
    return counts
  } finally {
    for (const { db } of opened) {
      if (db.isTransaction) db.exec('ROLLBACK')
      db.close()
    }
  }
}
