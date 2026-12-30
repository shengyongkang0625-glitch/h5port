import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validate } from '../lib/dynamic/validate.mjs'

const object = (properties, required = []) => ({ type: 'object', properties, required })
const invalid = (...fields) => ({ code: 'INVALID_ARGUMENT', fields })
const id = { type: 'integer', format: 'int64' }

test('只返回传入的字段，保留显式 false、零和嵌套字符串，不写入默认值', () => {
  const schema = object(
    {
      page: { type: 'integer', default: 1 },
      size: { type: 'integer' },
      all: { type: 'boolean' },
      rows: { type: 'array', minItems: 1, maxItems: 2, items: object({ id }, ['id']) },
    },
    ['rows', 'all'],
  )
  const input = { size: 0, all: false, rows: [{ id: '9007199254740993' }] }
  const output = validate(schema, input)
  assert.deepEqual(output, input)
  assert.notEqual(output.rows, input.rows)
  output.rows[0].id = 2
  assert.equal(input.rows[0].id, '9007199254740993')
  assert.throws(() => validate(schema, {}), invalid('rows', 'all'))
  assert.throws(() => validate(schema, { ...input, all: 'false' }), invalid('all'))
  assert.throws(() => validate(schema, { ...input, size: '0' }), invalid('size'))
  for (const rows of [[], [1, 2, 3], Array(1), {}])
    assert.throws(() => validate(schema, { ...input, rows }), invalid('rows'))
  for (const row of [{}, { id: null }])
    assert.throws(() => validate(schema, { ...input, rows: [row] }), invalid('rows[0].id'))
  assert.throws(
    () => validate(schema, { ...input, rows: [{ id: 1, extra: true }] }),
    invalid('rows[0].extra'),
  )
})

test('int64 仅接收安全整数和规范十进制字符串，保留精度并校验范围', () => {
  const schema = object({
    id,
    limit: { ...id, minimum: 1, maximum: 100 },
    page: { type: 'integer', format: 'int32' },
  })
  for (const value of [0, 42, '42', '-9223372036854775808', '9223372036854775807'])
    assert.equal(validate(schema, { id: value }).id, value)
  for (const value of [
    1n,
    NaN,
    Infinity,
    1.2,
    Number.MAX_SAFE_INTEGER + 1,
    '9223372036854775808',
    '-9223372036854775809',
    '0x2',
    '+1',
    '01',
    ' 1',
    '1.0',
    '1e10',
    '',
  ])
    assert.throws(() => validate(schema, { id: value }), invalid('id'))
  for (const limit of [0, '0', '101', 102]) assert.throws(() => validate(schema, { limit }), invalid('limit'))
  for (const page of [2147483648, -2147483649, '2', false])
    assert.throws(() => validate(schema, { page }), invalid('page'))
})

test('检查日期、带时区时间、枚举、完整模式及 Unicode 码点长度', () => {
  const schema = object({
    date: { type: 'string', format: 'date' },
    from: { type: 'string', format: 'date-time' },
    kind: { type: 'string', enum: ['a', 'b'] },
    key: { type: 'string', pattern: 'draft|event' },
    title: { type: 'string', minLength: 1, maxLength: 1 },
  })
  const input = {
    date: '2024-02-29',
    from: '2024-02-29T15:30:01.123+08:00',
    title: '🌱',
    kind: 'a',
    key: 'draft',
  }
  assert.deepEqual(validate(schema, input), input)
  for (const args of [
    { date: '2023-02-29' },
    { date: '2026-1-1' },
    { from: '2025-01-01T20:30:30' },
    { kind: 'A' },
    { key: 'redraft' },
    { title: '' },
    { title: '🌱a' },
    { title: '\0' },
  ])
    assert.throws(() => validate(schema, args), invalid(...Object.keys(args)))
})

test('拒绝原型字段和访问器，错误不含传入值', () => {
  const schema = object({ query: object({ token: { type: 'string', enum: ['a'] } }) })
  for (const input of [null, [], 1, Object.create({ query: {} })])
    assert.throws(() => validate(schema, input), invalid('$'))
  for (const key of ['__proto__', 'prototype', 'constructor', 'toString']) {
    const nested = object({ [key]: { type: 'string' } })
    assert.throws(
      () => validate(object({ query: nested }), { query: { [key]: 'x' } }),
      invalid('query.' + key),
    )
  }
  for (const query of [
    { token: 'private-secret' },
    {
      get token() {
        throw Error('private-secret')
      },
    },
  ])
    assert.throws(
      () => validate(schema, { query }),
      (e) => {
        assert.equal(e.code, 'INVALID_ARGUMENT')
        assert.deepEqual(e.fields, ['query.token'])
        assert.doesNotMatch(e.message + JSON.stringify(e), /private-secret/)
        return true
      },
    )
})

test('限制深度、节点数和累计字符串大小', () => {
  const schema = object({ rows: { type: 'array', items: { type: 'string' } } })
  assert.throws(() => validate(schema, { rows: Array(5000).fill('x') }), invalid('rows'))
  assert.throws(() => validate(schema, { rows: Array(2).fill('a'.repeat(40000)) }), invalid('rows[1]'))
  let nested = schema,
    input = {}
  for (let i = 0; i < 20; i++) {
    nested = object({ child: nested })
    input = { child: input }
  }
  assert.throws(() => validate(nested, input), { code: 'INVALID_ARGUMENT' })
})
