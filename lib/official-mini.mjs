import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { promisify } from 'node:util'
import { assert } from './core.mjs'
import { findCiExports } from './wechat-ci.mjs'

function SDK(tool, channel) {
  const expected = channel === 'wechat' ? 'miniprogram-ci' : 'tt-minigame-ide-cli'
  assert(typeof tool === 'string' && path.isAbsolute(tool), '请在项目中安装 ' + expected)
  let folder = path.dirname(tool)
  for (let n = 0; n < 5; n++) {
    const manifest = path.join(folder, 'package.json')
    if (fs.existsSync(manifest)) {
      let info
      try {
        info = JSON.parse(fs.readFileSync(manifest, 'utf8'))
      } catch {}
      if (
        info?.name === expected &&
        typeof info.version === 'string' &&
        /^\d+\.\d+\.\d+$/.test(info.version) &&
        typeof info.main === 'string' &&
        path.resolve(folder, info.main) === tool
      ) {
        return { sdk: expected, version: info.version }
      }
    }
    folder = path.dirname(folder)
  }
  throw Error('无法确认官方工具入口，请核对 ' + expected + ' 的本地安装')
}

// Serialize only this fixed worker. No source text, environment, secrets or SDK logs pass through the shell.
async function compileWorker(findExports) {
  const fs = require('node:fs'),
    path = require('node:path')
  const [modulePath, game] = process.argv.slice(1)
  function done(value) {
    fs.writeFileSync('summary.json', JSON.stringify(value), { flag: 'wx', mode: 0o600 })
    process.exit(0)
  }
  try {
    const { sdk: ci } = findExports(require(modulePath), ['WebProject', 'getCompiledResult'])
    if (!ci) return done({ kind: 'unavailable' })
    // Public local project class and public BaseProject.type setter. No real account or CI key.
    const project = new ci.WebProject({ projectPath: game })
    project.type = 'miniGame'
    if (project.type !== 'miniGame') return done({ kind: 'unavailable' })
    const files = await ci.getCompiledResult({ project, threads: 1, setting: { es6: true } })
    const names = Object.keys(files)
    const originals = fs
      .readdirSync(game, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => path.relative(game, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    const ignored = originals.filter((k) => !Object.hasOwn(files, k))
    const extensions = {}
    for (const file of ignored) {
      const suffix = path.extname(file).toLowerCase()
      const group =
        /^\.(m?js|json|wasm|png|jpe?g|gif|webp|avif|bmp|ico|svg|mp3|mp4|aac|m4a|wav|ogg|webm|ttf|otf|woff2?|bin|dat|data|atlas|fnt|xml|css|html?|txt|md)$/.test(
          suffix,
        )
          ? suffix
          : 'other'
      extensions[group] = (extensions[group] || 0) + 1
    }
    if (
      !files['game.js']?.length ||
      !files['game.json']?.length ||
      ignored.some((name) => !/\.(?:txt|md)$/i.test(name))
    )
      return done({ kind: 'missing', extensions })
    JSON.parse(String(files['game.json']))
    done({
      kind: 'compiled',
      compiledFiles: names.length,
      compiledBytes: names.reduce((n, k) => n + Buffer.byteLength(files[k]), 0),
      excludedFiles: ignored.length,
      extensions,
    })
  } catch (e) {
    const pos = String(e?.message || '').match(/\((\d{1,8}):(\d{1,8})\)/)
    done({ kind: 'failed', position: pos ? pos[1] + ':' + pos[2] : null })
  }
}

export function isolationCommand(platform = process.platform, exists = fs.existsSync) {
  if (platform === 'darwin' && exists('/usr/bin/sandbox-exec'))
    return ['/usr/bin/sandbox-exec', '-p', '(version 1)(allow default)(deny network*)']
  if (platform === 'linux' && exists('/usr/bin/unshare')) return ['/usr/bin/unshare', '--net', '--']
  return null
}

export async function officialMini(channel, tool, stage) {
  assert(['wechat', 'toutiao'].includes(channel), '仅适用于微信与抖音小游戏')
  const game = path.resolve(stage, 'game')
  for (const name of ['game.js', 'game.json', 'project.config.json']) {
    const file = path.join(game, name)
    assert(
      fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() && fs.statSync(file).size > 0,
      '缺少有效的 ' + name,
    )
  }
  let config, info
  try {
    config = JSON.parse(fs.readFileSync(path.join(game, 'project.config.json'), 'utf8'))
    info = JSON.parse(fs.readFileSync(path.join(game, 'game.json'), 'utf8'))
  } catch {
    throw Error('小游戏配置 JSON 无效')
  }
  assert(info && typeof info === 'object' && !Array.isArray(info), 'game.json 需要配置对象')
  assert(
    channel === 'wechat' ? config?.compileType === 'game' : config?.ttProjectType === 'microgame',
    '请核对小游戏项目类型',
  )
  const base = { ...SDK(tool, channel), level: 'tool-only', compiled: false }
  if (channel === 'toutiao')
    return { ...base, check: '仅包结构与工具入口检查。抖音 SDK 没有可用的离线整包编译接口，未启动 SDK。' }
  const fallback = {
    ...base,
    check: '仅包结构与工具入口检查。未能启动禁网隔离或本地编译接口不可用，未完成官方编译。',
  }
  const cmd = isolationCommand()
  if (!cmd) return fallback
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'h5p-offline-'))
  try {
    const [program, ...args] = cmd
    try {
      await promisify(execFile)(
        program,
        [
          ...args,
          process.execPath,
          '--input-type=commonjs',
          '-e',
          '(' + compileWorker.toString() + ')(' + findCiExports.toString() + ')',
          tool,
          game,
        ],
        {
          cwd: scratch,
          timeout: 120000,
          killSignal: 'SIGKILL',
          maxBuffer: 4 * 1024 ** 2,
          env: {
            HOME: scratch,
            TMPDIR: scratch,
            TEMP: scratch,
            TMP: scratch,
            PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
            NODE_NO_WARNINGS: '1',
          },
        },
      )
    } catch (e) {
      if (
        !e.killed &&
        (e.code === 'ENOENT' ||
          e.code === 'EACCES' ||
          /Operation not permitted|permission denied|sandbox_apply/i.test(String(e.stderr)))
      )
        return fallback
      throw Error('微信离线编译进程失败，请检查 SDK、运行环境和项目内容')
    }
    let result
    try {
      result = JSON.parse(fs.readFileSync(path.join(scratch, 'summary.json'), 'utf8'))
    } catch {
      throw Error('微信编译未产生有效结果')
    }
    if (result.kind === 'unavailable') return fallback
    const extensions = Object.fromEntries(
      Object.entries(result.extensions || {}).filter(
        ([ext, count]) => /^(?:\.[a-z0-9]{1,6}|other)$/.test(ext) && Number.isSafeInteger(count) && count > 0,
      ),
    )
    if (result.kind === 'missing') {
      const detail = Object.entries(extensions)
        .sort()
        .map(([suffix, n]) => suffix + ' × ' + n)
        .join('、')
      throw Error(
        '微信离线编译结果缺少入口或资源' + (detail ? '（' + detail + '）' : '') + '，请核对文件白名单及路径',
      )
    }
    assert(
      result.kind === 'compiled' &&
        Number.isSafeInteger(result.compiledFiles) &&
        result.compiledFiles >= 2 &&
        Number.isSafeInteger(result.compiledBytes) &&
        result.compiledBytes > 0,
      '微信离线编译失败，请检查小游戏脚本和配置' +
        (/^\d{1,8}:\d{1,8}$/.test(result.position) ? '，行列 ' + result.position : ''),
    )
    return {
      ...base,
      level: 'offline-compile',
      compiled: true,
      compiledFiles: result.compiledFiles,
      compiledBytes: result.compiledBytes,
      excludedFiles: result.excludedFiles,
      excludedExtensions: extensions,
      check:
        '微信 miniprogram-ci 在系统禁网环境使用本地项目编译小游戏。未更新文件白名单，未验证账号、服务端或真机。',
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true })
  }
}
