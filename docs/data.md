# 数据接口 / Data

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
