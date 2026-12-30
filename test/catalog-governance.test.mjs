import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../lib/api.mjs'

test('stage partitions all source entries and never grants permission to execute', async () => {
  const all = await catalog()
  assert.equal(all.providers.length, 20)
  assert.equal(all.total, 876)
  assert.deepEqual(all.summary.stages, { index: 281, schema: 122, callable: 473 })
  assert.deepEqual(all.summary.statuses, {
    READ_ALLOWED: 280, PREFLIGHT_ALLOWED: 9, EXECUTE_REQUIRED: 184,
    RESTRICTED: 86, WRITE_DISABLED: 263, UNSUPPORTED_METHOD: 54,
  })
  const names = new Set()
  for (const stage of ['index', 'schema', 'callable']) {
    const result = await catalog('', { stage })
    assert.equal(result.total, all.summary.stages[stage])
    assert.equal(result.total, result.providers.reduce((n, p) => n + p.matched, 0))
    for (const item of result.items) {
      assert.ok(item.discovered && !names.has(item.name))
      names.add(item.name)
      assert.equal(item.stage, stage)
      assert.equal(item.callable, stage === 'callable')
      assert.equal(item.transportSupported, item.callable)
      assert.equal(item.schemaComplete, stage !== 'index')
      assert.ok(['offline', 'documented'].includes(item.verification))
      assert.ok(item.authorization)
      if (stage !== 'callable') assert.equal(item.contractSha256, undefined)
    }
  }
  assert.deepEqual(names, new Set(all.items.map((item) => item.name)))
  const explicit = await catalog('', { status: 'EXECUTE_REQUIRED' })
  assert.equal(explicit.total, 184)
  assert.equal(explicit.items.filter((m) => m.cliDispatch).length, 182)
  assert.equal(explicit.items.filter((m) => m.hostDispatch).length, 21)
  assert.ok(explicit.items.every((m) => m.requiresExecute))
  assert.equal((await catalog('', { stage: 'index', callable: true })).total, 0)
})

test('0.37 release filter finds only the reviewed projected reads and preserves contracts', async () => {
  const add = await catalog('', { added: '0.37', risk: 'read', status: 'READ_ALLOWED' })
  assert.equal(add.total, 26)
  assert.deepEqual(add.providers.map(({ prefix, matched, matchedSummary }) =>
    [prefix, matched, matchedSummary.statuses.READ_ALLOWED]), [
    ['taptap', 11, 11], ['bilibili.toy', 4, 4], ['douyin.bridge', 2, 2], ['poki.cli', 9, 9],
  ])
  for (const item of add.items) {
    const detail = await catalog(item.name)
    for (const key of ['authorization', 'stage', 'schemaComplete', 'contractSha256', 'verification', 'added'])
      assert.equal(item[key], detail[key], item.name)
    assert.equal(detail.outputCoverage, 'projected')
    assert.equal(detail.effect, 'read')
    assert.equal(detail.authorization, detail.auth.mode)
    assert.ok(!detail.requiresExecute && !detail.plannable)
  }
  assert.equal((await catalog('wechat', { installed: true, added: '0.37' })).total, 0)
  assert.equal((await catalog('toy.shared-storage', { added: '0.37' })).total, 2)
  for (const filter of [{ added: true }, { added: 'latest' }, { stage: 'execute' }, { status: '__proto__' }])
    await assert.rejects(catalog('', filter), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(catalog('toy.notify', { added: '0.37' }), { code: 'INVALID_ARGUMENT' })
})

test('write modes partition the catalog and every disabled binding has a queryable blocker', async () => {
  const all = await catalog('', { writes: true })
  assert.equal(all.total, 447)
  assert.deepEqual(all.summary.writeModes, { existing: 23, mapped: 161, 'plan-only': 1, blocked: 262 })
  const added = await catalog('', { added: '0.38' })
  assert.equal(added.total, 161)
  for (const item of added.items) {
    assert.equal(item.writeMode, 'mapped')
    assert.equal(item.status, 'EXECUTE_REQUIRED')
    assert.equal(item.risk, 'high-risk-write')
  }
  const seen = new Set()
  for (const [blocker, count] of Object.entries(all.summary.writeBlockers)) {
    const group = await catalog('', { blocker })
    assert.equal(group.total, count)
    for (const item of group.items) {
      assert.equal(item.blocker, blocker)
      assert.equal(item.status, 'WRITE_DISABLED')
      assert.ok(!item.callable && !seen.has(item.name))
      seen.add(item.name)
    }
  }
  assert.equal(seen.size, 263)
  assert.equal((await catalog('', { plannable: true })).total, 21)
})
