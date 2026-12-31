# Lightfold

[English](README.en.md) · [渠道与工具](docs/channels.md) · [接入示例](docs/integration.md) · [许可](NOTICE.md)

从同一个 HTML5 游戏生成多个渠道包。开发者和 Agent 可以用一套 CLI 查找官方接口、校验参数并读取结构化回执。

**需要 Node.js 22.13+ 和 npm。** 联网时，`npx` 按 npm 的 `@latest` 标签选用 [lightfold-cli](https://www.npmjs.com/package/lightfold-cli) 的最新稳定版，按需下载。本机试用无需账号。随商业游戏分发运行时、SDK 或模板前，请先[确认许可范围](NOTICE.md)。

## 一行接入

在游戏包旁运行，替换成自己的 ZIP、单文件 HTML 或包含 `index.html` 的目录。路径有空格时加引号。

~~~sh
npx -y lightfold-cli@latest "./game.zip"
~~~

**常用就装一次全局命令**，以后直接运行 `lightfold "./game.zip"`。如果你在用 0.44.2 或更早的版本，先执行一次下面的命令来安装更新器。

~~~sh
npm install -g lightfold-cli@latest
~~~

从 0.44.3 起，当前用户可写的 npm 全局安装会在导入、构建、转换或本地复查成功后，自动在后台检查并安装最新稳定版。检查成功后间隔 24 小时，更新完成后下次运行生效。0.44.4 起，联网或安装失败后，最早 15 分钟后再次使用时重试。设置 `LIGHTFOLD_AUTO_UPDATE=0` 可关闭。[更新范围与排错](docs/install.md#upgrade)

没有游戏包时，在空目录运行内置示例。

~~~sh
npx -y lightfold-cli@latest --example
~~~

示例会在 `lightfold-example/delivery/<构建批次>/` 下生成 TapTap、微信小游戏、抖音小游戏、B 站 Toy 的四份 ZIP 和 `report.json`。只做本地构建，不运行游戏代码、不上传。已有输出目录会保留，重跑可加 `--out ./second-build`。

在同一目录运行下面的命令，重新构建示例并查看每个渠道的哈希和警告。四端通过时，`counts.checked` 为 `4`。接入自己的游戏后，请使用终端打印的工程路径。

~~~sh
npx -y lightfold-cli@latest check --root lightfold-example --json
~~~

- **出包后**　查看 `report.json` 的 `items[].warnings`。将 DOM 转绘到 Canvas 的游戏，即使四端都出包，也要检查文字布局、滚动和触控。
- **小游戏画面**　0.44.1 修复了画布拉伸和 CSS `min()` 宽度计算导致的窄栏。升级后请对可信游戏[重新构建并对照四端首帧](docs/install.md#layout-fix)。
- **部分成功**　退出码 2 时保留已生成的包。依赖完整 DOM 的游戏可能需要为小游戏另外导出 Canvas 入口。重跑网页渠道时加 `--to taptap,bilibili --out ./web-only`，每次选一个新目录。
- **给 Agent**　加 `--json`，按 `root` 解析 `manifest` 和 `items[].package`。复查时使用实际返回的目录。只有信任游戏代码时才加 `--verify` 做本地首屏验证。
- **英文输出**　加 `--en` 获取英文目录摘要、调用状态和常见接入诊断。部分官方字段注释与平台返回值保持原文。

## 第一次接口调用

只想试一次接口预演，可以直接在空目录运行。以下示例按 macOS / Linux 的终端语法书写。

~~~sh
npx -y lightfold-cli@latest api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --json
~~~

以下示例使用全局命令。使用 npx 时，把开头的 `lightfold` 换成 `npx -y lightfold-cli@latest`。

~~~sh
lightfold --version
lightfold schema bilibili.toy.update --json
lightfold api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --json
~~~

用 `lightfold --version` 查看已安装的 CLI 版本。需要复现构建时，把每条 npx 命令中的 `@latest` 换成相同版本号，如 `@0.44.1`。

JSON 中的 `version` 指 Toy 契约版本。预演返回 `receipt.state: "planned"`、`executed: false` 和 `requiredOutput: ["preview_url"]`。即使 `./dist` 不存在，参数仍可通过。数字型 ID 会返回 `INVALID_ARGUMENT` 和 `fields: ["id"]`。[安装与排错](docs/install.md) · [首次接入](docs/quick-start.md)

### 上传前检查已有的 TapTap 包

已有游戏 ZIP 时，替换下面的绝对路径即可。需要 PATH 中的 `taptap-cli` 2026.12.25 和可用的系统禁网隔离，无需登录或初始化项目。

~~~sh
lightfold inspect-artifact taptap --file /absolute/game.zip --json
~~~

成功时核对 `receipt.state` 为 `completed`，从 `data` 读取 `entrypoint`、`bytes` 和 `sha256`。检查范围是 `zip-structure-only`。例如，根目录直接放 `index.html` 会返回 `providerCode: INVALID_ARCHIVE_ROOT`，官方要求 `<folder>/index.html`。文件保持原样。[隔离方式与边界](docs/integration.md)

要预先知道调用成功后哪些字段一定存在，查看上面 Toy 预演的 `requiredOutput`。默认预览需要 `preview_url`，改为 `yes:true` 时需要 `id` 和 `status`，实际送审仍需单独授权。21 项发行和构建方法已更新契约摘要。[迁移说明](docs/migration.md) · [OpenGame 与 EasyGame 对照](docs/maintenance.md)

### 从源码运行（可选）

已全局安装的用户可跳过。在 Lightfold 源码目录执行以下命令。

~~~sh
npm ci --ignore-scripts && node bin/lightfold.mjs schema --plannable --json
~~~

用 `node bin/lightfold.mjs` 代替 `lightfold`，或在源码目录运行 `npm install -g --ignore-scripts .`。详见[安装和排错](docs/install.md)与[首次接入](docs/quick-start.md)。

## 发现和调用官方接口

[目录](docs/catalog.md)收录 20 个来源的 877 项定义，含 222 项索引、103 项仅提供输入输出定义、**552 项可调用**。可调用项包括 280 项读取、10 项预检、262 项需显式执行的操作。实际调用前请核对本机工具版本和账号权限。

### 遇到禁用接口时怎么办

Lightfold 提供官方方法的发现、参数校验、单次调用和回执。**调用方选择目标、取得授权、安排步骤并核对结果。** 账号管理员处理登录、签署和权限。游戏后端保管凭据，处理玩家会话、支付与发货。

~~~sh
lightfold schema --status WRITE_DISABLED --json
lightfold schema --blocker platform --json
lightfold schema --blocker merchant --json
lightfold schema taptap.game-service.iap.create-product --json
lightfold schema --risk unknown --json
~~~

先看 `status` 和 `callable`。325 项不可调用的方法在列表里直接显示 `reason`。其中 185 项禁用写入还会给出 `blocker`。

- `platform` 表示当前地区或平台未开放。`contract` 表示请求方式或字段仍待核实。
- TapTap 内购的 11 项商户操作与 2 项沙盒名单变更已分开。创建商品草稿不扣款，但分类查询和商品 ID 回执仍有缺口。已有商品 ID 可另查 `taptap.game-service.iap.get-product-draft`。
- `relatedMethods` 只供另查。微信助手预览会传包，改查 `wechat.ci.preview` 仍要单独核对 `appid`、`projectPath` 和授权。CLI 不会自动切换入口。

### 已有写入与预演

0.41 新增的 8 项调用通过离线验证，7 项需单独确认。0.40 新增的 46 项仍可用。现有 239 项映射写入，详见[接口限制](docs/catalog.md#新增写入)。

先查看 0.41 的方法，再用示例 ID 预演切换已有的支付宝体验版。回执中的 `maySubmit: true` 表示实际切换还需单独授权。

~~~sh
lightfold schema --added 0.41 --json
lightfold schema douyin.bridge.style-check --json
lightfold schema --added 0.40 --json
lightfold schema --blocker contract --json
lightfold schema alipay.minidev.app.set-experience --json
lightfold api alipay.minidev.app.set-experience --input '{"appId":"1234567890123456","version":"1.2.3"}' --dry-run --json
~~~

按 `artifact` 准备文件，按 `fileOutput` 指定必填或可选的新文件。TapTap 在 0.40 新增的 4 个入口只申请短期上传许可，真实传包另有入口。许可仅保存到私有目录，禁止分享。详见[逐平台限制](docs/catalog.md#新增写入)。

### 0.39 · 文件上传与多步骤调用

0.39 增加 24 项映射写入，包括 TapTap 14 项、Poki 5 项、233 乐园 4 项、微信助手本地选择工程 1 项。0.38 增加 161 项。

下例用示例 ID 预演 Poki 替换试玩请求。原生命令会先查游戏，**删除原请求**，再创建新请求。创建失败时旧请求不会恢复。收到部分完成的回执后，先回查平台状态。

~~~sh
lightfold schema --writes --json
lightfold schema --added 0.39 --json
lightfold schema --blocker multi_step --json
lightfold schema taptap.asset-library.upload-image --json
lightfold schema poki.cli.playtest-requests.replace --json
lightfold api poki.cli.playtest-requests.replace --input '{"gameId":"g1","versionId":"v1","requestId":"r1","recordings":2}' --dry-run --json
lightfold schema --added 0.38 --json
lightfold schema --blocker artifact --json
lightfold schema taptap.app.create-draft --json
lightfold api taptap.app.create-draft --input '{"developer_id":"123","app_id":"456","idempotency_key":"draft-example-1"}' --dry-run --json
~~~

上传文件时可用 `--input -` 从标准输入读取 JSON。`file` 用绝对路径，按 `artifact` 核对格式和大小，再比对 `request.artifact.sha256`。执行时只传递核对过的隔离副本。若有 `fileOutput`，按要求为 `resultFile` 或 `qrFile`指定不存在的绝对路径，妥善保管文件。多步调用先看 `request.steps`。失败回执中的 `receipt.completedSteps` 只计已确认的步骤，包含读取。

预演文件上传时请替换下例的两个 ID 和路径，准备一张 PNG，在可写目录中选一个新 JSON 文件名。后续调用需要上传地址或对象键时，预演前就要指定 `resultFile`。省略时，`request.warnings` 中的 `RESULT_FILE_OMITTED` 会列出无法保留的字段。

~~~sh
lightfold api taptap.asset-library.upload-image --input - --dry-run --json <<'JSON'
{"developer_id":123,"app_id":456,"file":"/absolute/icon.png","resultFile":"/absolute/new.json"}
JSON
~~~

对 `writeMode=mapped` 的写入，先读方法的 `input` 和 `requiresSubmitConfirmation`。预演返回命令、字段名和已核验的 HTTP 路径，不回显参数值，请保留原始输入核对目标。取得本次授权后，才可将 `--dry-run` 换成 `--execute --confirm-write <planSha256>`。若 `maySubmit` 为真，须就该影响单独取得授权，再加 `--confirm-submit`。改目标或改参数后重新预演。结果不明时先回查，禁止自动重试。

`--writes` 只列出已归为写入的 447 项。`--risk unknown` 中也可能出现自动下载、清空日志或刷新会话的命令。`--plannable` 仍只筛选 [21 项发行与构建动作](docs/write-dispatch.md)，另有 2 项小红书小工具调用沿用各自的检查。详见[确认机制和回执](docs/catalog.md#新增写入)。

### 0.37 · 查找新增的 26 项读取

~~~sh
lightfold schema --added 0.37 --json
lightfold schema --status READ_ALLOWED --json
lightfold schema --stage schema --json
lightfold schema bilibili.toy.notify --json
lightfold api bilibili.toy.notify --input '{"size":2}' --dry-run --json
~~~

Toy 通知查询固定使用 `--peek`，不会推进提醒进度。先看 `items[].status`，再查具体方法的 `input`、`auth` 和 `output`。`--installed` 只核对本机工具。新增读取中，5 项 TapTap 查询拿到真实账号响应，其余 21 项仅完成离线验证。详见[验证范围](docs/catalog.md#目录分层与新增读取)。

新工程使用 `lightfold.json`、`.lightfold/` 和 `window.Lightfold`，旧工程继续使用原有账本。见[升级说明](docs/migration.md)。

本地对照中，OpenGame 和 EasyGame 各新增发行入口，包含共用的参数与授权检查后，两项目合计净增代码从直接调用官方工具的 270 行降至 237 行。接口改名仍需维护 Lightfold，新增必填信息仍要调用方提供。另一个已有微信 CI 的项目迁移后净增 33 行，仍有行为差异。详见[测量范围和限制](docs/maintenance.md)。

~~~sh
lightfold schema taptap --search h5 --callable --json
lightfold schema taptap.package-management.list-h5-packages --json
lightfold api taptap.package-management.list-h5-packages --input '{"developer_id":"123","app_id":"456","page":2,"page_size":1}' --dry-run --json
lightfold api bilibili.toy.plaza.list --input '{"category":"GAME","size":2}' --dry-run --json
lightfold schema douyin --callable --json
~~~

读取和预检省略 `--dry-run` 即执行。只查可调用的读取接口用 `schema --callable --risk read`。Toy 示例仅预演广场查询。TapTap 示例使用占位 ID。实际查询时替换为自己的 ID，或移除两个 ID 并加 `--root ./game-port` 使用已绑定工程。刚生成的工程没有绑定时会得到 `INVALID_TARGET`。抖音小站是 `douyin.bridge`，抖音小游戏仍走 `toutiao`。详见[接口目录与调用约定](docs/catalog.md)。

### TapTap 版本兼容

目录 **1.0.133** 支持 94 项读取，**1.0.128** 支持 93 项，缺少 `app.list-packages-v2`。两版分别支持 136 和 109 项映射写入，另各有 6 项显式发行调用。第一条命令需要本机 TapTap CLI。后两条用占位 ID 离线预演查询包体和创建 H5 开发版，不会调用平台。

~~~sh
lightfold schema taptap --installed --callable --json
lightfold api taptap.app.list-packages --input '{"developer_id":"123","app_id":"456"}' --dry-run --json
lightfold api taptap.package-management.create-h5-package-version --input '{"developer_id":"123","app_id":"456","h5_package_id":"789","screen_orientation":0}' --dry-run --json
~~~

预演和回执统一使用契约 `version: "1.0.133"`。实际使用旧目录时另有 `installedVersion: "1.0.128"`。6 项发行调用仅做禁网验证。见[字段差异及版本检查](docs/catalog.md#taptap)。

微信 `miniprogram-ci` 2.1.31 可从 PATH 或本机缓存用于离线编译，两种安装方式都要通过 SDK 文件校验。

### 第三方工具如何接入

先安装[对应官方工具](docs/catalog.md)，再选一条命令预检 ZIP。缺工具会返回 `MISSING_TOOL`。Lightfold 仅选择本地检查，核对回执、文件大小与 SHA-256。TapTap 和 233 检查 ZIP 结构，小红书检查文件。B 站 Toy 没有对应的 ZIP 预检。

~~~sh
lightfold inspect-artifact leyuan.cli --file /absolute/game.zip --json
lightfold inspect-artifact redminitool --file /absolute/game.zip --json
~~~

~~~sh
lightfold schema --callable --risk read --search identity --json
lightfold schema --callable --risk preflight --search h5-zip --json
lightfold schema redminitool.preview --json
~~~

按 `providers[].identityMethod` 发现身份查询，按 `accepts.field` 传入 ZIP。方法详情用 `output`、`outputCoverage` 和 `inputSources` 说明返回字段及下游参数来源。预演只返回计划。调用方决定如何衔接步骤，何时取得授权。见[第三方接入示例](docs/integration.md)。

### 小红书小工具与小游戏

`schema xhs` 覆盖两个产品。小工具可直接校验原始 H5 ZIP，无需初始化 Lightfold 工程。先按[工具版本与路径](docs/catalog.md#小红书)准备官方 CLI。把下面的文件路径换成自己的绝对路径。

~~~sh
lightfold schema xhs --callable --json
lightfold api redminitool.docs.get --input '{"topic":"h5.zip"}' --json
lightfold api redminitool.upload-check --input '{"file":"/absolute/path/game.zip"}' --json
lightfold schema xmc --json
~~~

`upload-check` 在本机检查文件，成功时返回 `executed: true`、`data.scope: "file-only"` 和 `data.sha256`。如果返回 `INLINE_SCRIPT`，请把入口中的启动代码移到包内 JS 文件，再用 `<script src="./boot.js"></script>` 加载。小工具账号操作需要原生项目已开启 Agent 托管且已有文件授权。

小红书小工具的以下两项写入沿用独立的执行规则，分别是 [`redminitool.upload` 上传 ZIP 和 `redminitool.preview` 创建手机预览](docs/catalog.md#上传与手机预览)。两项都要用 `--root` 指定原生项目。用 `--dry-run` 在本机检查参数，每项获得授权后改用 `--execute`。预览返回本机二维码文件路径。两项都不会修改作品资料、提审或发布。

[编辑或提审已有作品](docs/catalog.md#编辑和提审已有作品)请查 `xiaohongshu.minitool.edit` 和 `xiaohongshu.minitool.submit`。用 `input.project` 指定托管工程绝对路径，并提供 `appId`。这两项使用映射写入的确认流程。

小游戏[官方接入说明](https://miniapp.xiaohongshu.com/doc/DC102989)仍标明暂不支持接入，`xmc` 仅执行帮助和版本查询。

### B 站小游戏、Poki、233 乐园、支付宝小游戏和快游戏

直接从 `schema` 查五个平台。去掉末行的 `--dry-run`，已安装的 Poki CLI 会用示例 ID 本地校验查询。保留 `validateOnly`，不会发起线上收入查询。

~~~sh
lightfold schema bili-sgame --json
lightfold schema poki.cli.data --callable --json
lightfold schema leyuan --callable --json
lightfold schema alipay --json
lightfold schema quickgame.qg.build --json
lightfold schema --risk preflight --callable --json
lightfold api poki.cli.data.run --input '{"name":"game-earnings","teamId":"demo-team","gameId":"demo-game","lastDays":7,"validateOnly":true}' --dry-run --json
~~~

用 `bili-sgame` 查 B 站小游戏，`bilibili.toy` 查 Toy。二者独立授权。支付宝和快游戏编译使用各自的原生工程，233 检查 H5 ZIP 结构。按方法详情的 `rootMode`、`auth` 和 `callable` 决定下一步。见[工具版本、命令和限制](docs/catalog.md#五个平台的调用边界)。

### 微信小游戏和抖音小游戏

首次接入可以先离线查看下面的示例。微信使用示例 AppID。去掉 `--dry-run` 前，请检查方法的 `auth`、`rootMode` 和 `input`。

~~~sh
lightfold schema wechat --callable --json
lightfold schema toutiao --callable --json
lightfold schema toutiao.dymg.game.game-list --json
lightfold api toutiao.dymg.game.game-list --input '{"pageIndex":1,"pageSize":20}' --dry-run --json
lightfold api wechat.api.open-api-mgnt.get-api-quota --input '{"appId":"wx0123456789abcdef","cgi_path":"/datacube/getgameanalysisdata"}' --dry-run --json
~~~

微信助手、微信编译工具和微信服务端使用不同入口。抖音小游戏的 IDE、dymg 和服务端也分别检查身份。账号级查询省略 `--root`，报表授权过期会停止。详见[工具版本、授权与参数](docs/catalog.md#小游戏调用)。

## 原有快捷查询

`lightfold channels --json` 列出 14 个构建目标。`lightfold native --json` 列出原有快捷查询覆盖的 6 个渠道，共 15 个动作。两者都不联网。平台鉴权由官方工具或包外服务端凭据完成。

~~~sh
lightfold schema taptap.versions --json
# 以下查询需授权，请替换示例 ID
lightfold native taptap versions --dev-id DEV_ID --app-id APP_ID --json
lightfold native wechat ads --app-id WX_APP_ID --days 7 --json
~~~

直接传完整 ID，或用 `--root ./game-port` 读取可信工程绑定，二者不可混用。已有工程内可省略 `--root`。ID 为字符串，参数以 `schema 渠道.动作` 为准。日期按北京时间计算，默认截至昨天共 7 天。`dryRun` 仅指官方工具校验，可能联网。请勿把口令、令牌或上传密钥放入参数、工程或游戏包。

在 Node.js 项目中[安装本地依赖](docs/install.md)后即可导入。动态接口用 `catalog` 和 `invoke`。下例可保存为 `plan.mjs`，运行 `node plan.mjs`。

~~~js
import { catalog, invoke } from 'lightfold-cli'
const method = await catalog('bilibili.toy.update')
const input = { id: '101', path: './dist', yes: false }
const { executed, receipt } = await invoke(method.name, { input, dryRun: true })
console.log(receipt.state, executed, receipt.contractSha256 === method.contractSha256)
~~~

应输出 `planned false true`。旧版快捷查询使用单独的 `schema`、`query` 接口，实际读取需先授权并提供两个 ID。

~~~js
import { capabilities, schema, query } from 'lightfold-cli'
const inventory = capabilities()
const spec = schema('taptap', 'versions')
const { DEV_ID: devId, APP_ID: appId } = process.env
if (devId && appId) await query('taptap', 'versions', { devId, appId })
~~~

快捷查询的返回格式与 0.27 一致。调用失败时 CLI 返回 `{ok:false,code,error,fields?}`，JS 抛出含 `code` 的异常。CLI 退出码 0 表示调用完成，1 表示输入或调用失败，2 表示有阻断或只取得部分结果。加 `--json` 后从 stdout 读取一份 JSON，诊断信息走 stderr。

发布计划中的 `blockers[]` 为每项阻断提供 `code`、`fields` 和 `message`。例如 `MISSING_TOOL` 表示缺少工具，`INVALID_TARGET` 表示需核对绑定，`UPLOAD_KEY_REQUIRED` 表示缺少可用的上传密钥。预检还需核对 `account`、`check` 和 `eligible`。本地 `data` 查看正式记录截至昨天，预览记录截至今天，比较时指定相同的 `--end` 和 `--days`。

## H5 工程和底层工具

~~~sh
lightfold ./game.zip --json
lightfold check --root ./game-port --verify --json
lightfold publish --root ./game-port --to taptap --json
~~~

未绑定账号的工程运行上述 TapTap 计划会退出 2。检查 `results[].blockers` 中的 `INVALID_TARGET` 和 `MISSING_TOOL`。

支持 ZIP、单个 HTML 和包含 index.html 的目录。默认尝试 TapTap、微信小游戏、抖音小游戏、B 站 Toy。输出 `game-port/delivery/` 下的渠道包及 `report.json`，原始文件不变。`--verify` 会用本机 Chrome 执行游戏并采集首帧，只对可信游戏使用。模拟首帧不能证明真机运行。

| 入口 | 范围 |
|---|---|
| `connect`、`access` | 本地绑定与权限。显式 `--discover` 只读查找作品，`--setup` 下载工具 |
| `build`、`convert`、`check` | 构建、导出、预检。`--official` 检查深度按渠道返回 |
| `publish`、`history`、`reconcile` | 默认只生成计划。`publish --official` 执行预检。上传须单独授权并显式传 `--to` 和 `--execute`，无自动提审和上线 |
| `preview`、`debug` | [抖音开发者工具](docs/douyin-ide.md)的预览与调试。创建远端预览需要单独授权 |
| `smoke`、`play-mini` | 采集浏览器或[模拟宿主](docs/play-mini.md)的画面，接受调用方提供的输入路线 |
| `ads status`、`ads audit` | 检查 SDK、广告位和事件链，静态检查不会产生发奖证明 |
| `data tools`、`data --online` | 绑定信息或平台数据。联网结果保留各端原始口径，不写本地日报 |
| `data import`、`settle`、`income-proof` | [日报和账单](docs/data.md)导入、对账及差额。预览数据独立，未知收入保留为空 |

抖音小游戏使用 `toutiao`，互动小站使用 `douyin`。渠道交接、版本开发包、平台审核与正式发布是不同状态。单个命令的参数可用 `lightfold schema publish` 或 `lightfold publish --help` 查询。

[使用与许可](NOTICE.md)
