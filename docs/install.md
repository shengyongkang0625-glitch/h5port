# Lightfold 安装和排错 · Installation and troubleshooting

[中文首页](../README.md) · [English overview](../README.en.md) · [0.23.0-rc.2 Release](https://github.com/shengyongkang0625-glitch/lightfold/releases/tag/v0.23.0-rc.2)

## 安装 · Install

Node.js 24 推荐，最低 22.13。首次安装需要 npm 依赖下载权限或完整缓存。保留可选依赖，`--verify` 需要桌面 Chrome。抖音报表工具需要 Node.js 24。

Use Node.js 24 (minimum 22.13) with npm. Keep optional dependencies enabled. First install needs registry access or a populated cache. Use desktop Chrome for `--verify`. The Douyin reporting tool requires Node 24.

**从 GitHub Releases 免登录安装 · Install from GitHub Releases without signing in**

~~~sh
npm install -g --ignore-scripts --allow-remote=root https://github.com/shengyongkang0625-glitch/lightfold/releases/download/v0.23.0-rc.2/lightfold-0.23.0-rc.2.tgz
~~~

命令从固定版本的 GitHub 附件下载，使用 npm 安装依赖，无需 Git 或 GitHub 账号。`--allow-remote=root` 只对本次命令传入的直接下载地址生效。无需全局修改 npm 配置。请使用上面的完整地址或下方的本地安装包，避免误装同名包。

The command fetches a versioned GitHub asset and uses npm for dependencies. No Git client or GitHub account is required. `--allow-remote=root` permits the direct download for this invocation. Keep your global npm settings unchanged. Use the full URL above or the local archive below to avoid installing an unrelated package.

**使用 GitHub CLI 下载 · Download with gh**

在空目录执行。Use an empty directory. If the file already exists, verify the downloaded file or use a fresh folder.

~~~sh
gh release download v0.23.0-rc.2 -R shengyongkang0625-glitch/lightfold -p lightfold-0.23.0-rc.2.tgz -p SHA256SUMS.txt
~~~

**[下载试用 ZIP · Download the trial ZIP](https://github.com/shengyongkang0625-glitch/lightfold/releases/download/v0.23.0-rc.2/Lightfold-0.23.0-rc.2-trial.zip)**

解压 ZIP，进入含 `START-HERE.md` 的目录。若已用 `gh` 下载上述两个文件，直接在下载目录校验和安装。下面的校验命令适用于 macOS。Linux 使用 `sha256sum -c SHA256SUMS.txt`，Windows 可用 `Get-FileHash .\lightfold-0.23.0-rc.2.tgz` 与 `SHA256SUMS.txt` 比对。校验和可检查文件损坏，首次使用仍需核实来源。

Extract the trial ZIP and enter the folder with `START-HERE.md`. If you downloaded both files with `gh`, use the download folder. Check the digest before installing. The first line below is for macOS. Use `sha256sum -c SHA256SUMS.txt` on Linux or compare `Get-FileHash .\lightfold-0.23.0-rc.2.tgz` in PowerShell. Use a trusted copy of the archive and digest.

~~~sh
shasum -a 256 -c SHA256SUMS.txt
npm install -g ./lightfold-0.23.0-rc.2.tgz --ignore-scripts
lightfold --version
~~~

**不做全局安装 · Run from the archive without a global install**

在 macOS 或 Linux 的终端里，从安装包所在目录执行，替换游戏路径，保留 `$PWD` 避免 npm 误用上层工程目录。On macOS or Linux, keep `$PWD` in the command. Use the archive folder as your working directory and replace the game path. This uses the npm cache. The new project is created in the working directory.

~~~sh
npx --yes --ignore-scripts --package="$PWD/lightfold-0.23.0-rc.2.tgz" lightfold init "../game.zip" --verify --en
~~~

## 常见问题 · Troubleshooting

| 现象 · Symptom | 操作 · Next step |
| --- | --- |
| `EALLOWGIT` / `EALLOWREMOTE` | 不要使用旧版 Git 安装行。复制本页的完整命令，或下载 ZIP 后从本地 tgz 安装。Use the full release command above or install the downloaded tgz locally. |
| GitHub 404 / authentication failed | 核对版本和链接，也可从 Release 下载试用 ZIP。Check the tag or use the ZIP from Releases. This repository is public. Do not paste tokens in commands. |
| `EACCES` / `lightfold: command not found` | 使用上面的 npx 方式，无需 sudo。Try npx above. For global installs check `npm prefix -g` and your PATH (prefix/bin on macOS or Linux, prefix on Windows). |
| `EBADENGINE` / `node:sqlite` | 检查 `node -v` 和 `npm -v`。Use Node 24 in the same shell. A SQLite experimental warning on Node 22 can appear when database features run. |
| Missing Chrome | 去掉 `--verify` 先出包。After installing Chrome, run `lightfold check --root "./game-port" --verify --en` with the project path printed by init. |
| 已有工程 / output exists | `lightfold check --root "./game-port" --verify` 复查，路径按实际替换。Use `--out "./game-port-2"` with init for a separate import. |
| 部分失败 / exit 2 | 先查看 `compare.html` 或 `compare.en.html`。Keep successful builds. Inspect failed targets and review `compatibility.txt` before sharing [feedback](feedback.md). |

<a id="upgrade"></a>
## 升级与卸载 · Upgrade and uninstall

按上面任一方式安装，运行 `lightfold --version` 确认是 `0.23.0-rc.2`。把脚本和定时任务的命令名改为 `lightfold`。在可信的原工程中运行 `lightfold check --verify` 即可复查，无需再次导入。

Install the new release above and confirm that `lightfold --version` prints `0.23.0-rc.2`. Switch scripts and scheduled jobs to `lightfold`. In a trusted existing project, run `lightfold check --verify --en` without importing again.

**兼容旧工程 · Project compatibility**

请保留以下名称和数据。Keep these names and data in place.

| 用途 · Purpose | 沿用的标识 · Retained identifiers |
| --- | --- |
| 工程配置与本机数据 · Project configuration and local data | `h5port.json` · `.h5port/` |
| SDK 接口与渠道桥接文件 · SDK API and channel bridge | `window.H5Port` · `h5port.js` |
| 旧版模板脚本与存档前缀 · Existing template script and save key prefix | `web/yougang.js` · `yougang:` |
| 环境变量与微信报表钥匙串服务 · Environment variables and WeChat reporting keychain service | `H5PORT_*` · `org.h5port.wechat.report` |

新建的 `lightfold create` 工程使用 `web/lightfold.js`。旧工程继续使用自己的脚本，无需改名。卸载全局 CLI 用 `npm uninstall -g lightfold`，工程和本地数据会保留。

New projects generated by `lightfold create` use `web/lightfold.js`. Keep the script name in existing projects. Remove the global CLI with `npm uninstall -g lightfold`. Your projects and local data stay in place.
