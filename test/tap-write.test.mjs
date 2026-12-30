import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { invoke } from '../lib/api.mjs'
import { entries, snapshot } from '../lib/dynamic/catalog.mjs'
import { tapWrite, tapCompatible } from '../lib/dynamic/tap-write.mjs'

const base = snapshot('taptap')
const methods = base.methods.map((m) => ({ ...m, version: base.version, name: 'taptap.' + m.path.join('.') }))
const spec = (name) => tapWrite(methods.find((m) => m.path.join(' ') === name))
const invalid = { code: 'INVALID_ARGUMENT' }
const scope = { developer_id: 1, app_id: 2 }

// Synthetic arguments exercise the native transport, without assuming a real
// resource exists or that the server would accept an operation on it.
function sample(schema, name = '') {
  if (schema.type === 'object')
    return Object.fromEntries((schema.required ?? []).map((k) => [k, sample(schema.properties[k], k)]))
  if (schema.type === 'array')
    return Array.from({ length: schema.minItems ?? 1 }, () => sample(schema.items, name))
  if (schema.enum) {
    if (name === 'field_id') return 'title'
    return schema.enum[0]
  }
  if (schema.type === 'boolean') return false
  if (schema.type !== 'string') {
    if (name === 'app_id') return 2
    if (name.endsWith('_time')) return name.includes('end') ? 1893656000 : 1893456000
    return Math.max(1, schema.minimum ?? 1)
  }
  if (name === 'slot') return schema.pattern.includes('main') ? 'main' : 'apk'
  if (name === 'sha256' || name === 'file_sha256' || name === 'revision') return 'a'.repeat(64)
  if (schema.pattern?.includes('{12}')) return '00000000-0000-0000-0000-000000000001'
  if (name === 'type' || name === 'kind') return 'apk'
  if (name.includes('url') || name === 'bonus_icon') return 'https://example.invalid/fixture'
  if (name === 'base_source') return 'draft'
  if (name === 'device_orientation') return 'portrait'
  if (name === 'file_name') return 'fixture.zip'
  if (name.endsWith('_id') || name === 'id') return '1'
  return 'fixture'.padEnd(schema.minLength ?? 0, 'x')
}

test('TapTap writes map only reviewed versions and preserve the complete CLI argument boundary', () => {
  const old = JSON.parse(gunzipSync(readFileSync(new URL('fixtures/taptap-1.0.128.json.gz', import.meta.url))))
  const installed = entries('taptap', old, base).filter((m) => m.mappedWrite)
  const current = entries('taptap', base, base).filter((m) => m.mappedWrite)
  assert.equal(current.length, 117)
  assert.equal(installed.length, 109)
  assert.equal(current.filter((m) => m.input.required.includes('idempotency_key')).length, 8)
  for (const m of current) {
    const key = m.path.join(' ')
    const binding = spec(key)
    const previous = installed.find((x) => x.name === m.name)
    assert.equal(Boolean(previous), tapCompatible(key), key)
    if (previous) assert.equal(previous.contractSha256, m.contractSha256, key)
    const args = sample(m.input)
    if (args.expected?.kind === 'apk') args.expected.apk_id = '3'
    if (key === 'game-service leaderboard clear-score') args.clear_entire_period = true
    if (key === 'package-management submit-mini-app-automated-test') args.version_id = 1
    const { developer_id, app_id, idempotency_key, ...body } = args
    assert.deepEqual(binding.argv(args), [
      ...m.path, '--dev-id', String(developer_id),
      ...(app_id ? ['--app-id', String(app_id)] : []),
      ...(idempotency_key ? ['--idempotency-key', idempotency_key] : []),
      ...(Object.keys(body).length ? ['--data', JSON.stringify(body)] : []),
      ...(m.nativeRisk === 'high-risk-write' ? ['--yes'] : []),
      '--json',
    ], key)
    assert.throws(() => binding.argv({ ...args, yes: true }), invalid)
    assert.throws(() => binding.argv({ ...args, developer_id: 0 }), invalid)
    if (idempotency_key) assert.throws(() => binding.argv({ developer_id, app_id, ...body }), invalid)
  }
  for (const key of [
    'app agree-sce-agreement', 'member add', 'game-service iap save-delivery-config',
    'package-management upload-apk', 'qualification save-mini-app-filing', 'asset-library upload-image',
  ]) assert.equal(spec(key), undefined, key)
  old.methods[0].description += ' changed'
  assert.equal(entries('taptap', old, base).filter((m) => m.mappedWrite).length, 0)
})

test('TapTap scope, nested int64, confirmation flags and literal JSON values stay distinct', () => {
  const id = '9223372036854775807'
  const release = spec('app submit-review')
  assert.equal(release.maySubmit, true)
  assert.deepEqual(release.argv({
    ...scope, app_id: id, release_schedule: { kind: 'scheduled_exact', release_time: id },
  }), [
    'app', 'submit-review', '--dev-id', '1', '--app-id', id, '--data',
    '{"release_schedule":{"kind":"scheduled_exact","release_time":9223372036854775807}}', '--yes', '--json',
  ])
  for (const key of ['app publish-now', 'app publish-scheduled-release', 'official-message-push create-task'])
    assert.equal(spec(key).maySubmit, true)
  for (const key of ['app submit-review', 'app update-release-settings']) {
    const action = spec(key)
    for (const patch of [{}, { release_time: -1 }, { release_time: '0' }])
      assert.throws(() => action.argv({ ...scope, release_schedule: { kind: 'scheduled_exact', ...patch } }), invalid)
  }
  const change = { field_id: 'title', expected: 'old', value: '@file --yes' }
  const save = spec('app save-changes')
  assert.deepEqual(save.argv({ ...scope, changes: [change] }).slice(-3), [
    '--data', JSON.stringify({ changes: [change] }), '--json',
  ])
  assert.throws(() => save.argv({ ...scope, changes: [{ ...change, force: true }] }), invalid)
  for (const key of ['', '--yes', '../key', 'x\ny', 'x'.repeat(256)])
    assert.throws(() => save.argv({ ...scope, changes: [change], idempotency_key: key }), invalid)
  assert.throws(() => spec('app submit-level-upgrade').argv({
    ...scope, version_id: 2, confirm_irreversible: false,
  }), invalid)
  const upload = spec('package-management complete-h5-package-upload')
  for (const file_name of ['/tmp/test.zip', '../test.zip', 'C:\\test.zip'])
    assert.throws(() => upload.argv({ ...scope, artifact_id: 1, file_name }), invalid)
})

test('TapTap plans hide content and bind the exact change without dispatching', async () => {
  const name = 'taptap.app.create-draft'
  const input = { ...scope, idempotency_key: 'synthetic-key' }
  const plan = await invoke(name, { input, dryRun: true })
  assert.deepEqual(plan.request.http, spec('app create-draft').http)
  assert.equal(plan.request.http.method, 'POST')
  assert.equal(plan.executed, false)
  assert.equal(plan.receipt.state, 'planned')
  assert.doesNotMatch(JSON.stringify(plan), /synthetic-key/)
  const changed = await invoke(name, { input: { ...input, app_id: 3 }, dryRun: true })
  assert.notEqual(changed.planSha256, plan.planSha256)
  await assert.rejects(invoke(name, { input, execute: true }), { code: 'WRITE_DISABLED' })
})
