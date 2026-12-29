# 广告账单和到账核对

拿到平台广告账单和银行流水后，用 `lightfold settle` 核对每张账单应收多少、分几次到账、还差多少。命令只读写本机 CSV 和当前游戏的 SQLite，不连接渠道或银行，不发起付款。

## 先在项目里试一遍

~~~bash
lightfold settle init settlement.csv
lightfold settle import settlement.csv
lightfold settle show --source preview --json
~~~

三个命令默认使用 `preview`。省略前两条命令的文件名会使用项目根目录的 `settlement.csv`。可以用 `--to` 选一个项目已配置且支持广告的渠道，默认按配置顺序选第一个。生成样例时可用 `--end YYYY-MM-DD` 固定最后一笔到账日。已有文件不会被覆盖。

样例包含两张账单和三笔到账。第一张账单 100 元，扣费 3 元，分两次收到 50 元和 47 元，已对平。第二张账单 30 元，扣费 1 元，只收到 25 元，尚差 4 元。汇总应收 12600 分，到账 12200 分，差额 −400 分。再次导入同一个文件，`inserted` 为 0，`duplicates` 为 5。

## 导入自己的数据

新建 UTF-8 CSV，按下面的顺序保留表头。只填账单和收款所需字段，单号可用稳定的脱敏编号。不要把收款账号、姓名、密钥或原始流水放进游戏资源目录。

~~~csv
source,game,channel,type,id,billId,day,start,end,currency,amountFen,feeFen
~~~

| 列名 | 账单行 | 到账行 |
|---|---|---|
| source | 业务数据填 live，演练填 preview | 必须与对应账单相同 |
| game、channel | h5port.json 的游戏 id 和渠道键 | 必须与对应账单相同 |
| type | bill | receipt |
| id | 平台账单号 | 每笔到账的唯一流水号 |
| billId | 留空 | 对应的账单号 |
| day | 出账日 | 实际到账日，不早于出账日 |
| start、end | 广告收入所属账期，含首尾日，结束日不晚于出账日 | 两列均留空 |
| currency | CNY | CNY |
| amountFen | 账单上扣除本次费用前的广告金额 | 实际收到的金额，须大于零 |
| feeFen | 本次扣除的费用，未扣费填 0，不能超过账单金额 | 留空，避免重复扣费 |

按北京时间填写 `YYYY-MM-DD`。金额为非负整数分，不接受小数或科学计数法。同一来源累计账单金额和累计到账金额各自不能超过 9007199254740991 分。平台金额已经扣过的费用不用再填。外币、负数冲销和自动拆分合并打款暂不支持。若一笔转账对应多张账单，应先按平台明细分摊，逐笔使用唯一子编号并核对分摊总额。

单号以英文字母或数字开头，最多 96 个字符，还可使用 `.`、`_`、`/` 和 `-`。保留前导零。演练样例的 `sample-` 前缀不能用于业务单号。每批最多 20000 条、8 MiB。

~~~bash
lightfold settle import bills.csv --source live
lightfold settle import payments.csv --source live
lightfold settle show --source live --end 2026-12-31 --json
lightfold settle show --source live --to wechat --end 2026-12-31 --days 31
~~~

- 导入前核对项目、来源和渠道。指定 `--to` 后文件里所有行都必须在所选渠道内。账单和流水可以放在同一个文件里，顺序不限。分开导入时先导账单。
- 同游戏、来源、渠道、类型和单号标识一条记录。重复导入相同内容会跳过。单号相同但内容冲突、找不到对应账单或任一行有误，整批撤回。请核对原始凭证，不要通过改号重复记账。当前命令不支持覆盖或删除历史记录。
- 查询默认显示截至北京时间今天已出账的所有账单，只计入截止日当天及之前的到账。指定 `--days` 后按**出账日**筛选最近 1 至 366 天，包含截止日。查历史欠款时省略 `--days`，避免漏掉早期账单。历史查询使用当前已导入的凭证日期，补录会影响既往查询。

## 读懂差额

`summary` 汇总全选范围，`byChannel` 分渠道汇总，`bills` 列出每张账单及到账明细，`warnings` 标明需要复核的单号。无符合条件的账单时 `summary` 为 `null`。

- 应收 `expectedFen` 等于账单金额 `amountFen` 减费用 `feeFen`。已到账 `paidFen` 是该单全部有效流水之和。差额 `gapFen` 等于已到账减应收，负数表示待收，正数表示超收。待收仅表示尚未录齐到账，不判断是否逾期。
- 即使汇总差额为零，也要检查未对平张数 `unmatched`，不同账单的差额可能互相抵消。少收合计 `shortFen` 和超收合计 `overFen` 均以非负数列示。
- 对业务账单，工具将同一渠道、同一账期的各版本广告日报 `revenueFen` 相加，得到 `dailyRevenueFen`。账单扣费前金额减去该值就是 `dailyGapFen`。缺日、已有日报行缺广告金额或同渠道账期重叠时，工具提示核查并将比对值留空。账期重叠的不同单号仍分别计入应收，请排查重复单据。平台分成、税费和无效流量调整也可能造成差异。
- [经营日报](operations.md) 的 `settledFen` 可能包含其他收入。账单和流水独立保存，不回填日报，也不计入日报的投放回收比。请勿把两边的收入或已结算金额相加。

没有到账凭证且应收大于零时，settle show 将到账、差额及受影响的汇总标为未知。unverifiedFen 单列缺凭证的应收金额。多游戏可用 duty --inbox 按日接收同一份跨游戏 CSV。
