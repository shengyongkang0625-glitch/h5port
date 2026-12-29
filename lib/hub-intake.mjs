import { wxExport } from './wx-report.mjs'
import { ttExport, dymgRows } from './dy-report.mjs'
import { reportProfile, validTarget } from './report-profile.mjs'
import fs from 'node:fs'
import { assert, validDay, day, project, dateBefore } from './core.mjs'
import { parseJson } from './adapters.mjs'
import { toyRows } from './hub-sources.mjs'

export async function intake(roots, { file, source, apply = false }, handle) {
  assert(['live', 'preview'].includes(source) && file, '请选择来源和 JSON 文件')
  const st = fs.lstatSync(file)
  assert(st.isFile() && st.size <= 8 * 1024 * 1024, '需要不超过 8 MiB 的普通 JSON 文件')
  let items
  try {
    items = parseJson(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw Error('请核对报表 JSON 格式')
  }
  if (!Array.isArray(items)) items = [items]
  const groups = new Map()
  const coverage = []
  let kind
  for (const r of items) {
    assert(
      r && roots.has(r.game) && r.source === source && (!r.sample || source === 'preview'),
      '项目、样例或分区不符',
    )
    const category = r.status && r.ref ? 'review' : 'daily'
    kind ??= category
    assert(kind === category, '日报和回执请分开导入')
    if (!groups.has(r.game)) groups.set(r.game, [])
    const target = groups.get(r.game)
    if (!Object.hasOwn(r, 'response')) {
      target.push(r)
      continue
    }
    const p = project(roots.get(r.game)),
      c = r.channel
    assert(
      kind === 'daily' && p.all.includes(c) && ['bilibili', 'wechat', 'toutiao'].includes(c),
      '导出文件渠道不匹配',
    )
    assert(
      validDay(r.start) && validDay(r.end) && r.start <= r.end && r.end < day(),
      '原始导出需注明完整统计日 start 和 end',
    )
    const { app } = reportProfile(p, c)
    assert(
      validTarget(app, c) &&
        (c === 'bilibili' ? !Object.hasOwn(r, 'toyId') || r.toyId === app.toyId : r.appId === app.appId),
      '请确认导出所属应用与本机绑定一致',
    )
    assert(r.start >= dateBefore(89, r.end), '请每次核验最多 90 个完整统计日')
    let rows
    if (c === 'bilibili') rows = toyRows(app.toyId, r.response, r.start, r.end)
    else if (c === 'wechat') rows = wxExport(app.appId, r.response, r.start, r.end)
    else if (Array.isArray(r.response)) rows = ttExport(app.appId, r.response, r.start, r.end)
    else {
      for (const id of [r.response?.appId, r.response?.data?.appId, r.summary?.appId])
        assert(id == null || id === r.appId, '抖音导出应用不符')
      const action = r.summary?.command === 'analytics:behavior-query' ? 'stats' : 'ads'
      if (action === 'ads')
        assert(
          r.response?.data?.items?.every((x) => /^\d+(\.\d{1,2}0*)?$/.test(String(x.incomeAfterShare))),
          '金额无法原样转为分，请核对原始精度',
        )
      rows = dymgRows({ raw: r.response, summary: r.summary }, app.appId, action, r)
    }
    const missing = []
    for (let d = r.end; d >= r.start; d = dateBefore(1, d))
      if (!rows.some((x) => x.day === d)) missing.unshift(d)
    coverage.push({
      game: r.game,
      channel: c,
      from: r.start,
      end: r.end,
      days: rows.length,
      missing,
      proof: 'local-file',
    })
    if (apply) assert(!missing.length, '官方导出有缺日，请先核对统计延迟或缩小日期范围')
    assert(
      rows.length && rows.every((x) => x.day >= r.start && x.day <= r.end),
      '导出日期越界或缺少有效记录',
    )
    for (const x of rows) target.push({ ...x, source, game: r.game })
  }
  const jobs = [...groups].map(([game, data]) => ({ game, input: { kind, source, data } }))
  const preview = await handle('preview-many', { jobs })
  const result = apply && preview.ok ? await handle('apply-many', { ticket: preview.ticket }) : preview
  const { ticket, ...body } = result
  return {
    ...body,
    ok: body.ok && coverage.every((v) => !v.missing.length),
    coverage,
    kind,
    source,
    applied: !!apply && result.ok,
    platformWrite: false,
    note: '本地文件仅校验范围、格式与归属字段，无法证明数据来自平台。重新运行 --apply 按当时文件与账本合入本机。',
  }
}
