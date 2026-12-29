# Lightfold · 微信经营大盘

已有服务端凭据时，Lightfold 用微信官方接口查询，直接输出一份可离线打开的 HTML。没有常驻服务器也可以在自己的 Mac 上运行。不要把凭据交给游戏、网页或其他客户端。微信公众平台扫码登录只能说明网页会话可用。请勿复制后台链接、Cookie 或网页 token。

## 报表工程

用 Node.js 22.13 或更新版本。在工程目录中建立 `h5port.json`，替换示例中的游戏标识、名称与 AppID。只查报表不需要上传密钥和游戏包，示例版本仅为配置占位。

~~~json
{
  "id": "my-game",
  "name": "我的游戏",
  "version": "0.0.0",
  "source": "web",
  "orientation": "portrait",
  "channels": {
    "wechat": { "appId": "wx替换为实际应用编号", "reportTool": "wxgame" }
  }
}
~~~

- `wxgame` 分别查广告与用户分析。两组权限独立。广告没有权限时依然尝试读取访问和留存。遇到微信错误 61502，Lightfold 会复用本批调用凭据，改用小游戏专用分析查询该组指标。
- `wxstats` 只查用户分析，适合尚未开通流量主的应用。
- 省略 `reportTool` 沿用旧版的广告报表模式。外部授权清单和工程如果都指定模式，两者要一致。

## 用已有令牌严格只读查询

~~~sh
lightfold hub accounts ./project --to wechat --out "$HOME/lightfold-wechat.json"
~~~

只需生成一次。该文件要在所有游戏工程外、仅本人可读写。用本机编辑器将这款游戏现有的服务端接口调用凭据写到 `token`，有到期时间时一并填写 `expiresAt`。不要把 AppSecret 写入清单。第三方平台代调用日趋势和日留存需具备微信规定的权限集 18，并使用对应应用的授权令牌。

~~~sh
export H5PORT_REPORT_KEYS="$HOME/lightfold-wechat.json"
lightfold hub accounts ./project --to wechat --pull --days 14 --html ./微信经营核验.html
~~~

文件名必须未被占用。默认截至北京时间昨天，可指定 `--end YYYY-MM-DD`。使用 `--days` 选择 1 至 90 天。快照默认打开「渠道连接」，展示本次查询的读数、缺口和归属依据。未完成核验时命令可返回状态码 2，仍请检查快照中各接口的结果。若缺少或已过期的令牌导致查询被阻断，Lightfold 不会自行签发。

## 本机每日查询

只启用微信的独立工程可用 `hub wx-local`。输出目录须在工程外且权限为 700，Lightfold 可以新建。此模式默认仍只使用已有令牌，需要外部系统在令牌到期时更新授权清单。

~~~sh
lightfold hub wx-local ./project --pull --days 14 --out "$HOME/lightfold-wx-reports" --at 09:00
~~~

省略 `--at` 立即查询一次。指定时间后保持进程运行，北京时间到点后每天尝试一次。当天已经过点且尚未运行时会立即执行。同一配置当日已尝试，即使失败也不会反复弹窗。处理原因后可用单次命令重新核验。按 Ctrl+C 停止，未安装开机任务。每次生成带日期的新文件，历史文件要按经营数据保护。

## 没有服务器时的可选授权

**以下凭据申请超出纯只读核验范围。** 只有在应用管理员单独允许申请凭据后，才使用 `--issue-stable`。若只允许查询，请停在上一步。仅有 AppID 和网页会话无法完成首次 API 验收。

1. 在自己的 Mac 上把该应用已有的 AppSecret 存入钥匙串。下面的命令只在本机运行，最后的 `-w` 由系统提示输入，命令行里只填 AppID。不要使用 `-A` 或将密钥放进命令行。已存在的项目不会被替换。若未保存原密钥，请先找应用管理员核对。Lightfold 不会重置密钥或改白名单。

~~~sh
/usr/bin/security add-generic-password -s org.h5port.wechat.report -a '替换为实际AppID' -T "" -w
~~~

2. 在未设置外部报表令牌的新终端里，得到明确授权后再执行以下命令。钥匙串如弹出确认，先核对申请的程序及项目名。

~~~sh
lightfold hub wx-local ./project --pull --out "$HOME/lightfold-wx-reports" --days 14 --issue-stable
~~~

3. 明确允许每日申请后，可在同一命令上添加 `--at 09:00`。Mac 需要开机并保持进程运行。Lightfold 向[微信稳定版凭据接口](https://developers.weixin.qq.com/minigame/dev/api-backend/access-token/api_getstableaccesstoken.html)发送该应用的 AppID 和 AppSecret。普通模式 `force_refresh=false` 仍可能首次签发、提前更新或要求管理员确认。返回的调用凭据仅用于当次进程。密钥和令牌均不写入 HTML、日报或项目配置。

## 怎样看结果

### 小游戏专用分析

微信通用分析接口可能对小游戏返回 61502。Lightfold 会丢弃该组通用接口的不完整结果，按[小游戏分析官方指引](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/data-analysis.html)逐日请求 [getGameAnalysisData](https://developers.weixin.qq.com/minigame/dev/api-backend/data-analysis/api_analysis.getgameanalysisdata.html)。专用接口需要小游戏自己的服务端令牌，不支持第三方平台代调用。不会因接口切换自动申请新令牌。统计范围从北京时间当日零点到次日零点，不按平台或人群分组。

|指标|微信指标 ID|读数解释|
|---|---|---|
|日活人数|`1000001:5`|当日去重的用户数|
|访问次数|`1000001:6`|小游戏访问次数，单独展示，不合入通用页面 PV|
|注册用户数|`1000011:3`|首次登录的用户，独立于通用接口的新用户口径|
|注册次日留存原值|`1000021:3`|按微信统计日展示，定义涉及第 1 天的回访|
|注册七日留存原值|`1000021:5`|按微信统计日展示，定义涉及第 6 天的回访|

专用留存保留微信返回的数值与日期，不推算百分比，不与通用 D1、D3、D7 拼接。每个自然日最多查询上述五项指标，14 天共 70 个专用读数。没有 `metric_value` 的记录属于缺报，明确的 0 才是零值。61503 表示尚未就绪。广告接口返回 1807 或 2009 时，请核对该应用的流量主资格，广告收入仍然未知。查询不会开通或修改流量主。

### 请求频率和空报核验

Lightfold 会在同一进程内为同一 AppID 的专用分析查询排队，按至少 2.2 秒的间隔发送。若微信返回 `-10094011`，会等待约 65 秒，仅重试当前日期的当前指标一次，使用本批次的调用凭据。此时间间隔是 Lightfold 的保守设置，微信实际限额可能变化。不要并行启动多个进程查询同一个游戏。70 个指标请求通常需要数分钟。

已核验应用的快照会展示逐日记录。微信返回对应日期但没有 `metric_value` 时显示「缺数值」，返回空数组显示「空列表」，返回 61503 显示「未就绪」。它们都不能证明游戏未发布、没人玩或收入为零。真实上线状态请查看微信公众平台「管理 → 版本管理 → 线上版本」。[查询小程序版本信息](https://developers.weixin.qq.com/doc/oplatform/openApi/miniprogram-management/code-management/api_getversioninfo.html)使用第三方平台代调用权限。普通小游戏分析令牌不适用于该接口。

### 通用分析与广告

|微信官方数据源|Lightfold 显示|核对方法|
|---|---|---|
|[日趋势](https://developers.weixin.qq.com/miniprogram/dev/server/API/data-analysis/visit-trend/api_getdailyvisittrend.html)|日活、新用户、打开次数、访问次数|每天单独查。跨天用户数不可直接相加，打开不代表开局|
|[日留存](https://developers.weixin.qq.com/miniprogram/dev/server/API/data-analysis/visit-retain/api_getdailyretain.html)|新增用户第 1、3、7 天留存|按首次访问日期统计，回访人数除以当日新增。趋势和留存新增基数冲突时隔离留存。无新增、留存尚未成熟或缺报均不补零|
|[小游戏广告数据](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/ad/ad-data-interface.html)|曝光、广告收入、eCPM|流量主广告位清单与汇总。收入按分读取，千次曝光收入按实际曝光计算。报表收入未核对到账|

读取成功与应用归属分开标注。日趋势和日留存单独成功无法证明外部令牌属于哪款应用。同批广告位清单的应用标识全部匹配，或本次直接用目标应用的凭据申请成功，才有应用归属依据。发现其他 AppID 时整批隔离。结果不证明当前开发者的管理员身份。查询仅更新本机核验记录，不自动写入正式日报，不上传、不送审、不改微信配置。
