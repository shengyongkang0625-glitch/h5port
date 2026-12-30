import { setting } from './compat.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { PNG } from 'pngjs'
import { atomic, assert, collectFiles, hash, local } from './core.mjs'
import { parseIdeJourney, runIdeJourney } from './ide-journey.mjs'

// This command runs game code in an authenticated developer tool. It is never
// reached by a normal --official check, a background job, or a publish request.
const allowed = new Set([
  'check-ide-status',
  'get-user-appids',
  'get-project-windows-info',
  'open-project-window',
  'simulator-compile',
  'miniapp-image-screenshot',
  'miniapp-get-console-messages',
  'miniapp-get-simulator-network',
  'miniapp-execute-js',
  'miniapp-tap',
])
const readRuntime =
  'JSON.stringify([typeof tt.createCanvas,tt.getSystemInfoSync().windowWidth,tt.getSystemInfoSync().windowHeight])'
// The official CLI writes non-blocking preflight warnings before the receipt on stdout.
export function parseIdeOutput(cmd, stdout) {
  if (['upload', 'create-preview-qrcode', 'preview'].includes(cmd)) {
    const lines = stdout.trim().split(/\r?\n/)
    let i = 0
    while (i < lines.length && /^warning:\s/.test(lines[i])) i++
    try {
      const receipt = JSON.parse(lines.slice(i).join('\n'))
      if (i) receipt.warningCount = i
      return receipt
    } catch {
      throw Error('抖音返回内容不完整')
    }
  }
  return JSON.parse(stdout)
}
export function nativeRunner(p) {
  const tool =
    setting('DOUYIN_IDE') ||
    [
      path.join(os.homedir(), '.local', 'bin', 'douyinide'),
      '/Applications/抖音开发者工具.app/Contents/Resources/douyin-ide-skill/douyinide',
    ].find((f) => fs.existsSync(f))
  assert(
    tool && path.isAbsolute(tool) && fs.statSync(tool, { throwIfNoEntry: false })?.isFile(),
    '未找到抖音开发者工具 4.5.7+。请安装后设置 LIGHTFOLD_DOUYIN_IDE 为 douyinide 绝对路径',
  )
  const file = fs.realpathSync(tool)
  assert(!file.startsWith(fs.realpathSync(p.root) + path.sep), '请勿使用游戏工程内的 IDE 脚本')
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' }
  for (const key of [
    'HOME',
    'USER',
    'LANG',
    'LOGNAME',
    'TMPDIR',
    'SystemRoot',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
  ])
    if (process.env[key]) env[key] = process.env[key]
  // Identify the invoking product. Never take the client identity from game configuration.
  const client = setting('IDE_CLIENT') === 'Codex' ? 'Codex' : 'Lightfold'
  return async (cmd, args) => {
    const { stdout } = await promisify(execFile)(file, [cmd, '-c', client, ...args], {
      cwd: os.homedir(),
      env,
      timeout: ['upload', 'create-preview-qrcode', 'preview'].includes(cmd)
        ? 180000
        : cmd === 'open-project-window'
          ? 90000
          : 35000,
      killSignal: 'SIGKILL',
      maxBuffer: 8 * 1024 ** 2,
      windowsHide: true,
    })
    return parseIdeOutput(cmd, stdout)
  }
}

function loadJourney(p, name) {
  if (name === undefined) return
  const file = local(p.root, name)
  const st = fs.lstatSync(file, { throwIfNoEntry: false })
  assert(
    st?.isFile() && st.size <= 65536 && name.endsWith('.json'),
    '需提供项目内的 IDE 路线 JSON，最大 64 KiB',
  )
  let obj
  try {
    obj = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    throw Error('IDE 路线 JSON 无效')
  }
  return parseIdeJourney(obj)
}
export function verifyCopy(dir, a) {
  const disk = collectFiles(dir)
  return (
    disk.size === a.files.size &&
    [...disk].every(([k, b]) => a.files.has(k) && b.equals(Buffer.from(a.files.get(k)))) &&
    hash(fs.readFileSync(a.file)) === a.info.sha256
  )
}
function imageEvidence(raw, target) {
  const st = fs.lstatSync(target, { throwIfNoEntry: false })
  if (!st?.isFile() || st.nlink !== 1 || st.size > 24 * 1024 ** 2 || st.size < 50 || raw.filePath !== target)
    throw Error()
  fs.chmodSync(target, 0o600)
  const buffer = fs.readFileSync(target)
  const { width: w, height: h } = raw.imageSize
  const { clientWidth: width, clientHeight: height } = raw.layoutViewport
  const { x, y } = raw.screenshotScale
  if (
    ![w, h, width, height].every((v) => Number.isInteger(v) && v >= 100 && v <= 8192) ||
    ![x, y].every((v) => Number.isFinite(v) && v > 0 && v <= 8) ||
    w * h > 14000000 ||
    Math.abs(width * x - w) > 2 ||
    Math.abs(height * y - h) > 2 ||
    buffer.readUInt32BE(16) !== w ||
    buffer.readUInt32BE(20) !== h
  )
    throw Error()
  const { data } = PNG.sync.read(buffer)
  const colors = new Map()
  for (let n = 0; n < data.length; n += 16) {
    const rgb = data[n + 3] < 8 ? -1 : (data[n] >> 4) * 256 + (data[n + 1] >> 4) * 16 + (data[n + 2] >> 4)
    colors.set(rgb, (colors.get(rgb) || 0) + 1)
  }
  const frame = {
    file: path.basename(target),
    sha256: hash(buffer),
    imageSize: { width: w, height: h },
    screenshotScale: { x, y },
    layoutViewport: { clientWidth: width, clientHeight: height },
    contentSize: {
      width: Number(raw.contentSize?.width) || width,
      height: Number(raw.contentSize?.height) || height,
    },
  }
  return {
    frame,
    data,
    visible: colors.size >= 4 && Math.max(...colors.values()) < Math.ceil((w * h) / 4) * 0.986,
  }
}
function changes(a, b) {
  if (a.data.length !== b.data.length || a.frame.imageSize.width !== b.frame.imageSize.width) throw Error()
  let n = 0
  for (let i = 0; i < a.data.length; i += 4)
    if (
      Math.abs(a.data[i] - b.data[i]) +
        Math.abs(a.data[i + 1] - b.data[i + 1]) +
        Math.abs(a.data[i + 2] - b.data[i + 2]) >
      75
    )
      n++
  return n
}

export async function checkDouyinIde(p, a, journeyFile, services = {}) {
  const appId = p.cfg.channels.toutiao?.appId
  assert(
    a.info.channel === 'toutiao' && typeof appId === 'string' && /^tt[A-Za-z0-9]{8,40}$/.test(appId),
    '请先绑定真实抖音小游戏 AppID，游客工程不能用于官方 IDE 验证',
  )
  const cfg = JSON.parse(String(a.files.get('project.config.json') || '{}'))
  assert(
    cfg.appid === appId &&
      (cfg.appId === undefined || cfg.appId === appId) &&
      cfg.ttProjectType === 'microgame' &&
      a.files.has('game.js') &&
      a.files.has('game.json'),
    '抖音工程入口、类型或 AppID 不匹配',
  )
  const route = loadJourney(p, journeyFile)
  const invoke = services.invoke || nativeRunner(p),
    sleep = services.sleep || wait
  const parent = local(p.root, path.relative(p.root, path.join(p.state, 'ide')))
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 })
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(parent, 'toutiao-')))
  const directory = path.join(folder, 'game')
  const relative = (file) => path.relative(fs.realpathSync(p.root), file)
  const evidence = path.join(folder, 'result.json')
  const context = {
    projectPath: relative(directory),
    projectType: 'microgame',
    windowConfirmed: false,
    compileAction: 'none',
    frames: [],
  }
  const out = {
    ok: false,
    level: 'ide',
    sdk: 'douyinide',
    compiled: false,
    uploaded: false,
    journeyVerified: false,
    ideEvidence: relative(evidence),
    runtimeContext: context,
  }
  let reason = '未能连接抖音开发者工具，请启动 IDE 并确认本次客户端授权'
  function requireProof(ok, msg) {
    if (!ok) {
      reason = msg
      throw Error()
    }
  }
  const call = async (cmd, args = []) => {
    if (!allowed.has(cmd)) throw Error()
    let obj
    try {
      obj = await invoke(cmd, args)
    } catch (e) {
      if (e?.killed || e?.code === 'ETIMEDOUT') {
        out.code = 'IDE_TIMEOUT'
        out.failedCommand = cmd
        reason = '抖音 IDE 调用 ' + cmd + ' 超时，请查看开发者工具是否在等待客户端授权或项目信任。'
      }
      throw e
    }
    if (!obj || obj.ok === false || (cmd !== 'check-ide-status' && obj.ok !== true)) throw Error()
    return obj
  }
  const tool = (cmd, args = []) => call(cmd, ['--window-id', String(context.windowId), ...args])
  async function windows() {
    const { codeWindows } = await call('get-project-windows-info')
    return codeWindows.filter((w) => {
      const dir = w?.project?.uri?.fsPath
      return typeof dir === 'string' && path.isAbsolute(dir) && path.normalize(dir) === directory
    })
  }
  const bind = (list) => {
    const w = list[0]
    requireProof(
      list.length === 1 &&
        w.project.projectType === 'microgame' &&
        w.project.trusted === true &&
        Number.isSafeInteger(w.id) &&
        w.id > 0 &&
        (!context.windowId || context.windowId === w.id),
      'IDE 项目窗口缺失、重复、未受信任或已发生切换',
    )
    context.windowId = w.id
    context.windowConfirmed = true
  }
  const sample = async () => {
    const logs = (await tool('miniapp-get-console-messages')).result
    const net = (await tool('miniapp-get-simulator-network')).result
    if (!Array.isArray(logs) || !Array.isArray(net)) throw Error()
    const errors = logs.filter(
      (entry) =>
        /^(error|exception|fatal)$/i.test(entry.level) || /^(error|exception|assert)$/i.test(entry.type),
    ).length
    return { messages: logs.length, errors, requests: net.length }
  }
  async function capture(label) {
    const target = path.join(folder, label + '.png')
    const result = imageEvidence(await tool('miniapp-image-screenshot', ['--file-name', target]), target)
    context.frames.push(result.frame)
    return result
  }
  try {
    const status = await call('check-ide-status')
    requireProof(status.ideOnline === true, '抖音开发者工具未连接，请先启动 IDE')
    requireProof(status.loginExpired === false, '开发者工具未登录或已过期，请在抖音 IDE 登录')
    reason = '未能核对 IDE 账号，请确认允许本地客户端读取小游戏列表'
    const account = await call('get-user-appids')
    const matches = account.appids.filter((i) => i.appid === appId)
    requireProof(
      matches.length === 1 && matches[0].projectType === 'microgame' && matches[0].isSandbox === false,
      '当前 IDE 账号未匹配唯一的非沙盒抖音小游戏，请检查 AppID 和权限',
    )
    out.targetVerified = true
    reason = '构建包与待运行工程不一致'
    fs.mkdirSync(directory, { mode: 0o700 })
    for (const [name, bytes] of a.files) atomic(local(directory, name), bytes)
    requireProof(verifyCopy(directory, a), reason)
    reason = 'IDE 无法打开独立工程，请检查登录、客户端授权或项目信任提示'
    let list = await windows()
    const opening = !list.length
    if (opening) {
      await call('open-project-window', ['--path', directory, '--type', 'microgame', '--mode', 'lite'])
      for (let i = 0; i < 12; i++) {
        list = await windows()
        if (list.length) break
        await sleep(500)
      }
    }
    bind(list)
    // Newly opened IDE windows also start an implicit build. Wait for that
    // runtime before requesting the explicit compile, to avoid partial modules.
    if (opening) {
      for (let attempt = 0; attempt < 4; attempt++) {
        await sleep(500)
        try {
          const probe = (await tool('miniapp-execute-js', ['--js', readRuntime])).result
          if (probe?.success === true && JSON.parse(probe.returnValue)[0] === 'function') break
        } catch {}
      }
      bind(await windows())
      requireProof(verifyCopy(directory, a), '首次编译期间工程内容发生变化')
    }
    reason = '抖音 IDE 未能触发模拟器编译'
    await tool('simulator-compile')
    context.compileAction = 'compile'
    reason = '编译已触发，但未取得有效小游戏运行时与非空画面，请查看 IDE 编译日志'
    let first
    for (let i = 0; i < 6; i++) {
      await sleep(i === 0 ? 1700 : 900)
      try {
        const result = (await tool('miniapp-execute-js', ['--js', readRuntime])).result
        if (result?.success !== true) continue
        const [kind, w, h] = JSON.parse(result.returnValue)
        if (kind !== 'function' || !Number.isFinite(w) || !Number.isFinite(h)) continue
        const img = await capture('start-' + i)
        const { clientWidth, clientHeight } = img.frame.layoutViewport
        if (!img.visible || Math.abs(w - clientWidth) > 2 || Math.abs(h - clientHeight) > 2) continue
        first = img
        break
      } catch {
        /* Retries only for startup probes. Never replay a tap or reopen another project. */
      }
    }
    requireProof(first, reason)
    context.runtimeAnchor = first.frame.file
    reason = '无法确认模拟器日志或运行窗口'
    context.evidenceBaseline = await sample()
    requireProof(!context.evidenceBaseline.errors, '模拟器启动出现错误，请在 IDE 查看控制台')
    await windows().then(bind)
    requireProof(verifyCopy(directory, a), '模拟器项目与构建包发生偏差')
    out.compiled = true
    if (route) {
      reason = '无法确认触控结果或模拟器窗口发生变化'
      const analytics=p.cfg.channels.toutiao.analytics===true && a.info.signals?.analytics
      const readEvents=async () => {
        const key='lightfold:dy:events:'+p.cfg.id+':'+p.cfg.version
        const result=(await tool('miniapp-execute-js',['--js','tt.getStorageSync('+JSON.stringify(key)+')'])).result
        const data=JSON.parse(result.returnValue)
        const {counters}=await import('./dy-events.mjs')
        const counts=counters(data.counts)
        requireProof(result.success===true && /^[a-z0-9]+-[a-z0-9]+$/.test(data.session) && counts.game_ready>0,'缺少当前模拟器会话的就绪事件')
        return {session:data.session,counts}
      }
      const before=analytics && await readEvents()
      const { clientWidth: width, clientHeight: height } = first.frame.layoutViewport
      let taps = 0
      const run = async (cmd, args) => {
        if (!['miniapp-tap', 'miniapp-execute-js'].includes(cmd)) throw Error()
        if (cmd === 'miniapp-tap') await windows().then(bind)
        const reply = await tool(cmd, args)
        if (cmd === 'miniapp-tap') {
          const after = await capture('tap-' + ++taps)
          if (
            after.frame.layoutViewport.clientWidth !== width ||
            after.frame.layoutViewport.clientHeight !== height
          )
            throw Error()
        }
        return reply
      }
      out.journey = await runIdeJourney(route, { width, height, run })
      context.lastAction = out.journey.steps.at(-1) || null
      const final = await capture('after')
      context.changedPixels = changes(first, final)
      context.evidenceAfter = await sample()
      context.delta = {
        messages: context.evidenceAfter.messages - context.evidenceBaseline.messages,
        requests: context.evidenceAfter.requests - context.evidenceBaseline.requests,
      }
      await windows().then(bind)
      requireProof(verifyCopy(directory, a), '操作后的工程与原始包不一致')
      requireProof(!context.evidenceAfter.errors, '触控期间出现模拟器控制台错误')
      requireProof(out.journey.ok, out.journey.reason || '触控路线未通过')
      requireProof(
        final.visible && context.changedPixels >= Math.max(100, width * height * 0.001),
        '存档已变化，但无法确认预期画面变化',
      )
      if(analytics) {
        reason='未能读取该版本模拟器的玩法事件，不可据此认定抖音已收数'
        const after=await readEvents()
        requireProof(before.session===after.session && Object.keys(after.counts).every(k=>after.counts[k]>=before.counts[k]),reason)
        context.dyEvents=after.counts
        await windows().then(bind)
      }
      out.journeyVerified = true
    }
    out.ok = true
    out.check = route
      ? '抖音 IDE 编译、画面变化与存档断言通过。未上传。'
      : '抖音 IDE 编译及启动检查通过。未验证具体玩法，未上传。'
  } catch {
    out.error = context.blocker = reason
  }
  atomic(
    evidence,
    JSON.stringify({ ...out, sha256: a.info.sha256, at: new Date().toISOString() }, null, 2) + '\n',
  )
  return out
}
