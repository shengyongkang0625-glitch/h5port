# Lightfold

[中文](README.md) · [Platform coverage](README.md#channels) · [Report a compatibility issue](docs/feedback.md)

**Compare the first frames of one HTML5 game across TapTap, WeChat Mini Games, Douyin Mini Games and Bilibili Toy.** Lightfold builds local packages and shows which checks still need attention. You can start without a platform account or a configuration file.

## Install in one line

**[0.23.0-rc.2 · Public preview](https://github.com/shengyongkang0625-glitch/lightfold/releases/tag/v0.23.0-rc.2)** · Use Node.js 24 (minimum 22.13) and npm. Install directly from GitHub Releases. No Git client or sign-in required.

~~~sh
npm install -g --ignore-scripts --allow-remote=root https://github.com/shengyongkang0625-glitch/lightfold/releases/download/v0.23.0-rc.2/lightfold-0.23.0-rc.2.tgz
~~~

`lightfold --version` should print `0.23.0-rc.2`. [Install without global access or troubleshoot](docs/install.md) · [Upgrade](docs/install.md#upgrade) · [Usage and licenses](NOTICE.md)

<details>
<summary>Preview the sample report or verify the archive</summary>

[Download the trial ZIP](https://github.com/shengyongkang0625-glitch/lightfold/releases/download/v0.23.0-rc.2/Lightfold-0.23.0-rc.2-trial.zip), extract it and open `preview/compare.en.html` for the sample report. To install locally, [check the digest](docs/install.md) in the folder containing `START-HERE.md`, then run `npm install -g ./lightfold-0.23.0-rc.2.tgz --ignore-scripts`.

</details>

## Check your own build

Run this next to your ZIP, standalone HTML file or web build directory. Replace the example path with yours. If the HTML depends on other files, pass the whole folder containing `index.html`. **`--verify` runs the game in desktop Chrome.** Use it only for trusted games. Omit it to package without running the game.

~~~sh
lightfold init "./game.zip" --verify --en
~~~

Open **`compare.en.html`** at the printed path to inspect the first frames, download successful builds and review any failed checks. This example creates `game-port/` and leaves your input intact. The command does not upload, submit or publish your game.

**No game handy?** Run the built-in [Canvas sample](starter/harbor.html) to reproduce the four captures below.

~~~sh
lightfold init --example --verify --en
~~~

![Beacon Bay, a standalone Canvas input captured locally from four packages](docs/assets/first-frames.png)

The sample uses the same importer as your game. The captures come from local Chrome and simulated mini game hosts. Check gameplay on real devices before release. The English summary and report cover local packaging. Most advanced diagnostics and guides are in Chinese.

## Test a tap in the sample

The sample includes one local input check in `harbor-port/tap.json`. From the directory where you ran `init`, use these commands. Both check for a new Canvas label after a tap. Look for `passed` and “TAP TO LIGHT”. This exercises input in the local browser and simulator.

~~~sh
lightfold smoke --root harbor-port --to taptap,bilibili --journey tap.json --json
lightfold play-mini --root harbor-port --to wechat,toutiao --journey tap.json --json
~~~

This route belongs to the sample. For a different game, see the [route format](docs/play-mini.md). Keep routes inside the generated project directory.

## Recheck an existing project

After an [upgrade](docs/install.md#upgrade), switch your scripts to `lightfold` and use the existing project. No new import is needed. Lightfold keeps `h5port.json`, `.h5port`, `window.H5Port` and existing save keys for compatibility. For a trusted game, run the following commands.

~~~sh
cd game-port  # use the project path from init
lightfold check --verify --en
~~~

Each run has its own folder under `delivery/`. Exit code 2 indicates missing checks or partial results. Keep the successful ZIPs. The report compares colors against the first rendered web target. For equal-sized frames, it also highlights a region to inspect for local changes. Motion can trigger warnings. A small misplaced button can go undetected.

### Reading the first report

- **Four captures with warnings.** Compare the player, buttons and progress indicators against the original at the same touch viewport. Moving enemies and particles can differ across capture times.
- **External resources.** Check `externalHosts` in the local `report.json` beside the HTML report. These are static clues. They do not establish that the game made a network request.
- **Engine limitations.** Read `items[].warnings` in that file. For example, the LayaAir 1.x mini game adapter covers an experimental 2D subset. A visible first frame says little about shaders, dynamic classes or 3D. Keep the full report private.
- **`缺少 miniprogram-ci`.** WeChat’s build tool is missing. Local packaging and screenshots can still run.
- **Missing `toy`.** The Bilibili Toy CLI may be missing from PATH. Run `lightfold data tools` to inspect it. Local builds and first frames work without it.

## From local builds to operations

Douyin reporting requires Node.js 24.

| Goal | Command inside the project | What to look for |
| --- | --- | --- |
| Inspect platform tools | `lightfold data tools` | Installed tools and prerequisites. A tool can be installed without a logged-in account. |
| Identify your game | `lightfold connect --discover --to taptap,toutiao` | Existing authorized accounts only. Check the exact title and application ID before `lightfold connect --interactive`. |
| Run official checks | `lightfold publish --official` | ZIP checks, offline compilation and missing permissions. For a trusted, bound Douyin build, add `--ide --to toutiao`. Preflight does not upload. |
| Test rewards locally | `lightfold ads verify` | Check skipped, failed and completed ad callbacks and in-game use. Preserve a free path if evidence is missing. No paid ad is served. |
| Inspect events | `lightfold data check` then `lightfold data --source preview --days 1` | Today's local SDK events. A launch alone does not establish a complete session. |
| Review live reports | `lightfold data --online --days 7 --html report.html` | Two seven-day windows ending yesterday in Beijing. Inspect skipped channels. Missing revenue stays unknown. |
| Review daily operations | `lightfold duty . --online --out ../daily` | Keep reports outside the game directory. Read-only checks for bound games. The weekly view needs real daily archives. |

Local mini game conversion is best suited to self-contained Canvas games. Dynamic code, remote assets, advanced DOM and GPU features may need changes. An official preflight does not establish platform acceptance. Ad eligibility, real payouts and settlement require separate evidence. [All 14 build targets and their limits](README.md#channels).

For feedback, inspect `compatibility.txt` first and share only the lines you intend to disclose. Never send your game archive, credentials or business reports.
