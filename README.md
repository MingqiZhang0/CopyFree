# CopyFree

CopyFree 是 Chrome 和 Microsoft Edge 的本地 Manifest V3 扩展。它由用户手动记录当前可见、允许访问的阅读内容，并生成 TXT 或 EPUB。当前源码的 Manifest 版本为 **1.11.0 RC1**（Manifest 版本 `1.11.0.1`）。这是限定范围的解压安装候选版。Windows Chrome 和 Edge 已通过 Standard Ebooks 逐屏流程，其他站点的实测范围见[测试矩阵](docs/TEST_MATRIX.md)。

## 安装与使用

1. 从 [CopyFree 仓库](https://github.com/MingqiZhang0/CopyFree) 获取源码并解压到固定目录。
2. 打开 Chrome 的 `chrome://extensions` 或 Edge 的 `edge://extensions`，启用开发者模式，选择「加载已解压的扩展程序」，指定包含 `manifest.json` 的目录。
3. 打开允许访问的阅读页。在扩展菜单打开 CopyFree，点击「+ 记录当前页」。自行翻页或滚动，再逐页记录。
4. 使用「复制全部」「导出 TXT」或「导出 EPUB」。检查输出，特别是跨页接缝、标题和引文。导出提示使用已保存结构的页面仍可从其已记录的内容导出。

如果某屏无法安全记录，弹窗会给出具体原因和简短的 `CF-…` 代码。本次不会追加页面，已有记录仍可导出。反馈问题时可只提供此代码和可公开分享的复现条件。

## 备份、升级与回滚

- 展开弹窗中的「记录备份与恢复」，导出 JSON。TXT 和 EPUB 是阅读输出，恢复原始观测需要 JSON。
- 升级前，从每个需要保留的会话导出 JSON 并确认文件可用。保留旧版目录的副本，再在原安装目录替换扩展文件，并在扩展管理页重新加载。先核对页数，再试导出。
- 如需回滚，将备份的旧版扩展文件放回原安装目录后重新加载。卸载、换目录、换浏览器或换配置可能让当前 IndexedDB 会话不可见。如需迁移，打开对应阅读页面并从 JSON 恢复。恢复前确认当前会话的备份已保存。
- JSON 可能含正文、页面地址、属性、图片、人工修正和排版证据。请与个人文档同等保管。

## 支持范围

源页和原始观测保存在扩展的本地数据库。离线重建和导出读取证据，不编辑已保存的原始记录。当前只采集顶层文档的受限可见区域。跨域 frame、闭合 Shadow DOM、不可读像素和复杂 CSS 计数器存在边界。单个记录会话最多 300 页，超限会阻止追加。不同章节地址可能属于不同会话。

公开站点的检查按站点、浏览器版本及具体用例记录。登录后阅读器兼容尚待验收。请仅记录有权读取和保存的内容。

## 开发验证

```sh
python -m pip install -r requirements-dev.txt
python -m playwright install chromium
npm run test:full
```

GitHub 浏览器 CI 校验并运行官方 EPUBCheck 5.4.0，同时执行独立的 ZIP/XML 检查。详细说明见[架构](docs/ARCHITECTURE.md)、[测试矩阵](docs/TEST_MATRIX.md)和[路线图](docs/ROADMAP.md)。
