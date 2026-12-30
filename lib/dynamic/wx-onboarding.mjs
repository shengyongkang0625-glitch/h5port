// minigame-helper 0.1.57, Skill 1.0.8. Only the official helper may
// change the active flow. Bind its pointers and draft to the offline plan.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { collectFiles, hash, json, local } from '../core.mjs'
import { fail, runJson } from './tool.mjs'
import { installed } from './wx-helper.mjs'
import { fingerprint } from './write-files.mjs'
import { validate } from './validate.mjs'

const prefix = ['--host', 'standalone', '--platform', 'skill', 'onboarding']
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object', properties, required, additionalProperties: false,
})
const choice = (...values) => ({ type: 'string', enum: values })
const field = object({
  value: { type: 'string', minLength: 1, maxLength: 2048 },
  userNote: { type: 'string', maxLength: 2048, description: '省略时保留原备注。填写时必须与当前备注相同。' },
}, ['value'])
const draft = ['gameEngine', 'versionNumber', 'versionUpdateDesc']
const patch = object({
  fields: {
    ...object(Object.fromEntries(draft.map(k => [k, field])), []),
    anyOf: draft.map(k => ({ required: [k] })),
  },
})

const actions = {
  save: {
    properties: { patch },
    details: '只合并版本引擎、版本号、更新说明草稿。每个字段只需传 value，原备注自动保留，不修改审核或签署状态。',
    status: 'saved',
  },
  sync: {
    properties: { activeStep: choice('login-register', 'game-info', 'weixin-auth', 'miniapp-record', 'version-review') },
    details: '仅同步指定面板步骤，不进入会预取备案或扫描资质的步骤。被助手改到其他步骤时须回查。',
    status: 'synced',
  },
  'analyze-game': {
    details: '分析当前游戏目录的源码，可能回填本机类目和网络类型。仅支持无符号链接、无密钥的独立游戏目录。',
    status: 'analyzed',
  },
  advance: {
    properties: { stepKey: choice('game-info', 'version-review') },
    details: '只推进已解锁的游戏信息或版本提审步骤。助手可能预取下一步备案信息。不会提交审核或确认审批通过。',
    status: 'advanced',
  },
  'api.confirm_game_type': {
    details: '仅记录用户核实的游戏类型，可能改变单机可选步骤。不会向平台登记。',
    status: 'recorded',
  },
  'api.set_optional_step': {
    details: '仅记录已确认单机游戏的用户选择，允许跳过或办理微信认证、小程序备案。不会修改平台审批结果。',
    status: 'recorded',
  },
  'api.confirm_version_review': {
    properties: { version: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' } },
    details: '仅在用户已核实公众平台的 AppID、审核版本和结论后记录到本次本地提审回执。不会提交审核。',
    status: 'recorded',
  },
  'api.get_dev_version_list': {
    details: '刷新可提审的开发版列表，仅返回数量 count，空列表为 0。不自动选版，不返回 openid。',
    status: 'refreshed',
  },
  'api.get_game_intro': {
    details: '按现有登录查询备案材料并回填类目和要求，不返回材料或文件地址。',
    status: 'refreshed',
  },
  'api.get_app_info': {
    details: '按现有登录查询并回填绑定的小游戏信息，不返回账号信息。',
    status: 'refreshed',
  },
  'api.get_qc_info': {
    details: '按现有登录恢复该游戏的资质要求与已有材料，不提交、不返回材料。',
    status: 'refreshed',
  },
  'api.initialize_progress': {
    details: '按现有登录恢复或增量更新本机进度，可能回填微信认证及平台已受理的步骤，不提交材料。',
    status: 'refreshed',
  },
  'api.upload_blob': {
    details: '向当前绑定的小游戏上传一张 PNG 或 JPEG 截图，仅返回 blobId。不会提交备案或审核。',
  },
}

function matches(state, game, app) {
  const account = state?.login?.account
  return state?.login?.status === 'active' && account?.appid === app &&
    (!account.gamePath || account.gamePath === game)
}

function context(project, key, args) {
  const scope = project(args)
  const [workspace, game] = scope, app = args.confirmedAppId
  try {
    const helper = '.weixin-minigame-helper/'
    const read = (file) => {
      if (fs.lstatSync(file).nlink !== 1) throw Error()
      scope.push(fingerprint(file, 8 * 1024 ** 2))
      return json(file)
    }
    const config = local(game, 'project.config.json')
    if (fs.lstatSync(config, { throwIfNoEntry: false })) {
      const id = read(config).appid
      if (id && id !== app) throw Error()
    }
    const active = json(local(workspace, helper + 'config.json')).activeGame
    if (active?.path !== game || typeof active.md5 !== 'string' || !/^[a-f0-9]{32}$/.test(active.md5)) throw Error()
    const dir = helper + active.md5 + '/'
    for (const base of [helper, dir]) local(workspace, base + '.onboarding-write.lock/transaction.owner')
    if (read(local(workspace, dir + 'active-app.json')).appId !== app) throw Error()
    const state = read(local(workspace, dir + app + '/onboarding.json'))
    if (!matches(state, game, app)) throw Error()
    if (key === 'api.confirm_version_review') checkReview(state, args)
    if (key === 'save') preserveNotes(state, args)
    if (key === 'analyze-game') {
      const files = collectFiles(game, { skipWechatHelper: game === workspace })
      if (!files.has('game.js')) throw Error()
      scope.push([...files].map(([name, body]) => [name, hash(body)]))
    }
    return { scope, md5: active.md5 }
  } catch (error) {
    if (error?.code === 'INVALID_ARGUMENT' && error.fields?.some(k => ['patch.fields','version'].includes(k))) throw error
    fail('INVALID_ARGUMENT', '请核对助手当前游戏、已绑定 AppID、工作区文件和游戏目录，禁止链接或跨项目操作',
      ['workspace', 'gamePath', 'confirmedAppId'])
  }
}

function checkTarget(result, args, expected) {
  const state = result.state, game = expected.scope[1]
  if (!accepted(result, args) || state?.activeGameValid !== true ||
      state.activeGamePath !== game || state.activeGameMd5 !== expected.md5 ||
      !matches(state, game, args.confirmedAppId))
    fail('LOCAL_FILE_CHANGED', '助手状态异常或已切换游戏、登录绑定，请在官方助手核对后重新预演')
  return state
}

function preserveNotes(state, args) {
  const fields = {}
  for (const [k, v] of Object.entries(args.patch.fields)) {
    const userNote = state.fields?.[k]?.userNote ?? ''
    if (typeof userNote !== 'string' || userNote.length > 2048 ||
        (v.userNote !== undefined && userNote !== v.userNote))
      fail('INVALID_ARGUMENT', '备注与工作区不一致，省略 userNote 可保留原备注', ['patch.fields'])
    fields[k] = { value: v.value, userNote }
  }
  return { ...args, patch: { fields } }
}
function checkReview(state, args) {
  const record = state.versionReviewSubmission
  const versions = [record?.version, record?.actual_user_version].filter(v => v != null)
  if (!versions.length || record.confirmedReview || versions.some(v => v !== args.version))
    fail('INVALID_ARGUMENT', '请先核对本次待同步提审回执和审核版本', ['version'])
}

function checkBefore(key, args, raw, state) {
  if ((key === 'advance' || key === 'sync') &&
      (!Array.isArray(raw.availableSteps) || !raw.availableSteps.includes(args.stepKey ?? args.activeStep)))
    fail('INVALID_ARGUMENT', '上线步骤尚未解锁，请在官方助手中核对')
  if (key === 'api.set_optional_step' && (state.gameTypeConfirmation?.type !== 'offline' ||
      state.gameTypeConfirmation.appid !== args.confirmedAppId))
    fail('INVALID_ARGUMENT', '仅已确认的单机游戏可选择可选步骤')
  if (key === 'api.confirm_version_review') checkReview(state, args)
}

function accepted(result, args) {
  if (!result || typeof result !== 'object' || Array.isArray(result) || !Object.keys(result).length) return false
  return [result, result.data].every(r => {
    if (r == null) return true
    return !r.authRequired && !r.stateDegraded && !r.skipped && !r.validationError &&
      !/^(failed|failure|error|rejected|skipped|cancelled)$/i.test(String(r.status)) &&
      !r.blockedQualificationWrite && !r.blockedGameRecordWrite && !r.blockedVersionReviewWrite &&
      !r.error && !r.errors?.length && r.success !== false && r.ok !== false &&
      (r.errcode === undefined || r.errcode === 0) && (r.code === undefined || r.code === 0) &&
      [r.appId, r.appid, r.state?.login?.account?.appid].every(id => id === undefined || id === args.confirmedAppId)
  })
}

function recorded(key, args, result, state, before) {
  switch (key) {
    case 'save':
      return Object.entries(args.patch.fields).every(([k, v]) =>
        [result.state, state].every(s => s?.fields?.[k]?.value === v.value && s.fields[k].userNote === v.userNote))
    case 'sync':
      return result.corrected === false && result.state?.ui?.activeStep === args.activeStep &&
        state.ui?.activeStep === args.activeStep
    case 'analyze-game':
      return !!result.analysis && !!result.versionInfo && typeof result.networkTypeBackfilled === 'boolean'
    case 'advance':
      return result.advanced === true && result.stepKey === args.stepKey && state.steps?.[args.stepKey]?.status === 'done'
    case 'api.confirm_game_type':
    case 'api.set_optional_step':
      return [result, state].every(s => {
        const value = s.gameTypeConfirmation
        return value?.appid === args.confirmedAppId && value.type === (args.gameType ?? 'offline') &&
          (key === 'api.confirm_game_type' || value.optionalStepDecisions?.[args.stepKey] === args.decision)
      })
    case 'api.confirm_version_review':
      return state.versionReviewSubmission?.confirmedReview === args.reviewStatus &&
        (!state.versionReviewSubmission.version || state.versionReviewSubmission.version === args.version)
    case 'api.get_dev_version_list':
      return Array.isArray(result.list) && Array.isArray(state.devVersionList) &&
        result.list.length === state.devVersionList.length &&
        result.list.every((v, i) => v?.version_key && state.devVersionList[i]?.version_key === v.version_key)
    case 'api.get_game_intro':
      return !!state.gameIntroStatus && state.updatedAt > before.updatedAt && result.success === true
    case 'api.get_app_info':
    case 'api.get_qc_info':
    case 'api.initialize_progress':
      return result.success === true && state.updatedAt > before.updatedAt
    default: return false
  }
}

async function dispatch(tool, argv) {
  // Draft content and reviewer choices must not appear in process listings.
  if (!argv.includes('--params')) return runJson(tool, [tool.entry, ...argv])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-wx-'))
  try {
    const file = path.join(dir, 'params.json')
    fs.writeFileSync(file, argv.at(-1), { mode: 0o600, flag: 'wx' })
    return await runJson(tool, [tool.entry, ...argv.slice(0, -2), '--params-file', file])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

export function onboardingWrite(m, project) {
  if (!m.name.startsWith('wechat.helper.onboarding.') || m.path?.[0] !== 'onboarding') return
  const key = m.path.slice(1).join('.')
  if (!Object.hasOwn(actions, key)) return
  const action = actions[key]
  const properties = {
    ...m.input.properties, ...action.properties,
    gamePath: { type: 'string', description: '工作区内已选中的游戏绝对目录，含 game.json' },
    confirmedAppId: { type: 'string', pattern: '^wx[0-9a-zA-Z]{16}$', description: '已核对的当前绑定 AppID' },
  }
  if (key === 'advance') delete properties.weixinAuthSource
  const input = object(structuredClone(properties))
  const argv = (args) => {
    const { workspace, gamePath, confirmedAppId, ...params } = validate(input, args)
    // The target checks are local guards. Forward them only to native actions
    // whose documented request actually accepts these fields.
    if (key === 'api.confirm_game_type' || key === 'api.set_optional_step') {
      params.gamePath = gamePath
      params.confirmedAppId = confirmedAppId
    } else if (key === 'api.confirm_version_review') params.confirmedAppId = confirmedAppId
    return [...prefix, ...m.path.slice(1), '--workspace', workspace,
      ...(Object.keys(params).length ? ['--params', JSON.stringify(params)] : [])]
  }
  const status = { command: 'onboarding status', effect: 'read' }
  const binding = { input, argv, context: args => context(project, key, args) }
  if (key === 'api.upload_blob') return {
    ...binding, added: '0.41', details: action.details, outputFields: ['blobId'],
    artifact: { field: 'localPath', extensions: ['.png', '.jpg', '.jpeg'], maxBytes: 8 * 1024 ** 2 },
    prepare(args, artifact, expected) {
      const tool = installed(args.workspace)
      if (!isDeepStrictEqual(binding.context(args), expected))
        fail('LOCAL_FILE_CHANGED', '微信助手工作区已变化，请重新预演')
      return async () => {
        const result = await dispatch(tool, argv(args))
        if (!accepted(result, args) || result.success !== true || typeof result.blobId !== 'string' ||
            !/^[a-zA-Z0-9_-]{1,128}$/.test(result.blobId) || !isDeepStrictEqual(binding.context(args), expected))
          throw Error('Unverified helper upload')
        return { blobId: result.blobId }
      }
    },
  }
  return {
    ...binding, added: '0.40',
    description: key === 'api.get_dev_version_list' ? '刷新本机开发版列表，仅返回版本数' : m.description,
    details: action.details + '预演绑定当前工作区、游戏及本地草稿，执行前后回查同一 AppID。',
    outputFields: key === 'api.get_dev_version_list' ? ['status', 'count'] : ['status'],
    steps: [status, { command: m.path.join(' '), effect: 'write' }, status],
    async prepare(args, artifact, expected) {
      const tool = installed(args.workspace)
      const read = () => runJson(tool, [tool.entry, ...prefix, 'status', '--workspace', args.workspace])
      const raw = await read()
      const before = checkTarget(raw, args, expected)
      checkBefore(key, args, raw, before)
      if (key === 'save') args = preserveNotes(before, args)
      if (!isDeepStrictEqual(context(project, key, args), expected))
        fail('LOCAL_FILE_CHANGED', '微信助手工作区已变化，请重新预演')
      return async () => {
        let completedSteps = 1
        try {
          const result = await dispatch(tool, argv(args))
          if (!accepted(result, args)) throw Error()
          completedSteps++
          const state = checkTarget(await read(), args, expected)
          if (!recorded(key, args, result, state, before)) throw Error()
          return { status: action.status, ...(key === 'api.get_dev_version_list' ? { count: result.list.length } : {}) }
        } catch {
          throw Object.assign(Error('Helper outcome unknown'), { completedSteps })
        }
      }
    },
  }
}
