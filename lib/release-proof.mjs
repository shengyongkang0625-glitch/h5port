// Protect against accidental delivery of a different package after a local
// inspection. Local receipts do not confer platform permissions.
import fs from 'node:fs'
import path from 'node:path'
import { atomic, hash, local, assert } from './core.mjs'
const supported = new Set(['taptap', 'wechat', 'toutiao', 'bilibili'])
function pointer(p, c) {
  return local(p.root, path.relative(p.root, path.join(p.state, 'preflight', c + '.json')))
}
export function notePreflight(p, report) {
  const digest = hash(fs.readFileSync(local(p.root, report.manifest)))
  for (const row of report.items) {
    if (!supported.has(row.channel)) continue
    atomic(pointer(p, row.channel), JSON.stringify({ manifest: report.manifest, digest }) + '\n')
  }
}
export function releaseIssue(p, c, a, key, ide) {
  if (p.cfg.officialPlan !== true || !supported.has(c)) return
  try {
    const { manifest, digest } = JSON.parse(fs.readFileSync(pointer(p, c)))
    assert(/^delivery\/[\w.-]+\/release\.json$/.test(manifest.split(path.sep).join('/')), 'manifest')
    const data = fs.readFileSync(local(p.root, manifest))
    assert(hash(data) === digest, 'changed')
    const plan = JSON.parse(data)
    const row = plan.items.find((i) => i.channel === c)
    assert(
      plan.mode === 'official-plan' &&
        plan.game === p.cfg.name &&
        plan.id === p.cfg.id &&
        plan.version === p.cfg.version &&
        row.eligible === true &&
        row.key === key &&
        row.sha256 === a.info.sha256 &&
        row.check.status === 'passed' &&
        hash(fs.readFileSync(local(p.root, row.package))) === a.info.sha256,
      'stale',
    )
    if (c === 'toutiao' && !ide) return '该抖音预检使用官方 IDE。执行同一目标时必须显式选择 --ide。'
  } catch {
    return (
      '未找到与当前目标和发行包一致的可用预检记录，请先运行 lightfold publish --official' +
      (c === 'toutiao' ? ' --ide' : '') +
      ' --to ' +
      c
    )
  }
}
