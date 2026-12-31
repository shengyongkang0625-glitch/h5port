# 第三方工具接入

[单次发行调用](write-dispatch.md)说明 21 条发行与构建命令的授权和回执，均可由 CLI 执行。

[239 项映射写入](catalog.md#新增写入)可从 CLI 和 Node 预演，只允许在 CLI 核对计划并显式执行。

Lightfold 0.41 的动态目录描述单次调用。调用方负责选择平台、处理交互、决定何时重试及保管回执。官方工具和账号仍须由调用者准备。参见[工具与权限](catalog.md)。

动态目录用 `catalog(name)`、`invoke(name, {input, dryRun: true})`，旧版快捷查询用 `schema(channel, action)`、`query(channel, action, options)`。可先运行[无需账号的示例](../README.md)。`--plannable` 专门列出 21 项发行与构建调用。用 `lightfold schema redminitool --writes --callable --json` 查看小红书小工具的上传、预览、编辑和提审。

## 校验单个文件

已有 ZIP 可以交给一次调用。使用目标渠道的目录前缀，或已登记的别名。支持的文件类型为 `h5-zip`。只选择无需项目、无需账号的本地预检。通过后仍要按 `scope` 判断覆盖范围。

~~~sh
lightfold inspect-artifact taptap --file /absolute/game.zip --json
lightfold inspect-artifact leyuan.cli --file /absolute/game.zip --json
lightfold inspect-artifact xiaohongshu.minitool --file /absolute/game.zip --json
~~~

~~~js
import { inspectArtifact } from 'lightfold-cli'
const result = await inspectArtifact('233', '/absolute/game.zip')
console.log(result.receipt.scope, result.receipt.sha256)
~~~

TapTap 入口为 `taptap.cli.check-h5-package`。核对过的 npm 入口版本为 2026.12.25。文件上限为 300 MiB。Lightfold 在临时 HOME 中使用固定文件名和官方 `upload-h5-package --dry-run`。解析器要求的开发者和应用 ID 固定为离线占位值 1，不读取真实账号。macOS 使用 sandbox-exec，Linux 需要获准执行 unshare --net，隔离失败即停止。回执要求官方报告零次网络请求，告警仅保留代码。直接预演上传方法只校验参数。ZIP 结构通过后，仍需另行检查运行效果、账号权限和审核条件。

缺少匹配方法返回 `UNSUPPORTED_ARTIFACT`，多项匹配返回 `AMBIGUOUS_ARTIFACT`。不要把查到分类、生成本地包或能上传当成文件预检通过。原始 `api` 调用继续可用。文件须为常规文件且在检查期间保持不变。检查前后均计算本地文件摘要，另计临时副本与官方工具读取。

## 在宿主中加载微信官方 SDK

在源码目录执行 `npm run dist -- /absolute/new-directory` 可在新目录内生成两个本地归档。已安装完整包时用下面的导入路径。只需要微信模块加载或单次发行调用时，可在宿主项目中执行 `npm install /absolute/new-directory/lightfold-interop-*.tgz`（macOS 或 Linux，替换为上述输出目录） 并从 `lightfold-interop` 导入同名函数。它与 CLI 使用同一份代码，不含命令、安装脚本或第三方依赖。宿主仍需安装官方 SDK。要调用文件预检等命令，另需可访问完整 CLI。

已有 Node.js 服务可以直接复用模块加载和导出校验。传入宿主自身的依赖解析函数，保持 CJS 与 ESM 的查找位置一致。仅加载可信的官方依赖，无需全局 CLI。Lightfold 不代管私钥，不创建项目，也不会在此调用预览或上传。

~~~js
import { createRequire } from 'node:module'
import { loadWechatCiRaw, resolveWechatCiModule } from 'lightfold-cli/lib/wechat-ci.mjs'
const require = createRequire(import.meta.url)
const sdk = resolveWechatCiModule(await loadWechatCiRaw(
  () => require('miniprogram-ci'),
  () => import('miniprogram-ci'),
))
~~~

默认同时验证 Project、preview 和 upload。若第二个参数显式缩小到某一种方法，仅调用已验证的方法。缺依赖和导出不完整分别报告 `WECHAT_CI_MISSING` 和 `WECHAT_CI_INVALID_MODULE`。需要禁网编译时可独立调用 `wechat.ci.get-compiled-result`。

## 发现与执行

~~~sh
lightfold schema --callable --risk read --search identity --json
lightfold schema --callable --risk preflight --search h5-zip --json
lightfold schema redminitool.preview --json
~~~

命令行用 `lightfold api 方法名 --input - --json` 从标准输入读取一个 JSON 对象。Node.js 项目可以直接使用包导出的 `catalog` 和 `invoke`。以下示例从参数读取一个 H5 ZIP，逐项执行发现的本机预检。只接受无需项目、无需授权的离线检查。各平台的检查范围不同。示例会尝试所有匹配的预检，缺任一工具都会以非零状态退出。只验证单一渠道时用上面的 `inspectArtifact`。

~~~js
import { catalog, invoke } from 'lightfold-cli'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const zip = resolve(process.argv[2])
const digest = createHash('sha256').update(readFileSync(zip)).digest('hex')
const { items } = await catalog('', { callable: true, risk: 'preflight', search: 'h5-zip' })
for (const item of items) {
  const m = await catalog(item.name)
  if (m.accepts?.kind !== 'h5-zip' || m.auth.mode !== 'local' || m.rootMode !== 'none' ||
      !m.callable || m.effect !== 'preflight' || m.requiresExecute) continue
  try {
    const r = await invoke(m.name, { input: { [m.accepts.field]: zip } })
    const ok = r.ok && r.executed && r.receipt?.state === 'completed' &&
      r.receipt.contractSha256 === m.contractSha256 && r.receipt.sha256 === digest
    console.log(m.name, ok ? r.receipt.scope : 'unconfirmed')
    if (!ok) process.exitCode = 1
  } catch (e) {
    console.log(m.name, e.code, e.fields)
    process.exitCode = 1
  }
}
~~~

- 读取 `providers[].identityMethod` 可发现 TapTap、B 站 Toy 和抖音小站的身份查询。登录、使用资格、工具可用性分别判断。仅以明确的 `authenticated: false` 或 `AUTH_REQUIRED` 判断需授权。缺工具、超时和格式异常保持未知。其他方法可能提供 `authCheck`、`managementCheck`，这些字段只给出只读查询名。
- 用 `contractSha256` 关联方法详情与回执。它标识当前声明，不能代替文件摘要或平台签名。`output` 对应成功结果中 `outputPath` 指向的值。`resultPath` 指向业务数据，两条路径均从完整响应开始。原生定义标记为 `native`，限定字段或标量标记为 `projected`，只描述部分字段的开放对象标记为 `open`。缺失可选字段时保留未知。
- `inputSources` 是小红书小工具部分参数的来源提示。按 `method` 和 `path` 从一次已完成的成功响应取值。`match` 要求两次输入的对应字段相同，`when` 限定上游输入值，包含默认值。`[]` 表示数组，`select: one` 要求调用方选定一项，并按目标类型传值。`external` 需要外部输入。不要将预览 ID 当作作品 ID。
- `--dry-run` 仅生成计划，返回 `executed: false`、`resultPath: null`、`plannedResultPath` 和 `receipt.state: planned`。读取和小红书写入成功后状态为 `completed`。CLI 发行回执另有 `dispatched` 和 `handoff`。上传、预览各需单独授权和显式执行。进入写入执行阶段后若出错，回执状态可能为 `rejected`、`unknown` 或 `created_without_qr`。禁止自动重试。参数检查等早期错误可能没有回执。
- `zip-structure-only` 仅核对 ZIP 结构，`file-only` 仅核对文件，`parameters-only` 仅核对参数。这些结果不能证明已在手机上运行、已审核或已发布。

## English

For dynamic methods use `catalog(name)` and `invoke(name, {input, dryRun: true})`. The older shortcuts use `schema(channel, action)` and `query(channel, action, options)`. Try the [offline example](../README.en.md). Use `lightfold schema redminitool --writes --callable --json` for MiniTool upload, preview, edit and review. Use `lightfold schema --writes --callable --json` for all explicit operations.

See [CLI dispatch](write-dispatch.md#english) for the 21 release and build calls. No Node host is required.

Use `inspectArtifact(provider, absoluteZipPath)` or `inspect-artifact` for a single local check. One match is required. A provider without a local check reports `UNSUPPORTED_ARTIFACT`. This verifies the digest before and after the check. No credentials, plans or uploads are involved. For Node services using an existing miniprogram-ci installation, the typed helper above resolves the host’s CJS or ESM module and checks its exports. The host controls the project, authorization and any SDK calls. The local build also includes a dependency-free lightfold-interop archive with the same typed helper. Import it directly from `lightfold-interop` when the host does not need to depend on the entire CLI. It does not contain the official SDK or a command-line executable.

The TapTap method `taptap.cli.check-h5-package` checks a ZIP up to 300 MiB. It requires the reviewed 2026.12.25 Node entry and native help. A temporary HOME, a fixed copy name and syntax-only IDs of 1 let the native `upload-h5-package --dry-run` parser check structure without an account. macOS sandbox-exec or Linux unshare --net must work. The runner requires zero reported requests and returns warning codes only. Runtime behavior, eligibility and release status remain unverified.

Discover each operation with the commands above. The last Node example runs every matching local ZIP preflight. It exits nonzero if any required tool is missing. Use `inspectArtifact` for one provider. The CLI accepts a single JSON object on stdin with `--input - --json`. Install the corresponding [official tools](catalog.md) separately.

Use `identityMethod` for account checks when available. Distinguish missing tools, unknown state, missing authorization and access eligibility. Optional `authCheck` and `managementCheck` identify separate reads.

Match the receipt to the method with `contractSha256`. Validate `output` at `outputPath`, then read the payload at `resultPath`. The paths start at the response root. Coverage may be native, projected or open. An open schema describes only known fields. A missing value remains unknown.

For MiniTool, `inputSources` points to fields in previous completed responses. Respect the input conditions in `when` and `match`, choose an element where indicated and supply external assets yourself. A preview ID cannot identify a saved work.

A dry run returns a planned receipt, a null result path and a separate `plannedResultPath`. Only a completed operation has a usable result. Check the exact preflight scope. Upload and preview require explicit authorization separately. Never retry a write automatically. A failure may indicate rejection, an unknown outcome or a preview already created without a usable QR image.
