import fs from 'node:fs'
import { screenshotWrite } from './ide-screenshot.mjs'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fail, resolveTool, runJson } from './tool.mjs'

// The help banner includes an absolute path. Keep only the skill version,
// group and leaf declarations. IDE application and skill versions differ.
export const policy = { 'check-ide-status': {}, 'get-user-appids': {} }
const notGame = new Set([
  'build-npm',
  'miniapp-get-attributes',
  'miniapp-get-computed-style',
  'miniapp-get-current-page-data',
  'miniapp-snapshot',
  'miniapp-runtime-info',
  'miniapp-wait-for-selector',
  'miniapp-page-action',
])
const localReads = new Set([
  'project-list',
  'get-project-windows-info',
  'miniapp-get-console-messages',
  'miniapp-get-simulator-network',
  'simulator-get-compile-mode-scenes',
])
const dangerous = new Set([
  'upload',
  'preview',
  'create-preview-qrcode',
  'share-minicode',
  'miniapp-execute-js',
  'logout',
  'debug-clear-cache',
  'quit',
])
export function parseHelp(text) {
  const version = text.split(/\r?\n/)[0].match(/\s+v([0-9]+\.[0-9]+\.[0-9]+)\s*$/)?.[1]
  const methods = [],
    names = new Set()
  let group
  const lines = text.split(/\r?\n/)
  for (const [i, line] of lines.entries()) {
    const header = line.match(/^\[([a-z-]+)\]/)
    if (header) group = header[1]
    const name = line.match(/^  ([a-z][a-z0-9-]+)$/)?.[1]
    if (!name || !group) continue
    if (names.has(name) || !/^    \S/.test(lines[i + 1] || '')) fail('INVALID_HELP', '抖音 IDE 命令定义异常')
    names.add(name)
    const nativeHelp = lines[i + 1].trim()
    const description =
      name === 'check-ide-status'
        ? '读取抖音 IDE 在线状态、登录是否过期、skill 版本。过滤当前用户和目录。'
        : name === 'get-user-appids'
          ? '查询账号下可见的 AppID、项目类型和沙盒标记。省略名称和账号信息。'
          : nativeHelp
    const read = Object.hasOwn(policy, name)
    methods.push({
      path: [name],
      group,
      description,
      ...(read ? { nativeHelp } : {}),
      risk:
        read || localReads.has(name)
          ? 'read'
          : dangerous.has(name)
            ? 'high-risk-write'
            : notGame.has(name)
              ? 'unknown'
              : 'write',
      input: { type: 'object', properties: {}, required: [], additionalProperties: false },
      output: null,
      auth: { mode: 'ide', client: 'Lightfold' },
      ...(read
        ? {}
        : {
            inputKnown: false,
            unsupported: notGame.has(name)
              ? '小程序专用，小游戏不适用'
              : localReads.has(name)
                ? '需要工程上下文或可能包含本机路径和调试内容'
                : '可能运行代码、改变 IDE 状态或上传包，不开放执行',
          }),
    })
  }
  if (!version || !methods.length) fail('INVALID_HELP', '未识别抖音 IDE 帮助格式')
  return { version, methods }
}
export function snapshot() {
  return JSON.parse(fs.readFileSync(new URL('./ide.json', import.meta.url)))
}
export function tool(root) {
  const t = resolveTool('douyinide', root)
  if (process.env.LOGNAME) t.env.LOGNAME = process.env.LOGNAME
  return t
}
export async function live({ root } = {}, selected = tool(root)) {
  const { file, env } = selected
  let out
  try {
    out = await promisify(execFile)(file, ['--help'], {
      env,
      cwd: os.homedir(),
      timeout: 8000,
      maxBuffer: 256 * 1024,
    })
  } catch {
    fail('INVALID_HELP', '抖音 IDE 未返回帮助')
  }
  return parseHelp(out.stdout)
}
export function plan(m) {
  return { argv: [...m.path, '-c', 'Lightfold'] }
}
export async function run(m, args, { root }) {
  const raw = await runJson(tool(root), plan(m).argv)
  if (m.path[0] === 'check-ide-status') {
    if (
      typeof raw.ideOnline !== 'boolean' ||
      (raw.loginExpired !== undefined && typeof raw.loginExpired !== 'boolean')
    )
      fail('PROVIDER_FAILED', 'IDE 状态格式异常')
    return { ideOnline: raw.ideOnline, loginExpired: raw.loginExpired, skillVersion: raw.skillVersion }
  }
  if (!Array.isArray(raw.appids)) fail('PROVIDER_FAILED', '抖音 IDE 没有返回应用列表')
  // The IDE can also return paths, user data and names. Keep only target identity.
  return {
    appids: raw.appids.map(({ appid, projectType, isSandbox }) => {
      if (typeof appid !== 'string' || typeof projectType !== 'string' || typeof isSandbox !== 'boolean')
        fail('PROVIDER_FAILED', 'IDE 应用身份不完整')
      return { appid, projectType, isSandbox }
    }),
  }
}

export function ideWrite(m) {
  return screenshotWrite(m, tool)
}
