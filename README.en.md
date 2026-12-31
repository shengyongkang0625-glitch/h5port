# Lightfold

[中文](README.md) · [npm](https://www.npmjs.com/package/lightfold-cli) · [Platforms](docs/channels.md) · [API catalog](docs/catalog.md#english) · [Integration](docs/integration.md#english)

**One HTML5 game. Four platform builds.** Lightfold packages your game for TapTap, WeChat Mini Games, Douyin Mini Games and Bilibili Toy. Developers and AI agents share one CLI to discover platform APIs, plan uploads and inspect receipts.

![Lightfold turns game.zip into local builds for TapTap, WeChat Mini Games, Douyin Mini Games and Bilibili Toy](https://raw.githubusercontent.com/shengyongkang0625-glitch/lightfold/main/.github/lightfold.svg)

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

## Platform coverage

Lightfold builds for four platforms by default. Run `lightfold channels --json` to list all [14 targets](docs/channels.md).

The API catalog tracks 877 methods from 20 sources. **552 methods are callable** through Lightfold, including 280 reads, 10 preflight checks and 262 operations that require explicit execution. Another 103 have schemas only and 222 are index entries.

| Task | Reference |
| --- | --- |
| Find an official method | [API catalog](docs/catalog.md#english) · [Tools and accounts](docs/channels.md) |
| Integrate an existing tool | [Node.js and CLI](docs/integration.md#english) · [OpenGame and EasyGame comparison](docs/maintenance.md) |
| Inspect layouts and debug a build | [Frames and touch input](docs/install.md#layout-fix) · [Douyin IDE](docs/douyin-ide.md) |
| Check ad callbacks and platform data | [Reward receipts](docs/rewards.md) · [Reports and reconciliation](docs/data.md) |
| Maintain an installation | [Install and update](docs/install.md#english) · [Migration notes](docs/migration.md) |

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
