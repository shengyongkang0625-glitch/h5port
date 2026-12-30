import { pokiTransfer } from './poki-transfer.mjs'
import { basename } from 'node:path'
import { pokiWriteSource, preparePokiCommand } from './poki.mjs'
import { fail } from './primitives.mjs'
import { uploads, uploadInput, uploadValue } from './poki-artifact.mjs'
import { validate } from './validate.mjs'

// Only these native flags, the documented positional IDs and --game. Exclude
// --data, unstaged files, implicit branches, polling and recording access IDs.
const fields = {
  'versions upload': 'buildDir label notes disableImageCompression disableTransforms',
  'media-kit upload': 'type file',
  'thumbnail-ab-tests create': 'name description targetSampleSize targetSampleType thumbnailFile',
  'versions activate': '',
  'playtest-requests replace':
    'versionId recordings deviceCategory orientation category newUsersOnly normalTile',
  'game-ab-tests create':
    'name description targetSampleSize versionADescription versionBDescription versionA versionB device',
  'game-ab-tests update': 'name description targetSampleSize versionADescription versionBDescription',
  'game-ab-tests start': '',
  'game-ab-tests stop': '',
  'game-ab-tests delete': '',
  'thumbnail-ab-tests update': 'name description targetSampleSize targetSampleType',
  'thumbnail-ab-tests start': '',
  'thumbnail-ab-tests stop': '',
  'thumbnail-ab-tests delete': '',
  'web-fit-tests request': 'versionId goldenTicket',
  'games update': 'archived favorite engine suggestedDescription genre category',
  'versions update': 'label notes',
  'versions archive': '',
  'versions unarchive': '',
  'playtest-recordings archive-all': '',
  'playtest-requests create': 'versionId recordings deviceCategory orientation category newUsersOnly',
  'playtest-requests cancel': '',
  'player-fit-tests create': 'versionId deviceCategory orientation category categoryOnly country',
  'player-fit-tests stop': '',
  'reviews request': 'versionId developerNotes',
  'reviews update': 'developerNotes seen',
  'reviews close': '',
  'chat-suggestion-requests create': 'en es pt',
  'game-change-requests create': 'title animatedThumbnailUploadId thumbnailAbTestId',
  'game-change-requests cancel': '',
  'github-builds start': 'branch',
  'github-builds retry': '',
  'game-events create': 'category action label description',
  'game-events update': 'description enabled includeInFunnel',
  'game-event-funnels create': 'title event',
  'game-event-funnels update': 'title event',
  'game-event-funnels delete': '',
  'player-feedback-questions create': 'question startDate endDate messageType',
  'player-feedback-questions delete': '',
  'media-kit delete': '',
}
const sequences = {
  'versions activate': ['GET /games/:gameID', 'PATCH /games/:gameID'],
  'playtest-requests replace': [
    'GET /games/:gameID',
    'DELETE /games/:gameID/playtest-requests/:requestID',
    'POST /games/:gameID/playtest-requests',
  ],
}
const submit = new Set([
  'versions activate',
  'playtest-requests replace',
  'game-ab-tests start',
  'game-ab-tests stop',
  'thumbnail-ab-tests start',
  'thumbnail-ab-tests stop',
  'web-fit-tests request',
  'playtest-requests create',
  'player-fit-tests create',
  'reviews request',
  'chat-suggestion-requests create',
  'game-change-requests create',
])
const descriptions = {
  'games update': 'Update developer-editable fields for the specified game.',
  'versions update': 'Update version label or notes.',
  'game-change-requests create':
    'Request a title change or provide an animated thumbnail upload or thumbnail A/B test ID.',
}
const details = {
  'versions activate':
    '读取游戏并检查当前流量分配，再将全部公开流量切换到指定版本。有多个分流时停止。执行前请记录当前版本。',
  'playtest-requests replace':
    '读取游戏并校验原试玩请求和目标版本，先取消原请求再创建新请求。未填设置沿用原请求。新建失败不会恢复原请求，请先回查，禁止盲目重试。',
  'web-fit-tests request':
    '申请 Web Fit 会把全部公开流量切换到指定版本，并通知 Poki。选择 goldenTicket 可能消耗团队资格。',
  'game-ab-tests start': '启动实验会改变线上版本流量分配。',
  'game-ab-tests stop': '停止实验会恢复实验前的公开版本，必要时回退到 A 版本。',
  'thumbnail-ab-tests start': '启动实验会改变线上缩略图展示。',
  'thumbnail-ab-tests stop': '停止实验不会自动采用胜出的缩略图。',
  'reviews request': '申请审核可能替换本游戏其他版本的待审请求，并通知关注者。',
  'playtest-recordings archive-all': '归档本游戏所有版本中可见且已完成的录屏。',
  'playtest-requests create': '创建试玩请求可能推进游戏测试阶段。',
  'player-fit-tests create': '按 500 次游玩启动招募，可能推进测试阶段并通知关注者。',
}
// The other requests in these help entries require --normal-tile or --wait.
const single = {
  'versions upload': 'POST /games/:gameID/versions',
  'media-kit upload': 'POST /games/:gameID/marketing_assets/:type',
  'playtest-requests create': 'POST /games/:gameID/playtest-requests',
  'player-feedback-questions create': 'POST /games/:gameID/player_feedback_questions',
}
const id = '[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}'
const invalid = (...keys) => fail('INVALID_ARGUMENT', '请核对 Poki 操作的目标与参数', keys)

function schema(m, key, options) {
  const input = m.input
  const allowed = new Set(['gameId', ...m.binding.args, ...options])
  if (!input.required.includes('gameId')) input.required.push('gameId')
  input.properties.gameId.description = '显式指定 Poki 游戏 ID，不读取工作目录的默认值'
  if (key === 'github-builds start') {
    input.required.push('branch')
    input.properties.branch.description = '显式指定本次构建的分支，不修改仓库连接设置'
  }
  if (key === 'game-change-requests create') input.oneOf = options.map((name) => ({ required: [name] }))
  if (key.endsWith(' update')) input.anyOf = options.map((name) => ({ required: [name] }))
  for (const [name, rule] of Object.entries(input.properties)) {
    if (!allowed.has(name)) {
      delete input.properties[name]
      continue
    }
    if (rule.items) {
      rule.minItems = 1
      rule.maxItems =
        name === 'event' ? 50 : name === 'category' && key === 'player-fit-tests create' ? 5 : 30
    }
    const r = rule.items ?? rule
    r.description = r.description.replace(/(?:; --data[^.]*|,? unless (?:supplied by )?--data)/i, '')
    if (r.type === 'integer') {
      r.minimum = name === 'targetSampleSize' ? 0 : 1
      if (name === 'recordings') r.maximum = 10
      if (name === 'targetSampleSize') r.maximum = key.startsWith('thumbnail-') ? 4294967295 : 2147483647
    }
    if (r.type !== 'string') continue
    if (name.endsWith('Id') || ['versionA', 'versionB'].includes(name)) r.pattern = id
    else if (name === 'engine') r.pattern = '[a-z0-9-]{2,32}'
    else if (name === 'country') r.pattern = '[A-Z]{2}'
    else if (name === 'branch') r.pattern = '[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,254}'
    else if (!r.enum && !r.format) {
      r.minLength = 1
      const eventPart = key === 'game-events create' && ['category', 'action', 'label'].includes(name)
      const maxBytes = eventPart ? 64 : { title: 128, name: 128, label: 256, question: 10000 }[name]
      if (maxBytes) {
        r.minBytes = name === 'name' || key === 'game-change-requests create' ? 3 : 1
        r.maxBytes = maxBytes
        r.maxLength = maxBytes
      } else r.maxLength = ['en', 'es', 'pt'].includes(name) ? 500 : 16383
      if (eventPart) r.pattern = '[^/^]+'
      if (name === 'event') r.pattern = '[^/^]{1,64}\\^[^/^]{1,64}\\^[^/^]{0,64}'
    }
    if (r.pattern) r.pattern = '^(?:' + r.pattern + ')$'
  }
  if (key === 'playtest-requests replace') input.required.push('versionId', 'recordings')
  if (uploads[key]) uploadInput(uploads[key], input, m.binding)
  return input
}

function check(args) {
  if (args.versionA && args.versionA === args.versionB) invalid('versionA', 'versionB')
  if (args.startDate > args.endDate) invalid('startDate', 'endDate')
  if (args.genre && args.category?.includes(args.genre)) invalid('genre', 'category')
  if (args.en && [args.es, args.pt].some((v) => v.includes('[username]') !== args.en.includes('[username]')))
    invalid('en', 'es', 'pt')
  for (const [name, value] of Object.entries(args)) {
    // Multipart upload carries the basename, never the parent directory.
    const values = name === 'file' ? [basename(value)] : Array.isArray(value) ? value : [value]
    for (const v of values) {
      if (typeof v !== 'string') continue
      if (
        v.trim() !== v ||
        /^[-@/~]|[\\\u0000-\u001f\u007f]|(?:^|\s)\.\.?(?:\/|$)/u.test(v) ||
        /(?:\bBearer\s|-----BEGIN |(?:token|secret|authorization|cookie|password|api[_-]?key|signature)\s*[:=]|:\/\/)/i.test(
          v,
        )
      )
        invalid(name)
    }
  }
}

function result(key, raw, args, expected) {
  const media = key === 'media-kit upload'
  const d = media && Array.isArray(raw?.data) && raw.data.length === 1 ? raw.data[0] : raw?.data
  const unknown = () => fail('OUTCOME_UNKNOWN', 'Poki 回执未确认目标，请先回查')
  if (
    !d ||
    Array.isArray(d) ||
    typeof d !== 'object' ||
    [raw, d].some((v) => v.dry_run || v.ok === false || v.success === false || v.error || v.errors?.length) ||
    (d.game_id !== undefined && d.game_id !== args.gameId) ||
    (args.versionId && d.version_id !== undefined && d.version_id !== args.versionId)
  )
    unknown()
  if (
    uploads[key] &&
    (d.game_id !== args.gameId ||
      d.type !== uploads[key].type ||
      (media && (!Array.isArray(raw.data) || d.asset_type !== args.type || raw.meta?.failed?.length)) ||
      ['error', 'failed', 'rejected'].includes(d.state ?? d.status))
  )
    unknown()
  if (key === 'versions activate') {
    const t = d.tracks
    if (
      d.type !== 'games' ||
      d.id !== args.gameId ||
      !Array.isArray(t) ||
      t.length !== 1 ||
      t[0]?.track !== 'public' ||
      t[0].weight !== 100 ||
      t[0].version_id !== args.versionId ||
      (d.public_version !== undefined && d.public_version !== args.versionId)
    )
      unknown()
    return { game_id: d.id, version_id: t[0].version_id }
  }
  if (key === 'playtest-requests replace') {
    const r = d.replacement
    if (
      d.atomic !== false ||
      d.cancelled_request_id !== args.requestId ||
      r?.type !== 'playtest_requests' ||
      r.game_id !== args.gameId ||
      r.version_id !== args.versionId ||
      r.id === args.requestId
    )
      unknown()
    return result('playtest-requests create', { data: r }, args)
  }
  if (
    key === 'github-builds start' ||
    key === 'playtest-recordings archive-all' ||
    key === 'web-fit-tests request'
  ) {
    if (
      d.game_id !== args.gameId ||
      (key === 'github-builds start' && d.state !== 'queued') ||
      (key === 'playtest-recordings archive-all' && d.archived_all_completed !== true) ||
      (key === 'web-fit-tests request' &&
        (d.requested !== true ||
          d.version_id !== args.versionId ||
          d.golden_ticket !== (args.goldenTicket ?? false)))
    )
      unknown()
    return { game_id: d.game_id }
  }
  if (
    typeof d.id !== 'string' ||
    !new RegExp('^' + id + '$').test(d.id) ||
    (expected && expected !== d.id) ||
    (key === 'github-builds retry' && d.state !== 'queued_import')
  )
    unknown()
  if (
    (key === 'playtest-requests cancel' && d.cancelled !== true) ||
    (key === 'player-fit-tests stop' && d.stopped !== true) ||
    (['game-event-funnels delete', 'player-feedback-questions delete'].includes(key) && d.deleted !== true)
  )
    unknown()
  return { id: d.id }
}

export function pokiWrite(method) {
  const key = method.name?.slice('poki.cli.'.length).replaceAll('.', ' ')
  if (!key || method.name !== 'poki.cli.' + key.replaceAll(' ', '.')) return
  if (!Object.hasOwn(fields, key)) return pokiTransfer(method, key)
  const m = pokiWriteSource(key, method.version)
  if (!m || m.network.contacts_api !== true || m.binding.flags.gameId !== 'game') return
  if ((method.tool && method.tool !== 'poki') || (method.path && method.path.join(' ') !== key)) return
  const options = fields[key].split(' ').filter(Boolean)
  const input = schema(m, key, options)
  const sequence = sequences[key]
  const upload = uploads[key]
  if (
    sequence &&
    (m.network.method !== 'MULTIPLE' || JSON.stringify(sequence) !== JSON.stringify(m.network.path))
  )
    return
  const route = sequence?.at(-1) ?? single[key] ?? m.network.method + ' ' + m.network.path
  if (single[key] && !m.network.path.includes(route)) return
  const [verb, path] = route.split(' ')
  const build = (values, preparing = false) => {
    const args = validate(input, values)
    check(args)
    const argv = [...m.path, ...m.binding.args.map((k) => args[k])]
    for (const [name, flag] of Object.entries(m.binding.flags)) {
      if (!Object.hasOwn(args, name)) continue
      const value = name === 'file' ? uploadValue(upload, args, preparing) : args[name]
      if (typeof value === 'boolean') argv.push((value ? '--' : '--no-') + flag)
      else for (const item of Array.isArray(value) ? value : [value]) argv.push('--' + flag, String(item))
    }
    if (m.risk === 'high-risk-write') argv.push('--yes')
    argv.push('--format', 'json')
    const target = route
      .replace(':type', args.type)
      .replace(' /', ' https://devs-api.poki.io/')
      .replace(/:([a-z]+)ID/g, (_, k) => {
        if (!args[k + 'Id']) invalid(k + 'Id')
        return args[k + 'Id']
      })
    return { args, argv, target }
  }
  const project = (raw, args) => {
    const expected = key === 'games update' ? args.gameId : args[m.binding.args.at(-1)]
    return result(key, raw, args, expected)
  }
  return {
    input: structuredClone(input),
    http: { method: verb, path },
    ...(upload || sequence
      ? { added: '0.39', outputFields: key === 'versions activate' ? ['game_id', 'version_id'] : ['id'] }
      : {}),
    ...(upload ? { artifact: structuredClone(upload.artifact) } : {}),
    ...(sequence
      ? {
          steps: sequence.map((step) => {
            const [method, path] = step.split(' ')
            return { method, path, effect: method === 'GET' ? 'read' : 'write' }
          }),
        }
      : {}),
    description: upload?.description ?? descriptions[key] ?? m.description,
    maySubmit: submit.has(key),
    details: upload?.details ?? details[key],
    project,
    argv: (args) => build(args).argv,
    route: (args) => build(args).target,
    prepare(values) {
      const { args, argv, target } = build(values, true)
      const { gameId, versionId, requestId } = args
      const run = preparePokiCommand(argv, target, sequence && { gameId, versionId, requestId })
      let started = false
      return async () => {
        if (started) fail('RESTRICTED', 'Poki 写入不可重复执行')
        started = true
        try {
          return project(await run(), args)
        } catch (error) {
          if (key === 'playtest-requests replace') {
            if (error.providerCode === 'PLAYTEST_REQUEST_REPLACEMENT_FAILED') error.completedSteps = 2
            if (error.providerCode === 'PLAYTEST_REQUEST_REPLACEMENT_CANCELLATION_FAILED')
              error.completedSteps = 1
          }
          if (key === 'versions activate' && error.providerCode === 'VERSION_ACTIVATION_OUTCOME_UNKNOWN')
            error.completedSteps = 1
          throw error
        }
      }
    },
  }
}
