import { configFile, hasProject } from './compat.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { assert, channels, home, project } from './core.mjs'
import { defaults } from './catalog.mjs'
import { easyProject, intake, prepareLocal, summaryText, channelList, planList } from './easy.mjs'
import { open } from './store.mjs'
import { batch, history, reconcile } from './release.mjs'

function show(r, opts, render) {
  if (r.ok === false) process.exitCode = 2
  return opts.json ? r : render(r, opts.en)
}

async function prepare(input, opts, initial) {
  assert(!opts.verify || (!opts.official && !opts.ide && !opts.journey), '--verify 只采集本地首帧')
  assert(!initial || !!input !== !!opts.example, '请指定一个 H5 包或 --example')
  const startup = opts.startup === undefined ? undefined : Number(opts.startup)
  assert(
    startup === undefined || (opts.verify && Number.isInteger(startup) && startup >= 500 && startup <= 15000),
    '--startup 需与 --verify 一起使用，范围 500–15000 毫秒',
  )
  const { p, imported } = initial
    ? intake(opts.example ? path.join(home, 'starter/example.html') : input, opts)
    : { p: easyProject(opts) }
  const result = await prepareLocal(p, {
    en: opts.en,
    verify: opts.verify,
    imported,
    startup,
    progress: opts.en && !opts.json ? console.error : undefined,
  })
  return show(result, opts, summaryText)
}

async function bind(opts) {
  const to = channelList(opts.to)
  if (opts.setup || opts.discover) {
    const flags = opts.setup ? ['json', 'setup', 'to'] : ['json', 'discover', 'to', 'root']
    assert(
      Object.keys(opts).every((k) => flags.includes(k)),
      '请单独使用 connect --setup 或 --discover',
    )
    if (opts.setup)
      return (await import('./official-tools.mjs')).setupTools(to?.split(',') ?? ['wechat', 'bilibili'])
    const { discoverTargets, targetText } = await import('./targets.mjs')
    const p = easyProject(opts, { initState: false })
    return show(await discoverTargets(p, !!to && p.targets.length === 1), opts, targetText)
  }
  const { connect, connectText } = await import('./easy-connect.mjs')
  return show(await connect(easyProject(opts), { ...opts, to }), opts, connectText)
}

export async function dispatch(cmd, args, opts) {
  const [x, y, z] = args
  if (['check', 'publish'].includes(cmd) && !opts.execute && !hasProject(opts.root || '.'))
    throw Object.assign(Error(opts.en
      ? 'Missing lightfold.json. Pass --root with the root returned by the first build, or start with --example --en.'
      : '未找到 lightfold.json，请将 --root 指向首次构建返回的 root 目录，或先用 --example 试用。'),
    { code: 'INVALID_PROJECT', fields: ['root'] })
  if (cmd === 'init' || (cmd === 'check' && opts.verify)) return prepare(x, opts, cmd === 'init')
  if (cmd === 'connect') return bind(opts)
  if (cmd === 'access' && !hasProject(opts.root || '.'))
    throw Object.assign(
      Error(
        'access 需要含 lightfold.json 的 Lightfold 工程。原生项目请用 lightfold schema --json 查找平台方法。',
      ),
      { code: 'INVALID_PROJECT' },
    )
  if (opts.to) opts.to = planList(opts.to)
  if (cmd === 'data' && x === 'endpoint') {
    assert(
      opts.to && y && Object.keys(opts).every((k) => ['root', 'to', 'json', 'replace'].includes(k)),
      '请用 data endpoint URL|off --to 渠道',
    )
    return (await import('./endpoint.mjs')).setEndpoint(
      project(path.resolve(opts.root || '.'), opts.to, { initState: false }),
      { endpoint: y, replace: opts.replace },
    )
  }
  if (cmd === 'data') return (await import('./data.mjs')).dataCommand(args, opts)
  if (cmd === 'dashboard') return (await import('./dashboard.mjs')).dashboardCommand(opts)
  if (cmd === 'ads') return (await import('./ads.mjs')).ads(x, opts)
  if (cmd === 'publish' && opts.official) {
    assert(!opts.execute && !opts['dry-run'], '官方预检不可与上传或预演混用')
    const { preflight, preflightText } = await import('./preflight.mjs')
    const p = easyProject(opts)
    assert(!opts.ide || p.targets.includes('toutiao'), '--ide 仅支持抖音小游戏')
    return show(await preflight(p, { ide: !!opts.ide }), opts, preflightText)
  }
  if (cmd === 'check')
    assert(
      !opts.startup && (!opts.journey || opts.ide) && (!opts.ide || opts.official),
      '请使用 check --verify 或 check --official [--ide]',
    )
  const device = cmd === 'preview' || cmd === 'debug'
  if (device || opts.ide || cmd.startsWith('dy-') || opts['reward-test'])
    assert(opts.to === 'toutiao', '请明确指定 --to toutiao')
  if (device)
    assert(
      opts.ide && (!opts.file || (!opts.execute && !opts.diagnostic)),
      '真机操作需 --ide，日志读取不能与执行混用',
    )
  if (opts['reward-test'])
    assert(!opts['show-in-ide'] && (cmd === 'preview' || opts.journey), '诊断副本需独立预览或本机输入路线')
  if (cmd === 'publish' && opts.execute)
    assert(!opts['dry-run'] && opts.to, '上传须显式指定 --to，不可与 --dry-run 混用')
  const root = path.resolve(opts.root || '.')
  const p = project(root, opts.to)
  const single = (c) => assert(c && p.all.includes(c), '请指定已启用的渠道')
  if (cmd === 'attach') {
    single(x)
    assert(y, '请指定工程目录')
    return (await import('./portable.mjs')).attach(p, x, y)
  }
  if (cmd === 'enable') {
    const list = x?.split(',') || []
    assert(
      !y && list.length && list.every((k) => Object.hasOwn(defaults, k)),
      '请用英文逗号列出渠道，运行 channels 查看',
    )
    const enabled = [],
      skipped = []
    for (const c of list) {
      if (p.cfg.channels[c]) {
        skipped.push(c)
        continue
      }
      const app = structuredClone(defaults[c])
      if (c === 'bilibili') app.slug = p.cfg.id
      if (c === 'quickgame')
        app.packageName = 'com.example.' + p.cfg.id.replace(/[^a-z0-9]/g, '') + '.minigame'
      p.cfg.channels[c] = app
      enabled.push(c)
    }
    const { atomic } = await import('./core.mjs')
    if (enabled.length) atomic(configFile(root), JSON.stringify(p.cfg, null, 2) + '\n')
    return { enabled, skipped }
  }

  if (cmd === 'dy-placements') return (await import('./dy-placement.mjs')).douyinPlacements(p)
  const db = open(p)
  try {
    if (cmd === 'access') return await (await import('./access.mjs')).access(p, db, opts)
    if (cmd === 'reviews') {
      assert(
        ['show', 'sync', 'import'].includes(x) && (!y || x === 'import'),
        '请用 reviews show|sync|import',
      )
      return await (await import('./reviews.mjs')).reviews(p, db, x, y, opts)
    }
    if (cmd === 'convert') {
      const { exportMini, miniHosts } = await import('./convert.mjs')
      if (!opts.to) p.targets = p.targets.filter((c) => miniHosts.includes(c))
      assert(
        p.targets.length &&
          p.targets.every((c) => miniHosts.includes(c) && !p.cfg.channels[c].project) &&
          !p.cfg.canvas &&
          !p.cfg.canvasRoot,
        '请选择原始 H5 转换目标 wechat、toutiao',
      )
      return exportMini(p, db, opts.out, (await import('./build.mjs')).compile)
    }
    if (cmd === 'dy-events') return await (await import('./dy-events.mjs')).dyEvents(p, db, opts)
    if (cmd === 'settle') {
      const { settle, visibleSettlement } = await import('./settle.mjs')
      const result = settle(p, db, x, y, opts)
      return x === 'show' ? visibleSettlement(result) : result
    }
    if (cmd === 'income-proof') return (await import('./income-proof.mjs')).incomeProof(p, db, opts)
    if (cmd === 'audit-income')
      return await (await import('./reconcile.mjs')).reconcile(p, db, { ...opts, file: x })
    if (cmd === 'play-mini') {
      if (opts['reward-test'])
        return await (await import('./dy-events.mjs')).playRewardTest(p, db, opts.journey, opts.record)
      return await (await import('./play-mini.mjs')).playMini(p, db, opts.journey, opts.record)
    }
    if (cmd === 'smoke') return await (await import('./smoke.mjs')).smoke(p, db, opts.journey)
    if (device) {
      let result
      if (opts.file) {
        const { collectDeviceReport } = await import('./device-evidence.mjs')
        result = await collectDeviceReport(p, db, opts.file)
      } else {
        const { previewIde, prepareDebug } = await import('./dy-develop.mjs')
        result =
          cmd === 'preview'
            ? await previewIde(p, db, opts.execute === true, {
                showInIde: opts['show-in-ide'] === true,
                rewardTest: opts['reward-test'] === true,
              })
            : await prepareDebug(p, db, opts.execute === true, { diagnostic: opts.diagnostic === true })
      }
      if (!result.ok) process.exitCode = 2
      return result
    }
    if (cmd === 'doctor') {
      const rows = await (await import('./diagnose.mjs')).doctor(p, db, opts.online)
      if (
        rows.some(
          (r) =>
            r.build === 'failed' ||
            (opts.strict &&
              (r.issues.length || (r.monetization.requested && r.monetization.eligibility === '未核验'))),
        )
      )
        process.exitCode = 2
      return rows
    }
    if (['build', 'publish', 'check'].includes(cmd)) {
      assert(!opts.execute || !opts.official, '真实上传请去掉 --official。预检使用 check --official')
      assert(!x, '额外参数无效，渠道请用 --to')
      if (opts.execute && p.cfg.exclusiveWeb) {
        const conflicts = p.targets.filter((c) => channels[c].format === 'h5' && c !== p.cfg.exclusiveWeb)
        assert(!conflicts.length, 'Web 独家配置与所选渠道冲突 ' + conflicts.join(','))
      }
      const out = opts.out && path.resolve(root, opts.out)
      if (out) {
        const { local } = await import('./core.mjs')
        local(root, opts.out)
        const inputs = [
          p.src,
          p.state,
          ...[p.cfg.canvasRoot, ...p.all.map((c) => p.cfg.channels[c].project)]
            .filter(Boolean)
            .map((s) => local(root, s)),
        ]
        assert(
          !fs.existsSync(out) && !inputs.some((dir) => dir === out || out.startsWith(dir + path.sep)),
          '请使用项目内未占用的输出目录，放在游戏资源与状态目录外，如 --out release-' + Date.now(),
        )
      }
      const result = await batch(p, db, cmd, opts)
      if (cmd === 'publish' && result.mode === 'plan' && !opts.json)
        result.gameName = p.cfg.name.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
      if (cmd === 'check' && opts.ide) {
        const row = result.results[0]
        if (row?.journeyVerified && row?.status === 'checked' && row.runtimeContext?.dyEvents)
          (await import('./dy-events.mjs')).saveCheck(p, db, 'ide', row.sha256, row.runtimeContext.dyEvents)
      }
      if (out && result.counts.built) {
        fs.mkdirSync(path.dirname(out), { recursive: true })
        fs.mkdirSync(out)
        const items = result.results.map((r) => {
          if (!r.path) return { channel: r.channel, error: r.error }
          const file = path.basename(r.path)
          fs.copyFileSync(path.join(root, r.path), path.join(out, file), fs.constants.COPYFILE_EXCL)
          const c = channels[r.channel]
          return {
            channel: r.channel,
            file,
            bytes: r.bytes,
            sha256: r.sha256,
            ads: r.ads,
            kind: r.kind,
            opsRev: r.opsRev,
            warnings: r.warnings,
            url: c.url,
          }
        })
        fs.writeFileSync(
          path.join(out, 'manifest.json'),
          JSON.stringify(
            { id: p.cfg.id, name: p.cfg.name, version: p.cfg.version, uploaded: false, items },
            null,
            2,
          ) + '\n',
        )
        result.output = out
      }
      if (!result.ok) process.exitCode = 2
      return result
    }
    if (cmd === 'history') return history(db).filter((r) => p.targets.includes(r.channel))
    if (cmd === 'reconcile') {
      single(x)
      return reconcile(db, x, y, z)
    }

    throw Error('Unsupported command')
  } finally {
    db.close()
  }
}
