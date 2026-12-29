# 从一次广告播放到渠道对账

## 先确定要比较的数字

在已有 H5 项目执行 `lightfold recommend --goal ads`。它会把网页、需要移植的渠道、人工交接和缺少配置的目标分开。优先级仅表示当前技术准备程度，不预测平台收入。用实际假设检验是否值得进行小流量试发。

~~~bash
lightfold estimate --players 1000 --requests 2 --show-rate 80 --ecpm 25 --cost 30
~~~

这里假设日活 1000，每人每天发出 2 次请求，其中 80% 成为计费展示，每千次计费展示回报 25 元，当天成本 30 元。算出收入 40 元，扣除输入成本后剩 10 元。若 eCPM 下降 30%，结果变为负 2 元。这个例子只展示算术关系，实际平台会有填充、分账和结算差异。

## 获取平台数据

~~~bash
lightfold native taptap stats --days 7
lightfold native taptap sign
lightfold native bilibili stats --days 14
lightfold native poki earnings --days 7 --dry-run
lightfold sync taptap stats --days 7
lightfold sync wechat ads --days 7
lightfold sync toutiao ads --days 7
lightfold sync toutiao stats --days 7
~~~

- native 为只读查询，结果返回给调用方。TapTap 提供设备和活动等指标，Toy 提供原生访问及互动。不同平台的设备、播放、访问和次留不可直接拼到同一列。Poki 的欧洲日界线、欧元和美元报表不直接合入人民币大盘。
- sync 写入本地业务库，默认到昨天。TapTap 按日活跃、新增设备分别合并到 users、newDevices，不推算广告收入。微信按广告位明细累计曝光和收入分，抖音小游戏读取平台分成后税前收入元并转分、计费展示、打开次数和活跃用户，不再相加 summary。显式核对凭证属于当前游戏。原生报表没有版本维度时落为 unknown。
- 其他渠道需由业务人员根据平台报表录入。金额仅使用人民币分，跨币种自行核对账期、汇率和转换依据。官方凭据只给对应进程，不写入 h5port.json。不要把真实凭据发给他人或放进游戏包。

## 导入并修订业务数据

示例文件在 starter/reports.json。日期、已配置渠道和版本构成唯一行。单日单渠道不能同时混用 unknown 和具体版本。每次提供广告收入需同时提供计费展示。缺数据时省略该字段，明确为零才填 0。

~~~json
[
  {"day":"2026-12-21","channel":"wechat","version":"unknown","visits":3050,"users":1880,"installs":150,"impressions":1800,"revenueFen":6000,"otherFen":500,"spendFen":4000,"settledFen":6200},
  {"day":"2026-12-21","channel":"bilibili","version":"1.0.0","visits":307,"users":181}
]
~~~

~~~bash
lightfold import reports.json
lightfold money --end 2026-12-21 --days 1
lightfold report --end 2026-12-21 --days 1 --html daily.html
lightfold serve --source live
~~~

导入会在事务内完成。默认仅更新传入字段，同一份文件重复导入不会翻倍。`--replace` 整行替换，省略项会清空。页面的 CSV 导出包含派生和事件字段，仅作分析，不能直接作为 JSON 导入。

| 指标 | 含义 |
|---|---|
| visits、users、installs | 平台逐行访问、用户、安装数。累计 users 为逐行之和，不代表跨日或跨端人数 |
| sessions、devices | 会话、渠道内匿名设备。用户清缓存或换端会改变标识 |
| entries、gameErrors | 从入口页进入游戏的次数和网页脚本异常次数。无入口页的游戏直接开局时不计 entries |
| plays、finishes | 业务代码上报开局和结束。结束包含失败、退出结算与获胜，不能据此推算胜率。跨自然日可能令结束率偏高或偏低 |
| requests、shows、rewards、errors | 客户端广告请求、展示、奖励、错误。不能作为结算依据 |
| impressions、revenueFen | 平台计费展示和广告收入。eCPM 将收入分转元后除以计费展示再乘 1000，按计费量加权 |
| otherFen | 其他净收入合计，如已扣渠道分成的内购、拉新或其他活动收入。原始分项与归因证明保留在财务系统 |
| spendFen、settledFen | 当期投放成本和同一收入期已结算金额。结算差额按有对应收入且已结算的行计算 |
| 配对贡献、回收比 | 只比较同渠道同版本同日同时有支出和至少一类已报收入的行。已录收入减支出，或除以支出。未配对收支另列。未做买量用户归因，未扣除全部研发、税费和人力成本 |
| 设备次留 | 渠道同一设备首次启动后的下一个自然日再启动。只看次日已过完的群体，按设备计数汇总。历史缺失会导致偏差 |

统计日为北京时间。`money --json` 的 d1、recovery 单位为百分数，eCPM 单位为元，Fen 结尾为分。诊断示例中请求至展示低于 70%、展示至获奖低于 50%、结束率低于 35% 会给检查建议，分母至少 20，阈值是排查起点，并非行业标准。

## 采集和运营

`lightfold collect --port 4631` 只监听 127.0.0.1，提供 POST /events 与 GET /config/游戏ID/渠道。与操作台共用本地 SQLite。仅在具备网络许可与告知同意机制后，在 taptap、wechat、toutiao 或 web 的渠道块写入 `endpoint`，例如 https://metrics.example.com/port，末尾不带斜杠。由自有 HTTPS 网关代理到采集服务，剥掉 /port 前缀。微信、抖音还需配置相应域名。默认无外部采集。

SDK 在有 endpoint 时启动匿名会话，启动时获取配置，超时回落包内值。关闭着广告打包时无法通过线上配置强开。嵌入包内的排期在每次启动计算，联网端优先使用服务返回的生效配置。广告资格以平台为准。其他渠道使用静态配置和原生数据。需要延后同意时，请先在自有代码中实现隐私流程，暂不启用自动采集。

采集接口按游戏、渠道、事件 ID 去重，对广告再按会话、请求和终态去重。客户端上报能被伪造。上线还需部署域名、限流、鉴权、防刷、数据保留与删除机制、备份和监控。此版本不提供公网多租户后台。不要将 serve 或试玩端口暴露到公网。

## 自有联运收包

仅在自有服务或合作方实现此协议时使用。接收端和发送端需配置同一游戏 id 与环境变量 H5PORT_UPLOAD_TOKEN，长度至少 24 字符，由秘密管理系统提供。接收端执行 `lightfold depot --port 4632`，对外使用 HTTPS 代理。发送端 web.receiver 填接收服务前缀，执行 `lightfold publish --to web --execute`。

发送请求为 PUT /packages/游戏ID/版本/SHA256，Authorization 使用 Bearer 令牌，正文为 ZIP，响应 JSON 中 sha256 应与本地一致。收包服务只保留压缩包，不解压、不执行、不更新线上 CDN。生产接收方需要另行配置网络边界、配额、审计和上线审批。
