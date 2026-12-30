{
  const uidKey = 'hp-' + c.game + '-' + c.channel
  const random = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 14)
  const sid = random()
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
  track('session_start')
  ready = Promise.race([
    Promise.resolve().then(() => request('/config/' + c.game + '/' + c.channel)),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ])
    .then((next) => {
      if (typeof next?.ads === 'boolean') ops.ads = (c.simulate || c.ops.ads) && next.ads
    })
    .catch(() => {})
}
