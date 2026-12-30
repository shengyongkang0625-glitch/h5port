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
  const current = entries('taptap', base, base).filter((m) => m.mappedWrite && m.added === '0.38')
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
    'package-management upload-apk', 'qualification save-mini-app-filing', 'game-sign prepare-code-upload',
    'package-management upload-h5-package', 'package-management upload-mini-app-package',
    'package-management upload-windows-package',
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

test('TapTap 0.39 uploads bind one file to a pinned multipart operation and never project private paths', () => {
  const current = entries('taptap', base, base).filter((m) => m.mappedWrite && m.added === '0.39')
  assert.equal(current.length, 14)
  assert.equal(current.filter((m) => m.artifact).length, 12)
  assert.equal(current.filter((m) => m.requiresSubmitConfirmation).length, 4)
  for (const m of current) {
    const key = m.path.join(' ')
    assert.equal(tapCompatible(key), false)
    assert.doesNotMatch(JSON.stringify(m.output), /url|oss_key|signature|token|file_name/i)
    if (!m.artifact) continue
    const binding = spec(key)
    const input = sample(m.input)
    input.file = '/tmp/fixture' + m.artifact.extensions[0]
    const { developer_id, app_id, file, ...other } = input
    const field = key.endsWith('image') ? 'image' : 'file'
    const argv = binding.argv(input)
    assert.deepEqual(argv.slice(0, 6), [...m.path, '--dev-id', '1', '--app-id', '2'])
    assert.deepEqual(JSON.parse(argv[argv.indexOf('--data') + 1]), { ...other, [field]: file })
    assert.equal(argv.includes('--yes'), m.nativeRisk === 'high-risk-write')
    assert.equal(argv.at(-1), '--json')
    for (const bad of ['relative.png', 'https://example.invalid/x.png', '/tmp/not-a-file.exe'])
      assert.throws(() => binding.argv({ ...input, file: bad }), invalid)
    assert.throws(() => binding.argv({ ...input, image: file }), invalid)
    assert.equal(binding.verify({}, input, {}), false, key)
  }
})

test('TapTap imports bind object keys to their application and reward and reject ambiguous targets', () => {
  const action = spec('game-sign import-codes')
  const args = { ...scope, review_id: 4, award_id: 3, oss_key: 'activity/redeem_code/20261201/cli/1/2/5/4/award-3/data.csv' }
  assert.ok(action.argv(args).includes('--data'))
  for (const patch of [{ developer_id: 2 }, { app_id: 3 }, { card_id: 3 }, { review_id: 3 },
    { award_id: 4 }, { oss_key: args.oss_key.replace('20261201', '20260230') }])
    assert.throws(() => action.argv({ ...args, ...patch }), invalid)
  const activation = spec('test-plan import-activation-code')
  const input = { ...scope, platforms: ['ios'], test_plan_id: 7, activation_code_oss_key: 'app_files/2/2026-12-12/Abcdef01/data.csv' }
  assert.ok(activation.argv(input).includes('--data'))
  for (const patch of [{ app_id: 1 }, { activation_code_oss_key: 'https://example.invalid/private.csv' },
    { activation_code_oss_key: input.activation_code_oss_key + '?token=secret' }, { platforms: ['ios', 'ios'] }])
    assert.throws(() => activation.argv({ ...input, ...patch }), invalid)
  assert.ok(activation.verify({}, input))
  assert.equal(activation.verify({ status: 'unknown' }, input), false)
})

test('TapTap artifact receipts must match the confirmed bytes or target and private fields are constrained', () => {
  const artifact = { bytes: 32, sha256: 'a'.repeat(64) }
  const trial = spec('trial upload-package')
  const draft = { sha256: artifact.sha256, packed_bytes: 32 }
  assert.ok(trial.verify({ draft }, scope, artifact))
  assert.equal(trial.verify({ draft }, scope, { ...artifact, bytes: 33 }), false)
  const gallery = spec('image-gallery import-codes')
  const args = { ...scope, activity_id: 3, prize_id: 4 }
  const body = { activity_id: '3', prize_id: 4, status: 'accepted', import_id: artifact.sha256 }
  assert.ok(gallery.verify(body, args, artifact))
  for (const patch of [{ activity_id: 4 }, { prize_id: 3 }, { import_id: 'b'.repeat(64) }, { status: 'unknown' }])
    assert.equal(gallery.verify({ ...body, ...patch }, args, artifact), false)
  const image = spec('asset-library upload-image')
  const receipt = { image_url: 'https://img.tapimg.com/etag/test.png', asset_id: 3 }
  assert.ok(image.verify(receipt, scope))
  const withUser = new URL(receipt.image_url)
  withUser.username = 'fixture'
  for (const image_url of [receipt.image_url + '?token=x', withUser.href, 'file:///data'])
    assert.equal(image.verify({ ...receipt, image_url }, scope), false)
  const activation = spec('test-plan upload-activation-code')
  const file = { file_name: 'sample.csv', oss_key: 'app_files/2/2026-12-12/Abcdef01/sample.csv', size: 32 }
  assert.ok(activation.verify(file, scope, artifact))
  for (const file_name of [false, null, 'different.csv'])
    assert.equal(activation.verify({ size: 32, file_name, oss_key: 'invalid' }, scope, artifact), false)
  assert.equal(activation.verify(file, { ...scope, app_id: 1 }, artifact), false)
})
