import { hasProject } from '../compat.mjs'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { hash, json } from '../core.mjs'
import { stagedNode } from './local-cli.mjs'
import { fail, resolveTool } from './tool.mjs'
import { validate } from './validate.mjs'
import catalog from './xmc.json' with { type: 'json' }

export const policy = Object.freeze({ help: {}, version: {} })
const local = { mode: 'local' }
const cli = { mode: 'official-cli', refresh: false }
const project = { type: 'string', description: '小红书原生工程路径' }
const docs = 'https://miniapp.xiaohongshu.com/doc/'
const definitions = {
  help: {
    description: '读取小红书 xmc 顶层帮助。小红书暂不支持小游戏接入。',
    native: '--help',
  },
  version: { description: '读取本机小红书 xmc 版本', native: '--version' },
  'set-config': {
    description: '修改或重置 xmc 的全局代理配置',
    auth: local,
    // The 2.1.6 yargs builder declares both options as strings.
    properties: { proxy: { type: 'string' }, default: { type: 'string' } },
  },
  'set-app-config': {
    description: '按 AppID 设置代码上传密钥',
    auth: local,
    properties: { appid: { type: 'string' } },
    unsupported: '仅在官方工具内管理上传密钥。Lightfold 不接收密钥。',
  },
  login: {
    description: '扫码登录小红书开发者平台并保存会话',
    properties: { type: { type: 'string', enum: ['qrcode'], default: 'qrcode' } },
  },
  logout: { description: '退出登录并清除 xmc 本地会话' },
  preview: {
    description: '编译并上传预览包，生成真机预览二维码',
    properties: {
      project,
      path: { type: 'string', description: '入口页面路径' },
      query: { type: 'string', description: '入口页面参数' },
      launchMode: { type: 'string', enum: ['default', 'halfPageNativeFunctionalized'] },
    },
    required: ['project'],
    unsupported: '预览需要上传密钥或登录会话，可能触发扫码登录。xmc 无独立的离线编译命令。',
  },
  upload: {
    description: '编译并上传项目到专业号或服务商平台',
    properties: {
      project,
      version: { type: 'string', description: '版本号' },
      desc: { type: 'string', description: '版本描述' },
    },
    required: ['project', 'version', 'desc'],
    unsupported: '上传需要代码上传密钥或登录会话。小红书暂不支持小游戏接入。',
  },
}

function method(name) {
  const read = Object.hasOwn(policy, name)
  const { properties = {}, required = [], ...info } = definitions[name]
  return {
    path: [name],
    native: name,
    docs: docs + 'DC459669',
    details: '小游戏接入状态见 ' + docs + 'DC102989',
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

function installed(root) {
  const { file } = resolveTool('xmc', root, 'xmc-' + catalog.version)
  let entry, modules, pkg
  try {
    entry = fs.realpathSync(file)
    const dir = path.dirname(path.dirname(entry))
    modules = path.dirname(dir)
    if (path.basename(modules) !== 'node_modules' || entry !== path.join(dir, 'dist/bin.js')) throw Error()
    pkg = json(path.join(dir, 'package.json'))
    if (pkg.name !== catalog.package || pkg.bin?.xmc !== 'dist/bin.js') throw Error()
    for (let p = modules; p !== path.dirname(p); p = path.dirname(p))
      if (fs.existsSync(path.join(p, 'game.json')) || hasProject(p))
        throw Error()
  } catch {
    fail('MISSING_TOOL', '请在工程外的 PATH 提供小红书 xhs-mp-cli npm 入口 xmc')
  }
  if (pkg.version !== catalog.version)
    fail('VERSION_MISMATCH', '需要已核对的小红书 xhs-mp-cli ' + catalog.version)
  try {
    function check(file, digest) {
      if (!file.startsWith(modules + path.sep) || hash(fs.readFileSync(file)) !== digest) throw Error()
    }
    check(entry, catalog.entrySha256)
    const { resolve } = createRequire(entry)
    check(resolve('./ci.js'), catalog.ciSha256)
    check(resolve('xhs-mp-core'), catalog.coreSha256)
    const yargs = resolve('yargs')
    check(yargs, catalog.yargsSha256)
    const build = createRequire(yargs).resolve('./build/index.cjs')
    check(build, catalog.yargsBuildSha256)
    check(createRequire(build).resolve('yargs-parser'), catalog.parserSha256)
  } catch {
    fail('SCHEMA_CHANGED', 'xmc 入口、核心库或命令解析器与已核对的版本不符')
  }
  return { entry, modules }
}

export function live({ root } = {}) {
  installed(root)
  return snapshot()
}

// All six subcommands with --help return the same top-level text in 2.1.6.
// Never dispatch a positional command, even for help.
export function plan(m, args) {
  const name = m.path.join(' ')
  if (!Object.hasOwn(policy, name)) fail('RESTRICTED', '该 xmc 命令仅供查看')
  const { native, input } = method(name)
  validate(input, args)
  return { argv: [native], offline: true }
}

export async function run(m, args, { root } = {}) {
  const { argv } = plan(m, args)
  const { entry, modules } = installed(root)
  // Even --version loads the cookie store. Isolate HOME, filesystem and network.
  return stagedNode(async (cwd, env, exec) => {
    const text = await exec(entry, argv, { modules })
    if (argv[0] === '--version') {
      if (text !== catalog.version) fail('VERSION_MISMATCH', 'xmc 返回版本与目录不符')
      return text
    }
    if (hash(text.replace(/\s+/g, ' ')) !== catalog.helpSha256)
      fail('SCHEMA_CHANGED', 'xmc 帮助与已核对的版本不符')
    return text.replace(/^usage: cli /, 'usage: xmc ').replaceAll('bin.js', 'xmc')
  })
}
