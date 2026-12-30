import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, invoke } from '../lib/api.mjs'

const prefix = 'xiaohongshu.api'
const token = prefix + '.access-token.get-access-token'
const session = prefix + '.login.code2-session'

test('Xiaohongshu mini-game server contracts keep credential fields out of input', async () => {
  const api = await catalog(prefix, { installed: true })
  assert.equal(api.origin, 'documented')
  assert.equal(api.providers[0].channel, 'xiaohongshu')
  assert.equal(api.providers[0].tool, 'miniapp.xiaohongshu.com')
  assert.deepEqual(api.items.map((m) => m.name).sort(), [token, session])
  assert.equal((await catalog(prefix, { callable: true })).total, 0)
  const issue = await catalog(token)
  assert.deepEqual(issue.http, { method: 'POST', path: '/api/rmp/token' })
  assert.deepEqual(issue.auth, { mode: 'app-secret', body: ['secret'] })
  const login = await catalog(session)
  assert.deepEqual(login.http, { method: 'GET', path: '/api/rmp/session' })
  assert.deepEqual(login.auth, { mode: 'server-token', query: ['access_token', 'code'] })
  for (const [m, field] of [
    [issue, 'appid'],
    [login, 'app_id'],
  ]) {
    assert.deepEqual(Object.keys(m.input.properties), [field])
    assert.deepEqual(m.input.required, [field])
    assert.equal(m.input.additionalProperties, false)
    assert.deepEqual(m.projectFields, {})
  }
})

test('Issuing an app token and consuming a login code are blocked even in dry runs', async (t) => {
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network call'))
  for (const name of [token, session]) {
    const m = await catalog(name)
    assert.equal(m.risk, 'high-risk-write')
    assert.equal(m.status, 'WRITE_DISABLED')
    assert.equal(m.callable, false)
    await assert.rejects(invoke(name), { code: 'WRITE_DISABLED' })
    await assert.rejects(invoke(name, { dryRun: true }), { code: 'WRITE_DISABLED' })
  }
  assert.equal(network.mock.callCount(), 0)
})
