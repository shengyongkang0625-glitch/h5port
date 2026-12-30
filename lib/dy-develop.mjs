import { isMiniPreview, setting } from './compat.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { PNG } from 'pngjs'
import { assert, atomic, hash, json, local, ver } from './core.mjs'
import { build } from './build.mjs'
import { nativeRunner, verifyCopy } from './douyin-ide.mjs'
import { diagnostic } from './field.mjs'
import { rewardTestCopy } from './dy-ad-test.mjs'
import { readBundle } from './import.mjs'

const channel = 'toutiao'
const recheck = '请先对当前发行包运行 check --official --ide --to toutiao'
function validateGame(p, a) {
  const { appId, adUnitId } = p.cfg.channels[channel] || {}
  assert(/^tt[A-Za-z0-9]{8,40}$/.test(appId) && ver(p.cfg.version), '请绑定真实小游戏 AppID 和版本号')
  const f = a.files
  assert(
    a.info.channel === channel &&
      f.has('game.js') &&
      f.has('game.json') &&
      !f.has('app.json') &&
      !isMiniPreview(f) &&
      !a.info.simulation &&
      !a.info.conversion?.rooms &&
      adUnitId !== 'local-test',
    '只支持抖音小游戏发行工程，禁止诊断副本、测试广告和本地房间',
  )
  const cfg = JSON.parse(f.get('project.config.json').toString())
  assert(
    cfg.appid === appId &&
      (cfg.appId === undefined || cfg.appId === appId) &&
      cfg.ttProjectType === 'microgame',
    '小游戏 AppID 或类型与发行工程不符',
  )
  return appId
}

export function verifiedDirectory(p, a) {
  validateGame(p, a)
  const parent = local(p.root, path.relative(p.root, path.join(p.state, 'ide')))
  assert(fs.existsSync(parent), recheck)
  const root = fs.realpathSync(p.root)
  const matches = []
  for (const item of fs.readdirSync(parent, { withFileTypes: true })) {
    if (!item.isDirectory() || !/^toutiao-[a-zA-Z0-9_-]+$/.test(item.name)) continue
    try {
      const folder = fs.realpathSync(path.join(parent, item.name))
      const dir = local(folder, 'game')
      const file = local(folder, 'result.json')
      const stat = fs.lstatSync(file)
      if (!stat.isFile() || stat.size > 2 * 1024 ** 2) continue
      const r = json(file),
        ctx = r.runtimeContext,
        frame = ctx.frames[0]
      if (
        r.ok !== true ||
        r.sdk !== 'douyinide' ||
        r.level !== 'ide' ||
        r.compiled !== true ||
        r.uploaded !== false ||
        r.targetVerified !== true ||
        r.sha256 !== a.info.sha256 ||
        r.ideEvidence !== path.relative(root, file) ||
        ctx.windowConfirmed !== true ||
        ctx.projectType !== 'microgame' ||
        ctx.projectPath !== path.relative(root, dir) ||
        !/^[a-zA-Z0-9_-]+\.png$/.test(frame.file)
      )
        continue
      const png = local(folder, frame.file),
        st = fs.lstatSync(png)
      if (!st.isFile() || st.size > 24 * 1024 ** 2 || hash(fs.readFileSync(png)) !== frame.sha256) continue
      matches.push({ dir, time: stat.mtimeMs })
    } catch {
      /* Incomplete or unrelated preflight. */
    }
  }
  for (const { dir } of matches.sort((a, b) => b.time - a.time)) {
    try {
      if (verifyCopy(dir, a)) return dir
    } catch {}
  }
  throw Error('缺少与当前 AppID、ZIP 和工程内容一致的官方编译记录。' + recheck)
}

// Never return the tool's stdout/stderr, which can contain credentials and signed links.
async function call(invoke, cmd, args = [], hint = '请检查 IDE 登录和客户端权限') {
  try {
    const r = await invoke(cmd, args)
    if (r && (cmd === 'check-ide-status' ? r.ok !== false : r.ok === true)) return r
    throw Object.assign(Error(), { stdout: JSON.stringify(r) })
  } catch (e) {
    const detail = [e.stderr, e.stdout, e.message].join(' ')
    if (cmd === 'upload' && /\[TMA\]\[ERROR\]\[COMPILE\] SyntaxError:/.test(detail)) {
      const match = detail.match(
        /SyntaxError: ((?:(?:lightfold|hp)-[a-z0-9-]+|game)\.js): Unexpected token \((\d+):(\d+)\)/,
      )
      const at = match ? ' ' + match[1] + ' 第 ' + match[2] + ' 行第 ' + match[3] + ' 列' : ''
      throw Object.assign(Error('官方上传编译器不支持当前语法' + at + '，请先转换高版本语法并重新编译'), {
        preflightRejected: true,
      })
    }
    if (cmd === 'upload' && /预检审核失败/.test(detail) && /必须接入侧边栏复访能力/.test(detail)) {
      throw Object.assign(Error('官方上传预检拒绝，需接入侧边栏复访 tt.navigateToScene，修复后重新编译'), {
        preflightRejected: true,
      })
    }
    if (/权限|授权|permission denied/i.test(detail)) hint = '需确认 IDE 授权或账号权限。' + hint
  }
  throw Error('抖音开发者工具未确认 ' + cmd + ' 成功，' + hint)
}
async function account(p, appId, invoke) {
  invoke ||= nativeRunner(p)
  const s = await call(invoke, 'check-ide-status')
  assert(s.ideOnline === true && s.loginExpired === false, '请先启动并登录抖音开发者工具')
  const list = await call(invoke, 'get-user-appids')
  const apps = Array.isArray(list.appids) ? list.appids.filter((a) => a?.appid === appId) : []
  assert(
    apps.length === 1 && apps[0].isSandbox === false && apps[0].projectType === 'microgame',
    '当前 IDE 账号未唯一匹配非沙盒小游戏 AppID',
  )
  return invoke
}
function same(dir, a) {
  assert(verifyCopy(dir, a), 'IDE 工程或 ZIP 已变化，' + recheck)
}
export async function uploadIde(p, a, mark, { invoke } = {}) {
  const dir = verifiedDirectory(p, a)
  const { version } = p.cfg,
    appId = validateGame(p, a)
  const run = await account(p, appId, invoke)
  same(dir, a)
  const hint = '请先到抖音后台核对默认测试通道，勿直接重试'
  mark()
  const r = await call(
    run,
    'upload',
    ['--path', dir, '--app-version', version, '--app-changelog', 'Lightfold ' + version + ' 开发版真机验证'],
    hint,
  )
  assert(typeof r.link === 'string' && r.link.trim(), '未收到完整开发版回执，' + hint)
  same(dir, a)
  // A test link can grant access to an unpublished game. Opt in for this
  // invocation only. Never include the link in the persistent upload record.
  if (setting('DY_QR') === '1') {
    try {
      const { testCode } = await import('./dy-test-code.mjs')
      const png = testCode(r.link.trim())
      const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-dy-')), 'test.png')
      fs.writeFileSync(file, png, { mode: 0o600, flag: 'wx' })
      process.stderr.write('抖音开发版测试码 ' + file + '\n')
    } catch {
      process.stderr.write('开发版已上传，未能生成本地测试码，请在版本管理中查看。\n')
    }
  }
  return {
    step: '开发版',
    preflightWarnings: r.warningCount || 0,
    sdk: 'douyinide',
    version,
    appId,
    channel: '默认测试通道',
    submitted: false,
    published: false,
  }
}

function prepare(p, db) {
  const a = build(p, db, channel)
  const dir = verifiedDirectory(p, a)
  return {
    a,
    dir,
    meta: {
      ok: true,
      appId: validateGame(p, a),
      version: p.cfg.version,
      sha256: a.info.sha256,
      deviceVerified: false,
    },
  }
}

async function projectWindow(run, dir, a, open = true) {
  async function windows() {
    const r = await call(run, 'get-project-windows-info')
    assert(Array.isArray(r.codeWindows), '无法核对 IDE 窗口')
    return r.codeWindows.filter((w) => w?.project?.uri?.fsPath === dir)
  }
  let list = await windows()
  if (!list.length && open) {
    same(dir, a)
    await call(run, 'open-project-window', ['--path', dir, '--type', 'microgame', '--mode', 'full'])
    for (let n = 0; n < 15; n++) {
      list = await windows()
      if (list.length) break
      await wait(500)
    }
  }
  const w = list[0]
  assert(
    list.length === 1 &&
      w.project.projectType === 'microgame' &&
      w.project.trusted === true &&
      Number.isSafeInteger(w.id) &&
      w.id > 0,
    '未找到唯一可信的小游戏窗口，请在 IDE 核对工程信任状态',
  )
  same(dir, a)
  return w
}

export async function previewIde(p, db, execute, { invoke, showInIde = false, rewardTest = false } = {}) {
  assert(!(rewardTest && showInIde), '模拟奖励仅支持临时扫码预览，不能与 --show-in-ide 同用')
  const { a, dir, meta } = prepare(p, db)
  const copy = rewardTest ? rewardTestCopy(p, db, a) : null
  if (copy)
    Object.assign(meta, {
      rewardTest: true,
      simulation: true,
      realAd: false,
      sourceSha256: copy.info.sourceSha256,
      rewardTestSha256: copy.info.sha256,
      ads: false,
      network: false,
      persistentStorage: false,
    })
  if (!execute)
    return {
      ...meta,
      status: 'planned',
      effect: copy
        ? '临时上传离线模拟奖励副本并生成扫码图片，不调用真实广告，不产生收入，不写入真机存档'
        : showInIde
          ? '在指定 IDE 窗口生成预览二维码，不推送到设备'
          : '临时上传预览包并生成扫码图片，不推送到设备',
    }
  const run = await account(p, meta.appId, invoke)
  const w = showInIde ? await projectWindow(run, dir, a) : null
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-dy-'))
  const target = path.join(tmp, 'preview.png')
  const folder = path.join(tmp, 'reward-test')
  const previewDir = copy ? path.join(folder, 'game') : dir
  try {
    if (copy) {
      copy.file = path.join(folder, 'reward-test.zip')
      atomic(copy.file, copy.zip)
      for (const [name, data] of copy.files) atomic(local(previewDir, name), data)
      same(previewDir, copy)
    }
    same(dir, a)
    const r = w
      ? await call(run, 'preview', [
          '--window-id',
          String(w.id),
          '--mode',
          'qrcode',
          '--show-in-ide',
          '--file-name',
          target,
        ])
      : await call(run, 'create-preview-qrcode', ['--path', previewDir, '--output', target])
    const link = w ? r.debugQrCodeSchema : r.link
    if (w) assert((await projectWindow(run, dir, a, false)).id === w.id, '预览窗口已变化')
    const st = fs.lstatSync(target, { throwIfNoEntry: false })
    assert(
      st?.isFile() &&
        st.nlink === 1 &&
        st.size < 4 * 1024 ** 2 &&
        r.filePath === target &&
        typeof link === 'string' &&
        link.trim(),
      '未收到完整的官方预览码',
    )
    fs.chmodSync(target, 0o600)
    const bytes = fs.readFileSync(target)
    assert(
      bytes.length >= 32 && bytes.readUInt32BE(16) <= 4096 && bytes.readUInt32BE(20) <= 4096,
      '预览码尺寸异常',
    )
    PNG.sync.read(bytes)
    same(dir, a)
    if (copy) {
      same(previewDir, copy)
      fs.rmSync(folder, { recursive: true, force: true })
    }
    return {
      ...meta,
      status: 'awaiting-scan',
      ...(w ? { windowId: w.id } : {}),
      filePath: target,
      next: copy
        ? '用有权限的抖音账号扫码，主动点击游戏内奖励入口，选择模拟完播或跳过。不产生广告收入。请勿转发，用后删除临时图片'
        : '用有权限的抖音账号扫一扫，确认进入游戏并操作。请勿转发，用后删除临时图片',
    }
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true })
    throw e
  }
}

export async function prepareDebug(p, db, execute, { invoke, diagnostic: probe = false } = {}) {
  let { a, dir, meta } = prepare(p, db)
  const copy = probe ? diagnostic(p, db, channel) : null
  if (copy) {
    assert(
      copy.info.sourceSha256 === a.info.sha256 && copy.info.network === false && copy.info.ads === false,
      '诊断副本与当前发行包不符',
    )
    meta = { ...meta, diagnostic: true, diagnosticSha256: copy.info.sha256 }
  }
  if (!execute)
    return {
      ...meta,
      status: 'planned',
      effect: probe ? '在 IDE 打开单独的离线诊断副本' : '在 IDE 定位已编译的发行工程，不上传开发版',
    }
  const run = await account(p, meta.appId, invoke)
  same(dir, a)
  if (copy) {
    const files = readBundle(copy.zip, 'game.js')
    assert(
      files.has('lightfold-field.js') &&
        JSON.parse(files.get('project.config.json').toString()).appid === meta.appId,
      '诊断副本缺少标记或 AppID 不符',
    )
    const folder = fs.realpathSync(fs.mkdtempSync(path.join(p.state, 'debug-')))
    dir = path.join(folder, 'game')
    const file = path.join(folder, 'diagnostic.zip')
    atomic(file, copy.zip)
    for (const [name, data] of files) atomic(local(dir, name), data)
    a = { ...copy, files, file }
  }
  const w = await projectWindow(run, dir, a)
  return {
    ...meta,
    status: 'awaiting-device',
    windowId: w.id,
    projectPath: path.relative(fs.realpathSync(p.root), dir),
    next:
      '在对应窗口选择工具 → 真机调试，用抖音扫码，检查调试器连接和触控。' +
      (probe ? '切后台再恢复，保存控制台日志后运行 debug --ide --to toutiao --file <工程内日志>' : ''),
  }
}
