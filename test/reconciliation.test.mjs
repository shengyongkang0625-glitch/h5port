import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { open } from '../lib/store.mjs'
import { importData } from '../lib/data-import.mjs'
import { incomeProof } from '../lib/income-proof.mjs'
import { settle } from '../lib/settle.mjs'
import { reconcile } from '../lib/reconcile.mjs'

// Synthetic figures only. No network or platform evidence.
const channel = 'taptap'
const d = (n) => '2025-04-' + String(n).padStart(2, '0')
const row = (n, revenueFen, other = {}) =>
  ({ day: d(n), channel, version: 'unknown', impressions: 100, revenueFen, ...other })
const bill = (id, first, last, amountFen, feeFen = 0) => ({
  channel, currency: 'CNY', day: d(last), type: 'bill', id, start: d(first), end: d(last), amountFen, feeFen,
})
const receipt = (id, billId, n, amountFen) =>
  ({ channel, currency: 'CNY', type: 'receipt', id, billId, day: d(n), amountFen })
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-finance-'))
  const p = {
    root: dir, state: dir, targets: [channel], all: [channel],
    cfg: { id: 'fixture', channels: { [channel]: { devId: '12', appId: '34' } } },
  }
  const db = open(p)
  t.after(() => {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const save = (rows, settlements, source = 'live') => {
    const file = path.join(dir, 'reports.json')
    fs.writeFileSync(file, JSON.stringify({ game: p.cfg.id, source, rows, settlements }))
    return importData(p, db, { file, source })
  }
  const read = (days = 2, end = d(4)) => incomeProof(p, db, { days, end }).items[0].finance
  return { dir, p, db, save, read }
}

test('整单跨期及分批回款不混入窗口现金', (t) => {
  const { read, save } = fixture(t)
  const daily = [row(2, 500), row(3, 550, { settledFen: 70, otherFen: 30 }), row(4, 150)]
  const entries = [
    bill('private-prior', 1, 1, 60), receipt('private-early', 'private-prior', 3, 60),
    bill('private-bill', 2, 4, 1200, 200), receipt('private-a', 'private-bill', 4, 240),
    receipt('private-b', 'private-bill', 6, 760),
  ]
  assert.equal(save(daily, entries).settlements, 5)
  assert.equal(save(daily, entries).duplicates, 8)
  const f = read()
  assert.equal(f.estimateFen, 700)
  assert.equal(f.reportedSettledFen, 70)
  assert.equal(f.amountFen, 1200)
  assert.equal(f.feeFen, 200)
  assert.equal(f.expectedFen, 1000)
  assert.equal(f.paidFen, 1000)
  assert.equal(f.gapFen, 0)
  assert.equal(f.unmatched, 0)
  assert.equal(f.cashWindow.recordedFen, 300)
  assert.equal(f.cashWindow.earlier.length, 1)
  assert.equal(f.details[0].crossPeriod, true)
  assert.equal(f.details[0].dailyRevenueFen, 1200)
  assert.deepEqual(f.details[0].receipts, [{day:d(4), amountFen:240}, {day:d(6), amountFen:760}])
  assert.doesNotMatch(JSON.stringify(f), /private-|sourceKey|billId/)
})

test('零预估和零净应收与缺流水有区别，演练账本不提供收入证明', t => {
  const { p, db, save, read } = fixture(t)
  save([row(4, 200)], [bill('a', 4, 4, 200), receipt('R', 'a', 4, 200)], 'preview')
  const empty = read(1)
  assert.equal(empty.estimateFen, null)
  assert.equal(empty.paidFen, null)
  assert.equal(empty.recordedFen, null)
  assert.equal(empty.cashWindow.recordedFen, null)
  save([row(4, 0, {settledFen:0})], [bill('zero', 4, 4, 0)])
  const zero = read(1)
  assert.equal(zero.estimateFen, 0)
  assert.equal(zero.reportedSettledFen, 0)
  assert.equal(zero.paidFen, 0)
  assert.equal(zero.recordedFen, null)
  assert.equal(zero.unmatched, 0)
  assert.equal(zero.expectedFen, 0)
  const proof = incomeProof(p, db, { days: 1, end: d(4) })
  assert.equal(proof.ok, false)
  assert(proof.items[0].gaps.some((g) => g.code === 'NO_NET_PAYMENT'))
  const preview = incomeProof(p, db, { source: 'preview', days: 1, end: d(4) })
  assert.equal(preview.ok, false)
  assert.equal(preview.items[0].finance.paidFen, 200)
  save([row(3, 500)], [bill('a', 3, 3, 500)])
  const missing = read()
  assert.equal(missing.unmatched, 1)
  assert.equal(missing.paidFen, null)
  assert.equal(missing.gapFen, null)
  assert.equal(missing.shortFen, null)
  assert.equal(missing.unverifiedFen, 500)
  assert.deepEqual(missing.details[0].issues, ['MISSING_RECEIPT'])
})

test('逐笔少收、多收不能相抵。缺凭证不覆盖已录小计，重复和冲突不改变原账', t => {
  const { save, read } = fixture(t)
  save([row(2, 300), row(3, 400), row(4, 600)], [
    bill('a', 2, 2, 300), bill('b', 3, 3, 400), bill('c', 4, 4, 600),
    receipt('a-1', 'a', 2, 260), receipt('b-1', 'b', 3, 440),
  ])
  const part = read(3)
  assert.equal(part.recordedFen, 700)
  assert.equal(part.unverifiedFen, 600)
  assert.equal(part.paidFen, null)
  assert.equal(part.unmatched, 3)
  assert.throws(() => save([], [receipt('c-1', 'c', 4, 600), receipt('b-1', 'b', 3, 441)]), /冲突/)
  assert.throws(() => save([], [receipt('orphan', 'unknown', 4, 600)]), /找不到对应账单/)
  assert.deepEqual(read(3), part)
  const entry = receipt('c-1', 'c', 4, 600)
  assert.equal(save([], [entry, entry]).duplicates, 1)
  const full = read(3)
  assert.equal(full.gapFen, 0)
  assert.equal(full.shortFen, 40)
  assert.equal(full.overFen, 40)
  assert.equal(full.unmatched, 2)
  assert.deepEqual(full.details.map(b => b.issues), [['UNDERPAID'], ['OVERPAID'], []])
})

test('账单与日报不符、整期缺数、同日全版本和分版本混用均不可对平', t => {
  const { save, read, db } = fixture(t)
  save([row(3, 300), row(4, 300)], [
    bill('a', 2, 3, 500), receipt('r1', 'a', 3, 500),
    bill('b', 4, 4, 310), receipt('r2', 'b', 4, 310),
  ])
  const gap = read()
  assert.equal(gap.estimateFen, 600)
  assert.equal(gap.unmatched, 2)
  assert.equal(gap.details[0].dailyGapFen, null)
  assert.equal(gap.details[1].dailyGapFen, 10)
  assert.deepEqual(gap.details[1].issues, ['BILL_MISMATCH'])
  save([row(2, 200)], [])
  assert.equal(read().unmatched, 1)
  // Simulate an older corrupted database. New imports reject these rows.
  db.prepare('INSERT INTO daily VALUES(?,?,?,?,?)').run('live', d(3), channel, '2.0.0', '{"revenueFen":300,"impressions":100}')
  const mixed = read()
  assert.equal(mixed.estimateFen, null)
  assert.equal(mixed.details[0].dailyGapFen, null)
  assert.equal(mixed.unmatched, 2)
})

test('跨期账单必须包含广告展示的全部版本，往期回款单独可见，绑定改变拒绝查看旧账', t => {
  const { p, db, save, read } = fixture(t)
  save([row(2, 200, {version:'1.0.0'}), row(3, 300), row(4, 300)], [
    bill('older', 1, 1, 700), receipt('first', 'older', 4, 700),
    bill('a', 2, 4, 800), receipt('r1', 'a', 5, 800),
  ])
  db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?)')
    .run('live', d(2), channel, '2.0.0', 'ev', 'uid', 'sid', 'ad_show', 'attempt')
  const f = read()
  assert.equal(f.estimateFen, 600)
  assert.equal(f.details[0].dailyGapFen, null)
  assert.equal(f.unmatched, 1)
  assert.equal(f.cashWindow.recordedFen, 700)
  const later = read(1, d(5))
  assert.equal(later.bills, 0)
  assert.equal(later.paidFen, null)
  assert.equal(later.cashWindow.recordedFen, 800)
  assert.equal(later.cashWindow.earlier.length, 1)
  save([row(2, 0, {version:'2.0.0'})], [])
  assert.equal(read().unmatched, 0)
  p.cfg.channels.taptap.appId = '9100'
  assert.throws(() => read(), /归属/)
})

test('有重叠的旧账本停止计算整账合计，保持已记录的现金日期视图', t => {
  const { db, save, read } = fixture(t)
  save([row(3, 10), row(4, 90)], [bill('original', 3, 4, 100), receipt('r', 'original', 4, 100)])
  db.prepare('INSERT INTO settlement VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run('live', channel, 'bill', 'other', '', d(4), d(4), d(4), 90, 0)
  const f = read()
  for (const key of ['paidFen', 'amountFen', 'recordedFen', 'gapFen', 'expectedFen']) assert.equal(f[key], null)
  assert.equal(f.unmatched, 2)
  assert.equal(f.cashWindow.recordedFen, 100)
  for (const bill of f.details) assert.ok(bill.issues.includes('OVERLAP'))
})

test('CSV 与 JSON 共用去重和归属校验，错误导入整批回滚', async (t) => {
  const { p, db, dir, save, read } = fixture(t)
  const file = 'cash.csv'
  const opts = { source: 'live' }
  fs.writeFileSync(path.join(dir, file), [
    'source,game,channel,type,id,billId,day,start,end,currency,amountFen,feeFen',
    'live,fixture,taptap,bill,b,,2025-04-04,2025-04-04,2025-04-04,CNY,250,0',
  ].join('\n'))
  assert.equal(settle(p, db, 'import', file, opts).inserted, 1)
  assert.equal(save([], [bill('b', 4, 4, 250)]).duplicates, 1)
  assert.throws(() => save([row(4, 50)], [bill('invalid', 3, 4, 50)]), /重叠/)
  assert.equal(read(1).estimateFen, null)
  const audit = () => reconcile(p, db, { ...opts, days: 1, end: d(4) })
  assert.equal((await audit()).items[0].wholeBillTotals.paidFen, null)
  p.cfg.channels.taptap.appId = '99'
  assert.throws(() => settle(p, db, 'show', undefined, opts), /归属/)
  assert.throws(() => settle(p, db, 'import', file, opts), /归属/)
  await assert.rejects(audit(), /归属/)
  p.cfg.channels.taptap.appId = '34'
  p.cfg.id = 'other'
  assert.throws(() => read(), /归属/)
  await assert.rejects(audit(), /归属/)
})

test('同一笔到账不可重复登记在不同渠道，预览和正式数据分开去重', t => {
  const { p, save } = fixture(t)
  p.cfg.channels.wechat = { appId: 'wx1234567890abcdef' }
  p.targets.push('wechat')
  const cash = [bill('a', 4, 4, 250), receipt('payment', 'a', 4, 250)]
  save([], cash)
  const other = cash.map((r) => ({ ...r, channel: 'wechat' }))
  assert.throws(() => save([], other), /其他渠道/)
  assert.equal(save([], other, 'preview').settlements, 2)
})
