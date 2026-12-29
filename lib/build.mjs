import { installWebIncentive } from './ads-web.mjs'
import { rewardIssue } from './ads-proof.mjs'
import { lowerDouyin } from './dy-syntax.mjs'
import { autoBuild, miniHosts } from './convert.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { archive, assert, atomic, channels, collectFiles, hash, home, local, read } from './core.mjs'
import { checkReferences, rewardCall, gameSource } from './references.mjs'
import { normalize } from './portable.mjs'
import { slimToy } from './import.mjs'
import { quickFiles } from './quick.mjs'
import { current, calendar } from './store.mjs'

const runtime = (file) => read(path.join(home, 'runtime', file + '.js'))
export function sdk(p, c, ops, preview = false, campaigns = []) {
  const config = p.cfg.channels[c],
    mini = channels[c].format === 'mini',
    restricted = channels[c].ad === '禁用'
  const endpoint = preview
    ? '/preview'
    : !['taptap', 'web', 'wechat', 'toutiao'].includes(c)
      ? null
      : config.endpoint
  if (endpoint && !preview) {
    const url = new URL(endpoint)
    assert(
      url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        !endpoint.endsWith('/'),
      '采集地址需为无凭据的 HTTPS URL，末尾请去除斜杠',
    )
  }
  const unit = mini && !preview ? config.adUnitId : undefined
  if (unit) assert(/^[a-zA-Z0-9_-]{3,128}$/.test(unit), '激励视频广告位格式错误')
  if (c === 'quickgame')
    assert(
      Object.entries(config.adUnits || {}).every(
        ([k, v]) =>
          ['oppo', 'vivo', 'mi', 'honor'].includes(k) &&
          typeof v === 'string' &&
          /^[a-zA-Z0-9_-]{1,100}$/.test(v),
      ),
      '请按联盟厂商填写各自广告位字符串',
    )
  const setup = {
    campaigns,
    lobby: !!(p.cfg.lobby && ['web', 'taptap', 'game4399', 'leyuan'].includes(c)),
    game: p.cfg.id,
    channel: c,
    version: p.cfg.version,
    mini: mini && !preview,
    orientation: p.cfg.orientation,
    units: c === 'quickgame' ? config.adUnits : undefined,
    ops: { announcement: ops.announcement, multiplier: ops.multiplier, ads: !restricted && ops.ads },
    endpoint: endpoint || undefined,
    unit,
    simulate: preview && !restricted,
  }
  let ads = restricted || (!preview && !ops.ads) ? '' : runtime('ads')
  if (!preview && (['crazygames', 'poki'].includes(c) || (ops.ads && ['leyuan', 'game4399'].includes(c))))
    ads = runtime('portal')
  if (c === 'quickgame' && !preview && ops.ads)
    ads =
      "const vendor=String(host.getProvider?.()||'').toLowerCase(); c.unit=c.units?.[(['xiaomi','redmi','blackshark'].includes(vendor)?'mi':vendor)];\n" +
      ads
  if (preview)
    ads = ads.replace(
      '/* SIMULATE */',
      "show();finish(confirm('本地模拟广告 · 确定代表完播，取消代表跳过')?'reward':'skip');return;",
    )
  const host =
    preview || restricted
      ? 'null'
      : mini
        ? channels[c].host
        : c === 'taptap' && ops.ads
          ? "typeof tap==='undefined'?null:tap"
          : 'null'
  return (
    runtime('port')
      .replace('/* NETWORK */', endpoint ? runtime('network') : '')
      .replace(
        '/* DY_ANALYTICS */',
        !preview && c === 'toutiao' && config.analytics === true && unit !== 'local-test'
          ? runtime('dy-analytics')
          : '',
      )
      .replace('/* REWARDED */', ads) +
    '\nconst port = createPort(' +
    JSON.stringify(setup) +
    ',' +
    host +
    ');\n'
  )
}
function html(files, code, external) {
  let page = files.get('index.html')?.toString()
  assert(page, '发布目录缺少 index.html')
  assert(!files.has('h5port.js') && !/src\s*=\s*["'](?:\.\/)?h5port\.js/i.test(page), 'h5port.js 为保留名称')
  assert(
    !/<base\b/i.test(page) && !/(?:src|href)\s*=\s*["']\/(?!\/)/i.test(page),
    '请改用相对资源路径，移除 base 和以 / 开头的本地引用',
  )
  let script = '<script src="./h5port.js"></script>'
  if (external) script = '<script src="' + external + '"></script>' + script
  if (/<head\b[^>]*>/i.test(page)) page = page.replace(/<head\b[^>]*>/i, '$&' + script)
  else if (/<script\b/i.test(page)) page = page.replace(/<script\b/i, script + '$&')
  else page = script + page
  files.set('index.html', page)
  files.set('h5port.js', '(function(){\n' + code + '\nwindow.H5Port=port;\n})();')
}

function fitWeb(files, source, transforms) {
  // Only scale fixed frames for engines that convert client coordinates
  // through the displayed bounds. Raw clientX/offsetX games must stay intact.
  if (/\bmapPositionToPoint\b/.test(source) && /\bgetBoundingClientRect\b/.test(source)) {
    files.set('h5port.js', files.get('h5port.js') + '\n;' + runtime('web-fit'))
    transforms.push({ file: 'h5port.js', action: 'fit-fixed-frame' })
    return
  }

  // A centered FIT scene already uses the largest uncropped area. In a
  // bare host inherit the scene color and remove the browser's 8px margin
  // before the engine measures its parent. Skip custom page layouts.
  const page = files.get('index.html')
  if (!/<body\s*>\s*<div\b[^>]*>\s*<\/div>\s*<\/body>/i.test(page) || !/<head\b/i.test(page)) return
  if (/<style\b|<link\b[^>]*stylesheet|<div\b[^>]*\sstyle\s*=/i.test(page)) return
  const scale = /\bscale\s*:\s*\{[^{}]{0,256}\.Scale\.FIT\b[^{}]{0,256}\}/.exec(source)
  if (!scale || !/\.Scale\.CENTER_BOTH\b/.test(scale[0])) return
  const prefix = source.slice(Math.max(0, scale.index - 512), scale.index)
  const scene = prefix.slice(prefix.lastIndexOf('{') + 1)
  if (scene.includes('}')) return
  const color = /\bbackgroundColor\s*:\s*['"`](#[\da-f]{6})['"`]\s*,/i.exec(scene)?.[1]
  const w = /\bwidth\s*:\s*([1-9]\d{1,4})\s*,/.exec(scene)?.[1]
  const h = /\bheight\s*:\s*([1-9]\d{1,4})\s*,/.exec(scene)?.[1]
  if (!color || !w || !h) return
  // On rotation the inline size can lag one resize behind. Constrain the
  // intrinsic aspect ratio on smaller screens, leave upscaling to the engine.
  const style = `<style>:where(body){margin:0;background-color:${color}}
@media(max-width:${w}px),(max-height:${h}px){
  body>div:only-child>canvas:only-child{display:block;width:auto!important;height:auto!important;max-width:100%;max-height:100%}
}</style>`
  files.set('index.html', page.replace(/<head\b[^>]*>/i, '$&' + style))
  transforms.push({ file: 'index.html', action: 'fit-scene-background', color })
}

export function compile(p, db, c, { preview = false, keepOriginal = false } = {}) {
  const isWeb = channels[c].format === 'h5'
  const prebuilt = (!preview || isWeb) && p.cfg.channels[c].project
  const src = prebuilt
    ? local(p.root, prebuilt)
    : !preview && !isWeb && p.cfg.canvasRoot
      ? local(p.root, p.cfg.canvasRoot)
      : p.src
  assert(!src.startsWith(path.join(p.root, '.h5port')), '不能把发行状态放入包中')
  const files = collectFiles(src),
    ops = current(db, c)
  // Check local delivery packages too, even when a game supplies its own SDK
  // callback. A mini rehearsal uses a reserved, non-uploadable test unit.
  const testUnit = !isWeb && p.cfg.channels[c].adUnitId === 'local-test'
  if (!preview && ops.ads && !testUnit) {
    const issue = rewardIssue(p, db, c)
    assert(!issue, issue)
  }
  const basic = c === 'crazygames' && !preview && p.cfg.channels[c].launch !== 'full'
  const api = sdk(p, c, basic ? { ...ops, ads: false } : ops, preview, calendar(db, c))
  const lobby = !!(p.cfg.lobby && ['taptap', 'web', 'leyuan', 'game4399'].includes(c))
  const warnings = []
  const transforms = isWeb && p.cfg.portable ? normalize(files, c, warnings, p.cfg.assetRoots) : []
  let conversion
  const signals = {}
  function inspect(code) {
    signals.rewarded = rewardCall(code)
    signals.start = /game_start|h5port:start/.test(code)
    signals.finish = /game_finish|h5port:finish/.test(code)
    signals.ops = /\.ops\b/.test(code)
  }
  if (preview || channels[c].format === 'h5') {
    const source = gameSource(files)
    inspect(source)
    if (lobby) {
      signals.ops = true
      signals.rewarded = channels[c].ad !== '禁用'
    }
    if (p.cfg.bindings?.startClick) signals.start = true
    if (p.cfg.bindings?.finishVisible) signals.finish = true
    if (!preview && c !== 'bilibili' && (!signals.start || !signals.finish))
      warnings.push('未检测到完整玩法埋点，SDK 注入后请绑定开局、结束和公告展示')
    const webReward =
      c === 'taptap' && !preview && ops.ads && !lobby && !prebuilt && p.cfg.incentive && p.cfg.earnStamp
    if (!preview && ops.ads && !signals.rewarded && !webReward)
      warnings.push('未发现主动激励调用。游戏内需绑定点击、暂停和完播发奖')
    let external
    if (!preview && c === 'leyuan' && ops.ads) external = 'https://cdn.233xyx.com/h5ad/metah5ad_v1.min.js'
    if (!preview && c === 'poki') external = 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js'
    if (basic) warnings.push('Basic Launch，游戏内激励已禁用。获准 Full Launch 后设置 launch 为 full')
    if (!preview && c === 'crazygames') external = 'https://sdk.crazygames.com/crazygames-sdk-v3.js'
    html(files, api, external)
    if (webReward) {
      assert(
        installWebIncentive(files, p.cfg.incentive, p.cfg.earnStamp),
        '网页奖励尚未独立验证或游戏内容已变化，请复验',
      )
      signals.rewarded = true
      signals.ops = true
      transforms.push({ action: 'web-incentive', intent: p.cfg.incentive.intent })
    }
    if (isWeb && !prebuilt && p.cfg.fitViewport === true) fitWeb(files, source, transforms)
    if (c === 'poki' && !preview) warnings.push('核对 Web 独家协议、SDK 必选项和英语素材，禁止第三方追踪')
    if (c === 'leyuan' && !preview && /\.roundRect\s*\(/.test(source))
      warnings.push('代码调用 roundRect，请验证旧版 WebView 与 Safari 的降级绘制')
    if (c === 'game4399' && !preview) {
      const allowed =
        'htm html js css jpg jpeg gif png mp3 ogg m4a xml csv dat data atf json plist wav thm fnt exportjson ttf tmx exml datagz jsgz memgz unityweb scml scon ani atlas lani lh lmat lm sk ls lav wasm pck fui ltc prefab part ltcb lamat txt dbbin scene gz mp4 bundle webp webm'.split(
          ' ',
        )
      for (const name of files.keys())
        assert(
          /^[\w()/.-]+$/.test(name) && allowed.includes(name.split('.').pop().toLowerCase()),
          '4399 文件名或后缀不符 ' + name,
        )
      warnings.push('请在 800×600 以内检查自适应并验证两端手机')
      if (ops.ads) {
        assert(/<body\b[^>]*>/i.test(files.get('index.html')), '4399 激励视频需有 body 元素')
        files.set(
          'index.html',
          files
            .get('index.html')
            .replace(
              /<body\b[^>]*>/i,
              '$&<script src="https://h.api.4399.com/h5mini-2.0/h5api-interface.php"></script>',
            ),
        )
      }
    }
    if (c === 'bilibili') {
      const identity = p.cfg.channels[c]
      assert(
        identity.toyId
          ? /^[1-9]\d{0,22}$/.test(identity.toyId)
          : /^[A-Za-z0-9_-]{1,64}$/.test(identity.slug || ''),
        '填写有效的 toyId 或 1~64 位英数、下划线和连字符 slug',
      )
      slimToy(files, warnings)
    }
    if (p.cfg.portable || p.cfg.bindings) {
      const config = p.cfg.bindings || {}
      for (const k of Object.keys(config))
        assert(
          ['startClick', 'finishVisible'].includes(k) &&
            typeof config[k] === 'string' &&
            config[k].length <= 256,
          '事件绑定应为 CSS 选择器 startClick、finishVisible',
        )
      files.set(
        'h5port.js',
        files.get('h5port.js') +
          '\n;' +
          runtime('bind').replace('/* SELECTORS */null', () => JSON.stringify(config)),
      )
    }
    if (lobby) {
      assert(!files.has('hp-play.html') && !files.has('hp-lounge.js'), '入口大厅文件名冲突')
      const game = files.get('index.html')
      files.set('hp-play.html', game)
      let entry = read(path.join(home, 'runtime/lounge.html'))
      let scripts = '<script src="./h5port.js"></script>'
      if (external) scripts = '<script src="' + external + '"></script>' + scripts
      if (c === 'game4399' && ops.ads && !preview)
        scripts += '<script src="https://h.api.4399.com/h5mini-2.0/h5api-interface.php"></script>'
      files.set(
        'index.html',
        entry.replace('<script src="./hp-lounge.js">', scripts + '<script src="./hp-lounge.js">'),
      )
      files.set(
        'hp-lounge.js',
        runtime('lounge').replace('/* CONFIG */null', () =>
          JSON.stringify({ name: p.cfg.name, game: p.cfg.id, preview }),
        ),
      )
      warnings.push(
        '启用独立入口页。徽章仅限本机，须核对平台奖励与广告位置要求；进入游戏与实际开局分开统计。',
      )
    }
    if (c === 'bilibili' && p.cfg.officialPlan && !preview && !lobby) {
      // Content-address only the injected bridge. Leave game-owned files alone.
      const bridge = files.get('h5port.js')
      const file = 'h5port.' + hash(bridge).slice(0, 16) + '.js'
      assert(!files.has(file), 'B 站 SDK 文件名冲突')
      const entry = files.get('index.html').toString()
      const script = '<script src="./h5port.js"></script>'
      assert(entry.includes(script), '未找到 B 站 SDK 加载入口')
      files.set('index.html', entry.replace(script, '<script src="./' + file + '"></script>'))
      files.set(file, bridge)
      files.delete('h5port.js')
      transforms.push({ action: 'hash-bridge', file })
    }
    checkReferences(files)
    if (c === 'bilibili' && !preview) {
      for (const [file, data] of files) {
        if (!/\.(html|js|mjs|css)$/i.test(file)) continue
        const code = data.toString()
        assert(
          !/googlesyndication|adsbygoogle|createRewardedVideoAd|googletagmanager|google-analytics/i.test(
            code,
          ),
          'Toy 不接受外部广告或分析 SDK ' + file,
        )
        if (/https?:\/\/(?!www\.w3\.org\/)|\bfetch\s*\(|XMLHttpRequest/i.test(code))
          warnings.push('需核验外部请求权限 ' + file)
      }
    }
  } else if (!prebuilt && !p.cfg.canvas && !p.cfg.canvasRoot && p.cfg.portable && miniHosts.includes(c)) {
    // Without an enabled placement keep the original gameplay script free of reward hooks.
    const managed = p.cfg.adSafety && p.cfg.earnStamp && p.cfg.incentive
    const game =
      managed && !ops.ads ? { ...p, cfg: { ...p.cfg, incentive: undefined, earnStamp: undefined } } : p
    const { source, ...converted } = autoBuild(game, c, files, api, warnings, transforms)
    conversion = converted
    inspect(source)
    if (c === 'toutiao' && p.cfg.channels[c].analytics === true)
      signals.analytics = ['hp_gameplay', 'hp_rewarded']
    if (p.cfg.bindings?.startClick) signals.start = true
    if (p.cfg.bindings?.finishVisible) signals.finish = true
    if (p.cfg.lobby) {
      signals.ops = true
      signals.rewarded = true
    }
    if (game.cfg.incentive) {
      signals.rewarded = true
      signals.ops = true
    }
    if (ops.ads && !p.cfg.channels[c].adUnitId) warnings.push('无正式广告位，隐藏激励入口')
  } else if (prebuilt) {
    assert(channels[c].format === 'mini' && c !== 'quickgame', '该渠道不支持独立宿主工程')
    assert(
      ['game.js', 'game.json', 'project.config.json'].every((n) => files.has(n)),
      '宿主工程需在根目录提供 game.js、game.json 和 project.config.json',
    )
    inspect(
      [...files]
        .filter(([file]) => /\.m?js$/i.test(file))
        .map(([, b]) => b.toString())
        .join('\n'),
    )
    const config = JSON.parse(files.get('project.config.json').toString())
    const app = p.cfg.channels[c]
    if (app.appId) {
      const supplied = [config.qqappid, config.appid, config.appId].filter(
        (id) => id && id !== 'touristappid',
      )
      assert(
        supplied.every((id) => id === app.appId),
        '宿主工程与配置的 AppID 不一致',
      )
      if (!supplied.length) {
        if (c === 'qq') config.qqappid = app.appId
        if ('appId' in config) config.appId = app.appId
        config.appid = app.appId
        files.set('project.config.json', JSON.stringify(config))
      }
    } else warnings.push('未配置 AppID，仅供本地开发')
    if (c === 'toutiao')
      assert(
        config.ttProjectType === 'microgame',
        '抖音小游戏的 project.config.json 需要 ttProjectType 为 microgame',
      )
    assert(!files.has('h5port.js'), '请移除宿主工程中已有的 h5port.js')
    files.set('h5port.js', api + '\nmodule.exports=port;\n')
    if (!files.get('game.js').toString().includes('h5port'))
      warnings.push("已生成桥接文件。请在游戏入口调用 require('./h5port.js') 并接入玩法。")
  } else {
    const name = p.cfg.canvas
    assert(
      name && files.has(name),
      '需要 Canvas 适配，请提供 canvas 配置和可移植的 startGame(canvas,port,env) 入口。普通 DOM 网页无法直接交给该宿主' +
        (!['douyin', 'quickgame'].includes(c)
          ? '。已有引擎产物时，设置 channels.' +
            c +
            '.project 指向含 game.js、game.json、project.config.json 的目录'
          : ''),
    )
    const game = files.get(name).toString()
    assert(
      /function\s+startGame\s*\(/.test(game) &&
        !/(\b(document|window|localStorage|fetch|XMLHttpRequest|eval)\b|https?:\/\/|\bimport\b|\brequire\s*\()/.test(
          game,
        ),
      'Canvas 入口应为自包含 startGame 函数，移除 DOM、远程加载和模块依赖',
    )
    inspect(game)
    files.clear()
    const app = p.cfg.channels[c]
    if (c !== 'douyin') {
      const host = channels[c].host
      const screen =
        c === 'quickgame'
          ? "(typeof window!=='undefined'&&(window.mainCanvas||window.canvas||window.__canvas))"
          : 'null'
      const code =
        api +
        game +
        '\n' +
        runtime('host') +
        '\nport.ready.then(()=>mountMini(startGame,port,' +
        host +
        ',' +
        screen +
        '));\n'
      if (c === 'quickgame') {
        for (const [name, body] of quickFiles(app, p.cfg, code, p.root)) files.set(name, body)
        if (!app.icon) warnings.push('使用调试图标，正式版需替换')
        if (ops.ads && !Object.keys(app.adUnits || {}).length) warnings.push('未配置厂商广告位，激励入口隐藏')
        warnings.push('联盟工程，运行 check --official 生成调试 RPK')
      } else {
        files.set('game.js', code)
        files.set('game.json', JSON.stringify({ deviceOrientation: p.cfg.orientation, showStatusBar: false }))
        const kind =
          c === 'qq'
            ? { qqappid: app.appId || '', compileType: 'game' }
            : c === 'toutiao'
              ? { ttProjectType: 'microgame' }
              : { compileType: 'game' }
        files.set(
          'project.config.json',
          JSON.stringify({
            appid: app.appId || 'touristappid',
            ...kind,
            projectname: p.cfg.id,
            setting: { es6: true, minified: true },
          }),
        )
        if (!app.appId) warnings.push('未配置 AppID，仅供本地开发')
        if (ops.ads && !app.adUnitId) warnings.push('未配置广告位，激励入口隐藏')
      }
    } else {
      assert(p.cfg.orientation === 'portrait', '首版抖音小站仅适配竖屏、独立点按的纯推荐流内容')
      files.set(
        'openplay.json',
        JSON.stringify({
          orientation: 'portrait',
          feedOrientation: 'portrait',
          customDetailEntryButton: true,
        }),
      )
      files.set(
        'main.js',
        api +
          game +
          '\n' +
          runtime('douyin') +
          "\nmountFeed(startGame,port,document.getElementById('game'));",
      )
      files.set(
        'index.html',
        '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="openplay-orientation" content="portrait"><style>body{margin:0;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style><script src="douyin-interact-bridge-sdk.js"></script></head><body><canvas id="game"></canvas><script type="module" src="main.js"></script></body></html>',
      )
      warnings.push('待官方模板补齐 SDK、转换与自检。此 ZIP 仅是输入工程')
    }
  }
  const original = keepOriginal ? new Map(files) : undefined
  if (c === 'toutiao' && conversion && !prebuilt && p.cfg.channels[c].appId) {
    const changed = lowerDouyin(files)
    if (changed.length) transforms.push({ action: 'douyin-upload-syntax', target: 'es2016', files: changed })
  }
  const zip = archive(files, c === 'taptap' ? 'game/' : '')
  if (c === 'bilibili' || c === 'douyin')
    assert(zip.length <= 50 * 1024 ** 2, '工程大于 50 MiB，请按平台额度检查')
  const sha256 = hash(zip)
  return {
    files,
    ...(keepOriginal ? { original } : {}),
    zip,
    info: {
      channel: c,
      version: p.cfg.version,
      kind: c === 'douyin' ? 'feed-input' : c === 'quickgame' ? 'rpk-input' : channels[c].format,
      sha256,
      bytes: zip.length,
      opsRev: ops.rev,
      signals,
      transforms,
      conversion,
      lobby: conversion?.lobby ?? lobby,
      ads: basic ? false : ops.ads,
      requestedAds: ops.ads,
      warnings,
    },
  }
}
export function build(p, db, c) {
  const a = compile(p, db, c)
  const dir = local(p.root, path.relative(p.root, path.join(p.state, 'builds', c, a.info.sha256)))
  const file = path.join(dir, c + (c === 'douyin' ? '-input' : '') + '.zip')
  atomic(file, a.zip)
  a.info.path = path.relative(p.root, file)
  atomic(path.join(dir, 'manifest.json'), JSON.stringify(a.info, null, 2))
  return { ...a, dir, file }
}
// Stage exactly the in-memory build, never stale files or modified ZIPs.
export function stage(p, a) {
  const dir = fs.mkdtempSync(path.join(p.state, 'stage-'))
  for (const [name, body] of a.files) atomic(path.join(dir, 'game', name), body)
  atomic(path.join(dir, 'package.zip'), a.zip)
  return dir
}
