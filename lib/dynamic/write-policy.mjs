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
  'leyuan.cli.game.submit': ['leyuan.cli.game.arraign'],
}
function limit(m) {
  if (m.unsupported) return m.unsupported
  if (m.name.startsWith('taptap.package-management.upload-') || m.name === 'taptap.game-sign.prepare-code-upload')
    return '此接口签发存储上传许可，不接收本地包。通用回执不转发凭据。快捷上传可能同时创建版本，须另查其契约。'
  if (m.name.startsWith('wechat.helper.onboarding.'))
    return '依赖助手当前绑定、材料或步骤状态，可能改写工作区。尚不能独立核验 AppID 和变更范围。'
  if (m.name.startsWith('wechat.helper.'))
    return '依赖助手当前工程、预览服务或本地密钥。尚不能核验实际处理的目录、文件和目标。'
  if (m.name === 'poki.cli.upload') return '旧入口含额外交互。versions.upload 仅接受自含资源的单个 index.html。'
  if (m.name === 'poki.cli.inspector.upload') return '此上传没有可明确指定的游戏目标。'
  if (m.name.startsWith('poki.cli.')) return '需要处理动态存储地址、下载或额外资产，尚未固定传输范围。'
  if (m.name.startsWith('leyuan.cli.')) return '原生操作可能创建、选择或提交版本，尚未核验完整目标和回执。'
}
export function blockedWrite(m, drift) {
  const blocker = drift ? 'drift' : category(m)
  const priority = ['artifact', 'multi_step'].includes(blocker)
  return {
    ...m, blocker, reason: (priority ? limit(m) : !drift && m.unsupported) || blockers[blocker],
    ...(!drift && related[m.name] ? { relatedMethods: [...related[m.name]] } : {}),
  }
}
