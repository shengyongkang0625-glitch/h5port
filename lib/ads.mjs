import { assert } from './core.mjs'
import { easyProject } from './easy.mjs'
import { open, current } from './store.mjs'
import { validTarget } from './report-profile.mjs'
import { compile } from './build.mjs'
import { checkPlacement } from './ads-channel.mjs'
import { sourceSnapshot, evidence, changeSwitch, unchanged } from './ads-proof.mjs'
import { sdkReadiness } from './ads-sdk.mjs'
import { auditPeriod, auditRewards } from './ads-audit.mjs'

const options = { status: ['online'], audit: ['online', 'days', 'end'], on: ['online'], off: [] }

export async function ads(action = 'status', opts = {}, api = {}) {
  assert(Object.hasOwn(options, action), '请指定 ads status、audit、on 或 off')
  assert(
    Object.keys(opts).every((k) => ['root', 'to', 'json', ...options[action]].includes(k)),
    '不支持该选项',
  )
  const p = easyProject(opts)
  const db = open(p)
  const base = { command: 'ads', action, game: p.cfg.name, remoteWrite: false }
  try {
    if (action === 'on' || action === 'off') {
      assert(opts.to && p.targets.length === 1 && p.targets[0] !== 'bilibili', '请选择单个支持激励广告的渠道')
      const c = p.targets[0],
        on = action === 'on'
      if (!on) return { ...base, ok: true, ...changeSwitch(p, db, c, false) }
      assert(opts.online, '请显式传入 --online 只读核验平台条件')
      const { key, files } = sourceSnapshot(p, c)
      const sdk = sdkReadiness(files, { canvas: p.cfg.canvas, project: p.cfg.channels[c].project })
      assert(sdk.callbackDetected || sdk.playbackDetected, '请先接入 Lightfold.reward 或 Lightfold.rewarded')
      const proof = await checkPlacement(p, c, api)
      if (!proof.ready)
        return {
          ...base,
          channel: c,
          enabled: current(db, c).ads,
          ok: false,
          code: proof.code,
          reason: proof.message,
        }
      return { ...base, ok: true, ...changeSwitch(p, db, c, true, proof, key, compile) }
    }
    const range = action === 'audit' ? auditPeriod(opts) : null
    const items = []
    for (const c of p.targets) {
      const app = p.cfg.channels[c]
      const { key, files } = sourceSnapshot(p, c)
      const { binding, ...online } = opts.online ? await checkPlacement(p, c, api) : {}
      items.push({
        channel: c,
        bound: validTarget(app, c),
        enabled: current(db, c).ads,
        ...evidence(p, db, c, key),
        sdk: c === 'bilibili' ? null : sdkReadiness(files, { canvas: p.cfg.canvas, project: app.project }),
        online: opts.online ? online : null,
      })
    }
    unchanged(p)
    if (range) return { ...base, ...(await auditRewards(p, db, range, { items }, api)) }
    return { ...base, items, ok: !opts.online || items.every((i) => i.online.ready) }
  } finally {
    db.close()
  }
}
