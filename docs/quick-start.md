# 用 Lightfold 打包并对比四端首屏

准备一份能独立运行的 H5 发布包。无需源码、渠道账号或预制小游戏工程。推荐使用 Node.js 24（最低 22.13）和 npm。[从 GitHub 免登录安装或免全局安装](install.md)。已有工程请看[旧版升级](install.md#upgrade)。使用试用 ZIP 时，解压后在安装包所在目录执行一次安装。

```sh
npm install -g ./lightfold-0.23.0-rc.2.tgz --ignore-scripts
```

没有自己的包也能试。`lightfold init --example --verify` 会将内置的[独立 Canvas 文件](../starter/harbor.html)按相同流程打包，在 `harbor-port` 下生成报告。`--verify` 使用本机 Chrome，省略它可以只出包。两种模式都有静态中文和英文报告。

## 1　先看四端能否出包和显示画面

对自己信任的游戏，安装桌面 Chrome 后运行一条命令。

```sh
lightfold init ./game.zip --verify
```

输入也可以是独立的 `./game.html`，或包含 `index.html` 和所有资源的 `./dist` 目录。若 HTML 引用了旁边的图片或脚本，请传整个目录。ZIP 可以带多层外壳，所有游戏文件需在同一个入口目录下。源码工程请先导出 H5。

- 打开终端显示的 **首屏对照** 文件 `compare.html`。同一页对比 TapTap、微信小游戏、抖音小游戏和 B 站 Toy。网页用本机 Chrome，小游戏用本机模拟宿主。画面有内容也可能还在加载，请看图核对文字、按钮、比例和遮挡。
- 发行包、截图、`report.json` 都在新工程 `game-port/delivery/版本号-批次/`。每次复查单独保存。某一端不支持时，其他端的成功包仍可取用。接入不打开开发者工具，也不上传、提审或发布。
- 原始文件保持不变。Lightfold 从副本生成工程，推断游戏名和横竖屏，方向未确认时请核对，将能明确匹配的旧站资源目录映射到包内。默认不添加大厅、不开广告、不模拟收入。
- 只需打包或暂时不信任来源时，去掉 `--verify`，Lightfold 不会打开游戏。没有 Chrome 也能打包。需要截图时再对可信游戏运行 `lightfold check --root game-port --verify`。

如果只想准备微信和抖音，或者需要修正自动识别的方向，可在首次接入时指定。已有目录不会被覆盖。

```sh
lightfold init ./game.zip --to 微信,抖音 --orientation landscape --out mobile-port --verify
```

## 2　准备官方工具，查找自己的游戏

进入生成的工程目录。只做本地出包可以跳过这一步。

```sh
cd game-port
lightfold connect --setup
lightfold connect --discover
```

首次 `--setup` 会联网下载微信 miniprogram-ci 2.1.31 和 [B 站 Toy Doctor](https://github.com/bilibili/toy/blob/46b21f73d689441d23a3df312a812e009c5d0ff1/skills/toy/scripts/toy_doctor.py)，缓存到用户目录 `~/.h5port/tools`，后续复用。可加 `--to 微信` 或 `--to B站` 按需准备。请提前安装 npm 与 Python 3。TapTap 需另装 taptap-cli。抖音小游戏需启动官方开发者工具并登录。首次使用请核对官方客户端的授权提示。

`--discover` 只读查询可见作品或显示当前绑定状态。TapTap 查询当前开发者前 50 项，抖音只列非沙盒小游戏。默认按标题筛选。后台仍用旧名时，可运行 `lightfold connect --discover --to 抖音` 或 `lightfold connect --discover --to TapTap` 展开候选。核对归属后复制输出的绑定命令，或使用 `lightfold connect --interactive` 填公开 ID，回车跳过无账号的平台。Lightfold 不会按标题自动绑定。

| 渠道 | 公开标识 | 本地包 |
| --- | --- | --- |
| TapTap | 开发者 ID 和游戏 AppID | taptap.zip |
| 微信小游戏 | 微信 AppID | wechat.zip |
| 抖音小游戏 | 抖音 AppID | toutiao.zip |
| B 站 Toy | 已有作品的 Toy ID。新作品可以先预览计划 | bilibili.zip |

连接只保存公开标识。**不要输入 AppSecret、上传密钥、Cookie 或令牌。** 填写成功无法证明已登录或有上传、报表与广告权限。小游戏广告位可跳过。填入广告位后还需单独验证奖励逻辑。已有标识改绑需显式确认。若已有正式发行或经营记录，请使用原包另建工程，避免不同作品混用数据。

## 3　用同一批发行包做官方预检

```sh
lightfold publish --official
```

这一步重建渠道包，调用可用的官方工具，检查账号与发行计划。已绑定抖音且信任游戏时，改用 `lightfold publish --official --ide`。IDE 会导入本机副本并运行游戏，游戏代码可能自行联网和写入存档。只查一家可加 `--to 抖音`。绑定后需要更新本机截图可运行 `lightfold check --verify`。

| 渠道 | 本次检查能证明什么 | 还要核对什么 |
| --- | --- | --- |
| TapTap | 官方 CLI dry-run 校验 ZIP 和入口，绑定后只读查询版本 | 当前开发者、游戏和上传权限 |
| 微信小游戏 | macOS 下在禁网环境调用微信编译器，统计编译文件和字节数 | 真实 AppID、上传密钥和真机效果。离线编译不验证账号 |
| 抖音小游戏 | 加 `--ide` 后核对登录和非沙盒 AppID，编译并检查运行窗口、控制台和首屏 | 真机玩法。未给 AppID 或未运行 IDE 时会标为未完成 |
| B 站 | Toy Doctor 静态检查 ZIP 并列出资源提醒 | toy 客户端登录、作品归属及发布资格 |

查看终端给出的 `delivery/版本号-preflight-批次/release.txt`。同目录的 `release.json` 和渠道 ZIP 记录包摘要、目标、缺项和下一步。**退出码 2 表示仍有渠道未就绪**，已通过的渠道单独保留。按提示补齐后，可只复检对应渠道。

运行 `lightfold publish` 复看计划，核对是否匹配本机预检记录。计划不会上传。更换包、目标或版本后要重新预检。新建工程可在初次接入加 `--version 1.0.3` 指定版本号。新工程会在真实上传前核对记录，记录不能代替平台授权。旧工程的原发行流程保持兼容。

## 4　数据观测与经营大盘

以下命令都在第 2 步的工程目录内执行。先运行 `lightfold data tools` 看本机能直接调用哪些官方工具。

~~~sh
lightfold data check
lightfold data --online --html 经营.html
~~~

第一条只对可信游戏执行，检查实际收到的本机 SDK 事件。第二条适用于已绑定授权作品，按北京时间完整日查本周与上期。已有快照时去掉 `--online` 离线复看。不具备授权时，用 `lightfold data sample --html 演练.html` 体验独立对账和补款。操作与口径详见[数据接入指南](data.md)。

## 5　先验游戏奖励，再核对广告条件

~~~sh
lightfold ads verify
~~~

仅对可信游戏执行。只有出现证据时才核对消费或复活前后的截图。无证据先查看诊断，保留免费玩法。确认通过后再加 `--apply` 保存本机规则，广告仍关闭。`lightfold ads --help` 可查看账号、位置、开关和报表命令。详见随包的 docs/monetization.md。

## 6　复看当天数据与日常待办

~~~sh
lightfold data --source preview --days 1 --html 本机.html
lightfold duty . --out ../日报
~~~

`preview` 默认包含今天的测试事件。正式报表和独立演练默认截止昨天。没有绑定也没有正式报表时，值班页会列出本机接入步骤。日报保存在工程目录外。跨作品可传工程的上级目录，已授权后加 `--online`。周报只汇总实际归档。

## 遇到问题时

| 现象 | 如何处理 |
| --- | --- |
| 只看到引擎标志 | 运行 `lightfold check --verify --startup 9000` 延长等待。可用 500 到 15000 毫秒。Cocos 默认 5500，其他默认 1200。 |
| 网页可运行，小游戏不支持某脚本或 SVG | 看对照页的阻断原因。动态求值、远程依赖或复杂 DOM 可能需要引擎重新导出。不能转换时先保留网页包。 |
| 已有同名工程 | 复查用 `check --verify`。接入另一份原包用 `--out 新目录`。 |
| 要看详细信息 | 用 `lightfold help all` 查看完整命令。在接入、连接或计划命令后加 `--json` 供工具读取。 |

接入与复查的退出码为 0 时，所选步骤全部完成。1 表示输入或参数等错误。2 表示有渠道被拦或请求的首屏验证未全部通过。报告中的 `verificationRequested` 表示是否申请本机验证，`verifiedLocally` 只在所有所选渠道都取得首屏时为真。玩法、真机和官方验收需分别验证。
