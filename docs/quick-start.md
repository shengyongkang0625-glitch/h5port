# 首次接入

完成[安装](install.md)后，先在任意空目录检查接口和参数。以下命令不要求平台账号，也不会上传。

~~~sh
lightfold schema wechat.ci.preview --json
lightfold api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --json
~~~

第二条命令应返回 `executed:false` 和 `receipt.state:planned`。准备好自己的 H5 包后，在包所在目录运行 `lightfold ./game.zip --json`。将文件名换成实际名称，检查各渠道产物及阻断原因。参见[官方工具](channels.md)与[发行回执](write-dispatch.md)。

## English

After [installation](install.md#english), run the two commands above. They inspect a schema and plan a Toy call locally. Expect `executed:false` and a `planned` receipt. Run `lightfold ./game.zip --json` with your own ZIP to build channel files. Check each channel's diagnostics before any [official call](write-dispatch.md#english).
