{
  let supported = false,
    locked = false
  const cg = c.channel === 'crazygames'
  const api = cg ? window.CrazyGames?.SDK : window.MetaH5Ad
  const prior = track
  const h5 = c.channel === 'game4399'
  const poki = c.channel === 'poki'
  if (poki) {
    const pk = window.PokiSDK
    ready = Promise.resolve()
      .then(() => pk.init())
      .then(() => {
        supported = true
      })
      .catch(() => {})
    track = (name, attempt) => {
      prior(name, attempt)
      if (!supported) return
      if (name === 'game_start') pk.gameplayStart()
      if (name === 'game_finish') pk.gameplayStop()
      if (name === 'game_ready') pk.gameLoadingFinished()
    }
  } else if (h5) {
    supported = true
  } else if (cg) {
    ready = Promise.all([ready, Promise.resolve().then(() => api.init())])
      .then(() => {
        supported = true
      })
      .catch(() => {})
    track = (name, attempt) => {
      prior(name, attempt)
      if (!supported) return
      if (name === 'game_start') api.game.gameplayStart()
      if (name === 'game_finish') api.game.gameplayStop()
    }
  } else if (api && c.ops.ads) {
    ready = Promise.all([
      ready,
      new Promise((resolve) => {
        const timer = setTimeout(resolve, 2500)
        api.isAdSupport(1, (r) => {
          supported = r?.code === 0 && r?.data === 1
          clearTimeout(timer)
          resolve()
        })
      }),
    ]).catch(() => {})
  }
  canReward = () => !!(ops.ads && supported && (!h5 || window.h5api?.playAd))
  rewarded = () => {
    if (!canReward() || locked)
      return Promise.resolve({ granted: false, reason: locked ? 'busy' : 'disabled' })
    locked = true
    const attempt = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
    track('ad_request', attempt)
    return new Promise((resolve) => {
      let ended = false,
        shown = false
      function show() {
        if (!ended && !shown) {
          shown = true
          track('ad_show', attempt)
        }
      }
      function finish(reason) {
        if (ended) return
        if (reason === 'reward') show()
        ended = true
        locked = false
        clearTimeout(timer)
        track(reason === 'reward' ? 'ad_reward' : reason === 'skip' ? 'ad_skip' : 'ad_error', attempt)
        resolve({ granted: reason === 'reward', reason, attempt })
      }
      const timer = setTimeout(() => finish('timeout'), 120000)
      try {
        if (poki)
          window.PokiSDK.rewardedBreak(show)
            .then((ok) => finish(ok === true ? 'reward' : 'skip'))
            .catch(() => finish('error'))
        else if (h5)
          window.h5api.playAd((r) =>
            r?.code === 10000 ? show() : finish(r?.code === 10001 ? 'reward' : 'error'),
          )
        else if (cg)
          api.ad.requestAd('rewarded', {
            adStarted: show,
            adFinished: () => finish('reward'),
            adError: () => finish('error'),
          })
        else
          api.showAd(1, (r) => {
            if (
              r?.code !== 0 ||
              (r.adType ?? r.data?.type) !== 1 ||
              (r.data?.type != null && r.data.type !== 1)
            )
              return finish('error')
            switch (r.data?.status) {
              case 0:
                show()
                break
              case 3:
                break
              case 1:
              case 2:
                finish('skip')
                break
              case 4:
                finish('reward')
                break
              default:
                finish('error')
            }
          })
      } catch {
        finish('error')
      }
    })
  }
}
