// Only translate declarations from native --help-json. Global CLI options are
// transport settings, not inputs to individual methods.
const types = new Map([
  ['string', 'string'],
  ['int', 'integer'],
  ['int64', 'integer'],
  ['bool', 'boolean'],
])

function check(ok) {
  if (!ok) throw Object.assign(new Error('官方 CLI 的 --help-json 格式不正确'), { code: 'INVALID_HELP' })
}

function identifier(value) {
  check(
    typeof value === 'string' &&
      /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(value) &&
      !Object.hasOwn(Object.prototype, value) &&
      value !== 'prototype',
  )
  return value
}

function risk({ writes, annotations }) {
  if (['destructive', 'prod-mutation'].includes(annotations?.risk)) return 'high-risk-write'
  if (writes === true) return 'write'
  if (annotations?.risk !== undefined && annotations.risk !== 'read') return 'unknown'
  return writes === false ? 'read' : 'unknown'
}

// Toy supplies arity once for the whole argument list. Douyin declares
// optionality and help on each argument separately.
function positions(args, toy) {
  if (args === undefined) return []
  if (!toy) {
    check(Array.isArray(args))
    return args
  }
  check(args && Array.isArray(args.names))
  const { names, min, max, variadic = false } = args
  check(Number.isInteger(min) && min >= 0 && min <= names.length)
  check(typeof variadic === 'boolean' && (variadic ? names.length > 0 && max === -1 : max === names.length))
  return names.map((name, i) => ({ name, optional: i >= min, variadic: variadic && i === names.length - 1 }))
}

// Toy serializes numeric and boolean defaults as strings. Keep native
// string defaults (including numeric-looking Douyin values) as strings.
function scalar(value, type) {
  if (type === 'boolean' && (value === 'true' || value === 'false')) return value === 'true'
  if (type === 'integer') {
    if (typeof value === 'string' && /^-?\d+$/.test(value)) value = Number(value)
    check(Number.isSafeInteger(value))
  } else check(typeof value === type)
  return value
}

function definition(command, path, toy) {
  check(command.implemented === undefined || typeof command.implemented === 'boolean')
  check(command.writes === undefined || typeof command.writes === 'boolean')
  const properties = {},
    required = [],
    args = [],
    flags = {}
  const method = {
    path,
    description: command.short ?? command.help ?? command.long ?? '',
    input: { type: 'object', properties, required, additionalProperties: false },
    output: null,
    risk: risk(command),
    binding: { args, flags },
  }
  check(typeof method.description === 'string')
  if (typeof command.long === 'string') method.details = command.long
  if (command.annotations?.risk !== undefined && method.risk === 'unknown')
    method.unsupported = '无法识别官方风险标记'
  if (command.implemented === false) method.unsupported = '官方 CLI 尚未实现此命令'

  function add(name, field, schema, mandatory) {
    check(!Object.hasOwn(properties, name))
    const description = field.usage ?? field.help
    if (description !== undefined) {
      check(typeof description === 'string')
      schema.description = description
    }
    properties[name] = schema
    if (mandatory) required.push(name)
  }

  const positional = positions(command.args, toy)
  for (const [i, arg] of positional.entries()) {
    const name = identifier(arg?.name)
    check(arg.variadic === undefined || typeof arg.variadic === 'boolean')
    check(typeof arg.optional === 'boolean' && (!arg.variadic || i === positional.length - 1))
    if ((arg.type !== undefined && arg.type !== 'string') || (!arg.optional && positional[i - 1]?.optional))
      method.unsupported = '官方 CLI 位置参数格式暂不支持'
    const schema = arg.variadic
      ? { type: 'array', items: { type: 'string' }, minItems: 1 }
      : { type: 'string' }
    add(name, arg, schema, !arg.optional)
    args.push(name)
  }

  const options = command.flags ?? []
  check(Array.isArray(options))
  for (const flag of options) {
    check(typeof flag?.name === 'string' && typeof flag.type === 'string')
    const name = identifier(flag.name.replace(/^--/, ''))
    check(flag.required === undefined || typeof flag.required === 'boolean')
    const type = types.get(flag.type)
    const schema = {}
    if (!type) method.unsupported = '官方 CLI 参数类型暂不支持'
    else {
      schema.type = type
      if (flag.choices !== undefined) {
        check(Array.isArray(flag.choices) && flag.choices.length)
        schema.enum = flag.choices.map((value) => scalar(value, type))
      }
      if (flag.default !== undefined) schema.default = scalar(flag.default, type)
    }
    add(name, flag, schema, flag.required)
    flags[name] = name
  }
  return method
}

export function fromHelp(channel, raw) {
  const toy = channel === 'bilibili'
  check(toy || channel === 'douyin')
  check(typeof raw?.version === 'string' && raw.version.trim())
  check(raw.name === undefined || raw.name === (toy ? 'toy' : 'douyin-interact-bridge-cli'))
  const methods = [],
    seen = new Set()
  function visit(commands, parent) {
    check(Array.isArray(commands))
    for (const command of commands) {
      check(Array.isArray(command?.path) && command.path.length)
      const path = command.path.map(identifier)
      check(path.length > parent.length && parent.every((part, i) => path[i] === part))
      const key = path.join(' ')
      check(!seen.has(key))
      seen.add(key)
      const children = command.subcommands ?? []
      check(Array.isArray(children))
      if (children.length) visit(children, path)
      else methods.push(definition(command, path, toy))
    }
  }
  visit(raw.commands, [])
  return { version: raw.version, methods }
}
