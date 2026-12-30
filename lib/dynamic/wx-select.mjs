// This local operation explicitly selects the game used by later helper
// commands. Never choose a candidate, edit the helper's state or log its path.
import fs from 'node:fs'
import path from 'node:path'
import { onboardingWrite } from './wx-onboarding.mjs'
import { installed } from './wx-helper.mjs'
import { fail, runJson } from './tool.mjs'
import { fingerprint } from './write-files.mjs'

function context({ workspace, gamePath }) {
  try {
    const real = (p) => {
      if (!path.isAbsolute(p) || /[\p{Cc}]/u.test(p) || !fs.lstatSync(p).isDirectory()) throw Error()
      return fs.realpathSync(p)
    }
    const root = real(workspace), game = real(gamePath)
    if (root === path.parse(root).root || !(root === game || game.startsWith(root + path.sep))) throw Error()
    const state = path.join(root, '.weixin-minigame-helper')
    if (fs.lstatSync(state, { throwIfNoEntry: false }) && real(state) !== state) throw Error()
    const manifest = path.join(game, 'game.json')
    const id = fingerprint(manifest, 1024 ** 2, 'gamePath')
    const value = JSON.parse(fs.readFileSync(manifest, 'utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error()
    const config = path.join(state, 'config.json')
    return [root, game, id,
      fs.lstatSync(config, { throwIfNoEntry: false }) ? fingerprint(config, 1024 ** 2) : null]
  } catch {
    fail('INVALID_ARGUMENT', '请提供助手工作区和其中含 game.json 的游戏目录，均为绝对路径', ['workspace', 'gamePath'])
  }
}
export function selectProject(m) {
  if (m.version !== '0.1.57') return
  if (m.name !== 'wechat.helper.onboarding.select-project') return onboardingWrite(m, context)
  const command = ['--host', 'standalone', '--platform', 'skill', 'onboarding']
  const argv = ({ workspace, gamePath }) => [...command, 'select-project', '--game-path', gamePath, '--workspace', workspace]
  return {
    added: '0.39', auth: { mode: 'local' }, input: { ...m.input, properties: { ...m.input.properties,
      gamePath: { type: 'string', description: '工作区内的小游戏绝对目录，包含 JSON 对象格式的 game.json' },
    } }, context, argv, outputFields: ['status'],
    description: '切换本机微信助手工作区的活跃游戏，再回查选中目录。仅更改本机选择。',
    details: 'workspace 和 gamePath 为绝对目录，游戏须位于该工作区且包含 game.json。不会上传、登录或修改游戏源码。',
    steps: [{ command: 'onboarding select-project', effect: 'write' }, { command: 'onboarding active-project', effect: 'read' }],
    prepare(args, artifact, expected) {
      const tool = installed(args.workspace)
      if (JSON.stringify(context(args)) !== JSON.stringify(expected))
        fail('LOCAL_FILE_CHANGED', '工作区或游戏配置已改变，请重新预演')
      const matches = (p) => typeof p === 'string' && fs.realpathSync(p) === expected[1]
      return async () => {
        const selected = await runJson(tool, [tool.entry, ...argv(args)])
        if (selected.success !== true || !matches(selected.gamePath)) throw Error()
        try {
          const check = await runJson(tool, [tool.entry, ...command, 'active-project', '--workspace', args.workspace])
          if (check.hasActiveGame !== true || check.hasGameJson !== true || !matches(check.gamePath)) throw Error()
          return { status: 'selected' }
        } catch {
          throw Object.assign(new Error('Selection not verified'), { completedSteps: 1 })
        }
      }
    },
  }
}
