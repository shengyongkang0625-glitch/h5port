# 从生成游戏到下一版

Lightfold 的 AI 入口向编程助手提供项目约定和验收工具。它不会调用外部模型。给助手一句玩法需求，并请它阅读 `lightfold ai`。需要持久保存时，执行 `lightfold ai --out .agents/skills/lightfold`。旧版助手可直接阅读项目内的 AGENTS.md。开发者自己接入时也适用。命令行用法可查 `create --help` 及 `ship --help`。

## 第一次开发

全局安装 tgz 或在独立工具目录执行 `npm init -y` 和 `npm install /绝对路径/lightfold-0.23.0-rc.2.tgz`，使用该目录下的 node_modules/.bin/lightfold。首次安装 npm 依赖需要网络或完整缓存。运行时需要 Node 22.13+ 和桌面 Chrome。

~~~sh
lightfold create star-boat --engine phaser --name 星船
cd star-boat
~~~

项目带有本地引擎、完整许可证、同一份 SDK、类型提示和一个用于检查环境的 Canvas 小样。选择其他引擎时由助手按提示在 web/game.js 中真正使用引擎。当前模板为单页竖屏触摸画布，建议逻辑尺寸 390×844。PixiJS 可选 Worker 已在内置引擎上关闭。Phaser 使用 Canvas 入口，Three.js 通过 window.THREE 访问。复杂材质、网络和平台专属 API 需另行适配。

设计时明确玩家何时能领、领多少、能用在哪里。将奖励字段、适用条件、可保存的普通游戏状态以及按钮布局交给统一 SDK。任何线上付费、可兑换资产及跨设备账户需要可信服务端。SDK 的本地存档可被玩家修改。白名单只保存声明字段，未保存的局内进度不能跨版恢复。

~~~js
const hp = window.H5Port.connect({
  state: { coins: 0, earned: 0, ended: false, level: 0 },
  persist: ['coins', 'level'],
  rewards: {
    double: { intent: 'double', field: 'coins', amount: s => s.earned,
              when: s => s.ended && s.earned > 0 }
  }
})
~~~

由游戏计算基础产出，显示 hp.ops.announcement 和倍率，开局及结算调用 hp.start 和 hp.finish。控件表用已有绘制参数，选择 SDK 或引擎之一分派事件。激励入口只在 hp.can('double') 时显示，点击 await hp.claim('double') 后立即重绘，SDK 已完成资源入账。播放期间暂停。升级仍由游戏自行扣币并 hp.save。只支持每局每个点位发放一次。未完成、错误、状态变化、过期或存储失败时不应给奖。

## 路线由创作助手编写

真实玩家的操作进入同一个游戏控件。验收不调用领奖 API，不改测试状态。读出控件中心并发送触屏事件。flow.json 不用写坐标。每次选一处关键激励。

~~~json
{
  "before": ["start", {"id":"dock","wait":250}],
  "offer": "double",
  "after": ["upgrade"],
  "spend": 3,
  "effect": {"field":"level","delta":1},
  "finish": [],
  "returning": {"before":["next","dock"]}
}
~~~

这是操作语义示意。before 必须通过真实开局到达目标状态，finish 是从此处不看广告走到结算的动作。after 是完播后消费或继续玩的操作，spend 是奖励字段净消耗，effect 是独立游戏数值变化。若流程有随机时序，应选稳定可重复的短段，允许在步骤间等待。适合无激励的游戏仅写 before 与 finish，能独立交付。只有助手或开发者需要维护这些断言。程序能检查声明的证据，无法评价玩家愿不愿意看广告。

## 两次交付

~~~sh
lightfold ship
lightfold ship --version 1.1.0 --announcement 周末双倍 --multiplier 2 --official
~~~

一份游戏得到 TapTap、B 站 Toy、233 乐园、4399、微信小游戏、抖音小游戏 6 份本地无广告 ZIP。沙盒回执只来自本地接收器。广告测试副本另行构建，拦截外网，用本机桩模拟平台回调。B 站只验无广告。4399 回调适配把非成功结尾归入错误，不能单独证实主动跳过。五个渠道各测完播两次回调只发一次、跳过与失败不发。报告包含真实游戏资源的消费和玩法效果。首次 21 条，后续同时验新装和回流 42 条。没有激励时为 6 条和 12 条。

- 保留 releases/上一版/report.json 及项目 .h5port 本地数据。缺失前版记录则只能验证新装。回流检查将上一版各渠道无广告结算后真正写入的 SDK 白名单存档带给下版的隔离浏览器，核对字段恢复和后续游玩。使用同一 ID 和字段类型。returning 可覆盖默认 before、after、spend、effect、finish。
- 已成功交付的版本不能覆盖。改玩法后增加版本。只改发行资料可运行 `lightfold listing check`，不必重新发版。按游戏填写 listing.json 的共享描述、玩法和素材路径。主体、授权、隐私、适龄、审核版本要由权利人确认。不要用生成内容代替证明。
- 运营公告和倍率批量写入本地。静态包下次构建才生效。失败时保持此前版本及运营配置，排错报告位于 .h5port。成功报告中 ops.undo 可撤销本地批次，旧包仍保留原配置。使用 `lightfold income-proof --source preview` 检查模拟广告链，preview.html 查看本地事件，来源 preview 与 live 分开。

## 官方预检与上线差距

--official 只追加可用检查。报告中本地成功与各项预检状态独立。TapTap 无绑定时仅 dry-run 归档检查，需要本机 CLI。微信使用 miniprogram-ci 可用的离线编译器，抖音当前只核对项目结构及 SDK 入口。B 站有 toy 时核对工具，若安装了官方 toy_doctor.py，可把其可信绝对路径放在 H5PORT_TOY_DOCTOR 环境变量，改用 Python 3 静态包检查。233 可用本机 .233-agent/233 或 H5PORT_233_CHECK 指向可信官方检查脚本，只执行 bundle-check。4399 需人工交接。两个环境变量只用于预检。任何检查都不能替代账号、真机、审核或广告权限。

获得渠道授权后仍需核对实际广告位和平台配置。`lightfold doctor` 查看缺件，`lightfold access --to wechat,toutiao` 查看接入条件。ship 保持交付包激励关闭，不替你打开平台设置。已配置真实广告的工程请用分渠道 build 和 check 流程，按发布前检查重新测试实际包，详见 [奖励接口](rewards.md)、[真机检查](field.md) 和 [结算核对](clearing.md)。未获得线上授权前不要上传或切换广告。模拟数据不用于估算真实收益。
