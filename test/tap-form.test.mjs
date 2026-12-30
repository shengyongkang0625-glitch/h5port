import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { home } from '../lib/core.mjs'
import { snapshot } from '../lib/dynamic/catalog.mjs'
import { tapWrite } from '../lib/dynamic/tap-write.mjs'

const { methods, version } = snapshot('taptap')
const spec = (key) => tapWrite({ ...methods.find(m => m.path.join('.') === key), version })
const scope = { developer_id: 1, app_id: 2 }
const target = { award_id: 3, review_id: 4 }
const expiry = Math.floor(Date.now() / 1000) + 3600
const upload = {
  mode: 'form', provider: 'oss', file_field: 'file', url: 'https://upload.invalid/post',
  fields: [{ name: 'policy', value: 'private-fixture' }],
}
const ticket = {
  provider: 'oss_post', upload_url: upload.url, file_field: 'file', expire_at: expiry,
  access_id: 'private-id', policy: 'private-policy', signature: 'private-signature',
  key_prefix: 'activity/redeem_code/20261201/cli/1/2/5/4/award-3/',
}
const invalid = { code: 'INVALID_ARGUMENT' }
const h5 = 'package-management.upload-h5-package'
const mini = 'package-management.upload-mini-app-package'
const apk = 'package-management.upload-apk'
const codes = 'game-sign.prepare-code-upload'
const windows = 'package-management.upload-windows-package'
const oss = {
  provider: 'oss', mode: 'multipart', bucket: 'pkg-fixture', region: 'cn-shanghai', callback: null,
  endpoint: 'https://oss-cn-shanghai.aliyuncs.com', object_key: 'developer/2/game.zip',
  credentials: { access_key_id: 'private-id', access_key_secret: 'private-key', security_token: 'private-sts' },
}

test('Windows multipart permits reject wrong origins, incomplete credentials and expired uploads', () => {
  const op = spec(windows)
  const body = { expires_at: expiry, upload: oss }
  for (const file_name of [' ', 'bad?.zip', 'bad*.exe', '../file', 'client.', 'end '])
    assert.throws(() => op.argv({ ...scope, file_name }), invalid)
  assert.ok(op.verify(body, scope))
  assert.ok(!op.verify({ ...body, expires_at: 1 }, scope))
  for (const patch of [{ endpoint: 'https://upload.invalid' }, { region: 'cn-test' },
    { bucket: {} }, { object_key: '../escape' }, { credentials: {} }, { mode: 'form' }])
    assert.ok(!op.verify({ ...body, upload: { ...oss, ...patch } }, scope))
})

test('Package permits reject multipart, malformed form fields and unusable handles', () => {
  const action = spec(h5)
  for (const patch of [
    { mode: 'multipart' }, { url: 'http://upload.invalid' }, { url: upload.url + '?token=x' },
    { file_field: '../file' }, { fields: [] }, { fields: [{ name: 'policy', value: 'a\nb' }] },
    { fields: [...upload.fields, { name: 'Policy', value: 'other' }] },
  ]) assert.equal(action.verify({ artifact_id: 5, upload: { ...upload, ...patch } }, scope), false)
  assert.equal(action.verify({ artifact_id: 0, upload }, scope), false)
  assert.equal(spec(mini).verify({ task_id: '../task', upload }, scope), false)
  assert.equal(spec(apk).verify({ expires_at: expiry - 7200, upload }, scope), false)
  for (const file_name of ['wrong.zip', '../build.apk', 'C:\\build.apk', '.apk'])
    assert.throws(() => spec(apk).argv({ ...scope, file_name }), invalid)
})

test('Code upload permits match one reward, developer, game and review', () => {
  const action = spec(codes)
  const args = { ...scope, ...target }
  const card = { ...scope, review_id: 4, card_id: 3 }
  assert.ok(action.verify({ ...ticket, key_prefix: ticket.key_prefix.replace('award-', 'card-') }, card))
  assert.equal(action.verify(ticket, card), false)
  for (const patch of [{ developer_id: 3 }, { app_id: 1 }, { review_id: 5 }, { award_id: 4 }])
    assert.equal(action.verify(ticket, { ...args, ...patch }), false)
  for (const patch of [{ key_prefix: ticket.key_prefix + 'x' }, { provider: 'multipart' },
    { expire_at: expiry - 7200 }, { signature: '' }, { upload_url: 'file:///tmp' }])
    assert.equal(action.verify({ ...ticket, ...patch }, args), false)
  for (const input of [{ ...scope, review_id: 4 }, { ...args, card_id: 3 }, { ...args, award_id: 0 }])
    assert.throws(() => action.argv(input), invalid)
})

test('TapTap CLI issues only confirmed form permits and saves projected secrets privately',
  { skip: process.platform === 'win32' }, (t) => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lf-form-')))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const at = name => path.join(dir, name)
    fs.writeFileSync(at('schema'), JSON.stringify({
      ok: true, meta: { catalog: { source_version: version } },
      data: methods.map(m => ({
        name: m.path.join(' '), description: m.description, inputSchema: m.input, outputSchema: m.output,
        _meta: { risk: m.risk, danger: m.risk !== 'read' },
      })),
    }))
    fs.writeFileSync(at('taptap-cli'), `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(__dirname + '/calls', JSON.stringify(args) + '\\n')
process.stdout.write(fs.readFileSync(__dirname + (args[0] === 'schema' ? '/schema' : '/reply')))
`, { mode: 0o700 })
    function call(key, input, ...flags) {
      const proc = spawnSync(process.execPath, [
        path.join(home, 'bin/lightfold.mjs'), 'api', 'taptap.' + key, '--input', '-', '--json', ...flags,
      ], {
        env: { PATH: dir, HOME: dir, TAPTAP_CLI_CONFIG_DIR: dir }, cwd: dir,
        input: JSON.stringify(input), encoding: 'utf8', timeout: 10000,
      })
      assert.ifError(proc.error)
      assert.equal(proc.stderr, '')
      assert.doesNotMatch(proc.stdout, /private-|upload\.invalid|redeem_code|lf-form-/)
      const out = JSON.parse(proc.stdout)
      assert.equal(proc.status, out.ok ? 0 : 1)
      return out
    }
    const reply = result => fs.writeFileSync(at('reply'), JSON.stringify({ ok: true, data: { status: 'completed', result } }))
    const shared = at('shared')
    fs.mkdirSync(shared)
    fs.chmodSync(shared, 0o755)
    assert.equal(call(h5, scope, '--dry-run').code, invalid.code)
    assert.equal(call(h5, { ...scope, resultFile: path.join(shared, 'out.json') }, '--dry-run').code, invalid.code)
    for (const [key, data, handle] of [
      [h5, {}, { artifact_id: '9223372036854775807' }],
      [mini, {}, { task_id: 'task-3' }],
      [apk, { file_name: 'build.APK' }, { expires_at: expiry }],
      [windows, { file_name: 'game.zip' }, { expires_at: expiry }],
      [codes, target, { expire_at: expiry }],
    ]) {
      const resultFile = at(key + '.json')
      const input = { ...scope, ...data, resultFile }
      const plan = call(key, input, '--dry-run')
      assert.equal(plan.receipt.state, 'planned')
      assert.equal(plan.request.fileOutput.sensitive, true)
      const flags = ['--execute', '--confirm-write', plan.planSha256]
      assert.equal(call(key, input, ...flags).code, 'CONFIRM_SUBMIT_REQUIRED')
      assert.equal(fs.existsSync(at('calls')), false)
      assert.equal(fs.existsSync(resultFile), false)
      flags.push('--confirm-submit')
      const expected = key === codes ? ticket : { ...handle, upload: key === windows ? oss : upload }
      const result = { ...expected, extra: 'private-extra' }
      if (key === windows) result.upload = { ...oss, credentials: { ...oss.credentials, extra: 'private-extra' } }
      else if (result.upload) result.upload = { ...upload, extra: 'private-extra', fields: [{ ...upload.fields[0], extra: 1 }] }
      reply(result)
      const sent = call(key, input, ...flags)
      assert.equal(sent.receipt.state, 'dispatched')
      assert.deepEqual(sent.data, handle)
      assert.deepEqual(JSON.parse(fs.readFileSync(resultFile)), expected)
      assert.equal(fs.statSync(resultFile).mode & 0o777, 0o600)
      const calls = fs.readFileSync(at('calls'), 'utf8').trim().split('\n').map(JSON.parse)
      const argv = [...key.split('.'), '--dev-id', '1', '--app-id', '2']
      if (Object.keys(data).length) argv.push('--data', JSON.stringify(data))
      assert.deepEqual(calls, [['schema', '--json'], [...argv, '--json']])
      fs.unlinkSync(at('calls'))
    }
    const input = { ...scope, ...target, resultFile: at('wrong.json') }
    const plan = call(codes, input, '--dry-run')
    reply({ ...ticket, key_prefix: ticket.key_prefix.replace('award-3', 'award-8') })
    const bad = call(codes, input, '--execute', '--confirm-write', plan.planSha256, '--confirm-submit')
    assert.equal(bad.code, 'OUTCOME_UNKNOWN')
    assert.equal(bad.receipt.automaticRetry, false)
    assert.equal(fs.readFileSync(at('calls'), 'utf8').trim().split('\n').length, 2)
    assert.equal(fs.existsSync(input.resultFile), false)
  })
