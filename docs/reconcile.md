# 广告收入与到账巡检

在已有 Lightfold 项目执行 `audit-income`。核对一个渠道在指定日期内是否收齐广告日报、是否有计费展示和分成收入、账期是否覆盖这些日期，以及该账单扣费后到账是否相符。每个渠道独立核对。这里的 `reconcile` 旧命令仍用于处理上传回执。

## 从普通 H5 工程演练

~~~bash
lightfold enable wechat,toutiao
lightfold audit-income init --to wechat,toutiao --source preview
lightfold settle import ad-cash.preview.csv --source preview
lightfold audit-income ad-daily.preview.json --to wechat,toutiao --source preview --json
~~~

首次核账预期退出码为 2。两端各一张演练账单、七天日报。每端收入 105 元，扣 1 元费用后应收 104 元，模拟到账 100 元。每端独立报出 4 元差额。以下命令补入第二笔流水，再做一次核对。

~~~bash
lightfold settle import ad-extra.preview.csv --source preview
lightfold audit-income --to wechat,toutiao --source preview --json
lightfold audit-income --to wechat,toutiao --source live --json
~~~

补款后演练结果为 matched。在空项目中，最后的业务检查仍然报缺数据。示例不上传、不调用广告、不生成真实收益。重复执行请使用同一日期窗口。init 不会覆盖已有文件，如隔天复测，可传生成时输出的 --end。

## 正式业务和定时检查

在项目目录将平台账单和收款凭据按 [单据格式](settle.md) 核实后导入。命令默认检查业务数据 live，以北京时间昨天为截止日，向前七天。未加 --online 不访问平台。

~~~bash
lightfold settle import cash.csv --source live
lightfold audit-income daily.json --to wechat,toutiao --source live --days 31 --end 2026-10-31 --json
lightfold audit-income --to wechat,toutiao --days 31 --end 2026-10-31 --json
~~~

第一条登记账单及银行到账流水。第二条将已有广告日报存入当前游戏的本机业务库并核对。第三条可放进已有定时任务，输出机器可读结果。每天更新日报后，省略 --end 可滚动检查最近窗口。若在出账前检查，本期账单缺失会保留为待核对。历史未结项目请在出账和补款后再次按原账期核对。

- 退出码 0 表示核对项目都满足，或 init 成功生成演练文件。2 表示告警、未核实或在线检查失败。1 表示命令参数、文件或导入错误。
- 按 `items[].channel` 和 `alerts[].code` 处理告警。可用日期和账单号进一步区分。核账不会向外发消息。请控制日志的可见范围。
- `MISSING_DAILY` 表示缺日或缺部分版本数据。窗口收入和计费展示将为 null。已明确填零的全窗口会触发 NO_IMPRESSIONS 或 NO_REVENUE。
- `MISSING_BILL` 表示部分日期暂未被账期覆盖。OVERLAP 表示账期重叠，此渠道暂停汇总。INCOMPLETE_PERIOD 表示整张账单缺日报或无法完整比较。BILL_MISMATCH 给出账单总额减该整期广告日报合计的差额。
- `UNDERPAID` 和 `OVERPAID` 逐单提示少收和多收。尚在渠道打款周期内的少收不等于逾期。账单金额减费用为应收，到账减应收为差额。不会用同一渠道另一张账单的超收抵消少收。
- `SYNC_INCOMPLETE` 表示本次在线读取失败、缺日或与本地数据冲突。此时历史本地值仍可查看，不能视为本次获取的读数。

窗口以广告发生日为准。窗口只要和账期有交集，就以整张账单核对，汇总截至北京时间今天的到账记录，包括月末之后的补款。输出中的 wholeBillTotals 与窗口日报不相加。金额为人民币整数分，单独核对广告收入。导入数据的游戏归属、授权、账期、币种及口径须由负责人确认。

## 三种日报输入

**标准化 JSON。** 在项目根目录保存 daily.json，game 使用 h5port.json 中的 id。将下面演练格式替换为实际数据后才可用于业务。预览与业务来源必须同时在文件和命令中匹配。

~~~json
{
  "game": "my-game",
  "source": "preview",
  "rows": [
    {"day": "2026-10-31", "channel": "wechat", "version": "unknown", "impressions": 700, "revenueFen": 2530},
    {"day": "2026-10-31", "channel": "toutiao", "version": "unknown", "impressions": 500, "revenueFen": 2100}
  ]
}
~~~

同一渠道同一天，不混用全版本 unknown 与分版本日报。单个文件中的重复维度或越出选定窗口的行会整批拒绝。与本机一致的行自动去重，冲突时请先核对数据源，禁止静默覆盖。导入成功后，出现账单未齐等告警仍保留已确认日报。8 MiB 和 2 万行以内。不得将文件放入游戏资源目录。

**微信既有报表。** 可以改用一个渠道的 JSON 包装对象，包含 source、game、channel、appId、response。前四个字段由导入方核实和填写，channel 为 wechat。response 填一个数组，按页放入已有 publisher_adpos_general 原始返回对象，核对 total_num 和每页 base_resp.ret。逐日聚合各广告位 income 分与 exposure_count，重复广告位会触发错误。

**抖音小游戏既有报表。** 也可使用 source、game、channel、appId、summary、response。channel 为 toutiao。把已导出的广告报表 summary.json 和 raw_response.json 的 JSON 内容依次放在 summary 与 response，核对 revenue:ad-income-query 的行数。按明细 showCount 和 incomeAfterShare 汇总，后者从元按日四舍五入为分，不加汇总行。只导入脱敏业务数据，不要保存令牌。两个平台包装对象中的 appId 需与当前项目匹配，不能证明原始报表确属该应用，仍须人工确认。

## 可选在线核对

~~~bash
lightfold audit-income --to wechat --online --days 7 --json
~~~

仅微信使用已有 H5PORT_WX_TOKEN 读取广告报表，另须在环境中声明该凭据所属 H5PORT_WX_APP_ID，与当前项目配置的 appId 匹配。声明仅用于防误选，不代替官方权限验证。请通过自己的凭据管理工具传入，勿放进游戏包、日志或命令行。无登录、换取凭据、上传或支付操作。完整且符合校验的日报才会合入本地 live 库。各渠道独立写入，缺日、无权限或响应异常的渠道保留旧值并返回告警。

抖音小游戏使用上面的已有报表路径。为避免工具隐式刷新会话，带 --online 选择 toutiao 时不会启动 dymg，并返回 SYNC_INCOMPLETE。若同时选择微信，微信仍会按授权条件尝试读取。在线最多 90 天，截止日最晚昨天，本地最多 366 天。
