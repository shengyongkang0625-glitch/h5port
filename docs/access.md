# 分开核对发行身份、广告条件与报表

在已有 H5 工程里启用目标渠道。抖音小游戏的渠道名是 `toutiao`，`douyin` 指抖音小站。

~~~sh
lightfold enable wechat,toutiao
lightfold access --to wechat,toutiao,taptap --json
~~~

省略 `--to` 时只检查项目已启用的这三个渠道。默认只核对本机配置和依赖是否可解析，不启动平台工具，不联系平台。缺少发行侧必需项或明确指定未支持的渠道时 `ok` 为 false。没有应用时仍可先验证本地转换、模拟试玩和回环收包。请保留应用编号为空，不借用其他游戏的身份。

在开发者自己的可信项目里安装需要的官方工具，将平台核实的应用编号以字符串填入 `h5port.json` 对应的渠道块。微信和抖音小游戏的键为 `appId`，TapTap 需同时填 `devId` 和 `appId`。切换游戏前重新核对当前身份和令牌来源。

~~~sh
npm install --prefix . --save-dev --save-exact miniprogram-ci@2.1.31 tt-minigame-ide-cli@2.1.2
lightfold check --official --to wechat,toutiao --json
lightfold access --to wechat,toutiao --online --json
lightfold access --to taptap --online --json
~~~

`--online` 只用已有授权执行以下查询。不发起登录、申请权限、调用上传、创建广告或写入日报。即使带上此选项，access 也不会启动微信或抖音小游戏 SDK。为避免工具初始化上报和自动刷新令牌，小游戏发行身份保留 unverified，在线检查未能核实时 ok 为 false。

| 渠道 | 发行侧核对 | 广告和报表 |
|---|---|---|
| 微信小游戏 | `WECHAT_PRIVATE_KEY_PATH` 提供包外上传密钥文件的绝对路径。离线检查文件与 RSA 格式。可登记 [miniprogram-ci](https://www.npmjs.com/package/miniprogram-ci) 的既有应用属性。明确的小游戏属性可标记为 game-attributes。SDK 默认属性、沙盒属性或无记录均不能作为有效凭据。 | `adUnitId` 只检查是否配置。单独提供 `H5PORT_WX_TOKEN` 和 `H5PORT_WX_APP_ID`，后者必须与目标相同，才在线读昨天的[广告位日报](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/ad/ad-data-interface.html)。正常响应可显示 report-readable，包括空表。接口可读仍无法确认令牌归属，应用对应关系仍须由凭据发放方确认。 |
| 抖音小游戏 | 可登记 [tt-minigame-ide-cli](https://www.npmjs.com/package/tt-minigame-ide-cli) 的既有会话检查结果。session-valid 仅表示登记时工具会话有效，目标游戏的角色与上传权限仍须到平台核对。 | 广告位另填 `adUnitId`。[小游戏数据 CLI](https://www.npmjs.com/package/@douyin-minigame/cli) 使用独立授权。核对 0.10.0 时发现状态命令也可能刷新令牌，所以 access 只检测 dymg 的可用路径，报表权限保持 unverified。详见[平台 CLI 及 Skill 使用须知](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/operation1/agreement-and-norms/ai-service/ai-service)。 |
| TapTap | 已安装 taptap-cli 且目标完整时，在线读取 H5 包列表。versions-readable 只表示可读版本。 | 在线核对广告服务和资料开关，另读昨天的设备日报。devices-readable 不包含广告收入。 |

## 如何解读结果

- `ok` 只概括本次发行侧核验是否发现阻断。广告或报表缺项单列在 `ads`、`adUnit`、`reporting` 与 `notes`，不阻碍免费游戏检查。
- `tool: found` 只证明依赖存在。`identity` 表示当前核验结果，`evidence` 单列已登记的历史记录。两者均不能证明允许上传，`uploadPermission` 始终保留 unverified。
- 未读取、凭据不全、网络错误和权限不足均不能判成已授权。核对 `issues`，按渠道修正后单独重试。微信可复查 IP 白名单与上传密钥，抖音可复查工具登录态、应用成员角色和数据授权范围。
- 密钥、令牌由开发环境或 CI 秘密管理系统提供。不要把凭据放进游戏、素材目录、项目配置、命令行参数或日志。输出省略原始身份、绝对路径、报表明细与工具输出。

## 只读登记已有资料

如有已脱敏的检查结果，保存为项目内 `.h5port/<游戏 id>/access-wechat.json` 或 `.h5port/<游戏 id>/access-toutiao.json`，然后再运行 `lightfold access`。默认只读取本次选择的渠道。无需保存私钥、令牌、账号或后台返回的其他字段。

| 字段 | 要求 |
|---|---|
| channel | wechat 或 toutiao |
| appId | 必须与游戏项目内核实的编号一致 |
| at | 原检查时间，使用带时区的 ISO 时间 |
| result | 微信保留 appType、gameApp、isSandbox 等已有属性。抖音仅保留 isValid 布尔值 |

每份文件不超过 4 KiB。缺失、错配或含额外字段的回执不能证明有效身份。支持的结果仅以 `evidence.origin` 为 `user-record` 单列，并显示原检查时间。平台原始响应未必包含 appId，请由凭据管理者确认归属。人工整理的信息不等于平台实时授权。

## 官方工具离线检查

运行 `lightfold check --official --to wechat,toutiao --json` 时先在临时目录准备本次实际构建，核对 `game.js`、`game.json` 和 `project.config.json`。SDK 使用上文指定的项目内依赖。

- 微信 `level` 为 `offline-compile` 时，已通过 miniprogram-ci 的公开 WebProject 与 getCompiledResult 接口本地编译，项目类型设为 miniGame。会核对入口、脚本与资源是否进入编译结果，汇总文件数和未压缩字节数。macOS 依赖系统 sandbox-exec，Linux 依赖可用的 unshare 网络隔离。隔离不可用时仅做结构和工具检查，不在联网环境运行编译器。
- 微信编译器在禁网时无法拉取最新文件白名单。2.1.31 在本机可能过滤 WebP 等资源，缺件提示只输出后缀和计数。编译成功不代表在线白名单、账号权限或真机兼容性已经验证。
- 抖音 2.1.2 的公开 API 提供 npm 依赖构建，缺少独立的离线整包编译接口，因此只验证模块入口、版本和工程结构，不调用上传、预览、登录或 SDK 初始化。
- `level` 为 `tool-only` 或 `compiled` 为 false 时，即便 `status` 为 checked 也仅表示该层检查已完成。生产构建仍需对应平台开发者工具和真机核验。
