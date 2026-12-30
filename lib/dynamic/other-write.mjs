import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { versionWrite } from './leyuan-artifact.mjs'
import { binary, grant } from './leyuan.mjs'
import { stagedNode } from './local-cli.mjs'
import { fail } from './primitives.mjs'
import { validate } from './validate.mjs'

const id = '[1-9][0-9]{0,18}'
const storage = { pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$' }
const uid = { type: 'string', pattern: '^' + id + '$' }
const unsafeText = /^[-@~/\s]|[\p{Cc}\\/]|\s$|(?:\bBearer\s|-----BEGIN |(?:token|secret|authorization|cookie|password|api[_-]?key|signature)\s*[:=])/iu
const sameId = (value, expected) =>
  (typeof value === 'string' || Number.isSafeInteger(value)) && String(value) === String(expected)
const video = {
  video: { pattern: '^(?:BV[0-9A-Za-z]{10}|' + id + ')$' },
  toy: { format: 'int64', minimum: 1, description: '明确指定目标 Toy ID' },
}
const toyRules = {
  'video bind': video,
  'video unbind': video,
  'shared-storage create': { name: { minLength: 1, maxLength: 128, pattern: '^(?![-@~/\\s])(?!.*[\\p{Cc}\\\\/])[^\\p{Cc}\\\\/]*[^\\p{Cc}\\\\/\\s]$' } },
  'shared-storage delete': { 'storage-id': storage },
  'shared-storage grant': { 'storage-id': storage, uid: { items: uid, minItems: 1, maxItems: 20, uniqueItems: true } },
  'shared-storage revoke': { 'storage-id': storage, uid },
}

function toyResult(key, raw, args) {
  const target = args['storage-id']
  if (key.startsWith('video ')) {
    const videoId = args.video.startsWith('BV') ? raw.bvid : raw.aid
    return sameId(raw.toy_id, args.toy) && sameId(videoId, args.video) &&
      (raw.unbound ?? false) === (key === 'video unbind')
  }
  if (key === 'shared-storage create') {
    const result = raw.storage ?? raw
    return typeof result.storage_id === 'string' && new RegExp(storage.pattern).test(result.storage_id) &&
      (result.name === undefined || result.name === args.name)
  }
  if (raw.storage_id !== undefined && raw.storage_id !== target) return false
  if (key === 'shared-storage delete') return raw.deleted === true && raw.storage_id === target
  if (key === 'shared-storage revoke')
    return raw.revoked === true && raw.storage_id === target && sameId(raw.uid, args.uid)
  // A grant can exit zero with only some UIDs granted. Never infer success
  // from the exit code, or expose grantee profiles in a generic receipt.
  if (raw.failed != null && (!Array.isArray(raw.failed) || raw.failed.length)) return false
  if (!Array.isArray(raw.granted) || raw.granted.length !== args.uid.length) return false
  return args.uid.every((value) => raw.granted.some((g) => sameId(g?.uid ?? g, value)))
}

function toyWrite(m) {
  const key = m.path.join(' ')
  if (!Object.hasOwn(toyRules, key)) return
  const input = structuredClone(m.input)
  const { args, flags } = m.binding
  // --yes is owned by the confirmed transport, never an input field.
  delete input.properties.yes
  input.required = Object.keys(toyRules[key])
  for (const k of input.required) {
    Object.assign(input.properties[k], toyRules[key][k])
    delete input.properties[k].default
  }
  return {
    input: structuredClone(input),
    details: key === 'shared-storage grant'
      ? '仅当官方回执覆盖全部请求 UID 且无失败项时才返回 dispatched。不会返回用户资料，部分成功视为 unknown。'
      : m.details,
    argv(fields) {
      const values = validate(input, fields)
      if (values.name && unsafeText.test(values.name))
        fail('INVALID_ARGUMENT', '请提供有效的存档名称', ['name'])
      const ids = [].concat(values.uid ?? [])
      if (ids.some((v) => BigInt(v) > 9223372036854775807n))
        fail('INVALID_ARGUMENT', '请提供不重复的有效 UID', ['uid'])
      if (values.video && !values.video.startsWith('BV') && BigInt(values.video) > 9223372036854775807n)
        fail('INVALID_ARGUMENT', '视频编号超出范围', ['video'])
      const argv = [...m.path, ...args.flatMap((k) => values[k])]
      for (const [field, flag] of Object.entries(flags)) {
        argv.push('--' + flag)
        if (field !== 'yes') argv.push(String(values[field]))
      }
      return [...argv, '--json']
    },
    verify: (raw, values) => toyResult(key, raw, values),
  }
}

const gameCode = { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' }
const bool = { type: 'boolean' }
const switches = {
  animationEnabled: bool,
  duration: { type: 'integer', minimum: 1 },
  message: { type: 'string', maxLength: 60 },
  floatingEnabled: bool,
  position: { type: 'integer', enum: [1, 2, 3, 4] },
  showCreator: bool,
  showShare: bool,
}
const schema = (fields, required = Object.keys(fields)) => ({
  type: 'object', properties: { gameCode, ...fields }, required: ['gameCode', ...required],
  additionalProperties: false,
})

function leyuanWrite(m) {
  const version = versionWrite(m.native, schema)
  if (version) return version
  const sdk = m.native === 'game/sdk-switches set'
  if (!sdk && !['game/sharing enable', 'game/sharing disable'].includes(m.native)) return
  const [command, action] = m.native.split(' ')
  const input = sdk
    ? { ...schema(switches, []), minProperties: 2 }
    : schema({ materialId: { type: 'string', pattern: '^[A-Za-z0-9]{1,30}$' } })
  function argv(args) {
    if (!sdk) return [command, action, args.materialId]
    if (Object.keys(args).length < 2 || args.message?.length > 60 || (args.message && unsafeText.test(args.message)) ||
        (args.floatingEnabled === false && (args.showCreator || args.showShare)) ||
        (args.floatingEnabled === true && args.showCreator === false && args.showShare === false))
      fail('INVALID_ARGUMENT', '请提供有效的 SDK 开关改动，启用悬浮球时请至少保留一个按钮')
    return [command, action, 'request.json']
  }
  return {
    input: structuredClone(input),
    argv: (args) => argv(validate(input, args)),
    maySubmit: sdk, // An enabled creator message can trigger text review.
    details: sdk
      ? '直接传 gameCode 和本次修改的字段。启用悬浮球时至少保留一个按钮。创作者留言可能触发文字审核。'
      : '按 gameCode 和 materialId 查询并核对素材归属，只切换指定素材的启用状态。',
    prepare(values) {
      const args = validate(input, values)
      const commandArgs = argv(args)
      const { gameCode, ...patch } = args
      const bytes = binary()
      let started = false
      return async () => {
        if (started) fail('RESTRICTED', '233 写入不可重复执行')
        started = true
        return stagedNode(async (cwd, env, exec) => {
          const file = path.join(cwd, '233.cjs')
          env.ARK_PROJECT_STATE_DIR = cwd
          env.ARK_AUTH_DIR = path.join(cwd, 'auth')
          env.LIGHTFOLD_233_GAME_CODE = gameCode
          grant(env.ARK_AUTH_DIR, true)
          fs.writeFileSync(file, bytes)
          fs.writeFileSync(path.join(cwd, 'index.html'), '')
          fs.writeFileSync(path.join(cwd, 'game.json'), JSON.stringify({ gameCode, packageType: 1024 }))
          if (sdk) fs.writeFileSync(path.join(cwd, 'request.json'), JSON.stringify(patch))
          const preload = fileURLToPath(new URL('./leyuan-write-fetch.mjs', import.meta.url))
          try {
            const raw = await exec(file, commandArgs, { online: true, preload })
            if (sdk) {
              if (raw !== 'sdk-switches=saved') throw Error()
            } else {
              const result = JSON.parse(raw)
              if (result.action !== action || result.materialId !== patch.materialId) throw Error()
            }
            return { ok: true, action }
          } catch (error) {
            if (error.code === 'AUTH_REQUIRED') throw error
            fail('OUTCOME_UNKNOWN', '233 未返回可核对的写入回执，请先查询当前状态')
          }
        })
      }
    },
  }
}

function styleCheck(m) {
  const input = structuredClone(m.input)
  delete input.properties.dir
  input.required = ['task', 'version', 'platform', 'first-screen']
  const fields = input.properties
  fields.task = { type: 'string', pattern: '^[A-Za-z0-9_][A-Za-z0-9_-]{0,89}$', description: '已上传作品的任务 ID' }
  fields.version.pattern = '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
  delete fields.platform.default
  fields['first-screen'] = { type: 'string', minLength: 1, maxLength: 4096, description: '同端同版首屏 PNG 或 JPG 的绝对路径' }
  fields.timeout.pattern = '^(?:[1-9][0-9]?|[1-5][0-9]{2}|600)$'
  fields.timeout.description = '等待秒数，1 至 600，默认 600'
  return {
    added: '0.41',
    input,
    artifact: { field: 'first-screen', extensions: ['.png', '.jpg', '.jpeg'], maxBytes: 10 * 1024 ** 2 },
    outputFields: ['task_id', 'version'],
    maySubmit: true,
    details: '官方工具查询指定端、任务和版本的首屏审核，仅在 Pending 时上传截图并送审。已有结果会复用。仅确认审核通过，超时或未确认时请先回查。',
    argv(values) {
      const args = validate(input, values)
      return ['style-check', '--task', args.task, '--version', args.version, '--platform', args.platform,
        '--first-screen', args['first-screen'], '--timeout', args.timeout ?? '600', '--json']
    },
    verify(raw, args) {
      // Bridge 1.3.1 emits stage 3 for a passing review, including a reused one.
      const review = raw?.style_check
      return raw?.ok === true && raw.task_id === args.task && raw.version === args.version &&
        review?.platform === args.platform && review.version === args.version && review.stage === 3 &&
        !review.error && !review.screenshot_error
    },
  }
}

// Only reviewed, unchanged native commands from the bundled catalog enter here.
export function otherWrite(m) {
  if (m.tool === 'douyin-interact-bridge-cli' && m.version === '1.3.1' &&
      m.name === 'douyin.bridge.style-check' && m.path.join(' ') === 'style-check')
    return styleCheck(m)
  if (m.tool === 'toy' && m.version === 'v0.9.2' && m.name === 'bilibili.toy.' + m.path.join('.'))
    return toyWrite(m)
  if (m.tool === '233' && m.version === '0.2.38' && m.name === 'leyuan.cli.' + m.native.replace(/[ /]/g, '.'))
    return leyuanWrite(m)
}
