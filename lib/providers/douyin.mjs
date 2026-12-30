import { run, findTool } from '../provider-tools.mjs'
import { assert } from '../core.mjs'
export async function read({ p, app, action, auth }) {
  const tool = findTool(auth)
  assert(/^[A-Za-z0-9_-]{1,90}$/.test(app.taskId || ''), '请配置 taskId')
  const r = await run(tool, ['status', '--task', app.taskId, '--json'], p.root)
  return {
    task: app.taskId,
    stage: r.task?.stage_text,
    publish: r.task?.publish_status_text || r.publish_status_text,
    fail: r.task?.fail_reason,
  }
}
