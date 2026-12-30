import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { archive, hash } from '../lib/core.mjs'

const modules = process.env.LIGHTFOLD_TEST_MINITOOL_MODULES
const sdkOnly = { skip: !modules }
const worker = fileURLToPath(new URL('../lib/dynamic/minitool-write.cjs', import.meta.url))
const origin = 'https://edith.xiaohongshu.com'
const bytes = archive(new Map([['index.html', Buffer.from('<title>Offline</title>')]]))
const upload = { expectedSha256: hash(bytes) }
const preview = {
  pkgFileId: 'demo/pkg.zip',
  md5: createHash('md5').update(bytes).digest('hex'),
  appName: '离线示例',
  version: '1.2.3',
  iconFileId: 'demo/icon.png',
}
const permit = {
  fileIds: [preview.pkgFileId],
  bucket: 'demo-1250000000',
  region: 'ap-shanghai',
  uploadAddr: 'demo-1250000000.cos.ap-shanghai.myqcloud.com',
  token: 'private-cos',
  secretId: 'private-id',
  secretKey: 'private-key',
}
const link = 'https://www.xiaohongshu.com/preview/private-link'

// Preload before the official SDK. Check the complete trace on exit so an SDK
// catch block cannot turn an unexpected request into a passing failure case.
function offline() {
  const assert = require('node:assert/strict')
  const fs = require('node:fs')
  const block = () => process.exit(9)
  require('node:net').Socket.prototype.connect = block
  require('node:net').Server.prototype.listen = block
  require('node:dgram').createSocket = block
  const { origin, preview, permit, expected, status, data, failCos, storageStatus, input } = JSON.parse(
    process.env.MOCK,
  )
  const actual = []
  const load = require('node:module').createRequire(process.argv[2])
  const core = require('node:module').createRequire(load.resolve('@skillbuilder/minitool-core'))
  if (storageStatus) {
    // Keep COS and its actual response handler. Only replace the wire transport.
    const request = require('node:module').createRequire(core.resolve('cos-nodejs-sdk-v5')).resolve('request')
    require(request)
    require.cache[request].exports = (opt) => {
      const chunks = []
      const stream = new (require('node:stream').Writable)({
        write(bytes, _encoding, done) {
          chunks.push(bytes)
          done()
        },
      })
      stream.once('finish', () => {
        actual.push({
          method: opt.method,
          url: opt.url,
          approved: Buffer.concat(chunks).equals(fs.readFileSync('input.zip')),
        })
        assert.throws(() => process.binding('fs'), { code: 'ERR_ACCESS_DENIED' })
        stream.emit('response', { statusCode: storageStatus, headers: { 'content-length': '0' } })
        stream.emit('end')
      })
      return stream
    }
  }
  const COS = core('cos-nodejs-sdk-v5')
  global.fetch = async (url, options) => {
    const { method, headers, body, redirect } = options
    actual.push({ url: url.href, method, headers, body: body && JSON.parse(body), redirect })
    if (url.href.endsWith('/config?source=thirdAgent'))
      return Response.json({ data: { categories: [{ code: 'life', name: 'demo' }], authorizations: [] } })
    return Response.json({ data, message: 'private-response' }, { status })
  }
  if (!storageStatus)
    COS.prototype.uploadFile = async function ({ Bucket, Region, Key, FilePath }) {
      const { Domain, Protocol, ChunkRetryTimes } = this.options
      actual.push({
        Bucket,
        Region,
        Key,
        Domain,
        Protocol,
        ChunkRetryTimes,
        approved: fs.readFileSync(FilePath).equals(fs.readFileSync('input.zip')),
        mode: fs.statSync(FilePath).mode & 0o777,
      })
      console.log('storage notice')
      if (failCos) throw Error('private-transfer-error')
      return { url: 'https://example.invalid/private-result' }
    }
  const qr = load('qrcode')
  const encode = qr.toBuffer
  let png
  qr.toBuffer = async (value, options) => {
    actual.push({ qr: value })
    png = await encode(value, options)
    return png
  }
  const common = { redirect: 'error', headers: { authorization: 'Bearer private-access' } }
  const calls = {
    permit: {
      ...common,
      method: 'GET',
      url:
        origin +
        '/api/sns/v2/red_skill/upload/permit' +
        '?biz_name=spectrum&scene=red_app&file_count=1&file_format=zip&version=1&source=web',
      body: undefined,
    },
    put: { method: 'PUT', url: 'https://' + permit.uploadAddr + '/' + preview.pkgFileId, approved: true },
    cos: {
      Bucket: permit.bucket,
      Region: permit.region,
      Key: preview.pkgFileId,
      Domain: permit.uploadAddr,
      Protocol: 'https:',
      ChunkRetryTimes: 0,
      approved: true,
      mode: 0o600,
    },
    preview: {
      ...common,
      method: 'POST',
      url: origin + '/api/sns/v2/creator/red_app/third/preview_code',
      headers: { ...common.headers, 'content-type': 'application/json' },
      body: { ...preview, source: 'thirdAgent' },
    },
    config: { ...common, method: 'GET', url: origin + '/api/sns/v2/creator/red_app/third/config?source=thirdAgent', body: undefined },
    ...Object.fromEntries(['save', 'base/save'].map(path => [path, {
      ...common, method: 'POST', url: origin + '/api/sns/v2/creator/red_app/third/' + path,
      headers: { ...common.headers, 'content-type': 'application/json' }, body: { ...input, source: 'thirdAgent' },
    }])),
    qr: { qr: data.previewUrl },
  }
  process.on('exit', () => {
    assert.deepEqual(
      actual,
      expected.map((key) => calls[key]),
    )
    if (png) assert.deepEqual(fs.readFileSync('preview.png'), png)
  })
}

function run(t, native, input, expected, options = {}) {
  assert.ok(path.isAbsolute(modules))
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-transfer-')))
  t.after(() => fs.rmSync(home, { force: true, recursive: true }))
  const dir = path.join(home, '.redminitool')
  const cwd = path.join(home, 'worker')
  for (const folder of [dir, cwd]) fs.mkdirSync(folder, { mode: 0o700 })
  const auth = path.join(dir, 'auth.json')
  const credential = JSON.stringify({
    schemaVersion: 1,
    method: 'device',
    apiBaseUrl: origin,
    accessToken: 'private-access',
    refreshToken: 'private-refresh',
    creator: { creatorId: 'private-id', displayName: 'private-name' },
    scope: 'base_info,skill_publish',
    issuedAt: new Date(Date.now() - 3600000).toISOString(),
    expiresAt: new Date(Date.now() + 180000).toISOString(),
    refreshExpiresAt: new Date(Date.now() + 86400000).toISOString(),
  })
  fs.writeFileSync(auth, credential, { mode: 0o600 })
  const preload = path.join(home, 'offline.cjs')
  fs.writeFileSync(preload, '(' + offline + ')()')
  if (native === 'upload') fs.writeFileSync(path.join(cwd, 'input.zip'), bytes, { mode: 0o600 })
  const entry = path.join(modules, '@skillbuilder/minitool-cli/bin/redminitool.js')
  const allow = [
    worker,
    path.join(path.dirname(worker), 'minitool-session.cjs'),
    modules,
    auth,
    path.join(dir, 'config.json'),
    preload,
    cwd,
  ]
  const mock = {
    input,
    origin,
    preview,
    permit,
    expected,
    status: 200,
    data: { uploadTempPermits: [permit] },
    ...options,
  }
  const result = spawnSync(
    process.execPath,
    [
      '--permission',
      ...allow.map((p) => '--allow-fs-read=' + p),
      '--allow-fs-write=' + cwd,
      '--require',
      preload,
      worker,
      entry,
      native,
      JSON.stringify(input),
      ...(options.noExecute ? [] : ['--execute']),
    ],
    {
      cwd,
      timeout: 10000,
      encoding: 'utf8',
      env: {
        HOME: home,
        TMPDIR: cwd,
        NODE_ENV: 'test',
        CI: '1',
        NODE_NO_WARNINGS: '1',
        MOCK: JSON.stringify(mock),
      },
    },
  )
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stdout + result.stderr, /private-|https?:\/\/|Bearer /)
  assert.equal(fs.readFileSync(auth, 'utf8'), credential)
  const files = native === 'upload' ? ['input.zip'] : []
  if (expected.includes('qr')) {
    files.push('preview.png')
    const qr = path.join(cwd, 'preview.png')
    assert.equal(fs.statSync(qr).mode & 0o777, 0o600)
    assert.equal(fs.readFileSync(qr).subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  }
  if (expected.some(k => ['preview', 'permit', 'base/save', 'save'].includes(k))) files.push('phase')
  files.push('receipt.json')
  assert.deepEqual(fs.readdirSync(cwd).sort(), files.sort())
  const file = path.join(cwd, 'receipt.json')
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  const receipt = fs.readFileSync(file, 'utf8')
  assert.doesNotMatch(receipt, /private-|https?:\/\/|Bearer /)
  return JSON.parse(receipt)
}

test('MiniTool SDK gets one permit and uploads the approved ZIP once via COS', sdkOnly, (t) => {
  assert.deepEqual(run(t, 'upload', upload, ['permit', 'cos']), {
    ok: true,
    data: {
      fileId: preview.pkgFileId,
      md5: preview.md5,
      sha256: upload.expectedSha256,
      size: bytes.length,
      type: 'pkg',
    },
  })
})

test('MiniTool SDK creates one preview and keeps its link in a private local QR', sdkOnly, (t) => {
  const expiresAt = '2030-01-01T00:00:00.000Z'
  const data = { appId: 'demo', previewUrl: link, expiresAt, extra: 'private-field' }
  assert.deepEqual(run(t, 'preview', preview, ['preview', 'qr'], { data }), {
    ok: true,
    data: { previewCreated: true, previewAppId: 'demo', expiresAt },
  })
})

test(
  'MiniTool SDK denies submit, missing execution consent and changed ZIP before any request',
  sdkOnly,
  (t) => {
    const denied = { ok: false, code: 'RESTRICTED' }
    assert.deepEqual(run(t, 'submit', preview, []), denied)
    assert.deepEqual(run(t, 'upload', upload, [], { noExecute: true }), denied)
    assert.deepEqual(run(t, 'upload', { expectedSha256: '0'.repeat(64) }, []), {
      ok: false,
      code: 'LOCAL_FILE_CHANGED',
    })
  },
)

test('MiniTool SDK stops on rejected permits, untrusted hosts and ambiguous COS results', sdkOnly, (t) => {
  const data = { uploadTempPermits: [{ ...permit, uploadAddr: 'myqcloud.com.invalid' }] }
  assert.deepEqual(run(t, 'upload', upload, ['permit'], { status: 401 }), {
    ok: false,
    code: 'AUTH_REQUIRED',
  })
  assert.deepEqual(run(t, 'upload', upload, ['permit'], { data: {} }), { ok: false, code: 'PERMIT_FAILED' })
  assert.deepEqual(run(t, 'upload', upload, ['permit'], { data }), { ok: false, code: 'TARGET_CONFLICT' })
  assert.deepEqual(run(t, 'upload', upload, ['permit', 'cos'], { failCos: true }), {
    ok: false,
    code: 'OUTCOME_UNKNOWN',
  })
})

test('MiniTool SDK never retries ambiguous previews or encodes a foreign link', sdkOnly, (t) => {
  const data = { previewUrl: 'https://xiaohongshu.com.invalid/private-link' }
  assert.deepEqual(run(t, 'preview', preview, ['preview'], { status: 500 }), {
    ok: false,
    code: 'OUTCOME_UNKNOWN',
  })
  assert.deepEqual(run(t, 'preview', preview, ['preview'], { data }), { ok: false, code: 'PREVIEW_CREATED' })
})

test('MiniTool handles actual COS response parsing under Node permissions', sdkOnly, (t) => {
  const send = (storageStatus) => run(t, 'upload', upload, ['permit', 'put'], { storageStatus })
  assert.equal(send(200).data.fileId, preview.pkgFileId)
  assert.deepEqual(send(403), { ok: false, code: 'STORAGE_REJECTED' })
})

test('existing app edits send one request and submit checks config before its only write', sdkOnly, (t) => {
  const edit = { appId: 'app1', appName: 'Demo', slogan: 'Offline', iconFileId: 'demo/icon.png' }
  const submission = { ...edit, ...preview, coverFileId: 'demo/cover.png', categories: ['life'] }
  const data = { appId: edit.appId }
  assert.deepEqual(run(t, 'edit-existing', edit, ['base/save'], { data }), { ok: true, data })
  assert.deepEqual(run(t, 'submit-existing', submission, ['config', 'save'], { data }), { ok: true, data })
  assert.equal(run(t, 'submit-existing', submission, ['config', 'save'], { data: { appId: 'other' } }).ok, false)
  assert.equal(run(t, 'submit-existing', { ...submission, categories: ['other'] }, ['config'], { data }).ok, false)
})
