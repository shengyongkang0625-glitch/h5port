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

test('中英文提供源码首次调用，禁止引导安装未发布的 npm 包或发行归档', () => {
  const archive = pkg.name + '-' + pkg.version + '.tgz'
  for (const file of guides) {
    const guide = read(resolve(home, file))
    assert.ok(guide.includes('**' + pkg.version + ' '), file)
    assert.ok(guide.split(/\r?\n/).includes('npm ci --ignore-scripts && node bin/lightfold.mjs schema --plannable --json'), file)
    assert.ok(guide.includes('npm install -g --ignore-scripts .'), file)
    for (const line of guide.split(/\r?\n/).filter(line => /^npm install -g .*https:/.test(line))) {
      assert.match(line, /^npm install -g --ignore-scripts --allow-remote=root https:\/\/github\.com\/shengyongkang0625-glitch\/lightfold\/archive\/[a-f0-9]{40}\.tar\.gz$/, file)
    }
  }
  const notice = read(resolve(home, 'NOTICE.md'))
  assert.deepEqual([...notice.matchAll(/^Lightfold (\S+)/gm)].map(m => m[1]), [pkg.version, pkg.version])
  for (const file of [...guides, 'NOTICE.md', ...docs]) {
    const text = read(resolve(home, file))
    for (const [name] of text.matchAll(/lightfold-cli-[\w.-]+\.tgz/g)) assert.equal(name, archive, file)
    assert.doesNotMatch(text, /\b(?:npx|npm (?:install|i|exec))\b[^\n`]*?[ \t]['"]?lightfold(?:-cli)?\b/i, file)
    assert.doesNotMatch(text, /npmjs\.(?:com\/package|org)\/lightfold|lightfold-cli@latest|lightfold\/releases\/(?:tag|download)\//i, file)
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
