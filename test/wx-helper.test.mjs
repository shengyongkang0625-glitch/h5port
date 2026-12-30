import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { hash, home } from '../lib/core.mjs'
import { catalog, invoke } from '../lib/api.mjs'
import { live, plan, policy, run, snapshot } from '../lib/dynamic/wx-helper.mjs'

test('微信小游戏助手保留 25 个命令和 20 个公开网关动作，排除内部编排和分发器', async () => {
  const { version, methods } = snapshot()
  assert.equal(version, '0.1.57')
  const names = new Set(methods.map((m) => m.path.join(' ')))
  assert.equal(names.size, 45)
  assert.equal([...names].filter((name) => name.startsWith('onboarding api ')).length, 20)
  for (const action of ['', 'save_icpe_signed_file', 'submit_game_intro', 'submit_privacy_agreement'])
    assert.ok(!names.has(('onboarding api ' + action).trim()))
  const list = await catalog('wechat.helper.onboarding.api.get_dev_version_list')
  assert.equal(list.requiresWriteConfirmation, true)
  assert.deepEqual(Object.keys(list.output.properties), ['status', 'count'])
  assert.match(list.details, /不返回 openid/)
  const submit = await catalog('wechat.helper.onboarding.api.submit_version_by_agent')
  assert.equal(submit.risk, 'high-risk-write')
  assert.deepEqual(submit.input.required, ['workspace', 'version_key', 'version_update_desc'])
  assert.equal(submit.requiresSubmitConfirmation, true)
  assert.equal(submit.output.properties.actual_user_version.type[0], 'string')
  assert.deepEqual(Object.keys(policy), ['status', 'onboarding active-project', 'onboarding validate'])
  for (const m of methods) {
    if (Object.hasOwn(policy, m.path.join(' '))) {
      assert.equal(m.risk, 'read')
      assert.equal(m.auth.mode, 'local')
      continue
    }
    assert.throws(() => plan(m, {}), { code: 'RESTRICTED' })
    await assert.rejects(run(m, {}), { code: 'RESTRICTED' })
  }
})

test('微信助手固定独立宿主和工作区，不接受通用参数、任意步骤或其他入口', async () => {
  const name = 'wechat.helper.onboarding.validate'
  const input = { workspace: path.join(os.tmpdir(), 'sample game'), stepKey: 'version-review' }
  const result = await invoke(name, { input, dryRun: true })
  assert.equal(result.executed, false)
  assert.deepEqual(result.argv, [
    '--host',
    'standalone',
    '--platform',
    'skill',
    'onboarding',
    'validate',
    '--workspace',
    input.workspace,
    '--step-key',
    'version-review',
  ])
  for (const override of [
    { workspace: 'relative' },
    { workspace: '/a\n--help' },
    { stepKey: '--help' },
    { stepKey: 'release' },
    { host: 'vscode' },
    { action: 'reset_onboarding' },
    { params: '{}' },
    { 'params-file': 'file' },
    { keyFile: 'private' },
  ])
    await assert.rejects(invoke(name, { input: { ...input, ...override }, dryRun: true }), {
      code: 'INVALID_ARGUMENT',
    })
  await assert.rejects(invoke('wechat.helper.onboarding.api.submit_game_record'), { code: 'WRITE_DISABLED' })
  await assert.rejects(invoke('wechat.helper.release.upload', { dryRun: true }), { code: 'WRITE_DISABLED' })
})

test('仅匹配已核对的 npm 入口，元数据不启动进程，结果只保留布尔值', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-helper-'))
  const before = process.env.PATH
  t.after(() => {
    process.env.PATH = before
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const workspace = path.join(dir, 'game')
  const cli = path.join(dir, 'cli')
  const entry = path.join(cli, 'index.js')
  const marker = path.join(dir, 'called')
  fs.mkdirSync(workspace)
  fs.mkdirSync(cli)
  process.env.PATH = dir
  await assert.rejects(live(), { code: 'MISSING_TOOL' })
  const code = `
    const result = { running: false, onboardingUrl: 'sensitive', message: 'private' }
    require('node:fs').writeFileSync(${JSON.stringify(marker)}, process.env.MINIGAME_HELPER_DISABLE_AUTO_UPDATE)
    console.log(JSON.stringify(result))
  `
  fs.writeFileSync(entry, code, { mode: 0o700 })
  fs.symlinkSync(entry, path.join(dir, 'minigame-helper'))
  const metadata = (version) =>
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: '@weadmin/minigame-helper', version }),
    )
  metadata('9.9.9')
  await assert.rejects(live(), { code: 'VERSION_MISMATCH' })
  metadata(snapshot().version)
  await assert.rejects(live(), { code: 'SCHEMA_CHANGED' })
  assert.equal(fs.existsSync(marker), false)

  // Give only a temporary copy of the adapter a matching synthetic fixture.
  const bundle = path.join(dir, 'lib')
  fs.cpSync(path.join(home, 'lib'), bundle, { recursive: true })
  const manifest = path.join(bundle, 'dynamic', 'wx-helper.json')
  const data = JSON.parse(fs.readFileSync(manifest))
  data.sha256 = { 'cli/index.js': hash(code) }
  fs.writeFileSync(manifest, JSON.stringify(data))
  const fixture = await import(path.join(bundle, 'dynamic', 'wx-helper.mjs'))
  assert.deepEqual(await fixture.live(), snapshot())
  assert.equal(fs.existsSync(marker), false)
  assert.deepEqual(await fixture.run({ path: ['status'] }, { workspace }), { running: false })
  assert.equal(fs.readFileSync(marker, 'utf8'), '1')
  fs.writeFileSync(path.join(workspace, 'game.json'), '{}')
  await assert.rejects(fixture.run({ path: ['onboarding', 'active-project'] }, { workspace }), {
    code: 'PROVIDER_FAILED',
  })
})
