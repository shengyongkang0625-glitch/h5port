// Transport contracts. All keys and option names are pinned here. A binding
// describes one official action, never approval of a subsequent action.
import { encode } from './dynamic/encode.mjs'
import path from 'node:path'
import { types } from 'node:util'
import { validate } from './dynamic/validate.mjs'
import { fail } from './dynamic/primitives.mjs'
import { resolveWechatCiModule } from './wechat-ci.mjs'

const str = { type: 'string', minLength: 1, maxLength: 4096 }
const absolute = { ...str, absolutePath: true }
const destination = { ...absolute, description: 'New file in an existing directory' }
const text = { ...str, minLength: 0 }
const flag = { type: 'boolean' }
const choice = (...values) => ({ ...str, enum: values })
const num = { type: 'integer', minimum: 0, maximum: 1 }
const id = { type: 'integer', format: 'int64', minimum: 1 }
const obj = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const tap = { developer_id: id, app_id: id }
const toy = {
  path: str,
  title: str,
  category: choice('GAME', 'INTERACTIVE_PLAY', 'TOOL', 'TEST', 'GUIDE', 'COLLECTION', 'OTHER'),
  visibility: choice('link-only', 'public'),
  theme: choice('dark', 'light'),
  poster: str,
  icon: str,
  watermark: flag,
  activity: str,
  yes: flag,
}
const site = { dir: str, task: str, new: flag, title: { ...str, maxLength: 30 }, cover: str }
const wx = {
  appid: str,
  projectPath: absolute,
  ignores: { type: 'array', items: str, maxItems: 128 },
  setting: obj({
    useProjectConfig: flag,
    es6: flag,
    es7: flag,
    disableUseStrict: flag,
    minify: flag,
    minifyJS: flag,
    minifyWXML: flag,
    minifyWXSS: flag,
    codeProtect: flag,
    autoPrefixWXSS: flag,
    compileWorklet: flag,
  }),
  robot: { type: 'integer', minimum: 1, maximum: 30 },
  threads: { type: 'integer', minimum: 0 },
  useCOS: flag,
  desc: text,
}
const wxPreview = {
  version: { ...str, description: '兼容 SDK 参数。miniprogram-ci 2.1.31 生成预览时会将版本固定为 0.0.1。' },
  qrcodeOutputDest: destination,
  qrcodeFormat: { ...choice('image', 'base64'), default: 'image' },
  scene: { type: 'integer', minimum: 1 },
  pagePath: text,
  searchQuery: text,
  bigPackageSizeSupport: flag,
}
const ide = { path: absolute }
const fields = ['minigame-query', 'minigame-scene', 'minigame-launch-from', 'minigame-location']
const taps = ['--dev-id', ':developer_id', '--app-id', ':app_id']
const recipes = {}
function add(name, effect, operation, input, args, description) {
  const tool = name.startsWith('wechat.helper.')
    ? 'minigame-helper'
    : {
        taptap: 'taptap-cli',
        wechat: 'miniprogram-ci',
        bilibili: 'toy',
        douyin: 'douyin-interact-bridge-cli',
        toutiao: 'douyinide',
      }[name.split('.')[0]]
  const review =
    effect === 'submit' || name === 'douyin.bridge.upload'
      ? 'possible'
      : tool === 'toy'
        ? 'if-confirmed'
        : 'none'
  recipes[name] = { name, tool, effect, operation, input, args, description, review }
}
add(
  'taptap.cli.upload-h5-package',
  'upload',
  'create-version',
  obj({ ...tap, file: str, screen_orientation: num }, ['file', ...Object.keys(tap)]),
  ['upload-h5-package', ':file', ...taps, '--yes', '--json', '?screen_orientation'],
  '上传 H5 包并创建版本，路径相对调用目录。',
)
add(
  'taptap.cli.upload-mini-app-package',
  'upload',
  'parse-package',
  obj({ ...tap, file: str }, ['file', ...Object.keys(tap)]),
  ['upload-mini-app-package', ':file', ...taps, '--yes', '--json'],
  '上传并解析小游戏包，不创建版本。',
)
add(
  'taptap.cli.submit-review',
  'submit',
  'review-draft',
  obj({ ...tap, data_file: str }, ['data_file', ...Object.keys(tap)]),
  ['audit:submit', ...taps, '--data', '@data_file', '--yes', '--json'],
  '提审当前草稿，须先核对快照和档期并单独确认。',
)
// The package-management API consumes the artifact returned by an earlier upload.
// Keep the command's data payload separate from the CLI's two scope flags.
for (const [method, effect, body, description] of [
  [
    'create-h5-package-version',
    'update',
    { h5_package_id: id, screen_orientation: num },
    '从已解析的 H5 包创建开发版本。',
  ],
  [
    'submit-mini-app-package',
    'update',
    {
      task_id: str,
      artifact_id: id,
      package_version: { ...str, pattern: '^(?:0|[1-9]\\d{0,2})\\.(?:0|[1-9]\\d{0,2})\\.(?:0|[1-9]\\d{0,2})$' },
    },
    '从已解析的小游戏产物创建开发版本，仅不分包，不提审。',
  ],
  [
    'get-mini-app-artifact-preview-url',
    'preview',
    { artifact_id: id },
    '生成小游戏产物自测 URI，不启用采集。',
  ],
]) {
  const props = { ...tap, ...body }
  add(
    'taptap.package-management.' + method,
    effect,
    method,
    obj(props, Object.keys(props)),
    [
      'package-management',
      method,
      ...taps,
      '--data',
      '$data',
      ...(effect === 'preview' ? [] : ['--yes']),
      '--json',
    ],
    description,
  )
}
for (const action of ['create', 'update']) {
  const update = action === 'update'
  add(
    'bilibili.toy.' + action,
    'upload',
    action,
    obj(update ? { id: str, ...toy } : toy, update ? ['id', 'path'] : ['path']),
    [
      action,
      ...(update ? [':id'] : []),
      ':path',
      ...Object.keys(toy)
        .slice(1)
        .map((k) => '?' + k),
      '--json',
    ],
    '带包创建或更新。JSON 模式先预览，仅显式 yes=true 才提交审核。',
  )
}
for (const action of ['check', 'pack', 'pack-pc']) {
  const pack = action !== 'check'
  add(
    'douyin.bridge.' + action,
    'local-build',
    action,
    obj(pack ? { dir: str, out: destination } : { dir: str }, ['dir']),
    [action, ':dir', '--json', ...(pack ? ['?out'] : [])],
    pack ? '校验并在本机生成 ZIP。可选 out 指定新文件。' : '校验并在本机转换互动内容。',
  )
}
add(
  'douyin.bridge.upload',
  'upload',
  'mobile',
  obj({ ...site, 'first-screen': str }, ['dir']),
  ['upload', ':dir', '--json', '?task', '?new', '?title', '?cover', '?first-screen'],
  '移动端上传可能自动采集首屏并送审。',
)
add(
  'douyin.bridge.upload-pc',
  'upload',
  'pc',
  obj({ ...site, 'pc-package': str, 'mobile-package': str, 'pc-cover': str }, ['dir', 'pc-package']),
  [
    'upload-pc',
    ':dir',
    '--json',
    '?pc-package',
    '?mobile-package',
    '?task',
    '?new',
    '?title',
    '?pc-cover',
    '?cover',
  ],
  '上传 PC 源包，可同时传移动端包。',
)
add(
  'douyin.bridge.publish',
  'handoff',
  'publish-page',
  obj({ dir: str, task: str, version: str, 'no-open': flag }, ['dir']),
  ['publish', ':dir', '--json', '?task', '?version', '?no-open'],
  '交给用户在发布页确认，不能认定为已提审。',
)
add(
  'douyin.bridge.real-device-preview',
  'preview',
  'device',
  obj({ task_id: id }, ['task_id']),
  ['real-device-preview', ':task_id', '--mode', 'preview', '--json'],
  '为已有任务生成真机预览，仅预览模式。',
)
add(
  'wechat.helper.onboarding.api.submit_version_by_agent',
  'submit',
  'selected-version',
  obj({ workspace: absolute, version_key: str, version_update_desc: str }, [
    'workspace',
    'version_key',
    'version_update_desc',
  ]),
  [
    '--host',
    'standalone',
    '--platform',
    'skill',
    'onboarding',
    'api',
    'submit_version_by_agent',
    '--workspace',
    ':workspace',
    '--params',
    '$params',
  ],
  '按工作区已绑定游戏和用户选中的开发版本提审。须核对项目与已保存的更新说明，skipped 不算提交。',
)
for (const kind of ['preview', 'upload']) {
  const preview = kind === 'preview'
  const key = preview ? 'qrcodeOutputDest' : 'version'
  add(
    'wechat.ci.' + kind,
    kind,
    kind,
    obj({ ...wx, ...(preview ? wxPreview : { version: str }) }, ['appid', 'projectPath', key]),
    null,
    preview ? '调用 miniprogram-ci 生成小游戏预览二维码。' : '调用 miniprogram-ci 上传开发版本，不提审。',
  )
}
add(
  'toutiao.ide.upload',
  'upload',
  'test-version',
  obj({ ...ide, 'app-version': str, 'app-changelog': text, channel: str }, [
    'path',
    'app-version',
    'channel',
  ]),
  ['upload', '-c', 'Lightfold', '--path', ':path', '?app-version', '?app-changelog', '?channel'],
  '按项目路径上传指定通道测试版。',
)
add(
  'toutiao.ide.create-preview-qrcode',
  'preview',
  'project',
  obj({ ...ide, output: destination, ...Object.fromEntries(fields.map((k) => [k, str])) }, ['path']),
  ['create-preview-qrcode', '-c', 'Lightfold', '--path', ':path', '?output', ...fields.map((k) => '?' + k)],
  '按小游戏路径生成预览链接或二维码。',
)
add(
  'toutiao.ide.preview',
  'preview',
  'window',
  obj({ 'window-id': str, 'file-name': destination, 'show-in-ide': flag }, ['window-id']),
  [
    'preview',
    '-c',
    'Lightfold',
    '--window-id',
    ':window-id',
    '--mode',
    'qrcode',
    '?file-name',
    '?show-in-ide',
  ],
  '预览已选 IDE 窗口。',
)

export function writeDefinitions() {
  return structuredClone(recipes)
}
const invalid = (k) => fail('INVALID_ARGUMENT', '写入参数不符合官方工具约束', [k])
function normalize(name, input) {
  if (typeof name !== 'string' || !Object.hasOwn(recipes, name))
    fail('UNSUPPORTED_ACTION', '未登记的写入动作')
  const r = recipes[name],
    data = { __proto__: null, ...validate(r.input, input) }
  for (const [key, v] of Object.entries(data)) {
    if (
      typeof v === 'string' &&
      ((key !== 'desc' && key !== 'version_update_desc' && /[\r\n]/.test(v)) ||
        (!v.trim() && r.input.properties[key].minLength))
    )
      invalid(key)
    if (r.args && typeof v === 'string' && v.startsWith('-')) invalid(key)
  }
  if (r.tool === 'taptap-cli' && (data.file || data.data_file)) {
    const key = data.file ? 'file' : 'data_file'
    if (/^[\\/@]|^[A-Za-z]:|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(data[key])) invalid(key)
  }
  for (const [key, rule] of Object.entries(r.input.properties))
    if (rule.absolutePath && data[key] && !path.isAbsolute(data[key])) invalid(key)
  if (data.new && data.task) invalid('task')
  if (name === 'douyin.bridge.upload' && (data.title || data.cover) && !data.task && !data.new)
    invalid('task')
  return { r, data }
}
export function prepareWrite(name, input) {
  const { r, data } = normalize(name, input)
  const { tool, effect, operation } = r
  const plan = {
    name,
    tool,
    effect,
    operation,
    automaticRetry: false,
    maySubmit: r.review === 'possible' || (r.review === 'if-confirmed' && data.yes === true),
  }
  if (!r.args) return { ...plan, sdkMethod: operation }
  const argv = []
  for (const t of r.args) {
    const key = t.slice(1),
      v = data[key]
    if (t === '$params') {
      const { version_key, version_update_desc } = data
      argv.push(JSON.stringify({ version_key, version_update_desc }))
    } else if (t === '$data') {
      const { developer_id, app_id, ...body } = data
      if (operation === 'submit-mini-app-package') body.enable_split = false
      if (effect === 'preview') body.mode_collect = false
      argv.push(encode(r.input, body))
    } else if (t.startsWith('?')) {
      if (v === undefined) continue
      const f = '--' + key.replaceAll('_', '-')
      if (typeof v === 'boolean') {
        if (v) argv.push(f)
        else if (key === 'watermark') argv.push(f + '=false')
      } else argv.push(f, String(v))
    } else if (t.startsWith(':')) argv.push(String(v))
    else if (t.startsWith('@')) argv.push('@' + v)
    else argv.push(t)
  }
  return { ...plan, argv }
}
export async function dispatchWrite(name, input, options) {
  return bindWrite(name, input, options)()
}
export function bindWrite(name, input, options) {
  if (
    !options ||
    typeof options !== 'object' ||
    types.isProxy(options) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(options)) ||
    Object.getOwnPropertyDescriptor(options, 'execute')?.value !== true
  )
    fail('EXECUTE_REQUIRED', '仅单次已确认的操作可执行')
  const plan = prepareWrite(name, input)
  const keys = plan.argv ? ['transport'] : ['sdk', 'privateKeyPath']
  if (
    Reflect.ownKeys(options).some(
      (k) =>
        !['execute', 'confirmSubmit', ...keys].includes(k) ||
        !Object.hasOwn(Object.getOwnPropertyDescriptor(options, k), 'value'),
    )
  )
    invalid('options')
  if (keys.some((k) => !Object.hasOwn(options, k))) fail('HOST_REQUIRED', '需要宿主提供官方工具或 SDK')
  if (plan.maySubmit && Object.getOwnPropertyDescriptor(options, 'confirmSubmit')?.value !== true)
    fail('CONFIRM_SUBMIT_REQUIRED', '可能同时提审，需要另行确认')
  if (Object.hasOwn(plan, 'argv')) {
    if (typeof options.transport !== 'function') fail('HOST_REQUIRED', '需由宿主提供调用通道')
    const { transport } = options
    return () => transport(plan)
  }
  const { data } = normalize(name, input)
  const { privateKeyPath } = options
  if (typeof privateKeyPath !== 'string' || !privateKeyPath.trim() || /[\r\n\0]/.test(privateKeyPath))
    invalid('privateKeyPath')
  const ci = resolveWechatCiModule(options.sdk, [plan.sdkMethod])
  const { appid, projectPath, ignores, setting, robot, desc, ...optionsForMethod } = data
  return () => {
    const project = new ci.Project({ appid, type: 'miniGame', projectPath, privateKeyPath, ignores })
    const common = { project, setting, robot, onProgressUpdate: () => {} }
    return plan.sdkMethod === 'preview'
      ? ci.preview({ ...common, desc, qrcodeFormat: 'image', ...optionsForMethod })
      : ci.upload({ ...common, ...optionsForMethod, desc })
  }
}
