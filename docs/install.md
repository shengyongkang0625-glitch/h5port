# 安装和排错

首次接入在新目录运行 `npx -y lightfold-cli@latest --example`，或将 `--example` 换成游戏路径。需要 Node.js 22.13+ 和可访问 npm 的网络。抖音报表工具需要 Node.js 24。官方工具单独安装。npm 包名是 `lightfold-cli`，命令名是 `lightfold`。同名的 `lightfold` 包属于另一个项目。

日常使用 `@latest`，联网时 npx 会按 npm 标签选择最新稳定版，按需下载。全局安装或升级用 `npm install -g lightfold-cli@latest`。Node.js 项目用 `npm install lightfold-cli@latest`。在 PowerShell 中可使用 `'{"id":"101","path":"./dist"}' | npx -y lightfold-cli@latest api bilibili.toy.update --input - --dry-run --json` 以标准输入传 JSON。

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

全局命令不会自动升级。重新运行 `npm install -g lightfold-cli@latest` 后，用 `lightfold --version` 查看已安装的版本。安装后找不到命令时，用 `npm prefix -g` 查看全局前缀，在 macOS 和 Linux 上检查其 bin 子目录是否在 PATH 中。用 `command -v lightfold` 或 PowerShell 的 `Get-Command lightfold` 检查命令来源。无全局写权限时可选源码方式。升级后按[迁移说明](migration.md)刷新接口。用 `npm uninstall -g lightfold-cli` 移除全局命令。

## English

Run `npx -y lightfold-cli@latest --example --en` in a new directory, or replace `--example` with the game path. Use Node.js 22.13+ and npm. Douyin reporting requires Node.js 24. Platform tools are separate. The npm package is `lightfold-cli`. The binary is `lightfold`. The npm package named `lightfold` belongs to another project.

When online, npx follows the npm `@latest` tag for the latest stable release and downloads it as needed. Use `npm install -g lightfold-cli@latest` to install or upgrade the global command or `npm install lightfold-cli@latest` in a Node project. In PowerShell, try `'{"id":"101","path":"./dist"}' | npx -y lightfold-cli@latest api bilibili.toy.update --input - --dry-run --en --json` to pass JSON on stdin.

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

The global command never updates itself. Rerun `npm install -g lightfold-cli@latest` to upgrade and check `lightfold --version`. If the command is missing, check `npm prefix -g` and PATH. On macOS and Linux, add the prefix's bin directory to PATH. Uninstall with `npm uninstall -g lightfold-cli`.

## 读取输出 / Reading CLI output

Node.js 22 可能输出 SQLite 实验性警告，npm 也可能提示升级。自动化调用请用 `--json`，只解析标准输出，单独保留标准错误并检查退出码。

Node.js 22 may print an experimental SQLite warning. npm may also print update notices. For automation, pass `--json`, parse stdout only, keep stderr separate and check the exit code.

## 刚发版时找不到新版本 / A new version is missing

如果 `@latest` 刚更新时 npm 报 `ETARGET`，先联网刷新包信息，再重试原命令。若使用的镜像还未同步，请稍后重试。无需删除整个 npm 缓存。

If npm reports `ETARGET` just after a release, refresh the package metadata online and retry your original command. If your registry mirror is still syncing, wait and try again. You can keep your npm cache.

~~~sh
npm view lightfold-cli dist-tags --prefer-online
npx -y --prefer-online lightfold-cli@latest --version
~~~

## 固定版本与离线使用 / Pinning a version and working offline

为复现构建，先用 `npx -y lightfold-cli@latest --version` 查看版本。把构建和后续复查提示里的 `@latest` 都换成记录的版本，如 `@0.44.1`。离线时只能用 npm 已缓存的版本。若报 `ENOTCACHED`，请先联网去掉 `--offline` 运行一次。

For reproducible builds, check `npx -y lightfold-cli@latest --version` first. Replace `@latest` in the build command and all follow-up hints with the recorded version, such as `@0.44.1`. Offline use requires that version in your npm cache. If npm reports `ENOTCACHED`, run the command once online without `--offline`.

~~~sh
npx -y --offline lightfold-cli@0.44.1 --version
~~~

<a id="layout-fix"></a>

## 检查小游戏画面 / Check mini game layouts

0.44.1 已包含小游戏布局修复。升级 CLI 后需要重新生成渠道包。已有项目可在上级目录执行下方命令，将 `./game-port` 换成第一次出包返回的 `root`。只对可信游戏使用 `--verify`，它会在本地 Chrome 和小游戏模拟器中运行游戏。

Version 0.44.1 includes the mini game layout fixes. Rebuild the packages to apply them. Use the `root` printed by the first build in place of `./game-port`. Use `--verify` only with trusted games. It runs game code in local Chrome and mini game simulators.

~~~sh
npx -y lightfold-cli@latest check --root "./game-port" --verify --en --json
~~~

在返回的 `root` 下查看 `items[].startup.screenshot`，逐端对照宽高比、文字换行和按钮位置。动态画面可能采样到不同帧。上线前仍应在真机确认触控和布局。

Resolve `items[].startup.screenshot` relative to `root`. Compare proportions, text wrapping and button placement. Animated scenes may be captured at different moments. Confirm touch input and layout on a device before release.

### 复查触控 / Check touch input

如需在本机重放点按，请按[小游戏离线试玩](play-mini.md)准备操作步骤。0.44.1 的 `play-mini` 支持 `--json`，请省略 `--en`。界面变化后，先用当前画面确认按钮位置。`expect.finalText` 按子串匹配，`0 / 10` 也会命中 `10 / 10`。重玩后若画面与首屏相同，单靠末帧文字无法证明重玩成功。可以在新一局再操作一次，用首屏没有的完整提示验证结果，并核对末帧截图或存档值。

To replay taps locally, follow the [mini game input guide](play-mini.md). In 0.44.1, use `play-mini` with `--json` and omit `--en`. Check button positions again after a screen change. The `expect.finalText` check matches substrings, so `0 / 10` also matches `10 / 10`. If restarting restores the initial screen, final text alone cannot prove a restart. Make another move, look for a distinct message absent from the initial screen, and check the final screenshot or saved value.
