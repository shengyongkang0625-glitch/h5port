# Lightfold · 数据接入与经营大盘

已有工程可以直接运行。新项目用 Node.js 22.13 以上版本，抖音报表工具需要 Node.js 24。本机上报检查需 Chrome。只对自己信任的原包做检查。

~~~sh
npm install -g ./lightfold-0.23.0-rc.2.tgz --ignore-scripts
lightfold init ./game.zip
cd game-port
lightfold data tools
~~~

可以在工程外给每条业务命令加 `--root game-port`。渠道支持中文名。没有账号也能跑上报检查和演练，无需编辑配置。已绑定作品可直接跳到第 2 步。

## 1　先确认游戏能发哪些事件

~~~sh
lightfold data check
~~~

本机隔离运行 TapTap 网页和微信、抖音小游戏，通过临时接收端检查真实构建的 SDK 消息。不访问正式网关。看到启动只能说明建立了会话。在同一会话观察到开局和结束才会标记完整，放置类游戏可能没有这两个事件。仅打开首屏不会证明购买、发货或交易成功。B 站 Toy 不注入自有采集。用 `lightfold data --source preview --days 1` 查看今天的本机记录。正式报表与独立演练仍默认截止昨天。联网时查看 `queryCoverage` 中的尝试数、取得完整查询结果数与跳过渠道。单个已绑定渠道成功并不覆盖所有未绑定端。

如已有符合 Lightfold 协议的自有 HTTPS 网关，用自己的地址替换示例地址。没有网关时，仍然能单独读官方统计。

~~~sh
lightfold data endpoint https://metrics.example.com/port --to 微信,抖音,TapTap
lightfold check --verify
~~~

绑定只影响后续本机构建。更换已配地址显式加 `--replace`，清除用 `data endpoint off --to 微信,抖音,TapTap`。不要在地址中放密钥。网关需支持 `GET /config/{游戏ID}/{渠道}` 和 `POST /events`。接口、防滥用和权限见安装包内 docs/operations.md。绑定不会部署服务或自动把生产日志下载到电脑。自有事件可由已有采集系统按下文格式导入。正式接入前自行核对合规告知、域名许可和真机上报。

## 2　每天看一次完整日

~~~sh
lightfold connect --discover
lightfold connect --to TapTap --interactive
lightfold data --online --to TapTap --days 14 --html 今日经营.html
~~~

绑定只需公开 ID。已有绑定跳过前两条。省略 `--to` 时联网只查已绑定渠道。一次读取本期和等长上期，默认每期 7 天，截至北京时间昨天。在线每期最长 45 天，离线 183 天。可指定 `--end YYYY-MM-DD`。HTML 文件名须尚未使用，导出为可离线切换渠道和指标的静态页面。按键盘左右键或点“日明细”核对单日。

~~~sh
lightfold data --days 14
lightfold data --days 14 --strict --json
~~~

这两条仅看本机，保留官方查询时间。按上次取数的日期窗口复看最准确。超出缓存的日期保留缺报。批次、作品、凭据不符时不混合。新查询失败不冒用早先快照。平台观察值在本次核对时使用，随后撤销临时合并。不会覆盖已有实账，冲突时保留本机值并提示核对。

| 渠道 | Lightfold 复用的官方能力 | 数据边界 |
| --- | --- | --- |
| [TapTap](https://developer.taptap.cn/v3/cli/skills/taptap-dashboard-stats/) | taptap-cli 的 dashboard-stats get 及广告条件只读查询 | 设备、留存、商店、启动、时长、小游戏内购、投放和 REP。未见独立的游戏内激励广告分成日报命令 |
| [抖音小游戏](https://www.npmjs.com/package/@douyin-minigame/cli) | dymg 的 analytics behavior-query 与 revenue ad-income-query | 读取行为和分成后收入。已有授权时可查，命令不自动登录或续期。开发者工具登录与报表授权分开 |
| [B 站 Toy](https://github.com/bilibili/toy/blob/main/skills/toy/SKILL.md) | toy whoami、mylist、stats | 核对登录账号和作品后读取 PV、UV。次留晚两天，保留原值。没有用互动累计量充当日数据 |
| 微信小游戏 | [小游戏统计](https://developers.weixin.qq.com/minigame/dev/api-backend/data-analysis/api_analysis.getgameanalysisdata.html)和[流量主报表](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/ad/ad-data-interface.html) | 本轮核对的开发工具未见经营日报命令。需要对应作品的包外服务端报表凭据。接口可读但作品归属不足时不并入账本 |

用 `lightfold data tools` 检查这四个平台及其他六个渠道的工具。工具已安装不代表有权限。抖音可运行 `lightfold connect --setup --to 抖音` 准备固定版本 dymg 0.10.0，随后 `lightfold hub dy-auth status` 查授权状态。B 站需要将官方 toy 放到 PATH，Toy Doctor 仅检查包。在微信使用已有服务端授权，细节见安装包内 docs/accounts.md。不要给游戏源码、配置、聊天或命令行填入令牌。

抖音小站的 douyin-interact-bridge-cli 能查作品和投稿状态，[233 乐园](https://dev.233leyuan.com/)的 233 game/list 能查作品版本。[支付宝](https://open.alipay.com/tool) minidev 和[快游戏联盟](https://gamedoc.quickapp.cn/doc/game/) qg 有开发构建命令。[QQ](https://q.qq.com/wiki/tools/devtool/stable.html)开发者工具支持命令行，[快手](https://open.kuaishou.com/miniGameDocs/gameDev/start/devtool.html)有小游戏 IDE。本轮未确认这六个渠道可直接读取经营和分成日报的官方 CLI 命令。

## 3　没有账号也能演练对账

~~~sh
lightfold data sample --html 演练.html
~~~

第一条会在独立账本生成并导入两期样例。按终端末行复制补款命令。复核时可运行下面两条。演练按截止日期和每期天数隔离，跨日复看需沿用生成时的 `--end` 和 `--days`。

~~~sh
lightfold data --source sample --html 补款后.html
lightfold data
~~~

第一条仍是演练。最后一条只查正式数据。每个广告渠道各有一张模拟账单和一笔相差 4 元的模拟流水。再次导入同一补款不会重复入账。三种来源分别是正式账本与已核验渠道快照 live、本机试玩 preview、独立合成演练 sample。

## 4　导入自有事件、日报和到账流水

~~~sh
lightfold data import 自有数据.json --source live --html 核对.html
lightfold data import 收款.csv --source live
~~~

JSON 的 `game` 使用本机工程 ID，运行 `lightfold data --json` 可见 gameId。来源必须与命令一致。最少提供下表中的一个数组。用 `data sample --json` 可在 sample.file 查看完整演练文件，保留样例标记，不要把模拟数字填到实账。

| 数组 | 每一行的内容 |
| --- | --- |
| rows | day、channel、version，加 users、newDevices、visits 等。广告收入 revenueFen 为整数分，与计费展示 impressions 成对提供。未按版本拆分时用 unknown，同日不能混合全版本与分版本 |
| events | at 为带时区的 ISO 时间，channel、version、name、id、uid、sid 必填。id 为唯一事件标识，uid 和 sid 使用匿名标识。广告回调另需 attempt，同一请求按发生顺序排列。使用 Lightfold SDK 的事件名，如 session_start、game_start、game_finish、ad_request、ad_show、ad_reward 和 reward_grant |
| settlements | channel、type、id、day、currency、amountFen。币种 CNY，bill 需 start、end、feeFen，receipt 需 billId。文件以外的实际收款仍需银行凭证核对 |

另支持 docs/settle.md 规定的账单 CSV。重复记录跳过，已记数值冲突时整批撤销。导入金额均以整数分记录。广告日报与整张账单分列，差额按到账减应收计算。没有流水时，到账与少收保持未知。账单短索引用于在导出页定位同一张单，原始单号保留在本机。

## 怎样理解建议

- 平台按日活跃用日均值。跨日的设备日相加不代表独立用户。上期为零不算增幅，覆盖不足不推算整期。留存只看已成熟且有样本的日期，显示最近一个有值的群组。
- 日报广告 eCPM 使用整期收入元除以展示后乘 1000。没有计费展示时不计算。内购、REP 收益和商店投放曝光与激励收益各自独立，单位未明示的值保留原值。
- 低于 30 个活跃设备日或人日时优先提醒样本少。两期完整且广告收入下降至少 15% 才进行下降分析。结合展示和报价拆解，不能据此确认因果。模拟事件、客户端回调、银行到账分别核对。
- 退出码 0 表示所请求的命令成功，1 表示输入或执行错误，2 表示核验受阻或严格模式发现问题。正常读数不要求经营指标全部达标。即使账单对平，收入下滑也会让 `--strict` 提示关注。
