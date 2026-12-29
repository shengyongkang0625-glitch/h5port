(function(){
 const cfg=/* CONFIG */null, port=window.H5Port
 const el=k=>document.getElementById(k)
 const enter=el('enter'), button=el('reward')
 document.title=document.querySelector('h1').textContent=cfg.name
 const key='h5p-badge:'+cfg.game+':'+port.channel+(cfg.preview?':preview':':prod')
 const today=()=>new Date(Date.now()+28800000).toISOString().slice(0,10)
 function load(){
   const v=JSON.parse(localStorage.getItem(key)||'null')
   return Number.isSafeInteger(v?.count)&&v.count>=0?v:{count:0}
 }
 let busy=false, entered=false
 enter.addEventListener('click',e=>{
   if(busy||entered){e.preventDefault();return}
   entered=true
   port.track('lobby_enter')
   try{sessionStorage.setItem('hp-entry:'+cfg.game+':'+port.channel,String(Date.now()))}catch{}
 })
 function draw(){
   el('notice').textContent=port.ops.announcement
   button.hidden=true
   try{
     const v=load()
     if(v.count>0){
       el('balance').hidden=false
       el('balance').textContent='星光徽章 × '+v.count
       el('star').setAttribute('fill','#ffd382')
     }
     if(!port.canReward())return
     el('test').hidden=!cfg.preview
     el('detail').hidden=false
     if(v.day===today()){
       el('note').textContent='今天已领取，明天再来'
       return
     }
     button.hidden=false
     button.textContent='自愿看完视频领 '+port.ops.multiplier+' 枚星光徽章'
   }catch{el('note').textContent='本机无法读取徽章，可直接进入游戏'}
 }
 button.onclick=async()=>{
   if(busy||entered||!port.canReward())return
   busy=true
   enter.setAttribute('aria-disabled','true')
   button.disabled=true
   try{
     if(load().day===today())return
     localStorage.setItem(key,JSON.stringify(load()))
     const n=port.ops.multiplier
     const result=await port.rewarded()
     if(!result.granted||!result.attempt){
       el('note').textContent=result.reason==='skip'?'已跳过，没有发放徽章':'视频暂不可用，可直接进入游戏'
       return
     }
     const current=load()
     if(current.day===today()||current.attempt===result.attempt)return
     localStorage.setItem(key,JSON.stringify({day:today(),count:current.count+n,attempt:result.attempt}))
     if(load().attempt===result.attempt)port.track('reward_grant',result.attempt)
   }catch{el('note').textContent='徽章未保存，可直接进入游戏'}
   finally{busy=false;enter.removeAttribute('aria-disabled');button.disabled=false;draw()}
 }
 port.ready.then(draw).catch(()=>{})
})()
