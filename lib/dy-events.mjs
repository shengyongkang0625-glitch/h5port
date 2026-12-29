import fs from 'node:fs'
import path from 'node:path'
import { assert, hash, local, json } from './core.mjs'
import { current } from './store.mjs'

const gameplay = ['game_ready','game_start','serve','match_win','match_loss','game_finish','game_error','lobby_enter']
const incentive = ['reward_offer','reward_unavailable','reward_click','ad_request','ad_show','ad_reward','ad_skip','ad_error','reward_grant']
const allowed = [...gameplay,...incentive]
export function counters(values) {
  assert(values && typeof values === 'object' && !Array.isArray(values),'缺少事件计数')
  const obj = {}
  for (const name of allowed) {
    const n = Object.hasOwn(values,name) ? values[name] : 0
    assert(Number.isSafeInteger(n) && n>=0 && n<=100000000,'无效事件计数')
    obj[name] = n
  }
  return obj
}
const key = (p) => hash(JSON.stringify([p.cfg.id,p.cfg.channels.toutiao.appId,p.cfg.version]))
export function saveCheck(p, db, kind, sha, body) {
  assert(['ide','verification'].includes(kind) && /^[a-f0-9]{64}$/.test(sha),'缺少开发版摘要')
  db.exec('CREATE TABLE IF NOT EXISTS dy_checks (target TEXT, kind TEXT, sha TEXT, counts TEXT, PRIMARY KEY(target,kind))')
  db.prepare('INSERT OR REPLACE INTO dy_checks VALUES(?,?,?,?)').run(key(p),kind,sha,JSON.stringify(body))
}
function check(p,db,kind,sha) {
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='dy_checks'").get()) return null
  const row = db.prepare('SELECT sha,counts FROM dy_checks WHERE target=? AND kind=?').get(key(p),kind)
  if(!row || sha && row.sha!==sha) return null
  try {
    const body=JSON.parse(row.counts)
    if(kind==='ide')return counters(body)
    return verdict(body)
  } catch { return null }
}
function verdict(body) {
  assert(['hp_gameplay','hp_rewarded'].every(k=>['confirmed','pending','failed'].includes(body[k])) &&
    typeof body.at==='string' && new Date(body.at).toISOString()===body.at && Date.parse(body.at)<=Date.now(),
    '请填写后台核对时间及两个事件的结果')
  return {hp_gameplay:body.hp_gameplay,hp_rewarded:body.hp_rewarded,at:body.at}
}
export function dySummary(p,db,sha) {
  const app = p.cfg.channels.toutiao
  const preview = {session_start:0,...counters({}),matchedGrants:0}
  const rows = db.prepare("SELECT name,count(*) n FROM events WHERE channel='toutiao' AND source='preview' AND version=? GROUP BY name").all(p.cfg.version)
  for(const {name,n} of rows) if(name==='session_start'||allowed.includes(name)) preview[name]=n
  preview.matchedGrants = db.prepare(
    "SELECT COUNT(*) n FROM events g JOIN events r ON r.source=g.source AND r.channel=g.channel AND r.uid=g.uid AND r.version=g.version AND r.sid=g.sid AND r.attempt=g.attempt WHERE g.channel='toutiao' AND g.source='preview' AND g.version=? AND g.name='reward_grant' AND r.name='ad_reward'"
  ).get(p.cfg.version).n
  return {version:p.cfg.version,analytics:app.analytics===true,adsEnabled:current(db,'toutiao').ads,
    unitConfigured:!!app.adUnitId && app.adUnitId!=='local-test',preview,
    ide:check(p,db,'ide',sha),verification:check(p,db,'verification',sha)}
}

export async function dyEvents(p,db,opts) {
  const app=p.cfg.channels.toutiao
  assert(/^tt[A-Za-z0-9]{8,40}$/.test(app.appId),'请配置抖音小游戏 AppID')
  const {compile}=await import('./build.mjs')
  const {info}=compile(p,db,'toutiao')
  const schema={hp_gameplay:gameplay,hp_rewarded:incentive}
  if(opts.file) {
    const file=local(p.root,opts.file)
    const stat=fs.lstatSync(file)
    assert(stat.isFile() && stat.size<=4096,'仅接受项目内小于 4 KiB 的后台核对记录')
    const receipt=json(file)
    assert(app.analytics===true && receipt.appId===app.appId && receipt.version===p.cfg.version &&
      receipt.sha256===info.sha256,'埋点记录与当前游戏、版本或包摘要不匹配')
    const state=verdict(receipt)
    const found=db.prepare("SELECT at,body FROM uploads WHERE channel='toutiao' AND mode='live' AND status='uploaded' ORDER BY at DESC LIMIT 1").get()
    const latest=found && JSON.parse(found.body)
    assert(latest?.target===app.appId && latest?.version===p.cfg.version && latest?.sha256===info.sha256 &&
      Date.parse(state.at)>=Date.parse(found.at),'未找到对应的开发版上传记录，或核对时间早于上传')
    saveCheck(p,db,'verification',info.sha256,state)
  }
  return {command:'dy-events',game:p.cfg.id,channel:'toutiao',sha256:info.sha256,
    fields:{step:'string',build:'string'},schema,signals:info.signals,...dySummary(p,db,info.sha256),
    verificationSource:'抖音后台人工核对，未自动读取自定义事件。开发版、模拟器和模拟广告均不计入收入。'}
}

export async function playRewardTest(p,db,journey,record) {
  const {compile}=await import('./build.mjs')
  const {playMini}=await import('./play-mini.mjs')
  const {open,operate}=await import('./store.mjs')
  assert(p.cfg.portable && !p.cfg.channels.toutiao.project && !p.cfg.canvas && !p.cfg.canvasRoot,'奖励演练仅支持自动转换的抖音小游戏')
  const cfg=structuredClone(p.cfg)
  cfg.channels.toutiao={appId:'',adUnitId:'local-test'}
  const state=fs.mkdtempSync(path.join(p.state,'reward-sim-'))
  const q={...p,cfg,state},temp=open(q)
  let a
  try {
    operate(temp,'toutiao',{ads:true})
    a=compile(q,temp,'toutiao')
    assert(a.info.conversion && !a.info.conversion.rooms,'需要单机 H5')
  } finally {
    temp.close()
    fs.rmSync(state,{recursive:true,force:true})
  }
  // Keep the simulation in memory only. Neither the test unit nor a test ZIP reaches publish.
  a.dir=local(p.root,path.relative(p.root,path.join(p.state,'reward-tests',a.info.sha256)))
  fs.mkdirSync(a.dir,{recursive:true})
  const result=await playMini({...p,fixedBuild:new Map([['toutiao',a]])},db,journey,record)
  return {...result,simulation:true,realAd:false}
}
