# 从小游戏 ZIP 离线试玩

在包含 h5port.json 的项目里，先完成原始 H5 导入和小游戏适配。安装 Google Chrome。CLI 已包含 playwright-core，无需在游戏目录安装。只测试你信任的游戏。

~~~sh
lightfold play-mini --to wechat,toutiao --json
~~~

每次重新构建所选渠道，在独立的 Chromium 上下文里从实际 ZIP 读入 game.js，按相对路径解析 CommonJS 模块及包内资源。微信用 wx，抖音小游戏用 tt。模拟宿主提供画布、触控、前后台切换、临时存储、基础音频和本地激励回调。入口模块的 window、document、localStorage 等浏览器变量被遮蔽。第一个普通画布是主画布。每次运行重新清空存储。

先看 items 里的 before 截图、initial.labels 绘制文字及 initial.nodes 可观测节点，需要复现具体动作时，在工程目录内保存 route.json，不能使用 ../ 读取上级文件。页面变动只说明像素发生变化。网页 DOM 弹窗用 `smoke` 的 `expect.text` 或 `expect.selector`，小游戏可用 `expect.finalText` 断言操作结束后的可见文字。请同时核对截图，文字可能被其他图层挡住。节点只在适配器可提供时出现。截图坐标使用左上角原点，像素比为 1。横屏游戏请互换宽高并按新截图调整坐标。以下是点按后出现「第 1 关」文字的示例。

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

在命令末尾加 `--record` 会把每次启动、游戏实际上报的开局、结束、入口和激励回调记入本机 preview。每次独立上下文分配新的模拟设备和会话，重复运行会累积。使用 `lightfold report --source preview --html preview.html` 打开本机导出的大盘。游戏没有上报时不会根据触控次数猜测开局或结算。

## WebGL 与手机尺寸

着色器和 WebGL 字形无法直接读出文字。可在路线顶层指定 `"change":{"box":[300,130,52,50],"minPixels":200}`，取主屏中一块**静态**区域检查操作后变化的像素数。左上角 x、y、宽、高均以路线逻辑像素为单位。测试器会先记录一段空闲差异，动态背景不适用。像素变化仅代表画面变化，需查看截图、存档或业务事件确定含义。可用 `"dpr":2` 模拟高分屏，`"safe":[32,0,20,0]` 给出上右下左安全区边距。


## 本地双窗口和屏幕断言

含 file 协议备用路径及 BroadcastChannel 的游戏可以用 pair 测试本机双窗口。先运行一次带创建房间点按的 steps，读取输出 items[].nodes 和 initial.nodes 的 ID。路线根字段示例为 "pair":{"code":"roomCode","input":"roomInput","submit":"joinButton"}。三个值依次为第一屏房号文本、第二窗口输入框、加入按钮的元素 ID，不带井号。第二窗口会读第一窗口的短码，模拟键盘输入并加入。两边各有收发、对端有画面才算通信通过。截图见 pair.path。此类游戏仅用于本机离线演练，不允许交接或发布，不能替代真实服务器与会话验证。

可在路线根指定 "dpr":2 及 "safe":[47,0,34,0]（上右下左）。若游戏只有静态图块，增加 "change":{"box":[50,70,64,64],"minPixels":180} 可检查指定逻辑像素范围的变化，会先采样 180 毫秒排除持续动画。区域变化只证明像素响应。首末截图相同时，finalText 需要同时观察到新增事件，以及文字消失且像素不同的中间画面，例如结束后重回菜单。需同时确认局次、分数或存档来判定玩法。

pair 中可再加入 "turns":[{"host":"hostButton","peer":"otherButton","wait":2400}]。每项只点按双方各一个具有 ID 的可见按钮，等待后核对两边收到的新消息。用 expect.finalText 同时确认第一窗口的回合文字，并对照 pair.labels 与对端截图。每一回合的 wait 用毫秒表示，需覆盖游戏动画和网络模拟时间。

验证暂停再继续，可用 "expect":{"canvasText":"已暂停","goneText":"已暂停","finalText":"比赛中"}。会检查暂停文字新出现、末帧消失、比赛文字重绘。Canvas 文字来自绘制记录，仍可能被遮盖或与截图相差一帧，建议同时核对画面和业务状态。

## 检查真机常见的 2D 绘制差异

给同一条路线加上顶层字段 `"canvasProfile":"limited-2d"`，用 `lightfold play-mini --to toutiao --journey route.json --json` 对比标准模式和受限模式的末帧。受限模式模拟没有 `roundRect`、`multiply` 和 `screen` 绘制实际采用普通覆盖的情况。它只作用于本机测试窗口，无法代替手机验收。路线里的文字和比分即使通过，仍需查看截图。

Lightfold 绘制的圆形控件使用圆弧或二次曲线。对使用上述混合模式的自动转换抖音小游戏，运行时会在独立小画布上检查渐变像素。原生支持时保留原效果。仅当某种模式不可用或无法核实时，降低对应叠加层的透明度以保留底图。此时光影和色调可能与浏览器不同。
