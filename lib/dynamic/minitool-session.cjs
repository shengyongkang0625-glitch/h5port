'use strict'
const fs = require('node:fs')
const path = require('node:path')
const origin = 'https://edith.xiaohongshu.com'

// ConfigFiles.readAuth changes permissions, and ManagedCredentialStore.get
// can delete the file. Read the two approved paths without either side effect.
function readFile(name, optional = false) {
  const file = path.join(process.env.HOME, '.redminitool', name)
  const before = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!before && optional) return undefined
  if (!before?.isFile() || fs.realpathSync(file) !== file) throw Error()
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants
  const fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
  try {
    const s = fs.fstatSync(fd)
    if (
      !s.isFile() ||
      s.ino !== before.ino ||
      s.dev !== before.dev ||
      s.nlink !== 1 ||
      s.uid !== process.getuid() ||
      s.mode & 0o077 ||
      s.size > 1024 ** 2
    )
      throw Error()
    return JSON.parse(fs.readFileSync(fd, 'utf8').replace(/^\uFEFF/, ''))
  } finally {
    fs.closeSync(fd)
  }
}

function credential(parseAuthFileConfig) {
  const config = readFile('config.json', true)
  if (config !== undefined && (config?.schemaVersion !== 1 || config.credentialStore !== 'file'))
    throw Error()
  const auth = parseAuthFileConfig(readFile('auth.json'))
  if (auth.method === 'device' ? auth.apiBaseUrl !== origin : auth.method !== 'secret') throw Error()
  if (!(Date.parse(auth.expiresAt) > Date.now()) || Date.parse(auth.issuedAt) > Date.now()) throw Error()
  return auth
}

module.exports = { credential, origin }
