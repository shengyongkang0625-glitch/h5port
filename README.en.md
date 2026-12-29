# H5Port

[中文](README.md) · [Platform coverage](README.md#channels) · [Report a compatibility issue](docs/feedback.md)

**Check an HTML5 game on four targets before you set up a platform account.** Give H5Port a standalone HTML file, a ZIP, or a web build directory. Get local packages, first frames and a list of outstanding release checks. The default targets are TapTap, WeChat Mini Games, Douyin Mini Games and Bilibili Toy.

## Install in one line

**[0.23.0-rc.1 · Public preview](https://github.com/shengyongkang0625-glitch/h5port/releases/tag/v0.23.0-rc.1)**. Use Node.js 24 (minimum 22.13) and npm. Install directly from GitHub Releases. No Git client or sign-in required.

~~~sh
npm install -g --ignore-scripts --allow-remote=root https://github.com/shengyongkang0625-glitch/h5port/releases/download/v0.23.0-rc.1/h5port-0.23.0-rc.1.tgz
~~~

**Prefer to verify the archive or see the demo first?** [Download the trial ZIP](https://github.com/shengyongkang0625-glitch/h5port/releases/download/v0.23.0-rc.1/H5Port-0.23.0-rc.1-trial.zip), extract it, open the folder containing `START-HERE.md`, [check the digest](docs/install.md) and run `npm install -g ./h5port-0.23.0-rc.1.tgz --ignore-scripts`. Earlier archives mention invitations. See the [current public preview terms](NOTICE.md).

## Check your own build

Run this next to your game. Replace the path with your ZIP, standalone HTML file or web build directory. Use `--verify` only for trusted games with desktop Chrome. Omit it to package without running the game.

~~~sh
h5port init "./game.zip" --verify --en
~~~

Open **`compare.en.html`** at the printed path. Inspect the first frames and any failed targets. The original stays intact. Local checks do not upload or submit a game. For a sample, run `h5port init --example --verify --en`.

[Install without global access, update or troubleshoot](docs/install.md) · [Usage and third-party licenses](NOTICE.md)

![Beacon Bay, a standalone Canvas input captured locally from four packages](docs/assets/first-frames.png)

## Reproduce the sample

`h5port --version` should print `0.23.0-rc.1`. The [Canvas sample](starter/harbor.html) goes through the same importer as your game. The four captures use local Chrome and simulated mini game hosts. The English first-run summary and report cover local packaging. Most advanced diagnostics and guides are in Chinese. Douyin reporting requires Node 24.

### Try a real tap

The sample includes one local input check in `harbor-port/tap.json`. From the directory where you ran `init`, use these commands. Both check for a new Canvas label after a tap. Look for `passed` and “TAP TO LIGHT”. This exercises input in the local browser and simulator.

~~~sh
h5port smoke --root harbor-port --to taptap,bilibili --journey tap.json --json
h5port play-mini --root harbor-port --to wechat,toutiao --journey tap.json --json
~~~

This route belongs to the sample. For a different game, see the [route format](docs/play-mini.md). Keep routes inside the generated project directory.

## Recheck an existing project

~~~sh
cd game-port  # use the project path from init
h5port check --verify --en
~~~

Use the whole directory if the HTML references local assets. The input stays intact. Each run has its own folder under `delivery/`. Exit code 2 indicates missing checks or partial results. Keep the successful ZIPs. The report compares color changes with the first rendered web target. For equal-sized frames, it also highlights a region to inspect for local changes. Motion can trigger warnings. A small misplaced button can go undetected. Check gameplay on a device before release.

### Reading the first report

- **Four captures with warnings.** Compare the player, buttons and progress indicators against the original at the same touch viewport. Moving enemies and particles can differ across capture times.
- **External resources.** Check `externalHosts` in the local `report.json` beside the HTML report. These are static clues. They do not establish that the game made a network request.
- **Engine limitations.** Read `items[].warnings` in that file. For example, the LayaAir 1.x mini game adapter covers an experimental 2D subset. A visible first frame says little about shaders, dynamic classes or 3D. Keep the full report private.
- **`缺少 miniprogram-ci`.** WeChat’s build tool is missing. Local packaging and screenshots can still run.
- **Missing `toy`.** The Bilibili Toy CLI may be missing from PATH. Run `h5port data tools` to inspect it. Local builds and first frames work without it.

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
