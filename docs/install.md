# 安装和排错

首次接入在新目录运行 `npx -y lightfold-cli@0.44.1 --example`，或将 `--example` 换成游戏路径。需要 Node.js 22.13+ 和可访问 npm 的网络。抖音报表工具需要 Node.js 24。官方工具单独安装。npm 包名是 `lightfold-cli`，命令名是 `lightfold`。同名的 `lightfold` 包属于另一个项目。

全局安装用 `npm install -g lightfold-cli@0.44.1`。Node.js 项目用 `npm install lightfold-cli@0.44.1`。在 PowerShell 中可使用 `'{"id":"101","path":"./dist"}' | npx -y lightfold-cli@0.44.1 api bilibili.toy.update --input - --dry-run --json` 以标准输入传 JSON。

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

Run `npx -y lightfold-cli@0.44.1 --example --en` in a new directory, or replace `--example` with the game path. Use Node.js 22.13+ and npm. Douyin reporting requires Node.js 24. Platform tools are separate. The npm package is `lightfold-cli`. The binary is `lightfold`. The npm package named `lightfold` belongs to another project.

Use `npm install -g lightfold-cli@0.44.1` for the global command or `npm install lightfold-cli@0.44.1` in a Node project. In PowerShell, try `'{"id":"101","path":"./dist"}' | npx -y lightfold-cli@0.44.1 api bilibili.toy.update --input - --dry-run --en --json` to pass JSON on stdin.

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
npx -y --offline lightfold-cli@0.44.1 --version
~~~

<a id="layout-fix"></a>

## 检查小游戏画面 / Check mini game layouts

0.44.1 已包含小游戏布局修复。升级 CLI 后需要重新生成渠道包。已有项目可在上级目录执行下方命令，将 `./game-port` 换成第一次出包返回的 `root`。只对可信游戏使用 `--verify`，它会在本地 Chrome 和小游戏模拟器中运行游戏。

Version 0.44.1 includes the mini game layout fixes. Rebuild the packages to apply them. Use the `root` printed by the first build in place of `./game-port`. Use `--verify` only with trusted games. It runs game code in local Chrome and mini game simulators.

~~~sh
npx -y lightfold-cli@0.44.1 check --root "./game-port" --verify --en --json
~~~

在返回的 `root` 下查看 `items[].startup.screenshot`，逐端对照宽高比、文字换行和按钮位置。动态画面可能采样到不同帧。上线前仍应在真机确认触控和布局。

Resolve `items[].startup.screenshot` relative to `root`. Compare proportions, text wrapping and button placement. Animated scenes may be captured at different moments. Confirm touch input and layout on a device before release.

### 复查触控 / Check touch input

如需在本机重放点按，请按[小游戏离线试玩](play-mini.md)准备操作步骤。0.44.1 的 `play-mini` 支持 `--json`，请省略 `--en`。界面变化后，先用当前画面确认按钮位置。`expect.finalText` 按子串匹配，`0 / 10` 也会命中 `10 / 10`。重玩后若画面与首屏相同，单靠末帧文字无法证明重玩成功。可以在新一局再操作一次，用首屏没有的完整提示验证结果，并核对末帧截图或存档值。

To replay taps locally, follow the [mini game input guide](play-mini.md). In 0.44.1, use `play-mini` with `--json` and omit `--en`. Check button positions again after a screen change. The `expect.finalText` check matches substrings, so `0 / 10` also matches `10 / 10`. If restarting restores the initial screen, final text alone cannot prove a restart. Make another move, look for a distinct message absent from the initial screen, and check the final screenshot or saved value.
