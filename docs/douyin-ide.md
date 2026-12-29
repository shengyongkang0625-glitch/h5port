# 在抖音开发者工具中验证小游戏和上传测试版

用于已绑定真实 AppID、可信的本地 Lightfold 工程。当前实测环境为 macOS arm64、抖音开发者工具 4.5.7、Node.js 24。其他系统需有可直接执行的官方命令。请先阅读[抖音官方开发者工具说明](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/dev-tools/developer-instrument/ai/ide-skill)。

1. 启动开发者工具，登录拥有该作品权限的账号。网页登录、IDE 登录和经营报表授权互相独立。
2. 接入时可用 `lightfold init ./game.zip --version 1.0.3` 指定本次版本。进入工程后用 `lightfold connect --discover --to 抖音`，核对正式 AppID 后运行候选绑定命令。抖音小游戏用 `toutiao`，小站用 `douyin`。
3. 在工程根目录运行下面的命令。首次使用时，核对官方客户端弹窗中的调用方。独立运行显示 Lightfold。由 Codex 代理执行时使用该代理的客户端名。拒绝授权后停止。
4. macOS 下自动查找用户目录 .local/bin/douyinide 或官方应用默认目录。也可设置 H5PORT_DOUYIN_IDE 指向自己信任的官方启动程序绝对路径。禁止将游戏包内的可执行程序作为开发工具。

## 先用官方模拟器检查发行包

先运行第一条。需要验证具体操作时，可改用第二条并提供[路线文件](#路线格式)。

~~~sh
lightfold check --to toutiao --official --ide --json
lightfold check --to toutiao --official --ide --journey journey.json --json
~~~

- 省略 --ide 时，抖音的 --official 只做工具入口与包结构检查，level 为 tool-only。IDE 模式独立调用 douyinide，无需再安装 tt-minigame-ide-cli。
- IDE 模式会将本次构建写入独立目录，按账号列表、AppID、项目路径、项目类型和窗口 ID 校验。触发模拟器编译后，再检查 tt 运行时、视口、非空截图和控制台。compiled 为 true 表明已观察到启动，未提供路线时 journeyVerified 仍为 false。
- 加路线时，退出成功还需确认画面有变化且存档断言从不成立变为成立。原存档已满足条件时会停止。校验后请查看截图，动画、操作提示和遮挡仍需人工判断。IDE 没有返回编译版本指纹，因此只核对本机 ZIP 与运行目录文件，不能证明内存中每个字节的版本。
- results[0].ideEvidence 指向工程 .h5port 下的本次记录。记录含 ZIP 的 SHA-256、窗口、视口及缩放、触控坐标、截图文件名与散列、错误数及请求数。截图可能包含游戏内容，分享前请检查。不会导出账号列表、原始存档、网络正文或完整控制台日志。
- 只运行可信代码。IDE 导入本机工程后，游戏可能写入存档并发起网络请求。`check` 不会清缓存、关闭其他窗口、上传版本或推送预览。请保留本次工程、截图和预检记录供后续核对。

## 0.15.6 的上传、预览与调试

以下三项可按需单独使用。都需当前发行包通过上述 IDE 检查，AppID、ZIP 或工程内容变更后请重新检查。执行前核对 IDE 账号有该非沙盒小游戏的权限。诊断副本、本地房间和测试广告占位不能作为发行包。

**先看计划。** 下面的命令仅在本机构建和核对。确认目标和影响后，在所选命令末尾加 `--execute` 执行。

~~~sh
lightfold publish --ide --to toutiao --json
lightfold preview --ide --to toutiao --json
lightfold debug --ide --to toutiao --json
~~~

### 上传开发版

同一份工程可能通过模拟器编译，却被上传时的解析器拒绝。对绑定 AppID 的自动转换抖音发行工程，Lightfold 会在计算包摘要前将高版本语法转换为 ES2016，原始 H5 保持不变。官方预检明确拒绝侧边栏或出现上传编译语法错误时，请修复后重新运行检查。上传成功的 `preflightWarnings` 表示官方工具附带的建议行数。

`publish` 上传成功会**覆盖默认测试通道已有的测试版本**。执行前请核对 `results[0]` 的 `target`、`version` 和 `sha256`。收到回执后状态为 `uploaded`，不会自动提审或上线。若返回 `reused: true`，沿用的是本地记录。远端现状请在抖音开放平台的[开发版本管理](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/guide/minigame/examineguide)中核对。

如需在本次授权上传后显示开发版测试码，可在同一条上传命令前设置环境变量 `H5PORT_DY_QR=1`。仅对已识别的官方短链接在本机生成临时 PNG，路径写入标准错误，链接和图片不进入 JSON 回执。测试码只给获准的测试人员，验证后删除。历史回执不会重新生成测试码。不要为了取码重复上传。

遇到 `unknown` 或中断后仍显示 `running`，**不要直接重传**。确认上传进程已停止，再按 AppID、版本号、上传时间和更新日志核对默认通道。将下方的 `回执键` 替换为 `results[0].key` 或 `lightfold history --to toutiao --json` 中对应记录的 `k`。

- 已确认上传成功，运行 `lightfold reconcile toutiao 回执键 uploaded`，本地标记为 `confirmed`。
- 已确认没有上传，运行 `lightfold reconcile toutiao 回执键 absent`，本地标记为 `retryable`，之后才可重新上传。
- 无法确认时保留原状态。以上核对命令仅修改本地记录。

### 扫码预览发行包

`preview` 执行后会临时上传预览包并生成二维码，不推送到设备，也不替换测试版本。`awaiting-scan` 表示图片已就绪。打开 `filePath` 指向的临时图片，用有权限的抖音账号扫码，亲自检查首屏和触控。请勿转发，用后删除。扫码预览不会建立真机调试会话。加 `--show-in-ide` 会在匹配的工程窗口显示二维码，同时输出临时文件。

已绑定 AppID 的自动转换发行包新增[侧边栏复访](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/open-ability/sidebar/Introduction-for-tech)入口。设备支持时，可在首屏点「侧边栏礼」→「前往侧边栏」。从抖音首页侧边栏点游戏图标返回，即可解锁本机纪念徽章「回归之星」，不涉及货币。原生工程由开发者自行接入。若官方上传预检明确提示缺少侧边栏复访，状态为 `failed`，请完成接入后重新运行 IDE 检查。

### 准备真机调试

`debug` 执行后定位或打开已检查的发行工程。`awaiting-device` 表示窗口已就绪，`deviceVerified` 仍为 `false`。按 `windowId` 和 `projectPath` 找到对应窗口，选择「工具 → 真机调试」。[Lite 模式](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/lite-mode)可在「真机」面板开启调试、关闭推送。使用获授权的手机抖音扫码，按提示确认，看到[真机调试器](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/game-debug/real-machine-adjust)显示已连接后再检查画面、触控和控制台。

### 用诊断副本复核日志

仅支持自动转换的离线单机 H5。要记录绘制、触控和前后台切换，改用下方命令打开独立的[诊断副本](field.md)。副本禁用联网和广告，移除侧边栏入口，不能上传为发行版。

~~~sh
lightfold debug --ide --to toutiao --diagnostic --execute --json
~~~

按上节连接手机，清空调试控制台后冷启动一次。首屏出现后在游戏内点按并松手，切到后台再返回。将本次控制台日志保存为工程内、游戏资源目录外的 UTF-8 文件 `device.log`，最大 8 MiB。请保留全部诊断和异常行，勿混入其他运行或对外分享原始日志。

~~~sh
lightfold debug --ide --to toutiao --file device.log --json
~~~

`--file` 只做本地复核，不能与 `--execute` 或 `--diagnostic` 混用。Lightfold 提取 `H5PORT_FIELD` 记录，核对当前构建、阶段顺序和恢复后的帧数与绘制增量。只有 `review` 返回 `ok: true`，表示日志可供人工复核。其他判定退出码为 2，日志中的 `unknown` 表示设备平台不明。日志可修改，无法证明手机来源、扫码会话、实际画面或玩法，`sessionVerified` 和 `deviceVerified` 均保持 `false`。

## 路线格式

下面以横屏游戏为例。请根据首轮启动截图和游戏已有存档选择坐标和目标。使用逻辑视口坐标，截图像素先除以 screenshotScale。Lightfold 按实际视口缩放点按坐标，横竖屏不匹配会停止。

~~~json
{
  "width": 844,
  "height": 390,
  "startup": 1000,
  "steps": [{"tap":[422,311],"wait":1400}],
  "save": {"key":"progress","field":"levels.0.cleared","equals":true}
}
~~~

支持 1 至 24 次 tap，wait 单位为毫秒，存档字段按点分路径读取，可指定数组下标。留空 field 时对整个标量值核验。只允许声明式断言，不接受可执行脚本。play-mini 的 expect.canvasText、滑动等不受支持，遇到不兼容字段会拒绝执行。无可核验存档时只做启动检查，不能据此宣称玩法已验证。

经营指标见[抖音官方账号模式](accounts.md#抖音官方账号模式)。未上线游戏可能获得广告报表零值，同时无法取得用户行为。此时 hub accounts 会生成可查看的部分报告，退出码 2。不要把缺报算成零。
