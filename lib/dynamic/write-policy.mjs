// Explanations only. Classification never grants execution, even when new
// upstream help looks like a previously approved method.
export const blockers = {
  platform: '当前区域或平台暂未开放，需等待官方支持',
  merchant: '涉及商户商品配置或发货回调，需商户核实目标和影响',
  credentials: '涉及登录、密钥、凭据或会话变更，需在官方授权入口办理',
  identity: '由管理员核对人员、权限和目标范围，Lightfold 不选择账号或变更名单',
  payment: '涉及真实订单或玩家资产，由游戏后端核对权限与结果',
  compliance: '由有权主体核实材料、协议或声明并在官方入口办理',
  artifact: '涉及本地文件、上传许可或临时链接，尚缺文件范围和回执校验',
  environment: '会改变本机环境或工程状态，调用方需在受控工作区使用官方工具',
  multi_step: '原生动作含多次请求或隐式目标，尚未固定写入范围',
  contract: '缺少已核验的入参、传输或成功回执约定',
  drift: '已安装的工具、方法或版本与已审核目录不一致',
}
function category(m) {
  const k = m.path.join('.')
  if (m.name === 'xiaohongshu.xmc.preview' || m.name === 'xiaohongshu.xmc.upload') return 'platform'
  if (m.name === 'bilibili.sgame-api.qrcode.create-bla-qrcode') return 'contract'
  if (m.name === 'xiaohongshu.xmc.set-app-config') return 'credentials'
  if (m.channel === 'taptap') {
    if (k.startsWith('game-service.ad-config.')) return 'platform'
    if (k.startsWith('game-service.iap.')) return k.endsWith('-test-user') ? 'identity' : 'merchant'
    if (/^activity\.(?:register|submit|edit)$/.test(k)) return 'compliance'
    if (k === 'new-version.import-gift-codes') return 'artifact'
    if (/^game-service\.(domain-config|debug-feedback)\./.test(k)) return 'identity'
  }
  if (/^(?:auth(?:\.|$)|login(?:\.|$)|logout$|token\.|access-token\.|device\.configure|apps\.(?:stable-token|jscode2session|reset-session-key)|v2\.token)|upload-token$/.test(k))
    return 'credentials'
  if (/^(?:order\.|midas-payment\.|gift\.)/.test(k)) return 'payment'
  if (/^(?:member\.|player-feedback\.|data\.|group-tag\.|apps\..*-user-storage|playtest-recordings\.|cloudbase\.create-send-sms|subscribe-|reply\.|share\.unbind-)|test-user|user-qualification|whitelist|clear-score|score-blocked/.test(k))
    return 'identity'
  if (/^(?:qualification\.|developer\.|app\.(?:agree-|create$)|onboarding\.(?:enter-review|analyze-qualification))|qualification|privacy|(?:submit_game_record|get_icpe_sign_summary|submit_qc_info|record_info)$/.test(k))
    return 'compliance'
  if (/upload|download|import-codes|import-activation-code|attachment|_blob|qrcode|qr-code|screenshot|\.burst|\.preview$|^preview$|thumbnail-ab-tests\.create|^serve$/.test(k))
    return 'artifact'
  if (/^(?:playtest-requests\.replace|versions\.activate|game\.(?:create|submit|arraign)|publish$|onboarding\.|app\.get-or-create|package-management\.get-or-create)/.test(k))
    return 'multi_step'
  if (['douyinide','qg','xmc','minigame-helper'].includes(m.tool) ||
      /^(?:skill\.|agent-management\.|set-|setup|unity|start-|stop$|init$|uninstall|install-|update$|upgrade$|check$|sync-project|new-manifest|bundle-pack|game\.bind|remote-debug)/.test(k))
    return 'environment'
  return 'contract'
}

// Documentation links only. These never authorize an invocation or select
// a substitute automatically. Related methods may have additional effects.
const related = {
  'taptap.package-management.upload-h5-package': ['taptap.cli.upload-h5-package'],
  'taptap.package-management.upload-mini-app-package': ['taptap.cli.upload-mini-app-package'],
  'wechat.helper.release.upload': ['wechat.ci.upload'],
  'wechat.helper.device.preview': ['wechat.ci.preview'],
  'poki.cli.upload': ['poki.cli.versions.upload'],
}
const limits = {
  'taptap.app.prepare-level-upgrade-privacy': '仅准备指定版本的隐私扫描报告，不提交声明。尚未核验报告回执。',
  'taptap.qualification.prepare-privacy-scan': '准备隐私扫描报告，不保存声明或提交审核。尚未核验报告回执。',
  'taptap.game-service.debug-feedback.claim': '领取会同时标记已处理，由调用方决定接手人和时机，不能作为只读查询。',
  'taptap.game-service.domain-config.save': '会整体覆盖域名配置，需应用管理员核对全部列表。',
  'taptap.game-service.achievement.reset-test-user': '清空指定测试账号的成就进度，需确认目标及不可恢复的影响。',
  'taptap.game-service.iap.create-product': '仅创建商品草稿。当前目录缺少商品分类查询，写入回执尚不能保证返回可用于回查的十进制 product_id。',
  'taptap.game-service.iap.save-product-draft': '保存商品草稿含 publish 开关，尚未核实发布影响，不能当作仅保存。',
  'taptap.game-service.iap.submit-product': '会保存草稿并提审，还可能创建沙盒商品，需商户确认。',
  'taptap.game-service.iap.cancel-submit-product': '撤回审核中的商品，需商户确认目标及审核状态。',
  'taptap.game-service.iap.delete-product': '删除商品不可恢复，需商户核对商品和状态。',
  'taptap.game-service.iap.update-product-status': '变更商品上下架状态，需商户确认销售影响。',
  'taptap.game-service.iap.save-payment-panel': '修改支付面板展示模式，需商户核对配置及冷却期。',
  'taptap.game-service.iap.save-short-title': '设置小游戏简称，需商户确认并核对审核状态。',
  'taptap.game-service.iap.test-delivery': '模拟订单会向真实发货回调发送签名请求，需游戏后端确认测试目标。',
  'wechat.helper.onboarding.api.get_icpe_sign_summary': '查询会缓存备案签署摘要，需调用方核对助手工作区和本地写入。',
  'wechat.helper.onboarding.api.get_gov_record_info': '查询会更新本地上线步骤，需调用方核对助手工作区。',
  'wechat.helper.onboarding.api.get_privacy_agreement': '读取会回填本地隐私指引草稿，需调用方核对助手工作区。',
  'wechat.helper.device.preview': '真机预览会上传工程，助手当前目标和文件范围未核验。CI 预览需另选目标并单独授权。',
  'wechat.helper.release.upload': '助手当前工程、文件和上传目标未核验。CI 上传需另选目标并单独授权。',
  'bilibili.sgame.serve': '预览会更新依赖、上传并登记开发版，尚未隔离构建或核验回执。',
  'bilibili.sgame-api.qrcode.create-bla-qrcode': '仅限已发布游戏，制码消耗配额。官方示例 GET 与 POST 说明不一致，待确认请求方式。',
  'poki.cli.upload': '旧版仅供人工使用，可能打开浏览器登录，没有机器可读回执。versions.upload 仅接受自含资源的单个 index.html。',
  'poki.cli.playtest-recordings.skip-assessment': '清除标签并永久跳过评价，需评测负责人确认。',
  'poki.cli.playtest-recordings.watch': '由调用方在官方工具查看录像，注意保护试玩者隐私。',
  'leyuan.cli.check': '会自动更新工具并登记本机项目，需调用方管理本机环境。',
  'alipay.minidev.remote-debug': '会构建并上传调试包、建立真机会话，由调用方在官方工具中安排并单独授权。',
  'quickgame.qg.release': '正式构建需使用签名材料，由开发者在受控签名环境中执行。',
  'wechat.helper.onboarding.open': '会启动常驻面板并可能同步本地状态，缺少可核验的关闭回执。',
  'wechat.helper.onboarding.api.reset_onboarding': '助手重置会丢弃工作区状态，无法核对只重置指定 AppID 的范围。',
  'wechat.helper.serve': '启动常驻服务，尚未绑定监听端口与关闭回执。',
  'wechat.helper.preview.burst-stop': '无法固定当前录制任务与输出文件。',
  'wechat.helper.preview.screenshot': '依赖运行中的预览画布，尚未核实目标窗口及截图输出。',
  'wechat.helper.preview.burst': '依赖运行中的预览服务，尚未绑定连拍任务和输出目录。',
  'bilibili.sgame.upload': '原生构建会安装依赖并执行工程构建脚本，尚无固定依赖、可隔离且有机器回执的入口。',
  'leyuan.cli.preview': '原生预览会持续监听本地端口，尚无端口和关闭回执。',
}
function limit(m, blocker) {
  const { name } = m
  if (Object.hasOwn(limits, name)) return limits[name]
  if (name.startsWith('taptap.game-service.ad-config.'))
    return '海外 SSP 广告位仅在海外环境开放，当前国内网关停用。'
  if (name.startsWith('xiaohongshu.xmc.') && blocker === 'platform')
    return '小红书小游戏暂不支持接入，此操作需要上传工程。小工具是独立平台，不能替代小游戏。'
  if (name.endsWith('upload-token')) return '会签发临时上传凭据，缺少安全交接方式，不能直接返回令牌。'
  if (name.startsWith('taptap.game-service.iap.')) {
    if (blocker === 'identity') return '变更内购沙盒测试名单，需管理员确认应用与测试账号。'
    if (name.endsWith('save-delivery-config') || name.endsWith('save-test-delivery-url'))
      return '变更发货回调地址，由游戏后端核对生产和沙盒环境。'
  }
  if (name.startsWith('poki.cli.playtest-recordings.'))
    return '单条录像操作需核对 recordingId，当前列表未提供该标识。不能改用批量归档。'
  if (name.startsWith('toutiao.ide.') && blocker === 'environment')
    return '会操作本机 IDE，调用方需自行选择窗口和操作时机，Lightfold 未绑定调试会话。'
  if (name.startsWith('xiaohongshu.minitool.agent-management.') || name === 'xiaohongshu.minitool.setup')
    return '可能变更项目托管授权，需项目所有者在官方工具中确认。'
  if (name.startsWith('toutiao.api.')) {
    if (blocker === 'credentials') return '一次性登录码、凭据和玩家会话由游戏后端管理。'
    if (blocker === 'payment') return '领取礼包会影响玩家资产，由游戏后端核对发放结果。'
    return '会改变玩家数据、关系或向用户发送消息，由游戏后端核对用户身份和授权。'
  }
  if (name.startsWith('wechat.api.') && blocker !== 'contract' && m.unsupported)
    return m.unsupported + '由游戏后端核对权限和结果。'
  if (name.startsWith('toutiao.ide.') || name.startsWith('xiaohongshu.minitool.')) return blockers[blocker]
  return m.unsupported || blockers[blocker]
}

export function blockedWrite(m, drift) {
  const blocker = drift ? 'drift' : category(m)
  return {
    ...m, blocker, reason: drift ? blockers.drift : limit(m, blocker),
    ...(!drift && related[m.name] ? { relatedMethods: [...related[m.name]] } : {}),
  }
}
