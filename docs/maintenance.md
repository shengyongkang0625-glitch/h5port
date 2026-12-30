# 0.43 已有 ZIP 和回执对照

三名独立 Agent 使用下方同一组本地副本。两款 OpenGame 游戏原样导出的包均通过 TapTap 官方 CLI 2026.12.25 的禁网结构检查。EasyGame 的 demo-h5 返回 ready，却将 index.html 放在 ZIP 根目录。两条接入路径都拒绝了这个包。另一个合规 ZIP 单独通过了 EasyGame 侧的预检函数。原游戏、打包规则和上游仓库均未修改。

| 同一位置增加 TapTap ZIP 预检 | 直连官方 CLI | Lightfold |
|---|---:|---:|
| OpenGame | +20 行 | +19 行 |
| EasyGame | +27 行 | +26 行 |

两边均删除 0 行。按补丁新增物理行计，含空行，不含验证脚本。宿主保留已有校验和错误处理。直连需处理官方占位 ID、相对路径和文件复读，Lightfold 需要额外安装。仅差 2 行，无法证明节省了维护工时。

抖音 IDE 与 Toy 发行入口沿用 0.36 的对照。系统禁网下，直连替身、0.42 和 0.43 各通过 60 例。两个调用方的适配文件从 0.42 升级到 0.43 改动 0 行，仍共 114 行。82 个 CLI 探针中，14 个参数或确认错误新增拒绝回执，8 个解析错误仍无回执。未测真实上传、审核或收益。

# 0.36 接入成本对照

三个独立开发者角色分别实现原生 CLI 调用、Lightfold CLI 调用和两边共用的应用入口。测试使用 OpenGame `8b497f8` 的本地部分副本及 EasyGame `1eb2d34` 的脚本。输入是已准备的项目目录，未计入游戏移植、界面、安装授权、平台审核和线上故障处理。使用 macOS 禁网环境，调用真实项目入口和 Lightfold CLI，官方工具写入由替身接收。

| 范围 | 原生 CLI | Lightfold CLI |
|---|---:|---:|
| OpenGame 抖音小游戏预览与测试上传、Toy 创建与更新 | 166 | 142 |
| EasyGame 抖音小游戏预览与测试上传 | 104 | 95 |
| 两项目净增物理行，含授权、输入校验和应用入口 | 270 | 237 |
| 其中直接对接工具的适配代码 | 147 | 114 |

按提交前后文件的物理行计，含注释和空行，排除测试、依赖和工具本身。两边使用相同的本地入口，校验授权、选择作品、解析回执，不自动提审或发布。60 组用例覆盖 12 组正常变体、16 组拒绝与 32 组结果未知。每条路线各发出 44 次模拟动作和 86 次元数据检查。Lightfold 另需启动 CLI 进程。

## 两次独立的接口变更实验

- **改名**。模拟两家工具同时改版本、参数名及返回字段。旧接入在发送前拦截。调整后，原生接入改动两个项目共增加 12 行、删除 12 行。Lightfold 调用方无需改代码，维护者在独立测试副本中增加 16 行、删除 10 行，另更新一份压缩目录。调用方仍要升级和回归。新工具版本未经核验不会自动启用。
- **新增必填信息**。从原始基线单独模拟测试版上传要求选择构建配置。两边都需要改应用入口。原生项目合计增加 16 行、删除 12 行，Lightfold 项目增加 11 行、删除 8 行，另有工具侧增加 6 行、删除 5 行。缺失值时不代选。

这些模拟参数和版本不在发行包中。结果说明现有适配可以在多个应用间复用。在这两个项目上，计入工具侧后没有观察到维护改动总行数下降。行数受格式影响，不能折算为工时。原生调用方也可自行共享维护库。本轮没有验证线上成功率、首次部署成本或跨操作系统行为。

## 一个已有微信 CI 的项目

在 [miniprogram-ci-action 固定版本](https://github.com/gexin1/miniprogram-ci-action/tree/fe3d694bb714546ee27b273ec4ecade0786a10b8) 的隔离副本中，保留 Action 输入和输出，将小游戏上传、预览交给 CLI。Node 22 和 24 各运行相同的 12 例。每组都使用原入口和离线 SDK 替身。0.36.0 无法传递完整编译选项，12 例均在调用前失败。0.36.1 的适配代码有 11 例传给 SDK 的参数一致，10 例还保持了退出码、输出和文件内容一致，含两次模拟拒绝。要求错误文本也相同时只剩 8 例。终端二维码、模拟空结果和进度回调仍有差异。

保留原有两种密钥输入后，接入代码从 160 行增至 193 行，官方 SDK 仍需安装。模拟 SDK 参数改名时，直接使用 SDK 的项目改 1 行，Lightfold 调用方改 0 行，工具侧改 4 个文件共 8 行。已有单平台 SDK 集成未体现总成本优势，且功能尚未完全对齐。此样本单列，不与上面的新增入口合计。

## English

### 0.43 checks on existing ZIP files

Three independent agents tested local copies of OpenGame `8b497f8` and EasyGame `1eb2d34`. The native TapTap 2026.12.25 parser ran with networking denied. Both OpenGame ZIPs passed. EasyGame marked its demo ready with index.html directly at the root. Both routes rejected it. A separate conforming ZIP passed the EasyGame check function. The original packaging rules stayed unchanged.

Adding the check took 20 native lines versus 19 with Lightfold in OpenGame, and 27 versus 26 in EasyGame, including blank lines and excluding tests. Neither route removed existing code. Lightfold handles the native placeholder IDs, working directory and hashing, with one extra tool to install. Two lines give little evidence about maintenance time.

The original 114 adapter lines for Douyin IDE and Toy needed no edits from 0.42 to 0.43. Each route passed the same 60 offline cases using test doubles. Among 82 CLI probes, 14 more errors had rejection receipts. Eight parsing errors still had none. This comparison measures neither live publishing nor revenue.

### 0.36 baseline

Two offline application integrations added 270 net lines with direct native tools and 237 with Lightfold. This includes common input and consent checks. OpenGame added Douyin mini game preview and test upload plus Toy create and update. EasyGame added the two Douyin operations. Tests used prepared projects and offline substitutes. No server acceptance was tested.

In a simulated rename, both application adapters remained unchanged with Lightfold. The central adapter still needed 16 added and 10 deleted lines plus a binary catalog update. The native callers needed 12 additions and 12 deletions. In a separate test, a required new input affected both applications on both routes. Pipeline owners must still install and test upgrades. Total maintenance churn did not decline across these two applications when including the central adapter. No time savings are inferred.

An independent migration of the existing WeChat GitHub Action above grew from 160 to 193 lines. In 12 offline cases per Node version, the 0.36.1 adapter matched 11 SDK argument sets and 10 exit codes, outputs and files together, including two simulated rejections. Eight also matched error text. Terminal QR, simulated empty results and progress events still differ. A simulated SDK rename took one line in the native integration or eight lines across four Lightfold files with no caller edits. We count no savings for this migration.
