# Lightfold · 日常运营和自动经营值班

适合已用 Lightfold 接入的一个或多个游戏。使用 Node.js 22.13 以上版本，抖音 dymg 使用 Node.js 24。已有安装可直接使用下文命令。新装可运行 `npm install -g ./lightfold-0.23.0-rc.2.tgz --ignore-scripts`。

## 每天做判断

~~~sh
lightfold data tools
lightfold duty ./games --online --out ./日报
lightfold duty week ./games --out ./日报
~~~

把 ./games 换成存量工程的上级目录、单个工程，或列出多个工程目录。每个游戏 ID 只能有一份。还没有工程时用 `lightfold init 游戏.zip`，在生成的目录里用 `lightfold connect --interactive` 绑定公开作品 ID。日常不用编辑配置。没有报表授权时可去掉 `--online`，读取本机资料。

每日默认统计北京时间昨天，按今天检查交接是否过期。明确指定 `--end YYYY-MM-DD` 时，以这个完整统计日模拟当日值班。次日再执行会沿用同一事项。日报按游戏、渠道和岗位合并问题，每岗预览前三组，`--all` 列出全部。所有阈值是本地筛查规则。建议需要人判断，Lightfold 不会替你改投放、做活动、上传、提审或发布。

- **发行** 优先查在营风险、下线、驳回和过审待上线。审核从本轮提交起算，持续两个自然日升级。本地回执来自登记记录。更高版本在营可替代旧版驳回提醒，较早版本在营不能证明回滚。
- **运营** 先区分渠道查询失败、缺报和明确零值。看活跃、访问、新增是否同步变化，对照可比渠道，复核版本切换与活动触达。至少 3 个有值日才启用前 7 天中位数。下降至少 20% 时记录首次基准。活跃增长须基准与增量均至少 30、增幅至少 25%。回升期保留跌前参照，补齐和恢复移到进展区。
- **商业化** 缺一个版本的收入时，整天退出完整配对，并说明其余版本的已报收支。七天未配齐只看配对样本。零投放日不计算当日回收率。其他收入未核齐时停用整体回收判断。应收扣除费用，尚差和超收分列，缺凭证的到账一律未知。

## 安排值班和处理跟进

~~~sh
lightfold duty watch ./games --online --at 09:00 --out ./日报
~~~

在前台每天检查一次，按北京时间执行，Ctrl+C 停止。电脑休眠后同日唤醒仍可执行，跨日不补造。若使用已有调度器，可增加 `--once` 每次检查后退出。按同一目录、范围和时刻去重。修改工程绑定后要重新运行。已做过当日检查但有缺项时，先处理授权或缺失文件，再直接运行 duty 复查。工具未安装、授权失效不会自动登录。仅对已识别的短暂网络故障重试一次。

~~~sh
lightfold duty ./games --role 发行 --all
lightfold duty assign 0123456789 ./games --owner 小林 --due 2026-12-31
lightfold duty close 0123456789 ./games --note "已核实新回执，真机可进入"
lightfold duty week ./games --role 运营 --all
~~~

编号请换成日报里的十位编号，省略 #。负责人只登记到本机，未填写截止日时默认为值班日次日。改派可重复使用 assign。结案须填写实际处理结果。若风险证据还在，日报继续展示。正式来源 live 与演练 preview 相互隔离，跟进和复查要沿用同一来源与统计日期。岗位是阅读筛选，权限由本机账户管理。请限制本机报告与工程的访问权限。

## 直接复用官方工具

| 渠道 | 有绑定及授权时读取的内容 |
| --- | --- |
| [TapTap](https://developer.taptap.cn/v3/cli/skills/taptap-dashboard-stats/) | taptap-cli 读取 H5 包列表、广告条件、设备、商店详情、内购和留存。广告准入不证明有激励分成 |
| [抖音小游戏](https://www.npmjs.com/package/@douyin-minigame/cli) | 默认复用 dymg，读取行为及广告分成。已有专用报表配置时沿用。授权检查用 lightfold hub dy-auth status |
| [B 站 Toy](https://github.com/bilibili/toy/blob/main/skills/toy/SKILL.md) | 用 toy 核实账号和作品，读取 PV 与 UV。Toy Doctor 只做包检查 |
| [微信小游戏](https://developers.weixin.qq.com/minigame/dev/api-backend/data-analysis/api_analysis.getgameanalysisdata.html) | 继续用官方统计与流量主接口，依赖工程外既有服务端凭据 |
| 抖音小站、233 乐园 | 有相应绑定时用官方工具核对任务状态或作品版本，无法据此判断收入 |

`--online` 默认只查已绑定目标。可用 `--to TapTap,微信,抖音,B站` 缩小范围。只使用同批次、作品归属可核、统计截止日匹配且未超 24 小时的读数补充日报。查询失败后不会用老数据伪装新结果。接口不会覆盖本地实账，完整营收和实际到账仍需报表及银行回单。

## 有自有日报、回执和流水时

~~~sh
lightfold duty ./games --source live --inbox ./收件 --out ./日报
~~~

收件目录由你信任的报表系统提供。按到达日分别放在收件目录下的 YYYY-MM-DD 子目录内。Lightfold 只读取本次统计日的子目录，可接收多份文件和多款游戏，自动写入指定来源的本地账本。日报可携带早期缺失的行。不要提前放入未来数据。不能与渠道过滤同时使用。

- 标准日报 JSON 使用数组。每行需 game、source、channel、day、version，另加 users、visits、newDevices、spendFen 等实际指标。revenueFen 与 impressions 成对提供。金额用人民币整数分，未上报的列省略。分版本与全版本 unknown 不混用。
- 发行回执 JSON 每行需 game、source、channel、version、at、ref、status。at 为带时区的 ISO 时间，ref 为脱敏回执号，驳回要提供 note。状态依次按实际情况填 submitted、reviewing、approved、live、offline 或 rejected、revised。
- 账单 CSV 表头为 `source,game,channel,type,id,billId,day,start,end,currency,amountFen,feeFen`。类型为 bill 或 receipt，币种 CNY。同一笔到账不能重复挂到不同游戏或渠道。
- 同一批次格式或归属错误会撤销未提交的记录。重复运行跳过相同记录，已有非空数值冲突时停止，请先用 hub intake 核对修订。跨游戏分别提交，遇到进程崩溃后应重跑核查。账本导入与官方查询分开执行，渠道故障不会撤销已导入的本地文件。

## 报告和自动检查

用工程外的独立私有目录接收 HTML、文本、完整 JSON 和变化清单。每个工作区使用不同目录，同日同范围重跑会替换导出。HTML 可离线按日期、岗位切换。周报保留各日最后修订，断档会标明。重复查看保留当日进展 changes，仅 alerts 表示这次新触发的变化。所有信息仅在本机，不发送消息。

退出码 0 表示命令执行完成，1 表示输入或执行错误，2 表示覆盖或核验有缺项。加 `--strict` 时，高优先事项、逾期或无日报同样返回 2。离线看历史统计需明确给日期。详情可用 `lightfold duty --help`。


## 兼容已有工作台与 hub 命令

## 轮班时怎样用

先选择工作区和数据来源。`preview` 仅限演练，`live` 是运营方的正式记录，可能包括手工数据。所有日期按北京时间。

~~~sh
lightfold hub morning ./games --source live --json
lightfold hub duty ./games --source live --out ../reports
lightfold hub week ./games --source live --json
lightfold hub ./games --source live --days 7
~~~

- morning 默认汇总昨天，同时按当日状态和最近七天生成三个岗位的优先事项。每个岗位展示至多三个组合，also 保留同一组合的并发问题。--days 只调整原有汇总窗口，值班仍按天计算。followups 与 connections 代表工作区现状，余额回溯到截止日。
- duty 为每个游戏、渠道、分区、绑定和版本范围保存值班记录。默认统计截至昨天，按今天判断交接期限。指定 --end 时默认以该日模拟值班，另用 --as-of 指定值班日。未登记时无法还原过去的工作状态。审核运营以人工登记时间为依据，交接和活动等仍从当前工作区取值。
- week 返回最近七个统计日的已存档记录。history 按每日最后一次修订重现优先级，archive 保留修订，routes 则按最新账本重新计算。空档不补造。未修改的同日重跑不增加修订。每次归档清理该范围较统计日更早的 90 天窗口以外的记录。回看历史建议用 week，不要循环重算伪造过去的值班结论。
- 工作台「经营值班」按游戏与渠道筛选，选岗位看前三或全部，点击日期回看归档。当前分析可保存、建跟进和核对明细。保存按钮只保存当前筛选的本地分析。观察员和静态快照不能保存。统计日期与值班日需分别指定时用 CLI。归档只提示需要复核，补报或对平不会自动结案。

## 每天自动执行

~~~sh
lightfold hub watch ./games --source live --at 09:00 --out ../shift-reports
lightfold hub watch ./games --source live --at 09:00 --out ../tap-reports --pull --to taptap
~~~

选择其中一条运行。watch 前台常驻，30 秒检查一次北京时间。当天启动已过目标时刻会立即执行。按工作区、绑定、渠道范围、时间、来源和输出目录记录当天执行标记，同一配置重复启动会跳过已完成的值班。电脑休眠或程序关闭跨过了一整天时不会补造当天记录。Ctrl+C 停止。未安装开机启动项。需要托管时，可由已有调度器每日执行一次 duty 命令。

--pull 必须同时指定 --to，限定在已授权的渠道，会查询近 21 个完整日及最新平台状态。仅查询失败的渠道重新尝试一次，配置缺失和空结果不会反复请求。已返回但未满足广告条件也会进入业务复核。部分失败照常输出其他项目，并标记 ok=false。单次命令返回码 2 时查 pulls 和 errors。常驻模式当日部分失败也会留下执行标记，修正后可用 duty 主动复查。仅写本机缓存和归档，不发消息、不改账、不改平台设置、不上传或发奖。

报告目录应位于所有游戏工程外，Unix 权限 700。每组配置建议使用单独的输出目录。生成文本晨报、完整 JSON 和以 -alerts.json 结尾的变化清单。单日重跑替换该日期输出文件，修订历史以项目归档为准。日志和通知文件按内部经营数据保管。仅在本机工作台使用角色权限，直接运行 CLI 的人需要相应文件权限。

## 查询、核验与导入

~~~sh
lightfold hub market ./games --json
lightfold hub refresh ./games --to taptap,bilibili,wechat,toutiao,douyin,leyuan --days 14 --json
lightfold hub intake ./games --source preview --file ./日报.json --json
lightfold hub intake ./games --source preview --file ./日报.json --apply --json
~~~

- market 通过 [B 站 Toy CLI](https://github.com/bilibili/toy) 查询公开广场最新一期及分类，仅汇总数量并与绑定 toyId 比对。它不证明自有作品收益或排名。私有浏览和访客统计仍需授权。
- TapTap 使用 [平台报表](https://developer.taptap.cn/v3/cli/skills/taptap-dashboard-stats/)。商店收藏和小游戏启动按钮完成率单列，不与游戏启动率混算。带警告的指标留待核验。
- 抖音小游戏默认使用凭据文件和[流量主查询](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/server/advertising-monetization-data/traffic-master-advertising-data)。如有已授权的官方 dymg，可在 channels.toutiao 配置 `"reportTool":"dymg"`，使用工具同时查询行为和广告数据。工具版本可能需要 Node 24。只把同维度无冲突的字段合并。抖音小站仍按任务号单查。微信和抖音凭据按游戏隔离，配置见 [报表连接](hub.md)。
- 233 乐园在 channels.leyuan 填 gameCode，使用已有官方 .233-agent/233 的 game/list 核验首批返回的 H5 作品及版本。未找到不代表作品下线。第三方工具的令牌有效期和本机日志遵循各自实现。
- 值班计算可以临时采用与截止日相同、24 小时内成功核验的读数补充缺字段。遇到冲突保留本机数据并提示核对。同一截止日内已有成功读数仍应核实刷新时间。日报的持久合入须另行预览确认。
- intake 支持多游戏标准日报 JSON 或独立的一批人工回执。同一文件必须同类、同一来源。另支持导出封装数组，每项含 game、source、channel、start、end、response。微信还需 appId，response 为完整分页数组。抖音小游戏需 appId、summary 和原始 dymg 收入响应，按人民币元精确转分。B 站响应需有匹配 toyId 的作品 id 和逐日 items。范围、归属、重复行和单据结构能校验，文件的真实性仍需人工确认。先预览，不带 --apply 不会写入账本。--apply 会重读文件与当时账本，确认文件未变后再执行。跨游戏 SQLite 存在进程崩溃期间部分提交的风险，恢复后重新预览核对。

## 经营判断口径

- 发行优先检查下线、驳回、在营版本差异与待上线。更早的在营记录不能证明已回滚。审核持续两个自然日触发本机提醒，不代表平台承诺。账号和工具准备项仍在发行中心。
- 日报跟踪活跃、访问、新增和广告收入。近十四天存在前置证据才会发现缺报，当前周内未补的日期继续提醒。低于前七天有值日中位数至少 20% 触发基准提醒，至少需三天样本。连续每日归档时保留第一次触发基准。渠道从未报送、长时间失联、缺少痕迹的已退役版本均需人工核对。
- 活动按照排期覆盖日的活跃之和比较等长前段，并列同游戏同期无排期的其他渠道。最多七天，缺少完整日则留空。分时活动仍按整日观察。无法证明配置确实触达或活动导致变化。
- 广告回收仅按同日同版本配对。完整七天才给 fullRoas，pairedRoas 同时披露样本。七天广告减投放未覆盖时即便单日转正也复核。仅当配对行均有其他净收入时给同期已报总回收。金额单位分，不能据此证明利润、归因或长期收益。账单按完整凭证拆开缺流水、尚差、超收和对平。
- 分群日报按首次进入日及版本导入 cohortSize、returnedD1、returnedD3、returnedD7、cohortNetD7Fen。回访数为各日独立人数，不能超过群组人数。最后一项为已归属该群组的七日累计净额，单位分。仅报告窗口内已成熟且有值的人数、加权回访率和人均净额。正式导入拒绝提前填值。近十四日的首日群组以已报人数作分母，D7 人均净额不外推终身价值。平台留存和客户端匿名设备回访分开显示。

更多说明见 [工作台](hub.md)。
