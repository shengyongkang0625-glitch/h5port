// 233 0.2.38 derives the write target from a read. Bind the returned game
// code or material row to the explicit input before allowing one write.
const base = 'https://developer-api.mgsapi.online/developer/game/'
const check = (ok) => {
  if (!ok) throw Error('Unexpected 233 request or target')
}

export function writeFetch(post, gameCode, [command, action, target]) {
  const sdk = command === 'game/sdk-switches' && action === 'set'
  const sharing = command === 'game/sharing' && ['enable', 'disable'].includes(action)
  const read = base + (sdk ? 'properties/queryGameSdkSwitches' : 'share/material/list')
  const write = base + (sdk ? 'properties/saveGameSdkSwitches' : 'share/material/switch')
  const poll = base + 'properties/queryGameSdkSwitchCheckResult'
  const matches = (code) => code === gameCode || (Number.isSafeInteger(code) && String(code) === gameCode)
  let next = read, id, task

  return async (url, options) => {
    check((sdk || sharing) && !!next && url === next && options?.method === 'POST')
    next = null
    const body = JSON.parse(options.body)
    if (url === read) {
      check(sdk ? matches(body.gameCode) :
        matches(body.condition?.gameCode) && body.condition.materialId === target)
    } else if (url === write) {
      check(sdk ? matches(body.gameCode) :
        body.id === id && body.status === (action === 'enable' ? 1 : 0))
    } else {
      check(sdk && !!task && body.taskId === task)
    }
    const response = await post(url, { ...options, redirect: 'error' })
    if (!response.ok) return response
    const { code, data } = await response.clone().json()
    if (Number(code) !== 200) return response
    if (url === read) {
      if (sdk) check(matches(data?.gameCode))
      else {
        const rows = data.dataList.filter((row) => row.materialId === target)
        check(rows.length === 1 && matches(rows[0].gameCode))
        id = rows[0].id
        check(Number.isSafeInteger(id) && id > 0)
      }
      next = write
    } else if (url === write) {
      check(data !== false && data?.success !== false && data?.ok !== false)
      if (sdk && typeof data === 'string' && data.trim()) {
        task = data.trim()
        next = poll
      }
    } else if (data?.status === 'PROCESSING') next = poll
    return response
  }
}

if (process.env.LIGHTFOLD_233_GAME_CODE !== undefined)
  globalThis.fetch = writeFetch(globalThis.fetch, process.env.LIGHTFOLD_233_GAME_CODE, process.argv.slice(2))
