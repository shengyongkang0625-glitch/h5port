import { run } from '../provider-tools.mjs'
import { pokiCheck } from '../poki.mjs'
import { assert, dateBefore } from '../core.mjs'
export async function read({ p, app, action, days, end, dry }) {
  const tool = pokiCheck(p.root)
  assert(
    [app.teamId, app.gameId].every((v) => typeof v === 'string' && /^[a-zA-Z0-9_-]+$/.test(v)),
    '请设置 teamId、gameId',
  )
  if (!tool) throw Object.assign(Error('未安装 Poki CLI'), { code: 'MISSING_TOOL' })
  const args = [
    'data',
    'run',
    action === 'earnings' ? 'game-earnings' : 'game-gameplays',
    '--team',
    app.teamId,
    '--game',
    app.gameId,
    '--from-date',
    dateBefore(days - 1, end),
    '--to-date',
    end,
    '--format',
    'json',
  ]
  if (dry) args.push('--validate-only')
  return run(
    tool.endsWith('.js') ? process.execPath : tool,
    tool.endsWith('.js') ? [tool, ...args] : args,
    p.root,
  )
}
