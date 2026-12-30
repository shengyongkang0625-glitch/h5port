import fs from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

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


const api = 'https://developer-api.mgsapi.online/developer/'
const ai = api + 'open/ai/'
const list = ai + 'game/list'
const qr = api + 'v1/review/test/init'
const ticket = ai + 'oss/getToken'
const review = ai + 'game/arraign'
const update = ai + 'game/update'
const official = /^https:\/\/(?:[a-z0-9-]+\.)*233leyuan\.com\/[!-~]+$/i
const endpoint = /^oss-[a-z0-9-]+\.aliyuncs\.com$/
const safeUrl = (value) => {
  check(typeof value === 'string' && value.length <= 2048 && !value.includes('\\') &&
    (official.test(value) || /^https:\/\/[a-z0-9-]+\.oss-[a-z0-9-]+\.aliyuncs\.com\/[!-~]+$/.test(value)))
  return value
}

export function qrLink(value) {
  check(official.test(safeUrl(value)) && value.length <= 1024)
  return value
}

// The native client treats non-URL metadata as a local filename. Supply only
// validated platform fields, before it can read a path or upload an asset.
function metadata(game) {
  const { name, material, properties, revenueTypes, gameCategory, ageAppropriateInfo } = game
  check(Array.isArray(properties) && properties.length === 1 && properties[0]?.type === 1)
  check(Array.isArray(revenueTypes) && revenueTypes.every((x) => [0, 1, 2].includes(x)) &&
    new Set(revenueTypes).size === revenueTypes.length && (!revenueTypes.includes(0) || revenueTypes.length === 1))
  const { icon, snapshots, description, brief, cover2, cover, recommendation, video } = material
  check([name, description, brief].every((v) => typeof v === 'string' && v.trim()))
  check(Array.isArray(snapshots) && [4, 5].includes(snapshots.length))
  const clean = {
    icon: safeUrl(icon), snapshots: snapshots.map(safeUrl), description, brief, cover2: safeUrl(cover2),
    video: { video: safeUrl(video.video), cover: safeUrl(video.cover) },
  }
  if (cover) clean.cover = safeUrl(cover)
  if (recommendation) {
    check(typeof recommendation === 'string')
    clean.recommendation = recommendation
  }
  const out = { name, properties: [{ type: 1 }], material: clean, revenueTypes }
  if (gameCategory != null) {
    check(Number.isSafeInteger(gameCategory))
    out.gameCategory = gameCategory
  }
  if (ageAppropriateInfo) {
    const { ageClass, screenshot } = ageAppropriateInfo
    check(['NONE', 'EIGHT', 'TWELVE', 'SIXTEEN', 'EIGHTEEN'].includes(ageClass))
    out.ageAppropriateInfo = { ageClass, ...(screenshot && { screenshot: safeUrl(screenshot) }) }
  }
  return out
}

export function approvedGame(rows, gameCode, gameVersion, operation) {
  check(Array.isArray(rows) && rows.length <= 100)
  const found = rows.filter((row) => String(row.code) === gameCode)
  check(found.length === 1)
  const game = found[0]
  check((!game.version || !game.upgradeVersion || game.version === game.upgradeVersion) &&
    (typeof game.code === 'string' || Number.isSafeInteger(game.code)) &&
    (game.version || game.upgradeVersion) === gameVersion)
  const out = { code: gameCode, version: gameVersion }
  if (operation === 'game/update' || operation === 'upload-build') {
    check(Array.isArray(game.gameMarks) && game.gameMarks.includes(1024) && !game.gameMarks.includes(2))
    out.gameMarks = [1024]
    if (operation === 'game/update') Object.assign(out, metadata(game))
  }
  return out
}

function ossTarget(data) {
  const { bucket, domain } = data
  check([bucket, data.key, data.endPointDomain || data.endpointDomain, data.accessKeyId, data.securityToken,
    data.accessKeySecret].every((v) => typeof v === 'string' && v.trim()))
  const host = String(data.endPointDomain || data.endpointDomain).replace(/^\/+/, '')
  const key = String(data.key).replace(/^\/+/, '')
  check(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) && endpoint.test(host) &&
    /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.zip$/i.test(key))
  const url = safeUrl(data.url || (data.protocol || 'https://') + domain + '/' + key)
  check(!/[?#]/.test(url) && new URL(url).pathname === '/' + key)
  return 'https://' + bucket + '.' + host + '/' + key
}

export function versionFetch(post, command, { gameCode, gameVersion, operation, bytes, expected, manifest, step = () => {} }) {
  const uploading = ['upload-build', 'game/update'].includes(operation)
  let next = command === 'upload-build' && uploading ? ticket :
    command === 'game/test-qrcode' && operation === command ? qr :
      command === 'game/list' || (operation === command && ['game/arraign', 'game/update'].includes(command)) ? list : null
  let put, reviewed = false
  return async (url, options) => {
    check(next && url === next)
    next = null
    if (url === put) {
      check(options.method === 'PUT' && options.headers['Content-Type'] === 'application/zip' &&
        options.headers['Content-Length'] === bytes && !Object.hasOwn(options.headers, 'token'))
      return post(url, { ...options, redirect: 'error' })
    }
    check(options.method === 'POST')
    const body = JSON.parse(options.body)
    if (url === list) check(isDeepStrictEqual(body, { pageSize: 100, offset: 1, condition: {} }))
    else if (url === ticket) check(isDeepStrictEqual(body, { suffix: '.zip' }))
    else if (url === update) {
      const { code, version, gameMarks, ...fields } = expected
      const material = { ...fields.material, updateDescription: manifest.updateDescription }
      const packageInfo = { type: 2, url: safeUrl(manifest.bundleUrl), isLandscape: manifest.isLandscape }
      check(isDeepStrictEqual(body, { ...fields, material, packageInfo, gameCode, upgradeVersion: gameVersion }))
    } else check(isDeepStrictEqual(body, { gameCode, gameVersion }))
    const response = await post(url, { ...options, redirect: 'error' })
    check(response.ok)
    const raw = await response.clone().json()
    const { data } = raw
    check([200, '200'].includes(raw.code) && [raw, data].every((part) =>
      part !== false && part?.ok !== false && part?.success !== false && !part?.error &&
      !/^(failed|failure|error|rejected)$/i.test(part?.status)))
    if (url === list) {
      const row = approvedGame(data.dataList, gameCode, gameVersion, operation)
      if (command === 'game/update') {
        check(isDeepStrictEqual(row, expected))
        next = update
        step(3)
      } else if (command === 'game/arraign' && !reviewed) {
        next = review
        step(1)
      }
      return Response.json({ code: 200, data: { dataList: [row] } })
    }
    if (url === ticket) next = put = ossTarget(data)
    else {
      check((data?.gameCode == null || ((typeof data.gameCode === 'string' || Number.isSafeInteger(data.gameCode)) &&
          String(data.gameCode) === gameCode)) && (data?.version == null || data.version === gameVersion) &&
        (data?.gameVersion == null || data.gameVersion === gameVersion) &&
        (data?.upgradeVersion == null || data.upgradeVersion === gameVersion))
      if (url === review) {
        step(2)
        reviewed = true
        next = list
      }
      if (url === qr) qrLink(data.url)
      if (url === update) check(String(data.gameCode) === gameCode && data.upgradeVersion === gameVersion)
    }
    return response
  }
}

const gameVersion = process.env.LIGHTFOLD_233_VERSION
const gameCode = process.env.LIGHTFOLD_233_GAME_CODE
if (gameCode !== undefined && /(?:^|[\\/])233\.cjs$/.test(process.argv[1])) {
  const [command] = process.argv.slice(2)
  const read = (name) => JSON.parse(fs.readFileSync(name, 'utf8'))
  globalThis.fetch = gameVersion === undefined
    ? writeFetch(globalThis.fetch, gameCode, process.argv.slice(2))
    : versionFetch(globalThis.fetch, command, {
        gameCode, gameVersion, operation: process.env.LIGHTFOLD_233_OPERATION, bytes: process.env.LIGHTFOLD_233_BYTES,
        step: (count) => fs.writeFileSync('verified-step', String(count)),
        ...(command === 'game/update' && { expected: read('expected.json'), manifest: read('publish.json') }),
      })
}
