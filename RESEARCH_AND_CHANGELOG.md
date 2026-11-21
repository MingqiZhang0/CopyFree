# CopyFree v1.10.0 — DOM 证据完整性与结构化 EPUB 重建

**研究和发布日期：**2026-11-21；**直接升级基线：**用户提供的 CopyFree v1.9.0（v1.7 以来连续迭代）。

## 0. 这次修复的不是一个 CSS 识别条件

v1.9 虽能根据 DOM/CSS 推断标题，却在采集入口就过滤了表格、链接的部分属性、复杂内层样式、CSS 生成文本、图片像素和 Shadow DOM 内的正文。后续 EPUB 生成器不可能恢复采集阶段已丢弃的信息。

v1.10 改为分离且独立验收的两条路径：

```
当前可见阅读区域
   -> 有上限的 DOM/属性/完整计算 CSS/文字矩形/资源证据
   -> contentTree + styles + audit + pageEvidence
   -> 本地会话与 copyfree-session/v4 JSON 备份
   -> 独立的结构/跨页恢复（保留不可证实的判断）
   -> 安全语义 XHTML + EPUB 目录/资源清单 + 导出审计
```

**正确的承诺范围：**“在当前获准访问、选定、实际可见的阅读区域中，尽可能完整地保存可读取的证据，并对可检测到的缺口提示或中止采集”。**错误的承诺范围：**“自动获取整个网页/出版社原书的所有信息、完整恢复原始 EPUB、无条件不漏字”。前者已有测试依据，后者在技术和证据上都不成立。

## 1. 浏览器能够提供的信息与采集策略

| 信息层 | v1.10 当前处理 | 可信边界 |
|---|---|---|
| DOM | 选定正文子树中的嵌套元素、文本节点、属性、DOM 顺序、路径、部分祖先摘要 | 不等于全站 DOM 或出版社源结构；不读取隐藏表单内容 |
| CSS | 遍历 `getComputedStyle()` 枚举出的**每个属性**；缓存、按内容去重为 `styles`，树节点引用 `styleId` | 是浏览器解析样式，不是原始层叠样式表；每页样式集合有上限 |
| 排版 | 元素 `getClientRects()`、文本 Range 可见范围、相对视口位置；字体/字重/颜色/行高/间距/方向等摘要 | 多行、透明遮挡、复杂 transform 并不能全部完美还原 |
| 伪元素 | 对可判定的纯 CSS 字符串，读取 `::before`、`::after` 并保存生成文本与来源，记录其计算样式 | CSS `counter()`、`attr()`、URL 与复合表达式可能无法确定；留审计事件 |
| Shadow DOM | 递归采集 **open** Shadow 根与分配的 slot 节点 | **closed** Shadow 根不能可靠读取，生成审计提示 |
| 文档语义 | 标题、自然段、列表、引用、表格、注音、上下标、代码/预格式内容、图片/题注、超链接 | DOM 标签和 CSS 不总能证明原始文档语义 |
| 图片 | 浏览器已加载且 origin-clean 的图片/Canvas，转换为 PNG 资源并关联节点 | 跨源污染、未加载、SVG、CSS 背景等不能保证嵌入；大图可限幅，有明确提示 |
| 页面来源 | 标识、页码（若有）、frameId、选中阅读区域、可见正文哈希、采集时间 | 无原始页码时无法自动证明页间没有遗漏 |

采集器不会访问隐藏书页、主动翻页、抓取远程 URL 或尝试绕过网站访问/DRM。扩展保留 `activeTab`、`scripting`、`clipboardWrite`、`storage` 权限，无背景采集服务。

## 2. 统一的结构证据模型

`capture-structure.js` 为每个正文块输出：

- `text` / `rawText`：实际捕获的可见文本（表格采用有意义的制表符/换行线性表示）；
- `contentTree`：嵌套的 element/text/generated 节点，顺序与属性分开保留；
- `contentTree.*.styleId`：引用全页去重后的计算 CSS 字典，而非只保留 20 项字段；
- `contentTree.*.visual`、`rects`：便于后续结构分析的特征及浏览器几何；
- `source`：元素路径、属性、显式段落/章节标识（若存在）、祖先链摘要；
- `classification`：显式 DOM 标记还是依据排版推断的标题，及判断信号；
- `audit.events`：资源、伪元素、采集上限、无法读取、可能丢失信息等；
- `pageEvidence`：当前阅读页/显式页号、帧信息、视口与内容指纹。

**刻意保留两种不同表达：**一份便于 EPUB 转换的“语义结构块”，一份保留来源差异的 `contentTree + styles`。导出时不会把未经筛选的任意 HTML 或 CSS 注入电子书；不会因为 EPUB 不能表达某项证据就删除 JSON 中的原始证据。

## 3. 无损压缩与有界资源

将所有枚举出的计算 CSS 字符串每个块都直接写入本地会导致不可用的膨胀。v1.10 通过两个层次降低数据量：

1. 按样式内容去重，节点只引用 `styleId`；
2. 使用本机 `CompressionStream('gzip')` 及 base64 编码，无损压缩整页 `styles`，仅在实际更省空间时采用；不支持则保留原数组。导入时先解压核验有效性，再允许覆盖现有记录。

在合成 Chromium 样本中：35 套不同计算样式共含 **14,350 项 CSS 属性键值**；DOM→JSON→EPUB 贯通测试通过；另有 **14,000 项 CSS** gzip/备份/恢复逐项一致性测试通过。**这不是实际豆瓣页面上测得的属性数。**

资源上限由代码强制设定（具体见 README）：3,500 元素、360 样式、160,000 字符扫描、约 2.8 MB 原始结构 JSON / 页、最多 6 张 PNG / 页、1.2 MB 图像资源、约 7 MiB 本地会话安全容量。关键限制超出时取消采集并报错，而不是悄悄丢掉可见正文；部分不支持的图像会保存 ALT 和审计事件，但不虚称图像已导出。

## 4. DOM → EPUB 安全语义映射

`epub.js` 从已经保存、经过跨页修订的 `contentTree` 构建 **安全子集** XHTML：

- 标题 `h1–h6`、文章/节层级与目录，普通段落与换行、引用与列表；
- 表格、表头/单元格/标题、部分 `colspan` / `rowspan`，注音 `ruby/rt`，上下标、强调、高亮与相对字号；
- 已加载且允许读取的图片 PNG、题注和 EPUB OPF 资源清单；
- 安全 `http(s)` / `mailto` 链接与当前章节的可解析内部锚点；对 `javascript:`、有问题的 ID/URL 等明确剔除，并在导出报告中记录；
- 不自动删除重复句/重复页，保持人工修正的章节、标题、跨页选择。

`renderStructuredBlock()` 在树文本与记录文本不一致时**拒绝**用该树生成标记，回退到转义后的文本，并记录 `structure-text-mismatch`，避免无证据地把字符映射到错误 DOM 结构。

保留的全部 CSS 字典并不直接粘贴到 EPUB。许多浏览器样式反映当时的视觉布局或动态 UI，无法形成可移植的阅读器语义；EPUB 只使用经过白名单验证的必要格式（如相对字号、加粗、文字颜色、有限背景色）。

## 5. 为什么这仍不是“完整无损还原原书”

- **原始文档不可观测性：**网页已经分页、变形、虚拟化或省略的原始标签/段落 ID，仅看当前 DOM 可能不可能还原；
- **可见范围：**隐藏元素、没有打开的页、滚动区外内容不会主动读取；网页阴影遮挡和文字裁切算法有边缘局限；
- **封闭结构：**closed Shadow DOM、无法注入的 iframe、跨域/污染的图片、纯 Canvas 绘制字符、CSS 计数器等没有通用可靠恢复；
- **EPUB 表达差异：**CSS 过渡/动画、脚本、复杂 CSS 选择器、动态行为不适宜直接迁移进 EPUB，部分视觉差异会留存；
- **原文完整性：**即使单页所有已选可见 DOM 字符被覆盖，也不等于证明页与页之间没有跳页或没有原文遗漏。

显式页面号重复/跳跃会提示；缺失原始页码时只能做弱检测。对边界衔接不够确定的情况保留人工确认。不要用“ZIP 校验成功”“没有重复段落”“一个实验页面通过”替代全文校对。

## 6. 可复现的实际测试

- **7/7 Node 测试组通过：**`css_compression`、`epub`、`popup_flow`、`resilience`、`stitch`、`structure`、`titlepage`；
- **8/8 Python/Chromium 测试组通过：**`browser_dom`、`browser_clipping`、`browser_typography`、`browser_popup`、`browser_deep_structure`、`browser_reader_pagination`、`browser_titlepage_structure`、`epub_integrity`；
- 合成复杂 DOM：35 套 CSS、14,350 个属性值、14 个结构块、1 个可嵌入 PNG、2 个 CSS 伪元素、1 个 open Shadow 根；表格、注音、脚注链接、加粗高亮、引用和列表均在 EPUB 中验证；
- 合成扉页：书名、副标题、作者、译者、出版方、版权文本分别被正确分块；
- 生成 **5 份**测试 EPUB 检查 ZIP CRC、第一项未压缩 `mimetype`、XML/XHTML/OPF 可解析性、manifest/spine 引用、目录目标；
- Chrome 类 Chromium 测试使用 Debian Chromium 144 + Playwright、Node 22.16.0；截图 `tests/v110_popup_preview.png`。

**未完成：**未运行 W3C 官方 EPUBCheck，未使用真实已登录豆瓣阅读页面测试，未验证微软 Edge 独立浏览器 UI；这些不得写成“通过”。

## 7. 成熟开源设计研究与取舍

- [W3C EPUB 3.3](https://www.w3.org/TR/epub-33/)：EPUB 内容 XHTML、导航和包/阅读顺序等结构，不等同于浏览器 DOM 的全部表观；
- [MDN getComputedStyle](https://developer.mozilla.org/en-US/docs/Web/API/Window/getComputedStyle)：可读取浏览器解析后的 CSS；本版在限定范围迭代所有枚举属性；
- [MDN Range.getClientRects](https://developer.mozilla.org/en-US/docs/Web/API/Range/getClientRects)：文字范围几何与可见性；
- [MDN ShadowRoot.mode](https://developer.mozilla.org/en-US/docs/Web/API/ShadowRoot/mode)：open/closed 访问边界；
- [WebToEpub](https://github.com/dteviot/WebToEpub)：网站解析器、章节汇总和 EPUB 组装分离；
- [Mozilla Readability](https://github.com/mozilla/readability)：主内容识别；但通用阅读模式抽取不应成为丢弃小说原文的默认依据；
- [Defuddle](https://github.com/kepano/defuddle)：保留提取决策、元素属性、来源信息的理念；
- [Pandoc](https://pandoc.org/filters.html)：输入解析→结构化中间模型→输出 Writer；
- [W3C EPUBCheck](https://github.com/w3c/epubcheck)：正式规范校验，与本版 ZIP/XML 静态检查严格区分。

本项目**没有直接拷贝上述项目的源码，也没有宣称实现它们的所有功能**。

## 8. 后续实机验收条件

要进一步确认豆瓣阅读的真实完整性，应由用户在已获准访问的实际阅读页面运行扩展，导出 **JSON 备份 + 审计报告 + EPUB**，逐页比对 DOM/视觉内容与导出 XHTML，重点验证分页时 `<p>` 是否被拆成不同元素、CSS 伪元素、表格/图片、字号设置与页面切换，以及章节边界。真实测试与官方 EPUBCheck 验收通过前，不应宣称原书已完整准确恢复。
