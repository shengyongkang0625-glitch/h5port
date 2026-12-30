{
  let busy = false,
    video = null,
    retired = false
  canReward = () => {
    try {
      return !!(
        ops.ads &&
        (c.unit !== 'local-test' || host?.__LightfoldSimulation === true) &&
        !retired &&
        ((!c.mini && c.simulate) || (typeof host?.createRewardedVideoAd === 'function' && (!c.mini || c.unit)))
      )
    } catch {
      return false
    }
  }
  rewarded = async () => {
    if (busy || !canReward()) return { granted: false, reason: busy ? 'busy' : 'disabled' }
    busy = true
    const attempt = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
    const expiresAt = Date.now() + 120000
    track('ad_request', attempt)
    return new Promise((resolve) => {
      let ad,
        simulation = false,
        ended = false,
        requested = false,
        shown = false,
        closed
      // A suspended game may receive callbacks before its overdue timer fires.
      function live() {
        if (!ended && Date.now() >= expiresAt) finish('timeout')
        return !ended
      }
      function show() {
        if (live() && !shown) {
          shown = true
          track('ad_show', attempt)
          if (closed) finish(closed)
        }
      }
      function error() {
        if (live()) finish('error')
      }
      function close(result) {
        if (!live() || !requested || closed) return
        try {
          const complete =
            c.channel === 'kuaishou' && typeof result?.count === 'number'
              ? result.count > 0
              : result?.isEnded === true
          closed = complete ? 'reward' : 'skip'
          // Some SDKs close synchronously and then reject show(). Require both signals.
          if (shown) finish(closed)
        } catch {
          error()
        }
      }
      function play(loaded) {
        if (!live() || requested) return
        if (loaded === false) return error()
        requested = true
        try {
          Promise.resolve(ad.show()).then((ok) => (ok === false ? error() : show()), error)
        } catch {
          error()
        }
      }
      async function destroy(timedOut) {
        try {
          if (typeof ad?.destroy !== 'function') return
          const result = await ad.destroy()
          // A timed-out singleton must not resume until destruction is confirmed.
          if (timedOut && result !== false) retired = false
        } catch {}
      }
      function finish(reason) {
        if (ended) return
        ended = true
        clearTimeout(timer)
        if (Date.now() >= expiresAt) reason = 'timeout'
        try {
          ad?.offClose?.(close)
        } catch {}
        try {
          ad?.offError?.(error)
        } catch {}
        if (reason === 'timeout') {
          retired = true
          video = null
          destroy(true)
        } else if (ad && ad !== video) destroy(false)
        track(reason === 'reward' ? 'ad_reward' : reason === 'skip' ? 'ad_skip' : 'ad_error', attempt)
        if (simulation && reason === 'reward') c.simulate = true
        busy = false
        resolve({ granted: reason === 'reward', reason, attempt })
      }
      const timer = setTimeout(() => finish('timeout'), 120000)
      try {
        /* SIMULATE */
        simulation = c.mini && host?.__LightfoldSimulation === true
        ad = video || host.createRewardedVideoAd(c.mini ? { adUnitId: c.unit } : { orientation: c.orientation })
        const quick = c.channel === 'quickgame'
        // Only reuse an instance if its per-attempt listeners can be removed.
        if (!quick && typeof ad.offClose === 'function' && typeof ad.offError === 'function') video = ad
        ad.onError(error)
        if (!live()) return
        ad.onClose(close)
        if (!live()) return
        if (quick) ad.onLoad(play)
        else if (c.channel === 'toutiao' && video) play()
        else Promise.resolve(ad.load()).then(play, error)
      } catch {
        error()
      }
    })
  }
}
