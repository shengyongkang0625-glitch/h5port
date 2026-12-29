# H5Port

[中文](README.md) · [Platform coverage](README.md#channels) · [Report a compatibility issue](docs/feedback.md)

**Check an HTML5 game on four targets before you set up a platform account.** Give H5Port a standalone HTML file, a ZIP, or a web build directory. Get local packages, first frames and a list of outstanding release checks. The default targets are TapTap, WeChat Mini Games, Douyin Mini Games and Bilibili Toy.

![Beacon Bay, a standalone Canvas input captured locally from four packages](docs/assets/first-frames.png)

## Try it on your machine

This is the **0.22.0-rc.2** trial build. It is distributed directly or built from this source revision. The previous private GitHub release does not support `--example`. There is no public npm release. Use Node.js 24 (minimum 22.13). The Douyin reporting CLI needs Node 24.

If you received the trial archive, compare its SHA-256 with the supplied checksum file. If you have this source checkout instead, run `npm pack --ignore-scripts` in the repository to create the archive. Install it from the directory containing the file.

~~~sh
npm install -g ./h5port-0.22.0-rc.2.tgz --ignore-scripts
h5port --version
h5port init --example --verify
~~~

This processes [a single Canvas file](starter/harbor.html) through the same importer as any other build. No platform account or project configuration is required. Open **compare.en.html** at the path printed by the CLI. The screenshot above comes from this check. The English report covers the first run. Most CLI messages, platform diagnostics and advanced guides are in Chinese.

Desktop Chrome is required for `--verify`. Omit it for a static build report without running the game. Only run code you trust. If you prefer a local install from source, run `npm ci --ignore-scripts` and replace `h5port` with `node bin/h5port.mjs` using the path to your checkout.

### Try a real tap

The sample includes one local input check in `harbor-port/tap.json`. From the directory where you ran `init`, use these commands. Both check for a new Canvas label after a tap. Look for `passed` and “TAP TO LIGHT”. This exercises input in the local browser and simulator.

~~~sh
h5port smoke --root harbor-port --to taptap,bilibili --journey tap.json --json
h5port play-mini --root harbor-port --to wechat,toutiao --journey tap.json --json
~~~

This route belongs to the sample. For a different game, see the [route format](docs/play-mini.md). Keep routes inside the generated project directory.

## Bring a game

~~~sh
h5port init ./game.zip --out game-port --verify
cd game-port
h5port check --verify
~~~

Use the whole directory if the HTML references local assets. The input stays intact. Each run has its own folder under `delivery/`. Exit code 2 indicates missing checks or partial results. Keep the successful ZIPs. The report flags large color changes vs the first rendered web target. Motion can trigger warnings. A small misplaced button can go undetected. Check gameplay on a device before release.

## From local builds to operations

| Goal | Command inside the project | What to look for |
| --- | --- | --- |
| Inspect platform tools | `h5port data tools` | Installed tools and prerequisites. A tool can be installed without a logged-in account. |
| Identify your game | `h5port connect --discover --to taptap,toutiao` | Existing authorized accounts only. Check the exact title and application ID before `h5port connect --interactive`. |
| Run official checks | `h5port publish --official` | ZIP checks, offline compilation and missing permissions. For a trusted, bound Douyin build, add `--ide --to toutiao`. Preflight does not upload. |
| Test rewards locally | `h5port ads verify` | Check skipped, failed and completed ad callbacks and in-game use. Preserve a free path if evidence is missing. No paid ad is served. |
| Inspect events | `h5port data check` then `h5port data --source preview --days 1` | Today's local SDK events. A launch alone does not establish a complete session. |
| Review live reports | `h5port data --online --days 7 --html report.html` | Two seven-day windows ending yesterday in Beijing. Inspect skipped channels. Missing revenue stays unknown. |
| Review daily operations | `h5port duty . --online --out ../daily` | Keep reports outside the game directory. Read-only checks for bound games. The weekly view needs real daily archives. |

Local mini game conversion is best suited to self-contained Canvas games. Dynamic code, remote assets, advanced DOM and GPU features may need changes. An official preflight does not establish platform acceptance. Ad eligibility, real payouts and settlement require separate evidence. [All 14 build targets and their limits](README.md#channels).

For feedback, inspect `compatibility.txt` first and share only the lines you intend to disclose. Never send your game archive, credentials or business reports.
