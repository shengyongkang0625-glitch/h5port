// Compatibility is confined to ingestion. Never copy credentials or mutate an
// existing project simply because it was opened with a newer CLI.
import fs from 'node:fs'
import path from 'node:path'

const manifest = 'lightfold.json'
const previous = 'h5port.json'
const oldDir = '.h5port'
const exists = (root, name) => !!fs.lstatSync(path.join(root, name), { throwIfNoEntry: false })
export const hasProject = (root) => exists(root, manifest) || exists(root, previous)
export const isManifest = (name) => [manifest, previous].includes(name.toLowerCase())
export function configName(root) {
  if (!exists(root, previous)) return manifest
  if (exists(root, manifest)) throw Error('同一目录存在两份工程配置，请先核对绑定并仅保留一份')
  return previous
}
export const configFile = (root) => path.join(root, configName(root))
export function stateDir(root) {
  if (exists(root, oldDir)) {
    if (exists(root, '.lightfold')) throw Error('同一工程存在两份发行状态，请先核对账本')
    return oldDir
  }
  return exists(root, '.lightfold') || !exists(root, previous) ? '.lightfold' : oldDir
}
export const isStatePath = (root, src) =>
  ['.lightfold', oldDir].includes(path.relative(root, src).split(path.sep)[0].toLowerCase())
export function toolCache(home, pkg) {
  const key = path.join('tools', pkg)
  if (exists(home, path.join('.lightfold', key))) return '.lightfold'
  return exists(home, path.join(oldDir, key)) ? oldDir : '.lightfold'
}

// A partial new account binding must never borrow a token from an older one.
export function setting(name, env = process.env) {
  const key = 'LIGHTFOLD_' + name
  const group = /^(WX_|TT_|DYMG_)/.exec(name)?.[1]
  if (group && Object.keys(env).some((k) => k.startsWith('LIGHTFOLD_' + group))) return env[key]
  return env[key] ?? env['H5PORT_' + name]
}
export const privateSetting = (key) =>
  /^(?:(?:LIGHTFOLD|H5PORT)_(?:UPLOAD_TOKEN|ALIPAY_KEY_PATH|WX_TOKEN|TT_TOKEN|REPORT_KEYS|WECHAT_KEY_PATH)|WECHAT_PRIVATE_KEY(?:_PATH)?)$/i.test(key)
export const normalizeField = (text) => text.replace(/\bH5PORT_FIELD(?= )/g, 'LIGHTFOLD_FIELD')

export const legacySdk = 'H5Port'
export const legacyModule = 'h5port.js'
export const sdkNames = ['Lightfold', legacySdk]
export const sdkImports = ['./lightfold', './lightfold.js', './h5port', './' + legacyModule]
export const usesLegacyModule = (files) =>
  [...files].some(([file, code]) => /\.js$/i.test(file) && /require\(\s*['"]\.\/h5port(?:\.js)?['"]/.test(code))
export const legacyAlias = (source) => source.includes(legacySdk) ? 'window.H5Port=port;' : ''
export const hasEvent = (source, event) =>
  ['game_', 'lightfold:', 'h5port:'].some((prefix) => source.includes(prefix + event))
export function eventBridge(runtime, source) {
  if (!source.includes('h5port:')) return runtime
  return runtime.replace(/(window|win)\.addEventListener\('lightfold:(?:start|finish)',[^\n]+/g,
    (line) => line + '\n' + line.replace('lightfold:', 'h5port:'))
}
export function miniBridge(runtime, source) {
  const bridge = eventBridge(runtime, source)
  return source.includes(legacySdk) ? bridge.replace('Lightfold: api,', 'Lightfold: api, H5Port: api,') : bridge
}

// Old preview packages can be supplied as native projects. Keep both sets
// of markers reserved and reject either one before any upload.
export const isReservedMiniFile = (name) =>
  /^(?:(?:lightfold|hp)-(?:creator3|sidebar|blend|field|reward-test|incentives|bridge|runtime|game|layout|env|laya|gpu|cocos|touch)\.js|game\.json|project\.config\.json)$/i.test(name)
export const hasMiniFile = (files, stem) =>
  files.has('lightfold-' + stem + '.js') || files.has('hp-' + stem + '.js')
export const isMiniPreview = (files) => hasMiniFile(files, 'field') || hasMiniFile(files, 'reward-test')
