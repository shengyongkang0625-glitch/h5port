import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { channels, home, read } from '../lib/core.mjs'
import { capabilities } from '../lib/api.mjs'
import { commands } from '../lib/commands.mjs'

const zh = read(resolve(home, 'README.md'))
const en = read(resolve(home, 'README.en.md'))
const table = read(resolve(home, 'docs/channels.md'))

test('渠道表逐项覆盖构建目标，双语说明区分构建目标、原生查询渠道和动作数', () => {
  const keys = [...table.matchAll(/^\| ([a-z0-9]+) \|/gm)].map(m => m[1])
  assert.deepEqual(keys.sort(), Object.keys(channels).sort())
  const providers = Object.values(capabilities().channels)
  const actions = providers.flatMap(p => p.actions).length
  assert.ok(zh.includes(keys.length + ' 个构建目标'))
  assert.ok(zh.includes(providers.length + ' 个渠道，共 ' + actions + ' 个动作'))
  assert.ok(en.includes(keys.length + ' build targets and ' + actions + ' native read operations'))
  assert.ok(en.includes('across ' + (providers.length === 6 ? 'six' : providers.length) + ' providers'))
  for (const doc of [table, zh, en])
    for (const [, id, action] of doc.matchAll(/(?:`|lightfold )native ([a-z0-9]+) ([a-z0-9]+)/g))
      assert.ok(channels[id]?.native.includes(action), id + '.' + action)
})

test('中英文 README 提供有效的接口查询、构建、预检和发布计划示例', () => {
  for (const guide of [zh, en]) {
    assert.match(guide, /^# Lightfold\s/)
    assert.ok(guide.includes('](docs/channels.md)'))
    assert.ok(guide.includes('](docs/migration.md)'))
    assert.match(guide, /^lightfold inspect-artifact taptap --file \/absolute\/game\.zip --json$/m)
    assert.ok(guide.includes('requiredOutput'))
    assert.match(guide, /^lightfold schema taptap\.versions --json$/m)
    assert.match(guide, /^lightfold native taptap versions --dev-id DEV_ID --app-id APP_ID --json$/m)
    assert.match(guide, /^import \{ capabilities, schema, query \} from 'lightfold-cli'$/m)
    assert.match(guide, /^lightfold \.\/game\.zip --(?:en|json)$/m)
    assert.match(guide, /^lightfold check --root \.\/game-port --verify --(?:en|json)$/m)
    assert.match(guide, /^lightfold publish --root \.\/game-port --to taptap --json$/m)
    assert.doesNotMatch(guide, /harbor|h5port/i)
    for (const [, name] of guide.matchAll(/^lightfold ([a-z][\w-]*)\b/gm))
      assert.ok(Object.hasOwn(commands, name), name)
  }
})

test('两份 README 的首次调用只有本地参数校验，CLI 和 Node 返回一致的回执', async () => {
  const { execFileSync } = await import('node:child_process')
  const { catalog, invoke } = await import('../lib/api.mjs')
  const method = 'bilibili.toy.update'
  const spec = await catalog(method)
  for (const guide of [zh, en]) {
    const first = guide.match(/^lightfold api (.+)$/m)?.[1]
    const plan = /^bilibili\.toy\.update --input '([^']+)' --dry-run(?: --en)? --json$/.exec(first)
    assert.ok(plan, first)
    const input = JSON.parse(plan[1])
    assert.deepEqual(input, { id: '101', path: './dist', yes: false })
    const argv = [resolve(home, 'bin/lightfold.mjs'), 'api', method, '--input', plan[1], '--dry-run', ...(guide === en ? ['--en'] : []), '--json']
    const cli = JSON.parse(execFileSync(process.execPath, argv, { encoding: 'utf8' }))
    const js = await invoke(method, { input, dryRun: true })
    assert.equal(cli.executed, false)
    assert.equal(js.executed, false)
    assert.equal(cli.maySubmit, false)
    assert.equal(cli.receipt.state, 'planned')
    assert.equal(cli.receipt.contractSha256, spec.contractSha256)
    assert.deepEqual(cli.receipt, js.receipt)
  }
})

test('release notes, CLI discovery and the installed contract list share the same counts', async () => {
  const { catalog } = await import('../lib/api.mjs')
  const { total, summary } = await catalog()
  const added = await catalog('', { added: '0.37' })
  const mapped = await catalog('', { added: '0.38' })
  const files = await catalog('', { added: '0.39' })
  const previous = await catalog('', { added: '0.40' })
  const current = await catalog('', { added: '0.41' })
  for (const guide of [zh, en]) {
    for (const n of [total, ...Object.values(summary.stages), summary.statuses.READ_ALLOWED, added.total, mapped.total, files.total, previous.total, current.total, summary.writeModes.mapped,
      summary.statuses.WRITE_DISABLED, summary.statuses.EXECUTE_REQUIRED])
      assert.ok(guide.includes(String(n)))
    for (const cmd of ['--status WRITE_DISABLED', '--blocker platform', '--blocker merchant', '--risk unknown', '--writes', '--added 0.41', '--added 0.40', '--blocker contract', '--added 0.39', '--blocker multi_step', '--added 0.38', '--blocker artifact', '--added 0.37', '--status READ_ALLOWED', '--stage schema'])
      assert.ok(guide.includes('lightfold schema ' + cmd + ' --json'))
  }
  const plans = (guide) => guide.replaceAll(' --en --json', ' --json').split('\n').filter((line) => /^lightfold api .* --dry-run --json$/.test(line))
  assert.deepEqual(plans(zh), plans(en))
})
