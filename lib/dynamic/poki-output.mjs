import { projectOutput } from './projection.mjs'
import { fail } from './primitives.mjs'

const bool = { type: 'boolean' }
const count = { type: 'integer', minimum: 0 }
const id = { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$' }
const code = { type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_-]{0,63}$' }
const time = { type: ['integer', 'string', 'null'], pattern: '^[0-9][0-9TtZz.:+ -]{0,39}$' }
const dates = { created_at: time, updated_at: time }
const nullable = (rule) => ({ ...rule, type: [rule.type, 'null'] })
const object = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const array = (items) => ({ type: 'array', items })
const request = object({ id, game_id: id, status: code, ...dates }, ['id', 'status'])
const build = object(
  {
    id,
    game_id: id,
    state: code,
    mode: code,
    version_id: nullable(id),
    output_ready: bool,
    automatic: bool,
    connection_revision: count,
    created_at: time,
    finished_at: time,
  },
  ['id', 'game_id', 'state'],
)
const data = {
  'playtest-recordings list': array(
    object(
      {
        game_id: id,
        version_id: id,
        state: nullable(code),
        archived_at: time,
      },
      ['game_id', 'version_id'],
    ),
  ),
  'reviews get': object(
    {
      id,
      status: code,
      queue_time: time,
      seen_by_developer: bool,
      report_submitted_at: time,
      ...dates,
    },
    ['id', 'status'],
  ),
  'chat-suggestions list': array(
    object(
      {
        id,
        gameId: nullable(id),
        yesterdayUses: count,
        last7DaysUses: count,
        createdAt: time,
        updatedAt: time,
      },
      ['id'],
    ),
  ),
  'chat-suggestion-requests get': request,
  'game-change-requests get': request,
  'animated-thumbnails get': object(
    {
      has_base: bool,
      upload: object({ submitted: bool, failed: bool, change_request_id: id }),
    },
    ['has_base'],
  ),
  'github-builds list': object(
    {
      enabled: bool,
      authorized: bool,
      connection: nullable(
        object({ id, game_id: id, revision: count, mode: code, disconnected_at: time }, ['id', 'game_id']),
      ),
      builds: array(build),
    },
    ['enabled'],
  ),
  'netlib-lobbies list': array(
    object(
      {
        peer_count: count,
        ghosts: count,
        max_players: count,
        public: bool,
        has_password: bool,
        ...dates,
      },
      ['peer_count'],
    ),
  ),
  'media-kit get': object(
    {
      id,
      game_id: id,
      asset_type: code,
      status: code,
      size: count,
      width: nullable(count),
      height: nullable(count),
      ...dates,
    },
    ['id', 'game_id', 'asset_type', 'status'],
  ),
}

export function pokiOutput(key) {
  if (!Object.hasOwn(data, key)) return
  const fields = { data: data[key] }
  if (fields.data.type === 'array')
    fields.meta = object({ total: count, page: count, page_size: count, has_next: bool })
  return structuredClone(object(fields, ['data']))
}

const invalid = () => fail('PROVIDER_FAILED', 'Poki 返回的资源或字段与目标不符')

// --fields always includes id. A lobby ID embeds the join code and a recording
// ID locates both media files. Never copy either, even from nested metadata.
export function projectPoki(key, raw, args) {
  const schema = pokiOutput(key)
  if (!schema) return raw
  if (key === 'animated-thumbnails get') {
    if (typeof raw.data?.base !== 'string') invalid()
    raw = { data: { ...raw.data, has_base: raw.data.base !== '' } }
  }
  const out = projectOutput(schema, raw, { invalid, gameId: args.gameId })
  const target = args.reviewId ?? args.requestId ?? args.assetId
  if (target !== undefined && out.data.id !== target) invalid()
  if (
    key === 'playtest-recordings list' &&
    args.versionId &&
    out.data.some((r) => r.version_id !== args.versionId)
  )
    invalid()
  return out
}
