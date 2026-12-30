import { dymgStats, dymgReady } from '../dy-report.mjs'
import { dateBefore } from '../core.mjs'
export function read({ p, app, action, days, end }) {
  return dymgStats(p.root, app, action, { start: dateBefore(days - 1, end), end }).catch((e) => {
    if (e.code === 'CONFIG' && process.versions.node.startsWith('24.') && !dymgReady())
      throw Object.assign(Error('未找到可用的官方 dymg 工具，请核对安装和版本'), { code: 'MISSING_TOOL' })
    throw e
  })
}
