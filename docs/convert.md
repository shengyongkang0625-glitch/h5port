# 直接转换原始 H5 到微信和抖音小游戏

在 CLI 安装包旁运行。需 Node 22.13+。从单个 HTML、已有网页发布目录或 ZIP 创建新项目，无需准备小游戏工程。优先尝试本地资源的 Canvas 2D 游戏。生成完整工程和 ZIP，默认不带大厅。

~~~sh
npm install -g ./h5port-0.21.0-rc.3.tgz
h5port convert my-game --source ./game.zip --orientation portrait
cd my-game
npm install --prefix . --no-save --ignore-scripts playwright-core
h5port play-mini --to wechat,toutiao --json
h5port access --to wechat,toutiao
h5port publish --sandbox --to wechat,toutiao
~~~

用 landscape 指定横屏。分别导入 mini-out/wechat 和 mini-out/toutiao 目录到对应的官方开发者工具。没有编号时在 h5port.json 留空，生成的工程使用 touristappid 占位，仅用于本地。抖音小游戏是 toutiao，抖音小站是 douyin。已有 onboard 工程可直接在项目下执行 h5port convert --out mini-v2。该命令拒绝手工移植入口与已有小游戏工程，只读 H5 输入。生成物目录不覆盖。修改配置后重新执行 convert --out 新目录。play-mini 每次从当前源与配置重建 ZIP，核对 sha256 保证与导出一致。

## 在手机模拟尺寸里操作

[play-mini 本地实测说明](play-mini.md)介绍如何根据截图记录点按、拖动、长按、切后台和结束条件。只启动是 launched，进一步写 route.json 并执行 h5port play-mini --to wechat,toutiao --journey route.json --json。已观察到的文字、节点、触控与异常在 items 中，截图路径相对项目。测试只在本机 Chrome 模拟宿主，不连接线上平台。浏览器和真实小游戏运行环境有差异。

带 HUD 和按钮的原游戏可沿用 h5port.json 顶层 bindings，如 {"startClick":"#start","finishVisible":".result.show"}。使用自身的 CSS 选择器。Canvas 内部状态需业务主动埋点，提供 H5Port.track('game_start')、H5Port.track('game_finish')、H5Port.rewarded()。不要把进入、点击或结束当成获胜。

## 变现、数据与运营

可在 convert 首次创建时指定 --lobby 或在项目根配置 lobby 为 true。此时需先点「进入游戏」。有广告位且本地运营配置打开广告时可自愿领取本机装饰徽章，每天限一次。奖励逻辑只适合低价值装饰。玩法内复活、道具和服务端发货应由游戏作者实现。
  
运行以下命令即可完成本地模拟。rehearse-mini 隔离创建一个带入口奖励的临时副本，模拟跳过、失败、完播与重复点按，使用本机模拟广告位，退出时移除临时工程。它不会改变实际发行包、广告开关或平台设置。--record 可省略，用于写入本机预览大盘。

~~~sh
h5port rehearse-mini --to wechat,toutiao --record
h5port report --source preview --html preview.html
h5port listing init
h5port verify --to wechat,toutiao --journey route.json --json
~~~

verify 核对构建包、交接包、本机模拟回执和实际试玩包的 SHA-256。带入口的工程会另验隔离副本的奖励。发行资料是否齐全单独看 materialsComplete。上传权限与真机另核验。

已正式配置激励位的项目也可通过 play-mini 注入模拟回调。以下是一个 390 × 844 竖屏入口的路线示例。

~~~json
{"width":390,"height":844,"ad":"reward","steps":[{"tap":[195,476],"wait":400},{"tap":[195,412],"wait":800}],"expect":{"ad":"reward","event":"reward_grant"}}
~~~

[身份核验](access.md)区分开发者工具、项目身份、广告位和报表权限。[收入巡检](reconcile.md)提供演练 CSV、官方分成日报、账单和到账差异示例。请使用模拟数据和隔离的本机副本演练，切勿在真实项目中冒用身份。

## 适配边界

支持常见的本地单页 JS、自包含引擎 bundle、Canvas、多层画布、基础事件、定位、简单弹层和本地图片。会静态编译常量事件代码，按需将内联图片提取成包内文件。没有内置浏览器。CSS 为子集，复杂动画、渐变、滤镜、滚动、富文本和原生输入未完整实现。引擎可能依赖特定的 GPU、字体、音频 API 或动态代码。未知 DOM 框架、未识别的 WebGL 组合、外部脚本、动态执行、未打包模块等会阻断并提示。需对包体大小、方向、安全区、性能、隐私合规、授权和平台广告政策逐端复核。

## 如何判断搭配是否可用

以下为本版实测过的构建类型，不保证同版本所有项目可直接转换。使用游戏自己的网页导出目录，保留授权说明。取出微信或抖音专用工程再转换会失去本次验证的意义。

| 网页发布包 | 自动处理 | 仍需核对 |
|---|---|---|
| Cocos Creator 2.2 和 2.4 | 读取配置、注册脚本、场景和本地资源 | 3.x、远端分包、原生插件 |
| LayaAir 1.7 经典脚本 | 按网页顺序加载、图集请求、本地音频、已知动态代码路径 | 二进制格式、动态脚本、着色器条件、更新引擎 |
| PixiJS 4、5、6 | 已识别的 uniform 代码改为静态赋值，本地图集 GET，画布触控和侧栏 | 自定义 UBO、滤镜、网络、布局 |
| Three.js 单包网页 | WebGL 图层和网页按钮合成、属性选择器、触控 | 性能与材质、复杂 CSS、键鼠专用交互 |
| React 客户端 createRoot | 有限的 DOM、事件和文本排版 | 数据一致性、滚动、分享、可访问性、复杂交互 |

遇到异常，先对同一原始输入用 smoke 验网页，再在 play-mini 里复现。小游戏可用 [devices](devices.md) 检查三种屏幕和前后台恢复，配合 [play-mini](play-mini.md) 的动作与断言。verify 比较构建、交接、模拟回执、运行时的 ZIP 摘要，不能证明资质、账号、完整玩法或真机。proof 为 region-only 时只有区域像素变化。local-pair 只演练同机通信，会锁住正式交接。

游戏业务可使用 [奖励接口](rewards.md) 接入局内复活、翻倍和道具，需要游戏代码负责资格与实际变更。运行 rewards-test 可查看服务端示例的幂等与拒发用例。rehearse-mini 只演练独立副本的入口奖励，不会改原游戏或代替局内发货。

## 构建与资源

微信本地编译可能过滤 WebP。转换器将直接引用的 WebP 复制为 PNG 或有损 JPEG，原始 H5 文件保持原样。macOS 使用 sips，其他系统在安装 CLI 的同一项目安装 sharp。跨环境的编码结果可能不同，务必以交付环境的 ZIP 为准。抖音保留原始 WebP，图片解码仍需真机复核。

支持 fetch 读取包内相对路径的 UTF-8 文件，支持 .json、.txt、.text 和 .csv。所有候选文件共享 512 KiB 和 128 项的预算，单个文件至多 128 KiB。暂不代理网络与 POST。支持带 id 的 application/json 数据脚本、文档加载事件与本地重载。事件回调请使用显式对象、addEventListener 和本地资源路径。构建器按脚本顺序合并，模板、异步模块及依赖浏览器隐式全局变量的脚本可能需要先在上游合并。

可对照[抖音小游戏运行环境](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game)和[画布接口](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/drawing/picture/tt-create-canvas)。本包自带适配器，通过宿主 API 启动，未嵌入浏览器。
