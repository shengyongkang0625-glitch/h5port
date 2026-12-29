// 可直接试玩的最小样例。创作时用所选引擎替换本文件。
;(function(){
 const hp=window.H5Port.connect({
  state:{tools:1,lit:0,best:0},
  persist:['best'],
  rewards:{charge:{intent:'item',field:'tools',amount:1,when:s=>s.tools===0&&hp.running}}
 })
 const s=hp.state,c=document.getElementById('game'),ctx=c.getContext('2d')
 const actions=()=>({
  start: !hp.running&&[195,450,240,66,()=>{s.tools=1;s.lit=0;hp.start()}],
  light:hp.running&&s.tools>0&&[195,450,240,66,()=>{s.tools--;s.lit+=1;s.best=Math.max(s.best,s.lit*hp.ops.multiplier);hp.save()}],
  charge:hp.can('charge')&&[195,548,240,66,()=>hp.claim('charge')],
  finish:hp.running&&[195,675,240,62,()=>hp.finish()]
 })
 hp.ui(c,390,844,actions)
 function draw(){
  ctx.fillStyle='#08182d';ctx.fillRect(0,0,390,844);ctx.textAlign='center';ctx.textBaseline='middle'
  ctx.font='bold 34px sans-serif';ctx.fillStyle='#aaf6c7';ctx.fillText('点亮灯塔',195,177)
  ctx.font='16px sans-serif';ctx.fillText(hp.ops.announcement||'海岸值班',195,110)
  ctx.fillStyle='#f2f8ff';ctx.fillText('已点亮 '+s.lit+'    燃料 '+s.tools+'    最高 '+s.best,195,360)
  for(let j=0;j<3;j++){ctx.fillStyle=j<s.lit?'#fde69b':'#294560';ctx.beginPath();ctx.arc(115+j*80,277,25,0,7);ctx.fill()}
  for(const [k,v] of Object.entries(actions()))if(v){
    const [x,y,w,h]=v;ctx.fillStyle=k==='charge'?'#ffdb93':'#86eac8';ctx.fillRect(x-w/2,y-h/2,w,h)
    ctx.fillStyle='#10333e';ctx.fillText(({start:'开始巡航',light:'点亮一盏灯',charge:'看广告补充一份燃料',finish:'结束巡航'})[k],x,y)
  }
  requestAnimationFrame(draw)
 }
 draw()
})()
