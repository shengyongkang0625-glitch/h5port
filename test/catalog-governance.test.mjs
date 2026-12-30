import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../lib/api.mjs'

test('stage partitions all source entries and never grants permission to execute', async () => {
  const all = await catalog()
  assert.equal(all.providers.length, 20)
  assert.equal(all.total, 877)
  assert.deepEqual(all.summary.stages, { index: 222, schema: 103, callable: 552 })
  assert.deepEqual(all.summary.statuses, {
    READ_ALLOWED: 280, PREFLIGHT_ALLOWED: 10, EXECUTE_REQUIRED: 262,
    RESTRICTED: 86, WRITE_DISABLED: 185, UNSUPPORTED_METHOD: 54,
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
  assert.equal(explicit.total, 262)
  assert.equal(explicit.items.filter((m) => m.cliDispatch).length, 260)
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
  assert.deepEqual(all.summary.writeModes, { existing: 23, mapped: 239, blocked: 185 })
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
  assert.equal(seen.size, 185)
  assert.equal((await catalog('', { plannable: true })).total, 21)
})

test('0.39 files and ordered steps are discoverable without promoting related disabled commands', async () => {
  const list = await catalog('', { added: '0.39' })
  assert.equal(list.total, 24)
  assert.equal(list.items.filter(m => m.artifact).length, 17)
  assert.equal(list.items.filter(m => m.fileOutput).length, 10)
  assert.equal(list.items.filter(m => m.steps?.length > 1).length, 7)
  assert.equal(list.items.filter(m => m.requiresSubmitConfirmation).length, 8)
  for (const item of list.items) {
    const m = await catalog(item.name)
    assert.equal(m.contractSha256, item.contractSha256)
    for (const key of ['artifact', 'fileOutput', 'steps']) assert.deepEqual(m[key], item[key])
    if (m.artifact) {
      assert.ok(m.input.required.includes(m.artifact.field))
      assert.ok(m.artifact.absolutePath && m.artifact.maxBytes > 0)
    }
    if (m.fileOutput) {
      assert.equal(m.input.properties[m.fileOutput.field].type, 'string')
      assert.equal(m.fileOutput.overwrite, false)
    }
  }
  const disabled = await catalog('', { status: 'WRITE_DISABLED' })
  for (const m of disabled.items.filter(i => i.relatedMethods)) {
    assert.ok(!m.callable)
    for (const name of m.relatedMethods) assert.equal((await catalog(name)).status, 'EXECUTE_REQUIRED')
  }
})

test('0.40 preserves explicit authorizations, native bindings and private file outputs', async () => {
  const added = await catalog('', { added: '0.40' })
  assert.equal(added.total, 46)
  for (const item of added.items) {
    const m = await catalog(item.name)
    assert.equal(m.contractSha256, item.contractSha256)
    assert.equal(m.status, 'EXECUTE_REQUIRED')
    assert.ok(m.cliDispatch && m.mappedWrite && m.requiresWriteConfirmation)
    assert.equal(m.automaticRetry, false)
    if (m.fileOutput) {
      assert.ok(m.input.required.includes(m.fileOutput.field))
      assert.equal(m.fileOutput.overwrite, false)
    }
  }
  assert.equal(added.items.filter(m => m.artifact).length, 8)
  assert.equal(added.items.filter(m => m.fileOutput).length, 15)
  assert.equal(added.items.filter(m => m.requiresSubmitConfirmation).length, 19)
  assert.equal(added.items.filter(m => m.steps?.length > 1).length, 23)
})

test('0.41 exposes only confirmed native actions and describes every remaining blocker', async () => {
  const added = await catalog('', { added: '0.41' })
  assert.equal(added.total, 8)
  assert.equal(added.items.filter(m => m.requiresSubmitConfirmation).length, 7)
  for (const item of added.items) {
    const m = await catalog(item.name)
    assert.equal(m.status, 'EXECUTE_REQUIRED')
    assert.ok(m.cliDispatch && m.mappedWrite && m.requiresWriteConfirmation)
    assert.equal(m.automaticRetry, false)
  }
  for (const [blocker, count] of [['artifact', 10], ['contract', 2], ['platform', 5], ['multi_step', 2]]) {
    const group = await catalog('', { blocker })
    assert.equal(group.total, count)
    for (const item of group.items) assert.ok((await catalog(item.name)).reason)
  }
})

test('0.42 explains non-callable methods inline without turning discovery into permission', async () => {
  const all = await catalog()
  for (const m of all.items) {
    if (!m.callable) assert.ok(m.reason?.trim(), m.name)
  }
  const iap = await catalog('taptap', { search: '内购', status: 'WRITE_DISABLED' })
  assert.equal(iap.items.filter(m => m.name.startsWith('taptap.game-service.iap.')).length, 13)
  assert.ok(iap.items.every(m => m.blocker !== 'payment'))
  for (const [name, blocker, why] of [
    ['taptap.game-service.iap.create-product', 'merchant', /草稿.*分类/],
    ['taptap.game-service.iap.save-product-draft', 'merchant', /publish/],
    ['taptap.game-service.iap.test-delivery', 'merchant', /回调/],
    ['taptap.game-service.iap.add-test-user', 'identity', /沙盒/],
    ['taptap.qualification.prepare-privacy-scan', 'compliance', /不.*提交/],
    ['wechat.helper.onboarding.api.get_privacy_agreement', 'compliance', /回填/],
    ['bilibili.sgame.serve', 'artifact', /上传.*开发版/],
    ['xiaohongshu.xmc.preview', 'platform', /小游戏.*上传/],
    ['wechat.api.midas-payment.pay', 'payment', /游戏币/],
    ['toutiao.ide.simulator-refresh', 'environment', /窗口/],
  ]) {
    const item = all.items.find(m => m.name === name)
    assert.equal(item.blocker, blocker, name)
    assert.match(item.reason, why, name)
    assert.equal(item.reason, (await catalog(name)).reason)
    assert.equal(item.status, 'WRITE_DISABLED')
  }
  for (const [search, leaf] of [['支付面板', 'get-payment-panel'], ['隐私扫描', 'prepare-privacy-scan']])
    assert.ok((await catalog('taptap', { search })).items.some(m => m.name.endsWith(leaf)))
  const unknown = await catalog('', { risk: 'unknown' })
  assert.ok(unknown.items.some(m => m.name === 'xiaohongshu.minitool.whoami' && !m.callable && /刷新/.test(m.reason)))
})
