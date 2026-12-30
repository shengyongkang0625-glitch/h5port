# Runtime SDK · 激励回执

在渠道包内使用 `window.Lightfold`。自行移植的工程从随包生成的 `lightfold.js` 获取接口。游戏决定入口、资格与奖励内容。

~~~js
async function showReward(intent, key, commit) {
  const port = window.Lightfold
  if (!port) return { granted: false, reason: 'unavailable' }
  await port.ready
  if (!port.canReward()) return { granted: false, reason: 'disabled' }
  return port.reward(intent, key, receipt => commit(receipt))
}
~~~

- `intent` 是 1–64 位业务标识，以英文字母开头，可含字母、数字、下划线、点和短横线。`key` 是 1–128 位幂等键，可额外使用冒号。
- 只有收到完播结果才调用 `commit`。回调在 60 秒内明确返回 true 才记录同一 attempt 的 reward_grant。游戏或服务端负责跨会话幂等。客户端回执固定为 `verified: false`，请勿拿它作为独立的服务端证明。
- 兼容已有的 `rewarded()` 和 `track(name, id)`。`rewarded()` 返回播放结果，无法证明游戏已发奖。SDK 在未开启广告或渠道不支持时不请求广告。
- `lightfold ads status --to wechat` 检查本机接入。加 `--online` 只读核对平台条件。确需更改本机构建开关时显式使用 `ads on --online --to wechat` 或 `ads off --to wechat`。仅支持 TapTap、微信和抖音小游戏的核验路径。来源或绑定变化后重新核验。不会修改平台配置。
- `ads audit` 根据版本、包摘要、平台回执和独立事件统计提供证据，不能证明实际广告填充或收款。B 站 Toy 不注入广告和自有采集。
