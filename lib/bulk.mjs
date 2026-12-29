import { assert } from './core.mjs'
import { tx, current, operate, schedule } from './store.mjs'

export function multiOps(p, db, x, y, opts) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS batch_ops (id INTEGER PRIMARY KEY,kind TEXT,body TEXT,undone INTEGER DEFAULT 0)',
  )
  return tx(db, () => {
    if (x === 'undo') {
      assert(!opts.to && /^\d+$/.test(y), '请提供完整的批次编号，不能指定部分渠道')
      const row = db.prepare('SELECT * FROM batch_ops WHERE id=? AND undone=0').get(+y)
      assert(row, '批次不存在或已撤销')
      const items = JSON.parse(row.body).map(({ channel, rev, prev, id }) => {
        assert(p.all.includes(channel), '项目已移除此渠道 ' + channel)
        if (row.kind === 'schedule') {
          assert(
            db
              .prepare('UPDATE campaigns SET disabled=1 WHERE channel=? AND id=? AND disabled=0')
              .run(channel, id).changes,
            '排期已变动，整批保持原样',
          )
          return { channel, cancelled: id }
        }
        assert(current(db, channel).rev === rev, '后续修订冲突 ' + channel + '，整批保持原样')
        return operate(db, channel, {}, prev, p.cfg)
      })
      db.prepare('UPDATE batch_ops SET undone=1 WHERE id=?').run(+y)
      return { undone: +y, items }
    }
    assert(!y && opts.to, '不能同时传单渠道和 --to')
    const patch = {}
    if (opts.ads !== undefined) {
      assert(x === 'set' && ['on', 'off'].includes(opts.ads), '广告开关仅支持 set，值为 on/off')
      patch.ads = opts.ads === 'on'
    }
    if (opts.announcement !== undefined) patch.announcement = opts.announcement
    if (opts.multiplier !== undefined) patch.multiplier = +opts.multiplier
    assert(Object.keys(patch).length, '请指定运营字段')
    const items = p.targets.map((channel) => {
      if (x === 'schedule') return schedule(db, channel, opts)
      const prev = current(db, channel).rev
      return { prev, ...operate(db, channel, patch, undefined, p.cfg) }
    })
    const { lastInsertRowid: id } = db
      .prepare('INSERT INTO batch_ops(kind,body) VALUES(?,?)')
      .run(x, JSON.stringify(items))
    return {
      id,
      action: x,
      items,
      undo: 'lightfold ops undo ' + id,
      effect: '项目本地配置。静态包需重建。广告开关不代表平台已开通，请执行 doctor 核验。',
    }
  })
}
