import { hasProject } from '../compat.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { atomic, collectFiles, hash, json, ver } from '../core.mjs'
import { fail, resolveTool } from './tool.mjs'
import { validate } from './validate.mjs'
import { cachedNative } from '../official-tools.mjs'
import { macCompilerProfile } from './local-cli.mjs'
import { experienceGate } from './alipay-experience.mjs'
import { authFile, readVersion, runMinidev } from './alipay-read.mjs'

// Reviewed against https://registry.npmjs.org/minidev/-/minidev-2.2.5.tgz,
// getProgram(), IUploadOptions and the SDK's game-specific call paths.
// build, preview and remote-debug select Lancer via game.json. upload --game
// calls getUploadVersion when no version is given, and optionally setExperience.
// app list, version-list, audit etc. lack equivalent evidence for games.
const version = '2.2.5'
const digests = {
  'bin/minidev.js': '4806b572f277e4243ed055b29c2ed095459c6259b15c0a0fcdad88945cd95ef3',
  'lib/index.js': '25f8b83f6e8d05b69db45270aacc220fe09772edde5223073d781cf01769e75b',
}
// The official setup-build --game downloads lancer-v0.0.6-darwin-<arch>.tgz
// from https://mdn.alipayobjects.com/mini_assets/uri/file/as/ on first use.
const lancerHashes = {
  arm64: '5648111ed194aa5dd62abd792e3f5367429b59562313b50820224787a2411443',
  x64: '76eb086273944f2bc0bab739c489391fe70fba563dbb7c0622afb456fe15a7e9',
}
const latest = 'app get-uploaded-version'
export const policy = {
  build: { rootRequired: true, preflight: true },
  [latest]: { projectFields: { appId: 'appId' } },
}
const local = { mode: 'local' }
const account = { mode: 'official-cli', refresh: false, scope: 'game' }
const appId = {
  type: 'string',
  pattern: '[1-9][0-9]{11,23}',
  description: '支付宝小游戏 AppID，使用 --root 时从已绑定的 Lightfold 工程读取',
}
const target = { appId }
const project = { type: 'string', description: '支付宝小游戏工程路径' }
const game = { type: 'boolean', enum: [true], description: '小游戏模式' }
const release = { type: 'string', description: '版本号' }

function method(name, risk, description, properties = {}, required = [], auth = account, details) {
  return {
    path: name.split(' '),
    risk,
    description,
    auth,
    ...(details ? { details } : {}),
    input: { type: 'object', properties, required, additionalProperties: false },
    output: null,
  }
}
export function snapshot() {
  return structuredClone({
    version,
    methods: [
      method(
        'build',
        'preflight',
        '在临时副本禁网编译支付宝小游戏。--root 指向含 game.js 和 game.json 的原生工程。',
        {},
        [],
        local,
        '需要 macOS sandbox-exec 和已缓存的官方 Lancer 0.0.6。拒绝工程脚本和依赖目录。只返回编译与分包信息，临时产物会删除。',
      ),
      method(
        latest,
        'read',
        '查询支付宝小游戏最新上传版本号。',
        target,
        ['appId'],
        account,
        '使用 minidev 已有全局授权，固定支付宝端。工具在未返回 lastVersion 时也会输出 0.0.0，不能据此确认已有版本。',
      ),
      method('setup-build', 'write', '初始化小游戏构建环境，可能下载 Lancer。', { game }, ['game'], local),
      method('preview', 'write', '构建并上传支付宝小游戏预览包，生成真机预览码。', { ...target, project }, [
        'appId',
      ]),
      method('remote-debug', 'write', '构建并上传调试包，创建真机调试会话。', { ...target, project }, [
        'appId',
      ]),
      method(
        'upload',
        'high-risk-write',
        '上传小游戏开发版，可同时删除旧版本或设置体验版。',
        {
          ...target,
          project,
          game,
          version: release,
          deleteVersion: release,
          versionDescription: { type: 'string' },
          experience: { type: 'boolean' },
        },
        ['appId', 'game'],
      ),
      method(
        'app set-experience',
        'write',
        '将已上传的指定版本设为体验版。',
        { ...target, version: release },
        ['appId', 'version'],
      ),
    ],
  })
}

function installed(root) {
  const { file } = resolveTool('minidev', root, 'minidev-' + version)
  let dir, pkg, entry
  try {
    entry = fs.realpathSync(file)
    dir = path.dirname(path.dirname(entry))
    if (entry !== path.join(dir, 'bin', 'minidev.js') || path.basename(path.dirname(dir)) !== 'node_modules')
      throw Error()
    pkg = json(path.join(dir, 'package.json'))
    if (pkg?.name !== 'minidev') throw Error()
    for (let p = dir; p !== path.dirname(p); p = path.dirname(p))
      if (fs.existsSync(path.join(p, 'game.json')) || hasProject(p)) throw Error()
  } catch {
    fail('MISSING_TOOL', '请在工程外的 PATH 提供官方 minidev npm 入口')
  }
  if (pkg.version !== version) fail('VERSION_MISMATCH', '需要官方 minidev ' + version)
  try {
    for (const [name, expected] of Object.entries(digests)) {
      const f = path.join(dir, name)
      if (fs.realpathSync(f) !== f || !fs.lstatSync(f).isFile() || hash(fs.readFileSync(f)) !== expected)
        throw Error()
    }
  } catch {
    fail('SCHEMA_CHANGED', 'minidev 文件与已核对的版本不符')
  }
  return { entry, modules: path.dirname(dir) }
}
export async function live({ root } = {}) {
  installed(root)
  return snapshot()
}

function gameFiles(root) {
  try {
    if (!fs.lstatSync(root).isDirectory()) throw Error()
    const files = collectFiles(root)
    if (!files.get('game.js')?.length || !files.has('game.json')) throw Error()
    for (const [name, data] of files) {
      if (!/(?:^|\/)(?:mini\.project|project\.config|game)\.json$/i.test(name)) continue
      const cfg = JSON.parse(data)
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg) || Object.hasOwn(cfg, 'scripts'))
        throw Error()
    }
    return files
  } catch {
    fail('INVALID_PROJECT', '请指定含 game.js、game.json 且无脚本配置、依赖和链接的支付宝小游戏工程', [
      'root',
    ])
  }
}

function request(m, input, root) {
  const key = m.path.join(' ')
  if (!Object.hasOwn(policy, key)) fail('RESTRICTED', '该 minidev 方法仅供查看')
  const args = validate(snapshot().methods.find((item) => item.path.join(' ') === key).input, input)
  if (key === latest)
    return {
      plan: {
        argv: [
          'app',
          'get-uploaded-version',
          '--app-id',
          args.appId,
          '--client-type',
          'alipay',
          '--machine-output',
        ],
      },
    }
  return {
    files: gameFiles(root),
    plan: {
      argv: ['build', '--project', 'game', '--output', 'out', '--machine-output'],
      copy: true,
      offline: true,
    },
  }
}
export function plan(m, input, { root } = {}) {
  return request(m, input, root).plan
}

function compiler() {
  const expected = lancerHashes[process.arch]
  if (process.platform !== 'darwin' || !expected || !fs.existsSync('/usr/bin/sandbox-exec'))
    fail('NO_OFFLINE_COMPILER', '支付宝小游戏禁网编译需要 macOS sandbox-exec')
  try {
    const native = path.join(fs.realpathSync(os.homedir()), '.minidev/compilers/lancer_0.0.6/lancer')
    const file = fs.existsSync(native) ? native : cachedNative('lancer-0.0.6', 'lancer')
    if (
      fs.realpathSync(file) !== file ||
      !fs.lstatSync(file).isFile() ||
      hash(fs.readFileSync(file)) !== expected
    )
      throw Error()
    fs.accessSync(file, fs.constants.X_OK)
    return file
  } catch {
    fail('NO_OFFLINE_COMPILER', '未找到已核验的 minidev 小游戏构建器缓存 Lancer 0.0.6')
  }
}

async function build({ entry, modules }, argv, files, box) {
  const lancer = compiler()
  try {
    for (const [name, data] of files) atomic(path.join(box, 'game', name), data)
    const node = fs.realpathSync(process.execPath)
    const { stdout } = await promisify(execFile)(
      '/usr/bin/sandbox-exec',
      [...macCompilerProfile(box, modules, node, lancer), node, entry, ...argv],
      {
        cwd: box,
        timeout: 120000,
        killSignal: 'SIGKILL',
        maxBuffer: 4 * 1024 ** 2,
        env: { HOME: box, TMPDIR: box, PATH: '/usr/bin:/bin', LANCER_PATH: lancer },
      },
    )
    // CLI can emit a locale warning before its single machine-output line.
    const { result } = JSON.parse(stdout.trim().split('\n').at(-1))
    const out = path.join(box, 'out', 'mono')
    if (
      result?.compileType !== 'mini' ||
      typeof result.enableSubPack !== 'boolean' ||
      result.tarFilePath !== path.join(out, 'dist.tar')
    )
      throw Error()
    for (const name of ['game.js', 'game.json', 'dist.tar']) {
      const stat = fs.lstatSync(path.join(out, name))
      if (!stat.isFile() || !stat.size) throw Error()
    }
    return { compiled: true, compileType: result.compileType, enableSubPack: result.enableSubPack }
  } catch (e) {
    if (e.killed) fail('PROVIDER_TIMEOUT', 'minidev 编译超时')
    fail('PREFLIGHT_FAILED', '支付宝小游戏官方隔离编译未通过，请核对工程与运行环境')
  }
}

export async function run(m, input, { root } = {}) {
  const {
    plan: { argv },
    files,
  } = request(m, input, root)
  const tool = installed(root)
  const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-alipay-')))
  try {
    if (files) return await build(tool, argv, files, box)
    return confirmedVersion(await readVersion(tool, argv, box, root))
  } finally {
    fs.rmSync(box, { recursive: true, force: true })
  }
}

export function confirmedVersion(result) {
  if (!ver(result)) fail('PROVIDER_FAILED', 'minidev 未返回有效版本号')
  if (result === '0.0.0')
    fail('VERSION_UNCONFIRMED', 'minidev 也会在缺少上传记录时返回 0.0.0，无法确认实际版本')
  return result
}

// Bind the exact native game tree. minidev owns compilation and any
// status polling. No implicit version selection or second publish action.
function capture({ project, appId }) {
  if (!path.isAbsolute(project) || path.resolve(project) !== project)
    fail('INVALID_ARGUMENT', '请指定原生小游戏工程绝对目录', ['project'])
  const files = gameFiles(project)
  for (const [name, data] of files) {
    const config = name === 'project.config.json'
    if (config || name === 'game.json') {
      const values = JSON.parse(data)
      for (const key of ['appId', 'appid'])
        if (values[key] && values[key] !== appId && !(config && values[key] === 'touristappid'))
          fail('INVALID_ARGUMENT', '工程 AppID 与调用目标不一致', ['appId'])
      if (config) {
        if (values.compileType !== 'game') fail('INVALID_ARGUMENT', '需使用小游戏工程', ['project'])
        // This IDE descriptor is not a runtime asset or a minidev build configuration.
        files.delete(name)
      }
    } else if (/(?:^|\/)(?:mini\.project|project\.config|app)\.json$/i.test(name))
      fail('INVALID_ARGUMENT', '仅支持不带额外构建配置的原生小游戏目录', ['project'])
  }
  return { files, sha256: hash(JSON.stringify(Array.from(files, ([name, bytes]) => [name, hash(bytes)]))) }
}

export function transferResult(result, args) {
  const { version, qrcodeUrl } = result ?? {}
  if (!result || result.error || result.experienceQrCodeUrl ||
      Object.keys(result).some(k => !['version', 'appId', 'qrcodeUrl', 'qrcodeSchema'].includes(k)) ||
      (result.appId !== undefined && result.appId !== args.appId) ||
      (args.version ? version !== args.version || qrcodeUrl !== undefined
        : typeof version !== 'string' || !/^[a-zA-Z0-9_.-]{1,128}$/.test(version) ||
          typeof qrcodeUrl !== 'string' || qrcodeUrl.length > 4096 ||
          !/^https:\/\/(?:[a-z0-9-]+\.)*(?:alipay\.com|alipayobjects\.com)\/[^\s\\]+$/i.test(qrcodeUrl)))
    fail('OUTCOME_UNKNOWN', 'minidev 无法核对目标或版本')
  return args.version ? { version } : { version, qrcodeUrl }
}

function transfer(action) {
  const preview = action === 'preview'
  const properties = {
    appId: { type: 'string', pattern: '^' + appId.pattern + '$', description: '支付宝小游戏 AppID' },
    project: { ...project, description: '可信小游戏工程绝对目录，根目录需含 game.js、game.json，不支持额外构建配置、脚本、密钥或链接。' },
    ...(!preview && { version: { ...release, pattern: '^(?!0\\.0\\.0$)(?:0|[1-9][0-9]{0,3})(?:\\.(?:0|[1-9][0-9]{0,3})){2}$' } }),
  }
  const argv = args => [action, '--project', 'game', '--app-id', args.appId, '--client-type', 'alipay',
    '--machine-output', ...(preview ? ['--no-auto-push'] : ['--game', '--version', args.version])]
  return {
    added: '0.41', maySubmit: true, outputFields: ['version'], argv,
    description: preview ? '上传小游戏预览包并保存预览码链接，不主动推送客户端。' : '只上传指定小游戏开发版本，不删除旧版本，不切换体验版。',
    details: 'macOS 需已安装 Lancer 0.0.6 和 minidev 2.2.5、已授权。绑定文件摘要，临时副本不含根目录 project.config.json。结果文件须在工程外。',
    input: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
    ...(preview && { requiredResult: true, privateFields: { qrcodeUrl: 'qrcodeUrl' },
      privateResult: ({ qrcodeUrl }) => ({ qrcodeUrl }) }),
    context(args, destination) {
      const digest = capture(args).sha256
      if (destination && destination.startsWith(fs.realpathSync(args.project) + path.sep))
        fail('INVALID_ARGUMENT', '预览链接须保存在工程外', ['resultFile'])
      return digest
    },
    prepare(args, _, digest) {
      const { entry } = installed(args.project)
      const file = authFile(args.project)
      const lancer = compiler()
      const { files, sha256 } = capture(args)
      if (sha256 !== digest) fail('LOCAL_FILE_CHANGED', '小游戏工程已变化，请重新预演')
      return async () => {
        const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-alipay-')))
        try {
          for (const [name, data] of files) atomic(path.join(box, 'game', name), data)
          const { stdout } = await promisify(execFile)(process.execPath,
            [entry, ...argv(args), '--identity-key-path', file], {
              cwd: box, timeout: 120000, killSignal: 'SIGKILL', maxBuffer: 1024 ** 2,
              env: { HOME: box, TMPDIR: box, PATH: '/usr/bin:/bin', LANCER_PATH: lancer },
            })
          const result = JSON.parse(stdout.trim().split('\n').at(-1))
          return transferResult(result, args)
        } finally {
          fs.rmSync(box, { recursive: true, force: true })
        }
      }
    },
  }
}

export function alipayWrite(m) {
  const action = m.path.join('.')
  if (m.tool === 'minidev' && m.version === version && m.name === 'alipay.minidev.' + action &&
      ['upload', 'preview'].includes(action)) return transfer(action)
  if (
    m.name !== 'alipay.minidev.app.set-experience' ||
    m.version !== version ||
    m.tool !== 'minidev' ||
    m.path.join('.') !== 'app.set-experience'
  )
    return
  const argv = (args) => [
    'app',
    'set-experience',
    '--app-id',
    args.appId,
    '--version',
    args.version,
    '--client-type',
    'alipay',
    '--machine-output',
  ]
  return {
    added: '0.40',
    maySubmit: true,
    argv,
    outputFields: ['version'],
    details:
      '使用已有 minidev 授权，仅设置支付宝端体验版。提交一次，最多查询 8 次。仅返回确认的版本号，不返回体验码链接。',
    input: {
      type: 'object',
      required: ['appId', 'version'],
      additionalProperties: false,
      properties: {
        appId: { type: 'string', pattern: '^' + appId.pattern + '$', description: '支付宝小游戏 AppID' },
        version: {
          type: 'string',
          pattern: '^[0-9]{1,4}\\.[0-9]{1,4}\\.[0-9]{1,4}$',
          description: '已上传的版本号',
        },
      },
    },
    prepare(args) {
      const tool = installed()
      const file = authFile()
      return async () => {
        const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-alipay-')))
        try {
          const raw = await runMinidev(tool, argv(args), box, file, experienceGate)
          const result = JSON.parse(raw)
          if (result?.expPackageVersion !== args.version || result.error || result.success === false)
            fail('OUTCOME_UNKNOWN', '无法确认体验版版本号')
          return { version: args.version }
        } finally {
          fs.rmSync(box, { recursive: true, force: true })
        }
      }
    },
  }
}
