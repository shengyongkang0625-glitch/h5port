import path from 'node:path'
import { archive, assert, hash, home, read } from './core.mjs'
import { lowerDouyin } from './dy-syntax.mjs'
import { diagnostic } from './field.mjs'
import { readBundle } from './import.mjs'
import { calendar, current } from './store.mjs'

// Included in a temporary QR preview only. The game receives the offline host, never tt.
function rewardTestHost(tt, offline) {
  let gesture = false,
    pending = false
  offline.__H5PortSimulation = true
  for (const key of ['onTouchStart', 'onTouchEnd']) {
    const listen = offline[key]
    if (listen)
      offline[key] = (fn) =>
        listen((event) => {
          gesture = true
          try {
            return fn(event)
          } finally {
            gesture = false
          }
        })
  }
  const available = () => typeof tt.showModal === 'function'
  function play(track) {
    if (pending) return Promise.resolve({ granted: false, reason: 'busy' })
    if (!gesture || !available()) return Promise.resolve({ granted: false, reason: 'disabled' })
    gesture = false
    pending = true
    const attempt = 'simulation-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
    return new Promise((resolve) => {
      let done = false
      const finish = (reason) => {
        if (done) return
        done = true
        clearTimeout(timer)
        pending = false
        track(reason === 'reward' ? 'ad_reward' : reason === 'skip' ? 'ad_skip' : 'ad_error', attempt)
        resolve({ granted: reason === 'reward', reason, attempt })
      }
      const timer = setTimeout(() => finish('timeout'), 120000)
      try {
        track('ad_request', attempt)
        track('ad_show', attempt)
        tt.showModal({
          title: 'Lightfold 模拟',
          content: 'Lightfold 模拟 · 不是真实广告、不产生收入。奖励和存档仅在本次预览中有效。',
          confirmText: '模拟完播',
          cancelText: '跳过',
          showCancel: true,
          success: (r) => finish(r?.confirm === true && !r.cancel ? 'reward' : 'skip'),
          fail: () => finish('error'),
        })
      } catch {
        finish('error')
      }
    })
  }
  return { offline, available, play }
}

function replaceOnce(source, needle, replacement) {
  assert(source.split(needle).length === 2, '运行时已变化，无法安全生成模拟奖励副本')
  return source.replace(needle, () => replacement)
}

export function rewardTestCopy(p, db, source) {
  const channel = 'toutiao'
  // Apply the diagnostic exporter’s original-script checks, local media guard and RAM storage.
  const probe = diagnostic(p, db, channel)
  assert(
    probe.info.sourceSha256 === source.info.sha256 &&
      hash(archive(source.files)) === source.info.sha256 &&
      probe.info.network === false &&
      probe.info.ads === false &&
      hash(probe.zip) === probe.info.sha256,
    '模拟奖励副本与发行包不符',
  )
  const files = readBundle(probe.zip, 'game.js')
  assert(
    files.has('hp-field.js') &&
      !files.has('hp-sidebar.js') &&
      !files.has('hp-reward-test.js') &&
      files.get('hp-game.js').equals(Buffer.from(source.files.get('hp-game.js'))) &&
      JSON.parse(files.get('project.config.json').toString()).appid === p.cfg.channels[channel].appId,
    '模拟奖励副本缺少离线隔离，或游戏内容、AppID 与发行包不符',
  )
  // Retain the hp-field.js release exclusion, without diagnostic instrumentation or log output.
  files.set('hp-runtime.js', source.files.get('hp-runtime.js'))
  files.set('hp-field.js', '(function(console){\n' + files.get('hp-field.js') + '\n})({log:function(){}});')
  files.set(
    'hp-reward-test.js',
    'module.exports=(' + rewardTestHost.toString() + ")(tt,require('./hp-field.js')(tt,{}).offline);",
  )
  files.set(
    'game.js',
    replaceOnce(files.get('game.js').toString(), 'start(tt,port,', "start(require('./hp-reward-test.js').offline,port,"),
  )
  const { announcement, multiplier } = current(db, channel)
  const setup = {
    game: p.cfg.id,
    channel,
    version: p.cfg.version,
    mini: true,
    simulate: true,
    campaigns: calendar(db, channel),
    ops: { announcement, multiplier, ads: true },
  }
  const bridge = replaceOnce(
    read(path.join(home, 'runtime/port.js')),
    '/* REWARDED */',
    "const test = require('./hp-reward-test.js'); canReward = test.available; rewarded = () => test.play(track)",
  )
  files.set('hp-bridge.js', bridge + '\nmodule.exports=createPort(' + JSON.stringify(setup) + ',null);')
  lowerDouyin(files)
  const forbidden =
    /\b(?:reportAnalytics|createRewardedVideoAd|navigateToScene|connectSocket|downloadFile|uploadFile)\b|\.request\s*\(/
  for (const [file, body] of files)
    if (file.endsWith('.js')) assert(!forbidden.test(body.toString()), '模拟奖励副本包含真实广告、上报或联网调用')
  const zip = archive(files)
  return {
    files,
    zip,
    info: {
      channel,
      simulation: true,
      rewardTest: true,
      network: false,
      ads: false,
      sourceSha256: source.info.sha256,
      sha256: hash(zip),
    },
  }
}
