import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const reader = fileURLToPath(new URL('../lib/dynamic/minitool-read.cjs', import.meta.url))
const origin = 'https://edith.xiaohongshu.com'
const device = {
  schemaVersion: 1,
  method: 'device',
  apiBaseUrl: origin,
  accessToken: 'sample-access',
  refreshToken: 'sample-refresh',
  creator: { creatorId: 'private-id', displayName: 'private-name' },
  scope: 'base_info,skill_publish',
  issuedAt: new Date(Date.now() - 3600000).toISOString(),
  expiresAt: new Date(Date.now() + 180000).toISOString(),
  refreshExpiresAt: new Date(Date.now() + 86400000).toISOString(),
}

// Tests run offline with a contract double or an explicitly supplied SDK installation.
function sdk() {
  class MiniToolHttpClient {
    constructor(tokens, options) {
      this.call = async (route, params) => {
        const url = new URL('/api/sns/v2/creator/red_app/third/' + route, options.apiBaseUrl)
        url.search = new URLSearchParams(params)
        const response = await options.request(url, {
          method: 'GET',
          redirect: 'error',
          headers: { authorization: 'Bearer ' + (await tokens.getAccessToken()) },
        })
        if (response.status === 401) throw Object.assign(Error('private-error'), { code: 'AUTH_REQUIRED' })
        const body = await response.json()
        if (body.success === false) throw Object.assign(Error('private-message'), { code: 'API_REJECTED' })
        return body.data
      }
    }
  }
  class MiniToolService {
    constructor(api) {
      this.api = api
    }
    getStatus({ source, appId }) {
      return this.api.call('detail', { source, appId })
    }
    getHistory({ source, appId }) {
      return this.api.call('history_version', { source, appId })
    }
    getConfig({ source }) {
      return this.api.call('config', { source })
    }
    async list({ source, pageNum = 1, pageSize = 20 }) {
      const data = await this.api.call('list', { source, page_num: pageNum, page_size: pageSize })
      return { ...data, pageNum, pageSize }
    }
  }
  return { MiniToolHttpClient, MiniToolService }
}

function offline() {
  const assert = require('node:assert/strict')
  require('node:net').Socket.prototype.connect = () => process.exit(9)
  const { url, data, status, token } = JSON.parse(process.env.MOCK)
  let requests = 0
  global.fetch = async (target, options) => {
    ++requests
    assert.equal(target.href, url)
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'error')
    assert.equal(options.body, undefined)
    assert.deepEqual(options.headers, { authorization: 'Bearer ' + token })
    return Response.json(
      data === null ? { success: false, code: -1, message: 'private-message' } : { data },
      { status },
    )
  }
  process.on('exit', () => assert.equal(requests, url ? 1 : 0))
}

function setup(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lightfold-minitool-')))
  t.after(() => fs.rmSync(home, { force: true, recursive: true }))
  const dir = path.join(home, '.redminitool')
  fs.mkdirSync(dir, { mode: 0o700 })
  const auth = path.join(dir, 'auth.json')
  const config = path.join(dir, 'config.json')
  const preload = path.join(home, 'offline.cjs')
  fs.writeFileSync(preload, '(' + offline + ')()')
  const modules = process.env.LIGHTFOLD_TEST_MINITOOL_MODULES || path.join(home, 'node_modules')
  if (!process.env.LIGHTFOLD_TEST_MINITOOL_MODULES) {
    for (const [pkg, code] of [
      ['minitool-core', 'module.exports = (' + sdk + ')()'],
      ['minitool-cli-config', 'exports.parseAuthFileConfig = a => a'],
    ]) {
      const base = path.join(modules, '@skillbuilder', pkg)
      fs.mkdirSync(base, { recursive: true })
      fs.writeFileSync(path.join(base, 'index.js'), code)
    }
  }
  const entry = path.join(modules, '@skillbuilder/minitool-cli/bin/redminitool.js')
  const write = (value) => fs.writeFileSync(auth, JSON.stringify(value), { mode: 0o600 })
  write(device)
  function run(native, input = {}, route, data, status = 200, token = device.accessToken) {
    const url = route && origin + '/api/sns/v2/creator/red_app/third/' + route
    const result = spawnSync(
      process.execPath,
      [
        '--permission',
        '--no-deprecation',
        ...[
          reader,
          path.join(path.dirname(reader), 'minitool-session.cjs'),
          modules,
          auth,
          config,
          preload,
        ].map((p) => '--allow-fs-read=' + p),
        '--require',
        preload,
        reader,
        entry,
        native,
        JSON.stringify(input),
      ],
      {
        cwd: home,
        timeout: 10000,
        encoding: 'utf8',
        env: { HOME: home, NODE_ENV: 'test', MOCK: JSON.stringify({ url, data, status, token }) },
      },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stdout + result.stderr, /private-|sample-/)
    assert.equal(result.stdout.trim().split('\n').length, 1)
    return JSON.parse(result.stdout)
  }
  return { run, auth, config, write }
}

test('MiniTool reads use one pinned GET, strip unknown fields and never renew a short-lived token', (t) => {
  const { run, auth } = setup(t)
  const app = { appId: 'demo-focus', appName: '联调示例', version: '1.2.3', status: 2, statusText: '已发布' }
  const raw = { ...app, creator: device.creator, url: 'private-url', rejectReason: 'private-message' }
  const input = { appId: app.appId }
  assert.deepEqual(run('auth status'), {
    ok: true,
    data: { status: 'authenticated', source: 'local_file', method: 'device' },
  })
  const pages = { pageNum: 2, pageSize: 5 }
  assert.deepEqual(
    run('list', pages, 'list?source=thirdAgent&page_num=2&page_size=5', {
      apps: [raw],
      total: 6,
    }),
    { ok: true, data: { apps: [app], total: 6, ...pages } },
  )
  assert.deepEqual(run('status', input, 'detail?source=thirdAgent&appId=demo-focus', raw), {
    ok: true,
    data: app,
  })
  assert.deepEqual(
    run('history', input, 'history_version?source=thirdAgent&appId=demo-focus', {
      versions: [raw],
      notes: 'private-notes',
    }),
    {
      ok: true,
      data: {
        requestedAppId: input.appId,
        versions: [{ version: '1.2.3', status: 2, statusText: '已发布' }],
      },
    },
  )
  assert.deepEqual(
    run('config', {}, 'config?source=thirdAgent', {
      categories: [{ code: 'life', name: 'private-name' }],
      authorizations: [],
      configs: {
        canSetPaid: 'true',
        canSetReward: 'true',
        minPrice: '0.10',
        maxPrice: '30',
        rewardMessageMaxLength: '15',
        extra: 'private-field',
      },
    }),
    {
      ok: true,
      data: {
        categories: [{ code: 'life' }],
        authorizations: [],
        configs: {
          canSetPaid: 'true',
          canSetReward: 'true',
          minPrice: '0.10',
          maxPrice: '30',
          rewardMessageMaxLength: '15',
        },
      },
    },
  )
  assert.equal(fs.readFileSync(auth, 'utf8'), JSON.stringify(device))
})

test('MiniTool blocks write operations, expired or foreign credentials and keychain reads', (t) => {
  const { run, config, write, auth } = setup(t)
  const denied = { ok: false, code: 'AUTH_REQUIRED' }
  assert.deepEqual(run('submit'), { ok: false, code: 'RESTRICTED' })
  write({ ...device, expiresAt: new Date(Date.now() - 1000).toISOString() })
  assert.deepEqual(run('list'), denied)
  write({ ...device, apiBaseUrl: 'https://invalid.example' })
  assert.deepEqual(run('status', { appId: 'demo' }), denied)
  write(device)
  fs.writeFileSync(config, '{"schemaVersion":1,"credentialStore":"keychain"}', { mode: 0o600 })
  assert.deepEqual(run('auth status'), denied)
  fs.unlinkSync(config)
  fs.chmodSync(auth, 0o644)
  assert.deepEqual(run('list'), denied)
  assert.equal(fs.statSync(auth).mode & 0o777, 0o644)
  fs.chmodSync(auth, 0o600)
  fs.linkSync(auth, config + '.link')
  assert.deepEqual(run('list'), denied)
  fs.unlinkSync(auth)
  fs.symlinkSync(config + '.link', auth)
  assert.deepEqual(run('auth status'), denied)
})

test('MiniTool accepts existing secret sessions and does not retry a rejected GET', (t) => {
  const { run, write } = setup(t)
  const { schemaVersion, issuedAt, expiresAt } = device
  const sessionToken = 'sample-session'
  write({ schemaVersion, issuedAt, expiresAt, method: 'secret', secretId: 'private-id', sessionToken })
  assert.deepEqual(
    run(
      'list',
      {},
      'list?source=thirdAgent&page_num=1&page_size=20',
      { message: 'private-error' },
      401,
      sessionToken,
    ),
    { ok: false, code: 'AUTH_REQUIRED' },
  )
})

test('An empty account is a successful page. History and audit states are scoped to the requested work', (t) => {
  const { run } = setup(t)
  const route = 'list?source=thirdAgent&page_num=1&page_size=20'
  assert.deepEqual(run('list', {}, route, { apps: [], total: 0 }), {
    ok: true,
    data: { apps: [], total: 0, pageNum: 1, pageSize: 20 },
  })
  const target = { appId: 'a' }
  const history = 'history_version?source=thirdAgent&appId=a'
  assert.deepEqual(run('history', target, history, { versions: [] }), {
    ok: true,
    data: { requestedAppId: 'a', versions: [] },
  })
  const audited = { version: '1.0.0', auditStatus: 2, auditStatusText: '审核通过' }
  assert.deepEqual(run('history', target, history, { versions: [audited] }), {
    ok: true,
    data: { requestedAppId: 'a', versions: [audited] },
  })
  assert.equal(run('history', target, history, { appId: 'b', versions: [] }).ok, false)
  assert.equal(run('list', {}, route, { apps: null, total: 0 }).ok, false)
  const apps = [{ ...target, appName: 'https://a.b', creator: device.creator }]
  assert.deepEqual(run('list', {}, route, { apps, total: 1 }).data.apps, [target])
  const config = run('config', {}, 'config?source=thirdAgent', {
    categories: [],
    authorizations: [],
    configs: { canSetPaid: 'true', minPrice: 'private-value', rewardMessageMaxLength: '2.5' },
  })
  assert.deepEqual(config.data.configs, { canSetPaid: 'true' })
})

test('Preview ID rejections cannot look like a work status or empty history', (t) => {
  const { run } = setup(t)
  for (const [name, route] of [
    ['status', 'detail'],
    ['history', 'history_version'],
  ]) {
    assert.deepEqual(run(name, { appId: 'preview' }, route + '?source=thirdAgent&appId=preview', null), {
      ok: false,
      code: 'API_REJECTED',
    })
  }
})
