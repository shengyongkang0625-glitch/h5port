// Maintainer build only. No registry writes, login, GitHub calls or user projects.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assert, hash, home, json } from '../lib/core.mjs'
import { tagVersion } from './release.mjs'

const registry = process.argv[3] === '--npm-package'
assert(registry ? [4, 5].includes(process.argv.length) : process.argv.length === 3,
  'npm run dist -- <new directory> [--npm-package [vX.Y.Z]]')
const tagged = process.argv.length === 5 ? tagVersion(process.argv[4]) : null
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
  // A tag overrides only the staged manifests. Never bump or push the checkout in CI.
  if (tagged) pkg.version = tagged
  const version = pkg.version
  assert(pkg.name === 'lightfold-cli' && pkg.private === true && /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/.test(version), 'Unexpected source manifest')
  const entries = git('ls-files', '-z').split('\0').filter(Boolean)
    .filter(f => f === 'package.json' || pkg.files.some(d => f === d || f.startsWith(d + '/')))
  const read = f => fs.readFileSync(path.join(stage, f))
  for (const f of entries) {
    assert(fs.lstatSync(path.join(stage, f)).isFile() &&
      !/(?:^|\/)\.|\.(?:pem|p12|key|sqlite|db|tgz|zip|log|env)$|(?:^|\/)(?:node_modules|delivery|reports-private)\//i.test(f), 'Unexpected file ' + f)
    if (/\.(?:m?js|m?ts|html|json|md|txt|css)$/.test(f))
      assert(!/-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\s|\\n)+[A-Za-z0-9+/]{8,}|gh[pours]_[A-Za-z0-9]{30,}|npm_[A-Za-z0-9]{30,}|\/Users\/[^/\s]+\/Documents\//.test(read(f)), 'Review ' + f)
  }
  // Never publish the checkout. Only the explicit staging mode produces a
  // publishable tarball. The separate interop archive always stays private.
  if (registry) {
    git('diff', '--cached', '--quiet', '--')
    delete pkg.private
    const guide = read('README.en.md').toString()
      .replace(/\]\((?!https?:|#)([^)]+)\)/g, '](' + pkg.homepage.split('#')[0] + '/blob/main/$1)')
    fs.writeFileSync(path.join(stage, 'README.md'), guide)
  }
  delete pkg.scripts
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')
  // Normalize only the public payload, inside the private temporary directory.
  // Otherwise an operator's umask changes the digest even for the same Git tree.
  if (registry) for (const f of entries)
    fs.chmodSync(path.join(stage, f), f === pkg.bin.lightfold ? 0o755 : 0o644)
  // Both payloads use the same reviewed source. A Node host that only needs
  // module interop should not inherit browser, bundler or CLI dependencies.
  const sdk = path.join(tmp, 'interop')
  fs.mkdirSync(sdk)
  const files = ['wechat-ci.mjs', 'wechat-ci.d.mts', 'interop.mjs', 'interop.d.mts', 'dispatch.mjs',
    'dynamic/primitives.mjs', 'dynamic/validate.mjs', 'dynamic/encode.mjs', 'NOTICE.md']
  for (const name of files) {
    const source = name === 'NOTICE.md' ? name : 'lib/' + name
    assert(entries.includes(source), 'Missing verified entry ' + source)
    fs.mkdirSync(path.dirname(path.join(sdk, name)), {recursive:true})
    fs.writeFileSync(path.join(sdk, name), read(source), { flag: 'wx' })
  }
  const helper = {
    name: 'lightfold-interop', version, type: 'module', private: true,
    engines: pkg.engines, license: pkg.license, repository: pkg.repository,
    main: './interop.mjs', types: './interop.d.mts', files,
  }
  fs.writeFileSync(path.join(sdk, 'package.json'), JSON.stringify(helper, null, 2) + '\n')
  function pack(cwd, name, expected) {
    const result = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--json', '--ignore-scripts', '--offline', '--pack-destination', tmp], { cwd }))
    // npm 11 returns an array. npm 12 keys each record by its package name.
    const records = Object.values(result)
    const [packed] = records
    assert(records.length === 1 && packed.name === name && packed.version === version &&
      packed.filename === name + '-' + version + '.tgz', 'Unexpected npm pack result')
    assert(packed.files.map(f => f.path).sort().join('\n') === expected.sort().join('\n'), 'Unexpected npm payload')
    const bytes = fs.readFileSync(path.join(tmp, packed.filename))
    return { name, tgz: packed.filename, bytes, files: expected.length, sha256: hash(bytes) }
  }
  const archives = [pack(stage, pkg.name, entries), pack(sdk, helper.name, ['package.json', ...files])]
  fs.mkdirSync(out, { recursive: false })
  for (const { name, tgz, bytes, files, sha256 } of archives) {
    fs.writeFileSync(path.join(out, tgz), bytes, { flag: 'wx' })
    console.log(JSON.stringify({ name, version, files, size: bytes.length, sha256 }))
  }
  const checksums = archives.map(a => a.sha256 + '  ' + a.tgz + '\n').join('')
  fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), checksums, { flag: 'wx' })
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
