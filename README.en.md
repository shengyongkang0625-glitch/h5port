# Lightfold

[中文](README.md) · [Channels](docs/channels.md) · [Integration](docs/integration.md#english) · [License](NOTICE.md)

Turn one HTML5 game into local packages for multiple platforms. Developers and agents can use the same CLI to discover official methods, validate inputs and check receipts.

**Requires Node.js 22.13+ and npm.** When online, `npx` follows the npm `@latest` tag for the latest stable [lightfold-cli](https://www.npmjs.com/package/lightfold-cli) release and downloads it as needed. Try it locally without a platform account. [Check licensing](NOTICE.md) before shipping the runtime, SDK or templates with a commercial game.

## Build your game in one command

Run this beside your game. Replace the path with your ZIP, standalone HTML file or web build folder containing `index.html`. Quote paths containing spaces.

~~~sh
npx -y lightfold-cli@latest "./game.zip" --en
~~~

**Prefer a short command?** Install once, then run `lightfold "./game.zip"`. If you have 0.44.2 or earlier, run the install command once to get the updater.

~~~sh
npm install -g lightfold-cli@latest
~~~

Starting with 0.44.3, a writable global npm install checks for a newer stable release in the background after a successful import, build, conversion or local check. A successful check is valid for 24 hours. Updates take effect on the next run after installation finishes. From 0.44.4, a failed check or install can retry on the next eligible command after 15 minutes. Set `LIGHTFOLD_AUTO_UPDATE=0` to opt out. [Update details and exclusions](docs/install.md#auto-update-en)

No game handy? Run the bundled example in an empty directory.

~~~sh
npx -y lightfold-cli@latest --example --en
~~~

Expect `Built 4/4`. Look under `lightfold-example/delivery/<build-id>/` for four ZIPs and `report.json` covering TapTap, WeChat Mini Games, Douyin Mini Games and Bilibili Toy. The build runs locally without executing the game or uploading it. Existing projects are preserved. For a second build, add `--out ./second-build`.

From the same directory, rebuild the example and inspect each target’s hash and warnings. Expect `counts.checked` to be `4`. For your own game, use the project path printed after the build.

~~~sh
npx -y lightfold-cli@latest check --root lightfold-example --en --json
~~~

- **After a build** open `report.json` and read `items[].warnings`. If a mini game redraws DOM elements on Canvas, test text layout, scrolling and touch controls on a device even when all four packages build.
- **Mini game layout** Version 0.44.1 fixes stretched canvases and narrow layouts caused by CSS `min()` calculations. [Rebuild and compare first frames](docs/install.md#layout-fix) for trusted games.
- **Partial builds** exit with code 2. Keep the successful packages. DOM-heavy games may need a separate Canvas export for mini games. To rebuild just the web targets, add `--to taptap,bilibili --out ./web-only`. Choose a new output folder on each retry.
- **Agents** can add `--json`. Resolve `manifest` and `items[].package` relative to the returned `root`. Use that actual directory for later checks. Only use `--verify` for trusted games since it executes game code locally.
- **Language** defaults to Chinese for most diagnostics. Add `--en` for English method summaries, permission states and common onboarding messages. Native field notes and provider responses may retain their original language.

## First API call

Try an offline Bilibili Toy plan from an empty folder. The examples use macOS or Linux shell quoting.

~~~sh
npx -y lightfold-cli@latest api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --en --json
~~~

The examples below use the global command. With npx, replace the leading `lightfold` with `npx -y lightfold-cli@latest`.

~~~sh
lightfold --version
lightfold schema bilibili.toy.update --en --json
lightfold api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --en --json
~~~

Check the installed version with `lightfold --version`. To reproduce a build, replace `@latest` in every npx command with the same version, such as `@0.44.1`.

The JSON field `version` identifies the Toy contract. The plan returns `receipt.state: "planned"`, `executed: false` and `requiredOutput: ["preview_url"]`. It checks arguments even if `./dist` is missing. A numeric ID returns `INVALID_ARGUMENT` and `fields: ["id"]`. [Install and troubleshoot](docs/install.md#english) · [First steps](docs/quick-start.md#english)

### Check an existing TapTap ZIP before upload

Replace the absolute path below. The check requires `taptap-cli` 2026.12.25 on PATH and OS network isolation. It works without a project or login.

~~~sh
lightfold inspect-artifact taptap --file /absolute/game.zip --json
~~~

Look for `receipt.state` equal to `completed` and read `entrypoint`, `bytes` and `sha256` from `data`. The scope is `zip-structure-only`. An `index.html` at the ZIP root returns `providerCode: INVALID_ARCHIVE_ROOT`. TapTap expects `<folder>/index.html`. The original ZIP stays untouched. [Isolation and limits](docs/integration.md#english)

Read `requiredOutput` in the Toy plan above to see which fields a successful call guarantees. A preview requires `preview_url`. With `yes:true`, the plan requires `id` and `status`. Actual submission needs separate approval. Refresh the contract digests for 21 release and build methods. [Migration](docs/migration.md) · [OpenGame and EasyGame comparison](docs/maintenance.md#english)

### Run from a checkout (optional)

Skip this if you installed globally. In the Lightfold source directory, run the following command.

~~~sh
npm ci --ignore-scripts && node bin/lightfold.mjs schema --plannable --json
~~~

Substitute `node bin/lightfold.mjs` for `lightfold`, or run `npm install -g --ignore-scripts .` in the checkout. See [installation](docs/install.md#english) and [first steps](docs/quick-start.md#english).

## Discover native APIs

The [catalog](docs/catalog.md#english) covers 877 definitions from 20 sources. It lists 222 index entries, 103 schema-only entries and **552 callable methods** across 280 reads, 10 preflights and 262 operations requiring explicit execution. Check the installed tool and account permissions before a live call.

### What to do when a method is disabled

Lightfold discovers native methods, checks arguments, dispatches one operation and returns a receipt. **The caller selects the target, obtains consent, sequences calls and checks outcomes.** Account owners handle sign-in, declarations and permissions. The game backend manages credentials, player sessions, payments and fulfillment.

~~~sh
lightfold schema --status WRITE_DISABLED --json
lightfold schema --blocker platform --json
lightfold schema --blocker merchant --json
lightfold schema taptap.game-service.iap.create-product --json
lightfold schema --risk unknown --json
~~~

Check `status` and `callable` first. All 325 unavailable entries include a `reason` in list results. The 185 disabled writes also have a `blocker`.

- `platform` indicates a platform or regional limit. `contract` indicates an unresolved request format or field.
- TapTap IAP separates 11 merchant operations from two sandbox roster changes. Creating a draft does not charge a player. Category lookup and reliable product ID validation are still missing. For a known ID, inspect `taptap.game-service.iap.get-product-draft`.
- `relatedMethods` offers discovery hints only. WeChat Helper preview uploads a project. If you choose `wechat.ci.preview`, check `appid`, `projectPath` and authorization separately. Lightfold never switches methods automatically.

### Existing writes and dry runs

The eight calls added in 0.41 passed offline checks. Seven require separate approval. The 46 additions from 0.40 remain available. See the [catalog](docs/catalog.md#mapped-writes) for the limits of the 239 mapped writes.

Inspect the 0.41 methods, then try an offline example with sample IDs. Switching to an existing Alipay experience version requires separate approval.

~~~sh
lightfold schema --added 0.41 --json
lightfold schema douyin.bridge.style-check --json
lightfold schema --added 0.40 --json
lightfold schema --blocker contract --json
lightfold schema alipay.minidev.app.set-experience --json
lightfold api alipay.minidev.app.set-experience --input '{"appId":"1234567890123456","version":"1.2.3"}' --dry-run --json
~~~

Inspect `artifact` for input limits and `fileOutput` for required or optional new files. Four TapTap methods from 0.40 request short-lived upload forms. Transferring bytes is a separate operation. Keep forms in a private directory and never share them. See the [provider limits](docs/catalog.md#mapped-writes).

### 0.39 · Files and multi-step commands

Version 0.39 added 24 bindings across TapTap (14), Poki (5), 233 (4) and WeChat Helper (one local project selection), following 161 in 0.38.

Use the synthetic IDs below to inspect Poki’s replacement plan. The native command checks the game, **deletes the old request**, then creates a new one. If creation fails, the previous request stays deleted. Read back the state before acting on a partial receipt.

~~~sh
lightfold schema --writes --json
lightfold schema --added 0.39 --json
lightfold schema --blocker multi_step --json
lightfold schema taptap.asset-library.upload-image --json
lightfold schema poki.cli.playtest-requests.replace --json
lightfold api poki.cli.playtest-requests.replace --input '{"gameId":"g1","versionId":"v1","requestId":"r1","recordings":2}' --dry-run --json
lightfold schema --added 0.38 --json
lightfold schema --blocker artifact --json
lightfold schema taptap.app.create-draft --json
lightfold api taptap.app.create-draft --input '{"developer_id":"123","app_id":"456","idempotency_key":"draft-example-1"}' --dry-run --json
~~~

For uploads, pass JSON on stdin with `--input -`. Use the absolute `file` path and check `artifact` for format and size limits. Compare `request.artifact.sha256` with the intended bytes. Execution uses an isolated copy. If `fileOutput` is present, choose a new absolute path for `resultFile` or `qrFile`. Keep these files private. Inspect `request.steps` when present. On failure, `receipt.completedSteps` counts confirmed steps, including reads.

Here is a file plan. Replace both paths and IDs. Use an existing PNG and an unused JSON filename in a writable directory. If a later call needs an upload URL or object key, set `resultFile` before planning. Otherwise `request.warnings` lists the fields that will be lost under `RESULT_FILE_OMITTED`.

~~~sh
lightfold api taptap.asset-library.upload-image --input - --dry-run --json <<'JSON'
{"developer_id":123,"app_id":456,"file":"/absolute/icon.png","resultFile":"/absolute/new.json"}
JSON
~~~

For `writeMode=mapped`, inspect `input` and `requiresSubmitConfirmation`. Keep the original input locally to review the target. The plan lists the command, field names and any verified HTTP route. It omits values. Once authorized, use the same arguments with `--execute --confirm-write <planSha256>` in place of `--dry-run`. If `maySubmit` is true, obtain separate approval for that effect and add `--confirm-submit`. A changed target or input requires a new plan. Never replay an unknown outcome automatically.

`--writes` covers 447 classified writes. Commands tagged `--risk unknown` can also download files, clear logs or refresh sessions. `--plannable` still selects the [21 release and build operations](docs/write-dispatch.md#english). Two MiniTool methods retain their own checks. See [confirmation and receipt semantics](docs/catalog.md#mapped-writes).

### 0.37 · Find 26 additional reads

~~~sh
lightfold schema --added 0.37 --json
lightfold schema --status READ_ALLOWED --json
lightfold schema --stage schema --json
lightfold schema bilibili.toy.notify --json
lightfold api bilibili.toy.notify --input '{"size":2}' --dry-run --json
~~~

Toy notifications always use `--peek` to leave the reminder cursor unchanged. Check `items[].status`, then the method’s `input`, `auth` and `output`. `--installed` checks local tooling. Five new TapTap reads returned live account data. The other 21 have offline coverage only. [Evidence and limitations](docs/catalog.md#english).

New projects use `lightfold.json`, `.lightfold/` and `window.Lightfold`. Existing projects keep their original ledger. [Upgrade notes](docs/migration.md#english-upgrade-notes).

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

Catalog **1.0.133** supports 94 reads. The earlier **1.0.128** supports 93 and lacks `app.list-packages-v2`. They support 136 and 109 mapped writes respectively, plus six release operations each. The first command requires the TapTap CLI. The next two use placeholder IDs to plan a package query and H5 development build creation offline.

~~~sh
lightfold schema taptap --installed --callable --json
lightfold api taptap.app.list-packages --input '{"developer_id":"123","app_id":"456"}' --dry-run --json
lightfold api taptap.package-management.create-h5-package-version --input '{"developer_id":"123","app_id":"456","h5_package_id":"789","screen_orientation":0}' --dry-run --json
~~~

Plans and receipts use contract `version: "1.0.133"`. When the earlier catalog is used, the result also reports `installedVersion: "1.0.128"`. We tested the six release operations offline only. See [field differences and version checks](docs/catalog.md#english).

For offline WeChat compilation, Lightfold verifies the same SDK files whether it finds `miniprogram-ci` 2.1.31 on PATH or in the local cache.

### Third-party integration

Install the relevant [official tool](docs/catalog.md) first, then choose one check. A missing tool returns `MISSING_TOOL`. Lightfold verifies the receipt, byte count and SHA-256. TapTap and 233 check the ZIP layout. MiniTool checks the file. Toy has no ZIP check.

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

The original MiniTool approval rules apply to [`redminitool.upload` for ZIP packages and `redminitool.preview` for phone previews](docs/catalog.md#english). Supply the native project with `--root`. Use `--dry-run` for local argument checks. Replace it with `--execute` after approval for each operation. A preview returns a local QR code path. Neither operation edits the listing, submits it for review or publishes it.

For an existing listing, inspect `xiaohongshu.minitool.edit` and `xiaohongshu.minitool.submit`. Use the absolute managed project directory in `input.project` and supply `appId`. Both use the mapped write confirmation rules.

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
