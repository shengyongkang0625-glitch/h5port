import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { hash } from '../core.mjs'
import { stagedNode } from './local-cli.mjs'
import { fail, resolveTool } from './tool.mjs'
import { validate } from './validate.mjs'
import packages from './minitool.json' with { type: 'json' }

const version = packages['minitool-cli'].version
const guide = 'https://miniapp-sandbox.xiaohongshu.com/minitool/guide/'
const local = { mode: 'local' }
const project = { rootRequired: true }
const preflight = { preflight: true }
const mutation = Object.freeze({ rootRequired: true, execute: true })
export const policy = {
  help: {},
  version: {},
  'docs urls': {},
  'docs index': {},
  'docs skill': {},
  'docs topics': {},
  'docs get': {},
  'agent-management status': project,
  'auth status': project,
  config: project,
  list: project,
  status: project,
  history: project,
  upload: mutation,
  preview: mutation,
  'upload-check': preflight,
  'preview-check': preflight,
  'edit-check': preflight,
  'submit-check': preflight,
}
const text = { type: 'string', minLength: 1, maxLength: 256 }
const id = { ...text, maxLength: 128, pattern: '^[a-zA-Z0-9_-]+$' }
const appId = { ...id, description: '小工具作品 ID，见 list' }
const file = { ...text, maxLength: 4096, description: 'ZIP 或图片的本机绝对路径，普通文件，最大 10 MiB' }
const title = { ...text, maxLength: 14 }
const codes = { type: 'array', items: text, maxItems: 128 }
const object = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const files = object({ file, type: { type: 'string', enum: ['pkg', 'image'], default: 'pkg' } }, ['file'])
const upload = object(
  {
    file: { ...file, description: '本机 ZIP 的绝对路径，最大 10 MiB' },
    type: { type: 'string', enum: ['pkg'], default: 'pkg' },
    expectedSha256: {
      type: 'string',
      pattern: '^[a-f0-9A-F]{64}$',
      description: '已确认原包的 upload-check.data.sha256',
    },
  },
  ['file', 'expectedSha256'],
)
const preview = object(
  {
    pkgFileId: text,
    md5: { type: 'string', pattern: '^[a-fA-F0-9]{32}$' },
    appName: title,
    iconFileId: text,
    version: { ...text, description: 'x.y.z' },
  },
  ['pkgFileId', 'md5'],
)
const edit = object({ appId, appName: title, slogan: title, iconFileId: text, coverFileId: text }, [
  'appId',
  'appName',
  'slogan',
  'iconFileId',
])
const submit = object(
  {
    ...preview.properties,
    ...edit.properties,
    categories: { ...codes, minItems: 1, maxItems: 1 },
    authorizations: codes,
    advancedAbilities: codes,
    paySetting: object(
      {
        payMode: { type: 'integer', enum: [0, 1] },
        price: text,
        priceChangeReason: { type: 'string', maxLength: 2048 },
      },
      ['payMode'],
    ),
    rewardAbility: object({
      rewardEnabled: { type: 'boolean' },
      rewardMessage: { type: 'string', maxLength: 15 },
    }),
  },
  ['appName', 'slogan', 'iconFileId', 'coverFileId', 'version', 'pkgFileId', 'md5', 'categories'],
)
const detail = object({ appId }, ['appId'])
const checks = {
  'upload-check': ['离线校验 H5 ZIP 或图片，检查 ZIP 入口内联脚本，返回摘要', 'inspectMiniToolFile', files],
  'preview-check': ['离线校验预览参数，不生成预览', 'miniToolPreviewSchema', preview],
  'edit-check': ['离线校验编辑参数，不保存资料', 'miniToolEditSchema', edit],
  'submit-check': ['离线校验提审参数，不校验账号权限或提交审核', 'parseMiniToolReview', submit],
}
const topic = {
  ...text,
  pattern: '^[a-z0-9][a-z0-9_-]*(?:[.][a-z0-9_-]+)*$',
  description: '例如 h5.zip 或 api.leaderboard',
}
// Same operations as MINITOOL_ROUTES. Expose the SDK transport on the
// native method so callers can discover it without a duplicate alias.
const routes = {
  list: ['GET', 'list'],
  status: ['GET', 'detail'],
  history: ['GET', 'history_version'],
  config: ['GET', 'config'],
  submit: ['POST', 'save'],
  edit: ['POST', 'base/save'],
  preview: ['POST', 'preview_code'],
}
const reads = {
  help: ['读取小工具 CLI 基础帮助'],
  version: ['读取小工具 CLI 版本'],
  'docs urls': ['查看官方文档入口'],
  'docs index': ['读取公开文档索引'],
  'docs skill': ['读取官方 Skill 文本，不安装或执行'],
  'docs topics': ['读取官方主题表，查找 ZIP、排行榜、云存储等客户端 API'],
  'docs get': [
    '按 docs.topics 中的键读取官方文档，例如 h5.zip',
    {
      ...object({ topic, topics: { type: 'array', minItems: 1, maxItems: 8, items: topic } }),
      oneOf: [{ required: ['topic'] }, { required: ['topics'] }],
    },
  ],
  'agent-management status': ['检查 --root 对应项目的 Agent 托管状态，不开启托管'],
  'auth status': ['读取已有文件授权状态，不登录或续期'],
  config: ['读取当前账号的分类、权限、能力与发布设置范围'],
  list: [
    '分页查询当前账号作品 ID、名称、状态与版本',
    object({
      pageNum: { type: 'integer', minimum: 1, maximum: 2147483647, default: 1 },
      pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
    }),
  ],
  status: ['查询指定作品状态', detail],
  history: ['查询指定作品历史版本', detail],
}
const restricted = {
  setup: '安装 Skill 或变更项目托管',
  'agent-management on': '启用项目托管',
  'agent-management off': '停用项目托管',
  'skill list': '运行外部 Skill 工具查询清单',
  'skill check': '运行外部 Skill 工具检查版本',
  'skill install': '安装 Skill',
  'skill update': '更新 Skill',
  'skill-read': '读取本地 Skill 并上报',
  mcp: '启动 MCP 服务',
  dev: '启动开发工作台',
  inspect: '启动调试检查',
  login: '发起登录',
  logout: '退出登录',
  'auth storage': '管理授权存储',
  whoami: '查询身份，可能刷新凭据',
  edit: '保存作品资料',
  submit: '提交审核',
}
function method(name) {
  const check = checks[name],
    read = reads[name]
  const write = name === 'upload' || name === 'preview'
  const managed = policy[name]?.rootRequired && name !== 'agent-management status'
  const online = name.startsWith('docs ') && name !== 'docs urls'
  const auth = managed
    ? { mode: 'official-cli', refresh: false, storage: 'file', agentManagement: 'on' }
    : online
      ? { mode: 'public' }
      : local
  const writeCheck = checks[name + '-check']
  const http = routes[name] && {
    method: routes[name][0],
    host: 'edith.xiaohongshu.com',
    path: '/api/sns/v2/creator/red_app/third/' + routes[name][1],
  }
  return {
    path: name.split(' '),
    native: check?.[1] ?? (['help', 'version'].includes(name) ? '--' + name : name),
    description:
      name === 'upload'
        ? '上传核对过摘要的 ZIP，返回文件 ID，不提审'
        : name === 'preview'
          ? '用已上传包创建真机预览，保存本机私有二维码，不提审'
          : (check?.[0] ?? read?.[0] ?? restricted[name]),
    docs: guide + (name === 'upload-check' ? 'docs/h5-zip.md' : 'llms.txt'),
    ...(managed
      ? {
          details:
            '--root 使用已开启 Agent 托管的原生工程。仅读取有效的官方文件登录态，不使用钥匙串、不续期。',
        }
      : {}),
    ...(http ? { http } : {}),
    ...(name === 'upload'
      ? {
          details:
            '仅对已托管工程执行。上传 ZIP 前核对摘要，官方 SDK 申请上传许可并传输文件。fileId 不是作品 ID。',
        }
      : {}),
    ...(check || http ? { sdk: '@skillbuilder/minitool-core@' + packages['minitool-core'].version } : {}),
    ...(!check && !read && !write && !writeCheck
      ? {
          unsupported: writeCheck
            ? '仅可运行 ' + name + '-check 离线检查'
            : '可能改变本地或远端状态，仅供查阅',
        }
      : {}),
    auth: read || check || write ? auth : { mode: 'official-cli' },
    risk: check
      ? 'preflight'
      : read
        ? 'read'
        : writeCheck ||
            [
              'login',
              'logout',
              'setup',
              'agent-management on',
              'agent-management off',
              'auth storage',
              'skill install',
              'skill update',
            ].includes(name)
          ? 'high-risk-write'
          : 'unknown',
    input: name === 'upload' ? upload : (check?.[2] ?? read?.[1] ?? writeCheck?.[2] ?? object({})),
    output: null,
  }
}
export function snapshot() {
  return structuredClone({
    version,
    methods: [...Object.keys(policy), ...Object.keys(restricted)].map(method),
  })
}
function digest(dir) {
  const hash = createHash('sha256')
  for (const base of ['package.json', 'bin', 'lib']) {
    const root = path.join(dir, base)
    if (!fs.existsSync(root)) continue
    const names =
      base === 'package.json'
        ? [base]
        : fs
            .readdirSync(root, { recursive: true })
            .filter((n) => n.endsWith('.js'))
            .sort()
            .map((n) => path.join(base, n))
    for (const name of names) {
      const file = path.join(dir, name)
      if (fs.realpathSync(file) !== file || !fs.lstatSync(file).isFile()) throw Error()
      const bytes = fs.readFileSync(file)
      hash.update(name.split(path.sep).join('/') + '\0' + bytes.length + '\0').update(bytes)
    }
  }
  return hash.digest('hex')
}
function installed(root) {
  const { file } = resolveTool('redminitool', root, 'redminitool-' + version)
  const entry = fs.realpathSync(file)
  const modules = path.resolve(path.dirname(entry), '../../..')
  const dir = path.join(modules, '@skillbuilder')
  if (
    path.basename(modules) !== 'node_modules' ||
    entry !== path.join(dir, 'minitool-cli/bin/redminitool.js')
  )
    fail('MISSING_TOOL', '请在工程外提供 @skillbuilder/minitool-cli@' + version + ' 的 redminitool 入口')
  try {
    const { resolve } = createRequire(entry)
    for (const [name, record] of Object.entries(packages)) {
      const resolved = resolve('@skillbuilder/' + name)
      const base = path.dirname(path.dirname(resolved))
      // npm --prefix hoists dependencies. npm --global nests them in the CLI.
      if (
        base !== path.join(dir, name) &&
        base !== path.join(dir, 'minitool-cli/node_modules/@skillbuilder', name)
      )
        throw Error()
      if (JSON.parse(fs.readFileSync(path.join(base, 'package.json'))).version !== record.version)
        fail('VERSION_MISMATCH', '需要 @skillbuilder/' + name + '@' + record.version)
      if (digest(base) !== record.sha256 || resolved !== path.join(base, 'lib/index.js')) throw Error()
    }
  } catch (e) {
    if (e.code === 'VERSION_MISMATCH') throw e
    fail('SCHEMA_CHANGED', '小工具 CLI 或其官方依赖与核对版本不一致')
  }
  return { entry, modules }
}
export function live({ root } = {}) {
  installed(root)
  return snapshot()
}
function identityHome() {
  const e = process.env
  const home = os.homedir()
  if (
    (e.REDMINITOOL_HOME !== undefined && path.resolve(e.REDMINITOOL_HOME) !== path.resolve(home)) ||
    (e.REDMINITOOL_ENV ?? 'prod') !== 'prod' ||
    (e.REDMINITOOL_API_URI ?? 'https://edith.xiaohongshu.com') !== 'https://edith.xiaohongshu.com' ||
    (e.REDMINITOOL_SOURCE ?? 'thirdAgent') !== 'thirdAgent'
  )
    fail('TARGET_CONFLICT', '小工具仅支持默认生产环境、默认用户目录和 thirdAgent 来源，不切换账号或环境')
  return fs.realpathSync(home)
}
function directory(root, field = 'root') {
  try {
    if (!fs.lstatSync(root).isDirectory()) throw Error()
    return fs.realpathSync(root)
  } catch {
    fail('INVALID_PROJECT', (field === 'root' ? '--root' : field) + ' 需要已有的项目目录，不能是符号链接', [field])
  }
}
export function plan(m, input, { root } = {}) {
  const name = m.path.join(' ')
  if (!Object.hasOwn(policy, name)) fail('RESTRICTED', '该小工具命令仅供查看')
  const args = validate(method(name).input, input)
  if (Object.hasOwn(checks, name)) {
    if (
      name === 'upload-check' &&
      (!path.isAbsolute(args.file) ||
        ((args.type ?? 'pkg') === 'pkg' && path.extname(args.file).toLowerCase() !== '.zip'))
    )
      fail('INVALID_ARGUMENT', 'file 需要绝对路径，pkg 需要 .zip 后缀', ['file'])
    return {
      offline: true,
      sdk: method(name).sdk,
      validator: checks[name][1],
      fields: Object.keys(args),
      note: '只生成调用计划。去掉 --dry-run 才会执行官方离线预检。',
    }
  }
  if (policy[name].rootRequired) {
    identityHome()
    const project = directory(root)
    if (
      name === 'upload' &&
      (!path.isAbsolute(args.file) || path.extname(args.file).toLowerCase() !== '.zip')
    )
      fail('INVALID_ARGUMENT', '需指定 ZIP 绝对路径', ['file'])
    const argv = ['agent-management', 'status', '--project', project, '--json']
    if (name === 'agent-management status') return { offline: true, argv }
    return {
      offline: name === 'auth status',
      requires: 'agent-management on',
      ...(method(name).http ? { http: method(name).http } : {}),
      refresh: false,
      operation: name,
      ...(policy[name].execute
        ? {
            requiresExecute: true,
            fields: Object.keys(args),
            ...(name === 'upload' ? { expectedSha256: args.expectedSha256 } : {}),
            note: '执行将发起远端写入。仅在获授权后单独传 --execute。',
          }
        : {}),
      gate: argv,
    }
  }
  if (name === 'help' || name === 'version') return { offline: true, argv: ['--' + name] }
  return {
    offline: name === 'docs urls',
    argv: [...name.split(' '), ...(args.topics ?? (args.topic ? [args.topic] : [])), '--json'],
  }
}
function copyInput(file, cwd, type) {
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants
  let fd
  try {
    const before = fs.lstatSync(file)
    if (!before.isFile()) throw Error()
    fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    const stat = fs.fstatSync(fd)
    if (
      !stat.isFile() ||
      stat.ino !== before.ino ||
      stat.dev !== before.dev ||
      stat.size <= 0 ||
      stat.size > 10 * 1024 * 1024
    )
      throw Error()
    const bytes = Buffer.alloc(stat.size)
    if (fs.readSync(fd, bytes) !== stat.size || fs.readSync(fd, Buffer.alloc(1)) !== 0) throw Error()
    const target = path.join(cwd, type === 'pkg' ? 'input.zip' : 'input.image')
    fs.writeFileSync(target, bytes, { flag: 'wx', mode: 0o600 })
    return { file: target, sha256: hash(bytes) }
  } catch {
    fail('INVALID_ARGUMENT', 'file 需为可读、非空的普通文件，最大 10 MiB，不接受符号链接', ['file'])
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}
function decode(text) {
  try {
    return JSON.parse(text)
  } catch {
    fail('PROVIDER_FAILED', '小工具未返回有效 JSON')
  }
}
async function check({ entry, modules }, cwd, exec, name, args) {
  const runner = path.join(cwd, 'check.cjs')
  fs.copyFileSync(new URL('./minitool-check.cjs', import.meta.url), runner)
  const type = args.type ?? 'pkg'
  const copy = name === 'upload-check' ? copyInput(args.file, cwd, type) : null
  const input = copy ? { file: copy.file, type } : args
  const response = decode(await exec(runner, [entry, name, JSON.stringify(input)], { modules }))
  if (!response.ok && response.code === 'INLINE_SCRIPT')
    fail(
      'INLINE_SCRIPT',
      '小红书会拦截 index.html 的内联脚本。请将启动代码移到包内 .js 文件并通过 <script src="./boot.js"></script> 引用。',
      ['file'],
    )
  if (!response.ok || !response.data?.valid || (copy && response.data.sha256 !== copy.sha256))
    fail(
      'PREFLIGHT_FAILED',
      response.reason || '小工具官方离线校验未通过，请检查参数或文件',
      copy ? ['file'] : response.fields,
    )
  return response.data
}

function privateQR(cwd, data) {
  // stagedNode removes its working directory, so persist only the private PNG.
  try {
    const bytes = fs.readFileSync(path.join(cwd, 'preview.png'))
    if (bytes.length < 8 || bytes.length > 2 ** 20 || bytes.readUInt32BE() !== 0x89504e47) throw Error()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-xhs-'))
    const qrCodePath = path.join(dir, 'preview.png')
    fs.writeFileSync(qrCodePath, bytes, { mode: 0o600, flag: 'wx' })
    return { ...data, qrCodePath }
  } catch {
    fail('PREVIEW_CREATED', '预览已创建，但保存二维码失败。请勿自动重试。')
  }
}

async function session({ entry, modules }, name, args, home, cwd, execute = false) {
  const write = ['upload', 'preview', 'edit-existing', 'submit-existing'].includes(name)
  if (write !== execute) fail('EXECUTE_REQUIRED', '此方法需要显式执行许可')
  const dir = path.join(home, '.redminitool')
  const required = '需要有效的 redminitool 文件授权，仅读取已有会话，不登录或续期'
  try {
    const stat = fs.lstatSync(dir)
    if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077) throw Error()
  } catch {
    fail('AUTH_REQUIRED', required)
  }
  const worker = fileURLToPath(
    new URL(write ? './minitool-write.cjs' : './minitool-read.cjs', import.meta.url),
  )
  const allow = [
    worker,
    path.join(path.dirname(worker), 'minitool-session.cjs'),
    modules,
    path.join(dir, 'auth.json'),
    path.join(dir, 'config.json'),
  ]
  let stdout, response, workerError
  try {
    ;({ stdout } = await promisify(execFile)(
      process.execPath,
      [
        '--permission',
        ...allow.map((file) => '--allow-fs-read=' + file),
        ...(write ? ['--allow-fs-read=' + cwd, '--allow-fs-write=' + cwd] : []),
        worker,
        entry,
        name,
        JSON.stringify(args),
        ...(write ? ['--execute'] : []),
      ],
      {
        cwd,
        env: { HOME: home, TMPDIR: cwd, NODE_ENV: 'test', CI: '1', NODE_NO_WARNINGS: '1' },
        timeout: write ? 120000 : 40000,
        killSignal: 'SIGKILL',
        maxBuffer: 4194304,
      },
    ))
    if (!write) response = decode(stdout)
  } catch (error) {
    if (!write) fail('PROVIDER_FAILED', '小工具只读进程未完成')
    // Never forward SDK stderr (it can include temporary credentials).
    workerError = error.killed ? 'TIMEOUT' : /ERR_ACCESS_DENIED/.test(error.stderr) ? 'PERMISSION' : 'EXIT'
  }
  if (write) {
    try {
      response = decode(fs.readFileSync(path.join(cwd, 'receipt.json'), 'utf8'))
    } catch {
      let phase
      try {
        phase = fs.readFileSync(path.join(cwd, 'phase'), 'utf8')
      } catch {}
      const hint = workerError ? ' (' + workerError + ')' : ''
      if (phase === 'created') fail('PREVIEW_CREATED', '已创建预览，但二维码生成失败。请勿重复创建。')
      if (phase === 'permit') fail('PERMIT_FAILED', '许可阶段中断，尚未启动文件传输')
      fail(
        'OUTCOME_UNKNOWN',
        (phase === 'storage' ? '传输阶段未收到上传回执，请勿自动重试' : '未能确认写入结果，禁止自动重试') +
          hint,
      )
    }
  }
  if (!response?.ok) {
    if (response.code === 'AUTH_REQUIRED') fail('AUTH_REQUIRED', required)
    if (write) {
      const errors = {
        API_REJECTED: '小红书拒绝请求，请核对上传文件和账号权限',
        STORAGE_REJECTED: '存储服务拒绝上传，请检查文件和账号权限',
        PERMIT_FAILED: '未取得有效上传许可，未传输文件',
        TARGET_CONFLICT: '上传目标不在允许的官方域名内，未传输文件',
        PREFLIGHT_FAILED: '未通过官方参数校验，未请求写入',
        PREVIEW_CREATED: '已创建预览，但二维码生成失败。请勿重复创建。',
        LOCAL_FILE_CHANGED: '待上传文件与已确认摘要不一致，未上传',
      }
      if (Object.hasOwn(errors, response.code)) fail(response.code, errors[response.code])
      fail('OUTCOME_UNKNOWN', '写入结果未知，禁止自动重试')
    }
    if (response.code === 'API_REJECTED')
      fail(
        'API_REJECTED',
        ['status', 'history'].includes(name)
          ? '小红书拒绝此项作品查询。请从 list 核对当前账号的作品 appId，预览回执中的 ID 可能无法查询。'
          : '小红书拒绝此项查询，请核对当前账号权限和参数。',
      )
    if (response.code === 'INVALID_RESPONSE')
      fail('INVALID_RESPONSE', '小红书返回的内容不符合官方 SDK 的数据格式，无法确认结果')
    if (response.code === 'REQUEST_FAILED')
      fail('REQUEST_FAILED', '小红书只读请求失败，请检查网络和接口可用性')
    fail('PROVIDER_FAILED', '小工具官方只读查询失败，请核对权限和目标')
  }
  return name === 'preview' ? privateQR(cwd, response.data) : response.data
}

export async function run(m, args, ctx = {}) {
  const name = m.path.join(' '),
    spec = plan(m, args, ctx)
  if (spec.requiresExecute && ctx.execute !== true) fail('EXECUTE_REQUIRED', '需授权并指定 --execute')
  const tool = installed(ctx.root)
  return stagedNode(async (cwd, env, exec) => {
    // Disable upstream telemetry and update notifications on all paths.
    env.NODE_ENV = 'test'
    if (spec.validator) return check(tool, cwd, exec, name, args)
    const gated = policy[name].rootRequired
    if (gated) env.REDMINITOOL_HOME = identityHome()
    const opts = gated
      ? {}
      : spec.offline
        ? { modules: tool.modules }
        : { online: true, preload: fileURLToPath(new URL('./minitool-docs.mjs', import.meta.url)) }
    const text = await exec(tool.entry, spec.gate ?? spec.argv, opts).catch((error) => {
      if (error.code === 'UPSTREAM_ERROR')
        fail('UPSTREAM_ERROR', '未能读取小工具公开文档，请核对网络及 docs.topics 中的主题键')
      throw error
    })
    if (name === 'version') {
      if (!text.includes('redminitool v ' + version)) fail('VERSION_MISMATCH', '小工具 CLI 版本不符')
      return version
    }
    if (name === 'help') return text
    const { ok, data } = decode(text)
    if (!ok || !data) fail('PROVIDER_FAILED', '小工具未返回有效结果')
    if (!spec.gate) return data
    if (data.agentManagement !== 'on')
      fail('CAPABILITY_DISABLED', '此项目未开启小工具 Agent 托管，未读取账号。请由用户决定是否开启。')
    if (spec.requiresExecute) {
      if (name === 'upload') {
        // Check the staged bytes, not a second read from the caller's path.
        const snapshot = await check(tool, cwd, exec, 'upload-check', args)
        if (snapshot.sha256 !== args.expectedSha256.toLowerCase())
          fail('LOCAL_FILE_CHANGED', 'ZIP 与已确认的 SHA-256 不一致，未上传', ['expectedSha256'])
        args = { expectedSha256: snapshot.sha256 }
      } else await check(tool, cwd, exec, 'preview-check', args)
    }
    return session(tool, name, args, env.REDMINITOOL_HOME, cwd, ctx.execute === true)
  })
}

// Only existing apps. Keep the native project-management gate and the
// pinned SDK validator even when the caller supplies every field.
export function miniWrite(m) {
  const name = m.path.join(' ')
  if (m.version !== version || !['edit', 'submit'].includes(name)) return
  const review = name === 'submit'
  const input = structuredClone(checks[name + '-check'][2])
  for (const k of ['paySetting', 'rewardAbility', 'authorizations', 'advancedAbilities']) delete input.properties[k]
  input.properties.project = { type: 'string', minLength: 1, maxLength: 4096, description: '已开启托管的项目绝对目录' }
  input.required = [...new Set([...input.required, 'appId', 'project'])]
  for (const field of ['appName', 'slogan', 'coverFileId', 'iconFileId', 'pkgFileId'])
    if (input.properties[field]) input.properties[field].pattern = '^(?=.*\\S)[^\\p{Cc}]+$'
  if (review) input.properties.categories.items.pattern = '^[^\\s\\p{Cc}]+$'
  if (review) input.properties.version.pattern = '^\\d+\\.\\d+\\.\\d+$'
  return {
    added: '0.40', transport: 'sdk', input, maySubmit: review, outputFields: ['appId'],
    auth: { mode: 'official-cli', storage: 'file', refresh: false, agentManagement: 'on' },
    steps: [...(review ? [{ operation: 'getConfig', effect: 'read' }] : []),
      { operation: review ? 'submitReview' : 'edit', effect: 'write' }],
    details: '仅限指定 appId 的已有作品。先核验项目托管与官方参数。不会新建作品或配置付费、赞赏和权限。' +
      (review ? '提交审核后需另查平台状态。' : '保存作品基础资料。'),
    argv(values) {
      if (!path.isAbsolute(values.project)) fail('INVALID_ARGUMENT', '请指定托管项目的绝对路径', ['project'])
      return [name, '--project', values.project]
    },
    context: ({ project }) => directory(project, 'project'),
    async prepare({ project, ...args }, _, confirmed) {
      if (directory(project, 'project') !== confirmed) fail('LOCAL_FILE_CHANGED', '项目目录变化，请重新预演')
      const tool = installed(confirmed)
      const home = identityHome()
      const status = await run({ path: ['agent-management', 'status'] }, {}, { root: confirmed })
      if (status?.agentManagement !== 'on') fail('CAPABILITY_DISABLED', '请核对该项目的 Agent 托管状态')
      await stagedNode((cwd, env, exec) => check(tool, cwd, exec, name + '-check', args))
      return () => stagedNode((cwd) => session(tool, name + '-existing', args, home, cwd, true))
    },
  }
}
