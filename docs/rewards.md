# 游戏内激励发奖

玩家点击「看完视频，复活一次」后，Lightfold 会请求广告。完播时游戏收到一张客户端回执。游戏核对当前局次和发奖条件，成功落账后返回 `true`，Lightfold 才记录同一个 `attempt` 的 `reward_grant`。跳过或广告不可用时保留原来的重开和继续入口。

## 给原始 H5 加一个按钮

下例适用于低价值、只在本局生效的复活。示例的 `round` 是游戏自己的当前局对象。每局分配唯一的字符串 `id`，同一局重开页面时沿用。按钮、暂停和恢复由游戏控制。自动转换后的小游戏沿用这段调用。

~~~js
const port = window.H5Port
const button = document.querySelector('#revive')
button.hidden = true
port?.ready.then(() => { button.hidden = !port.canReward() })
button.onclick = async () => {
  if (!port?.canReward() || round.alive || round.revived) return
  const current = round
  button.disabled = true
  pauseGameAndMute()
  try {
    const result = await port.reward('revive', current.id, receipt => {
      if (round !== current || current.alive || current.revived) return false
      if (Date.now() >= receipt.expiresAt) return false
      current.revived = true
      current.alive = true
      current.hp = 1
      return true
    })
    if (result.granted) button.hidden = true
  } finally {
    button.disabled = false
    resumeGameAndSound()
  }
}
~~~

`reward(intent, key, commit)` 的第三个参数可同步或异步。业务键 `key` 为 1～128 位英文、数字、下划线、句点、冒号或连字符。可用 `String(round.id)` 转换数字。不要用每次点击的时间生成新键，也不要放入用户个人信息。

| intent | 业务键示例 | 游戏确认条件 |
| --- | --- | --- |
| revive | round-18 | 本局阵亡、仍可复活、尚未复活 |
| double | round-18 | 本局已结算且未翻倍，按原始结算额再加一次 |
| item | chest-71 | 宝箱尚未领取，道具种类与数量由游戏确定 |

返回值含 `granted`、`reason` 和可选的 `receipt`。完播回执包含 `game, channel, version, intent, key, attempt, issuedAt, expiresAt, source, verified`。时间为毫秒，预览来源为 `simulation`，其余为 `client`，两者的 `verified` 始终为 `false`。回执和埋点均无法独立证明平台完播。旧接口 `rewarded()` 的 `granted` 仅表示广告适配器报告完播。新接口自动记录发奖，无需再次调用 `track('reward_grant')`。

- 参数错误、并发或重复分别返回 `invalid`、`busy`、`duplicate`。同一 SDK 实例同时只处理一笔新接口请求。
- `disabled`、`skip`、`error`、`timeout` 均不调用业务回调，不占用局次资格。渠道恢复后可由玩家再次选择。
- 完播后同一实例锁定该意图和业务键，并忽略重复的广告请求标识。回调严格返回 `true` 得到 `granted`，其余值为 `declined`。回调抛错为 `commit_error`，60 秒内未确认则为 `expired`。超时无法撤销已经发出的写入，异常和超时后应按原业务键查账，避免重复加奖。
- 本机去重随 SDK 实例销毁失效。跨设备或有价值的奖励请接游戏服务端，以服务端状态为准。

## 本地验证服务端账本

在 Lightfold 包根目录执行以下命令即可离线测试。演练使用独立的 SQLite 内存库，模拟三类资格、独立完播记录、游戏拒绝、异常回滚、取消、过期与重放。不会修改项目或向平台请求广告。

~~~sh
node --input-type=module <<'JS'
import { rehearseRewards } from './lib/rewards.mjs'
console.log(rehearseRewards())
JS
lightfold rewards-test
~~~

[参考实现](../lib/rewards.mjs)把成功写入的一条记录视为一份奖励权益。它没有接入真实广告平台、玩家账户、网络路由或背包系统。

1. 游戏服务端用 `openRewards({ file, lookup })` 打开独立文件。默认使用内存。`simulation: true` 仅允许内存演练。玩家标识来自经过认证的会话。
2. 按服务端玩法状态调用 `issue(player, order, units)`。订单包含 `game, channel, version, intent, key`。复活数量固定为 1，其他数值由服务端决定。资格有效期 180 秒，重复创建不会续期。局次作废时调用 `cancel(player, order)`。
3. 服务端提供同步的 `lookup(attempt)` 读取已经独立验证的完播记录，返回订单字段和 `player, attempt, eventId, completed: true, endedAt`。默认查不到记录，拒绝发奖。真实接入时还需通过渠道支持的方式将平台事件与游戏订单及客户端请求对应起来。现有适配器不会自动完成这种关联。没有可靠关联的渠道应关闭高价值奖励。禁止将客户端回执、广告埋点或客户端自报的验证标志作为查询结果。
4. 调用 `grant(player, receipt, approve)`。同步、无副作用的 `approve(order)` 再检查游戏资格，明确返回 `true` 才在事务内落账。服务端以独立记录的完播时间和自己的时钟核验 60 秒有效期。游戏、玩家、意图、业务键唯一，平台事件和请求标识分别去重。平台事件标识如只在渠道内唯一，接入层应加渠道前缀。
5. 首次成功返回 `granted: true, changed: true`。原请求重试为 `granted: true, changed: false`，可按 `grants(player, game)` 查权益。异常回滚后可用原请求查账或重试。若还要入背包，应共用数据库事务或幂等消费权益，避免在审批回调里另行发货。进程退出前调用 `close()`。
