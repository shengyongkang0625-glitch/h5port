import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { archive, home } from '../lib/core.mjs'

function trial(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-en-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  const run = (status, ...args) => {
    const res = spawnSync(process.execPath, [path.join(home, 'bin/lightfold.mjs'), ...args], {
      cwd, encoding: 'utf8', timeout: 60000, env: { ...process.env, NODE_NO_WARNINGS: '1' },
    })
    assert.equal(res.status, status, res.stderr + res.stdout)
    return res
  }
  return { cwd, run }
}

test('English example builds without running game code and check requires explicit verification', (t) => {
  const { cwd, run } = trial(t)
  assert.match(run(0, '--help').stdout, /init --example --en/)
  const { stdout, stderr } = run(0, 'init', '--example', '--en')
  assert.match(stderr, /Building local packages/)
  assert.match(stdout, /Built 4\/4.*Game code was not run/)
  assert.match(stdout, /check --verify --root harbor-port --en/)
  assert.doesNotMatch(stdout, /[\u4e00-\u9fff]/)
  const report = stdout.match(/Local report \(EN\)\s+(.+compare\.en\.html)/)[1]
  assert.match(fs.readFileSync(path.join(cwd, report), 'utf8'), /<html lang="en">/)
  const existing = run(1, 'init', '--example', '--en')
  assert.match(existing.stderr, /already exists.*check --verify --en --root harbor-port.*--out/)
  assert.match(run(1, 'check', '--root', 'harbor-port', '--en').stderr, /check --verify --en/)
  assert.match(JSON.parse(run(1, 'check', '--en', '--json').stdout).error, /check --verify --en/)
  assert.equal(fs.readdirSync(path.join(cwd, 'harbor-port', 'delivery')).length, 1)
})

test('English file guidance preserves other diagnostics and keeps JSON and default output unchanged', (t) => {
  const { cwd, run } = trial(t)
  assert.match(run(1, 'init', 'missing.zip', '--en').stderr, /not found.*--example --en/)
  assert.match(run(1, 'check', '--verify', '--en').stderr, /h5port\.json.*--root/)
  fs.writeFileSync(path.join(cwd, 'bad.zip'), 'invalid')
  const raw = JSON.parse(run(1, 'init', 'bad.zip', '--json').stdout).error
  assert.ok(run(1, 'init', 'bad.zip', '--en').stderr.includes(raw))
  const json = run(0, 'init', '--example', '--en', '--json')
  assert.equal(json.stderr, '')
  const report = JSON.parse(json.stdout)
  assert.deepEqual(report, JSON.parse(fs.readFileSync(path.join(cwd, report.root, report.manifest))))
  assert.match(run(0, 'init', '--example', '--out', 'default').stdout, /Lightfold.*Beacon Bay/)
})

test('English verification builds the ZIP and checks first frames', { skip: process.env.H5PORT_TEST_CHROME !== '1' }, (t) => {
  const { cwd, run } = trial(t)
  const page = fs.readFileSync(path.join(home, 'starter/harbor.html'))
  fs.writeFileSync(path.join(cwd, 'game.zip'), archive(new Map([['index.html', page]])))
  const { stdout, stderr } = run(0, 'init', './game.zip', '--verify', '--en')
  assert.match(stderr, /Checking first frames/)
  assert.match(stdout, /Built 4\/4.*First frames 4\/4/)
  assert.match(stdout, /game-port\/delivery\/.+\/compare\.en\.html/)
  const second = run(0, 'check', '--verify', '--en', '--root', 'game-port')
  assert.match(second.stdout, /First frames 4\/4/)
  assert.notEqual(stdout.match(/.+compare\.en\.html/)[0], second.stdout.match(/.+compare\.en\.html/)[0])
})
