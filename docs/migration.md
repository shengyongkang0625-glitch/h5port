# 0.44.0 → 0.44.1

使用 `npx -y lightfold-cli@0.44.1` 或升级全局包。已有游戏无需改配置。请[重新构建小游戏包](install.md#layout-fix)，以使用新的画布比例、网格居中、CSS 长度计算和按钮装饰绘制逻辑。构建摘要会列出有警告的渠道。文件路径错误时，提示会保留 npx 前缀。

Use `npx -y lightfold-cli@0.44.1` or update the global package. Existing projects need no configuration edits. [Rebuild mini game packages](install.md#layout-fix) to pick up fixes for canvas proportions, grid centering, CSS lengths and button decorations. The summary lists targets with warnings. File recovery hints keep the npx prefix.

# 0.43.0 → 0.44.0

通过 npm 安装 `lightfold-cli@0.44.0`。全局命令仍为 `lightfold`。使用 `--en` 切换首次构建、目录摘要、常见错误和计划提示。JSON 保留契约摘要、方法名和官方业务值。按实际返回的 `root` 解析报告和文件路径。首次构建失败的渠道会提供 `code`，例如 `CANVAS_REQUIRED`。

## 0.44 upgrade notes

Install `lightfold-cli@0.44.0` from npm. The command remains `lightfold`. Use `--en` for local intake, catalog summaries and common errors. Method names, contract hashes and provider data are preserved. Resolve relative files from the actual `root`. Blocked build targets have a `code` such as `CANVAS_REQUIRED`.

# 0.42.0 → 0.43.0

新增 `taptap.cli.check-h5-package`，可通过 `inspect-artifact taptap` 检查现有 ZIP。旧目录 876 项的执行权限不变。缓存契约的调用方须刷新 `schema --plannable --json` 返回的 21 个摘要。其余 530 项可调用方法的摘要不变。

预演增加 `requiredOutput`。微信 CI 预演现在也会拒绝相对的工程路径和二维码目的路径。小站两条打包命令传 `out` 时，成功响应必须有本机文件证据。已识别的 CLI 方法在参数或确认检查失败时可返回 `rejected`。解析失败仍可能没有回执。[调用约定](write-dispatch.md)

## 0.43 upgrade notes

The new `taptap.cli.check-h5-package` preflight is available through `inspect-artifact taptap`. All 876 previous entries retain their permissions. Refresh the 21 digests returned by `schema --plannable --json`. The other 530 callable digests are unchanged.

Plans include `requiredOutput`. WeChat CI plans now reject relative project and QR output paths. Both Douyin Site pack calls verify an explicit `out` on disk. The CLI can return `rejected` for invalid method arguments or missing confirmation. Parsing errors can still lack a receipt. [Dispatch contract](write-dispatch.md#english)

# 0.41.0 → 0.42.0

551 项可调用方法的契约摘要与权限保持不变。325 项不可调用的方法在列表中增加 `reason`。若按 `blocker` 筛选，请刷新目录。新增 `merchant` 和 `platform`，TapTap 内购移出 `payment`，B 站制码移到 `contract`。`--added` 仍只统计新增调用，本版没有新增调用。详见[目录](catalog.md#新增写入)。

## 0.42 upgrade notes

All 551 callable methods retain their contract digests and permissions. The 325 unavailable methods now expose `reason` in lists. Refresh any cached blocker filters. New values are `merchant` and `platform`. TapTap IAP moved out of `payment`, and Bilibili QR generation moved to `contract`. `--added 0.42` returns no new calls. See the [catalog](catalog.md#mapped-writes).

# 0.40.0 → 0.41.0

原有 543 项可调用方法的契约摘要保持一致。用 `lightfold schema --added 0.41 --json` 查 8 项新增调用。授权、目标选择、后续操作和结果核对由调用方负责。私有文件应保存在游戏工程外。所有新增写入只作系统断网验证。

## English upgrade notes

All 543 previously callable methods retain their contract digests. Inspect the eight additions with `lightfold schema --added 0.41 --json`. The caller owns consent, target selection, follow-up and reconciliation. Keep private files outside game projects. Write tests used OS-level network isolation.

# 0.39.0 → 0.40.0

原有 497 项可调用方法的契约摘要保持不变。用 `lightfold schema --added 0.40 --json` 查 46 项新增调用。其中 19 项需要单独授权。按 `fileOutput` 选择新文件的格式、目录和权限，预演前就要确定结果路径。不得把 TapTap 表单、分享链接、图片或下载内容写入日志。多步骤请求结果未知时，先回查原生状态。

## 0.40 upgrade notes

All 497 previously callable methods retain their contract digests. Run `lightfold schema --added 0.40 --json` for 46 new bindings. Nineteen need separate approval. Inspect `fileOutput` and choose a fresh path with the required format and permissions before planning. Keep upload forms, share links, images and downloads out of logs. Reconcile unknown outcomes before any retry.

# 0.38.0 → 0.39.0

原有 473 项可调用方法的契约摘要保持不变。用 `lightfold schema --added 0.39 --json` 查看 24 项新增映射。文件输入、输出位置和目标都要在预演前确定。请检查新契约后重新生成计划。`leyuan.cli.game.arraign` 从仅预演改为可显式执行，必须明确游戏和版本并单独确认提审。测试码由 `leyuan.cli.game.test-qrcode` 独立生成。详见[文件与多步骤调用](catalog.md#新增写入)。

## 0.39 upgrade notes

All 473 previously callable methods retain their contract digests. Inspect the 24 additional bindings with `lightfold schema --added 0.39 --json`. Set input files, output destinations and targets before planning. Regenerate plans after checking the updated schemas. `leyuan.cli.game.arraign` now accepts explicit execution for one game and version with separate submission approval. Request a test code separately through `leyuan.cli.game.test-qrcode`. See [files and multi-step commands](catalog.md#mapped-writes).

# 0.37.0 → 0.38.0

原有 312 项调用保留原来的授权和执行方式。改用 `schema --writes` 获取写入全集，`--plannable` 仍只覆盖原有的 21 项发行与构建动作。原先禁用的 424 项中有 161 项可通过 CLI 显式执行。不要把 `callable` 作为自动执行的许可。请核对 [新增写入的确认和回执](catalog.md#新增写入)。

## 0.38 upgrade notes

All 312 existing methods retain their execution rules. `schema --writes` covers all write candidates. `--plannable` still selects 21 release and build operations. Check [mapped write approvals and receipts](catalog.md#mapped-writes) before enabling any of the 161 newly callable methods. Do not use `callable` as authorization.

# 0.36.2 → 0.37.0

- `lightfold init --example` 在 `lightfold-example/` 创建示例。新工程配置使用 `lightfold.json`，状态使用 `.lightfold/`。旧工程可原地打开，沿用旧文件 `h5port.json` 和已有的 `.h5port/` 账本。不会自动重命名、复制密钥或合并账本。同一目录发现两份配置或两份状态时先核对备份和绑定，再保留一套。
- 新代码使用 `window.Lightfold`、`lightfold.js`、`lightfold:start` 和 `lightfold:finish`。构建器检测到旧源码直接使用旧 SDK 名称、事件或宿主模块时启用兼容。动态拼接的名称需自行核对。已登记的抖音事件 ID、用户身份存储键和 TapTap 幂等键保持不变。
- 推荐环境变量前缀 `LIGHTFOLD_`。旧 `H5PORT_` 仅作回退。请成组切换同一平台的 ID、令牌和有效期，避免混用。已有工具缓存仍可读取。微信和抖音的 20 项服务端调用因授权字段改名需要刷新 `contractSha256`。
- 旧的 286 个调用名保留。用 `lightfold schema --added 0.37 --json` 获取本次新增的 26 项读取。查看[目录分层与核验范围](catalog.md#目录分层与新增读取)。

## 0.37 upgrade notes

New projects use `lightfold.json` and `.lightfold/`. Earlier projects keep their ledger. Resolve duplicate manifests or state directories before continuing. The runtime exposes `window.Lightfold` and `lightfold:start` / `lightfold:finish`. Direct legacy references enable compatibility aliases. Review any dynamically constructed references. Registered event IDs and persistent identity keys are unchanged.

Use `LIGHTFOLD_` environment variables, switching each platform’s credentials together. Refresh cached contracts for the 16 WeChat and four Douyin server methods. All 286 prior method names remain available. See [catalog changes and evidence](catalog.md#english).

# 0.36.1 → 0.36.2

- 刷新缓存的 TapTap Schema 和契约摘要。随包目录升级到 1.0.133，兼容已核验的 1.0.128。命令名不变，两版均支持 83 项读取和 6 项显式发行调用。旧版实际调用返回 `installedVersion`。详见[字段变化](catalog.md#taptap)。
- 创建小游戏开发版时，`package_version` 的三段数字均须在 0–999 内且无多余前导零。执行后若返回 `OUTCOME_UNKNOWN`，先回查官方结果，不自动重试。
- 微信离线编译在 PATH 和本地缓存中执行相同的 SDK 校验。已安装 2.1.31 的开发者可运行 `lightfold schema wechat.ci --installed --json` 核对。

# 0.36.0 → 0.36.1

- TapTap 新增[已核验目录 1.0.133 的只读兼容](catalog.md#taptap)。请用 `schema taptap --installed --callable --json` 确认实际可用的方法。

- 重新读取 `wechat.ci.preview`、`wechat.ci.upload` 的 Schema 和契约摘要。支持更多编译和预览参数，结果可包含 `pluginInfo`。已有图片预览仍是默认值。预览输出前置条件由 `new-png-destination` 改为 `new-qr-destination`。
- CLI 只向未占用的绝对路径写入校验后的预览文件。SDK 可能已经创建远端预览，保存失败返回 `unknown` 时先核实结果。不要自动重试。详见[单次调用](write-dispatch.md)。

# 0.35.0 → 0.36.0

- 21 个发行和本机构建接口的详情增加 `cli.receipt`。请刷新缓存的契约摘要。命令名、执行开关、提审确认和读取接口范围均保留。
- 抖音 IDE 执行前额外核对子命令帮助。同一版本修改帮助也可能得到 `SCHEMA_CHANGED`。先核实本机工具，禁止跳过检查或自动重试。
- `link` 和 `preview_url` 只接受经过滤的 HTTPS 字符串。窗口预览单独读取 `debugQrCodeSchema`。错误码和链接同时出现、Toy 更新回执 ID 冲突或缺失必要字段时，不再判为成功。检查 `receipt.state`，已发出的请求可能产生远端结果。

# 0.34.0 → 0.35.0

- 原有 18 个宿主契约现支持直接从 CLI 执行，另开放 3 个抖音小站本地转换或打包动作。用 `schema --plannable` 单独查看。目录总数不变，`--callable` 增至 286 项。请刷新契约摘要。
- 仅查看时传 `--dry-run`。CLI 的 `--execute` 会调用官方工具，可能产生实际写入。可能提审的命令还需 `--confirm-submit`。不得把上版失败的命令批量重放。详见[单次调用](write-dispatch.md)。
- 既有 JS 的 `invoke` 不会因升级自动改走官方写入，显式注入的宿主仍可用。CLI 新增的投影回执与原来的 JS 宿主回执不同。

# 0.33.0 → 0.34.0

- 用 `schema --plannable` 查找 18 条[宿主执行契约](write-dispatch.md)。CLI 对这些动作仅接受离线计划。既有 `--callable` 和小红书的授权范围保持不变。
- 13 条旧目录记录新增经核准的宿主映射，输入收窄为已支持的字段，另补 5 条记录。请重新获取方法详情。分开处理传输状态与平台结果。
- Node 主包和零依赖辅助包均提供 `prepareWrite` 与 `dispatchWrite`。原有微信模块导出保持可用。

# 0.32.0 → 0.33.0

- 新增 `inspect-artifact` 和 Node 接口 `inspectArtifact`，按平台与文件类型选择唯一的本地预检。原有 `schema` 和 `api` 调用不变。详见[接入示例](integration.md)。
- 微信离线编译的 `excludedExtensions` 输出声明修正为按扩展名计数的对象，与既有返回值一致。使用该方法的调用方应重新获取方法摘要。
- 微信 SDK 兼容辅助模块仅用于 Node 宿主。使用方继续自行安装微信 SDK 并控制执行权限。

# 0.31.3 → 0.32.0

- 预演返回 `executed: false`、`resultPath: null`，预期结果路径移至 `plannedResultPath`。已执行调用的 `data` 和结果路径保持不变。
- 方法详情的 `contractSha256` 包含 Lightfold 的输出契约和权限等字段。原 `catalogSha256` 保留上游快照的含义。缓存调用契约请使用前者。
- 三条新增只读身份查询通过 `providers[].identityMethod` 发现。检查 `authenticated`，抖音小站还要检查 `accessGranted`。缺工具、格式异常和缺登录须分别处理。
- 所有可调用接口提供输出结构。开放对象只说明已知字段，保留未声明的官方字段。详见[第三方接入](integration.md)。

# 0.31.2 → 0.31.3（本地补丁）

`redminitool.upload-check` 和 `redminitool.upload` 都会检查 ZIP 入口。内联可执行脚本会触发 `INLINE_SCRIPT`。移至包内 JS 后重新核对摘要。小工具读取现在区分 `API_REJECTED`、`INVALID_RESPONSE` 和 `REQUEST_FAILED`。查询失败时保留未知状态。

# 0.31.1 → 0.31.2（本地补丁）

原有读取和预检调用不变。`schema --callable` 现在包含 2 项高风险写入。只做查询的脚本请用 `--callable --risk read`。

新增可执行的[小工具 ZIP 上传和手机预览](catalog.md#上传与手机预览)共用 `api`。两项均须用 `--root` 指定原生项目，并在本机预演 `--dry-run` 和明确授权后的 `--execute` 之间二选一。省略两者返回 `EXECUTE_REQUIRED`。`invoke` 对应 `dryRun: true` 或 `execute: true`。预览不提审、不发布。线上结果未知时不自动重试。

# 0.30 → 0.31

`schema xhs` 新增[小红书小工具与小游戏](catalog.md#小红书)。现有工程、渠道 ID 和构建目标不变。小工具文件校验接受绝对路径，账号查询使用 `--root` 指定原生项目。未开启托管时停止账号操作。目录过滤器 `--search` 新增匹配来源名称和工具名。

# 0.29 → 0.30

保留原有方法和构建目标，无需改动游戏配置。`schema bilibili` 会同时列出 Toy 和 B 站小游戏。只检查某一类时用 `schema bilibili.toy` 或 `schema bili-sgame`，避免未安装另一款工具影响退出码。按 `providers[].prefix` 区分 CLI 与文档来源。`native` 和 `channels` 的原有动作保留，新增 `discovery` 提示完整目录。`preflight` 包括编译、包结构和查询校验，结果字段因方法而异。详见[接口目录](catalog.md)。

# 0.28 → 0.29

保留原有方法名、15 个快捷查询及工程绑定。一个渠道现在能对应多个工具，读取 `providers` 时使用 `prefix` 做唯一键，`channel` 仍为游戏渠道。跨来源目录可能返回 `origin: "mixed"`。只想发起查询的调用方请同时使用 `--callable --risk read`，本地编译单独标为 `preflight`。新增入口见[动态目录](catalog.md)。

# 0.27 → 0.28

新增 [动态目录和只读调用](catalog.md)。保留旧命令、工程绑定和查询结果，没有数据库迁移。`lightfold schema --json` 的 `queries` 仍为旧版 15 个快捷查询，新增 `providers`、`total` 供调用方发现完整目录。Toy 和抖音小站官方方法分别使用 `bilibili.toy`、`douyin.bridge` 前缀，旧 `bilibili.stats` 和 `douyin.status` 仍可使用。

# 0.26 → 0.27

保留 `native --json`、`capabilities()`、`query()` 和平台原生返回值。新增 `schema` 查看接口。无需迁移原始游戏包。已有项目先保留原目录，避免用新包直接覆盖旧包。

| 0.26 入口 | 0.27 边界 |
|---|---|
| `init`、`check --verify` 的 HTML 比较页及评分 | 读取 `report.json` 和可选 PNG。截图、日志与结果供调用方分析 |
| `playtest`、`explore`、`earn`、`ads verify --apply` | 游戏自行接入 SDK，`smoke`、`play-mini` 接受外部指定的动作。删除自动寻路、业务插装和代发奖励 |
| `create`、`ship`、`copyright`、`listing`、`ai` | 游戏创建、材料与编排移交外部工具。核心保留 `init`、`build`、`check`、`publish` |
| `hub dy-auth`、`hub accounts` | `dy-auth status`、`connect --discover`、`access`、`data tools` |
| `hub`、`duty`、`portfolio`、`recommend`、`estimate`、`ops` | 移除工作台、调度、活动策略及分析建议。调用方按工程使用 `native`、`data`、`reviews`、`history` |
| `ads income`、`money`、`clearing`、`data --html` | 使用 `data`、`settle`、`audit-income`、`income-proof` 读取数据及核对差额 |
| `serve`、`demo`、`collect`、`depot` | 不再提供常驻命令或模拟经营环境。由调用方提供网关 |

新构建的 SDK 仅保留广告开关，不再读取公告或积分倍率。旧工程依赖这两个字段时，应先迁移到自己的配置服务。发球和比赛胜负等特定玩法事件由游戏自行上报，抖音适配器只转发通用事件。

已移除的命令会失败，不会生成替代工程。旧数据库中的历史回执和业务表不会主动删除。旧自动奖励配置不能沿用广告开启凭据。请保留原项目，先关闭本地开关，再用未插装原包在独立目录接入手写 SDK 并重新核验。升级前的旧包与 API 仍有不同的权限边界。

The CLI keeps the 0.26 native JSON response shape. Read the manifest and optional screenshots in place of the old comparison page. Move announcements, score multipliers and game-specific events into your own code before rebuilding. External callers own orchestration, dashboards, scheduling, gameplay and reward policy. Existing automatic reward proofs cannot enable ads in the new core. Keep the original project and recheck a fresh SDK integration in a separate directory.
