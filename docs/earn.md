# 自动接入局内广告

先安装随包 CLI，在当前目录运行以下命令。第一条要求输入原始网页文件、网页游戏目录或 ZIP。不要输入小游戏宿主工程。需要 Node 22.13+、本机 Chrome。CLI 已包含 playwright-core。本机模拟器阻断外连。只运行可信的网页。

~~~sh
lightfold convert game --source ./dist --orientation portrait
cd game
lightfold earn scan
lightfold earn auto --record --apply
~~~

scan 按每个所选小游戏分别运行。选双端时逐项看 `items` 中的 `channel` 和 `view.screenshot`（相对执行命令的位置），顶层 `view` 仅保留首端视图兼容旧脚本。`view.shot` 仍相对工程目录。scan 返回本机渲染的截图、可见文字、按钮坐标与候选权益。默认竖屏 390×844，横屏 844×390。可传 --screen 375x812。只看画面与选项即可，不需要读原网页代码或写奖励规则。优先从界面确认角色、价格和道具意义。在菜单可用 `--before start` 识别开始按钮，或 `--before "商店"` 指定一个画面上独有的按钮文字。支持常见英文开始文案和部分整屏点击提示。没有唯一匹配时，根据截图指定坐标。将进入游戏的操作加到 --before 后重新扫描，验证时带上相同参数。--startup 设首屏等待毫秒数。

~~~sh
lightfold earn scan --before start
lightfold earn revive --before start --timeout 120000 --record
lightfold earn auto --before "商店" --spend
lightfold earn scan --before "195,430@750" --json
lightfold earn life --before "195,430@750" --amount 1 --apply --record --json
~~~

- auto 从已加载的游戏寻找可读取的整数计数、存活条件和可调用的刷新方法。多个可能权益时明确选择 coins 金币、life 额外生命、item 道具或步数、revive 原局复活，仍有多项用 --pick 编号。部分游戏金币只参与积分，不一定能花。得分、价格、计时器、支付接口和不能确认的字段不自动接入。找不到时保留原项目。
- 传 --amount 正整数指定数量。默认单个道具或生命。金币取可见小额价格或默认 10。--anchor 可以使用 top-left、top-right、bottom-left、bottom-right。
- --before 和 --after 分别描述点击激励之前和领取之后的操作。用加号分开。点按如 "195,300@700+82,452"，拖动如 "180,520~260,520@350"。@ 后是动作完毕等待的毫秒数。使用屏幕坐标。
- --spend 要求后续操作后同一字段比发放后小。能匹配原界面的提示等道具按钮或者明确价格时可省略 --after。普通计数需要原游戏的扣减表达式在发放后确实执行，且与实测余额相符。按已用次数限制的道具需要原可用次数耗尽后仍有新内容，按原顺序扩容。扣减不能单独证明购得了正确物品，请检查截图和原游戏存档。未加 --spend 的普通测试验证字段发放。revive 必须先进入游戏，自动等到原局死亡才可领取。每个分支单独开局，--timeout 可将等待上限设到 120000 毫秒。若游戏进入死亡后画面无法恢复，需继续适配。
- 选择权益后，分别在微信和抖音本机模拟器真实点按奖励入口。只运行测试副本，不调用真实广告。每端走跳过、异常、模拟完播，完播通知重复送达两次，必须只发一次。proofs 是各端完播后的游戏字段证据。validation.items 包括每种结果、截图与记录。--record 只记入 preview。文件存于自动生成的 earn 子目录，含规则和回放动作。
- --apply 仅在项目的全部小游戏渠道验证通过后绑定到本地 h5port.json。一个项目一次只绑定一种奖励。不会修改原始输入、开启广告或更新旧包。重新导出用 lightfold convert --out new-output --to wechat,toutiao。改动游戏后用 incentives clear 移除旧绑定再重新识别。只想试不带 --apply 即可。真实发布前应核对权益、授权、广告位、运营开关及真机。每次启动最多成功发放一次，适合低价值本地权益。真实有价资产使用服务端核验。

## 三种可以只按界面操作的情形

- 游戏有提示次数时，先用 `lightfold earn auto --spend`。能匹配到原来的提示按钮时，CLI 会在模拟完播后点一次。若按钮还会关闭上一条提示，按画面用 `--after` 补足操作。
- 商店按钮叫 GARAGE 时可用 `lightfold earn auto --before GARAGE --spend`。示例中 CLI 从 UNLOCK 300 等可见价格取最低一档，模拟点击后得到 0 → 300 → 0，再看截图确认选择状态。以实际画面文字为准。自动选择限小额整数，不推断实际支付金额或道具价值。按钮文字识别取自可访问的布局与 Canvas 绘字，无法理解所有纹理和图标。
- 有生命且归零后结束的游戏试 `lightfold earn revive --before start --timeout 120000`。没有可识别状态时会停下，不会强行重启。多人、联网或需要服务端恢复的游戏应使用游戏自己的权益接口。

终端默认显示截图路径，使用 `--json` 可读取原始证据。建议先试跑，结果符合预期后加 `--apply`。测试成功只覆盖本次路线与构建。注意测试副本的入口可能挡住原有操作区，检查不同屏宽。若游戏的原道具还带使用次数、成就或关卡评价等副作用，需要另行核对。内存数值增加不保证存档写入，也不保证新局保留。

## 本地发行和报表

~~~sh
lightfold listing init
lightfold build --to wechat,toutiao --json
lightfold publish --sandbox --to wechat,toutiao --json
lightfold publish --to wechat,toutiao --json
lightfold report --source preview --html preview.html
~~~

sandbox 为本机隔离收包。最后一条 publish 只看发布计划，缺平台身份时阻断是预期结果。尚未验证真机、过审或广告结算。
