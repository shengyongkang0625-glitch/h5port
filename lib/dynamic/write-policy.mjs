// Explanations only. Classification never grants execution, even when new
// upstream help looks like a previously approved method.
export const blockers = {
  credentials: '涉及登录、密钥、凭据或会话变更，需在官方授权入口办理',
  identity: '涉及人员、角色、玩家标识或设备访问，未核验目标范围与敏感信息处理',
  payment: '涉及支付、退款、代币或商品交付，需要独立的资金权限和结果核对',
  compliance: '涉及协议、资质、实名、备案或权利声明，需要平台侧核验',
  artifact: '涉及本地文件、上传许可或临时链接，尚缺文件范围和回执校验',
  environment: '涉及安装、运行代码、工作区或客户端状态变更，尚缺环境隔离',
  multi_step: '原生动作含多次请求或隐式目标，尚未固定写入范围',
  contract: '缺少已核验的入参、传输或成功回执约定',
  drift: '已安装的工具、方法或版本与已审核目录不一致',
}
function category(m) {
  const k = m.path.join('.')
  if (m.name === 'xiaohongshu.xmc.set-app-config') return 'credentials'
  if (m.channel === 'taptap') {
    if (/^activity\.(?:register|submit|edit)$/.test(k)) return 'compliance'
    if (k === 'new-version.import-gift-codes') return 'artifact'
    if (/^game-service\.(domain-config|debug-feedback)\./.test(k)) return 'identity'
  }
  if (/^(?:auth(?:\.|$)|login(?:\.|$)|logout$|token\.|access-token\.|device\.configure|apps\.(?:stable-token|jscode2session|reset-session-key)|v2\.token)|upload-token$/.test(k))
    return 'credentials'
  if (/^(?:order\.|midas-payment\.|game-service\.iap\.|gift\.)/.test(k)) return 'payment'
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
  'douyin.bridge.style-check': 'Pending 会上传截图并轮询审核。未固定跨版本任务的写入回执和等待中断后的状态。',
  'wechat.helper.onboarding.open': '会启动常驻面板并可能同步本地状态，缺少可核验的关闭回执。',
  'wechat.helper.onboarding.api.reset_onboarding': '重置可能清空当前游戏绑定，尚无可验证的恢复路径。',
  'wechat.helper.onboarding.api.upload_blob': '尚未核实文件上传成功后可用于后续步骤的素材 ID。',
  'wechat.helper.serve': '启动常驻服务，尚未绑定监听端口与关闭回执。',
  'wechat.helper.preview.burst-stop': '无法固定当前录制任务与输出文件。',
  'wechat.helper.preview.screenshot': '依赖运行中的预览画布，尚未核实目标窗口及截图输出。',
  'wechat.helper.preview.burst': '依赖运行中的预览服务，尚未绑定连拍任务和输出目录。',
  'taptap.package-management.upload-windows-package': '返回分片上传所用的临时访问密钥。只支持表单许可的结果文件，不转发这类密钥。',
  'leyuan.cli.preview': '原生预览会持续监听本地端口，尚无端口和关闭回执。',
  'alipay.minidev.upload': '上传涉及工程编译、上传和登记版本，尚未验证整个目录的内容绑定及最终版本回执。',
  'alipay.minidev.preview': '预览需要编译并远端上传，尚未验证工程隔离及预览目标回执。',
}
function limit(m) {
  if (Object.hasOwn(limits, m.name)) return limits[m.name]
  if (m.name.startsWith('taptap.game-service.ad-config.'))
    return '当前国内网关将此海外 SSP 方法标为停用。目录有定义，但本机 CLI 无该命令。'

  if (m.unsupported) return m.unsupported
  if (m.name.startsWith('wechat.helper.'))
    return '依赖助手当前工程、预览服务或本地密钥。尚不能核验实际处理的目录、文件和目标。'
  if (m.name === 'poki.cli.upload') return '旧入口含额外交互。versions.upload 仅接受自含资源的单个 index.html。'

}
export function blockedWrite(m, drift) {
  const blocker = drift ? 'drift' : category(m)
  const priority = ['artifact', 'multi_step', 'contract'].includes(blocker)
  return {
    ...m, blocker, reason: (priority ? limit(m) : !drift && m.unsupported) || blockers[blocker],
    ...(!drift && related[m.name] ? { relatedMethods: [...related[m.name]] } : {}),
  }
}
