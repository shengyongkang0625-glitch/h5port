import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { catalog, invoke } from '../lib/api.mjs'
import { snapshot } from '../lib/dynamic/catalog.mjs'
import { filterHelpRead } from '../lib/dynamic/help-expanded.mjs'

const invalid = { code: 'INVALID_ARGUMENT' }
const failed = { code: 'INVALID_RESPONSE' }
const dry = (name, input = {}, root) => invoke(name, { dryRun: true, input, root })

test('Toy fixes --peek, removes cursor options and validates search and storage inputs', async () => {
  const notify = await catalog('toy.notify')
  assert.deepEqual(Object.keys(notify.input.properties), ['category', 'size'])
  assert.deepEqual((await dry('toy.notify', { size: 3 })).argv, ['notify', '--peek', '--size', '3', '--json'])
  for (const input of [{ new: true }, { new: false }, { peek: false }, { category: -1 }, { size: 0 }])
    await assert.rejects(dry('toy.notify', input), invalid)
  for (const value of ['', '../foo', '--help', 'abc\n', 'a b', 'a;echo'])
    await assert.rejects(dry('toy.shared-storage.detail', { 'storage-id': value }), invalid)
  assert.deepEqual((await dry('toy.shared-storage.detail', { 'storage-id': 'abc_1' })).argv, [
    'shared-storage',
    'detail',
    'abc_1',
    '--json',
  ])
  assert.deepEqual((await dry('toy.video.mine', { keyword: '搜索', size: 50 })).argv, [
    'video',
    'mine',
    '--keyword',
    '搜索',
    '--size',
    '50',
    '--json',
  ])
  for (const input of [{ size: 51 }, { page: 0 }, { keyword: '--help' }])
    await assert.rejects(dry('toy.video.mine', input), invalid)
})

test('Toy returns summaries only, including empty lists and large identifiers', async () => {
  const notify = await catalog('toy.notify')
  const raw = {
    marked: false,
    new_count: 1,
    items: [{ id: '9007199254740999', title: '消息', body: 'private', action_url: 'private' }],
    notification_url: 'private',
  }
  assert.deepEqual(filterHelpRead(notify, raw), {
    marked: false,
    new_count: 1,
    items: [{ id: '9007199254740999', title: '消息' }],
  })
  assert.throws(() => filterHelpRead(notify, { ...raw, marked: true }), failed)
  const storage = { storage_id: 'a', name: 'save', grantee_count: 1 }
  const entry = { ...storage, owner_uid: 1, owner_name: 'private', owner_face: 'private' }
  const detail = await catalog('toy.shared-storage.detail')
  const list = await catalog('toy.shared-storage.list')
  assert.deepEqual(filterHelpRead(list, {}), {})
  assert.deepEqual(filterHelpRead(list, { created: [entry], granted: null }), {
    created: [storage],
    granted: [],
  })
  assert.deepEqual(
    filterHelpRead(detail, { storage: entry, grantees: [{ uid: 33 }] }, { 'storage-id': 'a' }),
    { storage },
  )
  assert.throws(() => filterHelpRead(detail, { storage }, { 'storage-id': 'b' }), failed)
  const videos = await catalog('toy.video.mine')
  assert.deepEqual(
    filterHelpRead(videos, { total: 1, list: [{ aid: 12, bvid: 'BVabc', cover: 'private' }] }),
    { total: 1, list: [{ aid: 12, bvid: 'BVabc' }] },
  )
  assert.throws(() => filterHelpRead(videos, { list: [], total: '1' }), failed)
})

const perf = 'douyin.bridge.perf.compare'
const pkg = perf + '-package'
const reports = { before: 'reports/前.json', after: '后.json' }

test('Comparison dry-runs check syntax without reading files, including optional context paths', async () => {
  const root = 'nonexistent'
  assert.deepEqual((await dry(pkg, reports, root)).argv, [
    'perf',
    'compare-package',
    reports.before,
    reports.after,
    '--json',
  ])
  await assert.rejects(dry(pkg, reports), invalid)
  for (const key of ['before', 'after', 'before-context', 'after-context']) {
    for (const file of [
      '../x.json',
      '/x.json',
      'a/../b.json',
      'x.zip',
      '--help.json',
      'a\\b.json',
      'a:b.json',
      'a%2fb.json',
      'x\ny.json',
      '.env.json',
      'bad;id.json',
      'a//b.json',
    ])
      await assert.rejects(dry(perf, { ...reports, [key]: file }, root), invalid)
  }
})

test('Native runner sees only checked reports, and comparison never returns the device or run context', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-reports-')))
  const root = path.join(dir, 'project')
  const old = process.env.PATH
  t.after(() => {
    process.env.PATH = old
    fs.rmSync(dir, { recursive: true, force: true })
  })
  fs.mkdirSync(path.join(root, 'reports'), { recursive: true })
  const marker = path.join(dir, 'ran')
  const save = (file, data) => fs.writeFileSync(path.join(root, file), data)
  for (const file of [reports.before, reports.after, 'context.json']) save(file, '{"ok":true}')
  save('bad.json', '[]')
  save('empty.json', '')
  fs.symlinkSync(reports.after, path.join(root, 'link.json'))
  fs.symlinkSync('reports', path.join(root, 'alias'))
  save('valid.json', '{}')
  fs.linkSync(path.join(root, 'valid.json'), path.join(root, 'hard.json'))
  save('huge.json', '{}')
  fs.truncateSync(path.join(root, 'huge.json'), 8 * 1024 ** 2 + 1)
  const { version, methods } = snapshot('douyin')
  const commands = methods
    .filter((m) => m.path.join(' ') === 'perf compare')
    .map((m) => ({
      path: m.path,
      help: m.description,
      writes: false,
      args: m.binding.args.map((name) => ({
        name,
        optional: false,
        help: m.input.properties[name].description,
      })),
      flags: Object.keys(m.binding.flags).map((name) => ({
        name,
        type: 'string',
        help: m.input.properties[name].description,
      })),
    }))
  const metrics = {
    first_frame_ms: { state: 'insufficient_context', delta: null, before: { count: 1, value: 90 } },
  }
  const response = {
    ok: true,
    comparison: {
      state: 'insufficient_context',
      metrics: { ...metrics, token: 'private' },
      before_context: { device: 'private' },
    },
  }
  fs.writeFileSync(
    path.join(dir, 'douyin-interact-bridge-cli'),
    `#!${process.execPath}
const args = process.argv.slice(2)
if (args[0] === '--help-json') console.log(${JSON.stringify(JSON.stringify({ version, commands }))})
else {
  require('node:fs').writeFileSync(${JSON.stringify(marker)}, JSON.stringify(args))
  console.log(${JSON.stringify(JSON.stringify(response))})
}`,
    { mode: 0o700 },
  )
  process.env.PATH = dir
  for (const file of [
    'missing.json',
    'link.json',
    'alias/前.json',
    'bad.json',
    'hard.json',
    'huge.json',
    'empty.json',
  ])
    await assert.rejects(invoke(perf, { root, input: { ...reports, 'after-context': file } }), invalid)
  assert.equal(fs.existsSync(marker), false)
  const r = await invoke(perf, { root, input: { ...reports, 'before-context': 'context.json' } })
  assert.deepEqual(r.data, { ok: true, comparison: { state: 'insufficient_context', metrics } })
  assert.deepEqual(JSON.parse(fs.readFileSync(marker)), [
    'perf',
    'compare',
    path.join(root, reports.before),
    path.join(root, reports.after),
    '--before-context',
    path.join(root, 'context.json'),
    '--json',
  ])
})

test('Package size deltas retain null on the missing side and omit unknown provider data', async () => {
  const change = { before: 12, after: 2, delta: -10 }
  const comparison = {
    zip_bytes: change,
    main_compressed_bytes: change,
    main_unpacked_bytes: change,
    subpackages: [{ root: 'new', compressed_bytes: { before: null, after: 2, delta: null } }],
  }
  const method = await catalog(pkg)
  assert.deepEqual(filterHelpRead(method, { ok: true, comparison: { ...comparison, extra: 'private' } }), {
    ok: true,
    comparison,
  })
  assert.throws(() => filterHelpRead(method, { ok: true, comparison: {} }), failed)
})
