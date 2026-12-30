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
    assert.match(guide, /^lightfold schema taptap\.versions --json$/m)
    assert.match(guide, /^lightfold native taptap versions --dev-id DEV_ID --app-id APP_ID --json$/m)
    assert.match(guide, /^import \{ capabilities, schema, query \} from 'lightfold-cli'$/m)
    assert.match(guide, /^lightfold \.\/game\.zip --(?:en|json)$/m)
    assert.match(guide, /^lightfold check --root \.\/game-port --verify --(?:en|json)$/m)
    assert.match(guide, /^lightfold publish --root \.\/game-port --to taptap --json$/m)
    assert.doesNotMatch(guide, /^(?:npx )?h5port\s/m)
    for (const [, name] of guide.matchAll(/^lightfold ([a-z][\w-]*)\b/gm))
      assert.ok(Object.hasOwn(commands, name), name)
  }
})
