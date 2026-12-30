import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fail, runJson } from './tool.mjs'

const shot = 'miniapp-image-screenshot'
const windows = 'get-project-windows-info'
const help = {
  [shot]: 'a67dde40fa9488dab1faa108b2806c4566fa1b34a9897b8439f8fc65e3ac8c09',
  [windows]: 'dc9055723575893e8b74c2b0ae8bba9e11021c8e671f8a5086e831d5630d817b',
}
const command = (name) => [name, '-c', 'Lightfold']
const argv = ({ projectPath }) => [...command(shot), '--project-path', projectPath]
function context({ projectPath }) {
  try {
    if (!path.isAbsolute(projectPath) || /[\p{Cc}]/u.test(projectPath) || projectPath.trim() !== projectPath ||
        path.resolve(projectPath) !== projectPath || fs.realpathSync(projectPath) !== projectPath ||
        projectPath === path.parse(projectPath).root || projectPath === os.homedir()) throw Error()
    const stat = fs.lstatSync(projectPath)
    if (!stat.isDirectory()) throw Error()
    return [projectPath, stat.dev, stat.ino]
  } catch {
    fail('INVALID_ARGUMENT', '请指定已打开的小游戏工程真实绝对目录', ['projectPath'])
  }
}
async function windowId(selected, projectPath) {
  const raw = await runJson(selected, command(windows))
  const matches = raw.ok === true && Array.isArray(raw.codeWindows) && raw.codeWindows.filter(w => {
    const file = w?.project?.uri?.fsPath ?? w?.project?.uri?.path
    return typeof file === 'string' && path.isAbsolute(file) && path.resolve(file) === projectPath
  })
  const w = matches[0]
  if (matches.length !== 1 || !Number.isSafeInteger(w.id) || w.id <= 0 ||
      w.project.projectType !== 'microgame' || w.project.trusted !== true)
    fail('PREFLIGHT_FAILED', '请核对已打开且受信任的唯一小游戏窗口')
  return w.id
}

function image(raw, file, PNG) {
  if (raw.ok !== true || raw.filePath !== file) throw Error()
  const stat = fs.lstatSync(file)
  const { width: w, height: h } = raw.imageSize
  const { clientWidth, clientHeight } = raw.layoutViewport
  const { x, y } = raw.screenshotScale
  if (!stat.isFile() || stat.nlink !== 1 || stat.size < 50 || stat.size > 24 * 1024 ** 2 ||
      ![w, h, clientWidth, clientHeight].every(v => Number.isInteger(v) && v >= 100 && v <= 8192) ||
      ![x, y].every(v => Number.isFinite(v) && v > 0 && v <= 8) || w * h > 14000000 ||
      Math.abs(clientWidth * x - w) > 2 || Math.abs(clientHeight * y - h) > 2) throw Error()
  const bytes = fs.readFileSync(file, { flag: fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) })
  if (bytes.length !== stat.size || bytes.readUInt32BE(16) !== w || bytes.readUInt32BE(20) !== h ||
      bytes.subarray(-12).toString('hex') !== '0000000049454e44ae426082') throw Error()
  const decoded = PNG.sync.read(bytes)
  if (decoded.width !== w || decoded.height !== h) throw Error()
  return { image: bytes, width: w, height: h }
}

export function screenshotWrite(m, tool) {
  if (m.tool !== 'douyinide' || m.version !== '0.0.1' || m.name !== 'toutiao.ide.' + shot ||
      m.path.length !== 1 || m.path[0] !== shot) return
  return {
    added: '0.40', pngOutput: 'resultFile', outputFields: ['width', 'height'], argv, context,
    description: '截取已打开的抖音小游戏模拟器画面并保存为本机 PNG。',
    details: '只匹配已打开且受信任的唯一小游戏窗口。截图可能包含私密内容，不会启动、编译、上传或覆盖文件。截图不能证明游戏运行正常。',
    steps: [windows, shot, windows].map(command => ({ command, effect: command === shot ? 'write' : 'read' })),
    input: {
      type: 'object', additionalProperties: false, required: ['projectPath', 'resultFile'],
      properties: {
        projectPath: { type: 'string', maxLength: 4096, description: '已打开的小游戏工程真实绝对目录，不经过符号链接' },
        resultFile: { type: 'string', maxLength: 4096, description: '尚不存在的 .png 文件绝对路径' },
      },
    },
    async prepare(args, artifact, expected) {
      const { PNG } = await import('pngjs')
      const selected = tool(args.projectPath)
      for (const [name, digest] of Object.entries(help)) {
        const { stdout } = await promisify(execFile)(selected.file, [name, '-h'], {
          cwd: os.homedir(), env: selected.env, timeout: 8000, maxBuffer: 65536,
        })
        if (createHash('sha256').update(stdout.trim().replace(/\s+/g, ' ')).digest('hex') !== digest)
          fail('SCHEMA_CHANGED', '抖音 IDE 子命令帮助已变化')
      }
      const id = await windowId(selected, args.projectPath)
      const verify = () => {
        if (JSON.stringify(context(args)) !== JSON.stringify(expected))
          fail('LOCAL_FILE_CHANGED', '工程目录已变化，请重新预演')
      }
      verify()
      let started = false
      return async () => {
        if (started) fail('RESTRICTED', '本次截图已调用')
        started = true
        verify()
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-ide-'))
        try {
          const file = path.join(dir, 'frame.png')
          const raw = await runJson(selected, [...argv(args), '--file-name', file])
          if (await windowId(selected, args.projectPath) !== id) throw Error()
          verify()
          return image(raw, file, PNG)
        } finally {
          fs.rmSync(dir, { recursive: true, force: true })
        }
      }
    },
  }
}
