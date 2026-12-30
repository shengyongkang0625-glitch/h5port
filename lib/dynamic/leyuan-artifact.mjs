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
const operations = {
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
  const { action, fields, description, steps, maySubmit } = operations[native]
  const input = schema({ gameVersion: version, ...fields })
  function argv(values) {
    const args = validate(input, values)
    if (args.updateDescription !== undefined && !args.updateDescription.trim())
      fail('INVALID_ARGUMENT', '请填写版本说明', ['updateDescription'])
    if (native === 'upload-build') return [native, args.file, '--compatibility-reviewed']
    if (native === 'game/update') return [native, 'publish.json']
    return [native, args.gameCode, args.gameVersion]
  }
  return {
    added: '0.39', description, maySubmit,
    details: '仅核对账号作品列表首 100 项，游戏编号须唯一且当前版本须与 gameVersion 相同。',
    input: structuredClone(input), argv,
    steps: steps.map((command) => ({ command, effect: command === 'game/list' ? 'read' : 'write' })),
    outputFields: ['action', 'game_id', 'version'],
    ...(fields?.file && { artifact: { field: 'file', extensions: ['.zip'], maxBytes: 240 * 1024 ** 2,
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
          const { gameCode, gameVersion } = args
          const write = (name, value) => fs.writeFileSync(path.join(cwd, name), value, { mode: 0o600 })
          const read = (name) => fs.readFileSync(path.join(cwd, name), 'utf8')
          write('233.cjs', bytes)
          write('index.html', '')
          write('game.json', JSON.stringify({ gameCode, packageType: 1024, upgradeVersion: gameVersion }))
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
          const result = { action, game_id: gameCode, version: gameVersion }
          if (native === 'game/arraign') {
            // With no QR template the pinned client skips its optional QR call.
            const raw = await run(command)
            const line = 'game-arraign=processed gameCode=' + gameCode + ' gameVersion=' + gameVersion + '\n'
            if (!raw.startsWith(line)) throw Error()
            approvedGame([JSON.parse(raw.slice(line.length))], gameCode, gameVersion, native)
            return result
          }
          const list = JSON.parse(await run(['game/list']))
          const game = approvedGame(list.dataList, gameCode, gameVersion, native)
          completedSteps = 1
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
          completedSteps = 2
          if (native === 'upload-build') return { ...result, bundleUrl: manifest.bundleUrl }
          if (native === 'game/update') {
            Object.assign(manifest, {
              properties: [{ type: args.propertyType }], isLandscape: args.isLandscape,
              updateDescription: args.updateDescription,
            })
            write('publish.json', JSON.stringify(manifest))
            write('expected.json', JSON.stringify(game))
            const raw = await run(command)
            if (!raw.includes('\ngame-update=ok gameCode=' + gameCode + ' upgradeVersion=' + gameVersion +
                '\nreview-status=not-requested')) throw Error()
          }
          return result
        })
      }
    },
  }
}
