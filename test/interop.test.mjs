import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { catalog, inspectArtifact } from '../lib/api.mjs'
import { home } from '../lib/core.mjs'
import { artifactMethod, verifyArtifactReceipt } from '../lib/dynamic/artifact.mjs'
import {
  findCiExports,
  isWechatCiMissingCode,
  loadWechatCiRaw,
  resolveWechatCiModule,
} from '../lib/wechat-ci.mjs'

test('artifact discovery selects a single local, project-free, non-mutating method', async () => {
  for (const [provider, name] of [
    ['taptap', 'taptap.cli.check-h5-package'],
    ['xhs', 'xiaohongshu.minitool.upload-check'],
    ['233', 'leyuan.cli.bundle-check'],
    ['leyuan.cli', 'leyuan.cli.bundle-check'],
  ]) {
    const spec = await artifactMethod(provider)
    assert.equal(spec.name, name)
    assert.equal(spec.auth.mode, 'local')
    assert.equal(spec.effect, 'preflight')
  }
  for (const provider of ['bilibili.toy', 'douyin.bridge', 'xiaohongshu.xmc'])
    await assert.rejects(artifactMethod(provider), { code: 'UNSUPPORTED_ARTIFACT' })
  await assert.rejects(artifactMethod('xhs', 'jpg'), { code: 'UNSUPPORTED_ARTIFACT' })
  for (const options of [{ execute: true }, { root: '.' }, null, []]) {
    await assert.rejects(inspectArtifact('xhs', '/tmp/unused.zip', options), { code: 'INVALID_ARGUMENT' })
  }
  const args = [
    path.join(home, 'bin/lightfold.mjs'),
    'inspect-artifact',
    'xhs',
    '--file',
    '/tmp/unused.zip',
    '--json',
  ]
  const res = spawnSync(process.execPath, [...args, '--execute'], { encoding: 'utf8' })
  assert.notEqual(res.status, 0)
  assert.equal(JSON.parse(res.stdout).ok, false)
})

test('artifact rejects symlinks, non-files and files over the provider limit before the SDK', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-check-'))
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }))
  const file = path.join(dir, 'too-big.zip'),
    link = path.join(dir, 'link.zip')
  fs.writeFileSync(file, 'tiny')
  fs.symlinkSync(file, link)
  for (const name of [link, 'relative.zip', path.join(dir, 'no.zip')])
    await assert.rejects(inspectArtifact('xhs', name), { code: 'INVALID_ARGUMENT' })
  fs.truncateSync(file, 10485761)
  await assert.rejects(inspectArtifact('xhs', file), { code: 'INVALID_ARGUMENT' })
})

test('receipt must match the method, effect, contract, scope, byte count and file', async () => {
  const source = { sha256: 'a'.repeat(64), bytes: 124 }
  for (const provider of ['233', 'xhs']) {
    const m = await artifactMethod(provider)
    const data = {
      scope: m.output.properties.scope.const,
      sha256: source.sha256,
      [provider === '233' ? 'bytes' : 'size']: 124,
    }
    const receipt = {
      method: m.name,
      effect: 'preflight',
      state: 'completed',
      contractSha256: m.contractSha256,
      ...data,
    }
    const r = { ok: true, executed: true, dryRun: false, name: m.name, data, receipt }
    assert.equal(verifyArtifactReceipt(m, r, source), r)
    for (const change of [
      { state: 'planned' },
      { scope: 'other' },
      { method: 'other' },
      { sha256: 'x' },
      { contractSha256: '' },
      { effect: 'preview' },
      { size: 2 },
    ]) {
      assert.throws(() => verifyArtifactReceipt(m, { ...r, receipt: { ...receipt, ...change } }, source), {
        code: 'INVALID_RESPONSE',
      })
    }
    for (const change of [
      { executed: false },
      { dryRun: true },
      { receipt: null },
      { data: { ...data, sha256: 'x' } },
    ])
      assert.throws(() => verifyArtifactReceipt(m, { ...r, ...change }, source), { code: 'INVALID_RESPONSE' })
  }
})
test('CI loader preserves SDK ownership, error classification and import fallback', async () => {
  const sdk = { Project: class {}, preview() {}, upload() {} }
  const raw = { default: { default: sdk } }
  let called = 0
  const importer = async () => {
    called++
    return raw
  }
  assert.equal(await loadWechatCiRaw(() => sdk, importer), sdk)
  assert.equal(called, 0)
  for (const code of [
    'ERR_REQUIRE_ESM',
    'ERR_REQUIRE_ASYNC_MODULE',
    'ERR_UNKNOWN_FILE_EXTENSION',
    new String('MODULE_NOT_FOUND'),
  ]) {
    const result = await loadWechatCiRaw(() => {
      throw { code }
    }, importer)
    assert.equal(resolveWechatCiModule(result), sdk)
  }
  assert.equal(called, 4)
  const err = Object.assign(new Error('failed'), { code: 'EIO' })
  await assert.rejects(
    loadWechatCiRaw(() => {
      throw err
    }, importer),
    err,
  )
  await assert.rejects(
    loadWechatCiRaw(
      () => {
        throw { code: 'ERR_REQUIRE_ESM' }
      },
      async () => {
        throw err
      },
    ),
    err,
  )
  await assert.rejects(
    loadWechatCiRaw(
      () => {
        throw { code: 'MODULE_NOT_FOUND' }
      },
      async () => {
        throw err
      },
    ),
    { code: 'WECHAT_CI_MISSING' },
  )
  assert.ok(isWechatCiMissingCode('WECHAT_CI_MISSING'))
  assert.throws(
    () => resolveWechatCiModule({ Project: sdk.Project, default: { upload: sdk.upload } }, ['upload']),
    { code: 'WECHAT_CI_INVALID_MODULE' },
  )
  const partial = { Project: sdk.Project, preview: sdk.preview }
  assert.equal(resolveWechatCiModule(partial, ['preview']), partial)
  assert.throws(
    () => resolveWechatCiModule(Object.assign(function () {}, { default: sdk })),
    /Project, preview, upload/,
  )
  let count = 0
  assert.equal(
    resolveWechatCiModule({
      get default() {
        count++
        return sdk
      },
    }),
    sdk,
  )
  assert.equal(count, 1)
  assert.throws(
    () =>
      resolveWechatCiModule({
        ...sdk,
        get default() {
          throw err
        },
      }),
    err,
  )
  const compiler = { WebProject: class {}, getCompiledResult() {} }
  assert.equal(findCiExports({ default: compiler }, Object.keys(compiler)).sdk, compiler)
  const spec = await catalog('wechat.ci.get-compiled-result')
  assert.equal(spec.output.properties.excludedExtensions.additionalProperties.type, 'integer')
})

test('TapTap ZIP plans inspect parameters only and cannot dispatch an upload', async (t) => {
  const { invoke } = await import('../lib/api.mjs')
  const m = await artifactMethod('taptap')
  assert.equal(m.accepts.maxBytes, 300 * 1024 ** 2)
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-archive-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const file = path.join(folder, 'missing.zip')
  const plan = await invoke(m.name, { input: { file }, dryRun: true })
  assert.equal(plan.executed, false)
  assert.equal(plan.receipt.state, 'planned')
  assert.equal(plan.argv, undefined)
  for (const o of [{ execute: true }, { root: folder }, { input: { file, app_id: 1 } },
    { input: { file: 'game.zip' } }, { input: { file: file + '.html' } }])
    await assert.rejects(invoke(m.name, { input: { file }, ...o }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(inspectArtifact('taptap', file),
    (e) => e.code === 'INVALID_ARGUMENT' && e.receipt?.state === 'rejected')
})

test('TapTap preflight requires offline native evidence and projects only archive fields', async () => {
  const { archiveReport } = await import('../lib/dynamic/tap-archive.mjs')
  const a = { entry_count: 2, top_level_entries: ['小岛'], entrypoint: '小岛/index.html', violations: [],
    warnings: [{ code: 'hidden_entry', entry: 'private', message: 'sensitive' }] }
  const data = { operation: 'upload-h5-package', status: 'preview', filePath: 'package.zip',
    networkRequests: 0, archive_preflight: a, appId: 1 }
  const raw = { ok: true, dry_run: true, data }
  assert.deepEqual(archiveReport(raw), { scope: 'zip-structure-only', entryCount: 2, entrypoint: a.entrypoint,
    violations: [], warnings: [{ code: 'hidden_entry' }], networkRequests: 0 })
  for (const patch of [{ ok: false }, { dry_run: false }, { error: {} },
    ...[{ networkRequests: 1 }, { operation: 'other' }, { status: 'completed' }, { filePath: 'other' },
      ...[{ violations: ['unsafe'] }, { entry_count: 0 }, { entrypoint: 'index.html' }, { failure: 'bad' },
        { top_level_entries: ['..'], entrypoint: '../index.html' }, { warnings: [{}] }]
        .map((v) => ({ archive_preflight: { ...a, ...v } }))].map((v) => ({ data: { ...data, ...v } }))])
    assert.throws(() => archiveReport({ ...raw, ...patch }), { code: 'INVALID_RESPONSE' })
})

test('Installed TapTap CLI checks ZIP structure in a network-denied process',
  { skip: !process.env.LIGHTFOLD_TEST_TAP_ARCHIVE }, async (t) => {
    const { archive, hash } = await import('../lib/core.mjs')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-native-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const file = path.join(dir, '原始 H5.zip')
    const game = new Map([['index.html', '<p>test</p>']])
    fs.writeFileSync(file, archive(game))
    await assert.rejects(inspectArtifact('taptap', file), (e) =>
      e.providerCode === 'INVALID_ARCHIVE_ROOT' && e.receipt?.state === 'rejected')
    const bytes = archive(game, 'game/')
    fs.writeFileSync(file, bytes)
    const result = await inspectArtifact('taptap', file)
    assert.equal(result.data.entrypoint, 'game/index.html')
    assert.equal(result.data.networkRequests, 0)
    assert.equal(result.receipt.sha256, hash(bytes))
    assert.equal(result.receipt.bytes, bytes.length)
    assert.deepEqual(fs.readdirSync(dir), [path.basename(file)])
  })
