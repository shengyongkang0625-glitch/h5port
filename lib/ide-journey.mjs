import { setTimeout as sleep } from 'node:timers/promises'
import { isProxy } from 'node:util/types'
import { assert } from './core.mjs'

const int = (n, min, max) => Number.isInteger(n) && n >= min && n <= max
const data = (obj, key) => Object.hasOwn(Object.getOwnPropertyDescriptor(obj, key) ?? {}, 'value')
function fields(obj, names) {
  return (
    obj &&
    typeof obj === 'object' &&
    !isProxy(obj) &&
    Object.getPrototypeOf(obj) === Object.prototype &&
    Reflect.ownKeys(obj).every((key) => names.includes(key) && data(obj, key))
  )
}
function list(arr, min, max) {
  if (
    isProxy(arr) ||
    !Array.isArray(arr) ||
    Object.getPrototypeOf(arr) !== Array.prototype ||
    !int(arr.length, min, max) ||
    Reflect.ownKeys(arr).length !== arr.length + 1
  )
    return false
  for (let i = 0; i < arr.length; i++) if (!data(arr, i)) return false
  return true
}

// Explicit subset of play-mini. Never silently discard an unsupported action or assertion.
export function parseIdeJourney(input) {
  assert(
    fields(input, ['width', 'height', 'steps', 'startup', 'save']),
    'IDE 路线只支持 width、height、steps、startup 和 save',
  )
  const { width, height, startup = 1200, save } = input
  assert(int(width, 240, 2560) && int(height, 240, 2560), '路线宽高应为 240 至 2560 的整数')
  assert(int(startup, 0, 20000), 'startup 需为 0 至 20000 毫秒')
  assert(list(input.steps, 1, 24), 'IDE 路线需要 1 至 24 次点按')
  const steps = input.steps.map((s) => {
    assert(fields(s, ['tap', 'wait']) && list(s.tap, 2, 2), 'IDE 只支持 tap 坐标对和可选的 wait')
    const [x, y] = s.tap
    assert(int(x, 0, width - 1) && int(y, 0, height - 1), '点按需使用路线视口内的整数坐标')
    const { wait = 350 } = s
    assert(int(wait, 0, 10000), 'wait 需为 0 至 10000 毫秒')
    return { tap: [x, y], wait }
  })
  assert(steps.reduce((n, s) => n + s.wait, startup) <= 60000, '含启动在内的总等待不能超过 60 秒')
  assert(fields(save, ['key', 'field', 'equals']), 'IDE 路线需要 save.key、field 和 equals 存档断言')
  const { key, field, equals } = save
  const reserved = /^(?:__proto__|prototype|constructor)$/
  assert(
    typeof key === 'string' && /^[\p{L}\p{N}_.:-]{1,128}$/u.test(key) && !reserved.test(key),
    '请填写有效的游戏存档键名',
  )
  assert(
    typeof field === 'string' &&
      field.length <= 128 &&
      (!field ||
        (field.split('.').length <= 8 &&
          field.split('.').every((k) => /^[\p{L}\p{N}_-]+$/u.test(k) && !reserved.test(k)))),
    '存档字段用点分隔，最多 8 层，留空表示整个值',
  )
  assert(
    typeof equals === 'boolean' ||
      (Number.isFinite(equals) && Math.abs(equals) <= Number.MAX_SAFE_INTEGER) ||
      (typeof equals === 'string' && equals.length <= 128 && (field || equals.length)),
    '存档目标需为布尔值、有限数字或短字符串，整个值不能断言为空字符串',
  )
  return { width, height, startup, steps, save: { key, field, equals } }
}

// Runs entirely inside the simulator. Do not export a storage value, enumerate
// other keys, invoke getters or retain a baseline on the game global.
function matchSave({ key, field, equals }) {
  try {
    let value = tt.getStorageSync(key)
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value)
      } catch {}
    }
    if (field) {
      for (const part of field.split('.')) {
        if (!value || typeof value !== 'object') return '{"matched":false}'
        const entry = Object.getOwnPropertyDescriptor(value, part)
        if (!entry) return '{"matched":false}'
        if (!Object.prototype.hasOwnProperty.call(entry, 'value')) return '{}'
        value = entry.value
      }
    }
    return value === equals ? '{"matched":true}' : '{"matched":false}'
  } catch {
    return '{}'
  }
}

export async function runIdeJourney(journey, { width, height, run }) {
  const steps = []
  const fail = (reason, matched = false) => ({ ok: false, reason, steps, changed: false, matched })
  let route
  try {
    route = parseIdeJourney(journey)
  } catch {
    return fail('触控路线无效')
  }
  if (!int(width, 1, 8192) || !int(height, 1, 8192) || (width - height) * (route.width - route.height) < 0)
    return fail('模拟器视口无效或与路线方向不符')

  // Only the freshly validated scalar fields enter the expression as JSON literals.
  const args = JSON.stringify(route.save).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
  const js = `(${matchSave.toString()})(${args})`
  async function command(name, argv) {
    const reply = await run(name, argv)
    if (reply?.ok !== true || reply.result?.success !== true) throw Error('IDE')
    return reply.result
  }
  async function probe() {
    const { returnValue } = await command('miniapp-execute-js', ['--js', js])
    if (returnValue === '{"matched":false}') return false
    if (returnValue === '{"matched":true}') return true
    throw Error('IDE')
  }
  let failure = '无法读取操作前的存档断言'
  try {
    if (route.startup) await sleep(route.startup)
    if (await probe()) return fail('操作前存档已满足目标，未执行点按', true)
    const scale = (p, from, to) => Math.min(to - 1, Math.round((p * to) / from))
    for (const { tap, wait } of route.steps) {
      const x = scale(tap[0], route.width, width)
      const y = scale(tap[1], route.height, height)
      const step = { tap, css: [x, y], ok: false }
      steps.push(step)
      failure = '第 ' + steps.length + ' 次点按未确认'
      const start = performance.now()
      const result = await command('miniapp-tap', ['--x', String(x), '--y', String(y)])
      if ((result.x !== undefined && result.x !== x) || (result.y !== undefined && result.y !== y))
        return fail(failure)
      step.ok = true
      // The window-bound runner may have captured a screenshot during this call.
      const left = wait - (performance.now() - start)
      if (left > 0) await sleep(Math.ceil(left))
    }
    failure = '无法读取操作后的存档断言'
    if (!(await probe())) return fail('点按后存档未满足目标')
    return { ok: true, steps, changed: true, matched: true }
  } catch {
    // IDE errors and result.content can echo the probe or private game data.
    return fail(failure)
  }
}
