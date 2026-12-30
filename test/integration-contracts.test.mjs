import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, invoke } from '../lib/api.mjs'
import { identity } from '../lib/dynamic/identity.mjs'
import { runJson } from '../lib/dynamic/tool.mjs'
import { receipt, failureReceipt } from '../lib/dynamic/receipt.mjs'

test('catalog summaries, response contracts and field references agree', async () => {
  const { items, providers } = await catalog('', { callable: true })
  const ids = providers.map((x) => x.identityMethod).filter(Boolean)
  assert.deepEqual(ids, ['taptap.overview', 'bilibili.toy.whoami', 'douyin.bridge.auth.status'])
  assert.equal(new Set(items.map((x) => x.contractSha256)).size, items.length)
  const coverage = {}
  for (const item of items) {
    const m = await catalog(item.name)
    assert.ok(m.output && m.outputPath && m.resultPath, m.name)
    assert.match(m.contractSha256, /^[0-9a-f]{64}$/)
    assert.equal(m.contractSha256, item.contractSha256)
    assert.equal(m.effect, item.effect)
    assert.equal(m.outputCoverage, item.outputCoverage)
    coverage[m.outputCoverage] = (coverage[m.outputCoverage] || 0) + 1
    if (m.identity) assert.ok(ids.includes(m.name))
    if (m.accepts) assert.equal(m.input.properties[m.accepts.field].type, 'string')
    for (const k of m.receiptFields ?? []) assert.ok(m.output.properties[k], m.name)
    for (const k of [m.authCheck, m.managementCheck].filter(Boolean)) {
      assert.equal((await catalog(k)).effect, 'read')
      assert.notEqual(k, m.name)
    }
    for (const [field, ref] of Object.entries(m.inputSources ?? {})) {
      assert.ok(m.input.properties[field])
      if (ref.external) continue
      const source = await catalog(ref.method)
      assert.ok(ref.path.startsWith(source.outputPath + '.'))
      let shape = source.output
      for (const key of ref.path.slice(source.outputPath.length + 1).split('.')) {
        shape = shape.properties[key.replace(/\[\]$/, '')]
        assert.ok(shape, ref.path)
        if (key.endsWith('[]')) {
          assert.equal(shape.type, 'array')
          assert.equal(ref.select, 'one')
          shape = shape.items
        }
      }
      assert.equal(shape.type, m.input.properties[field].items?.type ?? m.input.properties[field].type)
      assert.notEqual(ref.path, 'data.previewAppId')
    }
  }
  assert.deepEqual(coverage, { native: 82, projected: 326, open: 144 })
})

test('ZIP callers can discover parameters and identify plans without authorizing a call', async () => {
  const { items } = await catalog('', { search: 'h5-zip', risk: 'preflight', callable: true })
  assert.deepEqual(items.map((m) => m.accepts.field).sort(), ['file', 'file', 'zip'])
  for (const m of items) {
    assert.equal(m.effect, 'preflight')
    assert.equal(m.accepts.absolutePath, true)
    assert.ok(m.accepts.maxBytes > 0)
  }
  const m = await catalog('bilibili.toy.whoami')
  const plan = await invoke(m.name, { dryRun: true })
  assert.equal(plan.executed, false)
  assert.equal(plan.resultPath, null)
  assert.equal(plan.plannedResultPath, m.resultPath)
  assert.deepEqual(plan.receipt, {
    method: m.name,
    state: 'planned',
    effect: 'read',
    contractSha256: m.contractSha256,
  })
  const untrusted = await catalog('xiaohongshu.minitool.preview')
  untrusted.inputSources.pkgFileId.path = 'data.previewAppId'
  untrusted.receiptFields.push('qrCodePath')
  const fresh = await catalog(untrusted.name)
  assert.equal(fresh.inputSources.pkgFileId.path, 'data.fileId')
  const ok = receipt(fresh, 'completed', { previewCreated: true, qrCodePath: 'private', token: 'private' })
  assert.equal(ok.previewCreated, true)
  assert.equal(JSON.stringify(ok).includes('private'), false)
  for (const [code, state] of [
    ['TIMEOUT', 'unknown'],
    ['AUTH_REQUIRED', 'rejected'],
    ['PREVIEW_CREATED', 'created_without_qr'],
  ]) {
    const failure = failureReceipt(fresh, { code })
    assert.equal(failure.state, state)
    assert.equal(failure.automaticRetry, false)
  }
})

test('identity returns selected fields only and preserves unknown vs unauthenticated', async () => {
  const tap = 'taptap.overview'
  const selectedDeveloper = { id: 11, name: 'Team', token: 'private' }
  assert.deepEqual(
    identity(tap, {
      data: { authentication: { authenticated: true }, selectedDeveloper, other: ['private'] },
    }),
    { authenticated: true, account: { id: '11', name: 'Team' } },
  )
  assert.deepEqual(identity(tap, { data: { authentication: { authenticated: false }, selectedDeveloper } }), {
    authenticated: false,
  })
  assert.deepEqual(identity('bilibili.toy.whoami', { uid: 42, name: 'https://private', token: 'private' }), {
    authenticated: true,
    account: { id: '42' },
  })
  assert.deepEqual(
    identity('douyin.bridge.auth.status', { logged_in: true, access_granted: false, token: 'private' }),
    { authenticated: true, accessGranted: false },
  )
  for (const [method, data] of [
    [tap, { data: {} }],
    ['bilibili.toy.whoami', { uid: 0 }],
    ['douyin.bridge.auth.status', { logged_in: '1' }],
  ]) {
    assert.throws(() => identity(method, data), { code: 'INVALID_RESPONSE' })
  }
  for (const [message, code] of [
    ['尚未登录', 'AUTH_REQUIRED'],
    ['unexpected failure', 'PROVIDER_FAILED'],
  ]) {
    await assert.rejects(
      runJson({ tool: 'toy', file: process.execPath, env: {} }, [
        '-e',
        `console.error('${message} private');process.exitCode=1`,
      ]),
      (e) => e.code === code && !e.message.includes('private'),
    )
  }
})
