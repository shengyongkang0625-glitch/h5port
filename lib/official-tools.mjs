import { hasProject, toolCache } from './compat.mjs'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const wxVersion = '2.1.31'
const registry = 'https://registry.npmjs.org/'
const wxIntegrity =
  'sha512-SREx6UnJC74aQ2a1YMNShqQOB97nHO+ll6ZQrCQp98NHXcRq848VjZoD5ELpd95z+8uTASQUAcFtl/HrXuM7Nw=='
const wxEntryHash = 'a5e51d929678269558a4d12ce9ddf533d92a6b5913fbb24e6f0a3e99dce37b80'
const toyCommit = '46b21f73d689441d23a3df312a812e009c5d0ff1'
const toyURL =
  'https://raw.githubusercontent.com/bilibili/toy/' + toyCommit + '/skills/toy/scripts/toy_doctor.py'
const toyHash = 'cc62d37534f2f5dfd248bdd345086c315fc1784763692882e7f7620b0b241b92'
const toySize = 40431
const digest = (data) => createHash('sha256').update(data).digest('hex')
const dymgIntegrity =
  'sha512-4WwjQaTMUp/J8bac/O5Z+XRK7pcZfGpnv7cWhtqTAy0gEXhYzD+BpL4g2thx575/pW09DSBtVvM2DPqF85GlKA=='
export const dymgDigest = '6300f67156bd7749194acbee9fa6c002c7a5dc14516ecea822dad2dc5fd1e56d'
const names = { toutiao: 'dymg-0.10.0', wechat: 'miniprogram-ci-' + wxVersion, bilibili: 'toy-' + toyCommit }

// Check each component before descending. Discovery must never create files or load SDK code.
function trusted(file, directory, privateMode = false) {
  const st = fs.lstatSync(file)
  if (
    !(directory ? st.isDirectory() : st.isFile() && st.nlink === 1) ||
    (process.platform !== 'win32' && (st.uid !== process.getuid() || st.mode & (privateMode ? 0o077 : 0o022)))
  )
    throw Error('unsafe path')
  return file
}

function toolsDir(create = false, pkg) {
  const home = os.homedir()
  if (!path.isAbsolute(home)) throw Error('missing home')
  let dir = fs.realpathSync(home)
  for (let parent = dir; parent !== path.dirname(parent); parent = path.dirname(parent))
    if (hasProject(parent)) throw Error('game directory')
  const cache = create ? '.lightfold' : toolCache(home, pkg)
  for (const name of [cache, 'tools']) {
    dir = path.join(dir, name)
    if (create && !fs.lstatSync(dir, { throwIfNoEntry: false })) fs.mkdirSync(dir, { mode: 0o700 })
    trusted(dir, true, name === 'tools')
  }
  return dir
}

// Optional cache of already installed, versioned official tools. Never fetch
// during discovery. The adapter still verifies its package and entry hashes.
export function cachedNative(name, relative) {
  try {
    if (!/^[a-z0-9-]+-\d+\.\d+\.\d+$/.test(name)) return null
    const dir = trusted(path.join(toolsDir(false, name), name), true, true)
    const file = fs.realpathSync(path.join(dir, relative))
    return file.startsWith(dir + path.sep) ? trusted(file, false) : null
  } catch {
    return null
  }
}

function verify(dir, channel) {
  trusted(dir, true, true)
  if (channel === 'bilibili') {
    const script = trusted(path.join(dir, 'toy_doctor.py'), false)
    if (fs.statSync(script).size !== toySize || digest(fs.readFileSync(script)) !== toyHash)
      throw Error('invalid doctor')
    return script
  }
  const modules = path.join(dir, 'node_modules')
  if (channel === 'toutiao') {
    trusted(modules, true)
    const scope = trusted(path.join(modules, '@douyin-minigame'), true)
    const pkg = trusted(path.join(scope, 'cli'), true)
    const entry = trusted(path.join(trusted(path.join(pkg, 'dist'), true), 'cli.js'), false)
    if (fs.statSync(entry).size > 2 * 1024 ** 2 || digest(fs.readFileSync(entry)) !== dymgDigest)
      throw Error('invalid dymg')
    return entry
  }
  return verifiedWechatEntry(path.join(modules, 'miniprogram-ci'))
}

// PATH and private-cache compilers must pass the same SDK checks.
export function verifiedWechatEntry(wx) {
  const modules = path.dirname(wx)
  if (path.basename(modules) !== 'node_modules' || path.basename(wx) !== 'miniprogram-ci')
    throw Error('invalid SDK path')
  trusted(modules, true)
  trusted(wx, true)
  const pkg = JSON.parse(fs.readFileSync(trusted(path.join(wx, 'package.json'), false), 'utf8'))
  const dist = trusted(path.join(wx, 'dist'), true)
  const entry = trusted(path.join(dist, 'index.js'), false)
  if (
    pkg.name !== 'miniprogram-ci' ||
    pkg.version !== wxVersion ||
    pkg.main !== 'dist/index.js' ||
    digest(fs.readFileSync(entry)) !== wxEntryHash
  )
    throw Error('invalid SDK')
  return entry
}

function cached(channel) {
  try {
    return verify(path.join(toolsDir(false, names[channel]), names[channel]), channel)
  } catch {
    return null
  }
}

export const cachedDymg = () => cached('toutiao')
export const cachedWechat = () => cached('wechat')
export const cachedDoctor = () => cached('bilibili')

async function doctor(dir) {
  const res = await fetch(toyURL, { redirect: 'error', signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw Error('download failed')
  const bytes = Buffer.alloc(toySize)
  let offset = 0
  for await (const chunk of res.body) {
    if (offset + chunk.length > toySize) throw Error('invalid doctor')
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  if (offset !== toySize || digest(bytes) !== toyHash) throw Error('invalid doctor')
  fs.writeFileSync(path.join(dir, 'toy_doctor.py'), bytes, { mode: 0o600, flag: 'wx' })
}

async function npmTool(dir, scratch, douyin) {
  // Use npm shipped alongside the current Node. Never search PATH, inherit npm config,
  // or run a package script, even when the command was invoked inside a game project.
  const bin = path.dirname(process.execPath)
  const npm = fs.realpathSync(
    path.join(bin, process.platform === 'win32' ? 'node_modules/npm/bin/npm-cli.js' : 'npm'),
  )
  if (path.basename(npm) !== 'npm-cli.js') throw Error('missing npm')
  fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}\n', { flag: 'wx', mode: 0o600 })
  await promisify(execFile)(
    process.execPath,
    [
      npm,
      'install',
      douyin ? '@douyin-minigame/cli@0.10.0' : 'miniprogram-ci@' + wxVersion,
      '--registry=' + registry,
      '--prefix=' + dir,
      '--cache=' + path.join(scratch, 'cache'),
      '--userconfig=' + path.join(scratch, 'user.npmrc'),
      '--globalconfig=' + path.join(scratch, 'global.npmrc'),
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--no-bin-links',
      '--no-update-notifier',
      '--workspaces=false',
      '--save-exact',
      '--fetch-retries=1',
      '--fetch-retry-mintimeout=1000',
      '--loglevel=error',
    ],
    {
      cwd: dir,
      env: { HOME: scratch, USERPROFILE: scratch, TMPDIR: scratch, TMP: scratch, TEMP: scratch, PATH: bin },
      timeout: 240000,
      killSignal: 'SIGKILL',
    },
  )
  const lock = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8'))
  if (douyin) {
    const cli = lock.packages['node_modules/@douyin-minigame/cli']
    if (
      cli.integrity !== dymgIntegrity ||
      cli.resolved !== registry + '@douyin-minigame/cli/-/cli-0.10.0.tgz'
    )
      throw Error('invalid package')
    return
  }
  const ci = lock.packages['node_modules/miniprogram-ci']
  if (
    ci.integrity !== wxIntegrity ||
    ci.resolved !== registry + 'miniprogram-ci/-/miniprogram-ci-' + wxVersion + '.tgz'
  )
    throw Error('invalid package')
}

async function prepare(channel) {
  const label =
    channel === 'toutiao'
      ? '抖音报表 dymg 0.10.0'
      : channel === 'wechat'
        ? '微信 miniprogram-ci ' + wxVersion
        : 'B 站 Toy Doctor'
  if (channel === 'toutiao' && !process.versions.node.startsWith('24.'))
    return { channel, status: 'failed', message: '抖音报表工具需要 Node.js 24，请切换后重试。' }
  const ready = { channel, status: 'ready', message: label + ' 已就绪' }
  if (cached(channel)) return ready
  try {
    const root = toolsDir(true)
    const dest = path.join(root, names[channel])
    if (fs.lstatSync(dest, { throwIfNoEntry: false }))
      return {
        channel,
        status: 'failed',
        message: label + ' 缓存校验失败，请核对 ~/.lightfold/tools/' + names[channel],
      }
    const scratch = fs.mkdtempSync(path.join(root, '.setup-'))
    try {
      const dir = path.join(scratch, 'install')
      fs.mkdirSync(dir, { mode: 0o700 })
      if (channel !== 'bilibili') await npmTool(dir, scratch, channel === 'toutiao')
      else await doctor(dir)
      verify(dir, channel)
      fs.renameSync(dir, dest)
      return ready
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true })
    }
  } catch {
    if (cached(channel)) return ready
    const hint = channel !== 'bilibili' ? 'Node 配套的 npm、网络与工具缓存' : '网络与脚本缓存校验'
    return { channel, status: 'failed', message: label + ' 准备失败，请检查' + hint }
  }
}

export async function setupTools(channels) {
  if (!Array.isArray(channels) || channels.some((c) => typeof c !== 'string' || !Object.hasOwn(names, c)))
    throw Error('工具准备仅支持微信小游戏、抖音报表与 B 站 Toy')
  const items = await Promise.all([...new Set(channels)].map(prepare))
  return { ok: items.every((item) => item.status === 'ready'), items }
}
