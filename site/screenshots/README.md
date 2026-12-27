# 工作台截图

中英文官网分别使用对应语言的实际 Web 工作台截图。使用单独的浏览器配置和内置示例任务，无需读取个人数据。

| 页面 | 简体中文 | English |
| --- | --- | --- |
| 任务 | `tasks-desktop.jpg` | `tasks-desktop-en.jpg` |
| 月历复盘 | `review-desktop.jpg` | `review-desktop-en.jpg` |
| 日常提醒 | `reminders-desktop.jpg` | `reminders-desktop-en.jpg` |
| 文件互传 · 电脑 | `transfer-desktop.jpg` | `transfer-desktop-en.jpg` |
| 文件互传 · 手机 | `transfer-phone.jpg` | `transfer-phone-en.jpg` |

更新前三组截图时运行 `npm run build` 和 `npm run preview:site`，分别打开 `/app/?lang=zh-CN` 和 `/app/?lang=en`。用浅色主题、1440 × 1000 的视口截图。复盘页打开「显示示例」，日期由应用生成。关闭弹层，移开鼠标，确保没有悬停提示。

## 文件互传示例

运行 `npm run build:web`，用隔离的浏览器配置在 `http://127.0.0.1` 下加载 `dist`，在测试环境中模拟 `/api/transfer/` 接口。两端使用相同的示例文件和时间。不要截取真实的配对链接、局域网地址、用户名或文件记录。

1. 电脑端用 1440 × 1000 的视口打开 `/?view=transfer&lang=zh-CN`，将 `status` 的 `host` 设为 `true`。点击「开启互传」时让 `session` 返回 `{"origins":["http://shijian.example"],"token":"demo"}`，生成仅供展示的二维码。
2. 在 `files` 中设为已配对，展示一个 2.2 MiB 的 ZIP。在 `history` 中使用演示目录 `C:\Users\Demo\Downloads\Shijian`，展示已接收的「湖畔日落.jpg」和可下载的「周末骑行路线.pdf」。
3. 手机端使用 390 × 844 的视口和 2 倍像素密度，打开同一页面并在地址末尾加上 `#join=` 和 43 个占位字母。选择示例照片，模拟上传成功的 201 回执。提示消失后，确认「来自电脑」和「已保存到电脑」同时可见，保存为 780 × 1688 的 JPEG。
4. 换成 `lang=en`，使用 `Sunset by the lake.jpg` 和 `Weekend bike route.pdf` 重复以上步骤。

完成后运行 `npm run build:site` 同步到预览目录。
