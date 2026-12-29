import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {spawnSync} from 'node:child_process'
import {home, day, dateBefore} from '../lib/core.mjs'
import {scripts} from '../lib/convert.mjs'
import {compatibilityNote} from '../lib/easy-report.mjs'
import {compareGrids, frameGrid} from '../lib/frame-review.mjs'
import {dataCommand, dataText} from '../lib/data.mjs'
import {PNG} from 'pngjs'

function trial(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-new-'))
  t.after(() => fs.rmSync(cwd, {recursive:true, force:true}))
  const cli = (...args) => spawnSync(process.execPath,[path.join(home,'bin/lightfold.mjs'),...args,'--json'], {
    encoding:'utf8',timeout:60000,cwd
  })
  return {cwd,cli}
}
test('首次接入样例默认不运行，静态中英文报告、摘要和真实 ZIP 同批生成', async t=>{
  const {cwd,cli}=trial(t)
  const res=cli('init','--example','--name','排查项目 <不可分享>')
  assert.equal(res.status,0,res.stderr)
  const r=JSON.parse(res.stdout)
  const root=path.join(cwd,r.root)
  assert.equal(r.root,'harbor-port')
  assert.equal(r.input,'html')
  assert.deepEqual(r.summary,{requested:4,built:4,blocked:0,rendered:0})
  assert.equal(r.verifiedLocally,false)
  for(const file of [r.comparison,r.comparisonEnglish]){
    const html=fs.readFileSync(path.join(root,file),'utf8')
    assert.doesNotMatch(html,/<script|<img|<iframe|<不可分享>|https?:/i)
    assert.match(html,/<title>[^<]*Lightfold<\/title>/)
    assert.match(html,/lightfold check --verify/)
    assert.match(html,/&lt;不可分享&gt;/)
    for(const row of r.items){
      assert.equal(fs.statSync(path.join(root,row.package)).size,row.bytes)
      assert.ok(html.includes('href="'+row.channel+'.zip"'))
    }
  }
  assert.doesNotMatch(fs.readFileSync(path.join(root,r.feedback),'utf8'),/排查项目|不可分享|harbor|\.png/)
  assert.equal(cli('init','--example','x.html').status,1)
  assert.equal(cli('publish','--example').status,1)
  assert.equal(cli('init','--example').status,1)
  const preview=await dataCommand([],{root,source:'preview'})
  assert.equal(preview.end,day())
  const live=await dataCommand([],{root,online:true},()=>assert.fail('unbound'))
  assert.equal(live.end,dateBefore(1))
  assert.equal(live.queryCoverage.skipped.length,4)
  assert.equal(live.queryCoverage.completed,0)
  assert.match(dataText(live), /已尝试 0\/4/)
  assert.doesNotMatch(dataText(live),/上期 缺报 0\//)
  assert.match(dataText(live),/上期 缺报 7 天（已报 0\/7 天）/)
})
test('兼容性摘要拒绝透传路径、项目名、内部诊断、版本或未知渠道',()=>{
  const secret='PRIVATE'
  const note=compatibilityNote({ game:secret,items:[{channel:'taptap',status:'built',startup:{status:secret,screenshot:secret},reason:secret,review:[secret]}, {channel:secret}]},secret)
  assert.doesNotMatch(note,/PRIVATE/)
  assert.match(note,/TapTap \| built \| not run/)
})
test('省略 body 的有效 HTML 不把文档声明或标题绘制到画面上',()=>{
  const page=fs.readFileSync(path.join(home,'starter/harbor.html'),'utf8')
  const result=scripts(new Map([['index.html',Buffer.from(page)]]),[],[])
  assert.match(result.body.trim(),/^<canvas/)
  assert.doesNotMatch(result.body,/<title|<html|<!doctype|<meta/i)
})
test('同色和轻微噪声不报错，大片偏移只触发人工检查',()=>{
  const grid=(n)=>{
    const png=new PNG({width:32,height:32})
    for(let i=0;i<png.data.length;i+=4){
      png.data[i]=i<n*4 ? 240:20
      png.data[i+3]=255
    }
    return frameGrid(PNG.sync.write(png))
  }
  const a=grid(0)
  assert.equal(compareGrids(a,a).changedCells,0)
  assert.equal(compareGrids(a,grid(1)).needsReview,false)
  assert.deepEqual(compareGrids(a,grid(512)),{changedCells:128,totalCells:256,needsReview:true})
})
test('样例从四个 ZIP 实际截图，模拟宿主与网页基准无明显偏移', {skip: process.env.H5PORT_TEST_CHROME!=='1'},t=>{
  const {cli}=trial(t)
  const r=cli('init','--example','--verify')
  assert.equal(r.status,0,r.stderr)
  const report=JSON.parse(r.stdout)
  assert.equal(report.summary.rendered,4)
  for(const row of report.items.slice(1)){
    assert.equal(row.frameComparison.reference,'taptap')
    assert.equal(row.frameComparison.needsReview,false)
  }
})

test('样例点按路线可用，双端扫描各有从工作目录可打开的图', {skip: process.env.H5PORT_TEST_CHROME!=='1'},t=>{
  const {cwd,cli}=trial(t)
  assert.equal(cli('init','--example').status,0)
  for (const [cmd,to] of [['smoke','taptap,bilibili'],['play-mini','wechat,toutiao']]){
    const r=cli(cmd,'--root','harbor-port','--to',to,'--journey','tap.json')
    assert.equal(r.status,0,r.stderr+r.stdout.slice(0,150))
    assert.equal(JSON.parse(r.stdout).ok,true)
  }
  const scan=cli('earn','scan','--root','harbor-port','--to','wechat,toutiao')
  const result=JSON.parse(scan.stdout)
  assert.deepEqual(result.items.map((i)=>i.channel),['wechat','toutiao'])
  for (const row of result.items) {
    assert.equal(row.ok,true)
    assert.ok(fs.existsSync(path.resolve(cwd,row.view.screenshot)))
    assert.ok(row.view.screenshot.includes(row.channel))
  }
})
