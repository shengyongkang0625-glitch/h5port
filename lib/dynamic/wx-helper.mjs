import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { hash, json, atomic, collectFiles } from '../core.mjs'
import { fail, resolveTool, runJson } from './tool.mjs'
import { validate } from './validate.mjs'
import catalog from './wx-helper.json' with { type: 'json' }

// The CLI has text help only. Expand the documented onboarding api actions,
// excluding the three reserved for internal orchestration by Skill 1.0.8.
export const policy = Object.freeze(json(new URL('./wx-helper-reads.json', import.meta.url)))

function method(name) {
  const { properties, required = [], ...info } = catalog.commands[name]
  // The 0.40 write mapping only exposes a count, never the native uploader list.
  if (name === 'onboarding api get_dev_version_list') delete info.unsupported
  const workspace = { type: 'string', description: '微信小游戏助手工作区的绝对目录' }
  return {
    path: name.split(' '),
    ...info,
    input: {
      type: 'object',
      properties: { workspace, ...properties },
      required: ['workspace', ...required],
      additionalProperties: false,
    },
    output: null,
    ...(Object.hasOwn(policy, name) ? { auth: { mode: 'local' } } : {}),
  }
}

export function snapshot() {
  return { version: catalog.version, methods: structuredClone(Object.keys(catalog.commands).map(method)) }
}

// The npm CLI normally downloads updates in the background. Verify the
// reviewed entry and runtime without starting a shim or probing a new build.
export function installed(root) {
  const tool = resolveTool('minigame-helper', root)
  let file, pkg, dir
  try {
    file = fs.realpathSync(tool.file)
    dir = path.dirname(path.dirname(file))
    if (file !== path.join(dir, 'cli', 'index.js')) throw Error()
    pkg = json(path.join(dir, 'package.json'))
    if (pkg.name !== catalog.package) throw Error()
  } catch {
    fail('MISSING_TOOL', '未找到微信小游戏助手的 npm 入口')
  }
  if (pkg.version !== catalog.version) {
    const found =
      typeof pkg.version === 'string' && /^\d+\.\d+\.\d+$/.test(pkg.version) ? pkg.version : '未知'
    fail(
      'VERSION_MISMATCH',
      '微信小游戏助手需要 ' +
        catalog.version +
        '，PATH 首个版本为 ' +
        found +
        '。请检查当前 Node.js 环境中的 minigame-helper 顺序',
    )
  }
  try {
    for (const [relative, digest] of Object.entries(catalog.sha256)) {
      const target = path.join(dir, relative)
      if (!fs.lstatSync(target).isFile() || hash(fs.readFileSync(target)) !== digest) throw Error()
    }
  } catch {
    fail('SCHEMA_CHANGED', '微信小游戏助手文件与已核对的版本不符')
  }
  tool.env.MINIGAME_HELPER_DISABLE_AUTO_UPDATE = '1'
  return { ...tool, file: process.execPath, entry: file }
}

export async function live({ root } = {}) {
  installed(root)
  return snapshot()
}

export function plan(m, args) {
  const key = m.path.join(' ')
  if (!Object.hasOwn(policy, key)) fail('RESTRICTED', '该微信小游戏助手命令仅供查看')
  const { workspace, ...fields } = validate(method(key).input, args)
  if (!path.isAbsolute(workspace) || /[\r\n]/.test(workspace))
    fail('INVALID_ARGUMENT', '请指定助手工作区绝对目录', ['workspace'])
  const argv = ['--host', 'standalone', '--platform', 'skill', ...key.split(' '), '--workspace', workspace]
  for (const [field, value] of Object.entries(fields)) {
    const flag = policy[key].flags?.[field]
    if (!flag || typeof value !== 'string' || !value || /^-|[\r\n]/.test(value))
      fail('INVALID_ARGUMENT', '助手参数缺少安全映射', [field])
    argv.push('--' + flag, value)
  }
  return { argv }
}

export async function run(m, args) {
  const { argv } = plan(m, args)
  try {
    if (!fs.statSync(args.workspace).isDirectory()) throw Error()
  } catch {
    fail('INVALID_PROJECT', '未找到微信小游戏助手工作区', ['workspace'])
  }
  const tool = installed(args.workspace)
  // On first use the official onboarding CLI may create an active-project
  // binding and lock. Run that initialization only in a throwaway copy.
  const workspace = fs.realpathSync(args.workspace)
  const onboarding = m.path[0] === 'onboarding'
  const state = fs.lstatSync(path.join(workspace, '.weixin-minigame-helper'), { throwIfNoEntry: false })
  if (state && !state.isDirectory()) fail('INVALID_PROJECT', '助手目录不可为链接或文件')
  let scratch, raw
  try {
    if (onboarding && !state) {
      if (!fs.lstatSync(path.join(workspace, 'game.json'), { throwIfNoEntry: false })?.isFile())
        fail('INVALID_PROJECT', '首次检查请使用含 game.json 的小游戏目录，或已有助手工作区', ['workspace'])
      let files
      try {
        files = collectFiles(workspace)
      } catch {
        fail('INVALID_PROJECT', '首次检查需要可安全复制的小游戏工程')
      }
      scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-helper-'))
      for (const [name, body] of files) atomic(path.join(scratch, name), body)
      argv[argv.indexOf('--workspace') + 1] = scratch
    }
    const flags = [tool.entry, ...argv]
    if (process.platform === 'darwin' && fs.existsSync('/usr/bin/sandbox-exec')) {
      flags.unshift(
        '-D',
        'SOURCE=' + workspace,
        '-p',
        '(version 1)(allow default)(deny network*)(deny process-fork)(deny file-write* (subpath (param "SOURCE")))',
        tool.file,
      )
      tool.file = '/usr/bin/sandbox-exec'
    }
    raw = await runJson(tool, flags)
  } finally {
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true })
  }
  if (raw.authRequired) fail('AUTH_REQUIRED', '请在微信小游戏助手内完成授权')
  // Drop local panel URLs, project paths, account data and free-form messages.
  const fields = policy[m.path.join(' ')].booleans
  if (fields.some((k) => typeof raw[k] !== 'boolean')) fail('PROVIDER_FAILED', '助手未返回有效的本地状态')
  return Object.fromEntries(fields.map((k) => [k, raw[k]]))
}
