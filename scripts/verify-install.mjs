// Run against a candidate tarball or the anonymously accessible npm release.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { newer } from '../lib/auto-update.mjs'

const [source, version, expected] = process.argv.slice(2)
const published = source === '--public'
const registry = 'https://registry.npmjs.org/'
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
assert(/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(version), 'Expected X.Y.Z')
assert(published ? process.argv.length === 5 && /^[a-f0-9]{64}$/i.test(expected)
  : process.argv.length === 4 && source.endsWith('.tgz'), 'Expected <tarball> X.Y.Z or --public X.Y.Z <sha256>')

async function waitForRelease() {
  const deadline = Date.now() + 360_000
  const archive = registry + 'lightfold-cli/-/lightfold-cli-' + version + '.tgz'
  const get = async url => {
    const res = await fetch(url + '?t=' + Date.now(), {
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) throw new Error('Registry unavailable')
    return res
  }
  while (Date.now() < deadline) {
    let manifest, bytes, index
    try {
      manifest = await (await get(registry + 'lightfold-cli/latest')).json()
      if (manifest.version === version && manifest.name === 'lightfold-cli' && manifest.dist?.tarball === archive) {
        index = await (await get(registry + 'lightfold-cli')).json()
        if (index['dist-tags']?.latest === version && index.versions?.[version]?.dist?.integrity === manifest.dist.integrity)
          bytes = await (await get(archive)).arrayBuffer()
      }
    } catch { /* Retry transient registry and propagation errors. */ }
    if (bytes) {
      assert(sha256(Buffer.from(bytes)) === expected.toLowerCase(), 'Public tarball SHA256 mismatch')
      return Object.keys(index.versions)
        .filter(v => newer(v, version) && !index.versions[v].deprecated)
        .sort((a, b) => newer(a, b) ? 1 : -1)[0]
    }
    await sleep(10_000)
  }
  throw new Error('Timed out waiting for lightfold-cli@latest and its tarball')
}

// The version endpoint can update before npm's install metadata reaches every edge.
class RegistryLag extends Error {}

async function verifyInstall(cwd, mode, retry, previous) {
  const upgrade = mode === 'upgrade'
  const spec = upgrade ? 'lightfold-cli@' + previous : published ? 'lightfold-cli@latest' : path.resolve(source)
  const prefix = path.join(cwd, 'prefix')
  const bin = path.join(prefix, 'bin')
  // Keep npm and npx from discovering a parent project or its .npmrc.
  fs.writeFileSync(path.join(cwd, 'package.json'), '{"private":true}\n')
  const env = {
    CI: 'true', HOME: cwd, TMPDIR: cwd,
    PATH: [bin, path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter),
    npm_config_prefix: prefix, npm_config_update_notifier: 'false',
    npm_config_cache: path.join(cwd, 'cache'), npm_config_registry: registry,
    npm_config_userconfig: path.join(cwd, 'user.npmrc'), npm_config_globalconfig: path.join(cwd, 'global.npmrc'),
    npm_config_ignore_scripts: 'true', npm_config_audit: 'false', npm_config_fund: 'false',
    ...(retry && { npm_config_prefer_online: 'true' }),
  }
  function run(cmd, ...args) {
    const result = spawnSync(cmd, args, { cwd, env, encoding: 'utf8', timeout: 120_000 })
    if (published && result.status !== 0 && /\bETARGET\b/.test(result.stderr))
      throw new RegistryLag(mode + ' could not resolve latest')
    assert(result.status === 0, mode + ' failed running ' + path.basename(cmd) + ' ' + args[0])
    return result.stdout.trim()
  }
  function checkVersion(actual, target) {
    if (published && !upgrade && actual !== target && /^\d+\.\d+\.\d+$/.test(actual))
      throw new RegistryLag(mode + ' resolved ' + actual + ', expected ' + version)
    assert.equal(actual, target, 'CLI version mismatch')
  }
  const initial = upgrade ? previous : version
  let cli
  if (mode === 'npx') {
    cli = ['npx', '-y', spec]
  } else {
    const globalInstall = mode === 'global' || upgrade
    const target = globalInstall ? ['-g', '--prefix', prefix] : ['--prefix', cwd]
    run('npm', 'install', ...target, '--ignore-scripts', spec)
    const modules = globalInstall ? path.join(prefix, 'lib/node_modules') : path.join(cwd, 'node_modules')
    const pkg = JSON.parse(fs.readFileSync(path.join(modules, 'lightfold-cli/package.json'), 'utf8'))
    assert(pkg.name === 'lightfold-cli' && !pkg.private, 'Unexpected installed package')
    checkVersion(pkg.version, initial)
    // Require the new global executable before invoking it by name through PATH.
    if (globalInstall) fs.accessSync(path.join(bin, 'lightfold'), fs.constants.X_OK)
    cli = globalInstall ? ['lightfold'] : [path.join(modules, '.bin/lightfold')]
  }
  checkVersion(run(...cli, '--version'), initial)
  const root = 'lightfold-example'
  function verifyFiles(items, field) {
    assert.deepEqual(items.map(i => i.channel).sort(), ['bilibili', 'taptap', 'toutiao', 'wechat'])
    for (const item of items) {
      const bytes = fs.readFileSync(path.join(cwd, root, item[field]))
      assert(bytes.length > 0, 'Missing build')
      assert(bytes.length === item.bytes && sha256(bytes) === item.sha256, 'ZIP verification failed')
    }
  }
  // Only the isolated consumer process should behave like a normal global install.
  // One ordinary command triggers the updater. Never run npm again in this prefix.
  if (upgrade) delete env.CI
  const build = JSON.parse(run(...cli, '--example', '--en', '--json'))
  env.CI = 'true'
  assert(build.command === 'init' && build.root === root && build.ok === true, 'Invalid build report')
  assert(['uploaded', 'submitted', 'published', 'online', 'verificationRequested'].every(k => build[k] === false), 'Expected local build only')
  assert(build.summary.requested === 4 && build.summary.built === 4 && build.summary.blocked === 0, 'Incomplete build')
  assert(build.items.every(i => i.status === 'built'), 'Missing build')
  verifyFiles(build.items, 'package')
  if (upgrade) {
    const modules = path.join(prefix, 'lib/node_modules')
    const pkg = path.join(modules, 'lightfold-cli/package.json')
    const deadline = Date.now() + 120_000
    while (Date.now() < deadline) {
      await sleep(1000)
      if (fs.existsSync(path.join(modules, '.lightfold-cli-update-lock'))) continue
      if (JSON.parse(fs.readFileSync(pkg, 'utf8')).version === version) break
    }
    checkVersion(run(...cli, '--version'), version)
    console.log('Global auto-update verified: ' + previous + ' -> ' + version)
  }
  const check = JSON.parse(run(...cli, 'check', '--root', root, '--en', '--json'))
  assert(check.command === 'check' && check.ok === true && check.game === build.id, 'Invalid check report')
  assert(check.allUploaded === false && check.mode === 'local' && check.counts.checked === 4, 'Expected 4 local checks')
  assert(check.results.every(i => i.status === 'checked' && i.level === 'local'), 'Incomplete local check')
  verifyFiles(check.results, 'path')
  console.log(`lightfold-cli@${version} ${published ? 'npm latest' : 'tarball'} (${mode}) built 4/4, checked 4/4, local only`)
}

const previous = published ? await waitForRelease() : undefined
const modes = published ? ['npx', 'global'] : ['local', 'global']
if (published && newer('0.44.3', version)) {
  assert(previous && !newer(previous, '0.44.3'), 'Missing published predecessor with automatic updates')
  modes.push('upgrade')
}
for (const mode of modes) {
  for (let attempt = 0; ; attempt++) {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-install-'))
    try {
      await verifyInstall(cwd, mode, attempt > 0, previous)
      break
    } catch (err) {
      if (!(err instanceof RegistryLag) || attempt >= 4) throw err
      console.warn(err.message + '. Retrying in 15s with a fresh cache.')
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true })
    }
    await sleep(15_000)
  }
}
