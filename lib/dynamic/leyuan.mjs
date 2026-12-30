import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { hash } from '../core.mjs'
import { parseJson } from '../provider-tools.mjs'
import { fail, resolveTool } from './tool.mjs'
import { stagedNode } from './local-cli.mjs'
import meta from './leyuan.json' with { type: 'json' }

const bound = { projectFields: { gameCode: 'gameCode' } }
export const policy = {
  version: { public: true },
  help: { public: true },
  status: { rootRequired: true },
  'bundle-check': { preflight: true },
  'game list': {},
  'game sdk-switches get': bound,
  'game sharing list': bound,
}
const gameCode = {
  type: 'string',
  pattern: '[A-Za-z0-9_-]{1,80}',
  description: '233 作品列表的 code，也可使用已绑定 gameCode 的 --root',
}
const inputs = {
  'bundle-check': {
    zip: { type: 'string', minLength: 1, maxLength: 4096, description: 'H5 游戏 ZIP 的绝对路径' },
  },
  'game/sdk-switches get': { gameCode },
  'game/sharing list': {
    gameCode,
    offset: { type: 'integer', minimum: 1, maximum: 10000 },
    pageSize: { type: 'integer', minimum: 1, maximum: 100 },
    materialId: { type: 'string', minLength: 1, maxLength: 128 },
    auditStatus: { type: 'integer', enum: [0, 1, 2] },
    status: { type: 'integer', enum: [0, 1] },
  },
}
export function snapshot() {
  return {
    version: meta.version,
    methods: Object.entries(meta.methods).map(([native, [risk, description]]) => {
      const properties = structuredClone(inputs[native] ?? {})
      return {
        path: native.split(/[ /]/),
        native,
        risk,
        description,
        auth:
          native.startsWith('game/') || ['auth', 'publish', 'upload-build'].includes(native)
            ? { mode: 'official-cli', refresh: false }
            : { mode: 'local' },
        input: {
          type: 'object',
          properties,
          required: Object.keys(properties).slice(0, 1),
          additionalProperties: false,
        },
        output: null,
      }
    }),
  }
}

export function binary(root) {
  let file = path.join(os.homedir(), '.233-agent/233')
  if (!fs.existsSync(file)) file = resolveTool('233', root, '233-' + meta.version).file
  try {
    if (fs.statSync(file).size < 1024 * 1024) {
      const bytes = fs.readFileSync(file)
      if (hash(bytes) === meta.sha256) return bytes
    }
  } catch {}
  fail('VERSION_MISMATCH', '需要官方 233 0.2.38 Node 版原文件，未运行更新命令')
}
export function live({ root } = {}) {
  binary(root)
  return snapshot()
}
function readStatus(root) {
  try {
    if (!fs.lstatSync(root).isDirectory() || !fs.lstatSync(path.join(root, 'index.html')).isFile())
      throw Error()
    const dir = path.join(root, '.233-agent'),
      file = path.join(dir, 'game.json')
    if (!fs.existsSync(dir)) return null
    if (!fs.lstatSync(dir).isDirectory()) throw Error()
    if (!fs.existsSync(file)) return null
    if (!fs.lstatSync(file).isFile() || fs.statSync(file).size > 65536) throw Error()
    const item = parseJson(fs.readFileSync(file, 'utf8')),
      code = item.gameCode ?? item.gameId
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(code ?? ''))) throw Error()
    return String(code)
  } catch {
    fail('INVALID_PROJECT', '--root 需要含 index.html 的 H5 目录及有效的已有绑定（如有）', ['root'])
  }
}
export function plan(m, args, { root }) {
  if (m.native === 'status') readStatus(root)
  if (m.native === 'bundle-check') {
    try {
      const st = fs.lstatSync(args.zip)
      if (
        !path.isAbsolute(args.zip) ||
        !st.isFile() ||
        !st.size ||
        st.size > 240 * 1024 ** 2 ||
        !/[.]zip$/i.test(args.zip)
      )
        throw Error()
    } catch {
      fail('INVALID_ARGUMENT', 'zip 需要现有普通 ZIP 文件的绝对路径（上限 240 MiB）', ['zip'])
    }
  }
  if (args.materialId !== undefined && !args.materialId.trim())
    fail('INVALID_ARGUMENT', '素材 ID 不可为空', ['materialId'])
  const argv = m.native.split(' ')
  if (args.zip) argv.push('<zip>')
  if (m.native === 'game/sharing list') argv.push('<filters.json>')
  return { argv, offline: !m.native.startsWith('game/'), ...(args.gameCode ? { input: args } : {}) }
}
export function grant(dir, online) {
  const src = path.join(os.homedir(), '.233-agent')
  let present = false,
    unexpired = false
  try {
    if (!fs.lstatSync(src).isDirectory()) throw Error()
    present = fs.lstatSync(path.join(src, 'token')).isFile()
    const file = path.join(src, 'token-meta.json')
    unexpired =
      present &&
      fs.lstatSync(file).isFile() &&
      Number(JSON.parse(fs.readFileSync(file, 'utf8')).accessTokenExpiresAt) > Date.now() + 30000
  } catch {}
  if (online && !unexpired)
    fail('AUTH_REQUIRED', '233 未授权或访问令牌已过期，未刷新。请在官方 233 工具中授权后重试')
  if (present) {
    fs.mkdirSync(dir)
    // No copied token contents. The native tool has no refresh file, even after a 401.
    for (const k of online ? ['token', 'token-meta.json'] : ['token'])
      fs.symlinkSync(path.join(src, k), path.join(dir, k))
  }
  return unexpired
}

function readResponse(native, gameCode, text) {
  try {
    const body = parseJson(text)
    const pick = (item, keys) =>
      Object.fromEntries(
        keys.filter((k) => ['string', 'number', 'boolean'].includes(typeof item[k])).map((k) => [k, item[k]]),
      )
    if (native === 'game/sdk-switches get') {
      if (String(body.gameCode) !== gameCode) throw Error()
      return {
        gameCode,
        switches: (body.switches ?? []).map((v) => pick(v, ['type', 'enabled', 'status', 'switchStatus'])),
      }
    }
    const list = body.dataList.map((v) => {
      if (native === 'game/list') {
        if (!v.code) throw Error()
        const item = pick(v, [
          'code',
          'name',
          'gameName',
          'version',
          'upgradeVersion',
          'status',
          'auditStatus',
        ])
        if (Array.isArray(v.gameMarks)) item.gameMarks = v.gameMarks.filter(Number.isSafeInteger)
        return item
      }
      if (!v.materialId || (v.gameCode != null && String(v.gameCode) !== gameCode)) throw Error()
      return pick(v, ['materialId', 'auditStatus', 'status'])
    })
    return { ...pick(body, ['offset', 'pageSize', 'total', 'totalCount']), dataList: list }
  } catch {
    fail('INVALID_RESPONSE', '233 返回的目标或数据结构不符')
  }
}
export function run(m, args, { root }) {
  const bytes = binary(root)
  return stagedNode(async (cwd, env, exec) => {
    const file = path.join(cwd, '233.cjs')
    fs.writeFileSync(file, bytes)
    env.ARK_PROJECT_STATE_DIR = cwd
    env.ARK_AUTH_DIR = path.join(cwd, 'auth')
    fs.writeFileSync(path.join(cwd, 'index.html'), '')
    const native = m.native
    if (native === 'help') return { help: await exec(file, ['help']) }
    if (native === 'version') {
      const version = await exec(file, ['version'])
      if (version !== meta.version) fail('VERSION_MISMATCH', '233 工具版本不符')
      return { version }
    }
    if (native === 'bundle-check') {
      const zip = path.join(cwd, 'game.zip')
      fs.copyFileSync(args.zip, zip)
      const result = await exec(file, [native, zip], {
        diagnose(stderr) {
          if (/Missing root index\.html/i.test(stderr))
            fail('PREFLIGHT_FAILED', '233 检查发现 ZIP 根目录缺少 index.html', ['zip'])
        },
      })
      if (!/^bundle=ok$/m.test(result) || !/^bundle-engine=h5$/m.test(result))
        fail('PREFLIGHT_FAILED', '缺少 233 H5 结构检查回执')
      const data = fs.readFileSync(zip)
      return {
        bundle: 'ok',
        engine: 'h5',
        scope: 'zip-structure-only',
        bytes: data.length,
        sha256: hash(data),
      }
    }
    const status = native === 'status'
    const gameCode = status ? readStatus(root) : args.gameCode
    if (gameCode)
      fs.writeFileSync(path.join(cwd, 'game.json'), JSON.stringify({ gameCode, packageType: 1024 }))
    const unexpired = grant(env.ARK_AUTH_DIR, !status)
    if (status) {
      const data = await exec(file, ['status'])
      if (!/^project-type=h5$/m.test(data) || !/^grant=(present|missing)$/m.test(data))
        fail('INVALID_RESPONSE', '233 状态格式不符')
      return {
        projectType: 'h5',
        gameCode,
        grantPresent: /^grant=present$/m.test(data),
        accessUnexpired: unexpired,
      }
    }
    const argv = native.split(' ')
    if (native === 'game/sharing list') {
      const { gameCode: _, ...filters } = args
      fs.writeFileSync(path.join(cwd, 'filters.json'), JSON.stringify(filters))
      argv.push('filters.json')
    }
    const guard = fileURLToPath(new URL('./leyuan-fetch.mjs', import.meta.url))
    return readResponse(native, gameCode, await exec(file, argv, { online: true, preload: guard }))
  })
}
