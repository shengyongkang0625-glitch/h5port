import { run, findTool } from '../provider-tools.mjs'
import { assert, dateBefore, numeric } from '../core.mjs'
export async function read({ p, app, action, days, end, auth }) {
  const tool = findTool(auth)
  assert(numeric(app.toyId), '需已有 toyId')
  return run(
    tool,
    action === 'stats'
      ? ['stats', app.toyId, '--start', dateBefore(days - 1, end), '--end', end, '--json']
      : ['video', 'list', app.toyId, '--json'],
    p.root,
  )
}
