import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../lib/api.mjs'

test('stage partitions all source entries and never grants permission to execute', async () => {
  const all = await catalog()
  assert.equal(all.providers.length, 20)
  assert.equal(all.total, 876)
  assert.deepEqual(all.summary.stages, { index: 325, schema: 239, callable: 312 })
  assert.deepEqual(all.summary.statuses, {
    READ_ALLOWED: 280, PREFLIGHT_ALLOWED: 9, EXECUTE_REQUIRED: 23,
    RESTRICTED: 86, WRITE_DISABLED: 424, UNSUPPORTED_METHOD: 54,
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
  assert.equal(explicit.total, 23)
  assert.equal(explicit.items.filter((m) => m.cliDispatch).length, 21)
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
