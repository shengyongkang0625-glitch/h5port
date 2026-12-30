import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { atomic, collectFiles } from '../core.mjs'
import { verifiedWechatEntry } from '../official-tools.mjs'
import { fail } from './tool.mjs'

export const policy = { 'get-compiled-result': { rootRequired: true, preflight: true } }
export function snapshot() {
  return {
    version: '2.1.31',
    methods: [
      {
        path: ['get-compiled-result'],
        description:
          'miniprogram-ci getCompiledResult。--root 指向已有微信小游戏工程（含 game.js、game.json、project.config.json）。在临时副本禁网编译，无需 AppID 密钥。',
        input: { type: 'object', properties: {}, required: [], additionalProperties: false },
        output: null,
        auth: { mode: 'local' },
        risk: 'preflight',
        native: 'getCompiledResult',
      },
    ],
  }
}
async function resolve(root) {
  const { ciEntry } = await import('./write-wechat.mjs')
  const file = ciEntry(root)
  try {
    return verifiedWechatEntry(path.dirname(path.dirname(file)))
  } catch {
    fail('SCHEMA_CHANGED', '微信编译 SDK 文件与已核验的 miniprogram-ci 2.1.31 不符')
  }
}
export async function live({ root } = {}) {
  await resolve(root)
  return snapshot()
}
export function plan(m, args, { root }) {
  try {
    if (
      !fs.lstatSync(root).isDirectory() ||
      !['game.js', 'game.json', 'project.config.json'].every((f) => fs.lstatSync(path.join(root, f)).isFile())
    )
      throw Error()
  } catch {
    fail('INVALID_PROJECT', '--root 需要微信小游戏原生工程目录', ['root'])
  }
  return { native: m.native, offline: true, copy: true }
}
export async function run(m, args, { root }) {
  const file = await resolve(root)
  const { officialMini } = await import('../official-mini.mjs')
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-ci-'))
  try {
    const files = collectFiles(root, { skipWechatHelper: true })
    for (const [k, v] of files) atomic(path.join(scratch, 'game', k), v)
    const result = await officialMini('wechat', file, scratch)
    if (!result.compiled) fail('NO_OFFLINE_COMPILER', '官方离线编译或禁网隔离不可用')
    return result
  } catch (e) {
    if (e.code === 'NO_OFFLINE_COMPILER') throw e
    fail('PREFLIGHT_FAILED', '微信小游戏官方编译未通过，请检查工程类型、入口与资源')
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true })
  }
}
