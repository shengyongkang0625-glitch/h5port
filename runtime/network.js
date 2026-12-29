{
  const uidKey = 'hp-' + c.game + '-' + c.channel
  const random = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 14)
  let sid = random()
  let uid = random()
  try {
    if (c.mini) {
      uid = host.getStorageSync(uidKey) || uid
      host.setStorageSync(uidKey, uid)
    } else {
      uid = localStorage.getItem(uidKey) || uid
      localStorage.setItem(uidKey, uid)
    }
  } catch {}
  function request(path, data) {
    const url = c.endpoint + path,
      method = data ? 'POST' : 'GET'
    if (c.mini)
      return new Promise((resolve, reject) =>
        host.request({
          url,
          method,
          data,
          timeout: 3000,
          success: (r) => (r.statusCode === 200 ? resolve(r.data) : reject()),
          fail: reject,
        }),
      )
    return fetch(url, {
      method,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
      body: data ? JSON.stringify(data) : undefined,
    }).then((r) => r.json())
  }
  track = (name, attempt) => {
    if (name === 'game_ready') return
    if(name==='lobby_enter'&&c.lobby&&!c.mini){
      try{sessionStorage.setItem('hp-handoff:'+c.game+':'+c.channel,JSON.stringify({sid,uid,at:Date.now()}))}catch{}
    }
    const e = {
      name,
      id: random(),
      sid,
      uid,
      game: c.game,
      version: c.version,
      channel: c.channel,
      attempt,
    }
    try {
      request('/events', e).catch(() => {})
    } catch {}
  }
  if(!c.mini&&typeof window!=='undefined'&&window.addEventListener){
    let hits=0
    const report=()=>{if(hits++<10)track('game_error')}
    window.addEventListener('error',report)
    window.addEventListener('unhandledrejection',report)
  }
  let entered=false
  if(c.lobby&&!c.mini&&location.pathname.endsWith('/hp-play.html')){
    try{
      const key='hp-entry:'+c.game+':'+c.channel
      const at=Number(sessionStorage.getItem(key))
      sessionStorage.removeItem(key)
      const handoff='hp-handoff:'+c.game+':'+c.channel
      const token=JSON.parse(sessionStorage.getItem(handoff)||'null')
      sessionStorage.removeItem(handoff)
      entered=at>0&&Date.now()-at>=0&&Date.now()-at<30000&&token?.uid===uid&&Math.abs(token.at-at)<2000&&/^[a-z0-9-]{1,80}$/.test(token.sid)
      if(entered)sid=token.sid
    }catch{}
  }
  if(!entered)track('session_start')
  ready = Promise.race([
    Promise.resolve().then(() => request('/config/' + c.game + '/' + c.channel)),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ])
    .then((next) => {
      if (
        next &&
        typeof next.announcement === 'string' &&
        Number.isInteger(next.multiplier) &&
        next.multiplier >= 1 &&
        next.multiplier <= 10 &&
        typeof next.ads === 'boolean'
      ) {
        ops.announcement = next.announcement
        ops.multiplier = next.multiplier
        ops.ads = (c.simulate || c.ops.ads) && next.ads
      }
    })
    .catch(() => {})
}
