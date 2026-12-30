# Lightfold

[中文](README.md) · [Channels](docs/channels.md) · [Runtime SDK](docs/rewards.md) · [Migration](docs/migration.md)

Game platform adapters for Node.js and the CLI. Query authorized games by ID or build channel packages from HTML5 files. The caller owns workflow, gameplay, ad placement and reporting decisions.

**0.37.0 source snapshot.** Use Node.js 22.13 or later. Douyin reporting requires Node.js 24. The install downloads source from GitHub and dependencies from the npm registry.

~~~sh
npm install -g --ignore-scripts --allow-remote=root https://github.com/shengyongkang0625-glitch/lightfold/archive/99f7be57f4b3b54f9ab030333cb2c2bab50c0246.tar.gz
~~~

If the shell cannot find `lightfold` after installation, run `export PATH="$(npm prefix -g)/bin:$PATH"` in your current macOS or Linux shell. Without global write access, use the [checkout instructions](docs/install.md#english).

## First call

After installing, try a Bilibili Toy update plan in any empty directory. You can use the example as written without an account, a platform CLI or game files.

~~~sh
lightfold --version
lightfold schema bilibili.toy.update --json
lightfold api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --json
~~~

Expect `0.37.0`, then the schema, then a receipt with `receipt.state: "planned"`, `executed: false` and `maySubmit: false`. This checks arguments only. It succeeds even if `./dist` is missing. Replace the string `"101"` with a number to see `INVALID_ARGUMENT` and `fields: ["id"]`. Some descriptions and error text are in Chinese. For automation, use the [status codes and fields](docs/quick-start.md#english).

**Already have an HTML5 game?** Run `lightfold ./game.zip --json` beside your game, substituting its filename. Check `summary.built` and `items`, then optionally [check local rendering](docs/quick-start.md#english).

### Run from a checkout (optional)

Skip this if you installed globally. In the Lightfold source directory, run the following command.

~~~sh
npm ci --ignore-scripts && node bin/lightfold.mjs schema --plannable --json
~~~

Substitute `node bin/lightfold.mjs` for `lightfold`, or run `npm install -g --ignore-scripts .` in the checkout. See [installation](docs/install.md#english) and [first steps](docs/quick-start.md#english).

## Discover native APIs

The [catalog](docs/catalog.md) contains 876 definitions from 20 sources. The CLI can call 312 methods, including 280 reads, 9 preflights and 23 operations requiring explicit execution. Use `lightfold schema --plannable --json` to list the [21 release and build operations](docs/write-dispatch.md#english). Before executing a platform call, install the relevant official tool outside the game folder and check its authorization.

**What changed in 0.37** · Find 26 new reads across TapTap (11), Poki (9), Bilibili Toy (4) and Douyin interactive sites (2). The catalog separates 325 index entries, 239 entries with input and output descriptions only, and 312 callable methods. A callable method may still require a compatible tool and an authorized account.

~~~sh
lightfold schema --added 0.37 --json
lightfold schema --status READ_ALLOWED --json
lightfold schema --stage schema --json
lightfold schema bilibili.toy.notify --json
lightfold api bilibili.toy.notify --input '{"size":2}' --dry-run --json
~~~

Toy notifications always use `--peek` to leave the reminder cursor unchanged. Check `items[].status`, then the method’s `input`, `auth` and `output`. `--installed` checks local tooling. Five new TapTap reads returned live account data. The other 21 have offline coverage only. [Evidence and limitations](docs/catalog.md#english).

New projects use `lightfold.json`, `.lightfold/` and `window.Lightfold`. Existing projects keep their original ledger. [Upgrade notes](docs/migration.md#english-upgrade-notes).

Only replace `--dry-run` with `--execute` after approval. If `maySubmit` is true, obtain separate review authorization before adding `--confirm-submit`. The provider can accept the request without approving or releasing the game. Write tests for 0.37 ran offline only.

Across two offline integrations in OpenGame and EasyGame, adding the tested actions took 237 net new lines with Lightfold versus 270 with direct CLI calls, including shared application checks. Renames still require adapter maintenance and new required information still needs caller input. An existing WeChat CI integration added 33 lines and retained some differences. See [measurement limits](docs/maintenance.md#english).

~~~sh
lightfold schema taptap --search h5 --callable --json
lightfold schema taptap.package-management.list-h5-packages --json
lightfold api taptap.package-management.list-h5-packages --input '{"developer_id":"123","app_id":"456","page":2,"page_size":1}' --dry-run --json
lightfold api bilibili.toy.plaza.list --input '{"category":"GAME","size":2}' --dry-run --json
lightfold schema douyin --callable --json
~~~

The Toy example plans a public plaza query. Before running the TapTap query, replace the sample IDs or remove both and pass `--root ./game-port` for a bound project. A newly built project without IDs returns `INVALID_TARGET`. `douyin.bridge` denotes interactive feed projects. Douyin mini-games keep their existing `toutiao` identifier.

### TapTap compatibility

Catalog **1.0.133** supports 94 reads. The earlier **1.0.128** supports 93 and lacks `app.list-packages-v2`. Both support six explicit release operations. The first command requires the TapTap CLI. The next two use placeholder IDs to plan a package query and H5 development build creation offline.

~~~sh
lightfold schema taptap --installed --callable --json
lightfold api taptap.app.list-packages --input '{"developer_id":"123","app_id":"456"}' --dry-run --json
lightfold api taptap.package-management.create-h5-package-version --input '{"developer_id":"123","app_id":"456","h5_package_id":"789","screen_orientation":0}' --dry-run --json
~~~

Plans and receipts use contract `version: "1.0.133"`. When the earlier catalog is used, the result also reports `installedVersion: "1.0.128"`. We tested the six release operations offline only. See [field differences and version checks](docs/catalog.md#english).

For offline WeChat compilation, Lightfold verifies the same SDK files whether it finds `miniprogram-ci` 2.1.31 on PATH or in the local cache.

### Third-party integration

Install the relevant [official tool](docs/catalog.md) first, then choose one check. A missing tool returns `MISSING_TOOL`. Lightfold verifies the receipt, byte count and SHA-256. 233 checks ZIP structure, MiniTool checks the file. Toy has no ZIP check.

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

The upload-check example runs the local validator. Look for `executed: true`, `data.scope: "file-only"` and `data.sha256`. On `INLINE_SCRIPT`, move executable inline code into a local file and reference it with `<script src="./boot.js"></script>`. Account operations require a managed native project and an existing file session.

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

## Node.js and existing shortcuts

The previous catalog retains 14 build targets and 15 native read operations across six providers. Shortcut queries require platform authorization. Supply all IDs as strings or pass a trusted project directory with `--root`. Keep credentials outside the game and command line. Reports default to seven days through yesterday in UTC+8.

~~~sh
lightfold native --json
lightfold schema taptap.versions --json
# Replace both IDs and authenticate before running this query
lightfold native taptap versions --dev-id DEV_ID --app-id APP_ID --json
~~~

Install the [local Node dependency](docs/install.md#english). Use `catalog` and `invoke` for dynamic methods. Save this as `plan.mjs` and run `node plan.mjs`.

~~~js
import { catalog, invoke } from 'lightfold-cli'
const method = await catalog('bilibili.toy.update')
const input = { id: '101', path: './dist', yes: false }
const { executed, receipt } = await invoke(method.name, { input, dryRun: true })
console.log(receipt.state, executed, receipt.contractSha256 === method.contractSha256)
~~~

Expect `planned false true`. For the older shortcuts, use `schema` and `query`. A live read requires authorization and both IDs.

~~~js
import { capabilities, schema, query } from 'lightfold-cli'
const inventory = capabilities()
const spec = schema('taptap', 'versions')
const { DEV_ID: devId, APP_ID: appId } = process.env
if (devId && appId) await query('taptap', 'versions', { devId, appId })
~~~

Publish plans include `blockers[]` with `code`, `fields` and `message`. Check for `MISSING_TOOL`, `INVALID_TARGET` and `UPLOAD_KEY_REQUIRED`. Official checks also report `account`, `check` and `eligible`. Local `data` queries end yesterday for live records and today for preview records. Set the same `--end` and `--days` for comparisons.

The JS API preserves action-specific data. Exceptions include `code` and optional `fields`. CLI `--json` writes one result to stdout. Exit 0 means completion, 1 means invalid input or failure, and 2 signals a blocked or partial result.

~~~sh
lightfold ./game.zip --en
lightfold check --root ./game-port --verify --en
lightfold publish --root ./game-port --to taptap --json
~~~

For a fresh unbound project the TapTap plan exits 2. Inspect `results[].blockers` for `INVALID_TARGET` and `MISSING_TOOL`.

ZIP files, standalone HTML and folders containing index.html are accepted. The default targets are TapTap, WeChat Games, Douyin Games (`toutiao`) and Bilibili Toy. `douyin` is a separate interactive feed. Each import writes channel packages and a JSON manifest. Optional `--verify` executes trusted game code in local Chrome for screenshots.

Use `lightfold schema COMMAND` for available options. `publish` plans by default. `publish --official` preflights a supported project. An authorized upload needs a separate `--execute` with an explicit target and may replace a development build. There is no automatic review submission or launch. Keep preview data separate from live data. Missing revenue is unknown.

[Data](docs/data.md) · [License](NOTICE.md)
