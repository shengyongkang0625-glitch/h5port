import fs from 'node:fs'
import path from 'node:path'
import { collectFiles, hash } from '../core.mjs'
import { resolveTool, fail } from './tool.mjs'
import { stagedNode } from './local-cli.mjs'

const version = '1.9.0'
export const policy = {
  version: { public: true },
  help: { public: true },
  build: { rootRequired: true, preflight: true },
}
export function snapshot() {
  const rows = [
    ['version', 'read', '读取联盟快游戏 CLI 版本', '--version'],
    ['help', 'read', '读取 qg 顶层帮助，仅列出 init，使用 schema quickgame 查询构建命令', '--help'],
    ['init', 'write', '在本地创建或覆盖联盟工程', 'init <app-name>'],
    [
      'build',
      'preflight',
      '联盟快游戏调试 RPK。--root 指向含 src/game.js 和 src/manifest.json 的工程。仅复制 src，禁网打包，不运行工程构建配置，不保留产物。',
    ],
    ['release', 'high-risk-write', '构建正式签名 RPK，需使用本地签名材料'],
    ['transfer', 'write', '转换微信工程，写入联盟工程文件'],
    ['server', 'write', '启动常驻调试服务和本地端口'],
  ]
  return {
    version,
    methods: rows.map(([name, risk, description, native]) => ({
      path: [name],
      native: native ?? name,
      risk,
      description,
      auth: { mode: 'local' },
      input: { type: 'object', properties: {}, required: [], additionalProperties: false },
      output: null,
    })),
  }
}

function resolve(root) {
  const { file } = resolveTool('qg', root, 'qg-' + version)
  try {
    const bin = fs.realpathSync(file),
      dir = path.resolve(path.dirname(bin), '..')
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    if (
      path.basename(path.dirname(path.dirname(dir))) === 'node_modules' &&
      pkg.name === '@quick-game/cli' &&
      pkg.version === version &&
      bin === path.join(dir, 'bin/qg') &&
      hash(fs.readFileSync(bin)) === '3b40ba63e50608869eef993bb1621fa3c96ee7613ff1834883702868aa2ab6b4' &&
      hash(fs.readFileSync(path.join(dir, 'dist/index.js'))) ===
        '5ed01398faeda05a83f1bae8acacdf9ac2ca8265d3558dac58bc75e85f047041'
    )
      return bin
  } catch {}
  fail('VERSION_MISMATCH', '请在工程外 PATH 使用已核验的 @quick-game/cli 1.9.0')
}
export function live({ root } = {}) {
  resolve(root)
  return snapshot()
}
function relative(name) {
  if (
    typeof name !== 'string' ||
    !name ||
    path.isAbsolute(name) ||
    /[\\:\0-\x1f]/.test(name) ||
    name
      .replace(/\/$/, '')
      .split('/')
      .some((part) => !part || part === '.' || part === '..')
  )
    throw Error()
}
function manifest(src) {
  const cfg = JSON.parse(src)
  const icon = cfg.icon?.replace(/^\//, '')
  if (
    !/^[A-Za-z]\w*(?:\.[A-Za-z]\w*)+$/.test(cfg.package) ||
    typeof cfg.package !== 'string' ||
    cfg.package.length > 200 ||
    !/^\d+$/.test(String(cfg.versionCode)) ||
    !Number.isSafeInteger(+cfg.versionCode) ||
    +cfg.versionCode < 1 ||
    +cfg.allianceVersion !== 1300
  )
    throw Error()
  relative(icon)
  if (cfg.homePage != null) relative(cfg.homePage.replace(/^\//, ''))
  if (cfg.workers != null) relative(typeof cfg.workers === 'string' ? cfg.workers : cfg.workers.path)
  const parts = cfg.subpackages ?? []
  if (!Array.isArray(parts)) throw Error()
  if (cfg.workers?.isSubpackage && !parts.some((p) => p.name === 'workers'))
    parts.push({ name: 'workers', root: cfg.workers.path })
  const names = new Set()
  for (const group of parts) {
    relative(group.root)
    relative(group.name)
    if (names.has(group.name)) throw Error()
    names.add(group.name)
  }
  return {
    packageName: cfg.package,
    versionCode: Number(cfg.versionCode),
    icon,
    parts: parts.filter((p) => p.name !== 'main'),
  }
}
export function plan(m, args, { root }) {
  if (m.native === 'build') {
    try {
      for (const rel of ['', 'src']) if (!fs.lstatSync(path.join(root, rel)).isDirectory()) throw Error()
      for (const rel of ['game.js', 'manifest.json'])
        if (!fs.lstatSync(path.join(root, 'src', rel)).isFile()) throw Error()
      const file = path.join(root, 'src/manifest.json')
      if (fs.statSync(file).size > 65536) throw Error()
      manifest(fs.readFileSync(file, 'utf8'))
    } catch {
      fail(
        'INVALID_PROJECT',
        '--root 需要原生联盟快游戏工程，检查 src/game.js、src/manifest.json、包名、图标、分包相对路径和 allianceVersion 1300',
        ['root'],
      )
    }
  }
  return { argv: [m.native], offline: true, copy: m.native === 'build' }
}
export async function run(m, args, { root }) {
  const bin = resolve(root)
  return stagedNode(async (cwd, env, exec) => {
    if (m.native === '--version') {
      const value = (await exec(bin, ['--version'])).split('\n').at(-1)
      if (value !== version) fail('VERSION_MISMATCH', 'qg 返回版本与目录不符')
      return { version: value }
    }
    if (m.native === '--help') {
      const help = await exec(bin, ['--help'])
      if (!help.includes('Usage: qg') || !help.includes('<app-name>'))
        fail('INVALID_HELP', 'qg 帮助与目录不符')
      return { help: help.slice(help.indexOf('Usage: qg')) }
    }
    if (m.native !== 'build') fail('UNSUPPORTED_METHOD', '不支持的 qg 命令')
    try {
      const files = collectFiles(path.join(root, 'src'))
      const app = manifest(files.get('manifest.json'))
      if (!files.has(app.icon) || !files.get('game.js')?.length) throw Error()
      for (const [key, data] of files) {
        const dest = path.join(cwd, 'src', key)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.writeFileSync(dest, data, { flag: 'wx' })
      }
      await exec(bin, ['build'], { modules: path.resolve(path.dirname(bin), '../../..') })
      // Even a non-build can exit 0. Inspect only a new debug RPK from this invocation.
      const file = path.join(cwd, 'dist', app.packageName + '.rpk')
      if (!fs.lstatSync(file).isFile() || fs.realpathSync(file) !== file) throw Error()
      const bytes = fs.readFileSync(file)
      const { verifyQuickRpk } = await import('../quick.mjs')
      verifyQuickRpk(bytes, app, app.icon, app.parts)
      return {
        compiled: true,
        buildType: 'dev',
        subpackages: app.parts.length,
        packageName: app.packageName,
        versionCode: app.versionCode,
        bytes: bytes.length,
        sha256: hash(bytes),
      }
    } catch (e) {
      if (e.code === 'NO_OFFLINE_COMPILER') throw e
      fail('PREFLIGHT_FAILED', 'qg 未生成可核对的调试 RPK，请检查 src、图标及原生工程依赖')
    }
  })
}
