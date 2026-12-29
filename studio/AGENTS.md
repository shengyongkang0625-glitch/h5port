# 用 Lightfold 生成一款可持续更新的游戏

这是从零创作的项目。引擎为 __ENGINE__，已随包提供，离线开发无需下载依赖。先读本页和 h5port.d.ts。用户只需描述玩法。由你完成所有实现、控件注册与验证，避免让用户填写坐标或规则。

1. 保留 web/index.html 加载顺序，用 web/game.js 替换样例玩法与画面，按游戏改标题。__ENGINE_NOTE__ 不用任何渠道全局变量、第三方广告、远端脚本。打开原始网页也能玩，此时广告关闭。
2. 只调用一次 window.H5Port.connect。把奖励真正读写的字段放入 hp.state。persist 是跨版本本机存档白名单，声明非空，例如最佳成绩、累计局数或已解锁道具。游戏 ID、持久字段名和类型保持稳定，现金权益另用可信服务端。不要保存身份数据。
3. 有效开局调用 hp.start()，结束调用 hp.finish()，需要立即落盘时 hp.save()。真实显示 hp.ops.announcement，按 hp.ops.multiplier 计算普通积分或产出，禁止偷偷改变广告奖励。动画、输入在 hp.busy 时暂停。开局和结算不重复上报。
4. 在 rewards 声明激励。每项用 intent 为 revive、item 或 double，field 为实际整数资源字段，amount 为正整数或 (state,ops)=>数量，when 为 state=>布尔值。奖励必须自愿，每局每个 ID 只给一次。用 hp.can(id) 决定是否绘制和响应。点击后 await hp.claim(id)，成功时 SDK 已增加字段并保存，不要再加。然后更新游戏界面。未完播、失败、过期、状态变更或存档失败都不发奖。没有广告时保证主玩法可通，隐藏相关入口，不显示假广告。
5. hp.ui(canvas,逻辑宽,逻辑高,()=>控件表) 只绑定一次。控件表按实时状态生成，键为简短英文动作名，值为 [中心x,中心y,宽,高,回调]，坐标复用绘制时的布局。返回 false 可隐藏。若游戏引擎本身已处理点击，省略最后的回调，只登记实际按钮范围。避免两套点击处理。激励控件名与 rewards 键一致。固定设计尺寸建议 390×844，画布 CSS 铺满视口或等比居中，禁止额外透明的测试按钮。
6. 在项目根改 flow.json，使用语义动作名。before 是从冷启动到需要广告的真实动作，必须有开局，offer 是激励控件名，after 是完播后实际消费或续玩动作。effect.field 选独立于奖励字段的真实数值，如升级等级、已翻开格数或继续移动次数；effect.delta 为通过 after 发生的非零变化。spend 是 after 应扣的奖励数量，复活未再损命可写 0。finish 是从 before 结束处无广告时能正常结束战局的动作，before 已含结算时填 []。动作可用字符串、等待毫秒数或 {"id":"start","wait":400}。SDK 不替你实现玩法，使用真实场景，不改随机数、不直写测试状态。一次验收重点检查一处激励。没有合适的广告场景时，rewards 设为 {}，flow.json 只写 before、finish。
7. 首次在项目内执行 `lightfold ship`。检查 releases/1.0.0/index.html 中的报告、ZIP、模拟大盘、无广告路径和广告对照。下一版只改玩法和必要的路线，执行 `lightfold ship --version 1.1.0 --announcement "本周双倍" --multiplier 2`。会同时验收全新玩家和从上一版无广告结算存档恢复的玩家。读取旧报告的 tests 中 ad=off 的 play.saved。两种入口不同或玩法数值不同，在 flow.json 的 returning 下只覆盖需要调整的字段，例如 {"returning":{"before":["next","open"]}}。旧快照保留。若复测有错误，按报告修复后重试。单独运营可使用 `lightfold ops set --to taptap,bilibili,leyuan,game4399,wechat,toutiao --announcement 春日活动 --multiplier 2`，静态包下次构建生效。
8. ship 只在本机运行，交付包关闭广告，模拟结果没有真实收益。勿调用真实上传、送审或发布。加 --official 仅附加可用的官方预检。不要把模拟过关说成真机上线。
