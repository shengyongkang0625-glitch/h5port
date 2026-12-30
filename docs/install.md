# 安装和排错

首次接入在新目录运行 `npx -y lightfold-cli@0.44.0 --example`，或将 `--example` 换成游戏路径。需要 Node.js 22.13+ 和可访问 npm 的网络。抖音报表工具需要 Node.js 24。官方工具单独安装。npm 包名是 `lightfold-cli`，命令名是 `lightfold`。同名的 `lightfold` 包属于另一个项目。

全局安装用 `npm install -g lightfold-cli@0.44.0`。Node.js 项目用 `npm install lightfold-cli@0.44.0`。在 PowerShell 中可使用 `'{"id":"101","path":"./dist"}' | npx -y lightfold-cli@0.44.0 api bilibili.toy.update --input - --dry-run --json` 以标准输入传 JSON。

## 从源码运行

~~~sh
git clone https://github.com/shengyongkang0625-glitch/lightfold.git lightfold-src
cd lightfold-src
npm ci --ignore-scripts
node bin/lightfold.mjs --version
node bin/lightfold.mjs schema --plannable --json
~~~

如需全局命令，在源码目录执行 `npm install -g --ignore-scripts .`。全局安装可能创建链接，请保留源码目录。

## 从 Node.js 导入

全局命令不会给另一个项目安装依赖。在上述源码目录执行以下命令，新建相邻的示例项目。已有 Node.js 项目只需在项目中执行最后一行，并替换源码路径。

~~~sh
mkdir ../lightfold-client
cd ../lightfold-client
npm init -y
npm install --ignore-scripts ../lightfold-src
~~~

把 [README 的动态接口示例](../README.md)保存为 `plan.mjs`，执行 `node plan.mjs`。预期输出 `planned false true`。

<a id="upgrade"></a>

## 升级与卸载

用新版 README 中的完整安装命令升级，核对 `lightfold --version` 与指定版本。安装后找不到命令时，用 `npm prefix -g` 查看全局前缀，在 macOS 和 Linux 上检查其 bin 子目录是否在 PATH 中。用 `command -v lightfold` 或 PowerShell 的 `Get-Command lightfold` 检查命令来源。无全局写权限时可选源码方式。升级后按[迁移说明](migration.md)刷新接口。用 `npm uninstall -g lightfold-cli` 移除全局命令。

## English

Run `npx -y lightfold-cli@0.44.0 --example --en` in a new directory, or replace `--example` with the game path. Use Node.js 22.13+ and npm. Douyin reporting requires Node.js 24. Platform tools are separate. The npm package is `lightfold-cli`. The binary is `lightfold`. The npm package named `lightfold` belongs to another project.

Use `npm install -g lightfold-cli@0.44.0` for the global command or `npm install lightfold-cli@0.44.0` in a Node project. In PowerShell, try `'{"id":"101","path":"./dist"}' | npx -y lightfold-cli@0.44.0 api bilibili.toy.update --input - --dry-run --en --json` to pass JSON on stdin.

To use a checkout without global write access, run the following in a new directory.

~~~sh
git clone https://github.com/shengyongkang0625-glitch/lightfold.git lightfold-src
cd lightfold-src
npm ci --ignore-scripts
node bin/lightfold.mjs --version
node bin/lightfold.mjs schema --plannable --json
~~~

To import the package in a separate Node project, continue from the checkout. A global CLI install alone does not enable project imports. For an existing project, run only the last line there with the correct source path.

~~~sh
mkdir ../lightfold-client
cd ../lightfold-client
npm init -y
npm install --ignore-scripts ../lightfold-src
~~~

Save the [dynamic API example](../README.en.md) as `plan.mjs` and run `node plan.mjs`. Expect `planned false true`. Keep the checkout if your installation links to it.

Rerun the latest pinned install command to upgrade. Verify `lightfold --version` against the pinned version. If the command is missing, check `npm prefix -g` and PATH. On macOS and Linux, add the prefix's bin directory to PATH. Uninstall with `npm uninstall -g lightfold-cli`.

## 读取输出 / Reading CLI output

Node.js 22 可能输出 SQLite 实验性警告，npm 也可能提示升级。自动化调用请用 `--json`，只解析标准输出，单独保留标准错误并检查退出码。

Node.js 22 may print an experimental SQLite warning. npm may also print update notices. For automation, pass `--json`, parse stdout only, keep stderr separate and check the exit code.

## 复用本地缓存 / Using the npm cache

首次成功后，在同一台机器和相同的 npm 缓存下，给 `npx` 加 `--offline` 可避免再次请求注册表。缓存不完整时请先联网下载。

After the first successful run, use `npx --offline` with the same npm cache to skip registry requests. If npm reports `ENOTCACHED`, repeat the original command online.

~~~sh
npx -y --offline lightfold-cli@0.44.0 --version
~~~

<a id="layout-fix"></a>

## 小游戏布局修复 / Mini game layout fixes

npm 0.44.0 已公开。下面的 GitHub 版本固定在 [92befcb](https://github.com/shengyongkang0625-glitch/lightfold/commit/92befcb9c0c63f6f595f492d7a98cd6afd21a830)，修正了仅设置 CSS 宽度的 Canvas 自动高度和 `min(100% - 36px, 400px)` 这类宽度计算。它也修正了找不到游戏时的 npx 提示。如果 0.44.0 提示运行 `lightfold` 但没有全局安装，请用 `npx -y lightfold-cli@0.44.0` 替换命令开头的 `lightfold`。

The GitHub command below pins [92befcb](https://github.com/shengyongkang0625-glitch/lightfold/commit/92befcb9c0c63f6f595f492d7a98cd6afd21a830). This build preserves canvas proportions when only CSS width is set and handles widths such as `min(100% - 36px, 400px)`. It also fixes the npx hint for missing files. With npm 0.44.0, replace a bare `lightfold` in recovery commands with `npx -y lightfold-cli@0.44.0` if the CLI is not installed globally.

~~~sh
npx -y --allow-remote=root https://codeload.github.com/shengyongkang0625-glitch/lightfold/tar.gz/92befcb9c0c63f6f595f492d7a98cd6afd21a830 "./game.zip" --out ./layout-check --en
~~~

后续复查请沿用同一个 GitHub 地址，以免切回 npm 版。仅在信任游戏代码时加 `--verify`，它会在本地运行游戏并保存首帧。请逐一检查首帧和真机触控。

Use the same GitHub command prefix for follow-up checks to stay on that build. Only add `--verify` for trusted games. It runs the game locally and saves first frames. Inspect the images and test touch controls on a device.
