import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { catalog } from '../lib/dynamic/catalog.mjs'
import { invoke } from '../lib/dynamic/invoke.mjs'
import { live, plan, policy, snapshot } from '../lib/dynamic/poki.mjs'
import { readOnlyFetch } from '../lib/dynamic/poki-fetch.mjs'

const target = { teamId: 'T_9007199254740993', gameId: 'G-Poki' }
const recipe = { ...target, name: 'game-earnings', lastDays: 7 }
const invalid = { code: 'INVALID_ARGUMENT' }
const dry = (key, input, root) => invoke('poki.cli.' + key, { input, root, dryRun: true })

test('Poki 官方帮助的叶子路径、字典与可调用子集分开计数', async () => {
  const { methods, version } = snapshot()
  assert.equal(version, '0.3.0')
  assert.equal(methods.length, 154)
  assert.equal(new Set(methods.map((m) => m.path.join(' '))).size, 154)
  const { items } = await catalog('poki.cli', { callable: true })
  assert.equal(items.length, 132)
  assert.equal(items.filter((m) => m.mappedWrite).length, 40)
  assert.deepEqual(
    items.filter((m) => m.risk === 'preflight').map((m) => m.name),
    ['poki.cli.data.query'],
  )
  for (const m of methods) {
    const key = m.path.join(' ')
    if (!Object.hasOwn(policy, key)) {
      assert.throws(() => plan(m, {}), { code: 'RESTRICTED' })
      continue
    }
    assert.ok(['read', 'preflight'].includes(m.risk))
    for (const field of ['raw', 'format', 'url', 'output', 'param', 'all', 'yes', 'wait', 'force'])
      assert.ok(!Object.hasOwn(m.input.properties, field))
  }
  for (const [method, count] of Object.entries({ table: 18, metric: 15, recipe: 17, run: 13 })) {
    const detail = await catalog('poki.cli.data.' + method)
    assert.equal(detail.input.properties.name.enum.length, count)
  }
  for (const key of [
    'auth.login',
    'auth.logout',
    'versions.download',
    'inspector.upload',
    'animated-thumbnails.upload',
    'init',
    'upload',
  ])
    await assert.rejects(dry(key), { code: 'WRITE_DISABLED' })
  for (const key of [
    'whoami',
    'games.readiness',
    'playtest-recordings.get',
    'player-feedback-questions.get',
    'media-kit.download-url',
    'github-builds.logs',
  ])
    await assert.rejects(dry(key), { code: 'RESTRICTED' })
})

test('Poki 目标、分页、排序、日期和模板与官方参数一一对应', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-test-poki-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(
    path.join(root, 'lightfold.json'),
    JSON.stringify({
      id: 'poki-game',
      name: 'Game',
      version: '1.0.0',
      source: 'game',
      orientation: 'landscape',
      channels: { poki: target },
    }),
  )
  const input = {
    name: 'game-users',
    fromDate: '2026-12-02',
    toDate: '2026-12-08',
    offset: 20,
    limit: 10,
    validateOnly: true,
  }
  const preview = await dry('data.run', input, root)
  assert.deepEqual(preview.argv, [
    'data',
    'run',
    'game-users',
    '--team',
    target.teamId,
    '--game',
    target.gameId,
    '--from-date',
    input.fromDate,
    '--to-date',
    input.toDate,
    '--limit',
    '10',
    '--offset',
    '20',
    '--validate-only',
    '--format',
    'json',
  ])
  await assert.rejects(dry('data.run', { ...input, ...target }, root), { code: 'TARGET_CONFLICT' })
  assert.equal(fs.existsSync(path.join(root, '.lightfold')), false)
  const page = await dry(
    'versions.list',
    { page: 2, pageSize: 50, sort: ['-created_at'], filter: ['state=done'] },
    root,
  )
  assert.deepEqual(page.argv, [
    'versions',
    'list',
    '--game',
    target.gameId,
    '--filter',
    'state=done',
    '--sort=-created_at',
    '--page',
    '2',
    '--page-size',
    '50',
    '--format',
    'json',
  ])
  const reviews = await dry('reviews.list', { versionId: 'v-1' }, root)
  assert.ok(reviews.argv.includes('--fields'))
  assert.doesNotMatch(reviews.argv.join(' '), /message|url|created_by/)
  for (const changes of [
    { param: ['GAME_ID=other'] },
    { name: 'player-feedback' },
    { name: 'game-errors' },
    { name: 'team-gameplays' },
    { lastDays: 0 },
    { lastDays: undefined },
    { fromDate: '2025-12-01' },
    { lastDays: undefined, toDate: '2025-12-01', fromDate: '2025-12-10' },
    { limit: 0 },
    { offset: -1 },
    { raw: true },
    { yes: true },
  ])
    await assert.rejects(dry('data.run', { ...recipe, ...changes }), invalid)
  await assert.rejects(dry('versions.list', { gameId: '--help' }), { code: 'INVALID_TARGET' })
  await assert.rejects(dry('versions.list', { gameId: target.gameId, sort: ['--help'] }), invalid)
  await assert.rejects(
    dry('reviews.list', { gameId: target.gameId, filter: ['internal_notes=true'] }),
    invalid,
  )
})

test('自定义查询固定离线预检，阻断文件、管道和任意命令选项', async () => {
  const query = JSON.stringify({ from: 'table_update_times', select: [{ field: 'table_name' }] })
  const preflight = await dry('data.query', { query })
  assert.deepEqual(preflight.argv, ['data', 'query', '--query', query, '--validate-only', '--format', 'json'])
  for (const input of [
    { query, validateOnly: false },
    { query: '@secret.json' },
    { query: '-' },
    { query: '--help' },
    { query: '{} --raw' },
    { query, raw: true },
    { query, format: 'csv' },
    { query, output: 'local' },
  ])
    await assert.rejects(dry('data.query', input), invalid)
  await assert.rejects(dry('data.column', { table: 'dbt_p4d_users', column: '--format' }), invalid)
})

test('Poki 网络只允许核对过的目标和方法，拒绝刷新凭据及重定向', async () => {
  const calls = []
  const fake = (url, options) => calls.push([url, options.redirect])
  const url = 'https://devs-api.poki.io/games/game1/versions'
  const get = readOnlyFetch(fake, ['GET ' + url])
  await get(url + '?page=2', { redirect: 'follow' })
  await assert.rejects(get(url.replace('game1', 'game2')))
  await assert.rejects(get(url, { method: 'POST' }))
  await assert.rejects(get('https://auth.poki.io/auth/refresh', { method: 'POST' }))
  await assert.rejects(get('https://devs-api.poki.io/users/@me'))
  await assert.rejects(readOnlyFetch(fake, [])(url))
  assert.deepEqual(calls, [[url + '?page=2', 'manual']])
})

test('工程内工具、伪造版本与被替换的 Poki npm 入口均不启动', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-poki-tool-'))
  const home = process.env.HOME
  process.env.HOME = path.join(dir, 'isolated-home')
  fs.mkdirSync(process.env.HOME)
  t.after(() => {
    if (home === undefined) delete process.env.HOME
    else process.env.HOME = home
  })
  const old = process.env.PATH
  t.after(() => {
    process.env.PATH = old
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const bin = path.join(dir, 'bin'),
    marker = path.join(dir, 'ran')
  fs.mkdirSync(bin)
  fs.writeFileSync(
    path.join(bin, 'index.js'),
    'require("node:fs").writeFileSync(' + JSON.stringify(marker) + ',"")',
    { mode: 0o755 },
  )
  fs.symlinkSync('index.js', path.join(bin, 'poki'))
  process.env.PATH = bin
  await assert.rejects(live({ root: dir }), { code: 'MISSING_TOOL' })
  for (const [version, code] of [
    ['0.4.0', 'VERSION_MISMATCH'],
    ['0.3.0', 'SCHEMA_CHANGED'],
  ]) {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: '@poki/cli', version, bin: { poki: 'bin/index.js' } }),
    )
    await assert.rejects(live(), { code })
  }
  assert.equal(fs.existsSync(marker), false)
})
