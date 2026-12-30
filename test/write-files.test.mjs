import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PNG } from 'pngjs'
import { archive } from '../lib/core.mjs'
import { catalog, invoke } from '../lib/api.mjs'
import { inspectFile, stageFile, saveOutput } from '../lib/dynamic/write-files.mjs'

const invalid = { code: 'INVALID_ARGUMENT' }
const dry = (name, input) => invoke(name, { input, dryRun: true })
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-files-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return (name) => path.join(dir, name)
}

test('a plan binds content and the optional private destination, without disclosing either', async t => {
  const at = scratch(t)
  const method = 'taptap.test-plan.upload-activation-code'
  const spec = await catalog(method)
  const file = at('sample.csv'), resultFile = at('out.json')
  const input = { developer_id: 1, app_id: 2, file, resultFile }
  fs.writeFileSync(file, 'SYNTHETIC_A')
  const minimal = await dry(method, { developer_id: 1, app_id: 2, file })
  const [warning] = minimal.request.warnings
  assert.equal(warning.code, 'RESULT_FILE_OMITTED')
  assert.equal(warning.field, 'resultFile')
  assert.deepEqual(warning.omittedFields, ['activation_code_oss_key'])
  const one = await dry(method, input)
  assert.equal(one.request.warnings, undefined)
  assert.notEqual(minimal.planSha256, one.planSha256)
  assert.equal(fs.existsSync(resultFile), false)
  assert.doesNotMatch(JSON.stringify(one), /SYNTHETIC_A|sample\.csv|out\.json/)
  assert.notEqual((await dry(method, { ...input, resultFile: at('other.json') })).planSha256, one.planSha256)
  fs.writeFileSync(file, 'SYNTHETIC_B')
  assert.notEqual((await dry(method, input)).planSha256, one.planSha256)
  assert.throws(() => stageFile(spec.artifact, input, one.request.artifact), { code: 'LOCAL_FILE_CHANGED' })
  const copy = stageFile(spec.artifact, input, inspectFile(spec.artifact, input))
  try {
    fs.writeFileSync(file, 'SYNTHETIC_C')
    assert.equal(fs.readFileSync(copy.args.file, 'utf8'), 'SYNTHETIC_B')
    assert.deepEqual(fs.readdirSync(path.dirname(copy.args.file)), ['sample.csv'])
  } finally { copy.dispose() }
  assert.equal(fs.existsSync(copy.args.file), false)
  fs.symlinkSync(file, at('link.csv'))
  await assert.rejects(dry(method, { ...input, file: at('link.csv') }), invalid)
  fs.writeFileSync(resultFile, 'keep')
  await assert.rejects(dry(method, input), invalid)
  assert.equal(fs.readFileSync(resultFile, 'utf8'), 'keep')
})

test('reject missing ZIP entry, expansion over limit, invalid local manifest, wrong dimensions and external local assets', async t => {
  const at = scratch(t), file = at('game.zip')
  const f = { gameCode: 'g1', gameVersion: '1.0.0', compatibilityReviewed: true, file }
  fs.writeFileSync(file, archive(new Map([['nested/index.html', 'game']])))
  await assert.rejects(dry('233.upload-build', f), invalid)
  const corrupt = archive(new Map([['index.html', '<canvas></canvas>']]))
  corrupt[corrupt.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 16] ^= 1
  fs.writeFileSync(file, corrupt)
  await assert.rejects(dry('233.upload-build', f), invalid)
  fs.writeFileSync(file, archive(new Map([['index.html', Buffer.alloc(2000000)]])))
  const scope = { developer_id: 1, app_id: 2 }
  await assert.rejects(dry('taptap.trial.upload-package', { ...scope, file }), invalid)
  fs.writeFileSync(at('icon.png'), PNG.sync.write(new PNG({ width: 144, height: 144 })))
  await assert.rejects(dry('taptap.reserve-milestone.upload-reward-image', { ...scope, file: at('icon.png') }), invalid)
  const page = at('index.html')
  fs.writeFileSync(page, '<script src="absent.js"></script>')
  await assert.rejects(dry('poki.cli.versions.upload', { gameId: 'g1', file: page }), invalid)
  fs.writeFileSync(page, '<canvas></canvas>')
  const plan = await dry('poki.cli.versions.upload', { gameId: 'g1', file: page })
  assert.equal(plan.request.artifact.bytes, 17)
  const project = { workspace: at('.'), gamePath: at('.') }
  fs.writeFileSync(at('game.json'), 'not JSON')
  await assert.rejects(dry('wechat.helper.onboarding.select-project', project), invalid)
  fs.writeFileSync(at('game.json'), '{}')
  assert.equal((await dry('wechat.helper.onboarding.select-project', project)).request.steps.length, 2)
})

test('private outputs project only declared fields, reject signed links and never overwrite', async t => {
  const at = scratch(t)
  const dest = at('handoff.json'), rule = { field: 'resultFile', format: 'json' }
  const binding = { privateFields: { url: 'image.url' } }
  const save = (url) => saveOutput(dest, rule, binding, { image: { url, secret: 'never' } })
  await assert.rejects(save('https://example.invalid/file?signature=x'))
  const url = 'https://example.invalid/image.png'
  const result = await save(url)
  assert.equal(result.sha256.length, 64)
  assert.doesNotMatch(JSON.stringify(result), /example|never/)
  if (process.platform !== 'win32') assert.equal(fs.statSync(dest).mode & 0o777, 0o600)
  await assert.rejects(save(url + 'x'), { code: 'EEXIST' })
  assert.deepEqual(JSON.parse(fs.readFileSync(dest)), { url })
  const png = at('code.png')
  const receipt = await saveOutput(png, { field: 'qrFile', format: 'png' }, {}, { qrText: url })
  assert.ok(PNG.sync.read(fs.readFileSync(png)).width > 0)
  assert.equal(receipt.field, 'qrFile')
})
