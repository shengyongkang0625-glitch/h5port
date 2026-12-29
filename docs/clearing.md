# 把广告日报、结算账单和银行流水放在一起核对

`clearing` 读取本地 CSV 或 TSV，用 JSON 清单把各家导出表的列名对应起来。它按广告发生日合并广告位收入，逐张核对平台账单，再按账单号核对实际入账。可先试算，确认日期、单位、差异和文件摘要后再导入。全程离线，不登录、不查银行、不付款，也不验证文件真伪。

## 五分钟演练

在新的 Lightfold 项目内运行，默认清单名是 `clearing.json`。一次选一个已启用广告能力的渠道，示例选微信。演练文件使用虚构的数据和单号。

~~~bash
lightfold clearing init --to wechat --source preview --json
lightfold clearing check --to wechat --source preview --json
lightfold clearing import --to wechat --source preview --json
lightfold clearing import --to wechat --source preview --json
lightfold settle show --to wechat --source preview --json
~~~

- `init` 生成清单、日报 CSV、账单 CSV、到账 TSV，不覆盖现有文件。演练窗口截至北京时间昨天，可加 `--end YYYY-MM-DD` 固定日期。
- `check` 在本机账本试算后回滚，`committed` 为 false。三行模拟广告数据合并为两天，计费展示 2200 次，分成 105 元。账单扣费 1 元，应收 104 元。两笔模拟到账分别为 100 元和 4 元，差额为零。
- 第一次 `import` 写入两天日报、一张账单、两笔到账。再次运行，`repeated` 为 true，`daily.duplicates` 为 2，`settlement.duplicates` 为 3。已有的 [账单查询](settle.md) 和 [收入巡检](reconcile.md) 可读到同一批数据。

## 准备自己的导出表

请先按应用、币种、渠道和交易方向筛选，保留已出账单和已成功入账的贷方流水。去除汇总行、其他收入、退款、待处理交易和无关个人信息。银行未提供的应用、币种、状态等信息需要操作者核实，工具只检查映射的列。每次核对一个人民币广告收入窗口。

参考生成的清单另建业务清单，使用实际文件、业务标识和原始凭证金额。以下仅示意列名映射。路径从项目根目录算起，所有文件都要保存在游戏资源目录外，不要放进发布包或提交到版本库。

~~~json
{
  "source": "live",
  "game": "your-game",
  "channel": "wechat",
  "appId": "替换为对应项目的应用标识",
  "currency": "CNY",
  "start": "2026-10-01",
  "end": "2026-10-31",
  "daily": {
    "file": "finance/daily.csv", "unit": "yuan",
    "columns": {"appId":"应用ID", "day":"日期", "slot":"广告位编号", "impressions":"计费展示", "amount":"分成后收入"}
  },
  "bills": {
    "file": "finance/bills.csv", "unit": "yuan",
    "columns": {"appId":"应用ID", "id":"结算单号", "day":"出账日", "start":"账期开始", "end":"账期结束", "amount":"扣费前金额", "fee":"扣费"}
  },
  "receipts": {
    "file": "finance/credits.tsv", "unit": "fen",
    "columns": {"id":"交易流水号", "billId":"结算单号", "day":"入账日期", "amount":"贷方金额", "currency":"币种"}
  }
}
~~~

- 每次提供一到三张表。已有平台日报可直接复用，省略 `daily`。后续补款只提供 `receipts` 即可。账单必须已存在或在本批中。起止日包含首尾，共 1 至 366 天。日报和新账期都应位于窗口内，出账和到账可晚于窗口，所有日期最晚到北京时间今天。
- `source` 和 `channel` 要与命令行一致，`game` 要与项目 id 一致。业务 `appId` 取渠道配置里的 appId、gameId 或 packageName。没有这些字段的渠道用项目 id，空配置需先补齐。日报和账单必须有应用标识列，缺少时请先人工核实并补列。首次通过本命令导入业务数据后，同项目同渠道绑定该标识。旧流程没有登记此关联，请先核对历史数据归属。
- `columns` 的值是表内实际列名。每张表可额外映射 `source`、`game`、`channel`、`currency`，银行表也可映射 `appId`，映射的这些字段逐行校验。日报无 `slot` 时一天仅一行，有则每个广告位每天一行。按全版本 unknown 入库，与同日分版本数据冲突时拒绝。
- 账单 `fee` 填实际扣费，无扣费填 0。[单号](settle.md) 使用 1 至 96 位英文、数字或 . _ / -，以英文或数字开头。流水按稳定唯一编号去重，可将同一账单分多笔收款。银行无账单号列时，去掉 `columns.billId`，在 `receipts` 中新增 `"links": {"R01":"B01","R02":"B01"}`，用实际脱敏编号逐笔对应。工具不会按金额猜测匹配。合并打款需先按凭证核实并分摊，采用唯一子编号。
- `unit` 为 yuan 时金额最多两位小数，为 fen 时必须为整数。仅非负数，到账必须为正。用英文千分位逗号时 CSV 字段要加双引号。表内日期可用 2026-10-01、2026/10/1、2026.10.1 或 20261001。支持 UTF-8、BOM、带引号的逗号与换行。清单限 1 MiB，每个表限 8 MiB、256 列、20000 行，账单加流水总计最多 20000 行。
- 建议为每张表提供可选的 `rows` 和 `totalFen`，分别填原表明细行数和金额合计分。账单金额按扣费前计算。两项均从原凭证独立核实，以发现漏行、误用元分或重复计入小计。

~~~bash
lightfold clearing check finance/october.json --to wechat --source live --json
lightfold clearing import finance/october.json --to wechat --source live --json
lightfold audit-income --to wechat --source live --days 31 --end 2026-10-31 --json
~~~

## 判读结果

`files` 是本批各文件的 SHA-256、行数和金额。`batch` 包含清单和各表摘要，核对时请保留输出，并比对试算与实际导入的批次号。导入会重新读取文件，文件变化不会自动阻止导入。清单或文件字节变化会改变批次号，账本仍按日报维度及单号去重。批次摘要存入本地 SQLite，原始文件和未映射备注不写进账本。

`bills[].dailyGapFen` 是账单金额减整期日报，`gapFen` 是累计到账减扣费后应收，单位均为分。日报、账单和到账分别核对，不能相加。看逐单告警，即使合计为零也可能一笔多收、一笔少收。晚到的补款按原账期复查。

| 退出码 | 含义 |
| --- | --- |
| 0 | 已生成样例，或本次核对无告警。只有 import 会写入账本。 |
| 1 | 输入错误、应用或来源不符、同号冲突、重复账期或流水错配等，整批拒绝。 |
| 2 | 有效数据存在差异、缺报、未出账或未收齐等告警。check 已回滚，import 已保留本批有效数据。查看 alerts。 |

演练不代表真实广告展示或已收到款项。业务数据仍以原始凭证和实际授权为准。
