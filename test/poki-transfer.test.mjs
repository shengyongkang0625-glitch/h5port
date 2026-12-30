import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { invoke } from '../lib/dynamic/invoke.mjs'
import { transferFetch } from '../lib/dynamic/poki-fetch.mjs'
import { pokiWrite } from '../lib/dynamic/poki-write.mjs'
import { saveOutput, stageFile } from '../lib/dynamic/write-files.mjs'

const game = 'https://devs-api.poki.io/games/g1'
const download = game + '/download/v1/source'
const upload = game + '/animated_thumbnail/uploads'
const inspector = 'https://inspector-api.poki.io/v0/builds'
const signed = 'https://bucket.storage.googleapis.com/file?signature=sample'
const auth = { Authorization: 'Bearer synthetic' }
const get = { first: 'GET ' + download, limit: 4 }
const put = { first: 'POST ' + upload, video: true, size: 4 }
const post = { method: 'POST', headers: auth }
const video = { method: 'PUT', body: new Blob(['abcd']), headers: { 'Content-Type': 'video/mp4' } }

test('Poki 仅向首个开发者接口发送鉴权，按临时地址传输一次，全程禁止重定向', async () => {
  for (const [config, url, opts, ticket, transfer] of [
    [get, download, { headers: auth }, { location: signed }, {}],
    [put, upload, post, { upload_url: signed }, video],
  ]) {
    const calls = []
    const fetch = transferFetch((target, options) => {
      calls.push([target, options.method ?? 'GET', options.redirect, new Headers(options.headers).get('authorization')])
      return target === url ? Response.json(ticket) : new Response('abcd')
    }, config)
    const response = await fetch(url, { ...opts, redirect: 'follow' })
    assert.deepEqual(await response.json(), ticket)
    assert.equal(await (await fetch(signed, { ...transfer, redirect: 'follow' })).text(), 'abcd')
    await assert.rejects(fetch(signed, transfer))
    assert.deepEqual(calls, [
      [url, opts.method ?? 'GET', 'error', auth.Authorization],
      [signed, transfer.method ?? 'GET', 'error', null],
    ])
  }
})

test('Poki 拒绝向 Inspector、下载和视频上传地址转发鉴权、Cookie 或自定义密钥', async t => {
  for (const headers of [auth, new Headers({ coOkIe: 'synthetic' }), [['X-Api-Key', 'synthetic']]]) {
    const request = t.mock.fn(() => Response.json({ location: signed, upload_url: signed }))
    const inspect = transferFetch(request, { first: 'POST ' + inspector, inspector: true })
    await assert.rejects(inspect(inspector, { method: 'POST', headers }), /Unexpected header/)
    assert.equal(request.mock.callCount(), 0)
    for (const [config, url, opts, transfer] of [[get, download, {}, {}], [put, upload, post, video]]) {
      const fetch = transferFetch(request, config)
      await fetch(url, opts)
      await assert.rejects(fetch(signed, { ...transfer, headers }), /Unexpected header/)
      await assert.rejects(fetch(signed, transfer))
    }
    assert.equal(request.mock.callCount(), 2)
  }
})

test('Poki Inspector 仅允许一次无鉴权上传，即使响应包含临时地址也不跟进', async t => {
  const request = t.mock.fn(() => Response.json({ location: signed }))
  const fetch = transferFetch(request, { first: 'POST ' + inspector, inspector: true })
  const opts = { method: 'POST', body: new FormData(), redirect: 'follow' }
  await fetch(inspector, opts)
  await assert.rejects(fetch(signed))
  await assert.rejects(fetch(inspector, opts))
  assert.equal(request.mock.callCount(), 1)
  assert.equal(request.mock.calls[0].arguments[1].redirect, 'error')
})

test('Poki 下载票据不能回指原接口并重复发送鉴权', async t => {
  for (const location of [download, download.replace('/v1/', '/v2/../v1/')]) {
    const request = t.mock.fn(() => Response.json({ location }))
    const fetch = transferFetch(request, get)
    await assert.rejects(fetch(download, { headers: auth }), /Unexpected storage origin/)
    await assert.rejects(fetch(download, { headers: auth }), /Unexpected transfer/)
    assert.equal(request.mock.callCount(), 1)
  }
})

test('Poki 拒绝不可信的临时地址和未获批准的首次请求', async t => {
  for (const location of [
    'http://storage.googleapis.com/file', 'https://poki.io.example.org/file', 'https://notpoki.com/file',
    Object.assign(new URL('https://cdn.poki.io/file'), { username: 'user' }).href, 'https://poki.dev:8443/file', signed + '#fragment',
  ]) {
    const request = t.mock.fn(() => Response.json({ location }))
    const fetch = transferFetch(request, get)
    await assert.rejects(fetch(download), /Unexpected storage origin/)
    await assert.rejects(fetch(location))
    assert.equal(request.mock.callCount(), 1)
  }
  for (const url of [download + '?raw=1', download.replace('/g1/', '/g2/'), signed]) {
    const fetch = transferFetch(assert.fail, get)
    await assert.rejects(fetch(url), /Unexpected transfer/)
    await assert.rejects(fetch(download), /Unexpected transfer/)
  }
})

test('Poki 锁定临时地址的完整查询参数、方法、上传大小和下载请求体', async t => {
  for (const [config, target, options] of [
    [get, signed + '&extra=1', {}], [get, signed.replace('/file', '/other'), {}],
    [get, signed, { body: 'unexpected' }], [get, signed, video],
    [put, signed, { ...video, body: new Blob(['wrong']) }], [put, signed, { method: 'PUT' }],
  ]) {
    const request = t.mock.fn(() => Response.json({ location: signed, upload_url: signed }))
    const fetch = transferFetch(request, config)
    if (config.video) await fetch(upload, post)
    else await fetch(download)
    await assert.rejects(fetch(target, options))
    await assert.rejects(fetch(signed, config.video ? video : {}))
    assert.equal(request.mock.callCount(), 1)
  }
})

test('Poki 失败后禁止刷新或重试，下载上限按实际流量累计', async t => {
  const request = t.mock.fn(() => Response.json({ location: signed }, { status: 401 }))
  const failed = transferFetch(request, get)
  await failed(download)
  for (const url of ['https://auth.poki.io/auth/refresh', download, signed])
    await assert.rejects(failed(url))
  assert.equal(request.mock.callCount(), 1)
  const chunks = new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.from('012'))
      controller.enqueue(Buffer.from('34'))
      controller.close()
    },
  })
  const fetch = transferFetch(url => url === download ? Response.json({ location: signed })
    : new Response(chunks, { headers: { 'Content-Length': '1' } }), get)
  await fetch(download)
  await assert.rejects((await fetch(signed)).arrayBuffer(), /Transfer too large/)
})

const dry = (key, input) => invoke('poki.cli.' + key, { input, dryRun: true })
const spec = key => pokiWrite({ name: 'poki.cli.' + key, version: '0.3.0' })
const invalid = { code: 'INVALID_ARGUMENT' }
function scratch(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lf-poki-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return name => path.join(dir, name)
}

test('Poki 下载仅向子进程指定临时文件，拒绝目标错配、错误格式和覆盖', async t => {
  const at = scratch(t)
  for (const [key, args, name] of [
    ['versions.download', { gameId: 'g1', versionId: 'v1', type: 'source' }, 'game.zip'],
    ['media-kit.download', { gameId: 'g1', target: 'all' }, 'kit.bin'],
  ]) {
    const input = { ...args, resultFile: at(name) }
    const argv = spec(key).argv(input)
    assert.equal(argv[argv.indexOf('--output') + 1], 'transfer.bin')
    assert.ok(!argv.includes(input.resultFile))
    const plan = await dry(key, input)
    assert.equal(plan.executed, false)
    assert.equal(plan.maySubmit, false)
    assert.equal(plan.request.fileOutput.maxBytes, 100 * 1024 ** 2)
    for (const change of [{ resultFile: name }, { resultFile: at('bad.txt') }, { gameId: '../g2' }, { url: signed }])
      await assert.rejects(dry(key, { ...input, ...change }), invalid)
    const save = download => saveOutput(input.resultFile, plan.request.fileOutput, spec(key), { download })
    await assert.rejects(save(Buffer.alloc(0)))
    if (key === 'versions.download') await assert.rejects(save(Buffer.from('<html>')))
    assert.ok(!fs.existsSync(input.resultFile))
    fs.writeFileSync(input.resultFile, 'keep')
    await assert.rejects(dry(key, input), invalid)
    await assert.rejects(save(Buffer.from('504b0304', 'hex')))
    assert.equal(fs.readFileSync(input.resultFile, 'utf8'), 'keep')
  }
})

test('Poki Inspector 仅打包单页且必须指定私有结果，视频预演后换成同大小文件也会拒绝', async t => {
  const at = scratch(t)
  const file = at('index.html'), resultFile = at('share.json')
  fs.writeFileSync(file, '<script src="other.js"></script>')
  await assert.rejects(dry('inspector.upload', { file, resultFile }), invalid)
  fs.writeFileSync(file, '<canvas></canvas>')
  await assert.rejects(dry('inspector.upload', { file }), invalid)
  const plan = await dry('inspector.upload', { file, resultFile })
  assert.deepEqual(plan.request.fileOutput.fields, ['inspector_url'])
  assert.ok(!fs.existsSync(resultFile))
  const input = { gameId: 'g1', file: at('clip.mp4') }
  fs.writeFileSync(input.file, 'wrong format')
  await assert.rejects(dry('animated-thumbnails.upload', input), invalid)
  fs.writeFileSync(input.file, '0000ftypA')
  const clip = await dry('animated-thumbnails.upload', input)
  assert.ok(plan.maySubmit && clip.maySubmit)
  fs.writeFileSync(input.file, '0000ftypB')
  assert.throws(() => stageFile(spec('animated-thumbnails.upload').artifact, input, clip.request.artifact),
    { code: 'LOCAL_FILE_CHANGED' })
})
