# 游港 H5Port

从一份 H5 游戏生成多平台发行包，检查广告接入，核对经营日报。适合有一个 ZIP、独立 HTML 或构建目录的开发者，也可以把多个游戏交给同一个 CLI 管理。

## 安装

推荐 Node.js 24，最低 22.13。抖音官方报表工具使用 Node.js 24。下载 GitHub Release 中的安装包，在下载目录执行以下命令。

~~~sh
npm install -g ./h5port-0.21.0-rc.2.tgz
h5port --version
~~~

也可以在仓库根目录运行 `npm ci`，再用 `node bin/h5port.mjs --help` 从源码执行。运行 `npm test` 检查随仓库提供的离线用例。此仓库没有向 npm 公共注册表发布。

## 导入第一款游戏

~~~sh
h5port init ./game.zip --out game-port
cd game-port
h5port connect --discover --to TapTap,抖音
h5port publish --official --to TapTap,抖音
~~~

默认准备 TapTap、微信小游戏、抖音小游戏和 B 站 Toy。导入保留原件，打开 `compare.html` 检查结果。只给可信游戏加 `--verify`，运行时需要桌面 Chrome。按 `connect` 提示核对自己的作品，或用 `h5port connect --interactive` 绑定。无需手工编辑配置。

以上命令不会上传。各渠道的账号、开发工具和审核条件独立。小游戏引擎、DOM 和 WebGL 兼容程度依具体游戏而定。官方预检、模拟器、真机与上线分别核验。开发版上传会改变平台记录，抖音还会覆盖默认测试通道，请先核对目标和包摘要。

## 接入和日常经营

| 任务 | 在工程中运行 | 如何判断结果 |
| --- | --- | --- |
| [官方编译](docs/douyin-ide.md) | `h5port publish --official --ide --to 抖音` | 在已登录的官方开发者工具内编译并运行可信工程 |
| [软著草稿](docs/copyright.md) | `h5port copyright` | 仅本地产出申请信息、操作手册草稿与源码摘录，含私密源码，请勿上传 |
| [激励视频](docs/monetization.md) | `h5port ads status --online` | 核对平台资格和已有广告位。发现 SDK 回调不代表已实测发奖 |
| [数据观测](docs/data.md) | `h5port data --online --html 经营.html` | 对照授权报表。缺报保留未知，分成、结算和到账分开核验 |
| [多游戏值班](docs/duty.md) | `h5port duty ../games --online --out ../日报` | 将目录换成实际的游戏集合，按岗位检查异常及依据 |

先看[快速上手](docs/quick-start.md)。用 `h5port help all` 查完整命令，用 `h5port data tools` 核对工具。官方账号授权和密钥保存在自己的环境里，不要提交游戏工程、报表、开发版测试码或凭据。

## 0.21.0-rc.2

- 识别游戏中已存在的激励调用，明确标识自动验奖的覆盖范围。平台没有资格时保持免费玩法。
- 支持从本次抖音上传回执在本机生成测试码。复用已有回执时不触发第二次上传。
- 用本机工程整理软著草稿。移植了 [SoftwareCopyright-Skill 固定版本](https://github.com/Fokkyp/SoftwareCopyright-Skill/tree/16e27021623c8cbfc0a54180c1fa90e3dca7e960) 的分页逻辑，保留[许可](lib/vendor/software-copyright-materials.LICENSE)。

随附引擎的来源和许可见 [studio/engines](studio/engines)，脚本解析器见 [Acorn 许可](lib/vendor/acorn.LICENSE)。
