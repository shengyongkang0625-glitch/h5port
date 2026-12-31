# 从小游戏 ZIP 离线试玩

0.44.1 的 `play-mini` 可用 `--json`，不接受 `--en`。验证重玩时请注意，`expect.finalText` 按子串匹配，`0 / 10` 也会匹配 `10 / 10`。请选择能区分前后状态的完整提示，结合 `items[].finalLabels` 和末帧截图确认结果。

在包含 lightfold.json 的项目里，先完成原始 H5 导入和小游戏适配。安装 Google Chrome。CLI 已包含 playwright-core，无需在游戏目录安装。只测试你信任的游戏。

~~~sh
lightfold play-mini --to wechat,toutiao --json
~~~

每次重新构建所选渠道，在独立的 Chromium 上下文里从实际 ZIP 读入 game.js，按相对路径解析 CommonJS 模块及包内资源。微信用 wx，抖音小游戏用 tt。模拟宿主提供画布、触控、前后台切换、临时存储、基础音频和本地激励回调。入口模块的 window、document、localStorage 等浏览器变量被遮蔽。第一个普通画布是主画布。每次运行重新清空存储。

先看 items 里的 path 末帧截图、initial.labels 绘制文字及 initial.nodes 可观测节点，需要复现具体动作时，在工程目录内保存 route.json，不能使用 ../ 读取上级文件。页面变动只说明像素发生变化。网页 DOM 弹窗用 `smoke` 的 `expect.text` 或 `expect.selector`，小游戏可用 `expect.finalText` 断言操作结束后的可见文字。请同时核对截图，文字可能被其他图层挡住。节点只在适配器可提供时出现。截图坐标使用左上角原点，像素比为 1。横屏游戏请互换宽高并按新截图调整坐标。以下是点按后出现「第 1 关」文字的示例。

~~~json
{
  "width": 390,
  "height": 844,
  "startup": 1200,
  "steps": [
    {"tap":[195,580],"wait":1000},
    {"lifecycle":"hide","wait":250},
    {"lifecycle":"show","wait":500}
  ],
  "expect": {"canvasText":"第 1 关"}
}
~~~

~~~sh
lightfold play-mini --to wechat,toutiao --journey route.json --json
~~~

- 轻触用 `{"tap":[x,y]}`，长按用 `{"hold":[x,y],"duration":800}`，拖动用 `{"drag":[[x1,y1],[x2,y2]],"duration":600}`。wait 是动作后的等待毫秒数，duration 是动作持续毫秒数，单步最长各 10 秒。每条路线至多 120 步。startup 是进入后、首次截图前的等待时间，默认 1200 毫秒，最多 20 秒。
- expect.canvasText 检查首屏之后出现的新 2D 文字。expect.finalText 核对末帧的文字记录。单独给出 finalText 时目标不能已经在首屏出现。二者跟踪文字锚点及 drawImage 到主屏的路径，排除未合成的离屏画布、透明文字和屏幕外锚点。无法判断遮挡、全部裁切、字形与 WebGL 像素，需结合截图确认。若游戏已接入事件，用 `"expect":{"event":"game_start"}` 检查该事件次数是否增加。也可在顶层写 `"save":{"key":"progress","field":"scene.level","equals":2}` 检查存档值是否变化并达到预期。field 留空字符串表示整个存储值。若指定多项则逐项检查，至少一次触控才能验收。
- 等待随机反馈可用 `{"tap":[180,580],"wait":160,"untilText":"继续游戏","maxTaps":80}`。看到文字后停止点按，上限 120 次，间隔 50 至 1000 毫秒，全路线最大 240 次动作。仍需单独指定业务断言。屏幕纯色或空白会报失败。
- 激励回调默认模拟跳过。可在顶层用 `"ad":"reward"`、`"ad":"skip"` 或 `"ad":"error"` 指定场景，配合 `"expect":{"ad":"reward"}` 等断言。此选项不会打开广告位，也不会自动调用广告。游戏须已配置入口和宿主激励调用，测试路线要点到该入口。回调只验证处理分支，核对发奖需另加事件或存档断言。不会产生平台展示或收入。
- initial 与操作后结果包括主画布尺寸 screen、绘制次数 draws、宿主 API 调用计数 api、触摸事件数 inputs、可见的存储键名 storageKeys、捕获文字 labels、事件列表 events 和计数 eventCounts。事件来源于适配器提供的调试读数。最终截图见 path。before 和 path 均相对工程目录，sha256 标识同一轮构建。分享报告前请检查画面和文字里的私密内容。
- launched 只代表入口启动和画布绘制。passed 表示指定断言成立。操作后无断言返回 inconclusive。脚本异常、缺资源、阻断的外部资源和断言不符会令该渠道 failed。任何 failed 或 inconclusive 使本轮返回非零。手写路线无法证明所有玩法和所有设备表现。

此工具不登录、不请求平台服务、不上传。浏览器内资源通过本机拦截提供，拦截外部请求和 WebSocket。宿主 request 仅返回失败。Chromium 的 DOM 原型、图像编解码、音频解锁、WebGL 和资源限制与真机有差异。模块变量遮蔽用于排查浏览器依赖，不能作为隔离不受信任代码的安全边界。官方开发者工具、真机触控与安全区、包体限制、真实授权和计费须另外验收。

在命令末尾加 `--record` 会把每次启动、游戏实际上报的开局、结束、入口和激励回调记入本机 preview。每次独立上下文分配新的模拟设备和会话，重复运行会累积。
