# 安装和排错 · Installation and troubleshooting

[中文首页](../README.md) · [English overview](../README.en.md) · [0.23.0-rc.1 Release](https://github.com/shengyongkang0625-glitch/h5port/releases/tag/v0.23.0-rc.1)

## 安装 · Install

Node.js 24 推荐，最低 22.13。首次安装需要 npm 依赖下载权限或完整缓存。保留可选依赖，`--verify` 需要桌面 Chrome。抖音报表工具需要 Node.js 24。

Use Node.js 24 (minimum 22.13) with npm. Keep optional dependencies enabled. First install needs registry access or a populated cache. Use desktop Chrome for `--verify`. The Douyin reporting tool requires Node 24.

**从 GitHub Release 一行安装 · Install from GitHub Releases without signing in**

~~~sh
npm install -g --ignore-scripts --allow-remote=root https://github.com/shengyongkang0625-glitch/h5port/releases/download/v0.23.0-rc.1/h5port-0.23.0-rc.1.tgz
~~~

命令从固定版本的 GitHub 附件下载，使用 npm 安装依赖。`--allow-remote=root` 只对本次命令传入的直接下载地址生效。无需全局修改 npm 配置。游港尚未上架 npm 公共源，请勿按裸包名安装。

The command fetches a versioned GitHub asset and uses npm for dependencies. `--allow-remote=root` permits the direct download for this invocation. Keep your global npm settings unchanged. H5Port has not been published to the public npm registry.

**使用 GitHub CLI 下载 · Download with gh**

在空目录执行。Use an empty directory. If the file already exists, verify the downloaded file or use a fresh folder.

~~~sh
gh release download v0.23.0-rc.1 -R shengyongkang0625-glitch/h5port -p h5port-0.23.0-rc.1.tgz -p SHA256SUMS.txt
~~~

**已收到 ZIP 或已下载上述两个文件 · Trial ZIP or both downloaded files**

解压 ZIP，进入含 `START-HERE.md` 的目录。核对摘要后安装。Windows 可用 `Get-FileHash .\h5port-0.23.0-rc.1.tgz` 与 `SHA256SUMS.txt` 比对。校验和可检查文件损坏，首次使用仍需核实来源。

Extract the trial ZIP and enter the folder with `START-HERE.md`. Check the digest before installing. Use `sha256sum -c SHA256SUMS.txt` on Linux or compare `Get-FileHash .\h5port-0.23.0-rc.1.tgz` in PowerShell. Use a trusted copy of the archive and digest.

~~~sh
shasum -a 256 -c SHA256SUMS.txt
npm install -g ./h5port-0.23.0-rc.1.tgz --ignore-scripts
h5port --version
~~~

**不做全局安装 · Run from the archive without a global install**

在 macOS 或 Linux 的终端里，从安装包所在目录执行，替换游戏路径，保留 `$PWD` 避免 npm 误用上层工程目录。On macOS or Linux, keep `$PWD` in the command. Use the archive folder as your working directory and replace the game path. This uses the npm cache. The new project is created in the working directory.

~~~sh
npx --yes --ignore-scripts --package="$PWD/h5port-0.23.0-rc.1.tgz" h5port init "../game.zip" --verify --en
~~~

## 常见问题 · Troubleshooting

| 现象 · Symptom | 操作 · Next step |
| --- | --- |
| `EALLOWGIT` / `EALLOWREMOTE` | 不要使用旧版 Git 安装行。复制本页的完整命令，或下载 ZIP 后从本地 tgz 安装。Use the full release command above or install the downloaded tgz locally. |
| GitHub 404 / authentication failed | 核对版本和链接，也可从 Release 下载试用 ZIP。Check the tag or use the ZIP from Releases. This repository is public. Do not paste tokens in commands. |
| `EACCES` / `h5port: command not found` | 使用上面的 npx 方式，无需 sudo。Try npx above. For global installs check `npm prefix -g` and your PATH (prefix/bin on macOS or Linux, prefix on Windows). |
| `EBADENGINE` / `node:sqlite` | 检查 `node -v` 和 `npm -v`。Use Node 24 in the same shell. A SQLite experimental warning on Node 22 can appear when database features run. |
| Missing Chrome | 去掉 `--verify` 先出包。After installing Chrome, run `h5port check --root "./game-port" --verify --en` with the project path printed by init. |
| 已有工程 / output exists | `h5port check --root "./game-port" --verify` 复查，路径按实际替换。Use `--out "./game-port-2"` with init for a separate import. |
| 部分失败 / exit 2 | 先查看 `compare.html` 或 `compare.en.html`。Keep successful builds. Inspect failed targets and review `compatibility.txt` before sharing [feedback](feedback.md). |

## 升级与卸载 · Update and uninstall

安装新版本时使用该版本说明中的固定地址或归档，核对 `h5port --version`。卸载全局 CLI 用 `npm uninstall -g h5port`。保留自己的工程和数据。

To upgrade, rerun the install command for the desired version and verify with `h5port --version`. Remove the global CLI with `npm uninstall -g h5port`. Your projects and local data stay in place.
