import { normalizeField } from './compat.mjs'
import fs from 'node:fs'
import { local } from './core.mjs'
import { readField } from './field.mjs'

const marker = 'LIGHTFOLD_FIELD'
const scope = '只核对本地调试日志与当前诊断构建。日志可以修改，无法确认扫码会话、手机来源、实际画面或玩法。'
const base = {
  channel: 'toutiao',
  uploaded: false,
  verified: false,
  deviceVerified: false,
  sessionVerified: false,
  scope,
}
const invalid = (reason) => ({ ...base, status: 'invalid', ok: false, reason })

export function collectDeviceReport(p, db, relativeLog) {
  let text
  try {
    const file = local(p.root, relativeLog)
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || stat.nlink !== 1 || !stat.size || stat.size > 8 * 1024 ** 2)
      return invalid('请提供项目内非空、最大 8 MiB 的独立日志文件')
    text = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file))
  } catch {
    return invalid('无法读取项目内的 UTF-8 调试日志，请检查路径和文件')
  }

  // Keep every marked line in order, including malformed, duplicate and error
  // records. Never pick the first apparently complete session out of a longer log.
  const records = []
  for (const [line] of normalizeField(text).matchAll(/[^\r\n]+/g)) {
    const at = line.indexOf(marker)
    if (at < 0) continue
    if ((at && /[\w$]/.test(line[at - 1])) || !line.startsWith(marker + ' ', at))
      return invalid('诊断标记不完整，请重新导出单次运行的日志')
    const record = line.slice(at)
    // The flat schema has nine fields and no colons in its values. JSON.parse
    // alone would silently accept a second "simulated" overriding the first.
    if (records.length >= 7 || record.length > 8192 || record.split(':').length !== 10)
      return invalid('诊断记录有重复、缺失或多余字段，请检查是否混入多次运行')
    records.push(record)
  }
  if (!records.length) return invalid('没有找到 LIGHTFOLD_FIELD 诊断记录，请确认使用了诊断副本')
  try {
    const { rows, ...summary } = readField(p, db, { to: 'toutiao' }, records.join('\n'))
    return { ...summary, ...base }
  } catch {
    return invalid('无法核对当前抖音小游戏诊断构建，请检查工程和日志大小')
  }
}
