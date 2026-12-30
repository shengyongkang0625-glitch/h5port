# 单次发行调用 · CLI

0.35 起把 18 个原有发行动作和 3 个抖音小站构建动作开放给 CLI。调用方只需调用命令和解析 JSON。Lightfold 不串联发行步骤，不选择作品、批准审核或安排上线。

~~~sh
lightfold schema --plannable --json
lightfold schema bilibili.toy.update --json
printf '%s' '{"id":"101","path":"./dist","yes":false}' | lightfold api bilibili.toy.update --input - --dry-run --json
~~~

上例只验证参数。计划不会读取包体、密钥或账号，不会发起官方调用。使用方法详情中的 `input`、`auth`、`preconditions` 和 `cli`。用 `schema 渠道 --installed --plannable` 核对可信安装。TapTap 快捷命令和抖音 IDE 子命令帮助会在执行前另行校验。

在方法详情读取 `cli.receipt`。用 `path` 定位状态，`plan`、`success` 和 `failure` 声明该动作的状态值。执行时核对进程退出码、`ok`、`executed`、`receipt.method` 和状态，再从 `data` 取所需字段。早期参数错误可能缺少回执。

1. 核对实际目标、文件摘要、版本和档期，取得该次操作授权。把同一命令中的 `--dry-run` 改为 `--execute` 才会调用官方工具。切勿自动重放上一个版本被拒绝的命令。
2. 若计划返回 `maySubmit:true`，还须独立取得送审授权，再加 `--confirm-submit`。例如 Toy 应先预览，用户核对预览后把 `yes` 改为 true，重新检查计划再确认。小站移动端即使只调用 upload 也可能送审。确认标记只能来自用户授权。
3. 读取 `data` 内的已声明字段和 `receipt`。字段未返回时保持未知。不要向日志或公共页面转发预览链接。应用需要自行保管回执，并从平台检查版本与审核结果。

| 状态 | 含义 |
| --- | --- |
| `planned` | 参数预演，`executed:false`，尚未验证账号或本地文件 |
| `dispatched` | 工具回传可识别结果，需核对版本归属和审批状态 |
| `handoff` | 收到待用户确认的投稿页地址，用户仍须在平台操作 |
| `rejected` | 执行前检查失败或 SDK 已明确拒绝。检查 `code`、`fields` 和可选平台错误码 |
| `unknown` | 可能已写入，先回查。超时、断开、进程异常退出或无完整回执时均禁止自动重试 |

CLI 返回非零时先检查 `ok:false` 和 `code`。早期参数错误可能没有回执。即使 `providerExit:7` 也不能跳过成功和交接状态检查。程序不回显官方 stderr。若上层主动杀进程且没有 JSON，请按结果未知处理。在 Unix 上应通过独立进程组终止整棵进程树。

## 如何读成功字段

`input.properties.<字段>.absolutePath` 为 true 时传绝对路径。在 21 个方法的 CLI 计划中，`cli.receipt.planRequiredOutputPath` 指向 `requiredOutput`。它列出本次成功时 `data` 中必须存在的字段。空数组表示没有单个固定必填字段，仍须核对 `output.anyOf`、退出码和回执。Node 自定义宿主继续自行保管结果。

- TapTap H5 上传要有 `h5PackageId` 和 `h5VersionId`。缺少可选 `artifactId` 时保持未知。小游戏解析要求 `miniAppArtifactId`、`taskId`、`phase=ready`、`parseStatus=success`。
- 抖音 IDE 路径预览和上传要求 HTTPS `link`，窗口预览要求 `debugQrCodeSchema`。Toy 预览要求 `preview_url`，送审分支要求 `id` 和 `status`。更新参数的 ID 仍须用字符串。
- 抖音小站 `pack` 和 `pack-pc` 传 `out` 时核对新文件、ZIP 文件头、大小及摘要，返回 `data.artifact.bytes` 和 `sha256`。这一步不解压或验证内容。未指定 `out` 时不猜测文件位置。

## 官方工具与必要输入

| 目录前缀与基线 | 方法和边界 |
| --- | --- |
| `taptap.cli` · 2026.12.25 | `upload-h5-package` 上传并创建 H5 开发版。上传目录要显式传 `screen_orientation`。传给 `upload-mini-app-package` 的小游戏包只会解析。两者的文件和 `submit-review` 的 `data_file` 均相对受信工作目录，禁止路径越界。提审指向当前草稿，先核对快照、预检、包体绑定、协议和档期。资料可能约定过审即上线。 |
| `taptap.package-management` · 1.0.133 / 1.0.128 | `create-h5-package-version` 使用已解析 H5 包体，避免与已有创建动作重复。`get-mini-app-artifact-preview-url` 生成小游戏自测 URI，关闭函数采集。`submit-mini-app-package` 只创建不分包的开发版。`package_version` 是三段 0–999 的十进制整数，各段无多余前导零。长整型 ID 可用十进制字符串。 |
| `wechat.ci` · 2.1.31 | `preview` 生成二维码，`upload` 上传指定版本。微信 SDK 和上传私钥路径由宿主注入，禁止放在 `input`。 |
| `wechat.helper.onboarding.api` · 0.1.57 | `submit_version_by_agent` 提审所选版本。传绝对 `workspace`、已选 `version_key`、已保存的 `version_update_desc`。须核对工作区的 AppID 和版本，关闭工具自动更新，按官方要求处理承诺函。`skipped` 表示未发起。 |
| `toutiao.ide` · 0.0.1 | 抖音小游戏 `upload` 用项目绝对路径、版本、通道上传测试版。`create-preview-qrcode` 用项目路径，`preview` 用窗口 ID。没有核实可调的小游戏提审命令，按[官方说明](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/game-engine/rd-to-SCgame/unity-game-access/packaging-release/sc_publish)在版本管理中提交。 |
| `bilibili.toy` · v0.9.2 | `create` 和 `update` 均带包，更新必须有明确的字符串 ID。官方 JSON 模式默认预览，只有传 `yes:true` 才提交审核。密码访问方式未接入。 |
| `douyin.bridge` · 1.3.1 | `check`、`pack`、`pack-pc` 可在本机生成文件，需可信工程和显式执行。抖音小站 `upload` 可能采集首屏并送审，修改标题或封面时须指定 `task` 或 `new:true`。`upload-pc` 必须提供 `pc-package`。`real-device-preview` 使用正整数任务 ID。`publish` 只交接投稿页，退出码 7 仍需本人操作。 |

安装与版本匹配的官方工具，确保 PATH 中的程序在调用目录和项目外。命令在当前工作目录执行，所有路径均按该目录解释。预览图片和显式输出文件使用未占用的绝对路径。微信上传与预览使用外部 `miniprogram-ci` 2.1.31 或本机核验缓存。通过环境变量 `LIGHTFOLD_WECHAT_KEY_PATH` 指定工程外上传私钥文件的绝对路径。不要把密钥内容放进命令、游戏包或配置。CLI 在隔离进程调用 SDK。项目需含 game.js、game.json，若项目已有 AppID，必须匹配。

微信上传和预览可传 `threads`、`useCOS` 和 `setting` 中的 11 个布尔选项，例如 `useProjectConfig`。用 `lightfold schema wechat.ci.preview --json` 查看范围。预览还支持 `scene`、`pagePath`、`searchQuery`、`bigPackageSizeSupport`。SDK 2.1.31 会将预览的 `version` 固定为 `0.0.1`，上传时仍需指定版本。

~~~sh
lightfold api wechat.ci.preview --input '{"appid":"wx0123456789abcdef","projectPath":"/absolute/game","setting":{"useProjectConfig":true},"threads":2,"scene":1011,"qrcodeFormat":"base64","qrcodeOutputDest":"/absolute/new-qr.txt"}' --dry-run --json
~~~

`qrcodeFormat` 支持 `image`（默认）与 `base64`（Data URI），不支持 `terminal`。为 `qrcodeOutputDest` 选择工程外的新路径，CLI 验证 PNG 或 JPEG 文件格式后独占创建，不在 JSON 中打印预览码。使用 Node 宿主直接调用 SDK 时由宿主管理文件。CLI 的 `pluginInfo` 只保留可识别的 `pluginProviderAppid`、`version`、`size`，不转发进度日志。

TapTap 快捷命令和生成接口返回的字段不同。缺少必要标识、产物或版本与请求不符、预览 URI 不可用时，按 `OUTCOME_UNKNOWN` 回查，勿自动重试。按实际字段读取 `h5VersionId`、`h5PackageId`、`taskId`、`miniAppArtifactId` 或 `version_id`、`artifact_id` 等。不要互换产物、包体和开发版本编号。上传成功后仍须核验绑定。遇到 `boundMainPackage:false` 先处理包体绑定，不能把当前草稿当作本次新版本提审。

## 可选 Node 接口

旧版 `lightfold-interop` 的 `prepareWrite` 和 `dispatchWrite` 仍供已有宿主使用。Node 的 `invoke` 继续要求显式提供 host，不会因升级直接执行新开放的写入。通道自行处理裸结果和隐私。CLI 调用方无需安装辅助包。

## English

Use `lightfold schema --plannable --json` to discover 21 operations. Inspect the full method name to get its input, required tools, confirmation conditions and output fields. Install the official tools outside the project. Pipe a single JSON object via `--input -` as shown above. A dry run checks parameters offline. It does not inspect the files or authenticate.

For each of the 21 CLI plans, read `requiredOutput` at the path named by `cli.receipt.planRequiredOutputPath`. These fields must be present under `data` after a successful CLI dispatch. An empty list can still have alternatives under `output.anyOf`. Respect `absolutePath` on input fields. Toy preview needs `preview_url`, submission needs `id` and `status`. The Douyin IDE path calls require an HTTPS `link` and the window call needs `debugQrCodeSchema`. TapTap H5 requires both `h5PackageId` and `h5VersionId`. Treat an omitted `artifactId` as unknown. For Douyin Site `pack` and `pack-pc`, specifying `out` requires a new regular file with a ZIP header. Read `bytes` and `sha256` from `data.artifact`. Contents are not inspected. No file location is inferred if `out` is omitted.

After checking the target, artifact, version and schedule, replace `--dry-run` with `--execute` for one authorized action. When `maySubmit` is true, obtain independent review authorization and add `--confirm-submit`. Toy previews by default in JSON mode. Douyin Site mobile uploads can submit directly. Its publish command hands control to the user. Douyin mini game IDE uploads test builds and previews them. Review remains in the console.

WeChat requires an external miniprogram-ci 2.1.31 installation or verified local cache and an absolute `LIGHTFOLD_WECHAT_KEY_PATH` outside the game. No Node host or helper package is required by CLI callers. The reviewed TapTap catalogs 1.0.133 and 1.0.128 share six operations. A missing or conflicting receipt requires verification before retrying. TapTap’s H5 upload creates a version. Its mini game upload only parses the package. Verify the current binding and release schedule before submitting a draft.

Read projected output at `data`. Treat `dispatched` as a tool response and `handoff` as awaiting a person. A lost process or `unknown` receipt requires remote reconciliation. Do not retry automatically. Read the expected state at `cli.receipt.success` in the method schema. Check the exit code, `ok`, `executed`, receipt method and state before using the payload. An early validation error may lack a receipt. All write verification used offline substitutes.

WeChat preview and upload accept `threads`, `useCOS` and 11 compiler flags under `setting`. Preview also accepts `scene`, `pagePath`, `searchQuery` and `bigPackageSizeSupport`. SDK 2.1.31 forces the preview version to `0.0.1`. Use a new absolute `qrcodeOutputDest` outside the game. The CLI checks image structure and saves `image` (default) or `base64` (data URI). Terminal display is unsupported. The CLI filters `pluginInfo` to the provider AppID, version and size. It omits progress logs. Node hosts manage their own SDK output files.
