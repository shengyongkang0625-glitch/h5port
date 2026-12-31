import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { home, json, read } from '../lib/core.mjs'

const pkg = json(resolve(home, 'package.json'))
const lock = json(resolve(home, 'package-lock.json'))
const guides = ['README.md', 'README.en.md']
const docs = readdirSync(resolve(home, 'docs')).filter(f => f.endsWith('.md')).map(f => 'docs/' + f)

test('本地发行清单限制打包范围并保留源码防误发布设置', () => {
  assert.equal(pkg.private, true)
  assert.equal(pkg.publishConfig, undefined)
  assert.deepEqual(pkg.scripts, { test: 'node --test test/*.test.mjs', dist: 'node scripts/dist.mjs' })
  assert.deepEqual([...pkg.files].sort(), ['bin', 'lib', 'runtime', 'starter', 'docs', ...guides, 'NOTICE.md'].sort())
  for (const file of [...pkg.files, 'scripts/dist.mjs', pkg.main]) assert.ok(existsSync(resolve(home, file)), file)
  assert.equal(pkg.main, './lib/api.mjs')
})

test('包名、版本、命令入口与锁文件和实际 CLI 一致', () => {
  assert.equal(pkg.name, 'lightfold-cli')
  assert.deepEqual(pkg.bin, { lightfold: 'bin/lightfold.mjs' })
  for (const manifest of [lock, lock.packages['']]) {
    assert.equal(manifest.name, pkg.name)
    assert.equal(manifest.version, pkg.version)
  }
  assert.deepEqual(lock.packages[''].bin, pkg.bin)
  const bin = resolve(home, pkg.bin.lightfold)
  assert.match(read(bin), /^#!\/usr\/bin\/env node\r?\n/)
  assert.equal(execFileSync(process.execPath, [bin, '--version'], { encoding: 'utf8' }).trim(), pkg.version)
  const url = 'https://github.com/shengyongkang0625-glitch/lightfold'
  assert.equal(pkg.repository.url, 'git+' + url + '.git')
  assert.equal(pkg.homepage, url + '#readme')
  assert.equal(pkg.bugs.url, url + '/issues')
})

test('中英文日常命令跟随 npm latest，保留源码、固定版本与离线入口', () => {
  const latest = pkg.name + '@latest'
  const exec = 'npx -y ' + latest
  const archive = pkg.name + '-' + pkg.version + '.tgz'
  for (const file of guides) {
    const guide = read(resolve(home, file))
    for (const item of ['--example', '"./game.zip"', 'check --root lightfold-example', 'api bilibili.toy.update'])
      assert.ok(guide.includes(exec + ' ' + item), file)
    assert.ok(guide.includes('npm install -g ' + latest), file)
    assert.ok(guide.split(/\r?\n/).includes('npm ci --ignore-scripts && node bin/lightfold.mjs schema --plannable --json'), file)
    assert.ok(guide.includes('npm install -g --ignore-scripts .'), file)
    for (const line of guide.split(/\r?\n/).filter(line => /^npm install -g .*https:/.test(line))) {
      assert.match(line, /^npm install -g --ignore-scripts --allow-remote=root https:\/\/github\.com\/shengyongkang0625-glitch\/lightfold\/archive\/[a-f0-9]{40}\.tar\.gz$/, file)
    }
  }
  for (const file of ['docs/install.md', 'docs/quick-start.md']) {
    const guide = read(resolve(home, file))
    assert.ok(guide.includes(exec + ' --example'), file)
    assert.ok(guide.includes(exec + ' check --root'), file)
  }
  const install = read(resolve(home, 'docs/install.md'))
  assert.ok(install.includes('npm install -g ' + latest))
  assert.match(install, /^npx -y --offline lightfold-cli@\d+\.\d+\.\d+ --version$/m)
  const notice = read(resolve(home, 'NOTICE.md'))
  assert.match(notice, /^Lightfold 向所有开发者开放本机试用/m)
  assert.match(notice, /^Lightfold is available to all developers for local evaluation/m)
  for (const file of [...guides, 'NOTICE.md', ...docs]) {
    const text = read(resolve(home, file))
    for (const [name] of text.matchAll(/lightfold-cli-[\w.-]+\.tgz/g)) assert.equal(name, archive, file)
    for (const [, name] of text.matchAll(/\b(?:npx -y|npm install(?: -g)?) (lightfold[\w.@-]*)/g)) {
      if (file === 'docs/migration.md' && /^lightfold-cli@\d+\.\d+\.\d+$/.test(name)) continue
      assert.equal(name, latest, file)
    }
    assert.doesNotMatch(text, /npmjs\.(?:com\/package|org)\/lightfold(?!-cli)|lightfold\/releases\/(?:tag|download)\//i, file)
  }
})

test('随包文档的相对链接均指向发行清单中的现有文件', () => {
  for (const file of [...guides, 'NOTICE.md', ...docs]) {
    const text = read(resolve(home, file))
    for (const [, href] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https?:/.test(href)) continue
      const [path, anchor] = href.split('#')
      const target = path ? resolve(home, dirname(file), path) : resolve(home, file)
      const ref = file + ' ' + href
      assert.ok(pkg.files.includes(relative(home, target).split(sep)[0]) && existsSync(target), ref)
      if (anchor) {
        const doc = read(target)
        const headings = [...doc.matchAll(/^#{1,6} (.+)$/gm)].map(m => m[1].toLowerCase().replace(/ /g, '-'))
        assert.ok(doc.includes('id="' + anchor + '"') || headings.includes(anchor), ref)
      }
    }
  }
})
