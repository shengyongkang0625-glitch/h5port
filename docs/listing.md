# 首次发行资料与渠道交接

在有 `h5port.json` 的项目根目录运行。整个流程只读本地游戏、配置和运营状态，不联网、不查账号、不签署声明、不上传，也不提审。需要开发版或正式提审时，请另外核对平台流程和授权。

```sh
lightfold listing init
# 填好 listing.json，把供发行使用的图标、截图等放进 listing/
lightfold listing check --to taptap,bilibili --json
lightfold listing pack --to taptap,bilibili --out handoff/round-1 --json
```

省略 `--to` 时使用当前项目的全部渠道。`init` 创建空目录与模板，保留已有素材，拒绝覆盖已有模板。新增渠道可直接在 `channels` 中增加同名对象。

## 准备一份通用介绍

项目名称和方向会填入 `title` 与 `orientation`。在 `summary` 写一句话卖点，在 `description` 介绍主要玩法。另填 `category` 和 `controls`，让接收者知道游戏类型、如何开始和怎么操作。可选填标签数组 `tags`、语言 `locale`、版本说明 `releaseNotes`、客服邮箱 `supportEmail` 和无参数的 HTTPS 隐私政策地址 `privacyUrl`。

渠道可覆盖这些字段，未填的沿用公共值。下面的片段可合并到 `channels`。渠道展示名仅用于交接，构建和上传继续读取 `h5port.json`。

```json
{
  "taptap": {
    "title": "渠道展示名",
    "assets": {
      "icon": "assets/tap-icon.png",
      "screenshots": ["assets/开始.png", "assets/通关.png"]
    },
    "qualification": "pending",
    "rights": "pending",
    "privacy": "pending",
    "reviewedVersion": ""
  }
}
```

请负责人逐渠道核对下列事项。适用范围取决于发行地区、主体类型、业务与平台后台当前提示。

| 字段 | 人工核对内容 |
| --- | --- |
| `qualification` | 主体授权、游戏类别及适用的资质和备案 |
| `rights` | 游戏和宣传素材授权、渠道独家范围 |
| `privacy` | 采集行为、广告、隐私披露、适龄提示 |

默认 `pending` 代表待核对。负责人实际核对后可记录 `reviewed`，确认不适用时可记 `not-applicable`。最后在该渠道的 `reviewedVersion` 填入当前版本，例如 `1.0.0`。换版后需要重新核对。同版本修改素材或代码时也请主动复核。工具无法核实这些记录或平台资格。不要填写证件、账号密码或签名密钥。

## 提供可公开的素材

默认扫描 `listing/`，也可以把公共或渠道的 `assetDir` 改为 `assets` 或这两个目录下的子目录。仅使用与游戏资源分开的素材目录。

| 用途 | 识别示例 |
| --- | --- |
| 方形图标 | `icon.png`、`logo.jpg`、`图标.png` |
| 封面 | `cover.jpg`、`poster.png`、`封面.png` |
| 游戏截图 | `screenshot-01.png`、`shot2.webp`、`截图/开始.png`、`screenshots/1.jpg` |
| 宣传视频 | `video.mp4`、`trailer.mp4`、`预告.mp4` |

同类候选按文件名自然排序，图标、封面和视频只取首个。自动发现时，目录中的渠道子目录按用途优先，例如 `listing/taptap/icon.png` 替换通用图标。可在 `assets` 逐项指定项目相对路径覆盖自动选择，截图用数组。渠道指定独立 `assetDir` 时从该目录重新发现，渠道显式指定的路径优先级最高。`check` 的 `assets[].source` 可查所选原文件。

本地清单要求方形图标、至少一张与项目方向相符的游戏截图，并标出重复截图。这是 Lightfold 的交接约定，具体尺寸、数量、语言和审核条件以接收方要求为准。小站新任务还核对竖版 PNG/JPEG 封面和项目的 `channels.douyin.cover`，快游戏核对项目的 `channels.quickgame.icon`。工具不会改写游戏配置。

图片读取 PNG、常见 JPEG、WebP 的结构和编码尺寸，视频读取 MP4 的视频轨尺寸。未完整解码、未检查音画内容或 JPEG 的 EXIF 旋转。请先在设备上检查方向和播放效果，移除定位等私密元数据。单图最多 20 MiB，视频 128 MiB，每渠道素材合计 240 MiB，截图最多 100 张。这些是本地处理上限。隐藏路径、上级目录、链接、常见密钥文件或疑似凭据会被拦截。自动识别有遗漏和误判风险，交接前仍须检查实际文件。

## 读取结果与验收

- `check` 在内存里按当前代码和运营配置逐端构建，缺项时 `ok: false`，退出码为 2。查看 `items[].issues`、`warnings`、`next`。
- `pack` 允许导出草案。`ok: true` 表示已导出并附齐所选游戏包，缺包时仍保留草稿并返回退出码 2，见 `missingPackages`。若 `complete: false`，仍有待办。单端构建失败时该端 `package` 为 `null`，其他端照常导出。安全路径或配置错误可能使整次导出中止。
- 每个渠道的 `status` 为 `draft` 或 `local-checked`。后者只代表本地资料检查通过。账号权限、平台受理、官方审核、真机表现和变现资格仍待另行确认。

默认输出在 `handoff/<项目 ID>-<版本>-<时间戳>/`。也可用 `--out` 指定项目内尚不存在的目录，避开游戏资源、素材和状态目录。总目录有 `manifest.json`。每个渠道目录独立包含资料清单、`NEXT.txt`、选中素材、构建成功的版本 ZIP 和 `SHA256SUMS`。在该渠道目录执行 `shasum -a 256 -c SHA256SUMS` 可检查传输后内容。仅向有权限的接收方交接对应渠道目录。小站和快游戏的 ZIP 是后续转换或构建的输入工程。
