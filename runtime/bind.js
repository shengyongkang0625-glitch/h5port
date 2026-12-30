(function(port,selectors){
 let running=false,last=false
 const visible=s=>{
   try{
     const node=document.querySelector(s)
     return !!(node&&node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden')
   }catch{return false}
 }
 const finish=()=>{
   if(!running)return
   running=false
   port.track('game_finish')
 }
 function check(){
   if(!selectors?.finishVisible)return
   const isOn=visible(selectors.finishVisible)
   if(isOn&&!last)finish()
   last=isOn
 }
 const start=()=>{
   check()
   if(running)return
   running=true
   port.track('game_start')
 }
 window.addEventListener('lightfold:start',start)
 window.addEventListener('lightfold:finish',finish)
 if(selectors?.startClick)document.addEventListener('click',e=>{
   try{if(e.target.closest?.(selectors.startClick))start()}catch{}
 },true)
 if(selectors?.finishVisible) {
   if(typeof MutationObserver!=='undefined'){
     let pending=false
     new MutationObserver(()=>{
       if(pending||!running)return
       pending=true
       queueMicrotask(()=>{pending=false;check()})
     }).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden','style','aria-hidden','open']})
   }
   setInterval(()=>{if(running)check()},300)
 }
})(window.Lightfold,/* SELECTORS */null)
