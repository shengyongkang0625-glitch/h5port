import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { catalog, invoke } from '../lib/api.mjs'

const method = 'wechat.ci.get-compiled-result'

function isolated(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lf-wx-ci-')))
  const before = { HOME: process.env.HOME, PATH: process.env.PATH }
  t.after(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const root = path.join(dir, 'game')
  fs.mkdirSync(root)
  fs.writeFileSync(path.join(root, 'game.js'), 'const score = 1')
  fs.writeFileSync(path.join(root, 'game.json'), '{}')
  fs.writeFileSync(path.join(root, 'project.config.json'), '{"compileType":"game","appid":"touristappid"}')
  process.env.HOME = process.env.PATH = dir
  return { dir, root, tool: path.join(dir, 'miniprogram-ci') }
}

test('WeChat CI discovery and preflight reject an altered SDK with the right package version', async (t) => {
  const { dir, root, tool } = isolated(t)
  const pkg = path.join(dir, 'node_modules', 'miniprogram-ci')
  for (const sub of ['bin', 'dist']) fs.mkdirSync(path.join(pkg, sub), { recursive: true })
  const bin = path.join(pkg, 'bin', 'miniprogram-ci.js')
  const marker = path.join(dir, 'loaded')
  const source = 'require("node:fs").writeFileSync(' + JSON.stringify(marker) + ', "bad")'
  fs.writeFileSync(bin, source, { mode: 0o700 })
  fs.symlinkSync(bin, tool)
  fs.writeFileSync(path.join(pkg, 'dist', 'index.js'), source)
  fs.writeFileSync(
    path.join(pkg, 'package.json'),
    JSON.stringify({ name: 'miniprogram-ci', version: '2.1.31', main: 'dist/index.js' }),
  )
  const invalid = { code: 'SCHEMA_CHANGED' }
  await assert.rejects(catalog(method, { installed: true }), invalid)
  await assert.rejects(invoke(method, { root }), invalid)
  assert.equal(fs.existsSync(marker), false)
})

const binary = process.env.LIGHTFOLD_TEST_WECHAT_CI
test('the verified WeChat CI npm entry on PATH compiles offline without a private cache', {
  skip: !binary,
}, async (t) => {
  const { dir, root, tool } = isolated(t)
  fs.symlinkSync(fs.realpathSync(binary), tool)
  assert.equal((await catalog(method, { installed: true })).callable, true)
  const result = await invoke(method, { root })
  assert.equal(result.data.compiled, true)
  assert.equal(result.data.level, 'offline-compile')
  assert.equal(fs.existsSync(path.join(dir, '.lightfold')), false)
})
