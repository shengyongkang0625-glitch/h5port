import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { binary, grant } from './leyuan.mjs'
import { stagedNode } from './local-cli.mjs'
import { fail } from './primitives.mjs'
import { validate } from './validate.mjs'
import { approvedGame, qrLink } from './leyuan-write-fetch.mjs'

const preload = fileURLToPath(new URL('./leyuan-write-fetch.mjs', import.meta.url))
const version = { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$' }
const file = { type: 'string', minLength: 1, maxLength: 4096 }
const zip = {
  file: { ...file, description: 'H5 ZIP 绝对路径，根目录须有 index.html' },
  compatibilityReviewed: {
    type: 'boolean', enum: [true],
    description: '仅在已完成官方要求的源码、依赖、外部脚本及成品兼容性审查后确认',
  },
}
const changes = {
  isLandscape: { type: 'boolean' },
  propertyType: { type: 'integer', enum: [1], description: '仅支持与原记录一致的原创作品' },
  updateDescription: { type: 'string', minLength: 1, maxLength: 500, pattern: '[^\\p{Cc}]+' },
}
const revenueTypes = {
  type: 'array', items: { type: 'integer', enum: [0, 1, 2] }, uniqueItems: true, maxItems: 2,
  description: '按已验证的实际接入填写。[] 或 [0] 无营收，[1] 内购，[2] 广告，[1,2] 两者。',
}
const versionFields = { ...zip, ...changes, revenueTypes }
const text = (maxLength) => ({ type: 'string', minLength: 1, maxLength, pattern: '[^\\p{Cc}]+' })
const asset = (ext) => ({
  type: 'string', maxLength: 2048,
  pattern: '^https://(?:[a-z0-9-]+\\.)*233leyuan\\.com/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\\.' + ext + '$',
  description: '已在 233 官方域名托管的公开资源，不接受本地路径或签名链接',
})
const image = asset('(?:png|jpe?g|webp)')
const createFields = {
  ...versionFields, propertyType: { type: 'integer', enum: [1], description: '仅支持原创作品' },
  name: text(100), description: text(4000), brief: text(500), icon: image, cover2: image,
  snapshots: { type: 'array', items: image, minItems: 4, maxItems: 5, uniqueItems: true },
  video: { type: 'object', properties: { video: asset('mp4'), cover: image },
    required: ['video', 'cover'], additionalProperties: false },
}
const newVersion = 'game/create/version'
const existing = '仅核对账号作品列表首 100 项，游戏编号须唯一且当前版本须与 gameVersion 相同。'
const contentDetails = '请先展示并核对文案、素材、横竖屏、营收方式与构建包。会创建或改写平台记录和营收配置，因此需要单独确认。不会提审或生成测试码。保存失败可能留下已上传的资源。'
const shareFields = {
  materialId: { type: 'string', pattern: '^[A-Za-z0-9]{1,30}$' },
  title: text(50),
  marker: { type: 'integer', enum: [0, 1], description: '1 设为默认分享素材，0 为非默认' },
  file: { ...file, description: '分享图绝对路径，PNG/JPEG，5:4，至少 250×200，最大 2 MiB' },
}
const operations = {
  'game/create': {
    action: 'create', fields: createFields, maySubmit: true, added: '0.40',
    description: '在当前授权账号创建全新的原创 H5 作品，使用本地 ZIP 与已托管的 233 素材。平台分配编号和版本。',
    details: contentDetails + '创建后在作品列表首 100 项核对名称、编号和版本，不改写本地工程绑定。',
    steps: ['upload-build', 'game/create', 'game/list'],
  },
  [newVersion]: {
    action: 'create-version', fields: versionFields, maySubmit: true, added: '0.40',
    description: '为指定原创 H5 作品创建新版本，沿用平台文案与素材。gameVersion 填当前版本，新版本号由平台分配。',
    details: existing + contentDetails,
    steps: ['game/list', 'upload-build', 'game/list', newVersion, 'game/list'],
  },
  ...Object.fromEntries(['game/submit', 'publish'].map((command) => [command, {
    action: 'update', fields: versionFields, maySubmit: true, added: '0.40',
    description: (command === 'publish' ? '原生 publish 的已有版本更新分支。' : '原生 game/submit 的显式已有版本更新分支。') +
      '两者均仅更新指定原创 H5 版本，沿用平台文案与素材。任选一项，不要连续调用。',
    details: existing + contentDetails,
    steps: ['game/list', 'upload-build', 'game/list', command],
  }])),
  ...Object.fromEntries(['create', 'update'].map((action) => ['game/sharing ' + action, {
    action, fields: shareFields, maySubmit: true, added: '0.40',
    description: (action === 'create' ? '按明确的素材 ID 新建' : '按唯一素材 ID 替换') +
      '分享标题、图片和默认标记，可能触发平台审核。',
    details: '请先展示并核对分享图与标题。写入后回查同一作品和素材，审核结果以平台为准。失败可能留下已上传的图片。',
    steps: ['game/sharing list', 'oss/put', 'game/sharing ' + action, 'game/sharing list'],
  }])),

  'game/arraign': {
    action: 'arraign', maySubmit: true,
    description: '按指定作品及版本提交审核，并回查相同版本。不会生成测试二维码。',
    steps: ['game/list', 'game/arraign', 'game/list'],
  },
  'game/test-qrcode': {
    action: 'test-qrcode',
    description: '核对版本后生成仅供创作者测试的二维码，保存到指定新 PNG 文件。',
    fields: { qrFile: { ...file, description: '新建测试二维码 PNG 的绝对路径，请私密保存' } },
    steps: ['game/list', 'game/test-qrcode'],
  },
  'upload-build': {
    action: 'upload-build', fields: zip,
    description: '核对已有 H5 版本后仅上传 ZIP 到官方存储。不会绑定或更新作品，可选用私有结果文件保存资源地址。',
    steps: ['game/list', 'upload-build'],
  },
  'game/update': {
    action: 'update', fields: { ...zip, ...changes }, maySubmit: true,
    description: '上传并更新指定的原创 H5 版本，沿用该版本平台资料、素材和营收类型。不会提审。此操作会替换版本资料，须单独确认。上传后更新失败可能留存资源。',
    steps: ['game/list', 'upload-build', 'game/list', 'game/update'],
  },
}

export function versionWrite(native, schema) {
  if (!Object.hasOwn(operations, native)) return
  const { action, fields, description, steps, maySubmit, added, details } = operations[native]
  const create = native === 'game/create'
  const sharing = fields === shareFields
  const input = create
    ? { type: 'object', properties: fields, required: Object.keys(fields), additionalProperties: false }
    : schema(sharing ? fields : { gameVersion: version, ...fields })
  function argv(values) {
    const args = validate(input, values)
    if (args.updateDescription !== undefined && !args.updateDescription.trim())
      fail('INVALID_ARGUMENT', '请填写版本说明', ['updateDescription'])
    if (args.revenueTypes?.includes(0) && args.revenueTypes.length > 1)
      fail('INVALID_ARGUMENT', '无营收不能与内购或广告同时使用', ['revenueTypes'])
    if (create && [args.name, args.description, args.brief].some((value) => !value.trim()))
      fail('INVALID_ARGUMENT', '作品名称和介绍不能为空')
    if (sharing) {
      if (!args.title.trim() || args.title !== args.title.trim() || args.title.length > 50)
        fail('INVALID_ARGUMENT', '分享标题须有 1 至 50 个字符且无首尾空白', ['title'])
      return ['game/sharing', action, ...(action === 'update' ? [args.materialId] : []), 'request.json']
    }
    if (native === 'publish') return [native, '--compatibility-reviewed']
    if (native === 'upload-build') return [native, args.file, '--compatibility-reviewed']
    if (fields?.file) return [native, 'publish.json']
    return [native, args.gameCode, args.gameVersion]
  }
  return {
    added: added ?? '0.39', description, maySubmit, details: details ?? existing,
    input: structuredClone(input), argv,
    steps: steps.map((command) => ({ command, effect: ['game/list', 'game/sharing list'].includes(command) ? 'read' : 'write' })),
    outputFields: sharing ? ['action', 'game_id', 'material_id', 'review_status', 'status'] : ['action', 'game_id', 'version'],
    ...(sharing ? { artifact: { field: 'file', extensions: ['.png', '.jpg', '.jpeg'], maxBytes: 2 * 1024 ** 2,
      share233: true } } : fields?.file && { artifact: { field: 'file', extensions: ['.zip'], maxBytes: 240 * 1024 ** 2,
      rootEntry: 'index.html', maxUnpackedBytes: 240 * 1024 ** 2 } }),
    ...(native === 'upload-build' && { privateFields: { bundleUrl: 'bundleUrl' } }),
    ...(fields?.qrFile && { qrOutput: 'qrFile' }),
    prepare(values) {
      const args = validate(input, values)
      const command = argv(args)
      const bytes = binary()
      let started = false
      return async () => {
        if (started) fail('RESTRICTED', '233 写入不可重复执行')
        started = true
        return stagedNode(async (cwd, env, exec) => {
          const entry = path.join(cwd, '233.cjs')
          const { gameCode = '', gameVersion = '' } = args
          const write = (name, value) => fs.writeFileSync(path.join(cwd, name), value, { mode: 0o600 })
          const read = (name) => fs.readFileSync(path.join(cwd, name), 'utf8')
          write('233.cjs', bytes)
          write('index.html', '')
          if (!create) write('game.json', JSON.stringify({ gameCode, packageType: 1024, ...(!sharing && { upgradeVersion: gameVersion }) }))
          env.ARK_PROJECT_STATE_DIR = cwd
          env.ARK_AUTH_DIR = path.join(cwd, 'auth')
          env.LIGHTFOLD_233_GAME_CODE = gameCode
          env.LIGHTFOLD_233_VERSION = gameVersion
          env.LIGHTFOLD_233_OPERATION = native
          grant(env.ARK_AUTH_DIR, true)
          let completedSteps = 0
          const run = async (argv) => {
            try {
              return await exec(entry, argv, { online: true, preload })
            } catch (err) {
              const marker = path.join(cwd, 'verified-step')
              if (fs.existsSync(marker)) completedSteps = Number(read('verified-step'))
              err.completedSteps = completedSteps
              throw err
            }
          }
          if (sharing) {
            const { title, marker, materialId, file: image } = args
            write('filters.json', JSON.stringify({ materialId }))
            write('request.json', JSON.stringify({ title, marker, image, ...(action === 'create' && { materialId }) }))
            env.LIGHTFOLD_233_BYTES = String(fs.statSync(image).size)
            const lookup = ['game/sharing', 'list', 'filters.json']
            if (action === 'create') {
              await run(lookup)
              completedSteps = 1
            }
            const raw = await run(command)
            if (!raw.includes('\nasset-upload=ok ') || JSON.parse(raw.slice(raw.indexOf('\n{') + 1)).action !== action)
              throw Error()
            completedSteps = 3
            await run(lookup)
            const { auditStatus, status } = JSON.parse(read('share-verified.json'))
            return { action, game_id: gameCode, material_id: materialId, review_status: auditStatus, status }
          }
          const result = { action, game_id: gameCode, version: gameVersion }
          if (native === 'game/arraign') {
            // With no QR template the pinned client skips its optional QR call.
            const raw = await run(command)
            const line = 'game-arraign=processed gameCode=' + gameCode + ' gameVersion=' + gameVersion + '\n'
            if (!raw.startsWith(line)) throw Error()
            approvedGame([JSON.parse(raw.slice(line.length))], gameCode, gameVersion, native)
            return result
          }
          let game
          if (!create) {
            const list = JSON.parse(await run(['game/list']))
            game = approvedGame(list.dataList, gameCode, gameVersion, native)
            completedSteps = 1
          }
          if (native === 'game/test-qrcode') {
            // The native template placeholder contains base64 text, never execute HTML.
            write('233-test-qrcode.html', '__233_QR_PAYLOAD__')
            await run(command)
            return { ...result, qrText: qrLink(Buffer.from(read('last-test-qrcode.html'), 'base64').toString()) }
          }
          env.LIGHTFOLD_233_BYTES = String(fs.statSync(args.file).size)
          const upload = await run(['upload-build', args.file, '--compatibility-reviewed'])
          const manifest = JSON.parse(read('publish.json'))
          if (!upload.endsWith('\nupload-build=ok') || manifest.bundleSize !== Number(env.LIGHTFOLD_233_BYTES) ||
              !manifest.bundleUrl || manifest.bundleUrl !== JSON.parse(read('last-build.json')).url) throw Error()
          completedSteps++
          if (native === 'upload-build') return { ...result, bundleUrl: manifest.bundleUrl }
          const properties = [{ type: args.propertyType }]
          if (create) {
            const { name, icon, cover2, snapshots, description, brief, video, revenueTypes } = args
            const material = { icon, cover2, snapshots, description, brief, video }
            Object.assign(manifest, { name, ...material })
            game = { name, properties, material, revenueTypes }
          }
          Object.assign(manifest, { properties, isLandscape: args.isLandscape,
            updateDescription: args.updateDescription, ...(added && { revenueTypes: args.revenueTypes }) })
          write('publish.json', JSON.stringify(manifest))
          write('expected.json', JSON.stringify(game))
          const raw = await run(command)
          const { data } = JSON.parse(read('last-game.json'))
          const code = String(data.gameCode), assigned = data.upgradeVersion
          if (!raw.split('\n').includes('game-' + action + '=ok gameCode=' + code + ' upgradeVersion=' + assigned) ||
              !raw.split('\n').includes('review-status=not-requested')) throw Error()
          if (!create && native !== newVersion) return result
          completedSteps = create ? 2 : 4
          env.LIGHTFOLD_233_GAME_CODE = code
          env.LIGHTFOLD_233_VERSION = assigned
          env.LIGHTFOLD_233_READBACK = '1'
          await run(['game/list'])
          return { action, game_id: code, version: assigned }
        })
      }
    },
  }
}
