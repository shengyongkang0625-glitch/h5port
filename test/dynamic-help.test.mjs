import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromHelp } from '../lib/dynamic/help-tree.mjs'

test('Toy 只收叶子，history [path] 本身可调用但不单独计数，缺失 writes 时保留 unknown', () => {
  const result = fromHelp('bilibili', {
    name: 'toy',
    version: 'v1',
    global_flags: [{ name: 'json', type: 'bool' }],
    commands: [
      {
        path: ['history'],
        args: { names: ['path'], min: 0, max: 1 },
        subcommands: [
          {
            path: ['history', 'clear'],
            short: '清空记录',
            long: '仅清空本机记录',
            flags: [{ name: 'yes', type: 'bool', default: 'false', usage: '直接清空' }],
          },
        ],
      },
    ],
  })
  assert.equal(result.version, 'v1')
  assert.equal(result.methods.length, 1)
  const [method] = result.methods
  assert.deepEqual(method.path, ['history', 'clear'])
  assert.equal(method.description, '清空记录')
  assert.equal(method.details, '仅清空本机记录')
  assert.equal(method.risk, 'unknown')
  assert.deepEqual(method.binding, { args: [], flags: { yes: 'yes' } })
  assert.deepEqual(method.input.properties.yes, { type: 'boolean', default: false, description: '直接清空' })
})

test('Toy 保留可变尾参、位置顺序、数字默认值和原生风险声明', () => {
  const { methods } = fromHelp('bilibili', {
    version: 'v1',
    commands: [
      {
        path: ['grant'],
        writes: true,
        annotations: { risk: 'prod-mutation' },
        args: { names: ['storage-id', 'uid'], min: 2, max: -1, variadic: true },
      },
      { path: ['delete'], writes: true, annotations: { risk: 'destructive' } },
      {
        path: ['edit'],
        writes: true,
        args: { names: ['id', 'path'], min: 0, max: 2 },
        flags: [{ name: 'days', type: 'int64', default: '30' }],
      },
    ],
  })
  assert.deepEqual(
    methods.map((m) => m.risk),
    ['high-risk-write', 'high-risk-write', 'write'],
  )
  assert.deepEqual(methods[0].binding.args, ['storage-id', 'uid'])
  assert.deepEqual(methods[0].input.required, ['storage-id', 'uid'])
  assert.deepEqual(methods[0].input.properties.uid, { type: 'array', items: { type: 'string' }, minItems: 1 })
  assert.deepEqual(methods[2].input.required, [])
  assert.deepEqual(methods[2].input.properties.days, { type: 'integer', default: 30 })
})

test('抖音使用完整命令路径，区分位置参数和选项，保留枚举及字符串默认值', () => {
  const {
    methods: [method],
  } = fromHelp('douyin', {
    version: '1',
    commands: [
      {
        path: ['perf', 'compare'],
        help: '比较',
        writes: false,
        implemented: true,
        args: [
          { name: 'task_id', optional: false, help: '任务' },
          { name: 'dir', optional: true },
        ],
        flags: [
          {
            name: '--sample-rate',
            type: 'string',
            required: true,
            choices: ['1', '2'],
            default: '1',
            help: '频率',
          },
        ],
      },
    ],
  })
  assert.deepEqual(method.path, ['perf', 'compare'])
  assert.equal(method.description, '比较')
  assert.equal(method.risk, 'read')
  assert.equal(method.output, null)
  assert.deepEqual(method.binding, { args: ['task_id', 'dir'], flags: { 'sample-rate': 'sample-rate' } })
  assert.deepEqual(method.input, {
    type: 'object',
    additionalProperties: false,
    required: ['task_id', 'sample-rate'],
    properties: {
      task_id: { type: 'string', description: '任务' },
      dir: { type: 'string' },
      'sample-rate': { type: 'string', enum: ['1', '2'], default: '1', description: '频率' },
    },
  })
})

test('拒绝非法路径和重复字段，无法表达的类型及未实现命令明确标记', () => {
  const read = (...commands) => fromHelp('douyin', { version: '1', commands })
  const command = { path: ['run'] }
  const invalid = { code: 'INVALID_HELP' }
  for (const name of ['--help', '../run', 'run now', '__proto__', 'constructor'])
    assert.throws(() => read({ path: [name] }), invalid)
  assert.throws(() => read(command, command), invalid)
  assert.throws(() => read({ ...command, subcommands: [{ path: ['other', 'run'] }] }), invalid)
  assert.throws(() => read({ ...command, flags: [{ name: '--constructor', type: 'string' }] }), invalid)
  assert.throws(
    () => read({ ...command, args: [{ name: 'x', optional: true }], flags: [{ name: '--x', type: 'bool' }] }),
    invalid,
  )
  assert.ok(read({ ...command, flags: [{ name: '--future', type: 'future' }] }).methods[0].unsupported)
  assert.ok(read({ ...command, implemented: false }).methods[0].unsupported)
})
