import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eligible, newer, refresh } from '../lib/auto-update.mjs'

test('only successful project work is eligible for background maintenance', () => {
  for (const command of ['init', 'check', 'build', 'convert']) assert(eligible(command, {}, {}))
  for (const command of [undefined, 'schema', 'api', 'native', 'publish', 'inspect-artifact'])
    assert(!eligible(command, {}, {}))
  for (const env of [{ CI: 'true' }, { LIGHTFOLD_AUTO_UPDATE: '0' }, { NO_UPDATE_NOTIFIER: '1' },
    { npm_command: 'exec' }, { npm_config_offline: 'true' }, { NPM_CONFIG_OFFLINE: '1' }])
    assert(!eligible('init', {}, env))
  for (const flag of ['help', 'official', 'dry-run', 'execute']) assert(!eligible('check', { [flag]: true }, {}))
})

test('compare only strictly newer stable npm versions', () => {
  for (const v of ['0.44.10', '0.45.0', '1.0.0']) assert(newer('0.44.9', v))
  for (const v of ['0.44.9', '0.43.99', '1.0.0-rc.1', '01.0.0', '1.2.3+build', 'latest', null, '2.0.0 --force'])
    assert(!newer('0.44.9', v))
  assert(!newer('0.44.9-rc.1', '0.44.9'))
})

function fixture(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold global ')))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const modules = path.join(base, 'lib/node_modules')
  const root = path.join(modules, 'lightfold-cli')
  const link = path.join(base, 'bin/lightfold')
  const file = path.join(root, 'package.json')
  function write(dir, version) {
    fs.mkdirSync(path.join(dir, 'bin'), { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      name: 'lightfold-cli', version, bin: { lightfold: 'bin/lightfold.mjs' },
    }))
    fs.writeFileSync(path.join(dir, 'bin/lightfold.mjs'), version)
    return dir
  }
  write(root, '0.44.2')
  fs.mkdirSync(path.dirname(link))
  fs.symlinkSync(path.join(root, 'bin/lightfold.mjs'), link)
  const prepare = (tmp, version) => write(path.join(tmp, 'new'), version)
  return { root, modules, file, link, prepare, current: () => fs.readFileSync(link, 'utf8') }
}

const local = { skip: process.platform === 'win32' || process.getuid?.() === 0 }
test('global prefix lock, daily cooldown and superseded versions', local, async t => {
  const f = fixture(t)
  let requests = 0
  const lookup = async () => { requests++; return '0.44.3' }
  await Promise.all(Array.from({ length: 6 }, () => refresh(f.root, lookup, f.prepare)))
  assert.equal(f.current(), '0.44.3')
  assert.equal(fs.readFileSync(path.join(f.root, '.lightfold-update-check'), 'utf8'), '')
  await refresh(f.root, lookup, f.prepare)
  assert.equal(requests, 1)
  fs.utimesSync(path.join(f.root, '.lightfold-update-check'), 1, 1)
  await refresh(f.root, async () => '0.44.1', f.prepare)
  assert.equal(f.current(), '0.44.3')
  assert.deepEqual(fs.readdirSync(f.modules), ['lightfold-cli'])
})

test('skip linked sources, private builds, shared or read-only prefixes', local, async t => {
  const f = fixture(t)
  const lookup = () => assert.fail('must not query npm')
  for (const mode of [0o777, 0o500]) {
    fs.chmodSync(f.modules, mode)
    await refresh(f.root, lookup, f.prepare)
  }
  fs.chmodSync(f.modules, 0o700)
  fs.mkdirSync(path.join(f.modules, '.bin'))
  const localBin = path.join(f.modules, '.bin/lightfold')
  fs.symlinkSync(f.link, localBin)
  await refresh(f.root, lookup, f.prepare)
  fs.unlinkSync(localBin)
  const project = path.join(f.modules, '../package.json')
  fs.writeFileSync(project, '{}')
  await refresh(f.root, lookup, f.prepare)
  fs.unlinkSync(project)
  const pkg = JSON.parse(fs.readFileSync(f.file))
  fs.writeFileSync(f.file, JSON.stringify({ ...pkg, private: true }))
  await refresh(f.root, lookup, f.prepare)
  fs.writeFileSync(f.file, JSON.stringify(pkg))
  fs.renameSync(f.root, f.root + '-src')
  fs.symlinkSync(f.root + '-src', f.root)
  await refresh(f.root, lookup, f.prepare)
})

test('do not replace an installation changed by the user during download', local, async t => {
  const f = fixture(t)
  await refresh(f.root, async () => '0.44.3', (tmp, v) => {
    fs.renameSync(f.root, f.root + '-old')
    fs.cpSync(f.root + '-old', f.root, { recursive: true })
    return f.prepare(tmp, v)
  })
  assert.equal(f.current(), '0.44.2')
})

test('network, staging and swap failures preserve the old executable', local, async t => {
  for (const fault of ['offline', 'npm', 'rename']) {
    const f = fixture(t)
    if (fault === 'rename') {
      const rename = fs.renameSync
      t.mock.method(fs, 'renameSync', (a, b) => {
        if (path.basename(a) === 'new') throw Error('rename')
        return rename(a, b)
      })
    }
    await assert.rejects(refresh(f.root, async () => {
      if (fault === 'offline') throw Error('offline')
      return '0.44.3'
    }, (tmp, v) => {
      if (fault === 'npm') throw Error('npm')
      return f.prepare(tmp, v)
    }), new RegExp(fault))
    assert.equal(f.current(), '0.44.2')
    assert.equal(fs.readFileSync(path.join(f.root, '.lightfold-update-check'), 'utf8'), 'retry')
    assert.deepEqual(fs.readdirSync(f.modules), ['lightfold-cli'])
    await refresh(f.root, () => assert.fail('retry loop'), f.prepare)
  }
})
