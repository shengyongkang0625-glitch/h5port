# 让广告奖励真正进入原游戏

适用于 convert 导入的原始网页游戏，当前目标为微信、抖音小游戏。需要 Chrome 和项目内 playwright-core。每次只配置一种明确、自愿、低价值的本地权益。原游戏文件保持原样，适配器在构建时为选中的已有字段增加读写接口，在画面内绘制带奖励文案的按钮。每次宿主启动最多成功一次，页面重载不会刷新领取资格。重新启动宿主会重新获得资格。

## 首次上手

进入 convert 创建的项目。先运行下面两条，检查启动截图、可点击节点、候选变量与方法。可查看自己原始网页包内的代码确认字段和条件。scan 是候选列表，不保证含义，压缩变量和复杂对象可能要自行确认。

~~~sh
lightfold play-mini --to wechat --json
lightfold incentives scan --json
~~~

把业务规则保存为项目里的 rule.json。例如游戏里有 wallet.coins，原生存档与刷新函数分别为 saveGame、renderHud。

~~~json
{"id":"coins","intent":"item","label":"25 金币","add":{"wallet.coins":25},"watch":["level"],"after":["renderHud","saveGame"],"anchor":"bottom-right"}
~~~

有死亡标记与剩余生命的游戏可使用复活规则。需检查游戏自己的循环、状态和遮罩，确保恢复的是同一局。如果不用调用其他函数可省略 after。

~~~json
{"id":"continue","intent":"revive","label":"原局复活","when":{"round.state":"over","round.life":0},"set":{"round.state":"playing","round.life":1},"watch":["round.score"]}
~~~

- 当字段在同一作用域声明时支持顶级脚本和闭包内的 let、var、对象路径。只允许标识符和点分路径，禁止表达式。intent 可选 item、revive、double，业务效果由 add 或 set 明确指定。add 使用正整数。when 全部严格相等才出现按钮。watch 只读并保留前后快照。anchor 支持 top-left、top-right、bottom-left、bottom-right。
- 读取 Creator 3.x 游戏时，可用 play-mini 输出的 components 查场景组件。将 component 填成唯一的组件名，例如 "component":"PlayerModel"，再按组件属性填写 "add":{"gold":20}。若同名组件超过一个或无法读到数值，入口不会出现。
- 以原生 JSON 存档为准的游戏可指定 "saveKey":"game-save" 和 "add":{"coins":25}。允许缺失的末级数值从 0 起计。写回后重载网页游戏副本，须在菜单领取，再实际选购证明游戏能使用。此模式不能用于复活或未存档的局次。不能用 after。
- after 只能填原作已有、可信、同步、无参数的刷新和存档函数。按顺序调用后重新读取字段。回调错误时会尝试恢复绑定值，回调自行执行的外部副作用无法保证回滚。切勿在这里做充值、远程扣款或不可逆发货。涉及有价资产请使用服务端独立核验，参阅 rewards.md。

## 让游戏消费奖励

在项目内新增 route.json。claim 是点按真实渲染的激励按钮，默认等 1500 毫秒，可用 duration 调至 10000。把进入游戏或走到商店的动作放在 claim 之前。金币发放后再点击原游戏的购买按钮，核对末帧余额和等级。下例中的坐标、金额和字段由自己的游戏决定。

~~~json
{"width":390,"height":844,"startup":1500,"steps":[{"tap":[190,420],"wait":900},{"claim":true,"wait":700},{"tap":[210,312],"wait":650}],"state":{"wallet.coins":0,"level":2}}
~~~

~~~sh
lightfold incentives bind rule.json
lightfold incentives test route.json --to wechat,toutiao --record --json
lightfold report --source preview --html preview.html
~~~

test 创建临时广告副本，分别运行跳过、异常、完播。跳过和异常只走到领完奖励回调，检查字段没被加值，完播还会执行后续游戏动作和末帧断言。核对 history 中的 before、after、expected，final 是后续操作结束后的状态。保存截图与广告回执，--record 只计入 preview。存档另可用 save 校验 JSON 字段。不要在普通 verify 里使用 claim 测试无广告位的项目，单独准备普通玩法路线。需要解除规则时执行 incentives clear。

bind 只写入本地 h5port.json，不会开启广告或修改既有导出。正式构建还需要平台身份、合规广告位、开启 ops ads、重新 convert --out 到新目录并验证。未启用时隐藏广告按钮。不要把测试回执视为真实平台完播证明。

## 回放与排错

- 先确认输入是本人有权使用的静态网页。scan 的 properties、stores 来自属性访问与常量键的静态观察，同名字段、压缩名与动态存档可能误判。绑定后要用 test 核对。状态只支持安全整数、布尔值和短文本，浮点计时器不宜放在 watch。字段无法读取、条件未满足、加法溢出或效果无变化时按钮不会出现。
- 随机游戏支持跟随触控。比如 `{"follow":"world.targets","untilState":{"round.state":"over"},"duration":32000}` 在模拟器读取网页 window 已公开的数组中第一个含有限 x、y 的元素，按首个画布的像素坐标换算后连续拖动。只读坐标，最多等 45 秒。命中与否查看 tracking。超时按失败处理。
- 完播会向同一回调连续发送两次本机关闭通知，检查 completionCallbacks 为 2、reward_grant 为 1、对应同一个 attempt 且入口关闭。sameBuild 检查三组测试使用相同的渠道构建。重复通知只覆盖同一尝试，跨进程和跨设备需要服务端去重。每条分支使用全新环境，存档仅在当前分支内验证。可用 expect 中相同的 canvasText 和 goneText 检查结算遮罩先出现再消失。
- 若要开启本机广告入口测试之外的运营配置，先核对目标和真实广告位。测试使用的 local-test 在非模拟宿主中禁用。只需预演时保持默认开关关闭即可。
