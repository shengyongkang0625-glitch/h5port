# Lightfold

[English](README.en.md) · [首次接入](docs/quick-start.md) · [渠道能力](#channels) · [广告与奖励](#ads) · [数据](#data) · [日常运营](#ops) · [全部命令](#commands)

**用一份 H5 游戏，在同一页对比 TapTap、微信小游戏、抖音小游戏和 B 站 Toy 的首屏。** Lightfold 在本机为各渠道打包，列出成功的包和还需解决的问题。首次接入无需平台账号或配置文件。

## 一行安装

**[0.23.0-rc.2 · 公开试用](https://github.com/shengyongkang0625-glitch/lightfold/releases/tag/v0.23.0-rc.2)**　推荐使用 Node.js 24（最低 22.13）和 npm。从 GitHub Releases 直接安装，无需 Git 或 GitHub 账号。

~~~sh
npm install -g --ignore-scripts --allow-remote=root https://github.com/shengyongkang0625-glitch/lightfold/releases/download/v0.23.0-rc.2/lightfold-0.23.0-rc.2.tgz
~~~

运行 `lightfold --version` 应显示 `0.23.0-rc.2`。[免全局安装与排错](docs/install.md) · [旧版升级](docs/install.md#upgrade) · [试用范围与许可](NOTICE.md)

<details>
<summary>先看样例报告或手动校验安装包</summary>

[下载试用 ZIP](https://github.com/shengyongkang0625-glitch/lightfold/releases/download/v0.23.0-rc.2/Lightfold-0.23.0-rc.2-trial.zip)，解压后打开 `preview/compare.html` 查看样例报告。要从本地安装，请在 `START-HERE.md` 所在目录[核对校验和](docs/install.md)，再执行 `npm install -g ./lightfold-0.23.0-rc.2.tgz --ignore-scripts`。

</details>

## 第一次看四端首屏

在游戏包所在目录运行，把路径换成你的 ZIP、独立 HTML 或含 `index.html` 的网页发布目录。HTML 依赖旁边的图片或脚本时请传整个目录。**`--verify` 会运行游戏，需要桌面 Chrome。** 只对可信游戏使用，去掉它可只打包。

~~~sh
lightfold init "./game.zip" --verify
~~~

打开终端给出的 **`compare.html`**，逐端查看首屏、下载生成的 ZIP、检查缺项。上例新建 `game-port/`，保留原包。此步骤不上传、提审或发布。

**手边没有游戏？** 用内置样例生成下图中的四张首屏。

~~~sh
lightfold init --example --verify
~~~

![内置 Canvas 样例在网页和小游戏模拟宿主的四端首屏实测，未上传](docs/assets/first-frames.png)

四张图分别来自对应 ZIP，使用本机 Chrome 和模拟宿主。样例不含广告或经营数据。**首屏能显示，仍要实测关键操作、真机与发行权限。**

**已有工程？** [升级](docs/install.md#upgrade)后把脚本中的命令名改为 `lightfold`，进入可信的原工程运行 `lightfold check --verify`，无需重新导入。为兼容旧工程，保留 `h5port.json`、`.h5port`、`window.H5Port` 和原存档键。

## 从哪里开始

| 你手上有 | 先运行 | 得到什么 |
| --- | --- | --- |
| 一份游戏包 | `lightfold init ./game.zip` | 工程、分渠道产物和对照页 |
| 已有 Lightfold 工程 | `lightfold publish --official` | 预检结果、目标作品与上传计划 |
| 接了 SDK 的游戏 | `lightfold ads audit --online` | 本版包与开发版回执是否对应、激励事件缺在哪一步 |
| 授权后的作品 | `lightfold data --online --html 经营.html` | 两期趋势、缺报、分成与对账问题 |
| 多个游戏目录 | `lightfold duty ./games --online` | 发行、运营、商业化各自的待办与依据 |

### 已经验证到哪一步

| 样本 | 实测结果 | 仍待验证 |
| --- | --- | --- |
| 3 款原始游戏，两份 HTML 和一份引擎 ZIP | 两轮独立试用均得到 12 份包和 12 张本机首屏。复测包含发球、拖动和交付订单 | 首屏和局部操作不能证明完整玩法或真机兼容 |
| 同一批未绑定的原包 | TapTap、微信离线编译、B 站静态检查合计通过 9 项。抖音因缺少对应 AppID 跳过 3 项 | 这批新建工程尚无已核实的发行权限 |
| 另一个已绑定的发行工程 | TapTap 官方预检、抖音 IDE 编译与启动通过。以往的开发版上传回执只适用于对应包 | 新构建未上传。报表授权和开发工具登录分别核对 |
| 第四份商店 H5 | 微信和抖音本机模拟中，余额从 120 变为 146，购买消耗 146，物品增加 1 件。TapTap 未通过 | 前三款均未识别出安全权益。真实广告完播、实际发奖、非零收入和到账都未验证 |

这些是有限样本的代理试用，使用已有 Chrome 与官方工具。用自己的游戏实测后再决定发行范围。

## 验证样例的点击操作

上面的样例命令将[单文件 Canvas 页面](starter/harbor.html)送入和普通游戏相同的流程，在 `harbor-port` 下生成结果。原页面可点击灯塔切换灯光，报告展示静态首屏。

在执行样例命令的同一目录运行下面两条命令，重放自带的测试路线。点击后画面文字应从 `TAP TO DIM` 变为 `TAP TO LIGHT`。其他游戏请按[各自的玩法](docs/play-mini.md)验证。

~~~sh
lightfold smoke --root harbor-port --to taptap,bilibili --journey tap.json --json
lightfold play-mini --root harbor-port --to wechat,toutiao --journey tap.json --json
~~~

## 查看报告与复查

上面的 `game.zip` 示例会生成 `game-port` 工程。首次导入时可加 `--out 新目录` 指定位置，已有目录不会被覆盖。

- 要看结果，打开终端打印的 `compare.html` 或 `compare.en.html`。与首个已渲染网页比较 16 × 16 色块，有至少 52 块平均 RGB 分量的绝对差之和大于 90 时提示复查。同尺寸截图还会对比局部像素，提示优先检查的区域。动画和加载时机也会触发提示。细小错位仍可能漏检。
- 要重试，进入工程运行 `lightfold check --verify`。每次输出到新的 `delivery` 子目录，已出包的渠道会保留。退出码 2 表示有缺项，需查看分渠道结果。
- 要反馈，只复制复核后的 `compatibility.txt` 和必要复现步骤。摘要按固定字段生成，不带项目名、截图、原始报错或账号信息。详细报告和源码请留在本地。[如何描述兼容性问题](docs/feedback.md)

### 第一次打开报告时看什么

| 看到的提示 | 怎么判断 |
| --- | --- |
| 4/4 有首屏，仍提示局部差异 | 先比主角、按钮和进度条。敌人、粒子和动画取样时机可能不同。用同尺寸触屏环境核对原作，再试操作 |
| 提示有外部资源 | 在 `compare.html` 旁的 `report.json` 看 `externalHosts`。这是静态线索，不能据此判断游戏发起了真实请求。注意不要对外发送完整报告 |
| 引擎游戏有画面，仍担心兼容性 | 逐端看 `report.json` 的 `items[].warnings`。例如 LayaAir 1.x 的小游戏适配只覆盖实验性 2D 子集，不能由首屏推断着色器、动态类或 3D 可用 |
| B 站「缺少 toy」 | 缺少 B 站 Toy 命令行工具或它不在 PATH 中。用 `lightfold data tools` 查看。只做本机出包和看首屏可以跳过 |

### 连接账号与官方预检

进入生成的工程目录，例如 `cd game-port`。只做本机出包可以跳过这一步。抖音报表工具需要 Node.js 24。

~~~sh
lightfold connect
lightfold data tools
lightfold connect --discover --to TapTap,抖音
lightfold connect --interactive
lightfold publish --official --to TapTap,抖音
lightfold history
~~~

- `connect --discover` 只查已登录账号可见的候选作品。核对作品后再交互绑定，无需手改 JSON。部分渠道需要自己提供公开应用 ID。
- 可用 `connect --setup` 准备微信 miniprogram-ci 和 B 站 Toy Doctor。抖音报表工具单独用 `connect --setup --to 抖音`。TapTap CLI 和抖音开发者工具需要独立安装并登录。详见[账号接入](docs/accounts.md)和[工具检查](docs/access.md)。
- 安装 Chrome 后，可信游戏可用 `lightfold check --verify` 复查首屏。加 `--ide` 运行抖音官方模拟器，例如 `lightfold publish --official --ide --to 抖音`。预检不会上传游戏。截图有画面还需检查点击、比例、遮挡、声音和存档。

<a id="channels"></a>
## 哪些平台能走到哪一步

`lightfold init ./game.zip` 默认尝试前四个渠道。`connect`、`publish --official`、`ads` 和单游戏经营大盘 `data --online` 也覆盖这四端。普通 H5 转小游戏目前只针对微信和抖音，能否转换取决于游戏使用的引擎、浏览器接口和资源。

Lightfold 共有 **14 个构建目标**。其中 8 个外部平台有上传调用路径，5 个需要人工交接，另有 1 个自有收包服务。下表列出 CLI 的实现范围。平台账号、真机表现、广告填充和到账都需要按作品验证。

| 渠道与标识 | 构建和检查 | 授权后的交付动作 | 可读取的平台数据 | 激励视频 |
| --- | --- | --- | --- | --- |
| TapTap `taptap` | H5 ZIP，官方 CLI 检查归档与入口 | 上传开发版 | 设备、留存、商店、内购、REP 和活动 | 可查服务和开关，激励分成日报需导入 |
| 微信小游戏 `wechat` | 小游戏工程，miniprogram-ci 禁网编译 | 用上传密钥传开发版 | 访问、留存、流量主曝光和收入 | 可核对广告位归属 |
| 抖音小游戏 `toutiao` | 小游戏工程，加 `--ide` 编译并检查启动 | 上传开发版，覆盖默认测试通道 | dymg 授权后查行为和广告分成 | 可查流量主资格和广告位 |
| B 站 Toy `bilibili` | H5 ZIP，Toy Doctor 静态检查 | 新建仅链接可见的预览，更新已有作品保留原可见性 | PV、UV、次留和关联视频 | 禁用 |
| 233 乐园 `leyuan` | H5 ZIP，官方 bundle-check | 人工确认兼容性和包摘要后仅上传资源 | 作品版本 | SDK 桥接 |
| 抖音小站 `douyin` | 竖屏 Canvas 推荐流工程，官方打包和单击自检 | 上传任务，投稿另办 | 任务状态 | 禁用 |
| 支付宝小游戏 `alipay` | 小游戏工程，仅查结构和工具路径 | minidev 上传开发版 | 未接入 | 禁用 |
| Poki `poki` | H5，官方 CLI 本地预演 | 上传版本，不激活 | 原生查询游戏次数和收益 | SDK 桥接，需核对合同 |
| 快手小游戏 `kuaishou` | 小游戏工程，本地检查 | 手动导入 IDE | 未接入 | SDK 桥接 |
| QQ 小游戏 `qq` | 小游戏工程，本地检查 | 手动导入 IDE | 未接入 | SDK 桥接 |
| 快游戏联盟 `quickgame` | 联盟工程，qg 构建调试 RPK | 手动签名、上传 | 未接入 | 按 OPPO、vivo、小米、荣耀选位 |
| 4399 H5 `game4399` | H5 ZIP，本地检查文件名与扩展名 | 手动提交 | 未接入 | SDK 桥接，需商务确认 |
| CrazyGames `crazygames` | H5 ZIP，本地检查 | 手动提交 | 未接入 | 仅 Full Launch 可启用 |
| 自有 H5 `web` | H5 ZIP，本地检查 | HTTP PUT 收包，不自动部署 | 可接自有事件网关 | 禁用 |

其他目标可在工程内用 `lightfold enable poki` 添加，再用 `lightfold build --to poki` 构建、`lightfold check --official --to poki` 查看可用的检查。额外小游戏渠道可能需要可移植 Canvas 入口或引擎导出的宿主工程。见[渠道条件](docs/channels.md)。

**如何读结果**　仅发现工具、通过本地包检查或模拟验奖，都不能证明作品已上传、通过审核或产生收入。查询还取决于平台授权和数据可用性。SDK 桥接只提供激励调用和回调，游戏仍需处理奖励到账。

<details>
<summary>已经有平台账号，怎么单独看报表或作品状态？</summary>

| 入口 | 能读取什么 |
| --- | --- |
| `lightfold hub accounts ./games` | 检查渠道授权与归属，加 `--pull` 按选定范围查询 |
| `lightfold hub dy-auth status`、`lightfold hub dy-local --pull` | 查看 dymg 报表授权，用已授权账号发现作品并查抖音日报。仅在需要本人授权时使用 `login` 或 `resume` |
| `lightfold hub wx-local 工程 --out 本机目录 --pull` | 用已有凭据读取微信报表。可用 `--at` 定时查。额外的 `--issue-stable` 会申请凭据，需要单独授权 |
| `lightfold native taptap versions` | 同一入口可把动作换成 `ad`、`switch`、`sign`、`news`、`gallery`、`stats`，查看广告、资料开关、签到、动态、画廊和设备数据 |
| `lightfold native 渠道 动作` | B 站支持 `stats`、`videos`，微信支持 `ads`，抖音小游戏支持 `ads`、`stats`，抖音小站支持 `status`，Poki 支持 `earnings`、`plays` |

各查询使用自己的平台授权。请勿在命令、报表或仓库里填写 AppSecret、Cookie 或令牌。

</details>

## 适配与玩法验证

| 场景 | 工具和限制 |
| --- | --- |
| 网页转小游戏 | `scan` 检查引擎和依赖，`paths show` 预览绝对资源路径，`paths apply` 应用映射。[convert](docs/convert.md) 适合本地资源、单机 Canvas 游戏。部分 Cocos Creator 2.x/3.x、LayaAir、PixiJS、Phaser、Three.js 导出包已有适配。动态执行、远程分包、复杂 DOM、着色器和原生插件要逐包验证 |
| 已有宿主 | 可用 `lightfold attach wechat ./导出工程` 导入已有小游戏目录或 ZIP。请保留原件，并独立检查原生插件和授权 |
| 本机试玩 | `smoke` 在浏览器运行网页包，[play-mini](docs/play-mini.md) 模拟小游戏宿主。用 `--journey route.json` 重放操作、核对画面和存档。[devices](docs/devices.md) 复查三种屏幕、安全区和前后台切换 |
| 自动探索 | 对可信包运行 `lightfold explore ./game.zip`。尝试识别界面、操作路径和可用奖励，输出本机探索记录与预览大盘。探索失败会保留缺项，不能保证理解所有商店和复活逻辑 |
| 真机 | 微信、抖音可用 [field-suite、field-export、field-read](docs/field.md) 生成诊断副本并核对日志。抖音的 [preview、debug](docs/douyin-ide.md) 支持扫码预览和调试。诊断副本不用于正式交付 |

### 新游戏和 AI 工作流

`lightfold create my-game --engine pixi` 生成带 SDK、类型提示和示例的项目，支持 `canvas`、`phaser`、`pixi`、`three`。用 `lightfold ai` 和 `lightfold ai ops` 查看创作和运营指引，配合 `--out` 导出 Skill。Lightfold 不自动调用外部模型。详见[新项目工作流](docs/studio.md)和 [SDK 类型](studio/h5port.d.ts)。

## 准备资料、发行与更新

1. **材料**　`listing init` 建立模板，补齐实际信息和素材后用 `listing check` 检查，`listing pack` 生成[交接包](docs/listing.md)。`lightfold copyright` 生成[软著申请信息、操作手册草稿和分页源码](docs/copyright.md)。草稿包含源码，请保存在本机。权属、日期和素材授权须本人核实，命令不会提交登记。
2. **出包与计划**　`doctor` 查工具和缺件，`build --out release-1` 导出分端 ZIP 和摘要。用 `publish` 复看计划，`publish --sandbox` 仅向本地隔离服务收包。核对目标 ID、版本、摘要和通道影响后再决定真实上传。更换作品或包体后重新预检。
3. **真实操作**　`publish --execute --to taptap` 会创建开发版。`publish --ide --to toutiao --execute` 会覆盖抖音默认测试通道，`preview --ide --to toutiao --execute` 也会上传临时包。授权上传时可设置 `H5PORT_DY_QR=1` 在本机生成临时测试码。请勿为了取码重复上传。CLI 不自动提审、发布游戏或发送推送。
4. **版本跟进**　`history` 查本机上传回执，`native taptap versions` 只读查询平台列表。上传中断先查远端，核实后用 `reconcile` 标记结果。`reviews show --source live` 查看审核记录。`reviews sync` 支持 TapTap 和抖音小站，其他渠道按实际回执使用 `reviews import`。开发版上传与上线跟进分别记录。
5. **改版**　只有 `create` 工程支持 `ship`。准备好游戏和验收路线后，首版运行 `lightfold ship`，更新用 `lightfold ship --version 1.1.0 --official`。生成六个无广告包并做本地新装、旧档复测，不上传。普通 H5 用 `init --version` 建新工程，换包重跑不会自动继承原工程的身份、绑定和经营账本。

<a id="ads"></a>
## 广告与奖励

在已绑定的工程中先看资格，再看当前包。以下两条只读查询平台，不会创建广告位或打开投放。

~~~sh
lightfold ads status --online
lightfold ads audit --to TapTap,抖音 --online --days 14
~~~

| 你要确认的事 | 如何检查 |
| --- | --- |
| 平台是否允许接广告 | `ads status` 查本地状态，加 `--online` 查官方条件。已有微信或抖音激励位可用 `connect --to 抖音 --ad-unit 已有广告位ID` 绑定。抖音用 `dy-placements --to toutiao` 复核流量主资格 |
| 原游戏能否自动接奖励 | 仅在可信项目执行 `ads verify`。模拟跳过、异常、重复完播并观察原游戏效果。核对证据后用 `ads verify --apply` 绑定通过的玩法，广告仍关闭。微信和抖音可尝试道具、商店消费和复活。TapTap 仅支持部分简单网页道具，B 站 Toy 禁用 |
| 已有 SDK 奖励 | [H5Port.reward](docs/rewards.md) 由游戏确认实际发放。识别到自接逻辑时保留原回调和免费路径，自动验奖不接管，也不会凭静态扫描打开广告。高价值资产需服务端独立核实和幂等发货 |
| 本版是否真有发奖记录 | [ads audit](docs/monetization.md) 核对本地包与开发版回执，单列同包的抖音 IDE 计数。只统计本机 live 账本中对应版本的请求、展示、完播与发奖。可提示未完播发奖、完播漏发、身份冲突和乱序。客户端事件无法证明某个同版本包的实际到账 |
| 如何控制开关 | 受管工程需先通过验奖与广告位检查。用 `ads on --to 抖音 --online` 打开本机后续构建，用 `ads off --to 抖音` 关闭。批量修改、撤销和回退不能跳过检查。开关只影响后续包，不改变平台设置 |

需要指定玩法时，可用 [earn](docs/earn.md) 查找金币、体力、道具或复活路径，用 [incentives](docs/incentives.md) 扫描、绑定和测试自定义规则。`rehearse`、`rehearse-mini` 和 `rewards-test` 均为隔离演练，不产生广告收入。

<a id="data"></a>
## 经营大盘与收益核对

~~~sh
lightfold data --online --days 7 --html 经营.html
lightfold ads income --to 抖音 --online --days 14 --html 收益.html
lightfold income-proof --source live
~~~

- [经营大盘](docs/data.md)按北京时间截至昨天比较两个等长窗口。上例覆盖 14 个完整日。按渠道查看活跃、新增、留存、访问、内购、广告和支出等可用指标。未返回、明确为零、上次缓存分别显示。去掉 `--online` 可离线复查，导出需使用新文件名。
- **埋点**　`data check` 检查可信游戏的实际 SDK 事件。用 `data --source preview --days 1` 复查今天的记录，启动不代表已采到开局和结束。抖音已在后台登记事件后，用 `connect --to 抖音 --analytics on` 打开后续构建的上报，`dy-events --to toutiao` 核对事件定义、IDE 计数与人工确认。自有 HTTPS 网关用 `data endpoint` 绑定，重新出包后生效。[collect](docs/operations.md) 只提供本机事件和配置接口，公网部署、隐私授权与防刷由运营方负责。
- **收益**　`ads income --online` 只查已授权微信和抖音的广告日报。TapTap 内购、REP 和激励分成分开处理。用 `data import 数据.json --source live` 导入正式日报、匿名事件与账单，`data import 到账.csv --source live` 核对多次实收。金额用人民币整数分。平台日报、账单和银行流水不可相加。详见[结算](docs/settle.md)、[逐日对账](docs/reconcile.md)和[清分检查](docs/clearing.md)。
- **来源**　`data --online` 的 `queryCoverage` 单列已尝试、完整查询和跳过渠道。`live` 是正式账本及授权读数，`preview` 是本机试玩，`data sample` 单独演练。历史日报不能直接归因于更新包。没有收款流水就不能认定到账。平台授权入口见[微信](docs/wechat.md)和[抖音、微信及 B 站](docs/accounts.md)。

<a id="ops"></a>
## 多游戏运营与日常值班

在游戏集合的上级目录执行。把 `./games` 换成游戏工程或包含多个工程的目录。输出目录放在游戏目录外。

~~~sh
lightfold duty ./games --online --out ./日报
lightfold duty ./games --role 运营 --all
lightfold duty week ./games --out ./日报
~~~

- **日报**　发行看审核回执和交接，运营看缺报、活跃与新增，商业化看计费展示、分成、支出与收款差额。用 `duty assign` 分配负责人和截止日，`duty close` 登记结果。风险还存在时继续提示。未发布导致行为报表缺失时单列原因。
- **定时执行**　`lightfold duty watch ./games --online --at 09:00 --out ./日报` 是前台进程，Ctrl+C 停止。`watch --once` 适合已有调度器。周报回看已有归档，不补造缺日。可用 `--inbox` 按日期导入日报、回执和到账流水。详见[值班指南](docs/duty.md)。
- **团队协作**　`lightfold hub ./games --source live` 打开[本地工作台](docs/hub.md)，按成员、岗位、作品和渠道筛选。支持团队访问码、批量计划、模拟收包、渠道快照、晨报、风险建议、周报、账单和交接。`hub market` 查询 B 站公开样本，不能据此推断自有游戏收入。
- **单游戏运营**　`ops show`、`ops calendar`、`ops history` 查公告、倍率、排期和修订。`ops set` 和 `ops schedule` 支持按渠道批量操作。`ops cancel`、`ops undo`、`ops rollback` 分别用于取消排期、撤销批次和恢复配置。静态包要重建，配置回退不会回退线上游戏版本。

<details>
<summary>多游戏工具速查</summary>

| 在 lightfold hub 后使用 | 作用 |
| --- | --- |
| `plan`、`sandbox` | 检查多个工程的发行计划，或仅在本机演练收包 |
| `refresh`、`intake` | 查询并缓存渠道读数，或预览批量导入。只有 `intake --apply` 会合入本机账本 |
| `morning`、`brief`、`report` | 查看昨日经营、按风险排序的建议，导出 HTML 或 JSON 快照 |
| `duty`、`watch`、`week` | 查看值班归档、按时刷新和七天复盘。首次接入推荐上面的 `lightfold duty` |
| `team-init`、`--team`、`collect` | 创建分角色访问码、启动团队工作台、将采集服务与管理端分开运行 |

</details>

<a id="commands"></a>
## 命令索引与开发

| 其他入口 | 用途 |
| --- | --- |
| `channels`、`recommend`、`estimate` | 查看渠道条件、筛选目标、按假设估算收益。估算单独展示 |
| `onboard`、`convert`、`verify`、`demo` | 分步导入、双端转换、按路线离线验收、运行本机示例 |
| `native`、`sync`、`import`、`report`、`money`、`portfolio` | 查询官方能力、同步或导入日报、导出和跨游戏汇总 |
| `settle`、`audit-income`、`clearing`、`income-proof` | 查看账单、对账差额、清分和奖励证据 |
| `serve`、`collect`、`depot` | 本机试玩和大盘、隔离采集接口、联运 ZIP 接收 |

完整参数见 `lightfold help all`、`lightfold ads --help`、`lightfold data --help`、`lightfold duty --help`。接入脚本时加 `--json`。核验类命令返回 2 时请检查各渠道缺项，部分读数可能已成功。

从仓库运行请执行 `npm ci --ignore-scripts`、`node bin/lightfold.mjs --help`、`npm test`。只对信任的游戏进行试玩和编译。不要把凭据、经营报表、测试码、软著草稿或用户游戏提交到工具仓库。

0.23.0-rc.2 正式定名为 Lightfold，命令统一为 `lightfold`。沿用固定版本安装、带校验和的试用包、`--en` 英文接入摘要和局部画面差异提示。

0.22.0-rc.2 新增中英文报告、跨端色块差异提示和可复现的本机样例。修复部分小游戏控件越界、遮挡和引擎库误报，补充无验奖证据、未绑定游戏的下一步。

0.21.0-rc.3 新增本版激励证据核查，修复受管工程通过批量操作和回退绕过广告检查的问题，细分未发布时的日报建议。软著草稿移植了 [SoftwareCopyright-Skill 固定版本](https://github.com/Fokkyp/SoftwareCopyright-Skill/tree/16e27021623c8cbfc0a54180c1fa90e3dca7e960) 的分页逻辑，见[对应许可](lib/vendor/software-copyright-materials.LICENSE)。随附引擎的来源与许可见 [studio/engines](studio/engines)，另见 [Acorn 许可](lib/vendor/acorn.LICENSE)。
