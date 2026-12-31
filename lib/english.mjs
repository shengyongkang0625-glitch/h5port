// Presentation only. Never translate identifiers, provider payloads, hashes,
// field schemas, paths, game titles or the input used for a confirmation.
import { readFileSync } from 'node:fs'

const channels = {
  taptap: ['TapTap', 'H5 development build', 'Check monetization eligibility, ad settings and orientation.'],
  bilibili: ['Bilibili Toy', 'Toy preview link', 'Check interaction and video links before a separate review submission.'],
  douyin: ['Douyin Site', 'Task upload and first frame check', 'Authorize conversion for the portrait feed. Submitted packages cannot be replaced in place.'],
  wechat: ['WeChat Mini Games', 'Mini game development build', 'Use the game AppID, upload key and publisher ad unit. Verify daily revenue separately.'],
  toutiao: ['Douyin Mini Games', 'Mini game development build', 'Bind a mini game AppID and authorize its ad units separately from Douyin Site.'],
  leyuan: ['233 Leyuan', 'H5 assets', 'Check the ZIP and mobile layout. Verify monetization eligibility separately.'],
  alipay: ['Alipay Mini Games', 'Mini game development build', 'Validate in the developer tools with mini game permissions. No ad injection.'],
  quickgame: ['Quick Game', 'Debug RPK project', 'Use vendor accounts and device-specific ad units. Follow the alliance signing process.'],
  kuaishou: ['Kuaishou Mini Games', 'IDE project', 'Import the extracted project and verify ad units on a device.'],
  web: ['Web', 'Private delivery endpoint', 'Send to your own receiver. Deploy separately.'],
  qq: ['QQ Mini Games', 'IDE project', 'Enter the QQ AppID and verify in the QQ developer tools.'],
  poki: ['Poki', 'Web build', 'Check your licensing arrangement. Preview and activate separately.'],
  game4399: ['4399 H5', 'H5 ZIP for the 4399 portal', 'Check 800×600 and mobile layouts. Confirm ads with the platform.'],
  crazygames: ['CrazyGames', 'H5 ZIP for the developer portal', 'Basic Launch cannot monetize. Integrate the SDK and ads for Full Launch.'],
  'bili-sgame': ['Bilibili Mini Games'],
  'xiaohongshu.minitool': ['Xiaohongshu MiniTool'],
  'xiaohongshu.xmc': ['Xiaohongshu Mini Games'],
  'xiaohongshu.api': ['Xiaohongshu Mini Games'],
}

const reasons = {
  READ_ALLOWED: 'Read access depends on the installed tool, identity and platform permissions.',
  PREFLIGHT_ALLOWED: 'Run only the documented check. This does not grant upload access.',
  RESTRICTED: 'Restricted to discovery. Use the official interface for protected data or account operations.',
  UNSUPPORTED_METHOD: 'This method has no supported execution binding.',
  WRITE_DISABLED: 'Writes are disabled for this method.',
  UNREVIEWED_METHOD: 'New official method awaiting review. Discovery only.',
  VERSION_MISMATCH: 'The installed tool version differs from the reviewed version.',
  SCHEMA_CHANGED: 'The installed contract has changed. Check the tool version before proceeding.',
  EXECUTE_REQUIRED: 'Plan with --dry-run. Obtain permission before --execute. Check maySubmit for separate approval.',
}
const blockers = {
  environment: 'Use the official tool in a controlled workspace. This can change local files or IDE state.',
  platform: 'The platform or region does not currently support this operation.',
  compliance: 'An authorized person must check the materials and declarations on the official platform.',
  credentials: 'Use official authentication to manage credentials or sessions.',
  identity: 'Verify the account, permissions and target with the administrator or game backend.',
  payment: 'The game backend must validate the order, player and outcome.',
  merchant: 'The merchant must verify the product, billing settings or fulfillment callback.',
  contract: 'The request or result contract has not been verified.',
  multi_step: 'The native steps or target cannot be bound to one approved change.',
  artifact: 'The file, upload permission or output has no verified binding.',
  drift: 'The installed operation differs from the reviewed contract.',
}
const errors = {
  ...reasons,
  UNSUPPORTED_COMMAND: 'Unknown command. See --help or pass a path such as ./game.zip.',
  UNSUPPORTED_ACTION: 'Unknown method. Use schema --json to find its full name.',
  INVALID_ARGUMENT: 'Invalid input. Check the listed fields against the method schema.',
  INVALID_PROJECT: 'Missing lightfold.json. Pass --root with the root returned by the first build.',
  INVALID_TARGET: 'Check the target ID and its type in the input schema.',
  AUTH_REQUIRED: 'Sign in using the official tool and verify access to this game.',
  MISSING_TOOL: 'Install the required official tool on PATH outside the game folder.',
  CONFIRM_SUBMIT_REQUIRED: 'Obtain separate approval before using --confirm-submit.',
  CONFIRM_WRITE_REQUIRED: 'Repeat the dry run and check the target and inputs before confirming the plan digest.',
  UNSUPPORTED_ARTIFACT: 'This provider has no local check for this file type.',
  NO_OFFLINE_COMPILER: 'OS network isolation is unavailable. No official check was run.',
  PREFLIGHT_FAILED: 'The official check failed. Verify the package and tool version.',
  OUTCOME_UNKNOWN: 'The result is unknown. Check the provider before retrying.',
  LOCAL_FILE_CHANGED: 'The file changed during the check. Verify the original file.',
}

const hints = [
  [/ZIP 目录缺失|ZIP 目录损坏|ZIP 校验失败|ZIP 本地文件头|ZIP 目录长度/, 'Damaged ZIP. Export a new ZIP containing index.html.'],
  [/ZIP 路径|ZIP 文件名|ZIP 压缩|普通 ZIP|ZIP 越界/, 'Use a standard ZIP without unsafe paths, duplicates, hidden files or encryption.'],
  [/index\.html|游戏所在的顶层目录/, 'Export a web build with one nonempty index.html at the root or inside one game folder.'],
  [/单文件包含/, 'This HTML refers to local files. Pass the entire build folder or a ZIP including its assets.'],
  [/240 MiB/, 'Use a ZIP or standalone HTML file up to 240 MiB.'],
  [/小游戏宿主/, 'Pass the original HTML5 build instead of an exported mini game project.'],
  [/请指定一个 H5 包|请给独立 HTML/, 'Pass a ZIP, HTML file or web build folder, or try --example --en.'],
  [/重复的渠道|渠道无效或重复/, 'Choose distinct targets. Use --to taptap,wechat,toutiao,bilibili for the four local targets.'],
  [/--startup/, 'Use --startup with --verify and an integer from 500 to 15000 ms.'],
  [/--orientation/, 'Use --orientation landscape or --orientation portrait.'],
  [/版本号请使用/, 'Use a three-part version such as 1.0.0.'],
  [/游戏名称/, 'Use a game name of 1 to 60 characters.'],
  [/参数过多/, 'Too many arguments. Quote paths containing spaces.'],
  [/重复传入参数/, 'Specify each option only once.'],
  [/不支持的参数/, 'Unsupported option for this command. See --help.'],
  [/128 KiB/, 'Supply one JSON object up to 128 KiB via --input or stdin.'],
  [/ZIP 绝对路径/, 'Pass an absolute path to a ZIP file.'],
  [/非空普通文件/, 'Use a nonempty regular file within the size limit. Symbolic links are rejected.'],
  [/同时指定|--execute 与/, 'Choose one mode. Do not combine --dry-run and --execute.'],
  [/未检测到完整玩法埋点/, 'Game hooks are incomplete. Connect start, end and announcement events in the game.'],
  [/未发现主动激励/, 'Connect reward requests, pause and completion callbacks in the game.'],
  [/未绑定 AppID|未配置 AppID/, 'Local project only. Bind the correct game AppID before uploading.'],
  [/填写 devId/, 'Provide devId and appId as decimal strings.'],
  [/填写微信小游戏/, 'Provide the WeChat mini game AppID.'],
  [/需抖音小游戏/, 'Provide the Douyin mini game AppID.'],
  [/WECHAT_PRIVATE_KEY_PATH/, 'Set WECHAT_PRIVATE_KEY_PATH to an absolute upload key path outside the package.'],
  [/仅生成本地工程/, 'Local build only. Check in official tools and on a real device.'],
  [/未找到可执行的本地 JS|脚本必须随包提供/, 'Include executable JavaScript in the game package. For web builds use --to taptap,bilibili.'],
  [/无法作为本地脚本编译|不支持的脚本类型/, 'Bundle local dependencies into a browser script before building the mini game.'],
  [/异步脚本按文档顺序/, 'Asynchronous scripts were bundled in document order. Verify loading order.'],
  [/没有发现 Canvas|需要 Canvas 适配|独立的 Canvas/, 'No compatible Canvas entry. Export a Canvas build for mini games or use --to taptap,bilibili for web only.'],
  [/表单、SVG|内嵌页面/, 'Browser forms, embedded pages or video require separate controls for mini games.'],
  [/动态代码|eval.*Function/, 'Remove dynamic code execution such as eval or Function for mini games.'],
  [/HTML 图片或 CSS 背景图/, 'Check HTML and CSS images separately. Only Canvas assets loaded via Image are covered.'],
  [/简单 DOM 游戏/, 'This game redraws DOM controls on Canvas. Test buttons, scrolling and text on device.'],
  [/包含页面图层/, 'Check page overlays on device. Complex CSS animations, filters and accessibility features may differ.'],
  [/React DOM/, 'Experimental React DOM rendering on Canvas. Check fonts, SVGs and forms on device.'],
  [/兼容构建调整|自动将 JS/, 'Review the compatibility transforms and test dynamic assets. The input is unchanged.'],
  [/WebGL 图层/, 'Experimental WebGL compositing. Verify graphics and controls on device.'],
  [/引擎模式/, 'Check GPU effects, fonts and coordinate mapping when using the 2D fallback.'],
  [/4 MiB/, 'This project exceeds 4 MiB. Check platform size limits.'],
  [/外部字体/, 'System fonts replaced external fonts. Check text layout.'],
  [/首屏资源缺失/, 'First frame assets are missing. Check local resource paths.'],
  [/空白或纯色/, 'The first frame appears blank or solid. Check the entry point and loading time.'],
  [/拦截联网请求/, 'External requests were blocked. Check for remote dependencies.'],
  [/本机 Chrome/, 'Local Chrome could not start. The packages have been kept.'],
  [/启动超时/, 'Local startup timed out. Check the entry point.'],
  [/小游戏模拟启动异常|网页脚本异常|无法完成本机启动/, 'Local startup failed. Check scripts, dependencies and host compatibility.'],
]
function message(text, fallback) {
  if (typeof text !== 'string' || !/[一-龥]/.test(text)) return text
  return hints.find(([pattern]) => pattern.test(text))?.[1] ?? fallback ?? text
}
export function englishError(error) {
  if (error.receipt?.state === 'unknown')
    return errors.OUTCOME_UNKNOWN
  if (error.code === 'INVALID_ARGUMENT' && error.receipt?.method === 'bilibili.toy.update' &&
      error.fields?.includes('id')) return 'Toy update requires a nonempty string ID, for example "101".'
  if (error.providerCode === 'INVALID_ARCHIVE_ROOT')
    return 'TapTap expects one top-level folder with <folder>/index.html.'
  if (error.code === 'MISSING_TOOL') {
    const tool = / ([a-zA-Z0-9._-]+)$/.exec(error.message)?.[1]
    if (tool) return 'Install ' + tool + ' on PATH outside the game folder.'
  }
  return message(error.message, errors[error.code])
}

export function englishBuild(result) {
  for (const row of result.items ?? result.results ?? []) {
    if (row.label) row.label = channels[row.channel]?.[0] ?? row.label
    if (row.effect && /[一-龥]/.test(row.effect)) row.effect = channels[row.channel]?.[1] ?? row.effect
    if (Array.isArray(row.warnings)) row.warnings = row.warnings.map((s) => message(s))
    for (const b of row.blockers ?? []) b.message = englishError(b)
    if (Array.isArray(row.issues))
      row.issues = row.blockers?.map((b) => b.message) ?? row.issues.map((s) => message(s))
    if (row.conversion?.validation) row.conversion.validation = message(row.conversion.validation)
    if (row.reason) row.reason = message(row.reason)
    if (row.error) row.error = message(row.error)
    if (row.startup?.reason) row.startup.reason = message(row.startup.reason)
  }
}

let summaries
export function englishSummaries() {
  return summaries ??= JSON.parse(readFileSync(new URL('methods.en.json', import.meta.url), 'utf8'))
}
function describe(m) {
  if (!m?.name || !m.status) return
  const summary = englishSummaries()[m.name]
  if (summary && m.status !== 'SCHEMA_CHANGED' && m.status !== 'UNREVIEWED_METHOD') {
    if (m.details === m.description) m.details = summary
    m.description = summary
  }
  if (m.reason) {
    m.reason = blockers[m.blocker] ?? reasons[m.status] ?? m.reason
    if (m.status === 'EXECUTE_REQUIRED' && m.mappedWrite)
      m.reason += ' Confirm the reviewed plan with --confirm-write <planSha256>.'
  }
}

export function englishResult(cmd, result) {
  if (!result || typeof result !== 'object') return
  if (cmd === 'schema') {
    for (const p of result.providers ?? []) {
      if (p.label) p.label = (channels[p.prefix] ?? channels[p.channel])?.[0] ?? p.label
      if (p.reason) p.reason = englishError({ message: p.reason, code: p.code })
    }
    for (const m of result.items ?? [result]) describe(m)
  }
  if (cmd === 'channels') {
    for (const [key, channel] of Object.entries(result)) {
      if (!channels[key] || !channel.label) continue
      const [label, output, route] = channels[key]
      Object.assign(channel, { label, output, route })
      channel.ad = channel.ad === '禁用' ? 'Disabled' :
        key === 'quickgame' ? 'Vendor-specific rewarded video' : 'Rewarded video'
    }
  }
  if (cmd === 'api' && result.dryRun) {
    if (result.request?.confirmation?.reason)
      result.request.confirmation.reason = 'Separate approval is required for this effect, including overwrites and sensitive files.'
    for (const item of result.request?.warnings ?? [])
      if (item.code === 'RESULT_FILE_OMITTED') item.message = 'The listed fields will be omitted. Specify resultFile and plan again to retain them.'
  }
  if (cmd === 'check' || cmd === 'publish') englishBuild(result)
}
