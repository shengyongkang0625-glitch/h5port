// Global npm installations only. Never load the caller's game, config or npm credentials here.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const worker = fileURLToPath(import.meta.url)
const root = path.resolve(path.dirname(worker), '..')
const windows = process.platform === 'win32'
const registry = 'https://registry.npmjs.org/'
const day = 24 * 60 * 60 * 1000
const manifest = dir => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
const marker = dir => path.join(dir, '.lightfold-update-check')
const stable = v => typeof v === 'string' && /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(v)
  && v.split('.').every(n => Number.isSafeInteger(Number(n)))

export function newer(current, next) {
  if (!stable(current) || !stable(next)) return false
  const parts = current.split('.')
  return next.split('.').map((n, i) => Number(n) - Number(parts[i])).find(n => n !== 0) > 0
}

export function eligible(command, flags, env) {
  return ['init', 'build', 'convert', 'check'].includes(command)
    && !flags.help && !flags.official && !flags['dry-run'] && !flags.execute
    && !env.CI && !env.NO_UPDATE_NOTIFIER && env.npm_command !== 'exec'
    && !/^(1|true)$/i.test(env.npm_config_offline || env.NPM_CONFIG_OFFLINE)
    && !/^(0|false|off)$/i.test(env.LIGHTFOLD_AUTO_UPDATE)
}

function installation(dir) {
  const modules = path.dirname(dir)
  if (path.basename(dir) !== 'lightfold-cli' || path.basename(modules) !== 'node_modules') return
  if (fs.realpathSync(dir) !== dir || (!windows && path.basename(path.dirname(modules)) !== 'lib')) return
  if (fs.existsSync(path.join(modules, '.bin', windows ? 'lightfold.cmd' : 'lightfold')) ||
      fs.existsSync(path.join(modules, '../package.json'))) return
  const prefix = path.resolve(modules, windows ? '..' : '../..')
  if (windows) {
    const shim = fs.readFileSync(path.join(prefix, 'lightfold.cmd'), 'utf8')
    if (!/"%dp0%[\\/]node_modules[\\/]lightfold-cli[\\/]bin[\\/]lightfold\.mjs"\s+%\*/i.test(shim)) return
  } else {
    if (process.getuid() === 0 || fs.realpathSync(path.join(prefix, 'bin/lightfold')) !== path.join(dir, 'bin/lightfold.mjs')) return
  }
  for (const p of [modules, dir]) {
    const s = fs.lstatSync(p)
    if (!s.isDirectory() || (!windows && (s.uid !== process.getuid() || (s.mode & 0o022)))) return
    try { fs.accessSync(p, fs.constants.W_OK) } catch { return }
  }
  const pkg = manifest(dir)
  if (pkg.name === 'lightfold-cli' && !pkg.private && stable(pkg.version) && pkg.bin?.lightfold === 'bin/lightfold.mjs') return pkg.version
}

// Empty markers include successful checks made by 0.44.3. A failed lookup or
// install should not cost a full day when the connection comes back.
function due(dir) {
  const stamp = fs.lstatSync(marker(dir), { throwIfNoEntry: false })
  return !stamp || Date.now() - stamp.mtimeMs >= (stamp.size ? 15 * 60 * 1000 : day)
}

function record(dir, value) {
  fs.rmSync(marker(dir), { force: true })
  fs.writeFileSync(marker(dir), value, { flag: 'wx', mode: 0o600 })
}

export function scheduleUpdate(command, flags) {
  try {
    if (!eligible(command, flags, process.env) || !installation(root) || !due(root)) return
    const child = spawn(process.execPath, [worker], {
      cwd: path.dirname(root), detached: true, windowsHide: true, stdio: 'ignore',
      env: { PATH: path.dirname(process.execPath), ...(windows && { SystemRoot: process.env.SystemRoot }) },
    })
    child.on('error', () => {}).unref()
  } catch { /* Maintenance never changes the command result. */ }
}

async function latest() {
  const response = await fetch(registry + 'lightfold-cli/latest', { redirect: 'error', signal: AbortSignal.timeout(6000) })
  if (!response.ok) return
  const pkg = await response.json()
  if (pkg.name === 'lightfold-cli' && !pkg.deprecated &&
      pkg.dist?.tarball === registry + 'lightfold-cli/-/lightfold-cli-' + pkg.version + '.tgz') return pkg.version
}

function stage(scratch, version) {
  const bin = path.dirname(process.execPath)
  const npm = fs.realpathSync(path.join(bin, windows ? 'node_modules/npm/bin/npm-cli.js' : 'npm'))
  if (path.basename(npm) !== 'npm-cli.js') throw Error('No bundled npm')
  fs.writeFileSync(path.join(scratch, 'package.json'), '{"private":true}\n', { flag: 'wx' })
  const options = {
    cwd: scratch, windowsHide: true, timeout: 90000, killSignal: 'SIGKILL', encoding: 'utf8',
    env: { PATH: bin, HOME: scratch, USERPROFILE: scratch, TMPDIR: scratch, TEMP: scratch, TMP: scratch,
      CI: '1', ...(windows && { SystemRoot: process.env.SystemRoot }) },
  }
  execFileSync(process.execPath, [npm, 'install', '--global', '--prefix=' + scratch,
    '--registry=' + registry, '--cache=' + path.join(scratch, 'cache'),
    '--userconfig=' + path.join(scratch, 'user.npmrc'), '--globalconfig=' + path.join(scratch, 'global.npmrc'),
    '--engine-strict', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier',
    '--fetch-retries=0', '--fetch-timeout=20000', 'lightfold-cli@' + version], { ...options, stdio: 'ignore' })
  const candidate = path.join(scratch, windows ? '' : 'lib', 'node_modules/lightfold-cli')
  const pkg = manifest(candidate)
  if (pkg.name !== 'lightfold-cli' || pkg.version !== version || pkg.private || pkg.bin?.lightfold !== 'bin/lightfold.mjs')
    throw Error('Unexpected package')
  const result = execFileSync(process.execPath, [path.join(candidate, pkg.bin.lightfold), '--version'], { ...options, timeout: 10000 })
  if (result.trim() !== version) throw Error('Version check failed')
  return candidate
}

// The lock outlives the directory swap. The timestamp travels with the active package.
export async function refresh(dir, lookup = latest, prepare = stage) {
  const current = installation(dir)
  if (!current || !due(dir)) return
  const modules = path.dirname(dir)
  const lock = path.join(modules, '.lightfold-cli-update-lock')
  const held = fs.lstatSync(lock, { throwIfNoEntry: false })
  if (held && Date.now() - held.mtimeMs > 15 * 60 * 1000) fs.rmdirSync(lock)
  try { fs.mkdirSync(lock, 0o700) } catch { return }
  let scratch
  try {
    if (!due(dir) || installation(dir) !== current) return
    const original = fs.statSync(dir)
    record(dir, 'retry')
    const next = await lookup()
    if (!stable(next)) return
    if (!newer(current, next)) {
      const active = fs.statSync(dir)
      if (active.dev === original.dev && active.ino === original.ino) record(dir, '')
      return
    }
    scratch = fs.mkdtempSync(path.join(modules, '.lightfold-stage-'))
    const candidate = prepare(scratch, next)
    fs.writeFileSync(marker(candidate), '', { flag: 'wx', mode: 0o600 })
    const active = fs.statSync(dir)
    if (active.dev !== original.dev || active.ino !== original.ino || installation(dir) !== current) return
    const previous = path.join(scratch, 'previous')
    fs.renameSync(dir, previous)
    try {
      fs.renameSync(candidate, dir)
    } catch (error) {
      const retained = scratch
      scratch = undefined // Keep the backup if even restoration is denied.
      fs.renameSync(previous, dir)
      scratch = retained
      throw error
    }
  } finally {
    try { if (scratch) fs.rmSync(scratch, { recursive: true, force: true }) }
    finally { fs.rmdirSync(lock) }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  refresh(root).catch(() => {})
