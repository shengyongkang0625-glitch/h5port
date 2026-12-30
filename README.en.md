# Lightfold

[中文](README.md) · [Channels](docs/channels.md) · [Runtime SDK](docs/rewards.md) · [Migration](docs/migration.md)

Game platform adapters for Node.js and the CLI. Query authorized games by ID or build channel packages from HTML5 files. The caller owns workflow, gameplay, ad placement and reporting decisions.

**0.36.1 source snapshot.** Use Node.js 22.13 or later. Douyin reporting requires Node.js 24. This command installs a pinned GitHub snapshot and its dependencies.

~~~sh
npm install -g --ignore-scripts --allow-remote=root https://github.com/shengyongkang0625-glitch/lightfold/archive/7fc340751939e17c53ec0b6145d77e4aaede04b0.tar.gz
lightfold schema --plannable --json
~~~

If you have a checkout, run this inside it to inspect the catalog without a global install or platform account.

~~~sh
npm ci --ignore-scripts && node bin/lightfold.mjs schema --plannable --json
~~~

For the examples below, run `npm install -g --ignore-scripts .` here or substitute `node bin/lightfold.mjs` for `lightfold`. See [installation](docs/install.md#english) and [first steps](docs/quick-start.md#english).

## Discover native APIs

The [catalog](docs/catalog.md) contains 866 definitions from 20 sources. The CLI can call 286 methods, including 254 reads, 9 preflights and 23 operations requiring explicit execution.

**Call a platform with the CLI alone.** Discover [21 release and build operations](docs/write-dispatch.md#english) for TapTap, WeChat mini games, Douyin mini games, Bilibili Toy and Douyin Site. Install the official tools outside the game directory. This example plans a Toy preview locally.

~~~sh
lightfold schema --plannable --json
lightfold schema bilibili.toy.update --json
lightfold api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --json
~~~

Only replace `--dry-run` with `--execute` after approval. If `maySubmit` is true, obtain separate review authorization before adding `--confirm-submit`. The provider can accept the request without approving or releasing the game. The 0.36 write tests used offline substitutes.

Across two offline integrations in OpenGame and EasyGame, adding the tested actions took 237 net new lines with Lightfold versus 270 with direct CLI calls, including shared application checks. Renames still require adapter maintenance and new required information still needs caller input. An existing WeChat CI integration added 33 lines and retained some differences. See [measurement limits](docs/maintenance.md#english).

~~~sh
lightfold schema taptap --search h5 --callable --json
lightfold schema taptap.package-management.list-h5-packages --json
lightfold api taptap.package-management.list-h5-packages --root ./game-port --input '{"page":2,"page_size":1}' --dry-run --json
lightfold schema bilibili.toy --installed --json
lightfold api bilibili.toy.plaza.list --input '{"category":"GAME","size":2}' --json
lightfold schema douyin --callable --json
~~~

The TapTap plan requires a bound project. The Toy command calls the public plaza. `douyin.bridge` denotes interactive feed projects. Douyin mini-games keep their existing `toutiao` identifier.

### Third-party integration

Select a local check by provider. Lightfold verifies the receipt, byte count and SHA-256. 233 checks ZIP structure, MiniTool checks the file. Toy has no ZIP check.

~~~sh
lightfold inspect-artifact leyuan.cli --file /absolute/game.zip --json
lightfold inspect-artifact redminitool --file /absolute/game.zip --json
~~~

~~~sh
lightfold schema --callable --risk read --search identity --json
lightfold schema --callable --risk preflight --search h5-zip --json
lightfold schema redminitool.preview --json
~~~

Use `providers[].identityMethod` to find identity checks and `accepts.field` to pass a ZIP. Inspect `output`, `outputCoverage` and `inputSources` before connecting calls. The caller chooses the next operation and obtains permission. See the [integration example](docs/integration.md#english).

### Xiaohongshu MiniTool and mini games

Check a raw H5 ZIP without creating a Lightfold project. See [tool installation](docs/catalog.md#小红书) for the pinned CLI versions. Replace the example with an absolute path.

~~~sh
lightfold schema xhs --callable --json
lightfold api redminitool.docs.get --input '{"topic":"h5.zip"}' --json
lightfold api redminitool.upload-check --input '{"file":"/absolute/path/game.zip"}' --json
lightfold schema xmc --json
~~~

Omit `--dry-run` to run the offline validator. Look for `executed: true`, `data.scope: "file-only"` and `data.sha256`. On `INLINE_SCRIPT`, move executable inline code into a local file and reference it with `<script src="./boot.js"></script>`. Account operations require a managed native project and an existing file session.

The two MiniTool writes available through `api` are [`redminitool.upload` for ZIP packages and `redminitool.preview` for phone previews](docs/catalog.md#english). Supply the native project with `--root`. Use `--dry-run` for local argument checks. Replace it with `--execute` after approval for each operation. A preview returns a local QR code path. Neither operation edits the listing, submits it for review or publishes it.

The [mini-game guide](https://miniapp.xiaohongshu.com/doc/DC102989) says onboarding is unavailable. Only help and version run through `xmc`.

### Bilibili mini games, Poki, 233, Alipay mini games and Quick Game

Start with `schema`. To run the last command with an installed Poki CLI, drop `--dry-run` and keep `validateOnly`. This validates a sample earnings query locally without contacting the reporting API.

~~~sh
lightfold schema bili-sgame --json
lightfold schema poki.cli.data --callable --json
lightfold schema leyuan --callable --json
lightfold schema alipay --json
lightfold schema quickgame.qg.build --json
lightfold schema --risk preflight --callable --json
lightfold api poki.cli.data.run --input '{"name":"game-earnings","teamId":"demo-team","gameId":"demo-game","lastDays":7,"validateOnly":true}' --dry-run --json
~~~

`bili-sgame` and `bilibili.toy` use separate identities. Alipay and Quick Game builds require native project directories. The 233 checker takes a ZIP. Inspect `rootMode`, `auth` and `callable` for each method. See [tool versions and limits](docs/catalog.md#english).

### WeChat and Douyin mini games

Try these offline commands with the sample AppID. Use the method's `auth`, `rootMode` and `input` fields to choose a credential source and supply the required parameters.

~~~sh
lightfold schema wechat --callable --json
lightfold schema toutiao --callable --json
lightfold schema toutiao.dymg.game.game-list --json
lightfold api toutiao.dymg.game.game-list --input '{"pageIndex":1,"pageSize":20}' --dry-run --json
lightfold api wechat.api.open-api-mgnt.get-api-quota --input '{"appId":"wx0123456789abcdef","cgi_path":"/datacube/getgameanalysisdata"}' --dry-run --json
~~~

Use `wechat.helper` for local workspace checks and `wechat.ci` for an offline compile. The IDE (`toutiao.ide`) and reporting CLI (`toutiao.dymg`, Node.js 24.x) have independent sessions. Account queries omit `--root`. Both HTTPS adapters require an existing app-bound server token. See the [calling convention](docs/catalog.md#english).

## Existing shortcuts

The previous catalog retains 14 build targets and 15 native read operations across six providers. Shortcut queries require platform authorization. Supply all IDs as strings or pass a trusted project directory with `--root`. Keep credentials outside the game and command line. Reports default to seven days through yesterday in UTC+8.

~~~sh
lightfold native --json
lightfold schema taptap.versions --json
# Replace both IDs and authenticate before running this query
lightfold native taptap versions --dev-id DEV_ID --app-id APP_ID --json
~~~

Install the Lightfold directory as a local dependency for project imports.

~~~js
import { capabilities, schema, query } from 'lightfold-cli'
const inventory = capabilities()
const spec = schema('taptap', 'versions')
const versions = await query('taptap', 'versions', { devId, appId })
~~~

Publish plans include `blockers[]` with `code`, `fields` and `message`. Check for `MISSING_TOOL`, `INVALID_TARGET` and `UPLOAD_KEY_REQUIRED`. Official checks also report `account`, `check` and `eligible`. Local `data` queries end yesterday for live records and today for preview records. Set the same `--end` and `--days` for comparisons.

The JS API preserves action-specific data. Exceptions include `code` and optional `fields`. CLI `--json` writes one result to stdout. Exit 0 means completion, 1 means invalid input or failure, and 2 signals a blocked or partial result.

~~~sh
lightfold ./game.zip --en
lightfold check --root ./game-port --verify --en
lightfold publish --root ./game-port --to taptap --json
~~~

ZIP files, standalone HTML and folders containing index.html are accepted. The default targets are TapTap, WeChat Games, Douyin Games (`toutiao`) and Bilibili Toy. `douyin` is a separate interactive feed. Each import writes channel packages and a JSON manifest. Optional `--verify` executes trusted game code in local Chrome for screenshots.

Use `lightfold schema COMMAND` for available options. `publish` plans by default. `publish --official` preflights a supported project. An authorized upload needs a separate `--execute` with an explicit target and may replace a development build. There is no automatic review submission or launch. Keep preview data separate from live data. Missing revenue is unknown.

[Data](docs/data.md) · [License](NOTICE.md)
