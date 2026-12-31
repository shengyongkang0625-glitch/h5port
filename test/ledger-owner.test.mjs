import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { hash, project } from '../lib/core.mjs'
import { dataCommand } from '../lib/data.mjs'
import { open } from '../lib/store.mjs'

function fixture(t, channel, source) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-owner-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const game = 'demo'
  const end = '2025-03-02'
  const bind = (app) => fs.writeFileSync(path.join(root, 'lightfold.json'), JSON.stringify({
    id: game, name: 'Test', version: '1.0.0', source: 'index.html', orientation: 'portrait',
    channels: { [channel]: app },
  }))
  const save = (day) => {
    const file = path.join(root, 'rows.json')
    const rows = [{ day, channel, version: 'unknown', visits: 30 }]
    fs.writeFileSync(file, JSON.stringify({ game, source, rows }))
    return dataCommand(['import', file], { root, source })
  }
  return { root, end, bind, save, read: () => dataCommand([], { root, source, end, to: channel }) }
}

for (const [channel, key, source] of [['leyuan', 'gameCode', 'live'], ['douyin', 'taskId', 'preview']]) {
  test(channel + ' refuses reads and imports after rebinding the work', async (t) => {
    const { end, bind, save, read } = fixture(t, channel, source)
    bind({ [key]: 'first', appId: 'shared' })
    await save(end)
    bind({ [key]: 'second', appId: 'shared' })
    await assert.rejects(read(), /账本归属/)
    await assert.rejects(save('2025-03-01'), /账本归属/)
    bind({ [key]: 'first', appId: 'shared', id: 'other' })
    await assert.rejects(read(), /账本归属/)
    bind({ [key]: 'first', appId: 'shared' })
    assert.equal((await read()).totals.visits, 30)
  })
}

test('a legacy project-only owner cannot prove the 233 game even if its code equals the project ID', async (t) => {
  const { root, end, bind, save, read } = fixture(t, 'leyuan', 'live')
  bind({ gameCode: 'demo' })
  await save(end)
  const db = open(project(root))
  try {
    db.prepare('UPDATE data_owners SET scope=?').run(hash(JSON.stringify(['demo', 'leyuan', null, 'demo'])))
  } finally {
    db.close()
  }
  await assert.rejects(read(), /账本归属/)
  await assert.rejects(save('2025-03-01'), /账本归属/)
})

test('a channel without a recorded owner cannot claim historical rows on its next import', async (t) => {
  const { root, end, bind, save, read } = fixture(t, 'douyin', 'live')
  bind({ taskId: 'first' })
  await save(end)
  const db = open(project(root))
  try {
    db.exec('DROP TABLE data_owners')
  } finally {
    db.close()
  }
  bind({ taskId: 'second' })
  await assert.rejects(read(), /旧账本归属不明/)
  await assert.rejects(save('2025-03-01'), /旧账本归属不明/)
})
