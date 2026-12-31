import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { archive, home } from '../lib/core.mjs'

function trial(t, env = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-en-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  const run = (status, ...args) => {
    const res = spawnSync(process.execPath, [path.join(home, 'bin/lightfold.mjs'), ...args], {
      cwd, encoding: 'utf8', timeout: 60000, env: { ...process.env, ...env, NODE_NO_WARNINGS: '1' },
    })
    assert.equal(res.status, status, res.stderr + res.stdout)
    return res
  }
  return { cwd, run }
}

test('English example builds without running game code and check requires explicit verification', (t) => {
  const { cwd, run } = trial(t)
  const { stdout } = run(0, 'init', '--example', '--en')
  assert.match(stdout, /Built 4\/4.*Game code was not run/)
  assert.match(stdout, /Review warnings in report\.json for .*WeChat/)
  assert.doesNotMatch(stdout, /[\u4e00-\u9fff]/)
  const report = stdout.match(/(.+report\.json)/)[1]
  assert.equal(JSON.parse(fs.readFileSync(path.join(cwd, report))).verificationRequested, false)
  const existing = run(1, 'init', '--example', '--en')
  assert.match(existing.stderr, /already exists.*check --verify --en --root lightfold-example.*--out/)
  assert.equal(fs.readdirSync(path.join(cwd, 'lightfold-example', 'delivery')).length, 1)
})

test('A private dashboard never changes the four game packages', (t) => {
  const { run } = trial(t)
  const { root } = JSON.parse(run(0, '--example', '--json').stdout)
  const builds = () => JSON.parse(run(0, 'build', '--root', root, '--json').stdout)
    .results.map(({ channel, sha256 }) => [channel, sha256]).sort()
  const before = builds()
  assert.equal(before.length, 4)
  const report = JSON.parse(run(0, 'dashboard', '--root', root, '--no-open', '--json').stdout)
  assert.equal(report.source, 'live')
  assert.match(fs.readFileSync(report.path, 'utf8'), /Beacon Bay/)
  assert.deepEqual(builds(), before)
})

test('English file guidance preserves other diagnostics and keeps JSON and default output unchanged', (t) => {
  const { cwd, run } = trial(t)
  assert.match(run(1, 'init', 'missing.zip', '--en').stderr, /not found.*--example --en/)
  assert.match(run(1, 'check', '--verify', '--en').stderr, /lightfold\.json.*--root/)
  fs.writeFileSync(path.join(cwd, 'bad.zip'), 'invalid')
  const raw = JSON.parse(run(1, 'init', 'bad.zip', '--json').stdout).error
  assert.match(raw, /ZIP 目录/)
  assert.match(run(1, 'init', 'bad.zip', '--en').stderr, /Damaged ZIP/)
  const json = run(0, 'init', '--example', '--en', '--json')
  assert.equal(json.stderr, '')
  const report = JSON.parse(json.stdout)
  assert.deepEqual(report, JSON.parse(fs.readFileSync(path.join(cwd, report.root, report.manifest))))
  assert.match(run(0, 'init', '--example', '--out', 'default').stdout, /Lightfold.*Beacon Bay/)
})

test('English verification builds the ZIP and checks first frames', { skip: process.env.LIGHTFOLD_TEST_CHROME !== '1' }, (t) => {
  const { cwd, run } = trial(t)
  const page = fs.readFileSync(path.join(home, 'starter/example.html'))
  fs.writeFileSync(path.join(cwd, 'game.zip'), archive(new Map([['index.html', page]])))
  const { stdout } = run(0, 'init', './game.zip', '--verify', '--en')
  assert.match(stdout, /Built 4\/4.*First frames 4\/4/)
  assert.match(stdout, /game-port\/delivery\/.+\/report\.json/)
  const second = run(0, 'check', '--verify', '--en', '--root', 'game-port')
  assert.match(second.stdout, /First frames 4\/4/)
  assert.notEqual(stdout.match(/.+report\.json/)[0], second.stdout.match(/.+report\.json/)[0])
})

test('English catalog summaries, offline plans and rejections preserve the machine contract', (t) => {
  const { run, cwd } = trial(t)
  const call = (status, ...args) => JSON.parse(run(status, ...args, '--json').stdout)
  const chinese = /[一-龥]/
  const english = call(0, 'schema', '--stage', 'all', '--en')
  const original = call(0, 'schema', '--stage', 'all')
  assert.doesNotMatch(JSON.stringify(english), chinese)
  assert.equal(english.items.length, original.items.length)
  const contract = ({ description, reason, ...rest }) => rest
  assert.deepEqual(english.items.map(contract), original.items.map(contract))
  assert.ok(call(0, 'schema', 'taptap.cli', '--en', '--search', 'structure offline')
    .items.some((m) => m.name === 'taptap.cli.check-h5-package'))
  for (const args of [['schema'], ['channels'], ['api', '--help'], ['init', '--help'], ['schema', 'toy.update']])
    assert.doesNotMatch(run(0, ...args, '--en').stdout, chinese)
  const args = ['api', 'toy.update', '--input']
  for (const yes of [false, true]) {
    const input = JSON.stringify({ id: '101', path: './dist', yes })
    const plan = call(0, ...args, input, '--dry-run', '--en')
    assert.deepEqual(plan, call(0, ...args, input, '--dry-run'))
    assert.equal(plan.maySubmit, yes)
  }
  const bad = call(1, '--en', ...args, '{"id":101,"path":"./dist"}', '--dry-run')
  assert.equal(bad.receipt.state, 'rejected')
  assert.deepEqual(bad.fields, ['id'])
  assert.doesNotMatch(JSON.stringify(bad), chinese)
  assert.doesNotMatch(call(1, 'inspect-artifact', 'taptap', '--file', 'game.zip', '--en').error, chinese)
  assert.deepEqual(fs.readdirSync(cwd), [])
})

test('English intake preserves filenames, warns about partial builds and prints the actual safe check path', (t) => {
  const { cwd, run } = trial(t, { PATH: '' })
  const name = 'Web Game'
  fs.mkdirSync(path.join(cwd, name))
  fs.writeFileSync(path.join(cwd, name, 'index.html'), '<title>Game</title><button>Start</button><script>let points=0</script>')
  const first = run(2, name, '--en')
  assert.match(first.stdout, /Built 2\/4/)
  assert.match(first.stdout, /Canvas.*--to taptap,bilibili/)
  assert.match(first.stdout, /check --root 'Web Game-port' --to taptap,bilibili --en --json/)
  assert.doesNotMatch(first.stdout, /[一-龥]/)
  const retry = first.stdout.match(/(--to taptap,bilibili --out \.\/web-only)/)
  assert.ok(retry)
  assert.match(run(0, name, '--en', ...retry[1].split(' ')).stdout, /Built 2\/2/)
  assert.match(run(2, name, '--out', 'cn').stdout, /--to taptap,bilibili --out \.\/web-only/)
  const result = JSON.parse(run(2, name, '--en', '--out', 'new', '--json').stdout)
  assert.equal(result.items.filter((i) => i.code === 'CANVAS_REQUIRED').length, 2)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.resolve(cwd, result.root, result.manifest))), result)
  const missing = JSON.parse(run(1, 'check', '--root', 'wrong', '--en', '--json').stdout)
  assert.equal(missing.code, 'INVALID_PROJECT')
  assert.match(missing.error, /--root/)
  const input = JSON.parse(run(0, '--example', '--en', '--json').stdout)
  assert.doesNotMatch(JSON.stringify(input), /[一-龥]/)
  assert.doesNotMatch(run(0, 'check', '--root', input.root, '--en', '--json').stdout, /[一-龥]/)
  const plan = run(2, 'publish', '--root', input.root, '--en', '--json').stdout
  assert.doesNotMatch(plan, /[一-龥]/)
  const toy = JSON.parse(plan).results.find((row) => row.channel === 'bilibili')
  assert.equal(toy.blockers[0].code, 'MISSING_TOOL')
  assert.match(toy.blockers[0].message, /Install toy on PATH/)
  assert.deepEqual(toy.issues, toy.blockers.map((b) => b.message))
})

test('npx follow-up and recovery commands use latest in both languages', (t) => {
  const { run } = trial(t, { npm_command: 'exec' })
  const prefix = 'npx -y lightfold-cli@latest'
  const failed = run(1, './Missing Game.html', '--en')
  assert.ok(failed.stderr.includes(prefix + ' init --example --en'))
  assert.ok(run(1, 'init', '.', '--en').stderr.includes(prefix + ' init'))
  assert.ok(run(0, '--example', '--en').stdout.includes(prefix + ' check --root lightfold-example --en --json'))
  assert.ok(run(1, '--example').stderr.includes(prefix + ' check --verify --root lightfold-example'))
  assert.ok(run(0, '--example', '--out', 'demo').stdout.includes(prefix + ' check --root demo --json'))
})

test('direct CLI follow-up and recovery commands keep the installed binary', (t) => {
  const { run } = trial(t, { npm_command: '' })
  assert.match(run(0, '--example').stdout, /复查已生成的包  lightfold check --root lightfold-example --json/)
  assert.match(run(1, 'missing.zip', '--en').stderr, /try lightfold init --example --en/)
})
