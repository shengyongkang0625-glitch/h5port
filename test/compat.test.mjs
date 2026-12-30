import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { collectFiles, project } from '../lib/core.mjs'
import { compile } from '../lib/build.mjs'
import { open } from '../lib/store.mjs'
import { setting, privateSetting, toolCache } from '../lib/compat.mjs'

function fixture(t, name = 'h5port.json') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-project-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'web'))
  fs.writeFileSync(path.join(root, name), JSON.stringify({
    name: 'Example', id: 'sample', version: '1.0.0', orientation: 'portrait', portable: true,
    source: 'web', channels: { taptap: {}, wechat: {} },
  }))
  return root
}

test('opening a legacy project keeps a single manifest and ledger, ambiguous state fails closed', (t) => {
  const root = fixture(t)
  const state = path.join(root, '.h5port', 'sample')
  assert.equal(project(root, undefined, { initState: false }).state, state)
  assert.ok(!fs.existsSync(state))
  assert.equal(project(root).state, state)
  assert.ok(!fs.existsSync(path.join(root, '.lightfold')))
  assert.ok(!fs.existsSync(path.join(root, 'lightfold.json')))
  fs.copyFileSync(path.join(root, 'h5port.json'), path.join(root, 'lightfold.json'))
  assert.throws(() => project(root), /两份工程/)
  fs.unlinkSync(path.join(root, 'h5port.json'))
  assert.equal(project(root).state, state)
  fs.mkdirSync(path.join(root, '.lightfold'))
  assert.throws(() => project(root), /两份发行状态/)
})

test('legacy names are accepted only for existing inputs, never copied to new web or mini games', (t) => {
  const root = fixture(t, 'lightfold.json')
  const p = project(root)
  assert.equal(p.state, path.join(root, '.lightfold', 'sample'))
  const db = open(p)
  try {
    for (const legacy of [true, false]) {
      const sdk = legacy ? 'H5Port' : 'Lightfold'
      const prefix = legacy ? 'h5port' : 'lightfold'
      fs.writeFileSync(path.join(p.src, 'index.html'),
        '<canvas></canvas><script>window.' + sdk + '.track("ready");window.addEventListener("' + prefix + ':start",()=>{})</script>')
      for (const channel of ['taptap', 'wechat']) {
        const { files } = compile(p, db, channel)
        const api = files.get(channel === 'wechat' ? 'lightfold-runtime.js' : 'lightfold.js').toString()
        assert.match(api, /Lightfold/)
        assert.match(api, /lightfold:start/)
        assert.equal(api.includes('H5Port'), legacy)
        assert.equal(api.includes('h5port:start'), legacy)
        if (!legacy) for (const [name, bytes] of files) assert.doesNotMatch(name + bytes, /harbor|h5port/i)
      }
    }
  } finally { db.close() }
  for (const name of ['H5Port.JSON', 'lightfold.json']) {
    const f = path.join(p.src, name)
    fs.writeFileSync(f, '{}')
    assert.throws(() => collectFiles(p.src), /敏感文件/)
    fs.unlinkSync(f)
  }
})

test('credentials never mix prefixes inside an account and cache selection is per tool', (t) => {
  for (const k of ['WX_', 'TT_']) {
    const legacy = { ['H5PORT_' + k + 'TOKEN']: 'old' }
    assert.equal(setting(k + 'TOKEN', legacy), 'old')
    assert.equal(setting(k + 'TOKEN', { ...legacy, ['LIGHTFOLD_' + k + 'APP_ID']: 'new' }), undefined)
    for (const prefix of ['H5PORT_', 'LIGHTFOLD_']) assert.ok(privateSetting(prefix + k + 'TOKEN'))
  }
  const home = fixture(t)
  fs.mkdirSync(path.join(home, '.h5port/tools/a'), { recursive: true })
  assert.equal(toolCache(home, 'a'), '.h5port')
  assert.equal(toolCache(home, 'b'), '.lightfold')
  fs.mkdirSync(path.join(home, '.lightfold/tools/a'), { recursive: true })
  assert.equal(toolCache(home, 'a'), '.lightfold')
})
