# Lightfold 0.44.1 · 官方接口目录

`schema` 查目录、参数和调用限制。`api` 只接受已登记的完整方法名。显式执行涵盖[新增写入](#新增写入)、[发行与构建](write-dispatch.md)及[小红书小工具上传与手机预览](#上传与手机预览)。账号操作复用官方工具已有的本机身份。Lightfold 不会自动登录、打开授权网页或更新工具。

| 平台 | 官方目录来源 | 版本 | 收录 | 允许调用 |
|---|---|---|---:|---:|
| TapTap | [taptap-cli schema --json](https://developer.taptap.cn/v3/cli/command-reference/) | 目录 1.0.133，取自 CLI 2026.12.25 | 340 | 237 |
| B 站 Toy | [toy --help-json](https://github.com/bilibili/toy/blob/main/skills/toy/SKILL.md) | v0.9.2 | 29 | 20 |
| 抖音互动小站 | [douyin-interact-bridge-cli --help-json](https://creator.douyin.com/doubridge/interact_bridge_cli/install.md) | 1.3.1 | 28 | 13 |
| 微信助手 `wechat.helper` | [minigame-helper](https://gamemp.weixin.qq.com/doc/minigame-helper/guide/skillhub-install.html) 及 [Skill 契约](https://api.skillhub.cn/api/v1/skills/weixin-minigame-helper/file?path=references/onboarding/references/api-reference.md&version=1.0.8) | 0.1.57 | 45 | 18 |
| 微信编译 `wechat.ci` | [miniprogram-ci](https://github.com/wechat-miniprogram/miniprogram-ci-dist) | 2.1.31 | 3 | 3 |
| 微信服务端 `wechat.api` | [小游戏 API](https://developers.weixin.qq.com/minigame/dev/api-backend/index.md) 和[广告数据](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/ad/ad-data-interface.md)等 | 文档快照 | 60 | 31 |
| 抖音小游戏 `toutiao.dymg` | [dymg](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/operation1/user-ops/game-management/aipluginpackageforaifullchaincollaboration) | 0.10.0 | 34 | 27 |
| 抖音 IDE `toutiao.ide` | [douyinide](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/dev-tools/developer-instrument/ai/ide-skill) | CLI 帮助 v0.0.1，IDE 4.5.7 | 39 | 6 |
| 抖音服务端 `toutiao.api` | [小游戏 OpenAPI SDK](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/server/sdk-overview) 和[广告数据](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/server/advertising-monetization-data/traffic-master-advertising-data) | 文档快照 | 25 | 8 |
| B 站小游戏 `bilibili.sgame` | [bili-sgame-cli](https://miniapp.bilibili.com/small-game-doc/guide/cli) | 2.1.27 | 9 | 2 |
| B 站小游戏 `bilibili.sgame-api` | [服务端登录](https://miniapp.bilibili.com/small-game-doc/open/login/)及[支付](https://miniapp.bilibili.com/small-game-doc/sgame-recharge.html)等 | 文档 | 7 | 0 |
| Poki `poki.cli` | [@poki/cli](https://developers.poki.com/guide/cli) 的完整 JSON 帮助 | 0.3.0 | 154 | 136 |
| 233 乐园 `leyuan.cli` | [233 官方 Node 工具](https://wstatic-01-ali.233leyuan.com/common/skills/creator/releases/0.2.38/233-skill.md) | 0.2.38 | 41 | 20 |
| 233 乐园 `leyuan.api` | [支付服务端](https://doc.233leyuan.com/SDK/server_access.html) | v2 | 1 | 0 |
| 支付宝小游戏 `alipay.minidev` | [minidev](https://www.npmjs.com/package/minidev) 小游戏命令 | 2.2.5 | 7 | 5 |
| 支付宝小游戏 `alipay.api` | [充值状态](https://opendocs.alipay.com/mini-game/9d7eec62_alipay.user.gamecenter.payment.querystatus?pathHash=9005e670)和[虚拟币交易](https://opendocs.alipay.com/mini-game/fd25658e_alipay.user.gamepaycoin.tradeorder.query?scene=common&pathHash=a9652980) | 1.0 | 2 | 0 |
| 快游戏联盟 `quickgame.qg` | [@quick-game/cli](https://www.npmjs.com/package/@quick-game/cli) | 1.9.0 | 7 | 3 |
| 小红书小工具 `xiaohongshu.minitool` | [redminitool](https://miniapp-sandbox.xiaohongshu.com/minitool/guide/install.md) 与 [minitool-core](https://www.npmjs.com/package/@skillbuilder/minitool-core) | 0.2.4 / 0.1.10 | 36 | 19（13 读取、4 预检、2 写入） |
| 小红书小游戏 `xiaohongshu.xmc` | [xhs-mp-cli](https://miniapp.xiaohongshu.com/doc/DC459669) 共用工具 | 2.1.6 | 8 | 2 |
| 小红书小游戏 `xiaohongshu.api` | [登录及服务端接口](https://miniapp.xiaohongshu.com/doc/DC216918) | 文档 | 2 | 0 |

用 `schema --plannable` 筛选 [21 个可在 CLI 直接调用的发行与构建动作](write-dispatch.md)。这 21 项已计入下列总数。

按官方命令、SDK 入口或服务端动作计数。不同工具可能覆盖同一功能。共 20 个来源、877 条记录，552 项可调用，其中 280 项读取、10 项预检、262 项需要显式执行。旧快捷查询单独保留。微信助手包括 25 个命令和 20 个公开动作。微信服务端包括 44 条小游戏路径、4 个广告动作及 12 个明确支持小游戏的通用接口。抖音服务端包括 21 个 SDK 方法和 4 个广告接口。未宣称覆盖全部开放平台。抖音 IDE 目录也列出小程序专属命令，标注限制。

工具需安装在受信任的工程外目录。目录本身不授予平台权限。用 `providers[].prefix` 区分同渠道的不同来源。

## 新增写入

`lightfold schema --writes --json` 列出 447 项已归为写入的操作。`items[].writeMode` 区分 23 项原有调用（`existing`）、239 项映射写入（`mapped`）和 185 项未开放调用（`blocked`）。用 `lightfold schema --added 0.41 --installed --json` 核对本机工具。0.41 新增的 8 项仅通过离线验收。目录中的新命令不会自动取得执行权限。

| 来源 | 映射总数 | 0.41 新增 | 可调用范围和限制 |
| --- | ---: | ---: | --- |
| TapTap | 136 | 1 | 1.0.133 增加 Windows 分片上传许可，国内网关停用的三个 SSP 入口仍禁用。1.0.128 支持 109 项映射。 |
| Poki | 44 | 0 | Inspector 只接收自含资源的单个 `index.html`，会创建分享链接。动画缩略图限 MP4/MOV。版本下载用 `.zip`，素材下载用 `.bin`。存储请求不得携带账号授权。 |
| 233 乐园 | 13 | 0 | 创建原创作品或新版本、按指定版本更新、创建或替换分享图。`game.submit` 和 `publish` 仅接已有版本更新分支。提审和生成测试码是独立操作。 |
| 微信助手 | 14 | 1 | `onboarding.api.upload_blob` 向已绑定的当前游戏上传单张 PNG/JPEG，最大 8 MiB，只返回 `blobId`。 |
| 微信服务端 | 15 | 3 | 同步图片审核、异步媒体审核和帧同步建房。异步只返回 `trace_id`。调用方确认玩家授权，房间凭据只写入私有文件。 |
| 抖音服务端 | 4 | 0 | 分享活动、生成链接和 Schema、更新动态消息。使用已绑定 AppID 的有效令牌。 |
| 抖音 IDE | 1 | 0 | 仅对已打开且能唯一核对的小游戏窗口截图，写入新 PNG。预演无法证明 IDE 可用。 |
| 小红书小工具 | 2 | 0 | 编辑和提审已有作品，须指定开启托管的项目和作品。 |
| 支付宝小游戏 | 3 | 2 | `upload` 指定开发版版本，不删除旧版本或设置体验版。`preview` 关闭自动推送，预览码链接存入工程外新 JSON。 |
| B 站 Toy | 6 | 0 | 视频关联、共享存档等。 |
| 抖音互动小站 | 1 | 1 | `style-check` 由官方工具查询或提交同端同版本截图并等待，只有审核通过才确认完成。 |

8 个新方法中，7 项需额外确认，2 项接受单张图片，2 项绑定原生工程内容，3 项要求新结果文件。核对 `artifact` 的格式与大小、`request.artifact` 的字节数和 SHA-256。执行会复核输入并隔离文件副本。静态检查只覆盖声明的约束与可识别的引用。按 `fileOutput` 选择不存在的绝对路径，检查必填项、扩展名和目录权限。结果文件不可覆盖，勿分享或提交到仓库。

TapTap 的 Windows 分片许可包括短期 OSS 访问凭据。另有 4 项表单许可。申请许可不会传包。请将这些文件和微信房间凭据保存在工程外。许可只写入当前用户独占目录（0700）内的新 JSON（0600），用后删除。首次申请 H5 包许可可能初始化小游戏主体、开放平台 Client 和 TapDB。要执行传包，请另查 `taptap.cli.upload-h5-package` 或 `taptap.cli.upload-mini-app-package` 的契约。

0.42 保留 0.41 的全部执行边界。用 `schema --status WRITE_DISABLED --json` 一次查看 185 条禁用原因。`schema --risk unknown --json` 另列 36 条风险未分类的命令，包括首次下载缓存、清空本地记录和可能刷新授权的操作。判断能否调用请看 `callable` 和 `status`。

调用方负责决定是否执行、使用哪个工程和如何核对结果。用户或管理员在官方工具签署协议、确认授权。游戏后端处理玩家身份、真实支付和发货。调用方不能把禁用原因当成执行许可。

多步方法在 `steps` 声明固定顺序。Poki 激活版本会切换 100% 公开流量。替换试玩请求先读取，再删除，最后创建。最后一步失败时不会恢复旧请求。233 更新失败时可能已留下存储对象。失败回执如有 `completedSteps`，表示已确认步骤数，包含读取。当前步骤的结果仍可能未知。`relatedMethods` 仅指向相关契约，需另查副作用和授权，不会自动改调。

预演不能证明远端写入成功。`input` 描述允许传入的字段，可能比官方入口少。调用方需自行核验账号身份、目标、内容、费用和权限。`--input -` 从标准输入收取 JSON。不要在输入中放凭据或签名链接。Lightfold 不替调用方选择目标、登录、保存审批或重放命令。

1. 读取单个方法的 `input`、`auth`、`output` 和 `cli`。更新请求里的 `anyOf` 至少选一组，`oneOf` 只选一组。`minBytes` 和 `maxBytes` 以 UTF-8 字节计。超出安全整数范围的 int64 用十进制字符串。预演仅校验本地可判定的约束，平台枚举、资源状态和权限仍可能导致拒绝。
2. 对 `mapped` 方法使用 `api --dry-run`。`receipt.state=planned` 表示还未执行。核对原始目标、字段、`request.command` 和可用的 `request.http`。`planSha256` 绑定契约、输入、原生命令和显式的 TapTap profile。它只检查输入一致性，不验证当前登录者，也不防止重复执行。`idempotency_key` 仅在 Schema 声明时传入。
3. 获得明确授权后仅通过 CLI 使用相同输入和 `--execute --confirm-write <planSha256>`。若 `maySubmit=true`，需为提审、上线、删除旧请求或其他标明的影响另行授权，并附 `--confirm-submit`。该标志为 false 的删除、权限变更等仍可能不可逆。旧版写入沿用原有规则。Node 的通用 `invoke` 只支持预演新增映射。
4. `rejected` 表示未发出写入。`dispatched` 表示已核对原生回执，`data` 仅保留获准返回的标识或状态，可能为空。实际审核、分发和生效情况需另行查询。`unknown` 表示已尝试调用但结果不明，请先回查，不要自动重试。

`summary.writeBlockers` 统计每项的首要阻断原因。用 `lightfold schema --blocker platform --json` 筛选。不可调用的列表项和详情均有 `reason`。禁用写入的预演返回 `WRITE_DISABLED`，`error` 与 `reason` 一致，同时提供 `blocker` 及可选的 `relatedMethods`。

| blocker | 数量 | 需核对的边界 |
| --- | ---: | --- |
| `environment` | 52 | 本机环境、工具安装或代码执行 |
| `artifact` | 10 | 文件、上传许可或临时链接 |
| `identity` | 36 | 成员、玩家或设备访问范围 |
| `credentials` | 34 | 登录、密钥或会话 |
| `compliance` | 27 | 协议、资质、实名或备案 |
| `platform` | 5 | 国内网关停用的三个海外 SSP 广告位动作、小红书小游戏预览及上传 |
| `contract` | 2 | 微信匹配规则字段未确认，B 站制码请求方式不一致 |
| `multi_step` | 2 | 隐式目标或多步操作 |
| `merchant` | 11 | 商品、展示配置、发货回调。测试发货也会请求真实回调地址 |
| `payment` | 6 | 支付、退款、游戏币及礼包 |

例如，TapTap 隐私扫描只准备报告，不提交声明。微信助手的 `get_privacy_agreement` 却会回填本地草稿。两者都属于 `compliance`，请读具体 `reason`。微信 CI 的 `get-compiled-result` 使用原生工程 `--root`。`preview` 和 `upload` 则直接指定 `appid`、`projectPath` 及其他必填字段，不接受 `--root`。预演成功不能证明工程可编译。

## 目录分层与新增读取

~~~sh
lightfold schema --stage all --json
lightfold schema --stage index --json
lightfold schema --stage schema --status RESTRICTED --json
lightfold schema --added 0.37 --installed --json
~~~

| `stage` | 数量 | 调用方可以做什么 |
|---|---:|---|
| `index` | 222 | 搜索原生命令，输入或输出定义不完整 |
| `schema` | 103 | 查看已声明的输入和输出，读取 `status` 和详情的 `reason` 了解限制 |
| `callable` | 552 | 先核对入参、权限和目标，调用 `api --dry-run` |

- `discovered` 表示已收录。`schemaComplete` 表示两侧都有定义，字段覆盖范围见 `outputCoverage`。`transportSupported` 指该方法已有获准使用的执行路径。`authorization` 是凭据方式，不表明当前账号获权。
- `verification` 区分随包快照 `offline`、文档 `documented` 和本机核对 `tool-checked`。实际调用要另看回执、目标与返回字段。`--added` 只跟踪从 0.37 开始标记的新增开放项，支持按 `主版.次版` 筛选。
- `summary.stages` 和 `summary.statuses` 汇总本次结果。`providers[].matched` 与 `matchedSummary` 只算命中项，`total` 与 `summary` 保留来源在此命名前缀下的全量统计。缺工具或版本冲突时检查 `ok` 和 `providers[].code`。
- 325 项暂未开放，包括 185 项 `WRITE_DISABLED`、86 项 `RESTRICTED`、54 项 `UNSUPPORTED_METHOD`。262 项 `EXECUTE_REQUIRED` 中，`--plannable` 只筛选 21 项通用发行与构建调用。另有 239 项映射写入和 2 项要求原生工程的[小工具上传与预览](#上传与手机预览)。

| `--added 0.37` | 新增读取 | 结果边界 |
|---|---|---|
| TapTap · 11 | 包体 V2、小游戏基础配置、升级隐私、服务域名、画廊投稿、角色和权限、推送对象预检、自动化测试性能、采集函数、激活码统计 | 只返回声明字段，排除密钥、激活码原文、投稿人和领取人身份。链接预检不发送推送 |
| Poki · 9 | 试玩录像、评审、聊天建议、建议申请、游戏变更申请、动态缩略图、GitHub 构建、联机大厅、媒体资源 | 限定游戏与目标，不返回录制地址、大厅加入码或签名链接 |
| B 站 Toy · 4 | 通知、共享存档列表和详情、我的视频 | `notify` 固定 `--peek`，不更新提醒进度，排除正文和授权人资料 |
| 抖音互动小站 · 2 | `perf.compare`、`perf.compare-package` | 从 `--root` 读取相对路径的 JSON 对象，每个最多 8 MiB，拒绝链接，返回指标或体积差异 |

0.37 在 TapTap 1.0.133 上实际查询了 `app.list-packages-v2`、`app.get-mini-app-base-config`、`game-service.domain-config.get`、`member.list-roles` 和 `member.list-role-permissions`。其余 6 项缺少适用的真实资源。Toy、互动小站和 Poki 缺少已授权会话。26 项均通过本机工具目录核对和离线调用测试，后 21 项未验证线上结果。没有执行线上写入。

## TapTap

先运行 `lightfold schema taptap --installed --callable --json`。TapTap CLI 的版本号与它提供的接口目录版本号各自独立。随包目录 1.0.133 有 94 项读取。已核验的 1.0.128 有 93 项读取，缺少 `app.list-packages-v2`。两版分别支持 136 和 109 项映射写入，两版可用同一条 H5 ZIP 禁网预检，另各有 6 项[显式发行调用](write-dispatch.md)。

下列方法均以 `taptap.` 开头。两版的入参和授权要求一致。缺失的可选字段应保留为缺失。

| 方法 | 1.0.133 的变化 |
| --- | --- |
| `activity.detail` | 新增 8 个可选字段，含 `registration_questions`、`registration_open` 和 `submission_open` |
| `activity.status` | 可选 `record_version` |
| `qualification.get-mini-app-filing-progress` | 可选 `icp_submitted` |
| `app.list-packages`、`package-management.get-available-package-types`、`package-management.get-h5-package-upload-status` | 描述更新，字段结构不变 |

两版都以 1.0.133 生成 `version` 和 `contractSha256`，旧版实际调用另带 `installedVersion`。兼容旧版要求两份规范化目录的摘要均与 `tap-catalogs.json` 匹配。6 个发行方法还需逐一比对定义。3 个快捷命令执行前额外校验帮助，兼容全局参数中有、无 `--profile` 的两种已核验输出。遇到不匹配时检查 `providers[].version` 和 `catalogSha256`。离线预演只验证随包契约。

多账号时，在调用进程的环境中指定 `TAPTAP_CLI_PROFILE`。Lightfold 只向 TapTap CLI 传递这一选择。若官方返回的目录版本或摘要与调用前不同，读取会拒绝结果，已发出的写入会标为结果未知。不要自动重试。

0.36.2 的核验覆盖 1.0.133 的上述 6 项真实查询。可选字段的有无、旧版兼容和发行写入使用离线用例验证。其余 19 个来源中，13 个工具与本机已核验版本的快照一致，6 个文档来源只核对随包定义。不同版本或未安装的工具仍需检查本机目录。

## 第三方调用

[最小接入示例](./integration.md)只依赖 Node.js 和 Lightfold。TapTap 的 340 项含 335 个生成接口、3 条原生快捷命令、1 条隔离执行的 H5 ZIP 预检及 1 条由原生帮助声明的 `overview`，后者在读取前另核对只读声明。目录共 552 条可调用方法，82 条沿用原生输出定义，326 条返回限定字段或标量，144 条允许扩展字段。各方法的字段覆盖和验证程度有区别。

## 从目录到调用

~~~sh
lightfold schema --json
lightfold schema --search 版本 --callable --json
lightfold schema taptap.package-management --risk read --json
lightfold schema taptap.package-management.list-h5-packages --json
lightfold schema bilibili.toy --installed --callable --json
lightfold schema douyin.bridge.status --json
~~~

默认读取随包快照。方法详情的 `reason` 说明权限判断，`catalogSha256` 标识规范化后的官方目录，不含 Lightfold 的调用许可清单。`--installed` 读取官方帮助或核验固定工具版本与文件指纹，不访问报表。服务端方法来自文档，始终标记 `origin: "documented"`。跨平台查询出现缺工具等情况时保留其他平台结果，检查 `providers[].code`。服务或平台详情的 `providers[].total` 为过滤前数量，顶层 `total` 为过滤后条数。方法的 `risk` 与 `callable` 是不同判断，查询密钥也可能标注为 read。只筛选可执行的读取接口请用 `--callable --risk read`。

~~~sh
lightfold api taptap.package-management.list-h5-packages --root ./game-port --input '{"page":2,"page_size":1}' --dry-run --json
lightfold api bilibili.toy.plaza.categories --json
lightfold api douyin.bridge.list --json
lightfold api douyin.bridge.status --input '{"task":"TASK_ID"}' --dry-run --json
~~~

- `api --dry-run` 只在本机校验参数并输出计划，常见签名链接会脱敏。读取和预检去掉该选项即可执行，仅 `EXECUTE_REQUIRED` 允许 CLI 用 `--execute` 写入。结果字段 `executed` 标明是否已执行。业务数据只查询指定页。账号、作品和广告归属核验可能另有只读请求。
- 用 `--input` 提供 JSON 对象或 `--input -` 读取标准输入。参数键以 `input.properties` 为准。长整型 ID 可用十进制字符串。不要把密钥或令牌作为输入。
- `rootMode: binding` 且指定 `--root` 时，Lightfold 从已绑定的 Lightfold 工程读取 `projectFields` 列出的绑定字段，调用方仅传其他参数。没有工程可直接传完整目标 ID。混用两种来源会被拒绝。无目标的目录查询无需 `--root`。
- 成功结果的 `data` 保存官方结果或核验摘要，省略工具通知并过滤常见凭据字段。按 `resultPath` 读取业务数据。新发行调用直接读取 `data`。TapTap 查询通常为 `data.data.result`，其 `output` 对应 `data.data`。dymg 为 `data.data`，其他新方法为 `data`。字段完整度见 `outputCoverage`。只有执行成功时才有结果，预演的 `resultPath` 为 null。即使查询成功，某个指标仍可能不可用。请保留平台缺失值和错误标记。
- 失败时读取 `code`、`fields`、可选的 `providerCode` 和 `providerExit`。错误不转发终端原文。命令退出 1 表示调用失败，退出 2 表示部分结果。请在可信环境内处理平台数据，不要自动将原始回执写入公开日志。

| 状态 | 调用方处理 |
|---|---|
| READ_ALLOWED | 允许尝试只读查询。仍要检查工具、授权及业务返回 |
| PREFLIGHT_ALLOWED | 仅执行指定的编译、ZIP 结构或查询校验。核对各工具的回执 |
| RUNTIME_MISMATCH | 切换到 dymg 要求的 Node.js 24.x |
| EXECUTE_REQUIRED | 需单独批准的操作标有 `requiresExecute: true`。用 `--dry-run` 预演，或在明确授权后用 `--execute` |
| LOCAL_FILE_CHANGED | ZIP 与确认的摘要不符，未上传。重新检查文件并确认摘要 |
| PREVIEW_CREATED | 预览已创建，但本机二维码生成或保存失败。不要重复创建 |
| CONFIRM_WRITE_REQUIRED | 写入计划缺失或不匹配，请重新预演并核对本次参数 |
| CONFIRM_SUBMIT_REQUIRED | 计划可能提审、上线或对外分发，需单独批准后加 `--confirm-submit` |
| OUTCOME_UNKNOWN | 无法确认远端写入结果。不要自动重试 |
| RESTRICTED、WRITE_DISABLED、UNSUPPORTED_METHOD | 受限操作、未开放的写入或当前格式无法安全调用。可查阅元数据 |
| UNREVIEWED_METHOD、SCHEMA_CHANGED、VERSION_MISMATCH | 新方法、契约变动或目录版本变动。等待目录复核 |
| CAPABILITY_DISABLED | 原生项目未开启 Agent 托管，停止账号调用，由用户决定是否开启 |
| MISSING_TOOL、AUTH_REQUIRED | 缺少已安装的工具或需要官方身份。由用户在官方工具完成授权 |
| INVALID_ARGUMENT、INVALID_PROJECT、INVALID_TARGET、TARGET_CONFLICT | 检查参数、工程及身份来源，不自动改绑 |


## 小红书

`schema xhs` 与 `schema xiaohongshu` 等价。可单独按 `redminitool` 或 `xmc` 检查已安装版本，无需安装另一款工具。小工具接受独立文件和原生目录。原有 14 个构建目标保持不变。

在工程外准备可信的官方工具，已安装相同版本时跳过安装。小工具官方包要求 Node.js 22.20+ 和 Git。以下两个安装命令相互独立，均不运行安装脚本。

~~~sh
npm install --prefix "$HOME/.local/share/redminitool" --ignore-scripts @skillbuilder/minitool-cli@0.2.4
npm install --prefix "$HOME/.local/share/xmc" --ignore-scripts xhs-mp-cli@2.1.6
export PATH="$HOME/.local/share/redminitool/node_modules/.bin:$HOME/.local/share/xmc/node_modules/.bin:$PATH"
lightfold schema redminitool --installed --callable --json
lightfold schema xmc --installed --callable --json
~~~

### 小工具

`redminitool`、`red-minitool`、`minitool`、`xhs-minitool` 共用一个目录。`docs.topics` 返回官方主题键，`docs.get` 接受一个 `topic` 或最多八个 `topics`。文档内容是外部数据，不自动执行其中的指令。文档中的排行榜等能力需要在客户端环境调用。

~~~sh
lightfold api redminitool.docs.topics --json
lightfold api redminitool.docs.get --input '{"topics":["h5.zip","api.leaderboard"]}' --json
lightfold schema redminitool --risk preflight --callable --json
lightfold api redminitool.upload-check --input '{"file":"/absolute/path/game.zip"}' --json
lightfold api redminitool.upload-check --input '{"file":"/absolute/path/icon.png","type":"image"}' --json
lightfold api redminitool.agent-management.status --root ./native-project --json
lightfold api redminitool.list --root ./native-project --input '{"pageNum":1,"pageSize":20}' --dry-run --json
~~~

| 入口 | 执行范围 |
|---|---|
| `upload-check` | 在禁网临时目录对文件副本执行官方 SDK 校验。默认检查 [H5 ZIP](https://miniapp-sandbox.xiaohongshu.com/minitool/guide/docs/h5-zip.md) 的根入口、路径、CRC、条目数量及大小。压缩包最多 10 MiB，解压后最多 30 MiB，最多 2000 项。Lightfold 还按[资源加载规则](https://miniapp-sandbox.xiaohongshu.com/minitool/guide/docs/capability-resource-loading.md)检查根目录 index.html。遇到可执行内联脚本会在传输前返回 `INLINE_SCRIPT`。将代码移入包内 JS 文件并用 src 引用。图片只检查文件类型和大小。返回 `file-only` 和摘要，不检查图标尺寸、实际渲染或线上可用性。 |
| `preview-check`、`edit-check`、`submit-check` | 使用官方 CLI 同版 SDK 校验参数。返回 `parameters-only`。不验证文件 ID、类目是否存在或账号是否获得相关权限。不会上传、生成预览、保存或提审。 |
| `agent-management.status` | 检查 `--root` 原生项目托管状态，无须 `lightfold.json`。托管关闭时，以下账号操作会返回 `CAPABILITY_DISABLED`。 |
| `auth.status` | 只检查默认生产环境下已有文件会话和有效期，不验证服务端权限。凭据不可用时返回 `AUTH_REQUIRED`。不读取钥匙串，不登录、续期或迁移授权。 |
| `list`、`status`、`history`、`config` | 复用官方 SDK 固定的四条 GET，默认来源为 `thirdAgent`。列表和详情保留作品 ID、可用名称、状态及版本。详情和历史需指定 `appId`，历史的 `requestedAppId` 来自请求。配置保留可选项编码及平台实际返回的价格区间、赠言上限。仅接受用户私有目录和文件，拒绝自定义账号目录、环境、来源或服务地址。 |

`--dry-run` 仅检查 Lightfold 参数并返回计划。去掉它后，四个 `-check` 方法只调用离线校验器。macOS 需要 sandbox-exec，Linux 需要 bubblewrap 及可用的命名空间隔离。缺少隔离时停止执行。不会通过收集登录信息绕过托管限制。

#### 首次扫码与只读核验

先用 `agent-management.status` 确认目录。用户明确授权后，在该原生项目目录用官方 `redminitool agent-management on` 开启本机托管。登录使用官方 `redminitool login --json`。0.2.4 的扫码范围同时含 `base_info` 和 `skill_publish`，需要用户接受该范围，终端授权码仅输入小红书官方页面。默认文件会话由官方工具保存在本机。Lightfold 不代为开启托管、登录或续期。

~~~sh
lightfold api redminitool.auth.status --root ./native-project --json
lightfold api redminitool.list --root ./native-project --json
lightfold api redminitool.config --root ./native-project --json
~~~

`auth.status` 成功只说明本机会话有效，须再检查服务端读取结果。托管按本机项目开启，`list` 返回当前创作者在 `thirdAgent` 来源可见的作品。空列表是有效结果，不会创建作品。用已核实的作品 ID 查询 `status` 与 `history`。作品发布状态和版本审核状态含义不同。账号配置中的可选能力不能证明具体作品已经启用。

#### 上传与手机预览

本节的上传和真机预览沿用单独的执行规则。用 `--root` 指定已开启托管且有有效文件会话的原生项目。每次调用必须在 `--dry-run` 和 `--execute` 中二选一。前者只在本机检查参数，后者需要用户对本次操作明确授权。两者都不传会返回 `EXECUTE_REQUIRED`。Node.js 调用 `invoke` 时，对应选项为 `dryRun: true` 或 `execute: true`。

| 方法 | `--input` 参数 | 执行结果 |
|---|---|---|
| `redminitool.upload` | `type` 仅支持默认值 `pkg`。用 `file` 指定 `.zip` 绝对路径，`expectedSha256` 必填，取自同一文件的 `upload-check` 结果 `data.sha256` | 返回 `data.fileId` 和 `data.md5` 供预览使用 |
| `redminitool.preview` | `pkgFileId` 和 `md5` 分别取自上传结果 `data.fileId` 和 `data.md5`。可选 `appName`、`version`、`iconFileId` | `data.qrCodePath` 指向本机私有临时 PNG，用小红书客户端扫码。输出不含预览链接 |

将上表的参数分别存为 JSON 对象后，可在本机预演。

~~~sh
lightfold api redminitool.upload --root ./native-project --input - --dry-run --json < upload.json
lightfold api redminitool.preview --root ./native-project --input - --dry-run --json < preview.json
~~~

预览回执可能含 `data.previewAppId`。查询 `status` 和 `history` 时以 `list` 确认的作品 `appId` 为准。如果平台拒绝查询，执行器返回 `API_REJECTED`，不能据此推断作品状态或历史版本数量。生成二维码不代表真机已验证。线上结果未知时不自动重试。

#### 编辑和提审已有作品

`xiaohongshu.minitool.edit` 和 `xiaohongshu.minitool.submit` 使用[映射写入](#新增写入)的确认规则。将托管工程的绝对路径填入 `input.project`，并提供已核实的 `appId`。执行时会先读取配置，再调用对应的官方 SDK 方法。提审还需单独确认。没有自动创建或发布步骤。

### 小游戏

[官方说明](https://miniapp.xiaohongshu.com/doc/DC102989)目前标注暂不支持接入。`xmc` 仅执行本地帮助、版本查询。预览会上传代码，没有独立的离线编译入口。[签发令牌](https://miniapp.xiaohongshu.com/doc/DC917802)和[登录凭证兑换](https://miniapp.xiaohongshu.com/doc/DC473950)只列契约，后者虽为 GET，却会消耗一次性登录码。两者均禁止调用和预演。

## 五个平台的调用边界

0.30 新增的五个平台合计 228 项定义。目前 102 项允许读取，4 项允许预检，60 项需要显式写入确认。读取包括本机帮助、数据字典和版本号。它们不代表账号授权、线上收入或发布成功。新增的 10 项服务端定义均只供查阅，包含签发凭据、一次性登录、支付和玩家身份相关接口。不要把凭据、订单号或玩家标识传给 Lightfold。

~~~sh
lightfold schema bili-sgame --installed --json
lightfold api bilibili.sgame.help --input '{"command":"serve"}' --json
lightfold schema bilibili.sgame-api.order.query --json
lightfold api poki.cli.data.tables --json
lightfold api poki.cli.data.run --input '{"name":"game-earnings","teamId":"demo-team","gameId":"demo-game","lastDays":7,"validateOnly":true}' --json
lightfold api leyuan.cli.bundle-check --input "{\"zip\":\"$PWD/game.zip\"}" --json
lightfold api leyuan.cli.status --root ./h5 --json
lightfold api alipay.minidev.build --root ./alipay-game --json
lightfold api quickgame.qg.build --root ./quick-game --json
~~~

- **B 站小游戏**　`schema bili-sgame` 返回 CLI 和服务端定义。只查工具用 `bili-sgame-cli`。允许实际执行版本、帮助和七个公开子命令的帮助。官方 [serve 调试流程](https://miniapp.bilibili.com/small-game-doc/source/cli-auth) 会上传，禁止执行。没有独立的公开纯编译入口。Toy 绑定不可用于小游戏。
- **Poki**　从 183 个帮助节点中去掉 29 个分组。18 张表、15 个指标、17 个模板可查，其中 13 个游戏级模板允许通过 `data.run` 请求。传已授权的 `teamId`、`gameId` 或使用 `--root`。本地校验的 `meta.contacted_api` 为 false，`executable` 为 unknown。自定义 `data.query` 只接受内联 JSON 字符串，强制本地校验。可将 `data.recipe` 使用 `queryOnly: true` 返回的 `data` 传给 `JSON.stringify` 构造 `query`，用 `data.column` 核对聚合。读取线上版本用 `poki.cli.versions.list`，不可依赖本机当前默认作品。
- **233 乐园**　`bundle-check` 需要绝对路径，结果检查 `data.bundle` 和 `data.scope`。只确认 ZIP 根目录及文件规则。原生 `check` 会更新工具，禁用。`status` 指向有 index.html 的 H5 目录。即使 `grantPresent` 为 true，也需检查 `accessUnexpired`。作品列表 `leyuan.cli.game.list` 仅返回首批最多 100 项。读取分享素材状态和组件开关使用列表的 `code` 作为 `gameCode`。仅使用已有访问令牌，不转交刷新令牌，不读取 SDK 密钥。
- **支付宝小游戏**　`build` 只接受含 game.js 和 game.json 的原生工程，检查实际编译输出。需要 macOS、sandbox-exec 和已缓存的官方 Lancer 0.0.6。上传版本查询 `alipay.minidev.app.get-uploaded-version` 使用 minidev 现有身份和明确的 `appId` 或 Lightfold 工程绑定。上游返回 0.0.0 时报告 `VERSION_UNCONFIRMED`。上传和预览使用同版本 Lancer 和已授权的 minidev。仅支持可信原生工程，校验并排除根目录的 project.config.json，拒绝其他构建配置。真机调试仍禁用。
- **快游戏联盟**　`qg --help` 只列出 init，使用 `schema quickgame` 查其他入口。预检复制可信原生工程的 src 目录，需要 game.js、manifest.json、图标及联盟版本 1300。 macOS 使用 sandbox-exec，Linux 构建需 bubblewrap。只检查新生成的调试 RPK 及声明的分包，核对包名、版本和构建类型。不会保留调试包、调用正式签名或登录厂商后台。[联盟文档](https://gamedoc.aiservhub.com/)中的统一数据与运营仍标为待支持。

官方工具独立安装，使用工程外可信 PATH。233 优先检查用户目录的 `.233-agent/233`。缺少外部工具时也可识别受信任的 `~/.lightfold/tools` 本机版本缓存。目录和调用不会安装或更新工具。预检只处理可信项目，禁网隔离不可用时会报错。声明为 `native-project` 的方法需要原生目录，`binding` 才使用 lightfold.json，`none` 不接受 `--root`。

## 小游戏调用

`wechat` 对应微信小游戏，`toutiao` 对应抖音小游戏，`douyin.bridge` 保持互动小站含义。下面的命令由调用方按需选择，各工具授权相互独立。

~~~sh
lightfold schema wechat --callable --risk read --json
lightfold schema toutiao --installed --json
lightfold schema wechat.api --search getgameanalysisdata --json
lightfold schema toutiao.api.ad.income.query --json
lightfold api wechat.helper.onboarding.active-project --input '{"workspace":"/absolute/path/to/game"}' --json
lightfold api wechat.ci.get-compiled-result --root ./wechat-native --json
lightfold api toutiao.ide.check-ide-status --json
lightfold api toutiao.ide.get-user-appids --json
lightfold api toutiao.dymg.game.game-list --input '{"pageIndex":1,"pageSize":20}' --json
lightfold api toutiao.dymg.revenue.traffic-status --root ./game-port --dry-run --json
lightfold api wechat.api.open-api-mgnt.get-api-quota --root ./game-port --input '{"cgi_path":"/datacube/getgameanalysisdata"}' --dry-run --json
lightfold api toutiao.api.ad.income.query --root ./game-port --input '{"start_date":"2026-01-01","end_date":"2026-01-02","Page":{"page_no":1,"page_size":20}}' --dry-run --json
~~~

| 入口 | 参数和授权 |
|---|---|
| 微信助手读取 | `rootMode=none`。用 `input.workspace` 指定绝对路径。PATH 首项需为核验过的 `@weadmin/minigame-helper` 标准入口。关闭更新，首次在原生游戏上做 onboarding 检查用临时副本。只返回布尔值。`passed:false` 表示本地条件未满足。 |
| 微信离线编译 | `rootMode=native-project`。传入有 game.js、game.json 和 project.config.json 的原生工程。仅编译副本，跳过助手状态目录。缺少系统禁网隔离时拒绝标为编译成功。 |
| 抖音 IDE 读取 | `rootMode=none`。PATH 中使用 douyinide。保留在线、登录过期与版本字段，应用只返回 ID、类型、沙盒标记。首次可能需要在 IDE 确认客户端。 |
| dymg | 需要 Node.js 24.x 及 dymg 的既有授权。账号级查询省略 `--root`，游戏查询用 `appId` 或 `--root`。令牌需要刷新时停止。仅使用经过指纹核对的工具缓存或既有受信路径。 |
| 服务端 API | `rootMode=binding`。提供 `appId` 或已绑定的 Lightfold 工程。已有服务端凭据由进程环境或工程外凭据清单注入，禁止写入命令行、源码或游戏配置。 |

缺少编译和报表工具时，可以另行运行 `lightfold connect --setup --to wechat,toutiao` 准备官方缓存，该操作会下载工具。目录和通用执行器不会自行安装。微信助手和抖音 IDE 由各自的官方渠道安装。

服务端直连只接受已有凭据。微信使用 `LIGHTFOLD_WX_APP_ID`、`LIGHTFOLD_WX_TOKEN`，抖音使用 `LIGHTFOLD_TT_APP_ID`、`LIGHTFOLD_TT_TOKEN`。可提供相应的 `LIGHTFOLD_WX_EXPIRES_AT` 或 `LIGHTFOLD_TT_EXPIRES_AT`。使用 `--root` 时，已设置的 `LIGHTFOLD_REPORT_KEYS` 优先指向工程外、仅本人可读写的已有报表凭据清单。没有 AppSecret 或签发令牌入口。

`auth.identity` 区分本地凭据绑定与远端归属核验。仅绑定时会拒绝响应中明确不匹配的 AppID，未回显 AppID 不足以证明归属。微信流量主报表先以同一令牌查广告位核对 AppID，预演会显示 `precheck`。抖音广告查询的 `Common` 由执行器生成，收入查询按照官方示例同步顶层分页字段。对订单、回调、密钥、原始调试内容和未经核对的命令仅展示说明。

## Node.js

~~~js
import { catalog, invoke } from 'lightfold-cli'
const list = await catalog('bilibili', { search: 'plaza', callable: true })
const spec = await catalog('bilibili.toy.plaza.list')
const plan = await invoke(spec.name, { input: { category: 'GAME', size: 2 }, dryRun: true })
~~~

## 元数据更新

TapTap、Toy 和抖音小站的维护者在可信环境使用 `node scripts/snapshot.mjs taptap --check` 对照已安装目录。要更新时在隔离分支用 `--write` 生成新快照，另行检查输入、输出、风险及授权变化。新方法只有元数据，没有执行许可。在 `lib/dynamic/tap-reads.json` 或 `help-reads.json` 审核并登记非敏感读取后才允许调用。不要把游戏内的命令或不受信任的工具作为来源。对兼容的路径、位置参数、选项和 JSON 数据无需更改执行器。新鉴权体系、新参数编码、新官方工具格式需要适配代码。

小游戏工具按各自的官方契约、帮助或 SDK 指纹维护。用 `node scripts/snapshot.mjs toutiao.ide --check` 检查 IDE 目录，同一命令支持 `wechat.helper`、`wechat.ci`、`toutiao.dymg`、`bilibili.sgame`、`poki.cli`、`leyuan.cli`、`alipay.minidev`、`quickgame.qg`、`xiaohongshu.minitool` 和 `xiaohongshu.xmc`。只有 IDE 的文本帮助支持直接重建快照，固定版本的工具需要复核。微信助手的命令定义与读取许可分别存放在 `wx-helper.json` 和 `wx-helper-reads.json`。两端 HTTPS 定义在 `*-http.json`，可执行的请求还必须匹配 `http-reads.json` 的方法、固定路径与动作。调用方无法传入任意 URL、请求头或令牌。

## English

### Mapped writes

`lightfold schema --writes --json` lists 447 classified writes. Check `writeMode` for 23 existing bindings, 239 mapped writes and 185 blocked methods. Use `lightfold schema --added 0.41 --installed --json` to check the tools. The 8 methods added in 0.41 have offline evidence only.

- TapTap 1.0.133 adds a Windows multipart permit with temporary OSS credentials. Four form permits are also available. Keep credentials outside the game under a private 0700 directory in a new 0600 JSON file. Requesting an H5 form can initialize app resources, a Client and TapDB. Forms go into a new 0600 JSON file under an owner-only 0700 directory. Delete them after use. File transfer requires a separate operation. Three SSP operations remain disabled.
- Poki adds single-file Inspector builds, animated thumbnails (MP4/MOV), version downloads (`.zip`) and media downloads (`.bin`). Inspector requires self-contained `index.html` and creates a shareable URL. Storage requests cannot forward account credentials. Activation still switches 100% of public traffic. Replacing a playtest deletes the previous request before creating the next.
- 233 adds six bindings for original games, versions and share images. Only explicit existing-version updates are bound for `game.submit` and `publish`. Review and test codes are separate. A failed update can leave a stored object.
- WeChat Helper can upload a single PNG/JPEG up to 8 MiB and returns `blobId`. Server calls add synchronous image checks, asynchronous media checks (returning `trace_id`) and frame-sync rooms. Obtain player consent. Room access goes to an owner-only result file.
- Douyin interactive sites can check or submit a matching screenshot using `style-check`. The native CLI owns waiting. Lightfold only confirms a matching passed review.
- Alipay adds upload with an explicit version and preview without automatic push. Both require a trusted native mini game, macOS, cached Lancer 0.0.6 and an authorized minidev 2.2.5. Lightfold checks and omits the root IDE descriptor and binds the staged game files. Save the preview URL outside the project.

Of eight additions, seven require separate consent, two take an image, two bind a native project and three require an output path. Check `artifact` for limits, `request.artifact` for the digest and size, and `fileOutput` for required fields, formats and permissions. Execution rechecks the bytes and stages an isolated copy. Use fresh absolute output paths. Never publish saved files.

0.42 retains the 0.41 execution boundaries. Use `schema --status WRITE_DISABLED --json` for 185 disabled writes. The 36 entries under `--risk unknown` can include downloads, log deletion or credential refresh. Check `status` and `callable` before use. Callers choose targets, gather consent and handle follow-up. Account owners handle agreements and permissions. Game servers handle player identity, payments and delivery.

Inspect `steps` before dispatch. If reported, `receipt.completedSteps` includes confirmed reads. The next step can have an unknown outcome. `relatedMethods` points to separate contracts with their own side effects and authorization. No fallback runs automatically.

1. Read `input`, `auth`, `output` and `cli`. Use explicit targets and `--input -` for JSON on stdin. Do not include credentials. An `anyOf` requires at least one branch. A `oneOf` requires exactly one. Byte limits use UTF-8. Represent large int64 values as decimal strings. Some native inputs are excluded.
2. Plan with `--dry-run`. Check the original values, command and any HTTP route. `planSha256` binds the contract, input, native arguments and explicit TapTap profile. Verify the signed-in account separately. The digest does not prove consent or prevent replay. Supply an idempotency key only where declared.
3. After approval use the CLI with the same input and `--execute --confirm-write <planSha256>`. If `maySubmit` is true, obtain separate approval for the stated impact, including review, public traffic changes or deletion of an old request and include `--confirm-submit`. Other writes can also be irreversible. The Node API only plans these new operations. Existing calls retain their own checks.
4. `planned` and `rejected` indicate no write was sent. `dispatched` means the CLI receipt passed validation. Projected `data` may be empty. Check the final platform state separately. An `unknown` result requires reconciliation before any retry.

`summary.writeBlockers` counts the primary blocker for each disabled write. Use `--blocker` with `environment` (52), `artifact` (10), `identity` (36), `credentials` (34), `compliance` (27), `merchant` (11), `platform` (5), `contract` (2), `multi_step` (2) or `payment` (6). Lists and details include `reason` for unavailable methods. Disabled write attempts return the same text in `error` alongside `blocker` and any `relatedMethods`.

`platform` covers three overseas SSP methods disabled in the domestic gateway and two Xiaohongshu mini game operations. `contract` covers the unresolved WeChat matching fields and the inconsistent Bilibili QR request format. Check the exact impact even within a group. TapTap privacy scans prepare a report. WeChat Helper `get_privacy_agreement` updates a local draft. For WeChat CI, `get-compiled-result` takes `--root`. Both `preview` and `upload` take explicit `appid` and `projectPath` instead. A valid plan does not prove a successful build.

### Catalog and reads

Use `lightfold schema --stage all --json` for all 877 entries. `index` (222) lacks a complete pair of schemas. `schema` (103) describes both sides but has no approved binding. `callable` (552) comprises 280 reads, ten preflights and 262 explicit operations. Of the remaining 325 methods, 185 have writes disabled, 86 are restricted and 54 are unsupported. Inspect `status` and `reason` for the exact method. `--plannable` covers 21 release/build operations. The two MiniTool writes use their own native project checks.

The top-level `summary` and each provider’s `matched` and `matchedSummary` reflect the filters. Provider `total` and `summary` cover the entire selected prefix. `authorization` describes the credential mechanism. `verification` identifies a bundled definition (`offline`), a document (`documented`) or a local tool check (`tool-checked`). None verifies account access.

Use `lightfold schema --added 0.37 --installed --json` to compare the 26 additions with the four relevant tools. All passed local catalog checks and offline tests. TapTap returned real results for package listing V2, mini game base config, service domains, roles and role permissions. The other six TapTap methods lacked suitable resources. Nine Poki reads, four Toy reads and two Douyin site comparisons lacked authenticated sessions. No live writes ran. Toy uses `--peek`. Douyin requires relative, non-linked JSON reports up to 8 MiB each under `--root`. Results are restricted to the fields in `output`.


TapTap CLI and catalog versions can differ. Run `lightfold schema taptap --installed --callable --json`. Catalog 1.0.133 has 94 reads. Version 1.0.128 has 93 and lacks `app.list-packages-v2`. They support 136 and 109 mapped writes respectively, plus one local ZIP preflight and six explicit release operations. Plans use the bundled 1.0.133 contract. Older installations report `installedVersion` separately. Both normalized catalogs must match the reviewed digests for compatibility. Execution also checks native shortcut help, with and without the optional global `--profile` flag.

Set `TAPTAP_CLI_PROFILE` to select a profile for the TapTap CLI only. If the returned catalog version or digest conflicts with the pre-call check, the read fails or the write outcome becomes unknown. Check the platform before retrying.

The six reads in the [table above](#taptap) retain their inputs and authorization requirements. Activity details, activity status and filing progress gain optional fields. The package methods have updated descriptions. Do not infer values for absent fields. In 0.36.2 all six reads ran against a live 1.0.133 account. Coverage of optional field variants, the older catalog and all writes was offline. Across the other 19 sources we checked 13 installed tools against their snapshots and reviewed six documentation snapshots locally.

Use `schema xhs` for both Xiaohongshu products. Install the pinned tools outside your project as shown [above](#小红书). MiniTool requires Node.js 22.20+ and Git. Public docs and the four offline checks need no login. Omit `--dry-run` to run the checks. Account operations require a native project with Agent management enabled and a valid local file session. Lightfold does not log in or refresh tokens. Mini games expose local CLI help, version and two documentation-only API contracts.

The official MiniTool 0.2.4 device login requests both `base_info` and `skill_publish`. The user must approve this scope and project management before using the official tool for setup. Check `auth.status` locally, then read `list` and `config`. Project management does not bind a work. An empty page with a total of zero is a successful response for the current creator and source. Use only a verified work ID for `status` and `history`. Account limits are distinct from per-work settings.

MiniTool upload and device preview use their original approval rules. Both require `--root` pointing to the native project. Choose exactly one of `--dry-run` for local argument checks or `--execute` after explicit approval for that operation. Omitting both returns `EXECUTE_REQUIRED`. With `invoke`, use either `dryRun: true` or `execute: true`.

- `upload-check` and `upload` check index.html for executable inline scripts after the SDK validates the ZIP. On `INLINE_SCRIPT`, reference a packaged script via its relative path. This check covers one container rule. Use a phone to confirm rendering and input.
- `redminitool.upload` accepts packages (`pkg`) only. Set `input.file` to the absolute `.zip` path and `input.expectedSha256` to `data.sha256` from `upload-check` on that ZIP.
- `redminitool.preview` takes `input.pkgFileId` and `input.md5` from the upload's `data.fileId` and `data.md5`. Optional fields are `appName`, `version` and `iconFileId`. Scan the private temporary PNG at `data.qrCodePath` in Xiaohongshu. Output omits the preview URL. Keep any `data.previewAppId` separate from the work's `appId` used for status and history.

Unknown remote outcomes are never retried automatically. To edit or submit an existing work, use the mapped bindings `xiaohongshu.minitool.edit` and `xiaohongshu.minitool.submit`. Supply the absolute managed directory in `input.project` and a verified `appId`. Execution reads configuration before calling the SDK. Review requires separate approval. Neither operation publishes the work.

The five platforms added in 0.30 include 228 definitions, with 102 permitted reads, four preflights and 60 mapped writes. Ten server methods are documentation-only. The counts include local help, metadata and validation. Use `--installed` for tool checks. The CLI looks outside the game directory and supports an existing private tool cache. No tool or credential is installed or refreshed by discovery.

- Bilibili mini games use `schema bili-sgame`. Only CLI version and help are available for execution. Official `serve` uploads a build. Keep Toy credentials separate.
- Poki exposes 18 tables, 15 metrics and 17 templates. Thirteen game-level templates can be used with `data.run`. Use `validateOnly: true` for offline validation. `data.query` always validates locally. Pass the query as a JSON string. A successful validation does not verify account access or revenue.
- 233 needs an absolute H5 ZIP path for `bundle-check`. It only checks the archive structure. An expired grant blocks game queries. The first page of `game.list` contains up to 100 games.
- Alipay mini games require macOS and cached Lancer 0.0.6 for local compilation. `0.0.0` from version lookup yields `VERSION_UNCONFIRMED`.
- Quick Game builds a temporary debug RPK from src, checks the package and any declared subpackages, then discards it. macOS uses sandbox-exec. Linux requires bubblewrap for builds. Store and account APIs depend on the device vendor.

See [CLI release calls](write-dispatch.md#english) for 21 operations requiring explicit execution. Use `schema PROVIDER --callable --json` for all callable methods, add `--risk read` for reads only, and use `schema FULL_NAME --json` for constraints and project fields. The default inventory is offline. `--installed` inspects a trusted native CLI on PATH. For HTTP, `origin: "documented"` means the bundled service contract. Several providers may share a channel. Key providers by `prefix`. A read classification alone never grants access. New and changed methods require review.

Provide one JSON object via `--input` or stdin with `--input -`. Use string IDs for large integers. Supply explicit IDs or bind them from `--root`. Local `--dry-run` validates the arguments without launching an official tool. Real queries verify the installed contract first. Use `resultPath` to locate the provider response, including pagination and unavailable metrics. Inspect `code`, `fields` and optional provider codes on failure. The previous 15 shortcut actions retain their original response shapes.


For mini games, inspect `rootMode` and `auth`. Use an absolute `input.workspace` for the WeChat helper. The `wechat.ci` preflight takes a native WeChat game directory and compiles a copy with networking disabled. Douyin IDE and dymg account queries omit `--root`. Per-game queries take either an explicit `appId` or a Lightfold project via `--root`. The dymg CLI requires Node.js 24.x and a separate, unexpired session.

HTTPS calls require matching `LIGHTFOLD_WX_APP_ID` and `LIGHTFOLD_WX_TOKEN`, or `LIGHTFOLD_TT_APP_ID` and `LIGHTFOLD_TT_TOKEN`. A protected `LIGHTFOLD_REPORT_KEYS` file may be used with a bound project. No credential is issued or refreshed. A local ID binding alone does not prove remote ownership. WeChat ad reports first verify inventory ownership. A failed local validation, expired credential or unavailable metric must remain distinguishable from zero.
