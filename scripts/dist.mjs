// Maintainer build only. No registry writes, login, GitHub calls or user projects.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { archive, assert, hash, home, json } from '../lib/core.mjs'

assert(process.argv.length === 3, 'npm run dist -- <new directory>')
const out = path.resolve(process.argv[2])
assert(!fs.existsSync(out), 'Choose a new output directory')
const git = (...args) => execFileSync('git', args, { cwd: home, encoding: 'utf8' })
git('diff', '--quiet', '--')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-dist-'))
const stage = path.join(tmp, 'source')
try {
  fs.mkdirSync(stage)
  git('checkout-index', '--all', '--prefix=' + stage + path.sep)
  const pkgPath = path.join(stage, 'package.json')
  const pkg = json(pkgPath)
  const version = pkg.version
  assert(pkg.name === 'lightfold' && pkg.private === true && /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/.test(version), 'Unexpected source manifest')
  const entries = git('ls-files', '-z').split('\0').filter(Boolean)
    .filter(f => f === 'package.json' || pkg.files.some(d => f === d || f.startsWith(d + '/')))
  const read = f => fs.readFileSync(path.join(stage, f))
  for (const f of entries) {
    assert(fs.lstatSync(path.join(stage, f)).isFile() &&
      !/(?:^|\/)\.|\.(?:pem|p12|key|sqlite|db|tgz|zip|log|env)$|(?:^|\/)(?:node_modules|delivery|reports-private)\//i.test(f), 'Unexpected file ' + f)
    if (/\.(?:m?js|ts|html|json|md|txt|css)$/.test(f))
      assert(!/-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\s|\\n)+[A-Za-z0-9+/]{8,}|gh[pours]_[A-Za-z0-9]{30,}|npm_[A-Za-z0-9]{30,}|\/Users\/[^/\s]+\/Documents\//.test(read(f)), 'Review ' + f)
  }
  const engines = json(path.join(stage, 'studio/engines/manifest.json'))
  for (const [name, info] of Object.entries(engines)) {
    assert(hash(gunzipSync(read('studio/engines/' + name + '.js.gz'))) === info.sha256, 'Engine mismatch ' + name)
    assert(read('studio/engines/' + name + '.LICENSE.txt').length, 'Missing license ' + name)
  }
  // Only the staged tarball can be published. The repository stays private:true.
  delete pkg.private
  delete pkg.scripts
  pkg.publishConfig = { registry: 'https://registry.npmjs.org/', tag: version.includes('-') ? 'next' : 'latest' }
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')
  const [packed] = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--json', '--ignore-scripts', '--offline', '--pack-destination', tmp], { cwd: stage }))
  assert(packed.files.map(f => f.path).sort().join('\n') === entries.sort().join('\n'), 'Unexpected npm payload')
  const tgz = packed.filename
  const bytes = fs.readFileSync(path.join(tmp, tgz))
  const checksum = hash(bytes) + '  ' + tgz + '\n'
  const trial = new Map([[tgz, bytes], ['SHA256SUMS.txt', checksum]])
  for (const f of entries) {
    if (/^(?:README(?:\.en)?\.md$|NOTICE\.md$|docs\/|lib\/rewards\.mjs$|lib\/vendor\/.+\.LICENSE$|studio\/h5port\.d\.ts$|studio\/engines\/.+\.(?:txt|json)$|starter\/(?:harbor\.html|tap\.json)$)/.test(f))
      trial.set(f, read(f))
  }
  trial.set('START-HERE.md', read('scripts/trial.md').toString().replaceAll('{version}', version))
  const report = JSON.parse(execFileSync(process.execPath, [path.join(home, 'bin/lightfold.mjs'), 'init', '--example', '--verify', '--json'], { cwd: tmp, timeout: 120000 }))
  assert(report.ok && report.summary.rendered === 4 && report.summary.built === 4, 'Sample did not render on four targets')
  const preview = path.join(tmp, report.root, path.dirname(report.manifest))
  for (const f of ['compare.html', 'compare.en.html', 'compatibility.txt', ...['taptap','wechat','toutiao','bilibili'].flatMap(c => [c + '.png', c + '.zip'])]) {
    const data = fs.readFileSync(path.join(preview, f))
    if (/\.(?:html|txt)$/.test(f)) assert(!data.includes(tmp) && !data.includes(home) && !data.includes('file://'), 'Local path in ' + f)
    trial.set('preview/' + f, data)
  }
  const kit = 'Lightfold-' + version + '-trial.zip'
  const zip = archive(trial, 'Lightfold-' + version + '/')
  fs.mkdirSync(out, { recursive: false })
  for (const [f, data] of [[tgz, bytes], ['SHA256SUMS.txt', checksum], [kit, zip], [kit + '.sha256', hash(zip) + '  ' + kit + '\n']])
    fs.writeFileSync(path.join(out, f), data, { flag: 'wx' })
  console.log(JSON.stringify({ version, files: packed.files.length, integrity: packed.integrity, sha256: hash(bytes), kit, sample: report.summary }, null, 2))
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
