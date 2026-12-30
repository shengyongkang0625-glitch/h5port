import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { PNG } from 'pngjs'
import { home } from '../lib/core.mjs'

const shot = 'miniapp-image-screenshot'
const windows = 'get-project-windows-info'
const help = {
  [shot]: 'Usage: douyinide miniapp-image-screenshot [options] Save a simulator screenshot Options: --window-id <windowId> Project window ID [required if --project-path is omitted] --project-path <projectPath> Open project absolute path [required if --window-id is omitted] --file-name <fileName> Output PNG file path --capture-full-page Capture all page content -h, --help display help for command',
  [windows]: 'Usage: douyinide get-project-windows-info [options] Get information about all open project windows Options: -h, --help display help for command',
}

test('IDE screenshot binds an open trusted game, checks the receipt and saves only a fresh PNG', (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lf-shot-test-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const projectPath = path.join(dir, 'private-game fixture')
  const resultFile = path.join(dir, 'private-frame.png')
  const bin = path.join(dir, 'bin')
  for (const p of [projectPath, bin]) fs.mkdirSync(p)
  const png = PNG.sync.write(new PNG({ width: 128, height: 128, fill: true }))
  fs.writeFileSync(path.join(bin, 'douyinide'), '#!' + process.execPath + '\n' + `
const fs = require('node:fs')
const args = process.argv.slice(2)
const [cmd] = args
const mode = process.env.USER
const marker = __dirname + '/shots'
const game = ${JSON.stringify(projectPath)}
if (cmd === '--help') console.log('Skills directory v0.0.1\\n[runtime] 运行时\\n  miniapp-image-screenshot\\n    截取模拟器画面 — 保存 PNG，返回文件路径、图像尺寸和坐标缩放信息')
else if (args[1] === '-h') console.log(mode === 'drift' ? 'changed' : (${JSON.stringify(help)})[cmd])
else if (cmd === 'get-project-windows-info') {
  const row = {id: mode === 'switch' && fs.existsSync(marker) ? 3 : 2,
    project: {trusted: true, projectType: 'microgame', uri: {fsPath:game}}}
  console.log(JSON.stringify({ok:true,codeWindows:mode === 'ambiguous' ? [row,row] : [row]}))
} else {
  const filePath = args.at(-1)
  require('node:assert/strict').deepEqual(args,['miniapp-image-screenshot','-c','Lightfold','--project-path',game,'--file-name',filePath])
  fs.writeFileSync(marker, filePath, {flag:'wx'})
  const bytes = Buffer.from('${png.toString('base64')}','base64')
  if (mode === 'corrupt') bytes[40] ^= 1
  fs.writeFileSync(filePath,bytes,{flag:'wx'})
  console.log(JSON.stringify({ok:true,filePath:mode === 'wrong' ? game : filePath,imageSize:{width:128,height:128},
    layoutViewport:{clientWidth:128,clientHeight:128},screenshotScale:{x:1,y:1}}))
}`, { mode: 0o700 })
  function call(mode, flags, input = { projectPath, resultFile }) {
    const proc = spawnSync(process.execPath, [path.join(home, 'bin/lightfold.mjs'), 'api', 'toutiao.ide.' + shot,
      '--input', '-', '--json', ...flags], {
      env: { PATH: bin, HOME: dir, TMPDIR: dir, USER: mode }, cwd: dir,
      input: JSON.stringify(input), encoding: 'utf8', timeout: 12000,
    })
    assert.ifError(proc.error)
    assert.equal(proc.stderr, '')
    assert.doesNotMatch(proc.stdout, /private-game|private-frame|iVBORw0KGgo|frame\.png/)
    return JSON.parse(proc.stdout)
  }
  const plan = call('normal', ['--dry-run'])
  assert.equal(plan.receipt?.state, 'planned', JSON.stringify(plan))
  assert.equal(plan.request.fileOutput.format, 'png')
  const flags = ['--execute','--confirm-write',plan.planSha256]
  assert.equal(call('normal',flags,{projectPath,resultFile,windowId:3}).code,'INVALID_ARGUMENT')
  const marker = path.join(bin, 'shots')
  for (const mode of ['drift','ambiguous','switch','wrong','corrupt','normal']) {
    const reply = call(mode, flags)
    const reject = ['drift','ambiguous'].includes(mode)
    assert.equal(reply.receipt?.state, reject ? 'rejected' : mode === 'normal' ? 'dispatched' : 'unknown', JSON.stringify(reply))
    assert.equal(fs.existsSync(marker), !reject)
    if (!reject) {
      const file = fs.readFileSync(marker, 'utf8')
      assert.notEqual(file,resultFile)
      assert.equal(fs.existsSync(path.dirname(file)),false)
      fs.unlinkSync(marker)
    }
    assert.equal(fs.existsSync(resultFile), mode === 'normal')
  }
  assert.deepEqual(fs.readFileSync(resultFile),png)
  assert.equal(call('normal',flags).code,'INVALID_ARGUMENT')
})
