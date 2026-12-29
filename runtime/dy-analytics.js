// Optional Douyin event dimensions. The session token, receipt and save never leave this adapter.
{
  const gameplay = ['game_ready', 'game_start', 'serve', 'match_win', 'match_loss', 'game_finish', 'game_error', 'lobby_enter']
  const incentives = ['reward_offer', 'reward_unavailable', 'reward_click', 'ad_request', 'ad_show', 'ad_reward', 'ad_skip', 'ad_error', 'reward_grant']
  const counts = Object.create(null)
  const previous = track
  const simulated = c.simulate || host.__H5PortSimulation === true || c.unit === 'local-test'
  let ide = false
  try {
    ide = /^(devtools|simulator|ide)$/i.test(host.getSystemInfoSync?.().platform || '')
  } catch {}
  // Only the official simulator records a diagnostic counter. Reset on every launch.
  const key = 'hp:dy:events:' + c.game + ':' + c.version
  const session = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12)
  const save = () => {
    try { host.setStorageSync(key, JSON.stringify({ session, counts })) } catch {}
  }
  if (ide && !simulated) save()
  track = (step, attempt) => {
    const kind = gameplay.includes(step) ? 'hp_gameplay' : incentives.includes(step) ? 'hp_rewarded' : ''
    if (kind) {
      counts[step] = (counts[step] || 0) + 1
      if (!simulated && ide) save()
      else if (!simulated) {
        try { host.reportAnalytics(kind, { step, build: c.version }) } catch {}
      }
    }
    return previous(step, attempt)
  }
}
