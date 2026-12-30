import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const valid = (s) => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(s)

// @poki/cli 0.3.0. Use the modern JSON contract, never the legacy interactive upload.
export function pokiCheck(root) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter((d) => path.isAbsolute(d))
  const script = 'node_modules/@poki/cli/bin/index.js'
  for (const tool of [
    path.resolve(root, script),
    ...dirs.flatMap((d) => [path.join(d, 'poki'), path.join(d, script)]),
  ]) {
    try {
      const target = fs.realpathSync(tool)
      if (
        fs.statSync(target).isFile() &&
        (/\.[cm]?js$/i.test(target) || fs.statSync(target).mode & 0o111)
      )
        return target
    } catch {}
  }
  return null
}

export async function pokiUpload(root, dir, app, version, mark, checkOnly = false) {
  const tool = pokiCheck(root)
  if (!tool) throw Error('请安装 @poki/cli@0.3.0')
  const placeholder = checkOnly && !app?.gameId
  const game = placeholder ? 'lightfold-offline-precheck' : app?.gameId
  if (!valid(game)) throw Error('请填写 Poki for Developers 的 gameId')
  const build = path.resolve(dir, 'game')
  const page = fs.readFileSync(path.join(build, 'index.html'), 'utf8')
  if (/<meta\b[^>]*\bhttp-equiv\s*=\s*["']?content-security-policy\b/i.test(page))
    throw Error('Poki 不接受 index.html 中的 CSP meta 标签，请核对平台的自定义 CSP 配置')
  const args = [
    'versions',
    'upload',
    '--game',
    game,
    '--build-dir',
    build,
    '--label',
    version,
    '--format',
    'json',
    '--wait',
  ]
  const env = { POKI_CLI_UPDATE_CHECK: '0' }
  for (const k of [
    'PATH',
    'HOME',
    'USERPROFILE',
    'APPDATA',
    'XDG_CONFIG_HOME',
    'SYSTEMROOT',
    'TMPDIR',
  ]) {
    if (process.env[k]) env[k] = process.env[k]
  }
  async function run(params, offline = false) {
    const js = /\.[cm]?js$/i.test(tool)
    const vars = { ...env }
    if (offline) {
      const isolated = path.resolve(dir, 'unused-home')
      Object.assign(vars, {
        HOME: isolated,
        USERPROFILE: isolated,
        APPDATA: isolated,
        XDG_CONFIG_HOME: isolated,
      })
    }
    try {
      const { stdout } = await exec(js ? process.execPath : tool, js ? [tool, ...params] : params, {
        cwd: dir,
        env: vars,
        timeout: offline ? 30000 : 925000,
        maxBuffer: 2 * 1024 ** 2,
        killSignal: 'SIGKILL',
      })
      const result = JSON.parse(stdout)
      if (!result || result.error || result.errors?.length) throw Error()
      return result
    } catch (err) {
      if (offline) throw Error('Poki 离线检查失败，请核对构建目录和 @poki/cli 版本')
      if (params[0] === 'auth' || err.code === 3) throw Error('请在终端运行 poki auth login 完成授权')
      const hint = err.code === 4 ? '请核对游戏权限与平台审核要求' : '请先查询版本列表，避免重复上传'
      throw Error('Poki 未确认版本处理成功，' + hint)
    }
  }
  const dry = await run([...args, '--dry-run'], true)
  if (
    dry.dry_run !== true ||
    dry.contacted_api !== false ||
    dry.validation?.local_input_validated !== true ||
    dry.request?.method !== 'POST' ||
    dry.request.path !== '/games/' + game + '/versions' ||
    dry.request.body?.file?.source_directory !== build ||
    dry.request.body?.label !== version
  )
    throw Error('Poki 离线检查结果与目标不一致')
  if (checkOnly)
    return {
      check: 'Poki versions upload --dry-run，仅验证本地请求与目录',
      placeholder,
      contactedApi: false,
    }
  const auth = await run(['auth', 'status', '--format', 'json'])
  if (auth.authenticated !== true && auth.refreshable !== true)
    throw Error('请在终端运行 poki auth login 完成授权')
  mark()
  const result = await run(args)
  const v = result.data
  if (
    v?.type !== 'game_versions' ||
    !valid(v.id) ||
    v.game_id !== game ||
    v.state !== 'done' ||
    result.meta?.wait?.final_state !== 'done'
  )
    throw Error('Poki 版本回执不完整或目标不一致，请先查询版本列表，避免重复上传')
  return {
    step: '版本上传',
    gameId: game,
    versionId: v.id,
    state: v.state,
    next: '在 Poki for Developers 预览此版本，尚未发起审核或激活',
  }
}
