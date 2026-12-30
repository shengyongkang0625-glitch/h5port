# 首次接入

> npm 发布待确认，请先用 [GitHub 版](../README.md)。 · Pending npm publication. Use the [GitHub build](../README.en.md).

用 `npx -y lightfold-cli@0.44.0 --example` 试跑本地四端构建。接入自己的游戏时替换为 `"./我的游戏.zip"`，复查用 `npx -y lightfold-cli@0.44.0 check --root "./我的游戏-port" --json`，以实际输出的 root 为准。

[安装](install.md)后，以下命令可在空目录运行，无需账号、游戏包或官方 CLI。

~~~sh
lightfold schema bilibili.toy.update --json
lightfold api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --json
~~~

`receipt.state` 为 `planned` 且 `executed` 为 `false`，表示参数通过校验。此时未读取文件、检查登录状态或上传。若要检查自己的 H5 包，在文件所在目录运行 `lightfold ./game.zip --json`，替换实际文件名。查看 `summary.built` 和各项 `items[].status`。仅对可信游戏运行 `lightfold check --root ./game-port --verify --json`，它会在本机 Chrome 中执行游戏。工程路径以构建结果的 `root` 为准。

| 结果 | 处理方式 |
|---|---|
| `INVALID_ARGUMENT` | 按 `fields` 和 Schema 的 `input` 修正参数。Toy 的作品 ID 是字符串。 |
| `INVALID_TARGET` | 指定所需的目标 ID 或使用已绑定工程。仅生成包不会绑定平台账号。 |
| `MISSING_TOOL`、`AUTH_REQUIRED` | 分别检查[官方工具](catalog.md)和平台授权。 |
| 退出 2 | 查 `providers[].code` 或 `results[].blockers`。部分结果仍可用。 |
| `unknown` | 已执行的调用可能产生了远端结果。先查平台，不要自动重试。 |

只安装了小红书小工具时，使用 `lightfold schema redminitool --installed --callable --json`。查询 `xhs` 还会检查小游戏工具，缺失时可能同时返回可用项和退出码 2。[单个包的预检](integration.md)需要对应官方工具。成功后检查 `receipt.scope`。

## English

Run `npx -y lightfold-cli@0.44.0 --example --en` to build four local packages. Replace `--example` with `"./My Game.zip"` to build your own game. Use the returned root for the next command, for example `npx -y lightfold-cli@0.44.0 check --root "./My Game-port" --en --json`.

After [installation](install.md#english), run these in an empty directory without an account, game or platform CLI.

~~~sh
lightfold schema bilibili.toy.update --en --json
lightfold api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --en --json
~~~

`receipt.state` should be `planned` and `executed` should be `false`. This validates arguments without checking files or credentials. To build your own game, substitute the ZIP filename in `lightfold ./game.zip --json`. Check `summary.built` and `items[].status`. For trusted games only, `lightfold check --root ./game-port --verify --json` runs the game locally in Chrome. Use the actual `root` returned by the build.

| Result | What to check |
|---|---|
| `INVALID_ARGUMENT` | Check `fields` against the schema's `input`. Toy expects a string ID. |
| `INVALID_TARGET` | Supply the required IDs or a bound project. Local builds do not bind a platform account. |
| `MISSING_TOOL`, `AUTH_REQUIRED` | Check the [official tool](catalog.md#english) or platform authorization, respectively. |
| Exit 2 | Inspect `providers[].code` or `results[].blockers`. Partial results can still be useful. |
| `unknown` | Check the provider before retrying. A write may have reached the service. |

If you installed only Xiaohongshu MiniTool, run `lightfold schema redminitool --installed --callable --json`. The broader `xhs` query checks the separate mini game tool too. It can exit 2 and still list available operations. A [single ZIP check](integration.md#english) requires the relevant tool. Verify `receipt.scope` after success.
