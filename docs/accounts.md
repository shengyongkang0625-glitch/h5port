# Lightfold · 只读账号与数据核验

适用于已在经营的游戏。先了解哪些项目能查询、哪个游戏的报表有缺口，再决定是否把数据记入本地正式账本。下面的账号查询命令不注册、不登录、不签发凭据、不上传、不送审、不改动在线设置。

微信接入详见 [微信经营大盘](wechat.md)。访问与留存、广告报表可分开核验。本机签发属于独立的可选操作。

## 连接一款或多款游戏

准备 Node.js 22.13+ 和 Lightfold CLI。需要抖音官方 dymg 时请使用 Node.js 24。用自己的项目目录替换 `./games`，可以传多份工程或工程的上级目录。每个工程有 `h5port.json`，游戏 ID 各不相同。没有工程时，可以用 `lightfold init ./my-game` 在本机先建立示例工程，按真实游戏改好 id 和 name。仅查报表用不到游戏源码或上传密钥。

~~~sh
lightfold hub accounts ./games --to wechat,toutiao,bilibili
lightfold hub accounts ./games --to wechat,toutiao,bilibili --out "$HOME/lightfold-reports.json"
~~~

默认离线检查，包含上一次缓存的时间和状态。第二条命令只在本机新建清单，拒绝覆盖。选项里只保留工程已启用的渠道。模板可以包含项目已绑定的应用编号，令牌始终留空。

1. 用本机编辑器填写模板。保留自动生成的 game 和 channel。微信、抖音小游戏填各自的 appId。B 站填字符串形式的 toyId。抖音小站另用 douyin，对应项目内的 taskId。
2. 使用报表令牌时，token 来自已有授权。expiresAt 可留空，或用带时区的时间，如 `2027-01-01T12:30:00+08:00`。时间由操作者声明。过期直接阻断，24 小时内到期会提示。只在文件里替换，后续核验重新读取。清单文件发生变化时，之前的微信、抖音小游戏和 Toy 读数需要重新核验才能预览合入。不同应用不能复用同一令牌。更新文件建议采用同目录原子替换。
3. 文件放在所有工程外，Unix 下要求本人所有、权限 600、无链接。不要提交到版本库，不要粘贴在命令行、聊天、截图、工单或日志。Windows 需自行确保文件只对本人开放。模板只参与报表读取和导出核对，不修改工程，不会成为打包、上传或送审的目标。
4. 在同一终端指定文件并运行。三家可以只选一家。工作台从同一环境启动，点「渠道连接」即可查看核验依据。

~~~sh
export H5PORT_REPORT_KEYS="$HOME/lightfold-reports.json"
lightfold hub accounts ./games --to wechat,toutiao,bilibili --pull --days 7 --json
lightfold hub ./games --source live
~~~

选择了 `--pull` 才会主动查平台，必须显式给 `--to`。默认查询截至北京时间昨日的 7 个完整日，可以传 `--end YYYY-MM-DD` 和 1 至 90 天。查询结果和审计记录保存在项目本机库，不改正式日报。已有 `H5PORT_REPORT_KEYS` 配置仍可按 channel 和 appId 配对。单款微信的旧环境变量 H5PORT_WX_APP_ID 和 H5PORT_WX_TOKEN 在未指定清单时有效，可另设 H5PORT_WX_EXPIRES_AT。

## 各渠道实际查什么

|渠道|需要已有的权限|目标的核验依据|可读的数据与限制|
|---|---|---|---|
|微信小游戏 wechat|该应用服务端调用凭据，另需对应接口权限|广告位清单逐项核对 appid。外部令牌单独读取日趋势和留存时仅证明可读。发现错绑就隔离整批|reportTool 留空只查曝光和收入，wxstats 查访问与留存，wxgame 分别查两组。广告权限不足时可单独看访问数据|
|抖音小游戏 toutiao · openapi|流量主接口的 access-token|用指定的 mp_id 请求，逐层核对回显的标识。成功只记报表可读|合计展示和分成后收入。不能单靠该响应证明当前开发者账号拥有游戏|
|抖音小游戏 toutiao · dymg|官方工具已有会话、游戏与报表权限|核对登录状态和授权游戏列表，匹配目标 AppID|广告报表、打开次数和活跃用户。两个接口独立核验|
|B 站 bilibili|官方 toy 已在 PATH，已登录且能访问目标作品|whoami、分页 mylist、按 toyId 读 stats，最后复核相同账号|逐日 PV、UV。PV 不等于开局，UV 不跨天相加推算去重人数。公开广场与账号数据分列|
|TapTap taptap|项目填写 devId、appId，taptap-cli 已授权|广告服务回显应用标识|版本、广告条件、设备、留存、转化、时长、商店、收藏、启动按钮及三类活动。读到广告条件无法证明已经产生广告收入|
|抖音小站 douyin、233 乐园 leyuan|各自的任务或作品编号及已有官方授权|分别查询任务状态、首批作品中匹配的 H5 版本|不由此推断用户行为或收入。其他渠道继续使用人工回执和报表|

[微信广告数据接口](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/ad/ad-data-interface.html) 的广告位清单示例包含 appid。字段缺失时 Lightfold 宁可保留待核状态。[抖音流量主广告接口](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/server/advertising-monetization-data/traffic-master-advertising-data) 的成功示例未提供归属证明。[B 站 Toy 官方工具](https://github.com/bilibili/toy) 的登录态由官方工具管理，macOS 下账号查询禁止子进程写文件，其他系统可能由工具自行清理失效会话。

### 抖音官方账号模式

网页扫码登录、应用管理权限和数据 CLI 授权分别核验。[身份获取说明](https://developer.open-douyin.com/docs/resource/zh-CN/developer/join/user-identity)列出了入驻和协作方式。[官方数据 CLI](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/operation1/user-ops/game-management/aipluginpackageforaifullchaincollaboration) 按已有的游戏权限查询。请先阅读[平台使用须知](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/operation1/agreement-and-norms/ai-service/ai-service)，仅开通当前用途需要的游戏列表、用户行为和广告收入查询。首次授权由账号持有人在官方工具中完成。Lightfold 不会从浏览器提取登录信息，也不会自行启动授权或更新凭据。

使用 Node.js 24。下面的命令将工具单独安装在本机，已有固定版本时只需指定路径和版本。

~~~sh
npm install --prefix "$HOME/lightfold-tools" --ignore-scripts @douyin-minigame/cli@0.10.0
export H5PORT_DYMG_CLI="$HOME/lightfold-tools/node_modules/@douyin-minigame/cli/dist/cli.js"
export H5PORT_DYMG_VERSION=0.10.0
~~~

**查看及更新登录。** 运行 `lightfold hub dy-auth status` 检查 dymg 会话。如未登录或过期，执行 `lightfold hub dy-auth login`，在抖音页面核对游戏列表、用户行为和广告收入的查询范围，再运行 `lightfold hub dy-auth resume`。发起和完成授权会由官方客户端维护本机登录态，Lightfold 不返回授权链接、验证码或令牌。已登录时不会重新发起。普通报表核验不发起登录，不自动刷新授权。取消后停止，需要时再显式发起。

**无需工程。** 同一终端用以下命令查最近 14 个完整日。只有一个授权游戏时自动选中。多款时终端显示名称和代号，先选一款，再将代号放在 `dy-local` 后重跑，并换用新的文件名。每次都重新核对授权列表，不接受任意 AppID，统计窗口须落在截至北京时间昨天的 89 天内。没有游戏时不会生成占位项目，临时查询工程与工作缓存会在结束时清理。

~~~sh
lightfold hub dy-local --pull --days 14 --html ./抖音经营.html
~~~

**已有 Lightfold 工程。** 将 `channels.toutiao.reportTool` 设为 `dymg`，`appId` 填写绑定的小游戏编号。也可使用外部清单指定工具和编号，两处配置需一致，清单中的 token 留空。以下方式对比本机账本，保留工程内的核验缓存。若只有广告 OpenAPI 授权，可将工具设为 `openapi`，此时仅预览广告，归属仍需独立核对。

~~~sh
lightfold hub accounts ./games --to toutiao --pull --days 14 --html ./抖音对账.html
~~~

快照仅包含所选平台的本批查询，支持在原查询窗口内缩小日期范围和按游戏查看。日活不跨天相加当作去重人数。打开次数取 openTime。收入按日从分成后税前元换成分，汇总行不重复计入，展示为零时不算 eCPM。默认未限定宿主。缺报显示「—」，与平台明确返回的零分开。若一项报表权限不足，另一项仍可独立显示。返回的应用不符时两项全部拦截。未登录、未发布、未获权限和数据不完整会返回退出码 2，HTML 仍可核对原因。请妥善保管本机活动数据，按用途及时清理文件。

固定版本与包摘要，拒绝执行工程提供的未知版本。独立子进程只允许指定的账号状态、授权游戏列表与报表请求，禁止令牌刷新、遥测和重定向。未绑定游戏的 `hub accounts` 仅检查会话，可用 `hub dy-local --pull` 查询可访问游戏。

## 怎样判断通过

- `evidence` 为 current 表示本次核验，cached 表示历史记录，none 表示未取得本次数据。离线命令的退出码只说明检查已运行。联网命令未达到完整核验时返回 2，仍可读逐项结果。
- `summary.verifiedTargets` 只统计本次有目标证据的组合。`summary.complete` 进一步要求数据无缺项、同口径比较无冲突。`account.targetVerified` 和 `account.verified` 分别对应这两层。授权列表匹配、广告位归属或作品归属都不等于有上传、改配置或提现权限。
- `account.checks` 列出应报、实际有值、明确零值天数和缺失日期。留存按截至日分别扣除尚未成熟的 1、3、7 天。缺口按指标和日期计数，一天缺两个字段计两项。缺失原因仍需查平台。
- `account.ledger` 按游戏、渠道、完整日比较相同指标。diffs 中 delta 为平台减账本，revenueFen 以人民币分计。split 表示只有分版本值，不与全版本值强行相加比较。unrecorded 表示缺少可比的正式账目。查询不会覆盖本地记录。
- `hub refresh` 适合查看逐日原始规范化值，`hub accounts --pull` 用于严格核验。失败或空报的旧值只供工作台回看。超过 24 小时的缓存或缺失授权不能用于预览合入。微信、抖音小游戏和 Toy 有缺报时需先选择完整范围重查。

## 只有官方导出时

可在本机核对 JSON 导出。令牌不必填写，项目或清单需有目标绑定。每份原件放入一行，带 game、channel、source、start、end、response。微信和抖音小游戏还需 appId。微信与抖音 OpenAPI 的 response 是完整分页数组，B 站是单份 stats 对象。dymg 把 raw_response.json 放在 response，同时提供 summary.json 的内容作为 summary。下面使用虚构的标识和数据。

~~~json
[{"game":"my-game","channel":"bilibili","source":"preview","start":"2026-12-01","end":"2026-12-01","response":{"id":"789","items":[{"date":"2026-12-01","pv":6,"uv":3}]}}]
~~~

~~~sh
lightfold hub intake ./games --source preview --file ./exports.json --json
~~~

命令默认只预览。文件中的来源必须与指定分区相符。coverage 会标明 local-file 和缺失日期。缺日、重复、错绑和金额异常都要先处理。文件可以核对结构和数值，无法独立证明文件来源或当前账号权限。只有明确决定合入时才使用单独的本地写入参数，见[工作台手册](hub.md)。
