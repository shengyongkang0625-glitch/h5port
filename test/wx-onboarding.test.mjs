import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PNG } from 'pngjs'
import { hash, home } from '../lib/core.mjs'
import { catalog, invoke } from '../lib/api.mjs'
import { invokeFromCli } from '../lib/dynamic/invoke.mjs'

const prefix = 'wechat.helper.onboarding.'
const invalid = { code: 'INVALID_ARGUMENT' }
const dry = (name, input) => invoke(prefix + name, { input, dryRun: true })
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value))
const patch = { fields: { versionUpdateDesc: { value: 'Private draft', userNote: '' } } }

function project(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wx-flow-')))
  t.after(() => fs.rmSync(base, { force: true, recursive: true }))
  const gamePath = path.join(base, 'game'), confirmedAppId = 'wx' + '0123456789abcdef'
  const input = { workspace: gamePath, gamePath, confirmedAppId }
  const helper = path.join(gamePath, '.weixin-minigame-helper')
  const md5 = 'a'.repeat(32), dir = path.join(helper, md5)
  const pointer = path.join(dir, 'active-app.json')
  const draft = path.join(dir, confirmedAppId, 'onboarding.json')
  const state = { versionReviewSubmission: { version: '1.2.0' }, login: { status: 'active', account: { appid: confirmedAppId, gamePath } }, updatedAt: 1 }
  fs.mkdirSync(path.dirname(draft), { recursive: true })
  write(path.join(gamePath, 'game.json'), {})
  fs.writeFileSync(path.join(gamePath, 'game.js'), 'let i = 1')
  write(path.join(helper, 'config.json'), { activeGame: { path: gamePath, md5 } })
  write(pointer, { appId: confirmedAppId })
  write(draft, state)
  return { base, input, pointer, draft, state, md5 }
}

test('onboarding plans bind explicit project, AppID, draft, analysis files and the exact command', async t => {
  const { input, pointer, draft, state } = project(t)
  const samples = {
    save: { patch }, sync: { activeStep: 'version-review' }, advance: { stepKey: 'game-info' }, 'analyze-game': {},
    'api.confirm_game_type': { gameType: 'offline' },
    'api.set_optional_step': { stepKey: 'weixin-auth', decision: 'skip' },
    'api.confirm_version_review': { version: '1.2.0', reviewStatus: 'approved' },
    'api.get_app_info': {}, 'api.get_dev_version_list': {}, 'api.get_game_intro': {},
    'api.get_qc_info': {}, 'api.initialize_progress': {},
  }
  const listed = await catalog('wechat.helper', { added: '0.40' })
  assert.deepEqual(new Set(listed.items.map(i => i.name)), new Set(Object.keys(samples).map(k => prefix + k)))
  for (const [name, fields] of Object.entries(samples)) {
    const args = { ...input, ...fields }
    const plan = await dry(name, args)
    assert.equal(plan.executed, false)
    assert.equal(plan.requiresWriteConfirmation, true)
    assert.deepEqual(plan.request.steps.map(s => s.command), [
      'onboarding status', 'onboarding ' + name.replaceAll('.', ' '), 'onboarding status',
    ])
    assert.ok(!JSON.stringify(plan).includes(args.confirmedAppId))
    assert.doesNotMatch(JSON.stringify(plan), /wx-flow-|Private draft/)
    await assert.rejects(dry(name, { ...args, action: 'reset_onboarding' }), invalid)
    await assert.rejects(invoke(prefix + name, { input: args, execute: true }), { code: 'WRITE_DISABLED' })
  }
  const analysis = await dry('analyze-game', input)
  fs.appendFileSync(path.join(input.gamePath, 'game.js'), ' + 1')
  assert.notEqual(analysis.planSha256, (await dry('analyze-game', input)).planSha256)
  const args = { ...input, patch }
  const plan = await dry('save', args)
  write(draft, { ...state, updatedAt: 2 })
  await assert.rejects(invokeFromCli(prefix + 'save', { input: args, execute: true }, false, plan.planSha256),
    { code: 'CONFIRM_WRITE_REQUIRED' })
  write(pointer, { appId: 'wx' + '1111111111111111' })
  await assert.rejects(dry('save', args), invalid)
  fs.renameSync(pointer, pointer + '.real')
  fs.symlinkSync(pointer + '.real', pointer)
  await assert.rejects(dry('save', args), invalid)
})

test('helper refuses unaudited steps, broad patches, hidden parameters, unrelated projects and destructive actions', async t => {
  const { input, base } = project(t)
  for (const [name, fields] of [
    ['save', { patch: { login: {} } }], ['save', { patch: { fields: {} } }],
    ['save', { patch: { fields: { versionNumber: { value: '1', userNote: 'bad' } } } }],
    ['api.confirm_version_review', { version: '2.0.0', reviewStatus: 'approved' }],
    ['save', { patch, gamePath: base }], ['save', { patch, confirmedAppId: 'wx' + '1111111111111111' }],
    ['sync', { activeStep: 'qualification' }], ['advance', { stepKey: 'weixin-auth' }],
    ['api.get_app_info', { params: {} }], ['api.confirm_game_type', { gameType: '--help' }],
  ]) await assert.rejects(dry(name, { ...input, ...fields }), invalid)
  for (const name of ['open', 'api.reset_onboarding', 'api.submit_qc_info'])
    await assert.rejects(dry(name, input), { code: 'WRITE_DISABLED' })
})

test('upload_blob binds one local image to the active AppID and rejects stale confirmation', async t => {
  const { base, input } = project(t)
  const name = 'api.upload_blob', localPath = path.join(base, 'screen.png')
  const args = { ...input, localPath }
  fs.writeFileSync(localPath, 'invalid')
  await assert.rejects(dry(name, args), invalid)
  fs.writeFileSync(localPath, PNG.sync.write(new PNG({ width: 1, height: 1, fill: true })))
  const plan = await dry(name, args)
  assert.equal(plan.executed, false)
  assert.equal(plan.request.artifact.sha256, hash(fs.readFileSync(localPath)))
  assert.deepEqual(plan.request.command, ['minigame-helper', 'onboarding', 'api', 'upload_blob'])
  assert.ok(!JSON.stringify(plan).includes(input.confirmedAppId))
  assert.doesNotMatch(JSON.stringify(plan), /wx-flow-|screen\.png/)
  await assert.rejects(dry(name, { ...args, confirmedAppId: 'wx' + '1'.repeat(16) }), invalid)
  await assert.rejects(dry(name, { ...args, params: {} }), invalid)
  fs.appendFileSync(localPath, 'changed')
  await assert.rejects(invokeFromCli(prefix + name, { input: args, execute: true }, false, plan.planSha256),
    { code: 'CONFIRM_WRITE_REQUIRED' })
})

// A synthetic CLI exercises both sides of the status check without a helper
// installation, remote session or credentials. Only the fixture digest changes.
test('status recheck fails closed on a degraded flow, a stale version list and partial failures', async t => {
  const { base, input, state, md5 } = project(t)
  const marker = path.join(base, 'called'), scenario = path.join(base, 'fixture.json')
  const source = `
    const fs = require('node:fs')
    const { before, result, after } = JSON.parse(fs.readFileSync(${JSON.stringify(scenario)}))
    const marker = ${JSON.stringify(marker)}
    const args = process.argv.slice(2)
    if (args[5] === 'status') console.log(JSON.stringify(fs.existsSync(marker) ? after : before))
    else {
      fs.writeFileSync(marker, JSON.stringify(args))
      console.log(JSON.stringify(result))
    }
  `
  const entry = path.join(base, 'cli/index.js'), lib = path.join(base, 'lib')
  fs.mkdirSync(path.dirname(entry))
  fs.writeFileSync(entry, source, { mode: 0o700 })
  fs.symlinkSync(entry, path.join(base, 'minigame-helper'))
  write(path.join(base, 'package.json'), { name: '@weadmin/minigame-helper', version: '0.1.57' })
  fs.cpSync(path.join(home, 'lib'), lib, { recursive: true })
  const manifest = path.join(lib, 'dynamic/wx-helper.json')
  write(manifest, { ...JSON.parse(fs.readFileSync(manifest)), sha256: { 'cli/index.js': hash(source) } })
  const { selectProject } = await import(path.join(lib, 'dynamic/wx-select.mjs'))
  const previous = process.env.PATH
  process.env.PATH = base
  t.after(() => { process.env.PATH = previous })
  const active = { ...state, activeGamePath: input.gamePath, activeGameValid: true, activeGameMd5: md5 }
  const list = [{ version_key: 'v1', openid: 'private' }]
  const before = { state: active }
  const after = { state: { ...active, devVersionList: list } }
  async function run(changes = {}, name = 'api.get_dev_version_list', fields = {}) {
    fs.rmSync(marker, { force: true })
    write(scenario, { before, after, result: { list }, ...changes })
    const action = selectProject(await catalog(prefix + name))
    const args = { ...input, ...fields }
    const launch = await action.prepare(args, null, action.context(args))
    return launch()
  }
  assert.deepEqual(await run(), { status: 'refreshed', count: 1 })
  assert.deepEqual(JSON.parse(fs.readFileSync(marker)), [
    '--host', 'standalone', '--platform', 'skill', 'onboarding', 'api', 'get_dev_version_list',
    '--workspace', input.workspace,
  ])
  await assert.rejects(run({ before: { ...before, stateDegraded: true } }), { code: 'LOCAL_FILE_CHANGED' })
  assert.equal(fs.existsSync(marker), false)
  await assert.rejects(run({ after: before }))
  await assert.rejects(run({ after: { state: { ...after.state, activeGameMd5: 'b'.repeat(32) } } }))
  for (const flag of [{ authRequired: true }, { errcode: 1 }, { data: { success: false } }, { appId: 'other' }])
    await assert.rejects(run({ result: { ...flag, list } }))
  assert.deepEqual(await run({ result: { list: [] }, after: { state: { ...active, devVersionList: [] } } }),
    { status: 'refreshed', count: 0 })
  for (const name of ['get_app_info', 'get_game_intro', 'get_qc_info', 'initialize_progress']) {
    const result = { success: true, private: 'never' }
    const updated = { state: { ...active, updatedAt: 2, gameIntroStatus: { canSubmit: false } } }
    assert.deepEqual(await run({ result, after: updated }, 'api.' + name), { status: 'refreshed' })
    await assert.rejects(run({ result, after: before }, 'api.' + name))
  }
  const review = { version: '1.2.0', reviewStatus: 'approved' }
  const submission = { version: review.version }
  const recorded = { ...submission, confirmedReview: review.reviewStatus }
  const confirmations = {
    before: { state: { ...active, versionReviewSubmission: submission } },
    after: { state: { ...active, versionReviewSubmission: recorded } },
    result: { success: true },
  }
  assert.deepEqual(await run(confirmations, 'api.confirm_version_review', review), { status: 'recorded' })
  const args = JSON.parse(fs.readFileSync(marker))
  assert.equal(args.at(-2), '--params-file')
  assert.equal(fs.existsSync(args.at(-1)), false)
  await assert.rejects(run(confirmations, 'api.confirm_version_review', { ...review, version: '2.0' }), invalid)
  assert.equal(fs.existsSync(marker), false)

  const upload = result => run({ result }, 'api.upload_blob', { localPath: path.join(base, 'shot.png') })
  const uploaded = { success: true, blobId: 'img-_-123', message: 'private' }
  assert.deepEqual(await upload(uploaded), { blobId: uploaded.blobId })
  const call = JSON.parse(fs.readFileSync(marker))
  assert.deepEqual(call.slice(0, -1), [
    '--host', 'standalone', '--platform', 'skill', 'onboarding', 'api', 'upload_blob',
    '--workspace', input.workspace, '--params-file',
  ])
  assert.equal(fs.existsSync(call.at(-1)), false)
  for (const change of [{ success: false }, { appId: 'wrong' }, { blobId: '' }, { blobId: 'https://private/' }])
    await assert.rejects(upload({ ...uploaded, ...change }))
})

test('a new draft value preserves private notes and a missing review receipt prevents planning', async t => {
  const { input, draft, state } = project(t)
  const original = { ...state, versionReviewSubmission: null, fields: { versionNumber: { userNote: 'hidden' } } }
  write(draft, original)
  const p = await dry('save', { ...input, patch: { fields: { versionNumber: { value: '1.0.0' } } } })
  assert.doesNotMatch(JSON.stringify(p), /hidden/)
  await assert.rejects(dry('api.confirm_version_review', { ...input, version: '1.2.0', reviewStatus: 'approved' }), invalid)
})
