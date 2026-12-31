#!/usr/bin/env node
import { scheduleUpdate } from '../lib/auto-update.mjs'
import { englishError, englishResult } from '../lib/english.mjs'
import { hasProject } from '../lib/compat.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { commands, describe } from '../lib/commands.mjs'
import { capabilities, query, catalog, inspectArtifact } from '../lib/api.mjs'
import { invokeFromCli } from '../lib/dynamic/invoke.mjs'
import { parseJson } from '../lib/provider-tools.mjs'
import { channels, home, assert } from '../lib/core.mjs'

const argv = process.argv.slice(2)
const version = JSON.parse(fs.readFileSync(path.join(home, 'package.json'))).version
let json = argv.includes('--json')
let en = argv.includes('--en')
let command, options

function help(name) {
  if (name && !Object.hasOwn(commands, name)) return describe(name)
  if (json) return describe(name)
  if (name) {
    const item = commands[name]
    return [
      item.usage,
      item.description,
      Object.entries(item.options)
        .map(([k, v]) => '--' + k + (v.type === 'string' ? ' VALUE' : ''))
        .join('  '),
      ...(['channels', 'access'].includes(name)
        ? [
            'lightfold schema xhs --json   (Xiaohongshu MiniTool and mini game API catalog)',
            'lightfold api redminitool.agent-management.status --root ./native-project --json',
          ]
        : []),
      ...(['schema', 'api'].includes(name)
        ? [
            'lightfold schema --writes --json   (classified writes only, also check --risk unknown)',
            'lightfold schema --status WRITE_DISABLED --json   (blocker, reason and optional relatedMethods)',
            'lightfold schema --blocker platform --json   (platform limits, distinct from unverified contracts)',
            'The caller chooses targets, obtains approval, sequences calls and reconciles results. Related methods never run automatically.',
            'lightfold schema --added 0.41 --json   (mapped writes added in 0.41)',
            'lightfold schema --blocker artifact --json   (why a write is disabled)',
            'Check writeMode and --input JSON. A dry run plans the call without validating remote access or proving the project compiles.',
            'For mapped writes, inspect artifact, fileOutput and steps. After approval use --execute --confirm-write <planSha256>. Existing methods have their own requirements.',
            'lightfold schema --stage all --json   (index, schema or callable)',
            'lightfold schema --status RESTRICTED --json   (filter by exact status)',
            'lightfold schema --plannable --json   (CLI dispatch, plan with --dry-run)',
            'lightfold schema taptap --search h5 --callable --json',
            'lightfold schema bilibili.toy --installed --json',
            'lightfold schema bili-sgame --json   (Bilibili mini game CLI and server APIs)',
            'lightfold schema poki.cli.data --callable --json',
            'lightfold schema leyuan --callable --json',
            'lightfold schema alipay --json',
            'lightfold schema quickgame.qg.build --json',
            'lightfold schema xhs --callable --json',
            'lightfold schema redminitool.upload-check --json',
            'lightfold schema redminitool --risk high-risk-write --callable --json',
            'Inspect each method and use --dry-run. A plan with maySubmit requires separate approval and --confirm-submit.',
            'lightfold schema douyin.bridge.list --json',
            'lightfold schema toutiao --callable --json   (Douyin mini games, distinct from douyin.bridge)',
            'lightfold schema wechat --callable --json',
            'lightfold schema --risk preflight --json',
            'lightfold api toutiao.dymg.game.game-list --dry-run --json',
            'dymg needs Node.js 24.x. Omit --root for account queries such as game.game-list.',
            'WeChat helper uses input.workspace (absolute). CI get-compiled-result uses --root. CI upload/preview use appid and projectPath without --root.',
            `lightfold api bilibili.toy.plaza.list --input '{"page":1,"size":3}' --dry-run --json`,
            '--input takes JSON or - for stdin. Supply IDs via input or --root. rootMode=binding uses a Lightfold project. native-project uses the platform project.',
            'callable indicates local permission. Check authentication separately. Use --installed for CLI checks. HTTP definitions come from official docs.',
            'Read resultPath in the response. Mapped writes use data. TapTap reads may use data.data.result.',
          ]
        : []),
      ...(name === 'native'
        ? [
            'lightfold native --json',
            'lightfold schema taptap.versions',
            'lightfold native taptap versions --dev-id DEV_ID --app-id APP_ID --json',
          ]
        : []),
      ...(name === 'init'
        ? ['lightfold ./game.zip --to taptap,wechat,toutiao,bilibili --json', 'lightfold init --example --en']
        : []),
    ].join('\n')
  }
  return [
    'Lightfold ' + version + ' · Game platform adapters',
    'lightfold --example --en   /   build four local packages without an account',
    'lightfold ./game.zip --en   /   or pass a single HTML file or a web build folder',
    `lightfold api bilibili.toy.update --input '{"id":"101","path":"./dist"}' --dry-run --en --json`,
    'lightfold schema --json   /   lightfold schema taptap --callable --json',
    'lightfold schema xhs --json   /   Xiaohongshu MiniTool & mini game APIs',
    'lightfold api <method> --input JSON --json   /   use --dry-run to plan offline',
    'lightfold native --json   /   taptap.versions returns the first 20. Use schema taptap --search h5 for pagination.',
    'lightfold ./game.zip --json   /   lightfold check --root game-port --official',
    'Use --help on a command. --json keeps the machine interface. Uploads require --execute.',
    '',
    ...Object.values(commands).map((o) => o.name.padEnd(19) + o.description),
  ].join('\n')
}

function parse() {
  const options = Object.assign({}, ...Object.values(commands).map((c) => c.options))
  const { positionals, values, tokens } = parseArgs({
    args: argv,
    options,
    allowPositionals: true,
    tokens: true,
  })
  json = !!values.json
  en = !!values.en
  const flags = tokens.filter((t) => t.kind === 'option').map((t) => t.name)
  assert(new Set(flags).size === flags.length, '请勿重复传入参数')
  let [cmd, ...args] = positionals
  if (cmd === 'help') {
    values.help = true
    cmd = args.shift()
    if (cmd === 'all') cmd = undefined
  }
  if (cmd === undefined && values.example) cmd = 'init'
  if (cmd && !Object.hasOwn(commands, cmd) && (path.isAbsolute(cmd) || /^(?:\.{1,2}(?:[\\/]|$))|\.(?:zip|html?)$/i.test(cmd) ||
      (fs.lstatSync(cmd, { throwIfNoEntry: false })?.isDirectory() && fs.existsSync(path.join(cmd, 'index.html'))))) {
    args.unshift(cmd)
    cmd = 'init'
  }
  if (!cmd && (values.help || flags.every((k) => k === 'en'))) return { opts: { help: true } }
  if (!Object.hasOwn(commands, cmd))
    throw Object.assign(Error('未知命令，请使用 lightfold schema'), { code: 'UNSUPPORTED_COMMAND' })
  const spec = commands[cmd]
  const extra = flags.filter((k) => !Object.hasOwn(spec.options, k))
  if (extra.length)
    throw Object.assign(Error('不支持的参数 ' + extra.join(', ')), {
      code: 'INVALID_ARGUMENT',
      fields: extra,
    })
  assert(args.length <= spec.maxArgs, '参数过多，请检查路径引号和命令用法')
  assert(
    Object.values(values).every((v) => typeof v !== 'string' || v.trim()),
    '参数不能为空',
  )
  return { cmd, args, opts: values }
}

async function main() {
  if (argv.length === 1 && ['--version', '-v', 'version'].includes(argv[0])) return version
  const { cmd, args, opts } = parse()
  command = cmd
  options = opts
  if (opts.help && cmd === 'data' && !json)
    return help(cmd) + '\n' + (await import('../lib/data.mjs')).dataHelp
  if (opts.help && cmd === 'dashboard' && !json)
    return help(cmd) + '\n' + (await import('../lib/dashboard.mjs')).dashboardHelp
  if (opts.help) return help(cmd)
  const [x, y] = args
  if (cmd === 'schema') {
    const { json: _, en: _en, ...filters } = opts
    if (Object.keys(filters).length) return catalog(x, filters)
    if (!x) {
      const { providers, total, summary } = await catalog()
      return {
        ...describe(),
        providers,
        total,
        summary,
        stages: {
          index: 'Missing input or output contract. Discovery only.',
          schema: 'Input and output documented. No approved execution binding.',
          callable: 'Execution supported. Check credentials, target and status before calling.',
        },
        additions: 'lightfold schema --added 0.41 --json',
        writes: 'lightfold schema --writes --json / lightfold schema --status WRITE_DISABLED --json',
        boundaries: 'Check status and reason. --writes omits unclassified risk (see --risk unknown). The caller handles target selection, approval, sequencing and follow-up. Check each relatedMethods entry separately.',
        mappedWrites: 'Inspect artifact, fileOutput and steps. Use explicit input and --dry-run. After approval, pass --execute --confirm-write <planSha256> for that input. Also require --confirm-submit if maySubmit is true.',
        counts: 'total and summary describe returned items. Each provider reports full scope plus matched and matchedSummary.',
        verification: 'offline = bundled contract, documented = API reference, tool-checked = local tool examined. Account access is not tested by schema.',
        plannable: 'General release/build dispatch only. Two MiniTool writes have their own preview plans and require a native project.',
        filters: 'lightfold schema --stage all|index|schema|callable --json  /  lightfold schema --status READ_ALLOWED --json',
        discovery: 'lightfold schema <channel> --callable --json',
        invocation: 'lightfold api <name> --input JSON --json',
      }
    }
    const [channel, action, ...rest] = x.split('.')
    if (
      Object.hasOwn(commands, x) ||
      (action &&
        !rest.length &&
        Object.hasOwn(capabilities().channels, channel) &&
        capabilities().channels[channel].actions.includes(action))
    )
      return describe(x)
    return catalog(x)
  }
  if (cmd === 'inspect-artifact') return inspectArtifact(x, opts.file, { kind: opts.kind })
  if (cmd === 'api') {
    assert(x, '请先运行 lightfold schema --json 获取可调用的方法名')
    let input = {}
    if (opts.input !== undefined) {
      try {
        const raw = opts.input === '-' ? fs.readFileSync(0, 'utf8') : opts.input
        if (Buffer.byteLength(raw) > 131072) throw Error()
        input = parseJson(raw)
      } catch {
        throw Object.assign(Error('请提供不超过 128 KiB 的 JSON 参数对象'), {
          code: 'INVALID_ARGUMENT',
          fields: ['input'],
        })
      }
    }
    return invokeFromCli(
      x,
      { input, root: opts.root, dryRun: opts['dry-run'], execute: opts.execute },
      opts['confirm-submit'],
      opts['confirm-write'],
    )
  }
  if (cmd === 'channels') {
    const { sources } = await import('../lib/dynamic/catalog.mjs')
    return Object.fromEntries(
      Object.entries(channels).map(([id, settings]) => {
        const linked = Object.values(sources).some((s) => s.prefix.split('.')[0] === id)
        return [
          id,
          linked ? { ...settings, discovery: 'lightfold schema ' + id + ' --callable --json' } : settings,
        ]
      }),
    )
  }
  if (cmd === 'native') {
    const { json: _, ...input } = opts
    if (!args.length && !Object.keys(input).length) return capabilities()
    const params = Object.fromEntries(
      Object.entries(input).map(([k, v]) => [
        k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()),
        k === 'days' ? Number(v) : v,
      ]),
    )
    if (
      params.root === undefined &&
      !Object.keys(params).some((k) => k.endsWith('Id')) &&
      hasProject('.')
    )
      params.root = '.'
    return query(x, y, params)
  }
  if (cmd === 'dy-auth') return (await import('../lib/dy-report.mjs')).dyAuth(x)
  return (await import('../lib/cli-project.mjs')).dispatch(cmd, args, opts)
}

try {
  const result = await main()
  if (en) englishResult(command, result)
  if (result?.ok === false) process.exitCode = 2
  console.log(typeof result === 'string' && !json ? result : JSON.stringify(result, null, json ? 0 : 2))
  if (!process.exitCode) scheduleUpdate(command, options)
} catch (error) {
  process.exitCode = 1
  const badFlag = String(error.code).startsWith('ERR_PARSE_ARGS')
  const message = badFlag ? 'Invalid CLI arguments. See lightfold --help.' : en ? englishError(error) : error.message
  if (json)
    console.log(
      JSON.stringify({
        ok: false,
        code: badFlag ? 'INVALID_ARGUMENT' : error.code || 'INVALID_ARGUMENT',
        fields: error.fields,
        blocker: error.blocker,
        relatedMethods: error.relatedMethods,
        providerCode: error.providerCode,
        providerExit: error.providerExit,
        receipt: error.receipt,
        error: message,
      }),
    )
  else console.error('Lightfold  ' + message.replace(/[\x00-\x1f\x7f-\x9f]/g, ' '))
}
