# Lightfold · {version}

[直接看四端首屏](preview/compare.html) · [Preview the four captures](preview/compare.en.html) · [中文说明](README.md) · [English guide](README.en.md) · [许可 / Usage](NOTICE.md)

## 先接入自己的游戏

① 在当前文件所在目录打开终端。使用 Node.js 24（最低 22.13）和 npm。macOS 先运行 `shasum -a 256 -c SHA256SUMS.txt`，显示 OK 后执行这一行。无需 GitHub 账号，首次安装要下载依赖。[其他系统和排错](docs/install.md)

~~~sh
npm install -g ./lightfold-{version}.tgz --ignore-scripts
~~~

② 到游戏包所在目录，把路径换成自己的独立 HTML、ZIP 或网页发布目录。可信游戏装好桌面 Chrome 后加 `--verify`，省略它只打包。

~~~sh
lightfold init "./game.zip" --verify
~~~

③ 打开终端打印的 `compare.html` 查看四端首屏。原游戏不动，结果保存在新目录。不上传。想先试样例可执行 `lightfold init --example --verify`。已有工程用 `lightfold check --root "./game-port" --verify`。

## Check your own game

① In the folder with this file, use Node.js 24 (minimum 22.13) and npm. On macOS run `shasum -a 256 -c SHA256SUMS.txt` and look for OK, then install in one line. [Other systems and help](docs/install.md). Dependencies download on first install. No GitHub account needed.

~~~sh
npm install -g ./lightfold-{version}.tgz --ignore-scripts
~~~

② Open a terminal next to your game. Substitute the name of your standalone HTML, ZIP or web build directory. Only use `--verify` with a trusted game and desktop Chrome. Omit that flag for static packaging.

~~~sh
lightfold init "./game.zip" --verify --en
~~~

③ Open the printed `compare.en.html` path. Lightfold creates a separate local project. No upload takes place. Try `lightfold init --example --verify --en` for a sample, or `lightfold check --root "./game-port" --verify --en` to recheck an existing project.

[免全局安装与排错 / Run without a global install or troubleshoot](docs/install.md) · [旧版升级 / Upgrade](docs/install.md#upgrade) · [只分享检查过的摘要 / Share only reviewed feedback](docs/feedback.md)
