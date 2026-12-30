// Isolate SDK noise, DNS changes, native crashes and unhandled rejections.
// Nothing sensitive is passed via argv, stdout, or the inherited environment.
import { setDefaultResultOrder } from 'node:dns'
import { setDefaultAutoSelectFamily, isIP } from 'node:net'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { bindWrite } from '../dispatch.mjs'
import { loadWechatCiRaw } from '../wechat-ci.mjs'
import { projected, writeOutput } from './write-output.mjs'

let done = false,
  started = false
function finish(msg) {
  if (done) return
  done = true
  process.send(msg, () => process.exit(msg.ok ? 0 : 1))
}
function reject(e) {
  const number = e?.errCode ?? e?.code
  const code = /^-?\d{1,12}$|^(?:E[A-Z_]{2,28}|WECHAT_CI_INVALID_MODULE)$/.test(String(number))
    ? number
    : undefined
  const details = String(e?.message) + ' ' + String(e?.errMsg)
  const ip = details.match(/invalid ip:\s*([0-9a-f:.]+)/i)?.[1]
  let message = '微信 SDK 调用未确认，请回查'
  if (ip && isIP(ip)) message = 'invalid ip: ' + ip
  else if (
    /invalid signature|signature (?:failed|invalid)|invalid private ?key|bad key|签名失败|密钥无效|私钥错误/i.test(
      details,
    )
  )
    message = 'invalid signature'
  else if (/socket hang up|connection (closed|reset)|disconnect|network timeout/i.test(details))
    message = 'connection closed'
  const rejected = !started || (e?.errCode !== undefined && /^-?[1-9][0-9]{0,11}$/.test(String(e.errCode)))
  if (rejected && message === '微信 SDK 调用未确认，请回查')
    message = started ? '微信 SDK 明确拒绝了调用' : '微信 SDK 初始化失败，未发起调用'
  finish({ ok: false, code, message, rejected })
}
if (process.send) {
  const parent = process.ppid
  setInterval(() => {
    if (process.ppid !== parent || !process.connected) process.exit(1)
  }, 250).unref()
  process.on('disconnect', () => process.exit(1))
  process.on('uncaughtException', reject)
  process.on('unhandledRejection', reject)
  process.once('message', async ({ entry, name, input, key }) => {
    try {
      setDefaultResultOrder('ipv4first')
      setDefaultAutoSelectFamily(false)
      const sdk = await loadWechatCiRaw(
        () => createRequire(import.meta.url)(entry),
        () => import(pathToFileURL(entry).href),
      )
      const run = bindWrite(name, input, { execute: true, sdk, privateKeyPath: key })
      started = true
      const data = await run()
      if (data?.ok === false || data?.success === false || data?.errCode) throw data
      finish({ ok: true, data: projected({ output: writeOutput({ tool: 'miniprogram-ci' }) }, data) })
    } catch (error) {
      reject(error)
    }
  })
}
