import fs from 'node:fs'
import path from 'node:path'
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
const create = ai + 'game/create'
const newVersion = ai + 'game/create/version'
const saves = new Map([
  ['game/update', update], ['game/submit', update], ['publish', update],
  ['game/create', create], ['game/create/version', newVersion],
])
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
  if (saves.has(operation) || operation === 'upload-build') {
    check(Array.isArray(game.gameMarks) && game.gameMarks.includes(1024) && !game.gameMarks.includes(2))
    out.gameMarks = [1024]
    if (saves.has(operation)) Object.assign(out, metadata(game))
  }
  return out
}

function ossTarget(data, suffix = '.zip') {
  const { bucket, domain } = data
  check([bucket, data.key, data.endPointDomain || data.endpointDomain, data.accessKeyId, data.securityToken,
    data.accessKeySecret].every((v) => typeof v === 'string' && v.trim()))
  const host = String(data.endPointDomain || data.endpointDomain).replace(/^\/+/, '')
  const key = String(data.key).replace(/^\/+/, '')
  check(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) && endpoint.test(host) &&
    /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+$/.test(key) && key.toLowerCase().endsWith(suffix))
  const url = safeUrl(data.url || (data.protocol || 'https://') + domain + '/' + key)
  check(!/[?#]/.test(url) && new URL(url).pathname === '/' + key)
  return { put: 'https://' + bucket + '.' + host + '/' + key, url }
}

async function success(response) {
  check(response.ok)
  const raw = await response.clone().json()
  check([200, '200'].includes(raw.code) && [raw, raw.data].every((part) =>
    part !== false && part?.ok !== false && part?.success !== false && !part?.error && !part?.errors?.length &&
    !/^(failed|failure|error|rejected)$/i.test(part?.status)))
  return raw.data
}

const matches = (value, id) => (typeof value === 'string' || Number.isSafeInteger(value)) && String(value) === id
const shareList = base + 'share/material/list'

// The official update resolves materialId to an internal row id, then uploads
// an image. Bind both the id and the provider-issued URL before saving.
export function sharingFetch(post, { gameCode, materialId, title, marker, action, mode, bytes, suffix,
    saved, save, verify, step = () => {} }) {
  const creating = action === 'create'
  check((creating || action === 'update') && ['.png', '.jpg', '.jpeg'].includes(suffix))
  const route = base + 'share/material/' + action
  const target = { gameCode, materialId }
  let next = mode === 'list' || !creating ? shareList : ticket
  let id, upload
  return async (url, options) => {
    check(next && url === next)
    next = null
    if (url === upload?.put) {
      check(options.method === 'PUT' && options.headers['Content-Type'] === (suffix === '.png' ? 'image/png' : 'image/jpeg') &&
        options.headers['Content-Length'] === bytes && !Object.hasOwn(options.headers, 'token'))
      const response = await post(url, { ...options, redirect: 'error' })
      check(response.ok)
      step(2)
      next = route
      return response
    }
    check(options.method === 'POST')
    const expected = url === shareList ? { offset: 1, pageSize: 10, condition: target }
      : url === ticket ? { suffix } : { title, marker, image: upload.url, ...(creating ? target : { id }) }
    check(isDeepStrictEqual(JSON.parse(options.body), expected))
    const response = await post(url, { ...options, redirect: 'error' })
    const data = await success(response)
    if (url === shareList) {
      const rows = data.dataList
      check(Array.isArray(rows) && [data.totalCount, data.total].every((n) => n == null || n === rows.length))
      if (creating && !saved) {
        check(rows.length === 0)
        return response
      }
      const row = rows[0]
      check(rows.length === 1 && row.materialId === materialId && matches(row.gameCode, gameCode) &&
        Number.isSafeInteger(row.id) && row.id > 0)
      if (saved) {
        check((saved.id == null || saved.id === row.id) && row.title === title && row.image === saved.image &&
          row.marker === marker && [0, 1, 2].includes(row.auditStatus) && [0, 1].includes(row.status))
        verify({ auditStatus: row.auditStatus, status: row.status })
      } else {
        id = row.id
        step(1)
        next = ticket
      }
    } else if (url === ticket) {
      upload = ossTarget(data, suffix)
      next = upload.put
    } else {
      check((data?.gameCode == null || matches(data.gameCode, gameCode)) &&
        (data?.materialId == null || data.materialId === materialId) &&
        (data?.id == null || (Number.isSafeInteger(data.id) && data.id > 0 && (creating || data.id === id))))
      save({ id: id ?? data?.id, image: upload.url })
      step(3)
    }
    return response
  }
}

export function versionFetch(post, command, { gameCode, gameVersion, operation, bytes, expected, manifest,
    readback, step = () => {} }) {
  const route = saves.get(operation)
  const uploading = operation === 'upload-build' || route
  let next = command === 'upload-build' && uploading ? ticket :
    command === 'game/list' ? list :
      operation !== command ? null : command === 'game/test-qrcode' ? qr :
        route === create ? create : route || command === 'game/arraign' ? list : null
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
    else if (url === route) {
      const { code, version, gameMarks, ...fields } = expected
      const material = { ...fields.material, updateDescription: manifest.updateDescription }
      const packageInfo = { type: 2, url: safeUrl(manifest.bundleUrl), isLandscape: manifest.isLandscape }
      const target = route === update ? { gameCode, upgradeVersion: gameVersion } :
        { packageType: 1024, ...(route === newVersion && { gameCode }) }
      const revenueTypes = manifest.revenueTypes ?? fields.revenueTypes
      check(isDeepStrictEqual(body, { ...fields, revenueTypes, material, packageInfo, ...target }))
    } else check(isDeepStrictEqual(body, { gameCode, gameVersion }))
    const response = await post(url, { ...options, redirect: 'error' })
    const data = await success(response)
    if (url === list) {
      const row = approvedGame(data.dataList, gameCode, gameVersion, readback ? 'upload-build' : operation)
      if (readback) check(data.dataList.find((item) => String(item.code) === gameCode).name === expected.name)
      else if (route && command === operation) {
        check(isDeepStrictEqual(row, expected))
        next = route
        step(3)
      } else if (command === 'game/arraign' && !reviewed) {
        next = review
        step(1)
      }
      return Response.json({ code: 200, data: { dataList: [row] } })
    }
    if (url === ticket) next = put = ossTarget(data).put
    else if (url === create || url === newVersion) {
      const code = String(data.gameCode)
      const assigned = data.upgradeVersion
      check(matches(data.gameCode, code) && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(code) &&
        typeof assigned === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(assigned) &&
        (url === create || (code === gameCode && assigned !== gameVersion)) &&
        (data.name == null || data.name === expected.name) &&
        [data.version, data.gameVersion].every((v) => v == null || v === assigned))
    } else {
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
  const operation = process.env.LIGHTFOLD_233_OPERATION
  const step = (count) => fs.writeFileSync('verified-step', String(count))
  const bytes = process.env.LIGHTFOLD_233_BYTES
  if (gameVersion === undefined) globalThis.fetch = writeFetch(globalThis.fetch, gameCode, process.argv.slice(2))
  else if (command === 'game/sharing') {
    const { title, marker, image } = read('request.json')
    const { materialId } = read('filters.json')
    globalThis.fetch = sharingFetch(globalThis.fetch, {
      gameCode, materialId, title, marker, bytes, step, action: operation.split(' ')[1], mode: process.argv[3],
      suffix: path.extname(image).toLowerCase(),
      saved: fs.existsSync('share-saved.json') && read('share-saved.json'),
      save: (row) => fs.writeFileSync('share-saved.json', JSON.stringify(row)),
      verify: (row) => fs.writeFileSync('share-verified.json', JSON.stringify(row)),
    })
  } else {
    const readback = process.env.LIGHTFOLD_233_READBACK === '1'
    globalThis.fetch = versionFetch(globalThis.fetch, command, {
      gameCode, gameVersion, operation, bytes, step, readback,
      ...((saves.has(command) || readback) && { expected: read('expected.json'), manifest: read('publish.json') }),
    })
  }
}
