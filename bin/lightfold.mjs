#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { scan, attach } from '../lib/portable.mjs'
import { tx } from '../lib/store.mjs'
import { parseArgs } from 'node:util'
import { assert, channels, home, init, json, project } from '../lib/core.mjs'
import { defaults } from '../lib/catalog.mjs'
import {
  open,
  seed,
  report,
  insights,
  ingest,
  operate,
  current,
  effective,
  calendar,
  schedule,
} from '../lib/store.mjs'
import { assess, scenario } from '../lib/strategy.mjs'
import { doctor, diagnose } from '../lib/diagnose.mjs'
import { native, tapStats } from '../lib/adapters.mjs'
import { batch, history, reconcile } from '../lib/release.mjs'
import { page, payload, serve } from '../lib/board.mjs'
import { start, player, depot } from '../lib/web.mjs'
const releaseVersion = JSON.parse(
  fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version
const quickHelp = [
  'Lightfold  ' + releaseVersion + '   ·   从一份 H5 准备多平台发行包',
  '',
  '本机试用   lightfold init --example --verify    内置独立 Canvas 页面，无需账号，验证首屏需本机 Chrome',
  '首次接入   lightfold init ./game.zip',
  '          也可传单个 HTML 或含 index.html 的发布目录。默认 TapTap、微信小游戏、抖音小游戏、B 站 Toy。',
  '          可信游戏加 --verify 可用无头 Chrome 检查四端首屏。可选 --out 新工程目录、--name 游戏名、--version 1.0.0、',
  '          --orientation landscape|portrait、--to 微信,抖音。默认保留原包，新工程放在当前目录的 游戏名-port。',
  'English   lightfold init --example --en    Add --en to init or check --verify for an English summary.',
  '',
  '进入生成的工程目录后，也可以用 --root 指定工程',
  '工具准备   lightfold connect --setup       首次下载微信官方编译器和 B 站 Toy Doctor，可在工程外执行',
  '只读查找   lightfold connect --discover    查询已登录渠道，按游戏名筛选。加 --to 抖音 或 --to TapTap 查候选',
  '连接渠道   lightfold connect               查看本机缺少的绑定，不登录、不上传',
  '软著草稿   lightfold copyright             从工程源码生成本地核对材料，绝不上传或提交登记',
  '          lightfold connect --interactive 跟随提示填写公开 ID，可跳过没有账号的渠道',
  '复查首屏   lightfold check --verify        重新构建与本机首屏检查，保留原有报告',
  '          启动较慢可加 --startup 6000（等待毫秒，范围 500 到 15000），检查后看 compare.html',
  '官方预检   lightfold publish --official     分渠道检查发行包、读取已绑账号权限、预览发行计划，不上传',
  '          可信游戏加 --ide 让已绑定的抖音小游戏在官方 IDE 编译并运行。无账号也能预检其他端。',
  '          示例  lightfold publish --official --ide --to TapTap,微信,抖音,B站',
  '广告接入   lightfold ads verify --apply      可信游戏自动探索奖励并模拟验证，成功才绑定，广告保持关闭',
  '奖励核查   lightfold ads audit --online     区分本版开发包、官方模拟器与客户端发奖事件，不开广告',
  '广告条件   lightfold ads status --online    核对已有位置与权限。抖音报表工具用 connect --setup --to 抖音',
  '多游戏值班 lightfold duty ./games --online   读取已绑定渠道，按岗位交接。自动执行用 duty watch，七日复盘用 duty week',
  '经营大盘   lightfold data --online --html 经营.html  核验已绑定渠道。离线复看用 data，查官方工具用 data tools',
  '数据接入   lightfold data check             本机核验事件。无账号可用 data sample --html 演练.html 体验对账',
  '收益观测   lightfold ads income             平台日报、真实到账、模拟漏斗分开查看。详见 ads --help',
  '发行计划   lightfold publish               只预览各端计划，不加 --execute 不上传',
  '日常管理   lightfold hub .                 已有游戏的发行、数据和运营工作台',
  '',
  '单个渠道示例   lightfold connect --to 微信 --app-id 你的微信AppID',
  '               lightfold connect --to 抖音 --app-id 你的抖音AppID',
  '               lightfold connect --to TapTap --dev-id 开发者ID --app-id 游戏ID',
  '               lightfold connect --to B站 --toy-id 已有作品ID',
  '小游戏可选 --ad-unit 广告位ID。改绑需 --replace-binding。勿输入密钥、口令或令牌。',
  '抖音埋点   lightfold connect --to 抖音 --analytics on|off   仅适用于已登记的 hp_gameplay 和 hp_rewarded，旧包需重新构建。',
  '接入、连接与发行预览支持中文渠道名，旧命令中 toutiao 为抖音小游戏，douyin 为抖音小站。',
  '完整命令   lightfold help all     结构化结果加 --json',
].join('\n')
const help = [
  'Lightfold · H5 游戏发行与变现     ' + releaseVersion,
  '',
  '  lightfold hub 目录... [--source live|preview]    多游戏发行、数据、运营和对账工作台',
  '  lightfold hub accounts 目录... [--to wechat,toutiao,bilibili] [--out 外部模板路径 | --pull --days 7]    渠道账号、到期提醒、归属和逐日核验',
  '  lightfold hub accounts 目录... --to wechat --pull --days 14 --html 微信.html    微信经营核验与只读大盘，wxgame 或 wxstats 模式支持用户分析',
  '  lightfold hub dy-auth status|login|resume    查看报表登录或显式打开、完成官方授权',
  '  lightfold hub dy-local [游戏代号] --pull --html 抖音.html    用已授权的 dymg 发现小游戏并核验近 14 个完整日，无需工程',
  '  lightfold dy-placements --to toutiao           只读核对流量主资格、已配置激励广告位与开关',
  '  lightfold dy-events --to toutiao [--file 核对.json]    埋点清单、验收计数与人工核对记录',
  '  lightfold play-mini --to toutiao --reward-test --journey 路线.json [--record]    模拟奖励，不使用真实广告',
  '  lightfold preview --ide --to toutiao --reward-test [--execute]    仅临时预览模拟奖励，隔离存档与上报',
  '  lightfold hub accounts 目录... --to toutiao --pull --days 14 --html 抖音.html    抖音小游戏经营数据与只读大盘',
  '  lightfold hub wx-local 工程 --out 本机目录 --pull [--at 09:00]    用已有凭据查微信大盘。另加 --issue-stable 会调用微信签发凭据，非只读',
  '  lightfold hub intake 目录... --source live|preview --file 报表.json [--apply]    本机预览或合入多游戏日报及渠道导出',
  '  lightfold hub duty 目录... [--end YYYY-MM-DD] [--as-of YYYY-MM-DD] [--out 目录]    本机值班归档',
  '  lightfold hub watch 目录... --at 09:00 --out 目录 [--pull --to taptap]    前台每日值班',
  '  lightfold hub week 目录... [--end YYYY-MM-DD]    七天历史、恢复、风险与分群',
  '  lightfold hub market 目录...    只读 B 站 Toy 公开选品',
  '  lightfold hub team-init --out 成员文件    创建本机访问码，放在工程外并按需设置范围',
  '  lightfold hub 目录... --team 成员文件    按成员、游戏和角色进入本机工作台',
  '  lightfold hub refresh 目录... [--to taptap,bilibili,wechat,toutiao,douyin]    只读核验并缓存平台读数，不改账本',
  '  lightfold hub morning 目录... [--source live|preview]    昨日指标、平台状态和未结跟进',
  '  lightfold hub brief 目录... [--json]    按风险排序的运营建议与依据，只读',
  '  lightfold hub report 目录... [--html 工作台.html]    经营快照或 JSON',
  '  lightfold hub plan|sandbox 目录... [--to 渠道列表]    多项目本地计划或模拟收包',
  '  lightfold hub collect 目录...    多游戏采集和配置接口，独立于管理端',
  '  lightfold ai ops [--out .agents/skills/lightfold-ops]   查看或导出发行与经营分析技能',
  '  lightfold ai [--out .agents/skills/lightfold]   查看或导出 AI 创作指引 SKILL.md',
  '  lightfold create 新目录 --engine canvas|phaser|pixi|three [--name 游戏名]   从零生成 AI 接入项目',
  '  lightfold ship [--version 1.1.0] [--announcement 文案 --multiplier 2] [--official]   六端离线验收与版本交付',
  '  lightfold convert 新目录 --source 游戏 [--orientation portrait|landscape] [--lobby] [--fit-safe]',
  '    自动生成微信和抖音小游戏工程，输出 mini-out。已有 onboard 工程可直接用 convert',
  '  lightfold play-mini --to wechat,toutiao [--journey route.json]  离线宿主模拟，实际执行游戏 ZIP',
  '  lightfold rehearse-mini --to wechat,toutiao [--record]  隔离演练激励，--record 仅写入 preview',
  '  lightfold access --to wechat,toutiao [--online] 查身份、授权与缺口',
  '  lightfold devices --to wechat,toutiao   三种屏幕、刘海安全区、切后台再恢复，本机模拟',
  '  lightfold explore 原始H5.zip [--out 新目录] [--official]   自主探索、双端验奖、本机收包和预览大盘',
  '  lightfold income-proof [--source live|preview] [--to 渠道]   对照展示、完播、发奖和对账缺口',
  '  lightfold earn [scan|auto|coins|life|item|revive]  自动找奖励并跑跳过、异常、双回调。--apply 通过才绑定',
  '    [--before start|按钮文字|"X,Y@等待毫秒+X,Y"] [--after "X,Y+X,Y"] [--amount 数额] [--pick 编号] [--spend] [--record]',
  '    [--screen 390x844] [--timeout 毫秒] [--startup 毫秒] [--anchor top-right]  不需要编写规则。详见 docs/earn.md',
  '  lightfold field-suite --file explore.json --out field-suite   生成双端真机复测包',
  '  lightfold field-suite --file field-suite/suite.json --logs field-suite/logs   汇总真机日志',
  '  lightfold field-export --to wechat,toutiao --out field-out   导出真机诊断副本',
  '  lightfold field-read --to wechat --file field.log   核对日志与原构建，待人工复核',
  '  lightfold clearing init|check|import [clearing.json] --to wechat --source preview   广告日报/账单/到账核对',
  '  lightfold incentives scan | bind rule.json | test route.json [--record] | clear  局内激励，详见 docs/incentives.md',
  '  lightfold rewards-test                  复活、翻倍、道具的本地验证与幂等发奖演练',
  '  lightfold audit-income [文件|init] [--source preview|live] 对账和异常检查',
  '  lightfold onboard 目录 --source 成品 [--orientation landscape|portrait] [--lobby]',
  '    兼容导入、分析入口。--lobby 添加可跳过的活动入口和自愿装饰奖励',
  '  lightfold scan                                检查引擎、运行方式与外部依赖',
  '  lightfold paths show|apply                   发现并映射脚本中的绝对资源目录',
  '  lightfold attach <渠道> <小游戏目录或 ZIP>      导入各自的引擎导出工程',
  '  lightfold rehearse --to taptap,leyuan,game4399 隔离验证入口奖励，需 --lobby',
  '  lightfold listing init|check|pack [--out 目录] 准备多渠道首发资料与交接包',
  '  lightfold settle init|import|show [CSV]        分账与多笔到账对账，默认 preview',
  '  lightfold reviews init|import|show|sync [文件] 跟进版本、回执与平台只读状态',
  '  lightfold ops set|schedule --to 渠道1,渠道2   批量原子变更，使用 ops undo <编号> 恢复',
  '  lightfold demo [目录]                         建示例、模拟并发上传、打开本地服务',
  '  lightfold init [目录] [--source dist]         接入 HTML、发布 ZIP、构建目录，或创建示例',
  '  lightfold channels [--goal ads|h5|auto]       渠道、官方入口、能力及限制',
  '  lightfold enable <渠道1,渠道2>                     添加渠道默认配置，不覆盖现有项',
  '  lightfold recommend --goal ads|reach|auto|h5  根据游戏入口、独家配置和工具筛选',
  '  lightfold estimate --players 1000 --requests 2 --show-rate 80 --ecpm 25 --cost 30',
  '  lightfold doctor [--online] [--strict]        实编译，查上传与激励条件，online 只读 TapTap',
  '  lightfold build [--out 目录]                  汇总各渠道独立包、摘要和后续步骤',
  '  lightfold verify --journey route.json        一键核对 ZIP、交接、玩法、模拟回执与入口奖励',
  '  lightfold smoke [--journey route.json]       用 Chrome 跑实际 H5 包，验证点按、声音与存档',
  '  lightfold check [--official]                  检查包，显式启用官方工具检查',
  '  lightfold check --official --ide --to toutiao [--journey 路线.json]    抖音 IDE 编译、截图、运行验证，不上传',
  '  lightfold publish --ide --to toutiao [--execute]    抖音默认测试通道开发版，同通道已有版本会被替换',
  '  lightfold preview --ide --to toutiao [--show-in-ide] [--execute]    抖音真机扫码预览，执行时会上传预览包',
  '  lightfold debug --ide --to toutiao [--diagnostic] [--execute]    打开原包或离线诊断副本，接续官方真机调试',
  '  lightfold debug --ide --to toutiao --file 设备日志    只读提取并核对本次真机诊断日志',
  '  lightfold publish                             预览上传对象及执行条件',
  '  lightfold publish --sandbox [--fail wechat]   向本地隔离收包端传输，可模拟单端失败',
  '  lightfold publish --execute --to <列表>       实际上传，明确选择渠道，保留各自回执',
  '  lightfold history                             查看各批上传记录',
  '  lightfold reconcile <渠道> <key> <结果>       人工对账后标记 absent 或 uploaded',
  '  lightfold ops show|history [--to <列表>]      查看运营配置或历史',
  '  lightfold ops set <渠道> --announcement 文案 [--multiplier 2] [--ads on|off]',
  '  lightfold ops schedule <渠道> --from 带时区时间 --until 带时区时间 --announcement 文案 --multiplier 2',
  '  lightfold ops calendar [--to 列表]             查看活动排期和取消记录',
  '  lightfold ops cancel <渠道> <活动编号>         取消本地排期，静态包需重建',
  '  lightfold ops rollback <渠道> <修订号>        恢复指定配置，产生新修订号',
  '  lightfold native <渠道> <动作> [--dry-run]    读取原生能力，动作见 channels',
  '  lightfold sync wechat|toutiao ads|stats       同步平台日报，微信仅支持 ads',
  '  lightfold sync taptap stats                   合并平台按日活跃和新增设备',
  '  lightfold import <文件.json> [--replace]      按字段合并日报，--replace 则整行替换',
  '    [{"day":"2026-12-20","channel":"taptap","version":"unknown","impressions":1000,"revenueFen":500,"spendFen":260}]',
  '    金额为人民币分。可附 otherFen、settledFen、visits、users、installs。',
  '  lightfold report [--html 文件.html]           查看或导出大盘',
  '  lightfold money                               分渠道收入、投放、对账与异常诊断',
  '  lightfold portfolio <目录1> <目录2> ...       跨游戏核对经营数据',
  '  lightfold serve                               运营大盘和隔离的 H5 试玩',
  '  lightfold collect                             仅提供事件与配置接口',
  '  lightfold depot                               仅提供联运 ZIP 接收接口',
  '',
  '  --root 目录   --to 渠道1,渠道2    --json    --port 端口',
  '  --source live|preview|demo    --days 14   --end YYYY-MM-DD   --version x.y.z',
  '  真实上传可能创建开发版或预览任务。此 CLI 不自动上线、提审游戏或发送推送。',
].join('\n')
const options = {}
for (const k of [
  'role', 'owner', 'due', 'note', 'inbox',
  'app-id',
  'dev-id',
  'toy-id',
  'ad-unit',
  'as-of',
  'at',
  'team',
  'engine',
  'name',
  'file',
  'logs',
  'amount',
  'screen',
  'before',
  'after',
  'timeout',
  'startup',
  'pick',
  'anchor',
  'orientation',
  'from',
  'until',
  'players',
  'requests',
  'show-rate',
  'ecpm',
  'cost',
  'root',
  'out',
  'journey',
  'to',
  'goal',
  'port',
  'source',
  'days',
  'end',
  'version',
  'html',
  'fail',
  'announcement',
  'multiplier',
  'ads',
])
  options[k] = { type: 'string' }
options.analytics = { type: 'string', multiple: true }
for (const k of [
  'all', 'once',
  'setup',
  'discover',
  'interactive',
  'replace-binding',
  'verify',
  'example',
  'en',
  'pull',
  'apply',
  'issue-stable',
  'reward-test',
  'spend',
  'lobby',
  'record',
  'help',
  'json',
  'online',
  'fit-safe',
  'strict',
  'official',
  'ide',
  'diagnostic',
  'show-in-ide',
  'dry-run',
  'replace',
  'merge',
  'execute',
  'sandbox',
])
  options[k] = { type: 'boolean' }
options.help.short = 'h'
let opts = {}
function print(obj) {
  if (
    !opts.json &&
    obj?.ok === false &&
    typeof obj.error === 'string' &&
    (opts.en || ['init', 'connect', 'ads','data','duty'].includes(process.argv[2]) || (process.argv[2] === 'check' && opts.verify))
  ) {
    console.error('Lightfold  ' + obj.error.replace(/[\x00-\x1f\x7f-\x9f]/g, ' '))
    return
  }
  if (!opts.json && obj?.command === 'explore') {
    console.log(
      obj.game +
        '  /  ' +
        (obj.engine || '网页') +
        '  /  ' +
        obj.viewport.orientation +
        '  /  本地探索 ' +
        obj.screens.length +
        ' 页',
    )
    for (const t of obj.runtime?.items || []) {
      console.log(
        channels[t.channel].label +
          '  ' +
          (t.ok ? '交付包模拟运行正常' : '交付包运行失败') +
          '  ' +
          (t.error || ''),
      )
      if (t.play)
        console.log(
          '  ' +
            t.play.goal +
            '  ' +
            (t.play.ok ? '观察到效果' : '效果未证实') +
            '  ' +
            (t.play.outcome || t.play.error || ''),
        )
    }
    const r = obj.selected
    if (r) {
      console.log('已绑定到新工程  ' + r.label + '  ·  ' + r.reason)
      console.log('路线  ' + [...r.route, '模拟完播', r.target, r.confirm].filter(Boolean).join(' → '))
      for (const p of r.proofs) {
        console.log(
          channels[p.channel].label +
            '  ' +
            [p.previous, p.credited, p.balanceAtPurchase ?? p.final]
              .map((n) => Number(n.toFixed(3)))
              .join(' → ') +
            '  ' +
            (p.effect?.join(' · ') || '') +
            (p.persistence === 'visible-again' ? '  冷启动仍可见' : '') +
            (p.framesAfter ? '  续玩 ' + p.framesAfter + ' 帧' : ''),
        )
        if (p.balanceUI === 'stale') console.log('  注意，领奖后画面仍显示旧余额，需核对游戏界面刷新')
      }
      console.log('完播发奖一次，跳过或报错不发奖。验奖使用模拟广告副本，交付 ZIP 默认关闭广告。')
    } else console.log('未绑定  ' + (obj.reason || '未证明使用效果'))
    for (const c of obj.delivery || [])
      console.log(
        channels[c.channel].label +
          '  本地收包 ' +
          c.sandbox +
          '  预检 ' +
          (c.level || '未通过') +
          '  发行计划 ' +
          c.plan +
          (c.error ? '  ' + c.error : ''),
      )
    if (obj.releaseError) console.log(obj.releaseError)
    console.log(
      '项目  ' +
        obj.root +
        '\n本机模拟，未上线、未开启广告。详见 explore.html、explore.json 与 preview.html。',
    )
    return
  }
  if (!opts.json && obj?.view && Array.isArray(obj.offers)) {
    console.log(
      '本机模拟  ' + obj.engine + '  ' + obj.view.width + '×' + obj.view.height + '   截图  ' + obj.view.shot,
    )
    for (const c of obj.offers || [])
      console.log(
        '  ' +
          c.pick +
          '  ' +
          c.kind +
          '  ' +
          c.label +
          '  ' +
          (c.value ?? '已识别') +
          '  建议 +' +
          c.suggestedAmount +
          '  ' +
          (c.usage === 'grant-only' ? '仅验证发放' : c.usage === 'resume' ? '等待原局结束' : '含扣减逻辑'),
      )
    if (obj.offers?.length === 0) console.log('  当前画面未识别到可绑定的权益')
    if (!obj.validation)
      for (const b of obj.view.buttons?.slice(0, 12) || [])
        console.log(
          '  ' +
            Math.floor(b.x + b.width / 2) +
            ',' +
            Math.floor(b.y + b.height / 2) +
            '  ' +
            b.text.slice(0, 44),
        )
    for (const p of obj.proofs || [])
      console.log(
        '  ' +
          channels[p.channel].label +
          '  ' +
          (p.ok ? [p.previous, p.credited, p.final].join(' → ') : p.errors.join(' · ')),
      )
    if (obj.autoUse) console.log('模拟点击  ' + (obj.autoUse.label || '') + '  ' + obj.autoUse.tap.join(','))
    if (obj.proofs?.some((p) => p.debitObserved)) console.log('已观测原游戏扣减，购买结果请查看操作后截图。')
    for (const r of obj.validation?.items || [])
      if (r.ad === 'reward' && r.shot) console.log(channels[r.channel].label + '操作后  ' + r.shot)
    if (obj.files) console.log('验证记录  ' + obj.files + '/result.json')
    if (obj.entryMayOverlap) console.log('请检查入口遮挡，可用 --anchor 更换位置。')
    if (obj.error) console.log(obj.error)
    if (obj.next) console.log(obj.next)
    return
  }
  if (typeof obj === 'string' && !opts.json) return console.log(obj)
  if (!opts.json && obj.url) {
    console.log('Lightfold  ' + obj.url + (obj.preview ? '\n本机试玩  ' + obj.preview : '') + '\n按 Ctrl+C 停止')
    return
  }
  if (!opts.json && Array.isArray(obj) && obj[0]?.monetization) {
    for (const r of obj) {
      const a = r.monetization
      console.log(
        '\n' +
          r.label +
          '  ' +
          r.channel +
          '  ·  ' +
          (r.build === 'passed' ? '可构建' : '构建失败') +
          '  ·  ' +
          r.release,
      )
      for (const m of r.issues) console.log('  ' + m)
      console.log('  激励  ' + a.eligibility + '  ' + a.blockers.join(' · '))
      console.log('  观测  ' + r.telemetry + '  /  ' + r.account)
      for (const m of r.warnings) console.log('  ' + m)
    }
    return
  }
  if (!opts.json && Array.isArray(obj) && obj[0]?.phase)
    return console.log(
      obj
        .map((v) =>
          [v.name + ' (' + v.channel + ')   ' + v.phase, [...v.reasons, ...v.checks].join(' · '), v.next]
            .filter(Boolean)
            .join('\n  '),
        )
        .join('\n\n'),
    )
  if (!opts.json && obj.total && obj.channels) {
    const yuan = (v) => (v == null ? '—' : '¥' + (v / 100).toFixed(2))
    const line = (r, label) =>
      label +
      '   ' +
      [r.revenueFen, r.otherFen, r.spendFen, r.contributionFen, r.settledFen, r.gapFen]
        .map(yuan)
        .join('   ') +
      '   ' +
      (r.recovery == null ? '—' : r.recovery.toFixed(1) + '%')
    console.log(obj.start + ' ~ ' + obj.end + '  /  ' + obj.source + '   人民币元')
    console.log('渠道   广告   其他净收入   投放   配对贡献   已结算   结算差额   配对回收比')
    for (const r of obj.channels.sort(
      (a, b) => (b.contributionFen ?? -Infinity) - (a.contributionFen ?? -Infinity),
    )) {
      if (r.revenueFen == null && r.otherFen == null && r.spendFen == null && r.settledFen == null) continue
      console.log(line(r, channels[r.channel].label))
      for (const hint of r.actions) console.log('  · ' + hint)
    }
    console.log(line(obj.total, '合计'))
    console.log(
      '未配对行 ' +
        obj.total.unpairedRows +
        '，未纳入回收比的支出 ' +
        yuan(obj.total.unpairedSpendFen) +
        '，收入 ' +
        yuan(obj.total.unpairedIncomeFen),
    )
    if (!obj.total.pairedRows) console.log('请执行 sync 同步或 import 导入同日同版收支，运行 --help 查看字段')
    return
  }
  if (
    !opts.json &&
    obj.command === 'publish' &&
    obj.mode === 'plan' &&
    (!opts.ide || obj.results.some((r) => r.matchedPreflight)) &&
    obj.results.every((row) => ['taptap', 'wechat', 'toutiao', 'bilibili'].includes(row.channel))
  ) {
    console.log((obj.gameName || obj.game) + '  ·  发行计划预览。未上传、未提审、未发布。')
    for (const row of obj.results) {
      console.log(
        channels[row.channel].label +
          '  ·  ' +
          (row.status === 'planned'
            ? row.matchedPreflight
              ? '已匹配本机官方预检记录' + (row.route === 'ide' ? ' · 抖音 IDE' : '')
              : '已生成本机计划，权限待核验'
            : '条件未满足'),
      )
      for (const info of [row.error, ...(row.issues || [])].filter(Boolean)) {
        console.log(
          '  ' +
            (info === '缺少 toy'
              ? 'B 站上传缺少 toy 工具，绑定已有作品还需 Toy ID。'
              : info === '缺少 tt-minigame-ide-cli'
                ? '当前上传路径缺少 tt-minigame-ide-cli。已使用官方 IDE 的开发者可单独预览 --ide --to toutiao。'
                : info),
        )
      }
      if (row.target && (!Array.isArray(row.target) || row.target.some(Boolean)))
        console.log('  目标  ' + JSON.stringify(row.target))
      for (const w of row.warnings || []) if (/实验性 WebGL|超过 \d+ MiB/.test(w)) console.log('  ' + w)
      if (row.warnings?.length)
        console.log('  ' + row.warnings.length + ' 条构建提醒，可加 --json 查看详情。')
    }
    return
  }
  if (!opts.json && obj.results) {
    console.log(obj.game + '  /  ' + obj.command + '  /  ' + obj.mode + '  ' + JSON.stringify(obj.counts))
    if (obj.skipped?.length) console.log('仅测试 H5，未运行 ' + obj.skipped.join(','))
    if (obj.output) console.log('交付目录  ' + obj.output)
    for (const r of obj.results) {
      console.log('\n' + channels[r.channel].label + '  ' + r.status + (r.reused ? ' · 沿用回执' : ''))
      for (const x of [
        r.error,
        r.check,
        r.path,
        r.debugRPK,
        r.officialFile,
        r.ideEvidence && 'IDE 预检记录  ' + r.ideEvidence,
        r.next,
        ...(r.warnings || []),
        ...(r.issues || []),
      ])
        if (x) console.log('  ' + x)
      if (r.target) console.log('  目标 ' + JSON.stringify(r.target))
      if (r.receipt) console.log('  ' + JSON.stringify(r.receipt))
      if (r.key) console.log('  key  ' + r.key)
      if (r.sha256) console.log('  SHA-256  ' + r.sha256)
    }
    return
  }
  console.log(JSON.stringify(obj, null, opts.json ? 0 : 2))
}
async function main() {
  if (process.argv.length === 3 && ['--version', '-v', 'version'].includes(process.argv[2]))
    return releaseVersion
  const parsed = parseArgs({ options, allowPositionals: true })
  opts = parsed.values
  if (opts.en) {
    assert(['init', 'check'].includes(parsed.positionals[0]), 'Use --en with lightfold init or lightfold check --verify.')
    assert(parsed.positionals[0] !== 'check' || opts.verify || opts.help,
      'For trusted games, run lightfold check --verify --en. To build without running game code, use lightfold init ./game.zip --en.')
    if (opts.json) delete opts.en
  }
  const example = opts.example === true
  if (example) {
    assert(parsed.positionals.length === 1 && parsed.positionals[0] === 'init' && opts.source === undefined,
      opts.en ? 'Run lightfold init --example --en without a game path.' : '本机示例请用 lightfold init --example，不要同时传入其他游戏。')
    parsed.positionals.push(path.join(home, 'starter/harbor.html'))
    delete opts.example
  }
  const [cmd, x, y, z, ...more] = parsed.positionals
  if (opts.en && opts.help)
    return [
      'lightfold init ./game.zip --en  ·  Accepts a ZIP, standalone HTML or folder with index.html.',
      'lightfold init --example --en   ·  Try the local example in harbor-port.',
      'lightfold check --verify --en [--root PROJECT]  ·  Rebuild and check first frames.',
      'Add --verify only for trusted games. It runs the game locally in Chrome.',
    ].join('\n')
  if (opts.en && cmd === 'init')
    assert(x && opts.source === undefined, 'Provide a game path with lightfold init ./game.zip --en or try lightfold init --example --en.')
  if (opts.analytics) {
    assert(cmd === 'connect' && opts.analytics.length === 1, '仅可在 connect 中指定一次 --analytics on 或 off')
    opts.analytics = opts.analytics[0]
  }
  if (cmd === 'duty' || (cmd==='help' && x==='duty')) {
    const { dutyCommand, dutyHelp }=await import('../lib/duty.mjs')
    if(opts.help||cmd==='help'||x==='help')return dutyHelp
    const result=await dutyCommand(parsed.positionals.slice(1),opts)
    if(!result.ok) process.exitCode=2
    return opts.json ? result : result.text
  }
  if (cmd === 'copyright' || (cmd === 'help' && x === 'copyright')) {
    const usage = 'lightfold copyright [--root 工程目录] [--out 新目录] [--json]'
    if (opts.help || cmd === 'help') return [
      usage,
      '只读提取 H5 代码，在项目下生成软著草稿。--out 相对项目根目录，不能覆盖现有目录。',
      '材料含源码，请私下核对。权利人、开发方式、发表记录和素材授权须实际确认。不会上传或申请登记。',
    ].join('\n')
    assert(parsed.positionals.length === 1 &&
      Object.keys(opts).every(k => ['root', 'out', 'json'].includes(k)) &&
      [opts.root, opts.out].every(v => v === undefined || v.trim()), usage)
    const { copyrightDraft } = await import('../lib/copyright.mjs')
    const result = await copyrightDraft(path.resolve(opts.root || '.'), opts.out)
    return opts.json ? result : [
      '已生成本机软著草稿  ' + result.out,
      '提取 ' + result.sourceLines + ' 行，原始分页共 ' + result.totalPages + ' 页。',
      ...(result.warnings || []),
      '请核对源码、权属、日期和素材许可。尚未申请登记。',
    ].join('\n')
  }
  assert(!['role','owner','due','note','inbox','once','all'].some(k=>Object.hasOwn(opts,k)),'值班选项只适用于 duty')
  if (cmd === 'data' || (cmd==='help' && x==='data')) {
    const { dataCommand, dataText, dataHelp }=await import('../lib/data.mjs')
    if(opts.help||cmd==='help'||x==='help')return dataHelp
    const result=await dataCommand(parsed.positionals.slice(1),opts)
    if(!result.ok)process.exitCode=2
    return opts.json?result:dataText(result)
  }
  if (cmd === 'ads' || (cmd === 'help' && x === 'ads')) {
    const { ads, adsHelp, adsText } = await import('../lib/ads.mjs')
    if (opts.help || cmd === 'help' || x === 'help') return adsHelp
    assert(parsed.positionals.length <= 2, '请用 lightfold ads --help 查看接入流程')
    const r = await ads(x, opts)
    if (!r.ok) process.exitCode = 2
    return opts.json ? r : adsText(r)
  }
  if (opts.help && cmd === 'init')
    return [
      'lightfold init <一个 ZIP、独立 HTML 或 H5 发布目录> [--verify] [--to 微信,抖音,TapTap,B站]',
      'English  lightfold init ./game.zip --en  ·  lightfold init --example --en',
      '无游戏包试用  lightfold init --example --verify   使用内置 Canvas 页面，默认目录 harbor-port',
      '示例  lightfold init "./游戏 完整版.zip" --verify',
      '指定名称、版本或方向  --name 游戏名  --version 1.0.0  --orientation landscape|portrait',
      '指定新目录  --out 路径    首屏等待  --startup 500..15000（毫秒）',
      '只给可信游戏加 --verify。已有工程使用 lightfold check --verify，不覆盖原包。',
    ].join('\n')
  if (
    (!cmd && (!process.argv[2] || opts.help)) ||
    cmd === 'help' ||
    (opts.help && ['init', 'connect', 'check', 'publish'].includes(cmd))
  )
    return cmd === 'help' && x === 'all' ? quickHelp + '\n\n' + help : quickHelp
  if (opts.setup || opts.discover) {
    const setup = !!opts.setup
    assert(
      cmd === 'connect' &&
        parsed.positionals.length === 1 &&
        Object.keys(opts).every((k) =>
          ['json', 'to', ...(setup ? ['setup'] : ['discover', 'root'])].includes(k),
        ) &&
        ['to', 'root'].every((k) => opts[k] === undefined || opts[k].trim()),
      '请单独使用 connect --setup 或 connect --discover。查找不会保存 ID。',
    )
    const easy = await import('../lib/easy.mjs')
    if (setup) {
      const targets = easy.channelList(opts.to)?.split(',') ?? ['wechat', 'bilibili']
      const r = await (await import('../lib/official-tools.mjs')).setupTools(targets)
      if (!r.ok) process.exitCode = 2
      return opts.json ? r : r.items.map((i) => channels[i.channel].label + '  ' + i.message).join('\n')
    }
    const p = easy.easyProject(opts)
    const { discoverTargets, targetText } = await import('../lib/targets.mjs')
    const r = await discoverTargets(p, !!opts.to && p.targets.length === 1)
    if (!r.ok) process.exitCode = 2
    return opts.json ? r : targetText(r)
  }
  if (cmd === 'publish' && opts.official && !opts.execute) {
    assert(
      parsed.positionals.length === 1 &&
        Object.keys(opts).every((k) => ['root', 'to', 'json', 'official', 'ide'].includes(k)) &&
        ['to', 'root'].every((k) => opts[k] === undefined || opts[k].trim()),
      '官方发行预检只支持 --to、--root、--ide 和 --json，不可执行上传或沙盒。',
    )
    const { easyProject } = await import('../lib/easy.mjs')
    const p = easyProject(opts)
    assert(!opts.ide || p.targets.includes('toutiao'), '--ide 仅用于包含抖音小游戏的预检')
    const { preflight, preflightText } = await import('../lib/preflight.mjs')
    const r = await preflight(p, { ide: !!opts.ide })
    if (!r.ok) process.exitCode = 2
    return opts.json ? r : preflightText(r)
  }
  const binding = ['interactive', 'replace-binding', 'app-id', 'dev-id', 'toy-id', 'ad-unit', 'analytics']
  assert(cmd === 'connect' || !binding.some((k) => Object.hasOwn(opts, k)), '绑定参数仅用于 lightfold connect')
  const raw =
    cmd === 'init' &&
    x &&
    opts.source === undefined &&
    (opts.en ||
      /\.(?:zip|html?)$/i.test(x) ||
      fs.existsSync(path.join(x, 'index.html')) ||
      opts.verify ||
      opts.out !== undefined ||
      opts.name !== undefined ||
      opts.to !== undefined ||
      fs.lstatSync(x, { throwIfNoEntry: false })?.isFile() ||
      (fs.existsSync(x) && (!fs.lstatSync(x).isDirectory() || fs.readdirSync(x).length > 0)))
  const recheck = cmd === 'check' && opts.verify
  assert(!opts.verify || raw || recheck, '--verify 仅用于 init 游戏包 或 check 的本机首屏检查')
  if (raw || recheck || cmd === 'connect') {
    if (raw && parsed.positionals.length > 2)
      throw Error(
        opts.en ? 'Provide one game path. Quote paths that contain spaces.' : '一次只能接入一个原始游戏，收到 ' +
          (parsed.positionals.length - 1) +
          ' 个路径。请为含空格的路径加引号，检查通配符是否也匹配到生成目录。',
      )
    const flags = [
      'json',
      'en',
      'to',
      ...(raw
        ? ['out', 'name', 'orientation', 'verify', 'startup', 'version']
        : recheck
          ? ['root', 'verify', 'startup']
          : ['root', ...binding]),
    ]
    assert(
      (raw ? parsed.positionals.length === 2 : parsed.positionals.length === 1) &&
        Object.keys(opts).every((k) => flags.includes(k)) &&
        ['root', 'out', 'to'].every((k) => opts[k] === undefined || opts[k].trim()),
      opts.en ? 'Invalid local options. Run lightfold ' + cmd + ' --en --help.' :
        '参数不匹配，使用 lightfold ' + cmd + ' --help 查看用法。接入流程不执行上传或官方工具。',
    )
    const startup = opts.startup === undefined ? undefined : Number(opts.startup)
    assert(
      startup === undefined ||
        (opts.verify && Number.isInteger(startup) && startup >= 500 && startup <= 15000),
      opts.en ? 'Use --startup with --verify and a delay of 500 to 15000 ms.' :
        '--startup 需和 --verify 一起使用，等待时间 500 到 15000 毫秒',
    )
    const easy = await import('../lib/easy.mjs')
    if (cmd === 'connect') {
      const { connect, connectText } = await import('../lib/easy-connect.mjs')
      const p = easy.easyProject(opts)
      const result = await connect(p, { ...opts, to: easy.channelList(opts.to) })
      return opts.json ? result : connectText(result)
    }
    const { p, imported } = raw ? easy.intake(x, opts) : { p: easy.easyProject(opts) }
    if (example) fs.copyFileSync(path.join(home, 'starter/tap.json'), path.join(p.root, 'tap.json'), fs.constants.COPYFILE_EXCL)
    const r = await easy.prepareLocal(p, {
      verify: opts.verify, imported, startup, progress: opts.en ? console.error : undefined,
    })
    if (!r.ok) process.exitCode = 2
    return opts.json ? r : easy.summaryText(r, opts.en)
  }
  if (['publish', 'check', 'smoke', 'dy-events', 'dy-placements'].includes(cmd) && opts.to && !opts.execute && !opts.sandbox)
    opts.to = (await import('../lib/easy.mjs')).planList(opts.to)
  if (opts['reward-test'])
    assert(
      opts.to === 'toutiao' &&
        !x &&
        ((cmd === 'preview' && opts.ide && !opts['show-in-ide']) ||
          (cmd === 'play-mini' &&
            opts.journey?.trim() &&
            Object.keys(opts).every((k) =>
              ['root', 'to', 'json', 'record', 'journey', 'reward-test'].includes(k),
            ))),
      '模拟奖励仅支持 play-mini --journey 路线.json 或 preview --ide，需 --to toutiao',
    )
  if (cmd === 'dy-placements' || cmd === 'dy-events') {
    if (opts.help) return help
    assert(
      opts.to === 'toutiao' &&
        !x &&
        Object.keys(opts).every(
          (k) =>
            ['root', 'to', 'json'].includes(k) || (cmd === 'dy-events' && k === 'file' && opts.file.trim()),
        ),
      '请使用 ' + cmd + ' --to toutiao',
    )
    const p = project(path.resolve(opts.root || '.'), 'toutiao')
    if (cmd === 'dy-placements') {
      const result = await (await import('../lib/dy-placement.mjs')).douyinPlacements(p)
      if (!result.ok) process.exitCode = 2
      return result
    }
    const db = open(p)
    try {
      return await (await import('../lib/dy-events.mjs')).dyEvents(p, db, opts)
    } finally {
      db.close()
    }
  }
  const device = ['preview', 'debug'].includes(cmd)
  if (opts.ide || device || opts.diagnostic || opts['show-in-ide']) {
    const flags = ['to', 'root', 'ide', 'json', 'help']
    if (cmd === 'check') flags.push('official', 'journey')
    if (cmd === 'preview') flags.push('show-in-ide', 'reward-test')
    if (cmd === 'debug') flags.push('diagnostic', 'file')
    if (cmd !== 'check') flags.push('execute')
    assert(
      opts.ide &&
        opts.to === 'toutiao' &&
        !x &&
        (device || cmd === 'publish' || (cmd === 'check' && opts.official)) &&
        Object.keys(opts).every((k) => flags.includes(k)) &&
        (opts.journey === undefined || opts.journey.trim()) &&
        (opts.file === undefined || (opts.file.trim() && !opts.execute && !opts.diagnostic)),
      '请使用 check --official --ide --to toutiao 或 publish / preview / debug --ide --to toutiao [--execute]，调试日志不可混用执行参数',
    )
  }
  assert(!opts['issue-stable'] || (cmd === 'hub' && x === 'wx-local'), '签发仅可用于 hub wx-local')
  assert(cmd === 'hub' || (!opts.pull && !opts.at && !opts['as-of']), '值班参数仅限 hub')
  assert(cmd === 'hub' || !opts.team, '--team 仅供 hub 使用')
  if (cmd === 'hub') {
    if (opts.help) return help
    return (await import('../lib/hub.mjs')).runHub(parsed.positionals.slice(1), opts)
  }
  assert(
    !opts.file || ['field-read', 'field-suite', 'debug'].includes(cmd),
    '--file 仅供 field-read、field-suite 和 debug',
  )
  assert(!opts.logs || cmd === 'field-suite', '--logs 仅供 field-suite')
  if (cmd !== 'earn')
    assert(
      !['apply', 'spend', 'amount', 'screen', 'before', 'after', 'timeout', 'startup', 'pick', 'anchor'].some(
        (k) => Object.hasOwn(opts, k),
      ),
      '自动奖励选项仅限 earn',
    )
  if (cmd === 'smoke' && opts.help)
    return (
      '安装 Chrome，使用 smoke --journey route.json，路径相对项目。只启动报告 launched，点按后没有业务断言报告 inconclusive。\n' +
      JSON.stringify({
        width: 390,
        height: 844,
        steps: [{ click: 'button', wait: 650 }],
        expect: { text: '游戏开始' },
      }) +
      '\n动作支持 tap:[x,y]、drag:[[x1,y1],[x2,y2]]、hold:[x,y]、key、click。断言支持 text、selector、hidden、canvasText 或 save。'
    )
  if (opts.help && cmd === 'ship')
    return [
      '用法  lightfold ship [--root 项目目录] [--version 1.1.0] [--announcement 周末双倍 --multiplier 2] [--official] [--json]',
      '仅限 create 工程。首发读取 h5port.json，升级需指定更高版本。每次交付保留独立版本目录。',
      '验收无广告六端和指定的一处自愿激励。升级额外恢复旧档。两种入口不同请在 flow.json 写 returning 覆盖项。',
      '产物见 releases/版本/index.html。只改发行资料用 listing check，无需重复 ship。--official 只做可用的预检。',
      '所有交付 ZIP 保持广告关闭。没有上传、真实投放或收入。',
    ].join('\n')
  if (opts.help && cmd === 'create')
    return 'lightfold create 目录 --engine canvas|phaser|pixi|three --name 游戏名\n新建项目，目录名同时是长期存档 ID。执行 lightfold ai 获取 AI 指引。'
  if (!cmd || cmd === 'help' || opts.help) return help
  if (cmd === 'ai') {
    assert(
      (!x || x === 'ops') && !y && Object.keys(opts).every((k) => ['json', 'out'].includes(k)),
      '用法 lightfold ai [ops] [--out 新技能目录]',
    )
    const content = fs.readFileSync(
      new URL(x === 'ops' ? '../studio/ops/SKILL.md' : '../studio/SKILL.md', import.meta.url),
      'utf8',
    )
    if (!opts.out) return opts.json ? { ok: true, content } : content
    const file = path.resolve(opts.out, 'SKILL.md')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content, { flag: 'wx' })
    return { ok: true, file }
  }
  if (cmd === 'create') {
    assert(
      x && !y && Object.keys(opts).every((k) => ['json', 'engine', 'name'].includes(k)),
      '用法 lightfold create 新目录 --engine canvas|phaser|pixi|three [--name 游戏名]',
    )
    return (await import('../lib/create.mjs')).create(x, opts)
  }
  assert(!opts.engine && !opts.name, '--engine 和 --name 仅供 create')
  if (cmd === 'ship') {
    assert(
      !x &&
        Object.keys(opts).every((k) =>
          ['json', 'version', 'announcement', 'multiplier', 'root', 'official'].includes(k),
        ),
      'ship 只允许本地验收、运营配置、版本和官方预检，不可上传',
    )
    const r = await (await import('../lib/ship.mjs')).ship(path.resolve(opts.root || '.'), opts)
    if (!r.ok) process.exitCode = 2
    if (!opts.json) return r.summary
    return r
  }
  if (cmd === 'explore') {
    assert(
      x && !y && Object.keys(opts).every((k) => ['json', 'out', 'official'].includes(k)),
      'explore 只接受原始包、--out 新目录、--official 与 --json',
    )
    const result = await (await import('../lib/explore.mjs')).explore(x, opts)
    if (!result.ok) process.exitCode = 2
    return result
  }
  const root = path.resolve(
    opts.root || '.',
    (['init', 'onboard', 'demo', 'convert'].includes(cmd) && x) || '.',
  )
  const to = opts.to
  const single = (c) => assert(c && Object.hasOwn(channels, c) && p.all.includes(c), '指定一个已配置的渠道')
  const stats = {
    source: opts.source || 'live',
    days: Number(opts.days || 14),
    end: opts.end,
    version: opts.version,
    channel: opts.to,
  }
  assert(
    !opts.execute || device || (cmd === 'publish' && to && !opts.sandbox && !opts['dry-run'] && !opts.fail),
    '真实上传需 publish --execute --to 明确渠道，不能同时模拟或预演',
  )
  assert(
    !opts.sandbox || (cmd === 'publish' && !opts['dry-run']),
    '--sandbox 仅限 publish，不能与 --dry-run 混用',
  )
  assert(!opts.fail || opts.sandbox, '--fail 需同时使用 --sandbox')
  if (opts['dry-run']) assert(cmd === 'native' || cmd === 'publish', '此命令无预演模式')
  assert(
    !opts.record || (['play-mini', 'earn', 'incentives', 'rehearse-mini'].includes(cmd) && !opts.source),
    '--record 仅用于小游戏试玩与演练，固定写入 preview，无需 --source',
  )
  assert(!opts.strict || cmd === 'doctor', '--strict 仅供 doctor 使用')
  assert(!opts.online || ['doctor', 'audit-income', 'access'].includes(cmd), '此命令不支持 --online')
  assert(
    !opts.journey || opts.ide || ['smoke', 'verify', 'play-mini'].includes(cmd),
    '--journey 仅供 smoke、verify、play-mini 和 check --official --ide 使用',
  )
  assert(
    !opts.out || ['build', 'listing', 'convert', 'field-export', 'field-suite'].includes(cmd),
    '--out 仅供 build、listing 使用',
  )
  assert(!opts.lobby || ['onboard', 'convert'].includes(cmd), '--lobby 仅供 onboard、convert 使用')
  assert(
    !opts.orientation ||
      (['onboard', 'convert'].includes(cmd) && ['portrait', 'landscape'].includes(opts.orientation)),
    'onboard 或 convert 支持 --orientation landscape 或 portrait',
  )
  assert(!opts.official || cmd === 'check', '--official 仅供 check 使用')
  if (cmd === 'estimate') return scenario(opts)
  if (cmd === 'channels') {
    assert(!opts.goal || ['ads', 'h5', 'auto'].includes(opts.goal), '目标可选 ads、h5 或 auto')
    const list = Object.entries(channels).filter(
      ([c, t]) =>
        !opts.goal ||
        (opts.goal === 'ads' ? t.ad !== '禁用' : opts.goal === 'h5' ? t.format === 'h5' : !t.manual),
    )
    if (!opts.json)
      return list
        .map(([k, t]) =>
          [
            k + ' · ' + t.label + '   ' + t.output + '   广告 ' + t.ad,
            '  ' +
              t.route +
              (t.native.length ? '   原生查询 ' + t.native.join('/') : '') +
              (t.url ? '\n  ' + t.url : ''),
          ].join('\n'),
        )
        .join('\n\n')
    return Object.fromEntries(list)
  }
  if (cmd === 'portfolio') {
    const roots = parsed.positionals.slice(1)
    assert(roots.length, '需要至少一个游戏目录')
    const seen = new Set()
    return roots.map((dir) => {
      const q = project(path.resolve(dir)),
        d = open(q)
      try {
        assert(!seen.has(q.cfg.id), '重复游戏 ' + q.cfg.id)
        seen.add(q.cfg.id)
        const v = report(d, q, stats)
        return {
          game: q.cfg.name,
          id: q.cfg.id,
          source: v.source,
          start: v.start,
          end: v.end,
          ...v.totals,
        }
      } finally {
        d.close()
      }
    })
  }
  if (opts.html) assert(!to?.includes(','), '交互大盘可选全部或单渠道')
  assert(
    !opts['fit-safe'] || (cmd === 'convert' && !!opts.source),
    '--fit-safe 用于首次 convert，已有工程请编辑 h5port.json 的 fitSafe',
  )
  if (cmd === 'convert') {
    const { atomic } = await import('../lib/core.mjs')
    const { miniHosts, exportMini } = await import('../lib/convert.mjs')
    const { compile } = await import('../lib/build.mjs')
    const targets = to ? to.split(',') : miniHosts
    assert(
      !y && targets.every((t) => miniHosts.includes(t)) && new Set(targets).size === targets.length,
      '自动适配支持 wechat,toutiao。小游戏使用 toutiao，不是小站 douyin',
    )
    if (opts.source) {
      assert(x, '首次转换请指定一个新目录')
      init(root, opts.source)
    } else assert(!opts.lobby && !opts.orientation, '已有工程请在 h5port.json 核对 lobby 和 orientation')
    const pr = project(root)
    assert(
      !pr.cfg.canvas && !pr.cfg.canvasRoot && targets.every((c) => !pr.cfg.channels[c]?.project),
      'convert 只接受原始 H5，不能复用已有宿主或手工移植入口',
    )
    if (opts.source)
      Object.assign(pr.cfg, {
        lobby: !!opts.lobby,
        fitSafe: !!opts['fit-safe'],
        orientation: opts.orientation || 'portrait',
        orientationConfirmed: !!opts.orientation,
      })
    pr.cfg.portable = true
    for (const t of targets) pr.cfg.channels[t] ??= structuredClone(defaults[t])
    atomic(path.join(root, 'h5port.json'), JSON.stringify(pr.cfg, null, 2) + '\n')
    const target = project(root, targets.join(','))
    const database = open(target)
    try {
      const result = exportMini(target, database, opts.out, compile)
      if (!result.ok) process.exitCode = 2
      return result
    } finally {
      database.close()
    }
  }
  if (cmd === 'onboard') {
    assert(
      x && opts.source && !to && !y,
      '用法 onboard 新目录 --source HTML、ZIP 或目录 [--orientation landscape] [--lobby]',
    )
    const start = init(root, opts.source)
    const pr = project(root)
    const { atomic } = await import('../lib/core.mjs')
    Object.assign(pr.cfg, {
      portable: true,
      lobby: !!opts.lobby,
      orientation: opts.orientation || 'portrait',
      orientationConfirmed: !!opts.orientation,
    })
    atomic(start.config, JSON.stringify(pr.cfg, null, 2) + '\n')
    return {
      ...start,
      analysis: scan(pr),
      next: '进入项目运行 doctor、listing init、build --out release-1 和 publish。试玩奖励使用 rehearse --to taptap。',
    }
  }
  if (cmd === 'init') {
    assert(!to, 'init 按输入提供默认渠道，添加渠道使用 enable，过滤构建使用 build --to')
    return init(root, opts.source)
  }
  if (cmd === 'demo' && !fs.existsSync(path.join(root, 'h5port.json'))) init(root)
  if (cmd === 'rewards-test') {
    const result = (await import('../lib/rewards.mjs')).rehearseRewards()
    if (!result.ok) process.exitCode = 2
    return result
  }
  const p = project(root, to)
  if (cmd === 'scan') return scan(p)
  if (cmd === 'paths') return (await import('../lib/portable.mjs')).paths(p, x)
  if (cmd === 'attach') {
    single(x)
    return attach(p, x, y)
  }
  if (cmd === 'enable') {
    const list = x?.split(',') || []
    assert(
      !y && list.length && list.every((k) => Object.hasOwn(defaults, k)),
      '请用英文逗号列出渠道，运行 channels 查看',
    )
    const enabled = [],
      skipped = []
    for (const c of list) {
      if (p.cfg.channels[c]) {
        skipped.push(c)
        continue
      }
      const app = structuredClone(defaults[c])
      if (c === 'bilibili') app.slug = p.cfg.id
      if (c === 'quickgame')
        app.packageName = 'com.example.' + p.cfg.id.replace(/[^a-z0-9]/g, '') + '.minigame'
      p.cfg.channels[c] = app
      enabled.push(c)
    }
    const { atomic } = await import('../lib/core.mjs')
    if (enabled.length) atomic(path.join(root, 'h5port.json'), JSON.stringify(p.cfg, null, 2) + '\n')
    return { enabled, skipped, next: 'lightfold doctor --to ' + list.join(',') }
  }
  const db = open(p)
  let keep = false
  try {
    if (device) {
      let result
      if (opts.file) {
        const { collectDeviceReport } = await import('../lib/device-evidence.mjs')
        result = await collectDeviceReport(p, db, opts.file)
      } else {
        const { previewIde, prepareDebug } = await import('../lib/dy-develop.mjs')
        result =
          cmd === 'preview'
            ? await previewIde(p, db, opts.execute === true, {
                showInIde: opts['show-in-ide'] === true,
                rewardTest: opts['reward-test'] === true,
              })
            : await prepareDebug(p, db, opts.execute === true, { diagnostic: opts.diagnostic === true })
      }
      if (!result.ok) process.exitCode = 2
      return result
    }
    if (cmd === 'field-suite') {
      assert(
        !x && Object.keys(opts).every((k) => ['json', 'out', 'file', 'logs', 'root'].includes(k)),
        'field-suite 固定双端，仅接受 --root --file --out --logs --json',
      )
      const result = (await import('../lib/field-suite.mjs')).fieldSuite(p, db, opts)
      if (!result.ok) process.exitCode = 2
      return result
    }
    if (cmd === 'field-export' || cmd === 'field-read') {
      const { exportField, readField } = await import('../lib/field.mjs')
      const r = cmd === 'field-export' ? exportField(p, db, opts) : readField(p, db, opts)
      if (!r.ok) process.exitCode = 2
      return r
    }
    if (cmd === 'income-proof') {
      assert(!x, 'income-proof 不接受子命令')
      const result = (await import('../lib/income-proof.mjs')).incomeProof(p, db, opts)
      if (!result.ok) process.exitCode = 2
      return result
    }
    if (cmd === 'earn' || cmd === 'clearing') {
      assert(!z && !more.length && !(cmd === 'earn' && y), '多余参数，请检查命令')
      const result =
        cmd === 'earn'
          ? await (await import('../lib/earn.mjs')).earn(p, db, x, opts)
          : await (await import('../lib/clearing.mjs')).clearing(p, db, x, y, opts)
      if (!result.ok) process.exitCode = 2
      return result
    }
    if (cmd === 'incentives') {
      const res = await (await import('../lib/incentives.mjs')).incentives(p, db, x, y, opts)
      if (!res.ok) process.exitCode = 2
      return res
    }
    if (['rehearse', 'settle', 'listing', 'reviews'].includes(cmd)) {
      const mod = await import('../lib/' + cmd + '.mjs')
      const res =
        cmd === 'rehearse'
          ? await mod.rehearse(p)
          : cmd === 'listing'
            ? await mod.listing(p, db, x, opts)
            : await mod[cmd](p, db, x, y, opts)
      if(cmd==='settle'&&x==='show')return mod.visibleSettlement(res)
      if (cmd === 'listing' && !opts.json && res.items) {
        if (!res.ok) process.exitCode = 2
        return mod.listingText(res)
      }
      if (!res.ok && res.ok !== undefined) process.exitCode = 2
      return res
    }
    if (cmd === 'devices') {
      const result = await (await import('../lib/devices.mjs')).devices(p, db, opts)
      if (!result.ok) process.exitCode = 2
      return result
    }
    if (cmd === 'rehearse-mini') {
      const result = await (await import('../lib/rehearse-mini.mjs')).rehearseMini(p, db, opts.record)
      if (!result.ok) process.exitCode = 2
      return result
    }
    if (['access', 'audit-income', 'play-mini'].includes(cmd)) {
      const res =
        cmd === 'access'
          ? await (await import('../lib/access.mjs')).access(p, db, opts)
          : cmd === 'audit-income'
            ? await (await import('../lib/reconcile.mjs')).reconcile(p, db, { ...opts, file: x })
            : opts['reward-test']
              ? await (await import('../lib/dy-events.mjs')).playRewardTest(p, db, opts.journey, opts.record)
              : await (await import('../lib/play-mini.mjs')).playMini(p, db, opts.journey, opts.record)
      if (!res.ok) process.exitCode = 2
      return res
    }
    if (cmd === 'verify') {
      const { verify } = await import('../lib/verify.mjs')
      const result = await verify(p, db, opts)
      if (!result.ok) process.exitCode = 2
      return result
    }
    if (cmd === 'smoke') {
      const { smoke } = await import('../lib/smoke.mjs')
      const res = await smoke(p, db, opts.journey)
      if (!res.ok) process.exitCode = 2
      return res
    }
    if (cmd === 'recommend') return assess(p, db, opts.goal)
    if (cmd === 'doctor') {
      const rows = await doctor(p, db, opts.online)
      if (
        rows.some(
          (r) =>
            r.build === 'failed' ||
            (opts.strict &&
              (r.issues.length || (r.monetization.requested && r.monetization.eligibility === '未核验'))),
        )
      )
        process.exitCode = 2
      return rows
    }
    if (['build', 'publish', 'check'].includes(cmd)) {
      assert(!opts.execute || !opts.official, '真实上传请去掉 --official。预检使用 check --official')
      assert(!x, '额外参数无效，渠道请用 --to')
      if (opts.fail) single(opts.fail)
      if (opts.execute && p.cfg.exclusiveWeb) {
        const conflicts = p.targets.filter((c) => channels[c].format === 'h5' && c !== p.cfg.exclusiveWeb)
        assert(!conflicts.length, 'Web 独家配置与所选渠道冲突 ' + conflicts.join(','))
      }
      const out = opts.out && path.resolve(root, opts.out)
      if (out) {
        const { local } = await import('../lib/core.mjs')
        local(root, opts.out)
        const inputs = [
          p.src,
          p.state,
          ...[p.cfg.canvasRoot, ...p.all.map((c) => p.cfg.channels[c].project)]
            .filter(Boolean)
            .map((s) => local(root, s)),
        ]
        assert(
          !fs.existsSync(out) && !inputs.some((dir) => dir === out || out.startsWith(dir + path.sep)),
          '请使用项目内未占用的输出目录，放在游戏资源与状态目录外，如 --out release-' + Date.now(),
        )
      }
      const result = await batch(p, db, cmd, opts)
      if (cmd === 'publish' && result.mode === 'plan' && !opts.json)
        result.gameName = p.cfg.name.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
      if (cmd === 'check' && opts.ide) {
        const row = result.results[0]
        if (row?.journeyVerified && row?.status === 'checked' && row.runtimeContext?.dyEvents)
          (await import('../lib/dy-events.mjs')).saveCheck(
            p,
            db,
            'ide',
            row.sha256,
            row.runtimeContext.dyEvents,
          )
      }
      if (out && result.counts.built) {
        fs.mkdirSync(path.dirname(out), { recursive: true })
        fs.mkdirSync(out)
        const items = result.results.map((r) => {
          if (!r.path) return { channel: r.channel, error: r.error }
          const file = path.basename(r.path)
          fs.copyFileSync(path.join(root, r.path), path.join(out, file), fs.constants.COPYFILE_EXCL)
          const c = channels[r.channel]
          return {
            channel: r.channel,
            file,
            bytes: r.bytes,
            sha256: r.sha256,
            ads: r.ads,
            kind: r.kind,
            opsRev: r.opsRev,
            warnings: r.warnings,
            next: c.route,
            url: c.url,
          }
        })
        fs.writeFileSync(
          path.join(out, 'manifest.json'),
          JSON.stringify(
            { id: p.cfg.id, name: p.cfg.name, version: p.cfg.version, uploaded: false, items },
            null,
            2,
          ) + '\n',
        )
        result.output = out
      }
      if (!result.ok) process.exitCode = 2
      return result
    }
    if (cmd === 'history') return history(db).filter((r) => p.targets.includes(r.channel))
    if (cmd === 'reconcile') {
      single(x)
      return reconcile(db, x, y, z)
    }
    if (cmd === 'ops') {
      if (x === 'show') return p.targets.map((c) => ({ channel: c, ...effective(db, c) }))
      if (x === 'calendar')
        return p.targets.flatMap((c) =>
          calendar(db, c, true).map((e) => ({
            ...e,
            starts: new Date(e.starts).toISOString(),
            ends: new Date(e.ends).toISOString(),
          })),
        )
      if (x === 'history')
        return db
          .prepare('SELECT * FROM changes ORDER BY rev DESC')
          .all()
          .filter((r) => p.targets.includes(r.channel))
          .map(({ body, ...r }) => ({ ...r, ...JSON.parse(body) }))
      if (x === 'undo' || (to && ['set', 'schedule'].includes(x))) {
        const { multiOps } = await import('../lib/bulk.mjs')
        return multiOps(p, db, x, y, opts)
      }
      assert(!to, '不能同时传单渠道和 --to')
      single(y)
      if (x === 'schedule') return schedule(db, y, opts)
      if (x === 'cancel') {
        assert(
          /^\d+$/.test(z) &&
            db.prepare('UPDATE campaigns SET disabled=1 WHERE channel=? AND id=? AND disabled=0').run(y, +z)
              .changes,
          '活动不存在或已取消',
        )
        return { channel: y, cancelled: +z }
      }
      if (x === 'rollback') {
        assert(/^\d+$/.test(z), '指定历史修订号')
        return operate(db, y, {}, +z, p.cfg)
      }
      const patch = {}
      if (opts.announcement !== undefined) patch.announcement = opts.announcement
      if (opts.multiplier !== undefined) patch.multiplier = +opts.multiplier
      if (opts.ads !== undefined) {
        assert(['on', 'off'].includes(opts.ads), '广告开关用 on/off')
        patch.ads = opts.ads === 'on'
      }
      assert(x === 'set' && Object.keys(patch).length, '请指定运营字段')
      const saved = operate(db, y, patch, undefined, p.cfg)
      if (saved.ads) {
        const report = diagnose(p, db, y)
        saved.monetization = report.monetization
        saved.release = report.release
        saved.effect =
          '仅保存了本地配置。请用 doctor --to ' +
          y +
          (y === 'taptap' ? ' --online' : '') +
          ' 核验接入和上传条件。'
      }
      return saved
    }
    if (cmd === 'native' || cmd === 'sync') {
      single(x)
      if (cmd === 'sync')
        assert(
          (x === 'taptap' && y === 'stats') ||
            (x === 'wechat' && y === 'ads') ||
            (x === 'toutiao' && ['stats', 'ads'].includes(y)),
          '可同步 TapTap 设备、微信广告或抖音小游戏广告和行为指标',
        )
      const r = await native(p, x, y, {
        days: Number(opts.days || 7),
        end: opts.end,
        dry: opts['dry-run'],
      })
      if (cmd === 'native') return r
      if (x === 'taptap') {
        const rows = tapStats(r, Number(opts.days || 7), opts.end)
        if (r.warning) throw Error('TapTap 返回指标警告，请先查看 native taptap stats，未写入日报')
        return rows.length
          ? {
              ...ingest(db, p, rows, true),
              metric: 'mini_device',
              note: '按日活跃及新增设备，全版本。此来源不含激励视频结算。',
            }
          : { rows: 0, warning: '平台未返回明细' }
      }
      return r.length ? ingest(db, p, r, true) : { rows: 0, warning: '平台没有返回明细，未修改数据' }
    }
    if (cmd === 'import') {
      assert(x, '需要 JSON 文件')
      return ingest(db, p, json(path.resolve(root, x)), !opts.replace)
    }
    if (cmd === 'report' || cmd === 'money') {
      if (opts.html) {
        const dest = path.resolve(root, opts.html)
        assert(/\.html$/i.test(dest), '导出文件请用 .html 后缀')
        fs.writeFileSync(dest, page(payload(p, db, stats)), { flag: 'wx', mode: 0o600 })
        return { file: dest, source: stats.source }
      }
      const data = report(db, p, stats)
      return cmd === 'money'
        ? {
            source: data.source,
            start: data.start,
            end: data.end,
            unit: 'CNY 分，eCPM 为元，回收比为 %',
            total: data.totals,
            channels: insights(data),
          }
        : data
    }
    if (['serve', 'demo', 'collect', 'depot'].includes(cmd)) {
      const port = Number(opts.port ?? ({ collect: 4631, depot: 4632 }[cmd] || 4630))
      assert(Number.isInteger(port) && port >= 0 && port < 65536, '端口号无效')
      if (cmd === 'demo') {
        seed(db, p)
        const run = await batch(p, db, 'publish', { sandbox: true })
        if (!run.ok) throw new Error('演练构建有失败项，请运行 build 查看详情')
        stats.source = 'demo'
      }
      const result =
        cmd === 'serve' || cmd === 'demo'
          ? await serve(p, db, stats, port)
          : { url: await start(cmd === 'collect' ? player(p, db, 'live') : depot(p), port) }
      keep = true
      return result
    }
    throw Error('未知命令，使用 lightfold --help 查看')
  } finally {
    if (!keep) db.close()
  }
}
try {
  print(await main())
} catch (e) {
  process.exitCode = 1
  print({ ok: false, error: e.message })
}
