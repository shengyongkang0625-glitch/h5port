import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { dataCommand } from '../lib/data.mjs'

const end = '2025-03-02'
const read = { online: true, days: 2, end }
const wx = 'wx1234567890abcdef'
const service = { executable: () => 'fixture', dymgReady: () => true }
function setup(t, channels) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-data-'))
  const root = path.join(dir, 'game')
  fs.mkdirSync(root)
  const config = { id: 'demo', name: 'Test', source: 'web', version: '1.0.0', orientation: 'portrait', channels }
  fs.writeFileSync(path.join(root, 'lightfold.json'), JSON.stringify(config))
  const saved = process.env.LIGHTFOLD_REPORT_KEYS
  delete process.env.LIGHTFOLD_REPORT_KEYS
  t.after(() => {
    if (saved === undefined) delete process.env.LIGHTFOLD_REPORT_KEYS
    else process.env.LIGHTFOLD_REPORT_KEYS = saved
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return root
}

test('TapTap device and extended metrics use the selected dates without updating the ledger', async (t) => {
  const root = setup(t, { taptap: { devId: '1', appId: '2' } })
  const calls = []
  const result = await dataCommand([], { root, ...read }, {
    ...service,
    native: (p, c, action) => ({
      versions: { list: [] }, ad: { app_id: '2' }, switch: { enabled: false },
      stats: { metric: 'mini_device', series: [{ timestamp: end, values: { active_device_num: 4 } }] },
    }[action] || { total: 0 }),
    run: (tool, args) => {
      const req = JSON.parse(args[args.indexOf('--data') + 1])
      calls.push(req)
      const series = req.metric === 'pv' ? [{ timestamp: end, values: { pv_from_total: 12 } }] : []
      return { ok: true, data: { status: 'completed', result: { metric: req.metric, series } } }
    },
  })
  assert.equal(result.ok, true)
  const find = (key) => result.items[0].reads.find((r) => r.key === key)
  assert.equal(find('device').value.rows[0].users, 4)
  assert.equal(find('store').value.rows[0].storePv, 12)
  assert.equal(find('iap').status, 'empty')
  assert.equal(calls.length, 9)
  assert(calls.every((x) => x.start_date === '2025-03-01' && x.end_date === end))
  assert(!fs.existsSync(path.join(root, '.lightfold')))
})

test('WeChat checks retention bases and discards the batch on conflicting ownership', async (t) => {
  const root = setup(t, { wechat: { appId: wx, reportTool: 'wxstats' } })
  process.env.LIGHTFOLD_REPORT_KEYS = path.join(root, '..', 'keys.json')
  fs.writeFileSync(process.env.LIGHTFOLD_REPORT_KEYS, JSON.stringify([
    { game: 'demo', appId: wx, channel: 'wechat', token: 'test-secret' },
  ]), { mode: 0o600 })
  const inspect = (base, appid = wx) => dataCommand([], { ...read, root }, {
    fetch: (url, opts) => {
      const { begin_date: ref_date } = JSON.parse(opts.body)
      return Response.json(url.includes('visittrend')
        ? { list: [{ ref_date, visit_uv: 4, visit_pv: 7, session_cnt: 5, visit_uv_new: 2 }] }
        : { appid, ref_date, visit_uv_new: [{ key: 0, value: base }, { key: 1, value: 1 }] })
    },
  })
  const data = await inspect(2)
  assert.equal(data.items[0].reads[1].value.rows[0].d1, 50)
  assert(!JSON.stringify(data).includes('test-secret'))
  assert.equal((await inspect(3)).items[0].reads[1].failure.code, 'WX_BASE')
  const bad = (await inspect(2, 'wx0000000000000000')).items[0]
  assert.equal(bad.failure.code, 'WX_APP_MISMATCH')
  assert.deepEqual(bad.reads, [])
})

test('Douyin analytics, Toy ownership, 233 and task status use distinct adapters', async (t) => {
  const root = setup(t, {
    toutiao: { appId: 'tt12345678' }, bilibili: { toyId: '8' },
    leyuan: { gameCode: 'g1' }, douyin: { taskId: 't1' },
  })
  const result = await dataCommand([], { root, ...read }, {
    ...service,
    miniStats: (root, app, action) => [{ day: end, ...(action === 'ads' ? { revenueFen: 0 } : { users: 3 }) }],
    toy: { runner: (tool, [action]) => ({
      whoami: { uid: 1 }, mylist: { list: [{ id: 8 }] }, stats: { id: 8, items: [{ date: end, pv: 5, uv: 4 }] },
    })[action] },
    list233: () => ({ dataList: [{ code: 'g1', gameMarks: [1024], version: '1.0' }] }),
    native: () => ({ task: 't1', stage: 'test' }),
  })
  assert.equal(result.ok, true)
  const [dy, toy, game, task] = result.items.map((r) => r.reads.map((v) => v.value))
  assert.equal(dy[0].rows[0].revenueFen, 0)
  assert.equal(dy[1].rows[0].users, 3)
  assert.equal(toy[0].proof, 'owner')
  assert.equal(game[0].version, '1.0')
  assert.equal(task[0].stage, 'test')
})

test('Ad queries require explicit online scope and a matching unit', async (t) => {
  const root = setup(t, { wechat: { appId: wx, adUnitId: 'unit1' } })
  const opts = { root, to: 'wechat' }
  await assert.rejects(dataCommand(['placements'], opts), /--online/)
  const result = await dataCommand(['placements'], { ...opts, online: true }, {
    token: () => 'fixture', wx: () => ({ appId: wx, matched: false }),
  })
  assert.equal(result.items[0].ready, false)
  assert.equal(result.items[0].code, 'UNIT_UNCONFIRMED')
})

test('JSON import isolates sources, handles retries and rolls back a conflicting batch', async (t) => {
  const root = setup(t, { taptap: { devId: '1', appId: '2' } })
  const row = { day: end, channel: 'taptap', version: '1.0.0', users: 7 }
  const event = { channel: row.channel, version: row.version, at: end + 'T00:00:00Z',
    name: 'session_start', uid: 'device', sid: 'session', id: 'first' }
  const file = path.join(root, 'input.json')
  const load = (source, rows, events) => {
    fs.writeFileSync(file, JSON.stringify({ game: 'demo', source, rows, events }))
    return dataCommand(['import', file], { source, root })
  }
  const show = (source) => dataCommand([], { source, root, end })
  await load('preview', [row], [event])
  assert.equal((await show('preview')).rows[0].users, 7)
  assert.equal((await show('live')).rows.length, 0)
  await load('live', [row], [event])
  assert.equal((await load('live', [row], [event])).duplicates, 2)
  await assert.rejects(load('live', [{ ...row, visits: 9 }], [{ ...event, uid: 'other' }]), /冲突/)
  assert.equal((await show('live')).rows[0].visits, undefined)
  await assert.rejects(load('live', [{ ...row, users: 4 }], []), /冲突/)
})
