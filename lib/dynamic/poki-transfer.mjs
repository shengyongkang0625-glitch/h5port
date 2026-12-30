import path from 'node:path'
import { pokiWriteSource, preparePokiTransfer } from './poki.mjs'
import { validate } from './validate.mjs'
import { fail } from './primitives.mjs'

const routes = {
  'inspector upload': 'https://inspector-api.poki.io/v0/builds',
  'animated-thumbnails upload': 'POST /games/:gameID/animated_thumbnail/uploads',
  'versions download': 'GET /games/:gameID/download/:versionID/:type',
  'media-kit download': 'GET /games/:gameID/marketing_assets/:target/download-url',
}
const id = { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$' }
const absolute = { type: 'string', minLength: 1, maxLength: 4096, description: '本机绝对路径' }
const limit = 100 * 1024 ** 2

export function pokiTransfer(method, key) {
  if (!Object.hasOwn(routes, key)) return
  const m = pokiWriteSource(key, method.version)
  const inspector = key === 'inspector upload', video = key === 'animated-thumbnails upload'
  const version = key === 'versions download', download = version || key === 'media-kit download'
  const route = routes[key]
  if (!m || (inspector ? m.network.path !== route : m.network.path[0] !== route)) return
  const properties = {
    ...(!inspector && { gameId: id }),
    ...(version && { versionId: id, type: { type: 'string', enum: ['source', 'hosted'] } }),
    ...(key === 'media-kit download' && { target: { ...id, description: '素材 ID、类型或 all' } }),
    ...(download ? { resultFile: { ...absolute, description: '新文件绝对路径，版本用 .zip，素材用 .bin' } } : { file: absolute }),
  }
  const input = { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }
  const [verb, endpoint] = inspector ? ['POST', '/v0/builds'] : route.split(' ')
  const http = { method: verb, path: endpoint, host: inspector ? 'inspector-api.poki.io' : 'devs-api.poki.io' }
  function argv(args) {
    const v = validate(input, args)
    const flags = inspector ? ['--build-dir', path.dirname(v.file)] : ['--game', v.gameId]
    if (version) flags.push('--type', v.type)
    if (download) flags.push('--output', 'transfer.bin')
    else if (video) flags.push('--file', v.file)
    if (!download) flags.push('--yes')
    return [...m.path, ...m.binding.args.map(k => v[k]), ...flags, '--format', 'json']
  }
  return {
    ...(inspector && { description: '将自含资源的单个 index.html 打包上传，取得 Inspector 分享链接。' }),
    input, http, added: '0.40', maySubmit: !download, argv,
    ...(inspector && { auth: { mode: 'public' }, privateFields: { inspector_url: 'inspector_url' },
      requiredResult: true, privateResult: body => ({ inspector_url: body.inspector_url }) }),
    ...(download ? { download: { format: version ? 'zip' : 'bin', maxBytes: limit } } : {
      artifact: { field: 'file', maxBytes: limit, ...(inspector
        ? { extensions: ['.html'], fileName: 'index.html', singlePage: true }
        : { extensions: ['.mp4', '.mov'] }) },
    }),
    outputFields: inspector ? [] : video ? ['game_id', 'animated_thumbnail_upload_id'] :
      version ? ['version_id', 'bytes'] : ['game_id', 'bytes'],
    details: inspector ? '仅上传自含资源的单个 index.html。无需登录，会创建可分享的 Inspector 地址并开始后台分析。地址只写入指定的新 JSON 文件。'
      : video ? '会先替换未提交的视频，再通过临时地址传输视频。传输失败不会恢复旧视频。仅支持 MP4/MOV，不提交变更。'
        : '取回临时地址后无凭据下载到指定新文件，最多 100 MiB。不会覆盖文件或自动解压。',
    steps: [{ ...http, effect: download ? 'read' : 'write' },
      ...(!inspector ? [{ method: download ? 'GET' : 'PUT', operation: 'signed-transfer', effect: 'write' }] : [])],
    prepare(args, artifact) {
      const first = verb + ' https://' + http.host + endpoint.replace(':gameID', args.gameId)
        .replace(':versionID', args.versionId).replace(':type', args.type).replace(':target', args.target)
      const run = preparePokiTransfer(argv(args), { first, inspector, video, limit, size: artifact?.bytes })
      return async () => {
        const { data, bytes } = await run()
        if (inspector) {
          if (typeof data?.id === 'string' && /^[0-9a-v]{20}$/.test(data.id) &&
              data.inspector_url === 'https://inspector.poki.dev/?game=upload-' + data.id)
            return { inspector_url: data.inspector_url }
        } else if (video) {
          if (data?.game_id === args.gameId && data.filename === path.basename(args.file) &&
              typeof data.animated_thumbnail_upload_id === 'string' && new RegExp(id.pattern).test(data.animated_thumbnail_upload_id))
            return data
        } else if (data?.bytes === bytes?.length && (version
          ? data.version_id === args.versionId && data.type === args.type
          : data.game_id === args.gameId && data.target === args.target)) return { ...data, download: bytes }
        fail('OUTCOME_UNKNOWN', 'Poki 文件回执无法核对')
      }
    },
  }
}
