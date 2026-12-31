// The same definitions drive help, schema inspection and the command parser.
// Each command accepts only the named options. Remote mutations are opt-in.
import { capabilities, flag, schema } from './providers.mjs'

const project = 'root to'
const period = project + ' days end'
const read = Object.values(capabilities().channels)
const identifiers = [...new Set(read.flatMap((c) => c.ids))].map((k) => flag(k).slice(2))
const bool = new Set(
  'json help installed callable writes plannable en example verify online strict setup discover interactive replace-binding official ide execute confirm-submit dry-run record diagnostic show-in-ide reward-test replace no-open'.split(
    ' ',
  ),
)
const definitions = {
  schema: [
    '[provider|method|command]',
    'search risk stage status added writes blocker callable plannable installed en',
    1,
    'local',
    'Discover native methods offline. --installed inspects an official CLI',
  ],
  'inspect-artifact': [
    '<provider> --file /absolute/game.zip',
    'file kind en',
    1,
    'local',
    'Run one local preflight by artifact kind (h5-zip) and verify its receipt. No upload.',
  ],
  api: [
    '<provider.method>',
    'root input dry-run execute confirm-submit confirm-write en',
    1,
    'write',
    'Inspect method risk with schema. Use --dry-run first. EXECUTE_REQUIRED needs --execute. Mapped writes also need --confirm-write <planSha256>. Plans with maySubmit also require --confirm-submit.',
  ],
  channels: [
    '',
    'en',
    0,
    'offline',
    'Build targets and delivery modes. Use schema for all APIs, including Xiaohongshu (xhs)',
  ],
  native: [
    '[channel action]',
    'root days end dry-run ' + identifiers.join(' '),
    2,
    'read',
    'Use the original read shortcuts. See schema for the full catalog',
  ],
  init: [
    '<game.zip|game.html|folder> | --example',
    'to out name version orientation verify startup example en',
    1,
    'local',
    'Import and build. --verify executes trusted game code locally',
  ],
  connect: [
    '',
    project + ' discover setup app-id dev-id toy-id ad-unit analytics replace-binding interactive',
    0,
    'local',
    'Inspect or bind IDs. --discover reads accounts, --setup downloads tools',
  ],
  'dy-auth': [
    '[status|login|resume]',
    '',
    1,
    'auth',
    'Douyin mini-game report session. Login and resume require user authorization',
  ],
  access: [
    '',
    project + ' online',
    0,
    'local',
    'Check permissions in a Lightfold project (lightfold.json). For native projects use schema',
  ],
  reviews: [
    'show|sync|import [file]',
    project + ' source',
    2,
    'read',
    'Inspect review evidence. Sync reads platform state and stores a local snapshot',
  ],
  enable: ['channel[,channel...]', 'root', 1, 'local', 'Add build targets'],
  attach: ['channel directory', 'root', 2, 'local', 'Attach an existing host project'],
  convert: ['', project + ' out', 0, 'local', 'Export mini-game project files'],
  build: ['', project + ' out', 0, 'local', 'Build ZIP files'],
  check: [
    '',
    project + ' verify startup en official ide journey',
    0,
    'local',
    'Local checks or explicit --official preflight',
  ],
  doctor: [
    '',
    project + ' strict online',
    0,
    'local',
    'Inspect dependencies. --online also checks platform permissions',
  ],
  publish: [
    '',
    project + ' official ide dry-run execute en',
    0,
    'write',
    'Plan by default. --official preflights. Only --execute uploads a development build',
  ],
  history: ['', project, 0, 'local', 'Local upload receipts'],
  reconcile: ['channel key absent|uploaded', 'root', 3, 'local', 'Record a manually verified upload outcome'],
  preview: [
    '--ide --to toutiao',
    project + ' ide execute show-in-ide reward-test',
    0,
    'write',
    'Plan device preview. --execute creates a preview',
  ],
  debug: [
    '--ide --to toutiao',
    project + ' ide execute diagnostic file',
    0,
    'write',
    'Plan debugging or read logs. --execute starts debugging',
  ],
  smoke: ['', project + ' journey', 0, 'local', 'Web browser input and screenshots'],
  'play-mini': [
    '',
    project + ' journey record reward-test',
    0,
    'local',
    'Local mini-game input and screenshots',
  ],
  'dy-events': ['--to toutiao', project + ' file', 0, 'local', 'Inspect Douyin event evidence'],
  'dy-placements': ['--to toutiao', project, 0, 'read', 'Check Douyin ad inventory'],
  ads: [
    '[status|audit|on|off]',
    period + ' online',
    1,
    'local',
    'Inspect SDK, audit events, or change the local build switch. --online reads platform status',
  ],
  data: [
    '[tools|placements|import file|endpoint URL]',
    period + ' online source replace',
    2,
    'local',
    'Read local metrics, import records or query providers with --online',
  ],
  dashboard: [
    '--root PROJECT',
    'root to source days end online no-open',
    0,
    'local',
    'Open a local business snapshot, or a read-only TapTap online snapshot, as an offline HTML file',
  ],
  settle: ['show|import [file]', period + ' source', 2, 'local', 'Read or import settlement records'],
  'audit-income': [
    '[file]',
    period + ' online source',
    1,
    'local',
    'Compare platform reports with local records',
  ],
  'income-proof': ['', period + ' source', 0, 'local', 'Reconcile receipts, billing and event counts'],
}
export const commands = Object.fromEntries(
  Object.entries(definitions).map(([name, [usage, keys, maxArgs, risk, description]]) => {
    const options = Object.fromEntries(
      (keys + ' help json')
        .trim()
        .split(/ +/)
        .map((k) => [k, { type: bool.has(k) ? 'boolean' : 'string' }]),
    )
    options.help.short = 'h'
    return [
      name,
      { name, usage: ('lightfold ' + name + ' ' + usage).trim(), description, options, risk, maxArgs },
    ]
  }),
)

export function describe(name) {
  if (!name)
    return {
      version: 1,
      commands: Object.keys(commands),
      queries: Object.entries(capabilities().channels).flatMap(([c, v]) => v.actions.map((a) => c + '.' + a)),
    }
  if (Object.hasOwn(commands, name)) return commands[name]
  const parts = name.split('.')
  if (parts.length === 2) return schema(...parts)
  throw Object.assign(Error('Unknown command or action'), { code: 'UNSUPPORTED_ACTION' })
}
