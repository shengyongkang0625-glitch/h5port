import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { invoke } from '../lib/api.mjs'
import { entries, snapshot } from '../lib/dynamic/catalog.mjs'

const scope = { developer_id: 2, app_id: 3 }
const preview = 'official-message-push.preview-object'
const url = 'https://www.taptap.cn/moment/1'
const packages = 'app.list-packages-v2'
// Native input, invalid override, and the only data expected from each fixture.
const cases = [
  [
    'app.get-level-upgrade-privacy',
    { ...scope, version_id: 1 },
    { version_id: 0 },
    { state: 'ready', no_processing: false, version_id: 1 },
  ],
  [
    'app.get-mini-app-base-config',
    scope,
    { app_id: 0 },
    { miniapp_category: 0, miniapp_id: 'mini', privacy_status: 1, region: 'test' },
  ],
  [
    packages,
    { ...scope, package_types: ['windows'] },
    { package_types: [false] },
    {
      list: [{ type: 'windows', package_id: '5' }],
      revision: 8,
      total: 1,
      package_slots: {
        apk: { available: false, expected: { kind: 'apk' } },
        mini_app: { available: true, expected: { kind: 'h5', h5_version_id: '7' } },
        windows: {
          available: true,
          expected: { kind: 'windows', branches: [{ branch: '1', package_id: '5' }] },
        },
      },
    },
  ],
  [
    'game-service.domain-config.get',
    scope,
    { update: true },
    { request: ['https://example.org'], socket: [], upload: [], download: [], udp: [], tcp: [] },
  ],
  [
    'image-gallery.list-submissions',
    { ...scope, activity_id: 4, page_size: 20 },
    { page_size: 21 },
    { list: [{ moment_id: '1', image_count: 2 }], page: 1, page_size: 20, total: 1 },
  ],
  [
    'member.list-role-permissions',
    { developer_id: 2 },
    { app_id: 3 },
    { app_permissions: { apply_update: 'Update' }, developer_permissions: { view: 'View' } },
  ],
  [
    'member.list-roles',
    { ...scope, app_id: '3' },
    { app_id: '3oops' },
    { ...scope, assignable_roles: [{ role_id: 5, role_type: 'app', permission_keys: ['view'] }] },
  ],
  [
    preview,
    { ...scope, url },
    { url: 'https://www.taptap.cn.example.org/moment/1' },
    {
      checked_push_time: null,
      quality_issues: ['missing_cover'],
      send_time_valid: true,
      send_time_reason_code: null,
    },
  ],
  [
    'package-management.list-mini-app-automated-test-performance',
    { ...scope, task_id: 6 },
    { task_id: -1 },
    { list: [{ model: 'test', avg_fps: 59.5, failed_fields: [], result: 2 }] },
  ],
  [
    'package-management.list-mini-app-collected-functions',
    { ...scope, artifact_id: 7 },
    { artifact_id: 0 },
    { artifact_id: 7, entry_count: 1, entry_functions: ['start'], new_count: 0, new_functions: [] },
  ],
  [
    'test-plan.list-activation-codes',
    { ...scope, test_plan_id: 8 },
    { test_plan_id: 0 },
    { list: [{ activation_code_id: 9, distributed_count: 1, total_count: 2, expires_at: 0 }], total: 1 },
  ],
]

const base = snapshot('taptap')
const current = entries('taptap', base, base)
test('TapTap 1.0.128 retains only the ten projected reads present there', () => {
  const old = JSON.parse(
    gunzipSync(fs.readFileSync(new URL('fixtures/taptap-1.0.128.json.gz', import.meta.url))),
  )
  const previous = entries('taptap', old, base)
  for (const [key] of cases) {
    const name = 'taptap.' + key
    const method = current.find((item) => item.name === name)
    assert.equal(method.status, 'READ_ALLOWED', name)
    assert.equal(method.outputCoverage, 'projected', name)
    assert.doesNotMatch(
      JSON.stringify(method.output),
      /secret_key_masked|report_key|device_id|post_url|preview_fingerprint/,
    )
    const installed = previous.find((item) => item.name === name)
    if (key === packages) assert.equal(installed, undefined)
    else assert.equal(installed.contractSha256, method.contractSha256, name)
  }
})

function offline(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-tap-'))
  const previous = process.env.PATH
  t.after(() => {
    process.env.PATH = previous
    fs.rmSync(dir, { recursive: true, force: true })
  })
  process.env.PATH = dir
  const calls = path.join(dir, 'calls')
  const schema = {
    ok: true,
    meta: { catalog: { source_version: base.version } },
    data: base.methods.map((m) => ({
      name: m.path.join(' '),
      description: m.description,
      inputSchema: m.input,
      outputSchema: m.output,
      _meta: { risk: m.risk, danger: m.risk !== 'read' },
    })),
  }
  fs.writeFileSync(path.join(dir, 'schema'), JSON.stringify(schema))
  fs.writeFileSync(
    path.join(dir, 'taptap-cli'),
    `#!${process.execPath}
    const fs = require('node:fs')
    fs.appendFileSync(__dirname + '/calls', JSON.stringify(process.argv.slice(2)) + '\\n')
    process.stdout.write(fs.readFileSync(__dirname + (process.argv[2] === 'schema' ? '/schema' : '/result')))
  `,
    { mode: 0o700 },
  )
  return { calls, reply: (data) => fs.writeFileSync(path.join(dir, 'result'), JSON.stringify(data)) }
}

test('TapTap plans and rejected requests never dispatch a tool', async (t) => {
  const { calls } = offline(t)
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'))
  for (const [key, input, invalid] of cases) {
    const name = 'taptap.' + key
    const { developer_id, app_id, ...body } = input
    const plan = await invoke(name, { input, dryRun: true })
    assert.equal(plan.executed, false)
    assert.deepEqual(plan.argv, [
      ...key.split('.'),
      '--dev-id',
      String(developer_id),
      ...(app_id ? ['--app-id', String(app_id)] : []),
      ...(Object.keys(body).length ? ['--data', JSON.stringify(body)] : []),
      '--json',
    ])
    await assert.rejects(invoke(name, { input: { ...input, ...invalid } }), {
      code: /^INVALID_(ARGUMENT|TARGET)$/,
    })
    await assert.rejects(invoke(name, { input, execute: true }), { code: 'INVALID_ARGUMENT' })
  }
  await assert.rejects(
    invoke('taptap.' + preview, {
      input: { ...scope, url, push_time: '2030-02-30T10:00:00Z' },
    }),
    { code: 'INVALID_ARGUMENT' },
  )
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(fs.existsSync(calls), false)
})

test('TapTap strips private fields from the envelope, results, lists and nested slot branches', async (t) => {
  const { reply } = offline(t)
  const hidden = 'private-fixture'
  for (const [key, input, , expected] of cases) {
    const result = {
      ...structuredClone(expected),
      secret_key_masked: hidden,
      declaration_key: hidden,
      report_key: hidden,
      preview_fingerprint: hidden,
      summary: hidden,
      url: hidden,
      phone: hidden,
      unknown: hidden,
    }
    for (const row of result.list ?? result.assignable_roles ?? [])
      Object.assign(row, {
        title: hidden,
        post_url: hidden,
        activation_code: hidden,
        device_id: hidden,
        email: hidden,
      })
    if (result.package_slots) result.package_slots.windows.expected.branches[0].whatsnew = hidden
    if (result.app_permissions) Object.assign(result.app_permissions, { secret: hidden, phone: hidden })
    reply({ ok: true, meta: { trace: hidden }, data: { status: 'completed', result, extra: hidden } })
    const response = await invoke('taptap.' + key, { input })
    assert.equal(response.receipt.state, 'completed')
    assert.equal(response.resultPath, 'data.data.result')
    assert.deepEqual(response.data.data.result, expected, key)
    assert.doesNotMatch(JSON.stringify(response), /private-fixture/, key)
  }
})

test('TapTap rejects objects smuggled into a selected string array', async (t) => {
  const { reply } = offline(t)
  reply({ ok: true, data: { status: 'completed', result: { request: [{ phone: 'private-fixture' }] } } })
  await assert.rejects(invoke('taptap.game-service.domain-config.get', { input: scope }), {
    code: 'INVALID_RESPONSE',
  })
})
