import { run, findTool } from '../provider-tools.mjs'
import { assert, dateBefore, numeric } from '../core.mjs'
export const ids = (a) => ['--dev-id', a.devId, '--app-id', a.appId]
export const positiveTarget = (a) =>
  assert(numeric(a.devId) && numeric(a.appId), '请先设置正确的 devId 和 appId')
export async function read({ p, app, action, days, end, dry, auth }) {
  const tool = findTool(auth)
  positiveTarget(app)
  const page = { page: 1, page_size: 20 }
  const [command, data] = {
    ad: ['game-service ad-config get'],
    switch: ['app get-module', { module_id: 'package' }],
    versions: ['package-management list-h5-packages', page],
    sign: ['game-sign list-activities', page],
    news: ['whats-new list', page],
    gallery: ['image-gallery list-activities', page],
    stats: [
      'dashboard-stats get',
      { metric: 'mini_device', start_date: dateBefore(days - 1, end), end_date: end },
    ],
  }[action]
  const args = [...command.split(' '), ...ids(app), '--json']
  if (data) args.push('--data', JSON.stringify(data))
  if (dry) args.push('--dry-run')
  const r = await run(tool, args, p.root)
  if (dry) {
    assert(r.ok && r.dry_run, '原生预演失败')
    return { action, dry: true }
  }
  const v = r.data?.result
  assert(
    r.ok && !r.dry_run && r.data.status === 'completed' && v && v.ok !== false && !v.in_error,
    '平台未完成或数据暂不可用',
  )
  if (action === 'versions')
    return {
      total: v.total,
      page: v.page,
      pageSize: v.page_size,
      list: v.list.map((r) => ({
        versionId: String(r.package_id),
        release: r.is_releasing,
        bytes: r.file_size,
        orientation: r.screen_orientation,
        risk: r.version_risk_audit?.review_status,
      })),
    }
  if (action === 'switch')
    return { revision: v.revision, enabled: v.fields?.miniapp_ad_enabled?.current_value ?? null }
  if (action === 'ad')
    return {
      app_id: v.app_id,
      status: v.status,
      status_reason: v.status_reason,
      selected_space_id: v.selected_space_id,
      screen_orientation: v.screen_orientation,
      risk_blocked: v.risk_blocked,
    }
  return v
}
