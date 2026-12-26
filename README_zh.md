# 事间

[English](README.md) · 简体中文

事间是一个本地优先的个人工作台。用它随手记下待办，在月历里回顾做完的事，给喝水和走动留一点时间，也能在电脑和手机之间互传文件。

[下载 Windows x64 安装版](https://github.com/itcwc/shijian-workbench/releases/latest) · [打开网页版](https://itcwc.github.io/shijian-workbench/app/?lang=zh-CN) · [Open web app](https://itcwc.github.io/shijian-workbench/app/?lang=en) · [中文产品介绍](https://itcwc.github.io/shijian-workbench/zh/) · [English website](https://itcwc.github.io/shijian-workbench/)

## 电脑与手机互传文件

在电脑上安装 **Windows x64 桌面版**，或[在本地运行事间](#本地运行)。官网网页版可直接使用下方的工作台功能。文件互传需要电脑上的本地服务。

1. 将电脑和手机连接到同一个可信的 Wi-Fi 网络。
2. 在电脑上打开「工作台 → 文件互传 → 开启互传」。
3. 用手机扫描二维码，在浏览器中打开链接。手机无需安装应用。
4. 每批最多 **500 个文件，合计不超过 512 MiB**。从 v0.2.0 起，手机发来的文件直接存入电脑「下载 → Shijian → 日期」下的独立批次目录。点击「打开接收文件夹」或记录旁的文件夹图标即可查看原件。
5. 电脑发往手机的文件按日期和时间打包为 ZIP，请在手机上及时下载。结束互传或闲置 30 分钟后，临时链接和共享 ZIP 失效。

电脑保留接收的文件和传输记录。每条记录显示文件名、大小、收发方向和传输时间，点击「刷新状态」可检查文件是否被修改、删除或移走。发件状态只代表本次共享副本。手机不能浏览电脑上的接收文件夹和历史记录。

文件通过局域网传输，不经过云端。**HTTP 传输未加密**，同一网络中持有临时链接的人都可以收发文件，请妥善保管链接和二维码。

## 工作台功能

- **任务管理**　按关键词、颜色和完成状态查找任务，支持置顶与拖动排序。
- **快捷记录**　可拖动的悬浮按钮，靠近窗口边缘时可吸附。
- **月历复盘**　按日期和彩点查看已完成的任务，支持按颜色筛选和悬停预览。
- **健康提醒**　分别设置喝水和走动的时间范围与间隔。使用桌面通知时，请允许通知并保持应用打开。
- **主题与备份**　支持浅色、暗色主题，可将任务和主题偏好导出为 JSON 文件并导入恢复。

无需登录即可使用。网页版与桌面版各自保存数据。迁移时，在「系统设置 → 基础设置 → 数据备份」中导出 JSON 文件，再到另一端导入。导入会替换目标端的现有任务，提醒需重新设置。换设备、换访问地址或清理浏览器数据前，请先导出备份。

从官网打开工作台时沿用当前页面的语言。直接打开工作台时优先使用上次选择的语言，首次访问默认使用英文。右上角或「系统设置 → 基础设置 → 语言设置」可以随时切换中英文，已有任务内容保持原文。

## 本地运行

使用 Node.js 24 和 npm。在项目根目录执行以下命令，构建工作台并启动本地互传服务。

```sh
npm ci
npm run local
```

在电脑浏览器中打开 [http://127.0.0.1:5190](http://127.0.0.1:5190)。互传期间请保持服务运行。

### Windows 桌面版

安装根目录依赖后，再安装桌面端依赖并启动应用。

```sh
npm ci --prefix desktop
npm run desktop
```

运行 `npm run desktop:build` 生成 Windows x64 安装包。

### Web 开发

- `npm run dev` 在 `http://127.0.0.1:5188` 启动工作台开发服务器。
- `npm run dev:site` 在 `http://127.0.0.1:5189` 单独开发宣传页。同时运行工作台时，“打开网页版”会跳转到 5188。
- `npm run typecheck` 检查 Web 工作台类型，`npm test` 运行自动化测试。
- `npm run build:web` 单独构建工作台至 `dist/`，`npm run preview` 预览该产物。
- `npm run build:site` 仅构建宣传页至 `product-site/dist/`，保留其中已有的工作台。
- `npm run build` 构建宣传页及工作台至 `product-site/dist/`，用于完整预览及 GitHub Pages 发布。构建后运行 `npm run preview:site`，在 `http://127.0.0.1:5181` 预览完整站点。

## 目录结构

```text
web/             Vue 工作台源码、入口、Vite 与 TypeScript 配置
site/            宣传页内容、样式、截图及开发配置
desktop/         Windows 桌面客户端、安装包配置与本地互传服务
mobile/          移动客户端预留
packages/brand/  共用的品牌标识样式与图标
scripts/         构建与开发脚本
docs/            设计审计、交付和目录迁移记录
```

[GitHub Pages](.github/workflows/pages.yml) 将宣传页部署在站点根路径，工作台部署在 `/app/`。目录职责与迁移验收见[目录说明](docs/PROJECT_STRUCTURE.md)。

宣传页的颜色、字体、圆角及阴影集中在 `site/tokens.css`，页面样式位于 `site/product.css`。界面调整后，请用不含个人数据的本地预览重新截取 1440 × 1000 的应用界面，再运行 `npm run build:site` 复制资源。详见[截图说明](site/screenshots/README.md)、[设计审计](docs/DESIGN_AUDIT.md)和[宣传页改造与验收记录](docs/VISUAL_UPDATE_REPORT.md)。后两份文档保留了记录时的历史路径。

## 相关项目

- [页间](https://itcwc.github.io/yejian-reader/?lang=zh-CN) · 离线阅读电子书，用自己的 WebDAV 同步阅读进度。[GitHub](https://github.com/itcwc/yejian-reader)
- [Cnotely](https://cnotely.com/zh/) · 摘录网页，整理成笔记和复习卡片，按计划回顾。

## 许可证

[MIT](LICENSE)
