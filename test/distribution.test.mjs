import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { home, json } from '../lib/core.mjs'

const pkg = json(resolve(home,'package.json'))
const read = f => readFileSync(resolve(home, f), 'utf8')
test('固定版本安装入口、权限保护和试用包版本一致', () => {
  assert.equal(pkg.private, true)
  assert.equal(pkg.version, json(resolve(home,'package-lock.json')).packages[''].version)
  assert.deepEqual(Object.keys(pkg.scripts).sort(), ['dist', 'test'])
  assert.ok(pkg.files.includes('NOTICE.md') && pkg.files.includes('README.en.md'))
  for (const f of ['README.md', 'README.en.md', 'docs/install.md']) {
    const text = read(f)
    const link = pkg.homepage.split('#')[0] + '/releases/download/v' + pkg.version + '/lightfold-' + pkg.version + '.tgz'
    const first = text.match(/^npm install -g .+$/m)?.[0]
    assert.equal(first, 'npm install -g --ignore-scripts --allow-remote=root ' + link, f)
    assert.ok(text.includes('/releases/tag/v' + pkg.version), f)
    assert.ok(text.includes('npm install -g ./lightfold-' + pkg.version + '.tgz --ignore-scripts'), f)
  }
  assert.ok(read('scripts/trial.md').includes('./lightfold-{version}.tgz'))
})
test('打包说明无过期安装文件，所有相对链接均可达', () => {
  for (const f of ['README.md', 'README.en.md','NOTICE.md', ...readdirSync(resolve(home,'docs')).filter(f=>f.endsWith('.md')).map(f=>'docs/'+f)]) {
    const text = read(f)
    for (const [,v] of text.matchAll(/lightfold-([\d.]+(?:-rc\.\d+)?)\.tgz/g)) assert.equal(v,pkg.version,f)
    for (const [,href] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:https?:|#)/.test(href)) continue
      assert.ok(existsSync(resolve(home, dirname(f), href.split('#')[0])), f + ' ' + href)
    }
  }
})

test('Lightfold uses the same executable, repository and release name in both languages', () => {
  const root = json(resolve(home, 'package-lock.json')).packages['']
  const url = 'https://github.com/shengyongkang0625-glitch/lightfold'
  assert.equal(pkg.name, 'lightfold')
  assert.deepEqual(pkg.bin, { lightfold: 'bin/lightfold.mjs' })
  assert.equal(root.name, pkg.name)
  assert.deepEqual(root.bin, pkg.bin)
  assert.ok(read(pkg.bin.lightfold).startsWith('#!/usr/bin/env node'))
  assert.equal(pkg.repository.url, 'git+' + url + '.git')
  assert.equal(pkg.homepage, url + '#readme')
  assert.equal(pkg.bugs.url, url + '/issues')
  for (const f of ['README.md', 'README.en.md']) {
    const guide = read(f)
    assert.match(guide, /^# Lightfold\s/)
    assert.ok(guide.includes(url + '/releases/download/v' + pkg.version + '/Lightfold-' + pkg.version + '-trial.zip'), f)
    assert.match(guide, /^lightfold init ".\/game\.zip" --verify(?: --en)?$/m)
    assert.doesNotMatch(guide, /^(?:npx )?h5port\s/m)
  }
})
