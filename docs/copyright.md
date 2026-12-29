# 从 H5 工程准备软著材料草稿

进入 Lightfold 生成的游戏工程，执行一次即可，无需 Python、浏览器或渠道账号。

~~~sh
lightfold copyright
~~~

会在本机的 `软著草稿` 新目录生成申请表信息、操作手册、分页代码和提取清单。再次生成可以用 `lightfold copyright --out 软著复核版 --json`。请使用项目内、游戏源码目录外的新目录。命令不会打开游戏、提交申请或发送代码。

核对时先看 `代码提取清单.json`。脚本包含内联 JavaScript 和可读取的 JS、TS 源文件，排除已识别的依赖和压缩文件。清单保留原文件摘要、行号和内嵌资源省略记录。每 50 个源码行预排一页，长稿摘取首尾各 30 页。空行、注释和长行换行会影响最终排版。草稿不证明材料已经满足登记要求。

- 先检查有没有未识别的第三方库、密钥、个人信息和无权提交的代码。自动检查仅作提示。
- 项目名和版本来自本地配置。请本人确认拟登记名称、权利人、开发方式、完成时间、发表情况以及素材授权。
- 在实际设备上按操作顺序补齐截图。未开通的广告、未上线的商店和没有证据的功能不要写成已实现。
- 草稿含代码。请放在私有目录，勿提交到仓库、渠道或共享网盘。

分页和 Markdown 组织逻辑移植自 [SoftwareCopyright-Skill 1.1](https://github.com/Fokkyp/SoftwareCopyright-Skill/tree/16e27021623c8cbfc0a54180c1fa90e3dca7e960/software-copyright-materials)，见[该版许可](../lib/vendor/software-copyright-materials.LICENSE)。本命令只做本地准备，未引入自动填报或远程提交。
