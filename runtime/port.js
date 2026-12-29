// Embedded in the channel build. The compiler strips optional transports and ad providers.
function createPort(c, host) {
  const ops = Object.assign({}, c.ops)
  const now = Date.now()
  const activity = c.campaigns.find((e) => e.starts <= now && now < e.ends)
  if (activity) {
    ops.announcement = activity.note
    ops.multiplier = activity.multiplier
  }
  let track = () => {},
    ready = Promise.resolve(),
    canReward = () => false
  let rewarded = async () => ({ granted: false, reason: 'disabled' })
  /* NETWORK */
  /* DY_ANALYTICS */
  let listener
  const post = track
  track = (name, id) => {
    // Diagnostics must not interrupt a game action or strand an ad request.
    try {
      listener?.(name, id)?.catch?.(() => {})
    } catch {}
    try {
      return post(name, id)
    } catch {}
  }
  function observe(fn) {
    listener = fn
  }
  /* REWARDED */
  // The ad adapter reports playback. Only the game can confirm a business grant.
  const consumed = new Set(),
    attempts = new Set(),
    play = rewarded
  let awaitingGrant = false
  // Keep the legacy playback entry locked during the game's confirmation too.
  rewarded = () => (awaitingGrant ? Promise.resolve({ granted: false, reason: 'busy' }) : play())
  async function reward(intent, key, commit) {
    let receipt
    const deny = (reason) => ({ granted: false, reason, receipt })
    if (
      !['revive', 'double', 'item'].includes(intent) ||
      typeof key !== 'string' ||
      !/^[a-zA-Z0-9_.:-]{1,128}$/.test(key) ||
      typeof commit !== 'function'
    )
      return deny('invalid')
    const slot = intent + ':' + key
    if (consumed.has(slot)) return deny('duplicate')
    if (awaitingGrant) return deny('busy')
    awaitingGrant = true
    let timer
    try {
      const ad = await play()
      if (!ad.granted || ad.reason !== 'reward' || !ad.attempt) return deny(ad.reason || 'error')
      if (attempts.has(ad.attempt)) return deny('duplicate')
      // A lost acknowledgement may follow a successful write. Don't replay the mutation.
      consumed.add(slot)
      attempts.add(ad.attempt)
      const issuedAt = Date.now(),
        ttl = 60000
      receipt = Object.freeze({
        game: c.game,
        channel: c.channel,
        version: c.version,
        intent,
        key,
        attempt: ad.attempt,
        issuedAt,
        expiresAt: issuedAt + ttl,
        source: c.simulate ? 'simulation' : 'client',
        verified: false,
      })
      const expired = {}
      const deadline = new Promise((resolve) => {
        timer = setTimeout(() => resolve(expired), ttl)
      })
      const confirmation = await Promise.race([commit(receipt), deadline])
      if (confirmation === expired || Date.now() >= receipt.expiresAt) return deny('expired')
      if (confirmation !== true) return deny('declined')
      try {
        track('reward_grant', receipt.attempt)
      } catch {}
      return { granted: true, reason: 'granted', receipt }
    } catch {
      return deny(receipt ? 'commit_error' : 'error')
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      awaitingGrant = false
    }
  }
  return { channel: c.channel, version: c.version, ops, track, observe, canReward, rewarded, reward, ready }
}
