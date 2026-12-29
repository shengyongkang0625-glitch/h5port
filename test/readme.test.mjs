import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { home, channels } from '../lib/core.mjs'

const text = fs.readFileSync(path.join(home,'README.md'),'utf8')
test('README 发行表列出全部渠道、每个原生动作和当前安装版本', () => {
  const keys = [...text.matchAll(/^\| [^|\n]+ `([a-z0-9]+)` \|/gm)].map(m=>m[1])
  assert.deepEqual(keys.sort(), Object.keys(channels).sort())
  for (const c of Object.values(channels))
    for (const name of c.native) assert.ok(text.includes(name), name)
  const version = JSON.parse(fs.readFileSync(path.join(home,'package.json'))).version
  assert.ok(text.includes('npm install -g ./lightfold-' + version + '.tgz'))
  assert.ok(text.includes('lightfold init --example --verify'))
  for (const file of ['README.en.md', 'docs/quick-start.md'])
    assert.ok(fs.readFileSync(path.join(home,file),'utf8').includes('lightfold-' + version + '.tgz'))
})

test('README 中的内部锚点和相对文档链接可达', () => {
  for (const [,href] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (href.startsWith('https://')) continue
    if (href.startsWith('#')) assert.ok(text.includes('id="' + href.slice(1) + '"'),href)
    else assert.ok(fs.existsSync(path.join(home,href.split('#')[0])),href)
  }
})
