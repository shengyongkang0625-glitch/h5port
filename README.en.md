# Lightfold

[中文](README.md) · [npm](https://www.npmjs.com/package/lightfold-cli) · [Platforms](#platforms) · [Dashboard](#dashboard) · [API catalog](docs/catalog.md#english) · [Integration](docs/integration.md#english)

**One CLI for HTML5 game distribution.** Build for TapTap, WeChat, Douyin and Bilibili Toy by default. Add a 233 Leyuan or Poki build, or take an existing ZIP straight to Xiaohongshu MiniTool. Developers and AI agents share the same commands and receipts.

![Lightfold supports platform-specific builds, package checks, device previews and analytics](https://raw.githubusercontent.com/shengyongkang0625-glitch/lightfold/main/.github/lightfold.svg?v=2)

~~~sh
npx -y lightfold-cli@latest "./game.zip" --en
~~~

Requires **Node.js 22.13+ and npm**. Replace `./game.zip` with your ZIP, a standalone HTML file or a folder containing `index.html`. Local builds leave your source intact. No platform login, game execution or upload is involved.

## Your first build

Try the bundled game, **Beacon Bay**, in an empty directory.

~~~sh
npx -y lightfold-cli@latest --example --en
~~~

Look for `Built 4/4`, then open the directory printed by the CLI. Each build gets its own ID.

~~~text
lightfold-example/delivery/<build-id>/
├── taptap.zip       TapTap
├── wechat.zip       WeChat Mini Games
├── toutiao.zip      Douyin Mini Games
├── bilibili.zip     Bilibili Toy
└── report.json      Paths, SHA-256 hashes and warnings
~~~

Start with `items[].warnings` in `report.json`. For example, the WeChat and Douyin ZIPs build locally, but each needs its own AppID before upload.

Back in your original directory, check all four packages.

~~~sh
npx -y lightfold-cli@latest check --root lightfold-example --en --json
~~~

A successful check returns `counts.checked` equal to `4`. For your own game, use the `root` from its build report. If the CLI exits with code `2`, keep the packages that succeeded and [resolve the remaining blockers](docs/quick-start.md#english).

## Platforms

**The first import builds four packages by default.** Run `lightfold channels --json` to see all [14 build targets](docs/channels.md). Xiaohongshu and Bilibili Mini Games have separate entries in the [API catalog](docs/catalog.md#english). Xiaohongshu MiniTool accepts an existing HTML5 ZIP directly.

| Platform and CLI identifier | What you can do |
| --- | --- |
| TapTap `taptap` | Default web build. Check ZIP structure, upload a development build and look up versions and ad eligibility. |
| WeChat Mini Games `wechat` | Default mini game build. Compile, preview, upload and query retention and ad reports. |
| Douyin Mini Games `toutiao` | Default mini game build. Compile in the IDE, preview via QR, debug on a device and query engagement and revenue. |
| Bilibili Toy `bilibili` | Default web build. Create a preview, update a project and read traffic and retention metrics. |
| [233 Leyuan](docs/catalog.md#english) `leyuan` | Build and check an HTML5 ZIP, upload assets and manage games, versions, test codes and review requests. |
| [Xiaohongshu MiniTool](docs/catalog.md#小红书) `redminitool` | Check a ZIP directly. With authorization, upload, preview on a phone, inspect status and history, edit or submit for review. |
| Douyin Interactive Site `douyin` | Export a Canvas game for the feed. Package, check the first screen and upload with the official tool. |
| Poki `poki` | Build and upload a web version and query plays and earnings. Activation is a separate step. |
| 4399 H5 `game4399` | Export a ZIP with `index.html` at the root. Submit through the portal. |
| CrazyGames `crazygames` | Export a web package with SDK v3. Submit through the developer portal. |
| Alipay Mini Games `alipay` | Start with a Canvas entry or native project. Compile, preview and upload a development build. |
| Kuaishou Mini Games `kuaishou` | Export from Canvas or a native project. Upload manually in the Kuaishou IDE. |
| QQ Mini Games `qq` | Export a Canvas or native project with QQ settings. Import into the IDE manually. |
| Quick Game Alliance `quickgame` | Export a Canvas project and check a debug RPK. Sign and submit through vendor portals. |
| Self-hosted HTML5 `web` | Send a ZIP to your own receiver for storage. You control deployment. |
| Bilibili Mini Games `bili-sgame` | Tool version and command help only. Permissions are separate from Toy. |
| Xiaohongshu Mini Games `xmc` | Tool help and version only. MiniTool upload and preview methods do not apply. |

Use `--to` at import to select among the four defaults. Add other build targets with `enable`. Before you upload, check tool versions, account permissions and device compatibility.

The commands below use a global install. To run them without one, replace the leading `lightfold` with `npx -y lightfold-cli@latest`.

<details>
<summary><strong>233 Leyuan</strong> · Add a web build to an existing project</summary>

After importing `game.zip`, replace `./game-port` with the project directory returned by the CLI. Both commands run locally.

~~~sh
lightfold enable leyuan --root ./game-port --json
lightfold build --root ./game-port --to leyuan --json
~~~

Resolve `results[0].path` relative to the project directory and pass the absolute ZIP path below. If you already have a 233 package, start here. The check requires the [official 233 CLI](docs/catalog.md#english).

~~~sh
lightfold inspect-artifact leyuan.cli --file /absolute/game.zip --json
lightfold schema leyuan --callable --json
~~~

The official check reports `zip-structure-only`. The 233 catalog includes 20 callable methods. Asset upload, game creation, version updates and review requests are separate operations.

</details>

<details>
<summary><strong>Xiaohongshu (XHS)</strong> · Take an existing HTML5 ZIP to a phone preview</summary>

The `xhs` catalog includes 21 callable MiniTool methods and two Mini Games tool queries. Use `redminitool` for MiniTool alone. Once you [install the official MiniTool CLI](docs/catalog.md#小红书), you can check a ZIP without signing in or creating a project.

~~~sh
lightfold schema xhs --callable --json
lightfold inspect-artifact redminitool --file /absolute/game.zip --json
lightfold schema redminitool.preview --json
~~~

A `file-only` receipt covers just the file. To get a QR code, authorize the managed project and approve [upload and preview](docs/catalog.md#english) separately. Use the verified work’s `appId` for status and history. A preview ID cannot identify the work.

</details>

## Before you upload

Install once to use the shorter `lightfold` command. Writable, user-owned global installs [update in the background](docs/install.md#auto-update-en) after successful local builds and checks.

~~~sh
npm install -g lightfold-cli@latest
~~~

| Question | Command | What to look for |
| --- | --- | --- |
| Which targets built? | `lightfold ./game.zip --en --json` | `summary.built` and each target’s `status` |
| Does the layout fit? | `lightfold check --root ./game-port --verify --en` | [Compare first frames](docs/install.md#layout-fix). Use trusted games only. |
| What would block a TapTap upload? | `lightfold publish --root ./game-port --to taptap --json` | `results[].blockers` in the plan. No upload by default. |

**Already have a ZIP?** Use the official tool for TapTap, 233 or Xiaohongshu MiniTool to inspect an existing package without creating a Lightfold project. This TapTap example checks ZIP structure only and requires OS-level network isolation.

~~~sh
lightfold inspect-artifact taptap --file /absolute/game.zip --json
~~~

TapTap expects `<folder>/index.html`. An `index.html` at the ZIP root returns `INVALID_ARCHIVE_ROOT`. See [what each check covers](docs/integration.md#english) and [platform requirements](docs/channels.md). Test layout and touch controls on a device before release.

## Dashboard

How often did players view your store page? Which days had active devices? Select a metric to see its daily trend and compare channels below. A gap means the report is missing. A point on the zero line means the platform reported zero.

**Available on GitHub main first.** [Run from source](docs/install.md#english) and replace `../game-port` with an existing project. Once you have signed in to the official TapTap CLI and linked the game, fetch the last 14 complete days with a read-only query.

~~~sh
node bin/lightfold.mjs dashboard --root ../game-port --online --to taptap --days 14
~~~

Omit `--online --to taptap` to view existing local records. Add `--no-open --json` to return the HTML path and date range to an agent. Run the command again to refresh the local snapshot. The page currently uses Chinese labels. [Setup and metric definitions](docs/data.md#dashboard) · [Screenshot with sample data](https://github.com/shengyongkang0625-glitch/lightfold/blob/main/.github/dashboard.png)

## Let an agent plan an upload

Suppose an agent wants to update an existing Bilibili Toy project. It can inspect the method first, then plan a call with a sample ID. Both commands work without a platform account.

~~~sh
lightfold schema bilibili.toy.update --en --json
lightfold api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --en --json
~~~

The response includes these fields.

~~~json
{
  "executed": false,
  "requiredOutput": ["preview_url"],
  "receipt": { "effect": "upload", "state": "planned", "automaticRetry": false }
}
~~~

`planned` means the arguments passed validation. This dry run can succeed even if `./dist` is missing. A successful upload must return `preview_url`. The plan itself creates no preview.

**Lightfold validates inputs, runs one method and returns a receipt.** The caller selects the target, gets authorization and decides what happens next. Confirm uploads, submissions and releases separately. If a result is `unknown`, check the platform before retrying. [Write permissions and receipts](docs/write-dispatch.md#english)

<details>
<summary>Run the same dry run with npx or Node.js</summary>

~~~sh
npx -y lightfold-cli@latest api bilibili.toy.update --input '{"id":"101","path":"./dist","yes":false}' --dry-run --en --json
~~~

Run `npm install lightfold-cli@latest` in your Node.js project. Save this as `plan.mjs` and run `node plan.mjs`. Expect `planned false true`. The final value confirms that the receipt matches the method definition you inspected.

~~~js
import { catalog, invoke } from 'lightfold-cli'

const method = await catalog('bilibili.toy.update')
const input = { id: '101', path: './dist', yes: false }
const { executed, receipt } = await invoke(method.name, { input, dryRun: true })
console.log(receipt.state, executed, receipt.contractSha256 === method.contractSha256)
~~~

</details>

## API catalog and guides

The API catalog tracks 877 methods from 20 sources. **552 methods are callable** through Lightfold, including 280 reads, 10 preflight checks and 262 operations that require explicit execution. Another 103 have schemas only and 222 are index entries.

| Task | Reference |
| --- | --- |
| Find an official method | [API catalog](docs/catalog.md#english) · [Tools and accounts](docs/channels.md) |
| Integrate an existing tool | [Node.js and CLI](docs/integration.md#english) · [OpenGame and EasyGame comparison](docs/maintenance.md) |
| Inspect layouts and debug a build | [Frames and touch input](docs/install.md#layout-fix) · [Douyin IDE](docs/douyin-ide.md) |
| Check ad callbacks and platform data | [Reward receipts](docs/rewards.md) · [Reports and reconciliation](docs/data.md) |
| Prepare Chinese software copyright materials | [Agent skill](docs/skills/lightfold-copyright/SKILL.md) · [Draft template](docs/skills/lightfold-copyright/draft.md) |
| Maintain an installation | [Install and update](docs/install.md#english) · [Migration notes](docs/migration.md) |

**Chinese software copyright drafts** · From a source checkout, give the following prompt to an agent that can read local files. Replace `../my-game` with your original project or an HTML file you own.

> Use `docs/skills/lightfold-copyright/SKILL.md` to prepare a local Chinese draft for `../my-game`. Include application details, player instructions and a source selection list with file and line references. Flag ownership, dates and missing screenshots for my review. Do not upload or submit anything.

<details>
<summary>Filter methods by platform, permission or version</summary>

A callable method has an execution path. You still need the right tool version and permissions. Each of the 325 unavailable methods includes a `reason`. Filter the 185 disabled writes by `blocker`.

~~~sh
lightfold schema taptap --search h5 --callable --json
lightfold schema wechat --callable --json
lightfold schema toutiao --callable --json
lightfold schema xhs --callable --json
lightfold schema --status READ_ALLOWED --json
lightfold schema --stage schema --json
lightfold schema --status WRITE_DISABLED --json
lightfold schema --blocker platform --json
lightfold schema --blocker merchant --json
lightfold schema --blocker contract --json
lightfold schema --blocker artifact --json
lightfold schema --blocker multi_step --json
lightfold schema --risk unknown --json
lightfold schema --writes --json
~~~

Use `toutiao` for Douyin Mini Games and `douyin` for Douyin Site. Bilibili Toy and Bilibili Mini Games have separate permissions. Review the plan digest before executing any of the 239 [mapped writes](docs/catalog.md#mapped-writes).

Filter by the release that introduced a method. Version 0.37 added 26 reads. Versions 0.38 through 0.41 added 161, 24, 46 and 8 writes respectively.

~~~sh
lightfold schema --added 0.37 --json
lightfold schema --added 0.38 --json
lightfold schema --added 0.39 --json
lightfold schema --added 0.40 --json
lightfold schema --added 0.41 --json
~~~

</details>

<details>
<summary>Existing projects, native shortcuts and source installs</summary>

To import the same game again, add `--out ./second-build` and use that directory for the next steps. Use `--verify` only with games you trust. It executes the game in local Chrome. The final command prepares an upload plan and lists blockers if no account is connected.

~~~sh
lightfold ./game.zip --en
lightfold check --root ./game-port --verify --en
lightfold publish --root ./game-port --to taptap --json
~~~

Lightfold has 14 build targets and 15 native read operations across six providers. The last command below reads live platform data. Sign in and replace both IDs first.

~~~sh
lightfold native --json
lightfold schema taptap.versions --json
lightfold native taptap versions --dev-id DEV_ID --app-id APP_ID --json
~~~

~~~js
import { capabilities, schema, query } from 'lightfold-cli'

const inventory = capabilities()
const spec = schema('taptap', 'versions')
const { DEV_ID: devId, APP_ID: appId } = process.env
if (devId && appId) await query('taptap', 'versions', { devId, appId })
~~~

Set `LIGHTFOLD_AUTO_UPDATE=0` to turn off global updates. To run from source, use the command below at the root of a checkout. Keep the checkout if you link the command globally with `npm install -g --ignore-scripts .`.

~~~sh
npm ci --ignore-scripts && node bin/lightfold.mjs schema --plannable --json
~~~

</details>

## License

Lightfold is available for local evaluation. [Check the license terms](NOTICE.md) before redistributing the tool or shipping its runtime, SDK or templates with a commercial game.
