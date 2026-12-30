import { projectOutput } from './projection.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { fail } from './primitives.mjs'

const object = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const array = (items) => ({ type: 'array', items })
const integer = { type: 'integer' }
const bool = { type: 'boolean' }
const id = { type: ['integer', 'string'], pattern: '^[0-9]{1,24}$' }
const code = { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$' }
const title = { type: 'string', maxLength: 512 }
const storage = object({ storage_id: code, name: title, ctime: integer, grantee_count: integer }, [
  'storage_id',
])
const item = object({ id, category: integer, title, ctime: integer }, ['id'])
const video = object({ aid: id, bvid: code, title, duration: integer, publishTime: integer }, ['aid'])
const toy = {
  notify: object(
    {
      items: array(item),
      new_count: integer,
      has_more: bool,
      marked: { ...bool, const: false },
      categories: array(object({ value: integer, name: title })),
    },
    ['items', 'new_count'],
  ),
  'shared-storage list': object({ created: array(storage), granted: array(storage) }),
  'shared-storage detail': object({ storage }, ['storage']),
  'video mine': object({ list: array(video), total: integer }, ['list', 'total']),
}

const number = { type: ['number', 'null'] }
const summary = object({ value: number, count: integer, min: number, max: number })
const observation = object({ requested_s: integer, actual_ms: integer, completed: bool })
const metric = object({ state: code, unit: title, before: summary, after: summary, delta: number }, ['state'])
const size = object({ before: number, after: number, delta: number }, ['before', 'after', 'delta'])
const result = (properties, required) =>
  object({ ok: { ...bool, const: true }, comparison: object(properties, required) }, ['ok', 'comparison'])
const bridge = {
  'perf compare': result(
    {
      state: code,
      context_trust: code,
      before_observation: observation,
      after_observation: observation,
      metrics: {
        type: 'object',
        propertyNames: {
          pattern:
            '^(?!.*(?:secret|token|password|cookie|credential|device_id|email|phone|constructor|prototype))[a-z][a-z0-9_]{0,80}$',
        },
        additionalProperties: metric,
      },
    },
    ['state', 'metrics'],
  ),
  'perf compare-package': result(
    {
      unit: code,
      zip_bytes: size,
      main_compressed_bytes: size,
      main_unpacked_bytes: size,
      subpackages: array(object({ root: title, compressed_bytes: size, unpacked_bytes: size }, ['root'])),
    },
    ['zip_bytes', 'main_compressed_bytes', 'main_unpacked_bytes'],
  ),
}

export function helpOutput(id, key) {
  const methods = id === 'bilibili' ? toy : id === 'douyin' ? bridge : {}
  if (Object.hasOwn(methods, key)) return methods[key]
}

// The native runner starts outside the caller's project. Only pass absolute
// names resolved from ordinary files beneath the explicitly supplied root.
export function prepareHelpRead(m, args, root, dryRun) {
  if (m.channel !== 'douyin' || !Object.hasOwn(bridge, m.path.join(' '))) return args
  const out = {}
  for (const [key, value] of Object.entries(args)) {
    const badFile = () =>
      fail('INVALID_ARGUMENT', '需要工程内不含链接的 JSON 文件，相对路径，最大 8 MiB', [key])
    const parts = value.split('/')
    if (
      !value.endsWith('.json') ||
      value.length > 4096 ||
      parts.some((p) => p.length > 255 || !/^[\p{L}\p{N}_][\p{L}\p{N}_. -]*$/u.test(p) || /[ .]$/.test(p)) ||
      /[\0\r\n]/.test(root)
    )
      badFile()
    if (dryRun) {
      out[key] = value
      continue
    }
    let fd
    try {
      if (!fs.lstatSync(path.resolve(root)).isDirectory()) badFile()
      let file = fs.realpathSync(path.resolve(root))
      for (const part of parts) {
        file = path.join(file, part)
        if (fs.lstatSync(file).isSymbolicLink()) badFile()
      }
      if (!fs.lstatSync(file).isFile() || fs.realpathSync(file) !== file) badFile()
      fd = fs.openSync(
        file,
        fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
      )
      const stat = fs.fstatSync(fd)
      if (!stat.isFile() || stat.nlink !== 1 || stat.size < 2 || stat.size > 8 * 1024 ** 2) badFile()
      const bytes = Buffer.alloc(stat.size)
      if (fs.readSync(fd, bytes) !== stat.size) badFile()
      const json = JSON.parse(bytes.toString('utf8'))
      if (!json || typeof json !== 'object' || Array.isArray(json)) badFile()
      out[key] = file
    } catch {
      badFile()
    } finally {
      if (fd !== undefined) fs.closeSync(fd)
    }
  }
  return out
}

const invalid = () => fail('INVALID_RESPONSE', '官方工具未返回匹配的只读结果')

// Keep the projection and the advertised fields identical. In particular,
// exclude notification bodies, links, user profiles and device/run contexts.
export function filterHelpRead(m, response, args) {
  const schema = helpOutput(m.channel, m.path.join(' '))
  if (!schema) return response
  const data = projectOutput(schema, response, { invalid, nilSlices: true, redactText: true })
  if (m.name === 'bilibili.toy.shared-storage.detail' && data.storage.storage_id !== args?.['storage-id'])
    invalid()
  return data
}
