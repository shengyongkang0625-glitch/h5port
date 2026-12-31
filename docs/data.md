# 数据接口 / Data

## Dashboard

从[源码目录](install.md#从源码运行)运行。将 `../game-port` 换成工程目录。TapTap 需先登录官方 CLI。仅在尚未绑定时运行 `connect`，用该游戏的开发者 ID 和应用 ID 替换占位符。绑定只改本地工程。

Run these commands [from a checkout](install.md#english). Replace `../game-port` with your project directory. Sign in to the official TapTap CLI first. If the game is already linked, skip `connect`. Otherwise substitute the developer and app IDs for this game. Linking changes the local project only.

~~~sh
node bin/lightfold.mjs connect --root ../game-port --to taptap --dev-id DEV_ID --app-id APP_ID
node bin/lightfold.mjs dashboard --root ../game-port --online --to taptap --days 14
~~~

**TapTap** · 只读查询截至北京时间昨天的完整自然日。商店浏览量合计有记录日的浏览次数。活跃设备、新增设备和内购净收入分别显示最近有记录的一天，具体日期见各指标下方。每日设备数相加无法得到去重玩家数。内购净收入保留平台原值，未换算成人民币。没有广告分成或到账记录时，不能据此推断收入为零。

The TapTap query is read-only and ends yesterday in Beijing time by default. Store views sum the page views on days with records. Active devices, new devices and net in-app revenue each show the latest recorded value and its date. Daily device counts cannot tell you how many distinct players visited over the whole period. The dashboard preserves the provider’s raw revenue value without currency conversion. Missing ad or payout records do not imply zero earnings.

**本机快照 / Local snapshots** · 查看已导入的日报和事件时省略 `--online`。正式记录与预览记录分开。空工程没有示例收入。HTML 包含经营数据，按私有文件保管。页面可离线打开，重新运行命令才会刷新。

Omit `--online` to read reports and events already stored locally. Live and preview records stay separate. Keep the generated HTML private. The page opens offline and shows a point-in-time snapshot. Run the command again for fresh data.

~~~sh
node bin/lightfold.mjs dashboard --root ../game-port --source live --days 7
node bin/lightfold.mjs dashboard --root ../game-port --source preview --no-open --json
~~~

`--no-open --json` 返回 `path`、`source`、`start`、`end` 等字段，不弹出浏览器。For scripts and agents, read `path`, `source`, `start` and `end` from JSON without launching a browser.

**旧工程 / Older projects** · 233 乐园和抖音小站的旧账本可能缺少能确认作品归属的信息。若读取被拦截，请保留原工程，在新工程里绑定目标作品并重新导入已核实来源的报表。

Earlier ledgers for 233 and Douyin Mini Site may lack a verifiable game identifier. If Lightfold blocks access, keep the old project intact. Link the correct game in a new project and import the original reports after verifying their source.

## 日报与对账 / Reports and reconciliation

`data tools --root PROJECT` 在本机查可用指标。带 `--online` 的查询使用平台授权。微信上传密钥和报表凭据分开，抖音 IDE 和 dymg 独立授权。平台无数据、缺权限和报表返回零值应分别处理。

默认查询北京时间最近 7 天。正式数据（`live`，默认）截至昨天，预览数据（`preview`）截至今天。比对时对两份查询指定相同的 `--end YYYY-MM-DD --days 7`，并检查返回的 `start` 和 `end`。缺记录的日期不能按零处理。

~~~sh
lightfold data --online --root ./game-port --to taptap --days 7 --json
lightfold data placements --online --root ./game-port --to toutiao --json
lightfold data import rows.json --source preview --root ./game-port --json
lightfold data --source preview --root ./game-port --json
~~~

`rows.json` 必须声明工程 id 和来源，至少含一条记录。以下为格式示意，日期须落在调用方的查询区间内。

~~~json
{"game":"your-project-id","source":"preview","rows":[{"channel":"wechat","day":"2026-01-01","version":"unknown","impressions":0,"revenueFen":0}]}
~~~

- `rows` 使用北京时间自然日，金额单位为人民币分。全版本用 `unknown`，同日同渠道不能混用全版本与分版本记录。广告曝光与收入成对出现。
- `events` 使用带时区的 `at`、`id`、`channel`、`version`、匿名 `uid`、`sid`、`name`，广告链路还需 `attempt`。
- `settlements` 接受账单和回款。三个数组在同一事务内提交。`preview` 与 `live` 分开保存。接入已有网关用 `data endpoint HTTPS_URL --to wechat`，只更新本地配置。清除用 `off`。
- `settle import FILE.csv --source live` 从工程目录导入账单。表头为 `source,game,channel,type,id,billId,day,start,end,currency,amountFen,feeFen`。账单 type 为 bill，到账凭证为 receipt 并填写 billId。用 `settle show --source live` 查看，默认来源为 preview。
- `income-proof --source live` 核对事件、日报和收款差额。`audit-income --online --to wechat` 会将只读查询的日报写入本地。分成、账单与回款属于同一资金链的不同记录，不能相加。
