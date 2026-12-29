# 发行目标和平台凭据

14 个构建目标中，7 个采用网页入口，6 个是小游戏或快游戏，另有 1 个是抖音小站输入工程。8 个外部平台有上传调用路径，自有服务可接收 ZIP，5 个由人工完成后续交接。各端接入深度不同。仅在自己的作品上完成授权、官方预检并核对开发版回执后，才能确认该作品上传成功。

### 网页与推荐流

| 标识 | 工具与配置 | 能到达的阶段 | 原生查询与变现 |
|---|---|---|---|
| taptap | [TapTap CLI](https://developer.taptap.cn/v3/cli/)，配置 devId、appId 数字字符串，横屏 landscape / 竖屏 portrait | 单顶层 game/index.html，先预检相同 ZIP，再上传开发版 | 用 `native taptap ad` 查资格，switch 查当前资料开关，stats 查设备，sign / gallery / news 查签到、图集活动与公告第一页。[H5 宿主](https://developer.taptap.cn/minigameapidoc/dev/engine/h5-adaptation/)只接激励视频 |
| leyuan | [233 乐园](https://dev.233leyuan.com/)授权项目内 .233-agent/233。检查包后真人复核兼容性，填 reviewedSha256 | 仅资源上传，保存私有 manifest。创建、更新、提审另做 | [MetaH5Ad](https://wstatic-01-ali.233leyuan.com/common/skills/iaa/skill.md) 检查支持性，类型 1 且状态 4 才发奖。激励、拉新、充电收入分开核对 |
| bilibili | [Toy CLI](https://github.com/bilibili/toy)，创建填 slug，更新填 toyId 数字字符串 | 始终带包。不传 --yes。创建为 link-only 预览，更新保留现有可见性 | `native bilibili stats` 查询 PV、UV 和次留，videos 查询关联视频。[规则](https://www.bilibili.com/opus/1241171666570051585)限制广告与站外能力，产物不注入广告和采集器 |
| game4399 | [4399 开放平台](https://open.4399.cn/docs/#/h5mini/faq)，文件名和扩展名检查 | 根 index.html 的 ZIP，手工提交，复核 800×600 内自适应 | [激励广告](https://open.4399.cn/docs/#/h5mini/api/rewardad)需商务确认，10001 完播发奖。与企业 H5 联运分开 |
| poki | [Poki CLI](https://developers.poki.com/guide/cli)，gameId 和数据查询的 teamId | 预检后上传版本，等待处理完成，不激活 | `native poki earnings` 或 plays，默认保留平台币种和时区。按[合作条款](https://developers.poki.com/guide/revenue-deal-types)核实独家范围，检查横屏、英语本地化及 [SDK](https://developers.poki.com/guide/sdk-html5) 规范 |
| crazygames | [CrazyGames 开发者文档](https://docs.crazygames.com/sdk/intro/) | SDK v3 网页包，门户人工提交 | 等待初始化，通过 [rewarded](https://docs.crazygames.com/sdk/video-ads/) 的完成回调发奖。需平台启用 |
| web | 自有接收服务 receiver 地址和环境变量 H5PORT_UPLOAD_TOKEN | 按游戏、版本、包摘要保存 ZIP，接收端不自动执行或部署 | 支持配置和事件采集，商务分成由账单录入 |
| douyin | [抖音小站](https://creator.douyin.com/doubridge/portal/guide)，cover 为项目相对路径 PNG/JPG 竖图，≤10 MiB。复用任务填 taskId | 本地仅有纯推荐流输入工程。官方工具授权后补 SDK、check、pack、无头单击自检、上传和首屏样式检查，网页另行投稿 | `native douyin status` 查询任务，实际交互须另验证。禁止广告和外部采集。已投稿作品不能原地换包 |

### 小游戏与快游戏

| 标识 | 工具与配置 | 能到达的阶段 | 广告和运营 |
|---|---|---|---|
| wechat | [miniprogram-ci](https://github.com/wechat-miniprogram/miniprogram-ci-dist)，appId、adUnitId。WECHAT_PRIVATE_KEY_PATH 使用包外上传密钥绝对路径 | 上传开发版，需配置权限和 IP | [激励视频](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/ad/rewarded-video-ad.html)，[流量主日报](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/ad/ad-data-interface.html)用 H5PORT_WX_TOKEN |
| toutiao | [抖音小游戏](https://developer.open-douyin.com/)，appId、adUnitId，tt-minigame-ide-cli 有效会话 | 上传开发版 | tt 激励视频，dymg 另授权后支持行为和广告收入同步。与 douyin 小站完全分开 |
| alipay | [支付宝小游戏](https://opendocs.alipay.com/mini/02q17h)，minidev 登录态或 H5PORT_ALIPAY_KEY_PATH 身份文件，appId 为数字字符串 | 游戏开发版，不开体验版 | 广告关闭，暂未验证宿主适配 |
| kuaishou | [快手工具](https://ks-game-docs.kuaishou.com/minigame/start/devtool.html)，appId、adUnitId | 工程解压，导入 IDE 人工上传 | [ks 激励视频](https://ks-game-docs.kuaishou.com/minigame/api/open/ad/ks.createRewardedVideoAd.html)，单次奖励看 count 或 isEnded |
| qq | [QQ 示例](https://github.com/qq-web/qq-minigame-demo)，appId、adUnitId | 生成 qqappid 配置和工程，人工核对开放资格并导入工具 | 参照[激励示例](https://github.com/qq-web/qq-minigame-demo/blob/master/js/api/AD/createRewardedVideoAd/index.js)，未验证实际填充 |
| quickgame | [联盟文档](https://gamedoc.quickapp.cn/doc/game/)，packageName 用 .minigame 后缀，versionCode 递增，icon 用项目内正方形 PNG | qg build 调试 RPK。正式签名、上传和厂商审核走[联盟](https://www.quickapp.cn/openness/quickGame) | adUnits 对象键为 oppo、vivo、mi、honor。仅取当前厂商广告位。未配置或未知厂商隐藏入口。华为另行接入 |

### 准备工具

只装目标需要的包。以下是验证时使用的版本，建议在可信项目内用已有包管理器锁定。TapTap、Toy、抖音小站和 233 走各自官方入口授权。外部工具可能有自更新、联网和本机日志行为。

~~~bash
npm install --prefix "$PWD" -D miniprogram-ci@2.1.31
npm install --prefix "$PWD" -D tt-minigame-ide-cli@2.1.2 @douyin-minigame/cli@0.10.0
npm install --prefix "$PWD" -D minidev@2.2.5
npm install --prefix "$PWD" -D @quick-game/cli@1.9.0
npm install --prefix "$PWD" -D @poki/cli@0.3.0
~~~

已登录的官方账号可能有多款游戏。逐个核对目标 ID，避免切错主体。所有 ID 都建议使用 JSON 字符串。`doctor` 判断本地配置和工具，不推断登录、资质、配额、合同或广告填充。`check --official` 对人工渠道可能只支持本地 build，检查范围见返回的 check 字段。

### 从现有游戏迁移

1. 普通浏览器游戏先接 HTML 目标。把广告代码从业务逻辑中移到统一奖励入口。构建器会按目标选择桥接实现，无法替开发者彻底清理原包已有的第三方脚本。
2. 可移植 Canvas 仅需提供一个不依赖 DOM 或导入语句的自包含 JS 文件。顶层 canvas 指向 source 内文件名，定义 `function startGame(canvas, port, env)`。示例取 env.width、height、dpr、safe 和 touch(fn)，并提供 env.redraw 回调。此路径只复制玩法文件，不会自动收集外部素材。
3. 大型游戏按引擎导出。用 `"wechat":{"appId":"wx…","adUnitId":"adunit-…","project":"build/wechatgame"}` 指定工程目录，游戏入口引用生成的 `h5port.js`。Lightfold 为兼容已有工程保留这个桥接文件名。需要分包、素材或引擎运行库时优先选这条路。不能把凭证、私有配置或 source map 放进产物。
4. 先通过实际宿主验证屏幕、音频、后台恢复、卡顿和错误路径。普通浏览器试玩只证明 Web 路径。平台资格、游戏内容审核、支付和广告资质应以后台结果为准。
