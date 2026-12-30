import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
export function findTool(name) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue
    const file = path.join(dir, name)
    try {
      fs.accessSync(file, fs.constants.X_OK)
      if (fs.statSync(file).isFile()) return file
    } catch {}
  }
  return null
}
export const parseJson = (s) =>
  JSON.parse(s.trim(), (key, v, context) =>
    typeof v === 'number' && Number.isInteger(v) && !Number.isSafeInteger(v) ? context.source : v,
  )
// Do not hand credentials for a platform report to unrelated subprocesses.
export function childEnvironment(){
  const env = {...process.env}
  for (const k of ['H5PORT_UPLOAD_TOKEN','H5PORT_ALIPAY_KEY_PATH','H5PORT_WX_TOKEN','H5PORT_TT_TOKEN','H5PORT_REPORT_KEYS','WECHAT_PRIVATE_KEY','WECHAT_PRIVATE_KEY_PATH']) delete env[k]
  return env
}
export function run(tool, args, cwd) {
  return new Promise((resolve, reject) => {
    if (!tool) return reject(Object.assign(new Error('缺少官方工具，运行 doctor 检查'), { code: 'MISSING_TOOL' }))
    const env = { ...childEnvironment(), MINIGAME_HELPER_DISABLE_AUTO_UPDATE: '1' }
    execFile(
      tool,
      args,
      { cwd, env, timeout: 750000, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024 },
      (err, out) => {
        let data
        try {
          data = parseJson(out)
        } catch {}
        if (
          err ||
          !data ||
          data.ok === false ||
          data.success === false ||
          data.error ||
          data.errors?.length
        ) {
          const code = err?.code ?? data?.exit_code
          const msg =
            code === 4 && tool.includes('douyin')
              ? '需要抖音小站登录和使用资格'
              : code === 6 && tool.includes('douyin')
                ? '平台处理异常，先核对任务状态'
                : err?.killed
                  ? '执行超时，请核对平台状态'
                  : '官方工具未返回有效成功回执，请用官方工具核对'
          const error = new Error(path.basename(tool) + ' ' + msg + (code ? ' (' + code + ')' : ''))
          if (data?.task_id) error.task = String(data.task_id)
          reject(error)
        } else resolve(data)
      },
    )
  })
}
