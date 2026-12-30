import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { catalog, invoke } from '../lib/api.mjs'
import { archive, hash, home } from '../lib/core.mjs'
import { hasInlineScript } from '../lib/dynamic/minitool-check.cjs'

const run = (action, input = {}, opts = {}) => invoke('redminitool.' + action, { input, ...opts })
const dryRun = { dryRun: true }
const project = { root: home, dryRun: true }
const invalid = { code: 'INVALID_ARGUMENT' }
const preview = { pkgFileId: 'sample', md5: 'a'.repeat(32) }
const edit = { appId: 'local-app', appName: 'sample', slogan: 'demo', iconFileId: 'sampleIcon' }
const submit = { ...preview, ...edit, version: '1.0.0', coverFileId: 'cover', categories: ['sample'] }
const fixture = (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-local-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('Xiaohongshu catalog separates tools, preflights and mini-game APIs', async () => {
  const all = await catalog('xhs')
  assert.deepEqual(
    all.providers.map((p) => [p.prefix, p.total, p.callable]),
    [
      ['xiaohongshu.minitool', 36, 21],
      ['xiaohongshu.xmc', 8, 2],
      ['xiaohongshu.api', 2, 0],
    ],
  )
  assert.equal((await catalog('', { search: '小红书' })).total, all.total)
  assert.equal((await catalog('xhs', { risk: 'preflight', callable: true })).total, 4)
  assert.equal((await catalog('minitool', { risk: 'read', callable: true })).total, 13)
  for (const alias of ['redminitool', 'red-minitool', 'minitool', 'xhs-minitool', 'xhs.minitool'])
    assert.equal((await catalog(alias + '.list')).name, 'xiaohongshu.minitool.list')
  for (const m of all.items.filter((m) => !m.callable)) {
    for (const dryRun of [false, true]) await assert.rejects(invoke(m.name, { dryRun }), { code: m.status })
  }
})

test('Native documents take topic keys only. No redirect, custom URL, headers or flags', async () => {
  assert.deepEqual((await run('docs.get', { topics: ['h5.zip', 'api.leaderboard'] }, dryRun)).argv, [
    'docs',
    'get',
    'h5.zip',
    'api.leaderboard',
    '--json',
  ])
  assert.equal((await run('docs.get', { topic: 'h5.zip' }, dryRun)).offline, false)
  assert.equal((await run('docs.urls', {}, dryRun)).offline, true)
  for (const args of [
    {},
    { topic: '--help' },
    { topic: 'a/../b' },
    { topic: 'https://example.org' },
    { topic: 'a', topics: ['b'] },
    { topics: [] },
    { topics: ['a', '--env'] },
    { topic: 'a', origin: 'example.org' },
  ])
    await assert.rejects(run('docs.get', args, dryRun), invalid)

  const mock = async (url, options) => ({ url, options })
  const previous = globalThis.fetch
  try {
    globalThis.fetch = mock
    await import('../lib/dynamic/minitool-docs.mjs')
    const base = 'https://miniapp-sandbox.xiaohongshu.com/minitool/guide/'
    const url = base + 'docs/h5-zip.md'
    const { options } = await fetch(url, { headers: { cookie: 'ignored' }, redirect: 'follow' })
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers, undefined)
    for (const bad of [
      url + '?a=b',
      base + 'docs/../foo.md',
      base + 'setup.js',
      url.replace('.com/', '.com.example.org/'),
    ])
      assert.throws(() => fetch(bad))
    assert.throws(() => fetch(url, { method: 'POST' }))
  } finally {
    globalThis.fetch = previous
  }
})

test('Plans require the native project, fixed identity and approved GET paths', async (t) => {
  const dir = fixture(t)
  const link = path.join(dir, 'project')
  fs.symlinkSync(home, link)
  for (const [action, route] of [
    ['config', 'config'],
    ['list', 'list'],
    ['status', 'detail'],
    ['history', 'history_version'],
    ['auth.status', null],
  ]) {
    const input = ['status', 'history'].includes(action) ? { appId: 'demo' } : {}
    const info = await catalog('redminitool.' + action)
    assert.equal(info.rootMode, 'native-project')
    assert.equal(info.auth.refresh, false)
    await assert.rejects(run(action, input, dryRun), invalid)
    await assert.rejects(run(action, input, { ...dryRun, root: link }), { code: 'INVALID_PROJECT' })
    const plan = await run(action, input, project)
    assert.equal(plan.executed, false)
    assert.equal(plan.offline, !route)
    assert.deepEqual(plan.gate.slice(0, 3), ['agent-management', 'status', '--project'])
    if (route)
      assert.deepEqual(plan.http, {
        method: 'GET',
        host: 'edith.xiaohongshu.com',
        path: '/api/sns/v2/creator/red_app/third/' + route,
      })
    for (const field of ['source', 'token', 'auth', 'uri', 'env', 'headers', 'refresh', 'project'])
      await assert.rejects(run(action, { ...input, [field]: 'override' }, project), invalid)
  }
  for (const args of [{ pageNum: 0 }, { pageSize: 101 }, { pageSize: 0.5 }])
    await assert.rejects(run('list', args, project), invalid)
  for (const key of ['REDMINITOOL_ENV', 'REDMINITOOL_API_URI', 'REDMINITOOL_SOURCE', 'REDMINITOOL_HOME']) {
    const old = process.env[key]
    try {
      process.env[key] = 'non-default'
      await assert.rejects(run('list', {}, project), { code: 'TARGET_CONFLICT' })
    } finally {
      if (old === undefined) delete process.env[key]
      else process.env[key] = old
    }
  }
})

test('Preflight plans never receive credentials or take a write path', async () => {
  for (const [action, input] of [
    ['upload', { file: '/example/game.zip' }],
    ['preview', preview],
    ['edit', edit],
    ['submit', submit],
  ]) {
    const plan = await run(action + '-check', input, dryRun)
    assert.equal(plan.executed, false)
    assert.equal(plan.offline, true)
    assert.match(plan.sdk, /minitool-core@/)
    assert.ok(plan.note.includes('--dry-run'))
    assert.equal(plan.argv, undefined)
    await assert.rejects(run(action + '-check', { ...input, token: 'blocked' }, dryRun), invalid)
    await assert.rejects(run(action + '-check', { ...input, source: 'override' }, dryRun), invalid)
    if (['edit', 'submit'].includes(action))
      {
        await assert.rejects(run(action, input, dryRun), invalid)
        const p = await run(action, { ...input, project: home }, dryRun)
        assert.equal(p.executed, false)
        assert.equal(p.maySubmit, action === 'submit')
        assert.equal(p.request.steps.length, action === 'submit' ? 2 : 1)
        await assert.rejects(run(action, { ...input, project: home, paySetting: { payMode: 0 } }, dryRun), invalid)
      }
    else await assert.rejects(run(action, input), { code: 'EXECUTE_REQUIRED' })
  }
  for (const input of [{ file: './z.zip' }, { file: '/file.png' }, { file: '/test.zip', type: 'other' }])
    await assert.rejects(run('upload-check', input, dryRun), invalid)
  for (const input of [
    { categories: [] },
    { paySetting: { payMode: 2 } },
    { rewardAbility: { url: 'redirect' } },
  ])
    await assert.rejects(run('submit-check', { ...submit, ...input }, dryRun), invalid)
})

test('MiniTool entry rejects inline boot code while accepting external scripts and inert data', () => {
  const valid = [
    '<!-- <script>example()</script> -->',
    '<style>p::before { content: "<script>example()</script>" }</style>',
    '<textarea><script>example()</script></textarea>',
    '<div title="> <script>example()</script>"></div>',
    '<script type="application/json">{"text":"<script>"}</script>',
    "<script type='application/ld+json'>{}</script>",
    '<script type=text/plain>template</script>',
    '<script>  \n</script>',
    '<script defer src="./play.js"></script>',
    '<SCRIPT SRC=./boot.js type=module></SCRIPT>',
  ].join('\n')
  assert.equal(hasInlineScript(valid), false)
  for (const code of [
    '<script>startGame()</script>',
    '<ScRiPt\nTyPe="module">startGame()</sCRipt >',
    '<script type=text/javascript>startGame()</script>',
    '<script type="application/javascript" data-src="ignored">startGame()</script>',
    '<script data-note="src=x > y">startGame()</script>',
  ])
    assert.equal(hasInlineScript(valid + code), true, code)
})

// Opt-in real SDK regression. Deliberately no login, managed project or online requests.
if (process.env.LIGHTFOLD_TEST_MINITOOL_MODULES)
  test('Installed redminitool runs in a fresh home and checks only isolated copies', (t) => {
    const dir = fixture(t)
    const modules = fs.realpathSync(process.env.LIGHTFOLD_TEST_MINITOOL_MODULES)
    const invokeCLI = (method, input, root) => {
      const args = [
        path.join(home, 'bin/lightfold.mjs'),
        'api',
        'redminitool.' + method,
        '--json',
        '--input',
        JSON.stringify(input),
        ...(root ? ['--root', root] : []),
      ]
      const opts = {
        cwd: dir,
        env: {
          HOME: dir,
          PATH: path.dirname(process.execPath) + path.delimiter + path.join(modules, '.bin'),
          NODE_NO_WARNINGS: '1',
        },
        encoding: 'utf8',
      }
      try {
        return JSON.parse(execFileSync(process.execPath, args, opts))
      } catch (e) {
        return JSON.parse(e.stdout)
      }
    }
    const file = path.join(dir, 'site.zip')
    const pkg = (html) =>
      archive(
        new Map([
          ['index.html', Buffer.from(html)],
          ['play.js', Buffer.from('function startGame() {}')],
        ]),
      )
    const good = pkg('<script type="application/json">{}</script><script src="./play.js"></script>')
    fs.writeFileSync(file, good)
    const result = invokeCLI('upload-check', { file })
    assert.equal(result.data?.sha256, hash(good), JSON.stringify(result))
    assert.equal(result.data.scope, 'file-only')
    assert.deepEqual(Object.keys(result.data).sort(), [
      'format',
      'md5',
      'scope',
      'sha256',
      'size',
      'type',
      'valid',
    ])
    assert.deepEqual(fs.readFileSync(file), good)
    const bad = pkg('<script src="./play.js"></script><script>startGame("PRIVATE_CONTENT")</script>')
    fs.writeFileSync(file, bad)
    const blocked = invokeCLI('upload-check', { file })
    assert.equal(blocked.code, 'INLINE_SCRIPT', JSON.stringify(blocked))
    assert.match(blocked.error, /index\.html.*内联脚本/)
    assert.doesNotMatch(JSON.stringify(blocked), /PRIVATE_CONTENT|startGame/)
    assert.deepEqual(fs.readFileSync(file), bad)
    const link = path.join(dir, 'alias.zip')
    fs.symlinkSync(file, link)
    assert.equal(invokeCLI('upload-check', { file: link }).code, 'INVALID_ARGUMENT')
    fs.writeFileSync(file, archive(new Map([['sub/index.html', Buffer.from('demo')]])))
    assert.match(invokeCLI('upload-check', { file }).error, /index.html/)
    for (const [name, input] of [
      ['preview', preview],
      ['edit', edit],
      ['submit', submit],
    ])
      assert.equal(invokeCLI(name + '-check', input).data?.scope, 'parameters-only')
    assert.deepEqual(invokeCLI('preview-check', { ...preview, version: 'bad' }).fields, ['version'])
    assert.equal(
      invokeCLI('submit-check', { ...submit, paySetting: { payMode: 1 } }).code,
      'PREFLIGHT_FAILED',
    )
    assert.equal(invokeCLI('agent-management.status', {}, dir).data?.agentManagement, 'off')
    assert.equal(invokeCLI('list', {}, dir).code, 'CAPABILITY_DISABLED')
    assert.deepEqual(fs.readdirSync(dir).sort(), ['alias.zip', 'site.zip'])
  })
