import { configName } from './compat.mjs'
import fs from 'node:fs'
import {atomic,json,local} from './core.mjs'
const supported = (c) => ['wechat', 'toutiao', 'taptap', 'web'].includes(c)
function results(p, run) {
  const items = p.targets.map((channel) =>
    supported(channel)
      ? { channel, ...run(channel) }
      : {
          channel,
          ok: false,
          skipped: true,
          message:
            channel === 'bilibili' ? 'B 站 Toy 不接入自有采集，已跳过。' : '此渠道不接入自有采集，已跳过。',
        },
  )
  return { ok: items.some((i) => i.ok) && items.every((i) => i.ok || i.skipped), items }
}

// A public, credential-free gateway base. Allow a reverse-proxy prefix for a proxy.
// Never include a supplied URL or a URL parser's exception in diagnostics.
function validBase(value) {
  if (
    typeof value !== 'string' ||
    value.length > 512 ||
    !/^https:\/\/[a-z0-9.-]+(?::[1-9]\d{0,4})?(?:\/[a-z0-9_-]{1,48})*$/i.test(value) ||
    /\/(?:events|config)(?:\/|$)/i.test(value)
  )
    return false
  const url = URL.parse(value)
  if (!url || url.hostname.length > 253) return false
  const labels = url.hostname.split('.')
  return (
    labels.length >= 2 &&
    /^[a-z]{2,63}$/.test(labels.at(-1)) &&
    labels.every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) &&
    !/(^|\.)(localhost|local|lan|internal|home|arpa|onion|invalid)$/.test(url.hostname)
  )
}

export function setEndpoint(p, { endpoint, replace = false } = {}) {
  const targets = p.targets.filter(supported)
  const fail = (message) => results(p, () => ({ ok: false, message }))
  if (endpoint !== 'off' && !validBase(endpoint))
    return fail(
      '请填自有 HTTPS 网关根地址，可带简单路径前缀。禁止凭据、查询、片段、IP 和末尾斜线。清除请填 off。',
    )
  if (!targets.length) return results(p)
  const next = structuredClone(p.cfg)
  const changed = new Set()
  for (const c of targets) {
    const app = next.channels[c]
    if (!app || Array.isArray(app)) return fail('渠道配置无效，未修改。')
    if (endpoint === 'off') {
      if (Object.hasOwn(app, 'endpoint')) changed.add(c)
      delete app.endpoint
    } else if (app.endpoint !== endpoint) {
      if (app.endpoint && replace !== true)
        return fail('已有不同采集地址，确认替换请加 --replace。未修改任何渠道。')
      changed.add(c)
      app.endpoint = endpoint
    }
  }
  try {
    const file = local(p.root, configName(p.root))
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || stat.nlink !== 1 || JSON.stringify(json(file)) !== JSON.stringify(p.cfg))
      return fail('项目配置已变化或不是独立普通文件，请重新检查。未修改。')
    if (changed.size) {
      atomic(file, JSON.stringify(next, null, 2) + '\n')
      p.cfg = next
    }
  } catch {
    return fail('无法安全读写项目配置，请检查文件或权限。')
  }
  return results(p, (c) => ({
    ok: true,
    configured: endpoint !== 'off',
    changed: changed.has(c),
    message:
      (endpoint === 'off' ? '后续构建关闭自有采集。' : '后续构建使用自有网关。') +
      '仅本机配置，未联网验证，已发布的包不受影响。',
  }))
}
