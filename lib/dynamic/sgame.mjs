import { execFile } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { hash, json } from '../core.mjs'
import { fail, resolveTool } from './tool.mjs'
import { validate } from './validate.mjs'
import catalog from './sgame.json' with { type: 'json' }

// Only the public help tree of the audited npm build. The hidden Laya
// action and internal project check are not public commands.
export const policy = Object.freeze({ help: {}, version: {} })
const docs = 'https://miniapp.bilibili.com/small-game-doc/'
const local = { mode: 'local' }
const cli = { mode: 'official-cli', scope: 'mid + appId', refresh: false }
const mid = { type: 'string', description: 'B 站开发者账号 UID' }
const version = { type: 'string', description: '小游戏版本号' }
const playable = { type: 'integer', enum: [0, 1], default: 0, description: '是否为试玩小游戏' }
const compiler = {
  playable,
  'no-uglify': { type: 'boolean' },
  verbose: { type: 'boolean' },
  'npm-tag': { type: 'string', default: 'latest' },
}
const build = { ...compiler, 'base-dir': { type: 'string', default: 'production' } }
const unity = { version, vAppId: { type: 'string', description: '转换后写入 game.json 的 appId' } }
const commands = {
  login: {
    description: '交互式保存或覆盖小游戏 CLI 上传凭据',
    unsupported: '开发者 UID 和小游戏 AppID 共同确定上传凭据。仅在官方工具内输入密钥。',
  },
  logout: {
    description: '删除指定开发者和小游戏的上传凭据，或清空所有本地凭据',
    properties: { mid, appId: { type: 'string' }, all: { type: 'boolean' } },
    unsupported: '需同时指定 mid 和 appId，或选择清空全部凭据。',
  },
  serve: {
    description: '真机预览会上传游戏包、登记开发版本并生成调试二维码',
    properties: { mid, vAppId: { type: 'string', description: '虚拟小游戏 ID' }, ...build },
    required: ['mid'],
    unsupported: '会更新构建依赖，并使用 game.json 中的 appId 和开发者 UID 授权上传。',
  },
  upload: {
    description: '构建并上传小游戏代码包，在开放平台登记开发版本',
    properties: { mid, description: { type: 'string', maxLength: 200 }, ...build },
    required: ['mid', 'description'],
    unsupported: '使用 game.json 中的 appId 和 version。需开发者上传权限，IDE 的 Cookie 选项不接受外部传入。',
  },
  unity: {
    description: '将 Unity 游戏转换为 B 站小游戏，清理并重建 biligame 目录',
    docs: docs + 'guide/cli',
    auth: local,
    properties: { ...unity, ...compiler, 'adapter-path': { type: 'string' } },
    unsupported: '首次转换需要 version 和 vAppId，可能下载适配器并覆盖本地文件。',
  },
  ...Object.fromEntries(
    ['unity-v2', 'unity-v3'].map((name) => [
      name,
      {
        description: '将微信 Unity 小游戏转换成 B 站 IDE 工程，先清空输出目录',
        docs: docs + 'guide/cli',
        auth: local,
        properties: {
          ...unity,
          'source-dir': { type: 'string', default: './minigame' },
          'output-dir': { type: 'string', default: './biligame' },
        },
        required: ['version', 'vAppId'],
        unsupported: '转换前清空目标目录，出错时可能删除目标目录。',
      },
    ]),
  ),
}
const definitions = {
  help: {
    description: '读取 B 站小游戏 CLI 帮助，可指定公开子命令。帮助中的“本地调试”也会上传游戏包。',
    properties: { command: { type: 'string', enum: Object.keys(commands) } },
    native: 'help [command]',
  },
  version: { description: '读取本机 B 站小游戏 CLI 版本', native: '--version' },
  ...commands,
}
function method(name) {
  const read = Object.hasOwn(policy, name)
  const { properties = {}, required = [], ...info } = definitions[name]
  return {
    path: [name],
    docs: docs + (read ? 'guide/cli' : 'source/cli-auth'),
    risk: read ? 'read' : 'high-risk-write',
    auth: read ? local : cli,
    input: { type: 'object', properties, required, additionalProperties: false },
    output: null,
    ...info,
  }
}
export function snapshot() {
  return structuredClone({ version: catalog.version, methods: Object.keys(definitions).map(method) })
}

// Do not execute a PATH shim or dispatch a positional command to an unknown
// parser. This exact Commander release intercepts "help" before any action.
function installed(root) {
  const tool = resolveTool(catalog.package, root, 'bili-sgame-cli-' + catalog.version)
  let file, pkg
  try {
    file = fs.realpathSync(tool.file)
    pkg = json(path.join(path.dirname(file), 'package.json'))
    if (
      pkg.name !== catalog.package ||
      path.basename(file) !== 'index.js' ||
      pkg.bin?.[pkg.name] !== 'index.js'
    )
      throw Error()
  } catch {
    fail('MISSING_TOOL', '未找到 B 站小游戏 CLI 的 npm 入口')
  }
  if (pkg.version !== catalog.version)
    fail('VERSION_MISMATCH', 'B 站小游戏 CLI 需要已核对的版本 ' + catalog.version)
  try {
    const commander = createRequire(file).resolve('commander')
    if (
      hash(fs.readFileSync(file)) !== catalog.entrySha256 ||
      hash(fs.readFileSync(commander)) !== catalog.commanderSha256
    )
      throw Error()
  } catch {
    fail('SCHEMA_CHANGED', '小游戏 CLI 入口或命令解析器与已核对的版本不符')
  }
  return file
}

export async function live({ root } = {}) {
  installed(root)
  return snapshot()
}

export function plan(m, args) {
  const key = m.path.join(' ')
  if (!Object.hasOwn(policy, key)) fail('RESTRICTED', '该小游戏 CLI 命令仅供查看')
  const { command } = validate(method(key).input, args)
  return { argv: key === 'version' ? ['--version'] : command ? ['help', command] : ['--help'] }
}

export async function run(m, args, { root } = {}) {
  const { argv } = plan(m, args)
  const file = installed(root)
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-sgame-'))
  try {
    const cwd = fs.realpathSync(scratch)
    const { stdout } = await promisify(execFile)(process.execPath, [file, ...argv], {
      cwd,
      env: { HOME: cwd, USERPROFILE: cwd, TMPDIR: cwd },
      timeout: 10000,
      maxBuffer: 32768,
      windowsHide: true,
    }).catch(() => fail('PROVIDER_FAILED', '小游戏 CLI 未返回有效的工具信息'))
    if (argv[0] === '--version') {
      if (stdout.trim() !== catalog.version) fail('VERSION_MISMATCH', '小游戏 CLI 版本不符')
      return stdout.trim()
    }
    // Commander embeds its entry filename and, for Unity, the current
    // directory. Do not return unreviewed output or local paths.
    const help = stdout
      .replace(/^Usage: index /, 'Usage: bili-sgame-cli ')
      .replaceAll(cwd, '.')
      .trim()
    if (hash(help.replace(/\s+/g, ' ')) !== catalog.helpSha256[argv[1] ?? 'help'])
      fail('SCHEMA_CHANGED', '小游戏 CLI 帮助与已核对的版本不符')
    return help
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true })
  }
}
