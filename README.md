# Lightfold

[English](README.en.md) · [npm](https://www.npmjs.com/package/lightfold-cli) · [平台一览](#支持哪些平台) · [经营看板](#经营看板) · [接口目录](docs/catalog.md) · [接入指南](docs/integration.md)

**开发者和 AI Agent 共用的游戏发行 CLI。** 同一份 H5 默认打包到 TapTap、微信小游戏、抖音小游戏和 B 站 Toy。你也可以为 233 乐园和 Poki 增加构建目标，或直接把已有 ZIP 交给小红书小工具预检。

![Lightfold 提供分平台构建、包体预检、真机预览和数据查询](https://raw.githubusercontent.com/shengyongkang0625-glitch/lightfold/main/.github/lightfold.svg?v=2)

~~~sh
npx -y lightfold-cli@latest "./game.zip"
~~~

需要 **Node.js 22.13+ 和 npm**。把 `./game.zip` 换成你的 ZIP、单个 HTML 文件或含 `index.html` 的目录。构建全程在本机完成，无需登录平台，不改动原件、不运行游戏、不上传。

## 第一次构建

手边没有游戏包？在空目录里试试内置游戏 **Beacon Bay**。

~~~sh
npx -y lightfold-cli@latest --example
~~~

看到 `已出包 4/4` 后，打开终端打印的目录。每次构建都有独立的批次号。

~~~text
lightfold-example/delivery/<批次>/
├── taptap.zip       TapTap
├── wechat.zip       微信小游戏
├── toutiao.zip      抖音小游戏
├── bilibili.zip     B 站 Toy
└── report.json      各渠道的文件路径、SHA-256 和警告
~~~

打开 `report.json`，先看 `items[].warnings`。例如，示例能生成微信和抖音的包，但上传前还要绑定各自的 AppID。

回到刚才的目录，复查这四个包。

~~~sh
npx -y lightfold-cli@latest check --root lightfold-example --json
~~~

成功时 `counts.checked` 为 `4`。复查自己的游戏时，请用构建返回的 `root` 替换 `lightfold-example`。退出码为 `2` 时，保留成功的包，按[排错指南](docs/quick-start.md)处理受阻渠道。

## 支持哪些平台

**首次导入默认构建四端。** 用 `lightfold channels --json` 查看全部 [14 个构建目标](docs/channels.md)。小红书和 B 站小游戏通过[官方接口目录](docs/catalog.md)单独接入。

| 平台与 CLI 标识 | 可以做什么 |
| --- | --- |
| TapTap `taptap` | 默认生成 H5 包，检查目录结构、上传开发版、查询版本与广告资格 |
| 微信小游戏 `wechat` | 默认生成小游戏包，支持官方编译、预览、上传及留存和广告报表查询 |
| 抖音小游戏 `toutiao` | 默认生成小游戏包，支持 IDE 编译、扫码预览、真机调试及行为和收入查询 |
| B 站 Toy `bilibili` | 默认生成网页包，可创建预览、更新作品、查询访问与留存数据 |
| [233 乐园](docs/catalog.md#五个平台的调用边界) `leyuan` | 构建 H5 ZIP、检查包结构、上传资源，另有作品、版本、测试码和提审接口 |
| [小红书小工具](docs/catalog.md#小红书) `redminitool` | 直接检查已有 ZIP，授权后可上传、生成真机预览码、查状态和版本历史、编辑及提审 |
| 抖音互动小站 `douyin` | 用 Canvas 入口生成推荐流工程，由官方工具打包、检查首屏和上传 |
| Poki `poki` | 构建网页包、上传版本、查询游玩和收益数据。新版本需另行激活 |
| 4399 H5 `game4399` | 生成根目录含 `index.html` 的 ZIP，在开放平台手动提交 |
| CrazyGames `crazygames` | 生成接入 SDK v3 的网页包，在开发者门户手动提交 |
| 支付宝小游戏 `alipay` | 从 Canvas 入口或原生工程开始，支持编译、预览和开发版上传 |
| 快手小游戏 `kuaishou` | 由 Canvas 入口或原生工程导出，导入快手开发者工具后手动上传 |
| QQ 小游戏 `qq` | 由 Canvas 入口或原生工程导出 QQ 工程，手动导入开发者工具 |
| 快游戏联盟 `quickgame` | 从 Canvas 工程生成并检查调试 RPK。签名和上架由厂商平台处理 |
| 自有 H5 服务 `web` | 生成 ZIP，可交给自有接收服务保存，部署由接收方控制 |
| B 站小游戏 `bili-sgame` | 可查工具版本与命令帮助，使用独立于 Toy 的账号授权 |
| 小红书小游戏 `xmc` | 仅开放工具帮助和版本查询。小工具的上传与预览接口不适用 |

首次导入时，`--to` 仅在默认四端中选择。其他构建目标用 `enable` 加入工程。上传前请核对平台权限、工具版本和真机兼容性。

以下命令使用全局安装的 `lightfold`。未全局安装时，把命令开头的 `lightfold` 换成 `npx -y lightfold-cli@latest`。

<details>
<summary><strong>233 乐园</strong> · 给已有工程增加一个 H5 包</summary>

以下示例假设刚导入了 `game.zip`。把 `./game-port` 换成实际的工程目录。两条命令只在本机启用渠道并生成 ZIP。

~~~sh
lightfold enable leyuan --root ./game-port --json
lightfold build --root ./game-port --to leyuan --json
~~~

在工程目录下按 `results[0].path` 找到 ZIP。将下面的路径换成它的绝对路径。已有 233 包可直接从这里开始。预检需安装 [233 官方工具](docs/catalog.md#五个平台的调用边界)。

~~~sh
lightfold inspect-artifact leyuan.cli --file /absolute/game.zip --json
lightfold schema leyuan --callable --json
~~~

官方预检返回 `zip-structure-only`，只检查包结构。233 乐园有 20 项可调用方法。上传资源、创建作品、更新版本和提审分别执行。

</details>

<details>
<summary><strong>小红书 XHS</strong> · 从已有 H5 包到真机预览</summary>

`xhs` 包含小工具的 21 项可调用方法，以及小游戏工具的帮助和版本查询。只查小工具时用 `redminitool`。安装[小工具官方 CLI](docs/catalog.md#小红书)后，文件预检无需登录或初始化工程。

~~~sh
lightfold schema xhs --callable --json
lightfold inspect-artifact redminitool --file /absolute/game.zip --json
lightfold schema redminitool.preview --json
~~~

预检的 `file-only` 仅说明文件检查范围。要生成手机预览码，需先授权托管工程，再分别确认[上传和预览](docs/catalog.md#上传与手机预览)。查询作品状态与历史请使用已核实的作品 `appId`，预览 ID 不能替代它。

</details>

## 从本地构建到上传前检查

全局安装一次，以后直接用 `lightfold`。当前用户拥有且可写的全局安装会在本地构建或复查成功后按需[自动更新](docs/install.md#upgrade)。

~~~sh
npm install -g lightfold-cli@latest
~~~

| 你想确认什么 | 用哪条命令 | 结果看哪里 |
| --- | --- | --- |
| 游戏能生成哪些包 | `lightfold ./game.zip --json` | `summary.built` 和每个渠道的 `status` |
| 小游戏首屏有没有拉伸 | `lightfold check --root ./game-port --verify --json` | [首帧对照](docs/install.md#layout-fix)，仅对可信游戏运行 |
| 上传到 TapTap 还缺什么 | `lightfold publish --root ./game-port --to taptap --json` | 发行计划中的 `results[].blockers`，默认不上传 |

**已有打好的 ZIP？** 无需重建工程。安装对应的官方工具后，可直接检查 TapTap、233 乐园或小红书小工具的包。下面这条命令只检查 TapTap 的 ZIP 结构，需要系统支持禁网隔离。

~~~sh
lightfold inspect-artifact taptap --file /absolute/game.zip --json
~~~

例如，TapTap 要求入口为 `<目录>/index.html`。把 `index.html` 直接放在 ZIP 根目录会得到 `INVALID_ARCHIVE_ROOT`。各渠道的[检查范围](docs/integration.md)和[上传要求](docs/channels.md)不同。正式发布前，请在真机复查布局和触控。

## 经营看板

商店页被浏览了多少次？哪些天有活跃设备？点击指标切换趋势，在图下对照各渠道的记录。折线断开表示当天缺报，落在零线上的点表示平台明确返回了零。

**看板先在 GitHub 主分支提供。** [从源码运行](docs/install.md#从源码运行)，将 `../game-port` 换成已有工程目录。已登录 TapTap 官方 CLI 并绑定游戏后，用一条命令只读查询最近 14 个完整自然日。

~~~sh
node bin/lightfold.mjs dashboard --root ../game-port --online --to taptap --days 14
~~~

省略 `--online` 和 `--to taptap` 可查看本地已有记录。加 `--no-open --json` 可让 Agent 获取 HTML 路径和日期范围。快照保存在本机，重新运行即可刷新。[数据口径和首次绑定](docs/data.md#dashboard) · [查看预览样本](https://github.com/shengyongkang0625-glitch/lightfold/blob/main/.github/dashboard.png)

## 让 Agent 预演一次上传

以更新 B 站 Toy 作品为例。先用 `schema` 查看参数和授权要求，再用示例 ID 预演一次。以下命令无需登录，也不会上传文件。

~~~sh
lightfold schema bilibili.toy.update --json
lightfold api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --json
~~~

这次预演的回执包含以下字段。

~~~json
{
  "executed": false,
  "requiredOutput": ["preview_url"],
  "receipt": { "effect": "upload", "state": "planned", "automaticRetry": false }
}
~~~

`planned` 表示参数校验通过。即使 `./dist` 不存在，预演也能成功。`preview_url` 是实际调用成功后应返回的字段，此时还没有预览链接。

**Lightfold 校验参数、执行单次调用并返回回执。** 调用方选择作品、取得授权、安排步骤。上传、提审和发布分别确认。结果为 `unknown` 时先回查平台，避免重复写入。[写入与授权](docs/write-dispatch.md)

<details>
<summary>用 npx 或 Node.js 预演同一次调用</summary>

~~~sh
npx -y lightfold-cli@latest api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --json
~~~

在 Node.js 项目中运行 `npm install lightfold-cli@latest`，将下例保存为 `plan.mjs`。执行 `node plan.mjs` 应输出 `planned false true`，最后一项表示回执与查询到的接口定义一致。

~~~js
import { catalog, invoke } from 'lightfold-cli'

const method = await catalog('bilibili.toy.update')
const input = { id: '101', path: './dist', yes: false }
const { executed, receipt } = await invoke(method.name, { input, dryRun: true })
console.log(receipt.state, executed, receipt.contractSha256 === method.contractSha256)
~~~

</details>

## 官方接口与接入指南

接口目录收录 20 个来源的 877 项定义。其中 **552 项可调用**，包括 280 项读取、10 项预检和 262 项需显式执行的操作。另有 103 项仅提供输入输出定义，222 项仅提供索引。

| 任务 | 参考 |
| --- | --- |
| 找到某个平台可用的接口 | [接口目录](docs/catalog.md) · [工具版本与账号要求](docs/channels.md) |
| 把 Lightfold 接到现有工具 | [Node.js 与 CLI](docs/integration.md) · [OpenGame 和 EasyGame 实测](docs/maintenance.md) |
| 复查画面、预览和真机调试 | [首帧与触控](docs/install.md#layout-fix) · [抖音开发者工具](docs/douyin-ide.md) |
| 核对广告事件和经营数据 | [激励回调](docs/rewards.md) · [数据与对账](docs/data.md) |
| 准备游戏软著材料 | [软著 Skill](docs/skills/lightfold-copyright/SKILL.md) · [草稿模板](docs/skills/lightfold-copyright/draft.md) |
| 维护已有项目 | [安装与升级](docs/install.md) · [迁移说明](docs/migration.md) |

**准备软著草稿** · 在源码目录把这句话交给能读取本地文件的 Agent。将 `../my-game` 换成你的原始工程或自有 HTML 文件。

> 按 `docs/skills/lightfold-copyright/SKILL.md` 整理 `../my-game` 的申请信息、操作说明和源码选取清单。注明文件和行号，把权属、日期和缺少的截图留给我确认。只在本地生成草稿。

<details>
<summary>按平台、权限或版本筛选接口</summary>

`callable` 表示 CLI 已接入执行路径。实际能否调用还取决于工具版本、平台权限和账号。325 项不可调用的接口均给出 `reason`，其中 185 项禁用写入还可按 `blocker` 筛选。

~~~sh
lightfold schema taptap --search h5 --callable --json
lightfold schema wechat --callable --json
lightfold schema toutiao --callable --json
lightfold schema xhs --callable --json
lightfold schema --status READ_ALLOWED --json
lightfold schema --stage schema --json
lightfold schema --status WRITE_DISABLED --json
lightfold schema --blocker platform --json
lightfold schema --blocker merchant --json
lightfold schema --blocker contract --json
lightfold schema --blocker artifact --json
lightfold schema --blocker multi_step --json
lightfold schema --risk unknown --json
lightfold schema --writes --json
~~~

`toutiao` 对应抖音小游戏，`douyin` 对应抖音小站。B 站 Toy 与 B 站小游戏使用独立授权。239 项[映射写入](docs/catalog.md#新增写入)支持预演，执行前要核对计划摘要。

按引入版本查看变更。0.37 增加 26 项读取，0.38 至 0.41 分别增加 161、24、46 和 8 项写入。

~~~sh
lightfold schema --added 0.37 --json
lightfold schema --added 0.38 --json
lightfold schema --added 0.39 --json
lightfold schema --added 0.40 --json
lightfold schema --added 0.41 --json
~~~

</details>

<details>
<summary>已有工程、快捷查询与源码安装</summary>

重复导入同一份游戏时，加 `--out ./second-build` 指定新目录。仅对可信游戏使用 `--verify`，它会在本机 Chrome 中运行游戏。最后一条命令生成上传计划，未绑定平台时可查看阻断原因。

~~~sh
lightfold ./game.zip --json
lightfold check --root ./game-port --verify --json
lightfold publish --root ./game-port --to taptap --json
~~~

原有快捷查询覆盖 6 个渠道，共 15 个动作。末行会读取平台数据，请先登录并替换两个 ID。

~~~sh
lightfold native --json
lightfold schema taptap.versions --json
lightfold native taptap versions --dev-id DEV_ID --app-id APP_ID --json
~~~

~~~js
import { capabilities, schema, query } from 'lightfold-cli'

const inventory = capabilities()
const spec = schema('taptap', 'versions')
const { DEV_ID: devId, APP_ID: appId } = process.env
if (devId && appId) await query('taptap', 'versions', { devId, appId })
~~~

如需关闭全局自动更新，设置 `LIGHTFOLD_AUTO_UPDATE=0`。要从源码运行，在仓库根目录执行下方命令。用 `npm install -g --ignore-scripts .` 创建全局链接后请保留源码目录。

~~~sh
npm ci --ignore-scripts && node bin/lightfold.mjs schema --plannable --json
~~~

</details>

## 使用许可

Lightfold 开放本机试用。随商业游戏分发运行时、SDK 或模板，或再分发工具本身前，请先[确认许可范围](NOTICE.md)。
