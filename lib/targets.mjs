// This is a read-only inventory, never a binding. The developer selects a
// public ID separately, especially when the title published online differs.
import { channels, numeric, assert } from './core.mjs'
import { executable, run, native } from './adapters.mjs'
import { nativeRunner } from './douyin-ide.mjs'
import { toySession, toyIdentity } from './toy-account.mjs'
import { rootFlag } from './easy.mjs'

const display = (value) =>
  String(value || '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .slice(0, 100)
const normal = (value) =>
  display(value)
    .normalize('NFKC')
    .replace(/[\s·｜|:：\-—]/g, '')
    .toLowerCase()
const id = (n) => ((typeof n === 'string' || Number.isSafeInteger(n)) && numeric(String(n)) ? String(n) : '')
const good = (status, message, extras = {}) => ({ status, message, ...extras })
const blocked = (message) => good('unconfirmed', message)
export async function targetAccount(p, c, { discover = false, showAll = false, api = {} } = {}) {
  const a = p.cfg.channels[c]
  if (c === 'wechat')
    return a.appId && /^wx[a-z\d]{16}$/i.test(a.appId)
      ? good('configured', '已填微信 AppID。禁网编译不验证账号或上传权限。')
      : good('unbound', '微信离线编译无需登录。发行前用 connect 填写小游戏 AppID。')
  if (c === 'bilibili') {
    try {
      if (a.toyId) {
        const owner = await (api.toyIdentity || toyIdentity)(p)
        assert(owner.owned === true, '无法确认归属')
        return good('matched', 'Toy 登录有效，已有作品属于当前账号。')
      }
      await (api.toySession || toySession)(p)
      return good('session', 'Toy 已登录。新建作品请核对资格，更新已有作品需先绑定 Toy ID。')
    } catch (e) {
      return blocked(/^TOY_/.test(e.code) ? e.message : 'Toy 账号核验失败，请检查登录和作品权限。')
    }
  }
  if (!discover && !a.appId) return good('unbound', '未绑定，运行 lightfold connect --discover 查看候选。')
  let list, total
  try {
    if (c === 'taptap') {
      if (id(a.devId) && id(a.appId)) {
        const result = await (api.native || native)(p, c, 'versions', {})
        assert(
          Number.isInteger(result.total) && result.total >= 0 && Array.isArray(result.list),
          '无法核实版本列表',
        )
        return good('matched', '当前账号可读取已绑定游戏的 H5 版本列表。', { versions: result.total })
      }
      if (a.appId || a.devId) return blocked('请同时绑定 TapTap 开发者 ID 和游戏 ID。')
      const r = await (api.run || run)(executable(p, c), ['overview', '--page-size', '50', '--json'], p.root)
      const data = r?.data,
        devId = id(data?.apps?.developer_id)
      assert(
        r?.ok === true &&
          !r.dry_run &&
          data?.authentication?.authenticated === true &&
          devId &&
          devId === id(data.selectedDeveloper?.id) &&
          Array.isArray(data.apps.sample),
        '无有效开发者',
      )
      list = data.apps.sample
        .map((g) => ({ name: display(g.title), appId: id(g.id), devId }))
        .filter((x) => x.appId)
      total = data.apps.total
    } else if (c === 'toutiao') {
      const invoke = api.invoke || nativeRunner(p)
      const s = await invoke('check-ide-status', [])
      if (s?.ideOnline !== true || s.loginExpired !== false || s.ok === false)
        return blocked('请先启动抖音开发者工具并确认登录。')
      const r = await invoke('get-user-appids', [])
      assert(r?.ok === true && Array.isArray(r.appids), '无应用列表')
      list = r.appids
        .filter(
          (g) =>
            g.projectType === 'microgame' && g.isSandbox === false && /^tt[A-Za-z0-9]{8,40}$/.test(g.appid),
        )
        .map((g) => ({ appId: g.appid, name: display(g.name) }))
      if (a.appId) {
        if (list.filter((g) => g.appId === a.appId).length !== 1)
          return blocked('当前抖音 IDE 账号没有唯一匹配的正式小游戏，请核对 AppID。')
        return good('matched', '已匹配 IDE 账号下的非沙盒小游戏。')
      }
    } else return blocked('不支持的渠道')
  } catch {
    return blocked(
      c === 'taptap'
        ? '请核对 taptap-cli 登录、开发者和游戏可读权限。'
        : '无法读取抖音小游戏列表，请核对官方 IDE 的安装、登录与客户端授权。',
    )
  }
  const game = normal(p.cfg.name)
  const candidates = list
    .map((row) => {
      const title = normal(row.name)
      const similar = !!(game && title && (game === title || (title.length >= 3 && game.startsWith(title))))
      return { ...row, similar }
    })
    .filter((row) => showAll || row.similar)
    .sort((a, b) => Number(b.similar) - Number(a.similar))
    .slice(0, 50)
    .map((row) => ({
      ...row,
      command:
        'lightfold connect' +
        rootFlag(p.root) +
        ' --to ' +
        c +
        (row.devId ? ' --dev-id ' + row.devId : '') +
        ' --app-id ' +
        row.appId,
    }))
  return good(
    'session',
    (c === 'taptap' ? '当前 TapTap 开发者' : '抖音正式小游戏') +
      '可见 ' +
      list.length +
      ' 项。' +
      (total > list.length ? '仅查看前 50 项。' : '') +
      (showAll
        ? '请按实际归属选择，不自动绑定。'
        : candidates.length
          ? '已筛出相近标题，需确认归属。'
          : '未找到同名候选，加 --to ' + c + ' 可列出候选。'),
    { candidates },
  )
}
export async function discoverTargets(p, showAll = false) {
  const items = await Promise.all(
    p.targets.map(async (c) => ({
      channel: c,
      label: channels[c].label,
      ...(await targetAccount(p, c, { discover: true, showAll })),
    })),
  )
  return {
    ok: items.every((i) => i.status !== 'unconfirmed'),
    command: 'connect',
    mode: 'discover',
    changed: [],
    items,
  }
}
export function targetText(r) {
  const lines = ['仅查询可见作品和当前授权，未保存绑定或修改后台。名称相同也请核对 ID。']
  for (const row of r.items) {
    lines.push(row.label + '  ' + row.message)
    const visible = row.candidates || []
    const close = visible.filter((i) => i.similar)
    for (const candidate of close.length ? close : visible)
      lines.push((candidate.similar ? '  标题相近  ' : '  ') + candidate.name, '    ' + candidate.command)
    if (close.length && visible.length > close.length)
      lines.push('  另外 ' + (visible.length - close.length) + ' 项标题不同。加 --json 查看完整候选。')
  }
  return lines.join('\n')
}
