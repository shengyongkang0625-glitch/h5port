import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fail } from './tool.mjs'

// minidev 2.2.5 uses superagent. Reject redirects, telemetry, config proxies,
// authentication flows and every request except the exact app lookup.
export function versionQuery(options, id) {
  if (
    options?.method !== 'GET' ||
    options.host !== 'ideservice.alipay.com' ||
    options.port ||
    typeof options.path !== 'string'
  )
    return false
  const [endpoint, query, extra] = options.path.split('?')
  if (
    endpoint !== '/cli/miniapp/appUploadDetail.json' ||
    !query ||
    extra !== undefined ||
    query.includes('#')
  )
    return false
  const params = new URLSearchParams(query)
  return (
    params.size === 5 &&
    params.get('appId') === id &&
    params.get('clientId') === 'com.alipay.alipaywallet' &&
    params.get('clientType') === 'alipay' &&
    params.get('toolType') === 'CLI' &&
    !!params.get('toolId')
  )
}

// Executed only in the clean child process, before the reviewed entry is loaded.
function guardedRead(allow, makeGate) {
  const https = require('node:https')
  const http = require('node:http')
  const net = require('node:net')
  const request = https.request
  const connect = net.Socket.prototype.connect
  const id = process.argv[process.argv.indexOf('--app-id') + 1]
  const gate = makeGate?.(id, process.argv[process.argv.indexOf('--version') + 1])
  if (gate)
    process.on('exit', () => {
      if (!gate.done()) process.exitCode = 1
    })
  const deny = () => {
    throw Error('blocked')
  }
  let open = false,
    sent = false
  net.Socket.prototype.connect = function (...args) {
    if (!open) deny()
    return connect.apply(this, args)
  }
  globalThis.fetch = async () => deny()
  http.request = http.get = https.get = deny
  https.request = (options, callback) => {
    if (gate) gate.start(options)
    else if (sent || !allow(options, id)) deny()
    sent = open = true
    try {
      const req = request(
        {
          method: options.method,
          host: 'ideservice.alipay.com',
          path: options.path,
          agent: false,
          rejectUnauthorized: true,
        },
        callback,
      )
      return gate ? gate.intercept(req) : req
    } finally {
      open = false
    }
  }
  require(process.argv[1])
}

const auth = () => fail('AUTH_REQUIRED', '请在工程外使用 minidev 完成支付宝授权，本次未登录或刷新')
export function authFile(root) {
  // Use only minidev's own existing global config. Neither credentials nor
  // configuration contents pass through Lightfold or the caller's input.
  let file
  try {
    file = path.join(fs.realpathSync(os.homedir()), '.minidev', 'config.json')
    if (
      fs.realpathSync(file) !== file ||
      !fs.lstatSync(file).isFile() ||
      (root && file.startsWith(fs.realpathSync(root) + path.sep))
    )
      auth()
  } catch {
    auth()
  }
  return file
}
export async function runMinidev({ entry, modules }, argv, box, file, makeGate) {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      '--permission',
      '--allow-fs-read=' + modules,
      '--allow-fs-read=' + file,
      '--allow-fs-read=' + box,
      '--allow-fs-write=' + box,
      '--input-type=commonjs',
      '-e',
      '(' +
        guardedRead.toString() +
        ')(' +
        versionQuery.toString() +
        ',' +
        (makeGate?.toString() ?? 'null') +
        ')',
      entry,
      ...argv,
      '--identity-key-path',
      file,
    ],
    {
      cwd: box,
      env: { HOME: box, TMPDIR: box },
      timeout: 45000,
      killSignal: 'SIGKILL',
      maxBuffer: 1024 ** 2,
    },
  )
  return stdout.trim()
}
export async function readVersion(tool, argv, box, root) {
  const file = authFile(root)
  try {
    return await runMinidev(tool, argv, box, file)
  } catch (e) {
    if (e.killed) fail('PROVIDER_TIMEOUT', 'minidev 版本查询超时')
    let code
    try {
      code = JSON.parse(e.stdout).errorCode
    } catch {}
    if (
      [
        'NotAuthenticationConfigured',
        'AuthFileFieldInvalid',
        'AuthFileFormatInvalid',
        'AuthPathNotExists',
      ].includes(code)
    )
      auth()
    fail('PROVIDER_FAILED', 'minidev 版本查询失败，请核对小游戏权限和授权状态')
  }
}
