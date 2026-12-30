# 安装和排错

在 Lightfold 源码目录使用 Node.js 22.13 或更高版本。首次运行会下载锁文件中的依赖，无需平台授权。

~~~sh
npm ci --ignore-scripts && node bin/lightfold.mjs --version
npm install -g --ignore-scripts .
lightfold schema --plannable --json
~~~

全局安装可能创建指向当前目录的链接。保留源码目录，或直接运行 `node bin/lightfold.mjs`。如需只在另一个项目中导入，先在源码目录完成 `npm ci`，再在目标项目安装该源码目录作为本地依赖。官方 CLI、SDK 及账号权限须按[渠道](channels.md)另行准备。

<a id="upgrade"></a>

## 升级与卸载

在可信的新版本源码中重复安装，核对 `lightfold --version`。升级后重新查询需要的接口，参考[迁移说明](migration.md)。如果版本不符，用 `command -v lightfold` 或 PowerShell 的 `Get-Command lightfold` 检查 PATH。用 `npm uninstall -g lightfold-cli` 移除全局命令。

## English

Run the commands above inside a trusted checkout with Node.js 22.13 or later. The global command may link to this directory. Keep it in place or run `node bin/lightfold.mjs` directly. Platform tools and accounts are separate. Repeat from a new checkout to upgrade, verify the version and refresh the schemas. Uninstall the global command with `npm uninstall -g lightfold-cli`.
