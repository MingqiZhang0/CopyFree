# 跨页自然段重建研究

## 可验证的根因与真实书籍的证据状态

2026-11-22，本地干净的 main 和远端 main 都指向基线
`32c8645c25fd314a988d74d6bab1da87fc6b6d77`。需求附件给出 EPUB 的文件大小、哈希和
`OEBPS/chapter-001.xhtml` 的结构摘要。未取得可核对的目标 EPUB 字节或匹配的完整 JSON v4。
下面的序号引用附件所述输出；不可据此推断物理页码和原始段落节点。

| 附件案例 | XHTML 段号 | 原始页 / DOM | 判定 | 自动合并 |
| --- | --- | --- | --- | --- |
| A | 2 / 3 | 未知 | 建议复核 | 未验证 |
| B | 5 / 6 | 未知 | 建议复核 | 未验证 |
| C | 9 / 10 | 未知 | 建议复核 | 未验证 |
| D | 24 / 25 | 未知 | 建议复核 | 未验证 |

四处都需要核对前后采集记录的邻接性、各自可见范围、原始节点链和人工确定的原段边界。
即使两段文字能拼成一个词，也可以构造一个可见页面相同而原始边界不同的文档。没有额外
来源标识的虚拟化阅读器会使两种源文档映射到同一个观测，任何只使用该观测的算法都无法
保证区分两者。当前无法确定四处属于 CSS 分栏、JS 创建片段、节点重建、虚拟化、
采集范围不足、离线结构变化、分页清理后的拒绝，还是实际分段。

已经证明一个独立机制。受控页面的单个原始 p 有多个文本叶，只有跨页的叶被裁成两段。
`observedRange` 在比较两个活节点之前就会拒绝任一侧有多条 witness 的块。
孤立的 ID、裁切和几何不能补上证明，因而导出保留两个 p。清除已证实的页码只改变
两个候选块的选择。基线允许经范围证明的拼接通过清理后的门槛，本轮沿用该门槛。

## 观测路径与决策模型

`capture-structure.js` 为当前页保存 DOM、computed CSS、Range 几何和可见 UTF-16
半开区间。WeakMap 的随机 liveNode 识别当前文档生命周期内的 Text 节点。
`session-store.js`、`session-backup.js` 和 `evidence-codec.js` 保存观测并可无损复原
CSS 字典。原始行的 value 可以比允许输出的范围长。输出取区间内的可见切片。

`CopyFreeRebuild.analyze` 按源树重建块、contentTree、祖先和按输出顺序排列的 witness。
`prepare` 对照保存的块序列与文本，遇到无法重建的拓扑时记录原因并使用现有派生块。
`blocksOf` 标准化块，`merge` 执行输出排除并挑选相邻记录的边缘块。
`decideSeam` 先应用人工覆盖，再检查块类型、章节和段落标识冲突、活节点与范围；
其余分支保留传统的 ID、裁切、文字重叠审计行为。popup 的 TXT 和 EPUB 从重建拼接
结果派生。EPUB 渲染段落及其行内子树，审计导出保存 seam 和输出 witness。

对每个叶记录 r，定义 V(r) = value.slice(start,end)，start 和 end 是 UTF-16
code unit。按 witness 顺序验证所有 V 的拼接严格等于块文本。多叶路径还要求其
逐一对应 p 下的文本叶，允许简单强调和行内 span，遇到生成内容、多区间、链接、
Ruby 或具有独立锚点的行内结构时交还原有判定。扩展只处理同一 URL、兼容段落
和章节标识、相同 liveNode 和原始 nodeValue、右首 start 等于左末 end 的接缝。
两侧证据内部的活节点键必须唯一，接缝节点是两侧唯一共享的键。右段根锚点保护
能够保留其原有目标。既有单叶重叠路径仍单独记录保留和省略的原始范围。

```text
for adjacent recorded pages A, B:
  pick tail/head after audited output exclusions
  honor the user's seam choice
  check structure and explicit scope conflicts
  test existing single-leaf range proof
  otherwise validate ordered witnesses against both paragraph trees
  if last(A) and first(B) share an observed node and touch:
    concatenate the visible children and text, emit both source intervals
  otherwise follow existing separation and review rules
```

JOIN 表示派生段落连接。SEPARATE 表示保留段界，REVIEW 对应带不确定性的保留决定。
历史记录中仍可能有原有的 uncertain JOIN。它们单列为兼容分支，不构成本轮新增的证明。
多叶分支的审计 source 为 `same-live-node-inline-edge`，continuity 为左右局部节点索引、
UTF-16 区间，页面索引可由 seam.page 与其前一页定位。模式、用户覆盖、缺证与冲突原因
沿用既有字段。多叶拼接的新增删除量固定为零。没有备份迁移或采集字段变更。

## 分页实验与证据等级

| 类型 | 受控观测 | 可以推断的关系 |
| --- | --- | --- |
| CSS Fragmentation / Multi-column | 一个 p 和一个 Text 节点形成两列，各记录一列；Chromium Range 矩形验证列坐标 | 当前活节点和相接范围足够。列坐标用于判定可见性 |
| 裁切及重排 | 同一 p 内的 strong 和相邻文本同时参与输出；调整字号、滚动到下一屏 | 末叶和首叶能建立连续证明；基线漏掉含 strong 的一侧 |
| JS 拆分 / DOM 重建 | 不同插入的 p 暴露相同段落 ID 和数值相接的 offset | 活节点不同。数字的坐标系仍需外部验证 |
| 仅局部虚拟化 | 销毁旧节点，只保留当前文本；正反夹具可具有相同观测 | 需要人工核对或获得独立的原始段落坐标 |

CSS 的 fragmentainer 可以切分同一逻辑内容。break-before / after / inside、
widows、orphans 可以改变版面布局。矩形、方向及视觉次序随布局变化，阅读输出仍按
可见源文字顺序。实际阅读器的 .page.curr-page、.paragraph、dfn[splited]、span.word、
data-offset 和 data-length 必须实际验证其作用域；范围可能按段落、页、词、渲染容器
或不同字符单位计数。实测验收应手动改变两种分页宽度和字号，再重新加载、重启，
核对同一来源片段，以及不同段落的反例和跳页。夹具提供受控坐标契约，没有替真实
阅读器完成这种验收。

证据从高到低为：可复算的可见源范围；经验证的跨 DOM 内容坐标及版本作用域；
样式、缩进、路径、裁切、页序等结构线索；语言线索。后两级适合复核提示。中文
无空格、词中间截断、介词和连词、定语、句号、引号、括号、破折号、书名号、
对话和诗歌会给出不一致的断点信号。词中出现句号与自然段边界并无一一对应。
Unicode 范围使用原始 code unit；代理对、组合符、NBSP 和零宽符的夹具以精确字
符串对照。现有 CRLF 到 LF 的输出约定仍适用；新证明遇到与见证切片不同的块会弃权。

## 算法比较与来源

| 方法 | 输入与成本 | 可用结论 |
| --- | --- | --- |
| LCS / Myers | 两段字符串，朴素 LCS O(nm)，Myers O((n+m)D) | 发现重复序列和编辑路径，重复句可能产生多个最优对齐；中文可逐字比对 |
| 滚动哈希、前后缀匹配 | 有界窗口，通常线性；哈希候选仍需字面确认 | 便宜的候选定位；重现的句子也会命中。基线的边界重叠只是审计线索 |
| 局部序列对齐 | 两个序列和计分，典型动态规划 O(nm) | 可容纳差异并定位相似区，无法许可省略；中文分词会引入额外歧义 |
| 结构匹配 / 树编辑距离 | 保存的两棵树；简单路径匹配低成本，全局树编辑明显更贵 | 同形布局和复用 ID 会多对一；只有源身份稳定的路径才能作为证据 |
| 带约束的范围拼接 | 已观测范围、已验证节点或受信坐标 | 可以证明局部相接；只有共同坐标范围的交集可授权省略 |

这些对齐方法可只使用局部字符串运行。要证明其在一个来源中的唯一性，需要更完整的
来源坐标或独立证据。新分支对参与块的可见字符串和见证数量线性扫描，并只索引有效的
活节点。既有采集与导入预算约束输入。

- [CSS Break Level 3，2018-12-04，§2–4](https://www.w3.org/TR/2018/CR-css-break-3-20181204/) 定义 fragmented flow 和 breaks。
- [CSSOM View，2025-09-16，Range 扩展](https://www.w3.org/TR/2025/WD-cssom-view-1-20250916/#extensions-to-the-range-interface) 定义文本 Range 的布局矩形。
- [EPUB CFI 1.1，2017-01-05，§3](https://idpf.org/epub/linking/cfi/) 在已定位的 EPUB 文档里使用结构步进、UTF-16 字符偏移和断言。
- [EPUB.js v0.3.93，src/epubcfi.js](https://github.com/futurepress/epub.js/blob/v0.3.93/src/epubcfi.js) 的 fromRange 和 toRange 在已打开的出版物文档中生成和解析位置；该项目使用 BSD-2-Clause。
- [Readium2 Locator Architecture](https://readium.org/technical/r2-locator-architecture/) 在资源 href 下组合位置、进度和文字上下文。进度可以辅助恢复阅读位置，无法单独确认段落。
- [Web Annotation Data Model，2017-02-23，§4.2.4–5](https://www.w3.org/TR/annotation-model/) 的 TextQuoteSelector 用 exact、prefix、suffix 消歧，TextPositionSelector 的字符单位须按其规范解释。
- [Mozilla Readability 0.6.0，Readability.js](https://github.com/mozilla/readability/blob/0.6.0/Readability.js) 的 _grabArticle 按文本长度、标点、链接密度与结构为候选容器评分；目标是单份输入文档的文章选择。Apache-2.0。
- [Myers，Algorithmica 1，1986](https://www.janelia.org/publication/ond-difference-algorithm-and-its-variations) 推导 LCS 与最短编辑脚本的编辑图关系。

## 定量实验

运行 `node --expose-gc scripts/benchmark-cross-page.cjs`。脚本从 Git 对象读取实际基线，
两版均跑同一组 17 个合成接缝，包括 8 个同段、9 个应保留段界的例子。
Ground truth 源自夹具的段落构造，包含一对可见观测相同而源标签相反的例子。
TP/FN 包含人工覆盖样本，单看自动路径时从 TP 和正例总数各减 1。TN 包含保留原样的
REVIEW，故 REVIEW 是与 TN/FN 可重叠的弃权量。没有独立训练集或统计校准。

| 模型 | TP | FP | FN | TN | REVIEW | Precision | Recall | False join rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 基线 | 3 | 0 | 5 | 9 | 10 | 100% | 37.5% | 0% |
| 来源范围 + 按行内叶验证 | 6 | 0 | 2 | 9 | 7 | 100% | 75.0% | 0% |
| 再信任匹配 ID | 8 | 4 | 0 | 5 | 1 | 66.7% | 100% | 44.4% |
| ID + 边缘几何 | 8 | 3 | 0 | 6 | 2 | 72.7% | 100% | 33.3% |
| ID + 几何 + 页尾标点 | 8 | 2 | 0 | 7 | 3 | 80% | 100% | 22.2% |
| 来源范围 + 夹具独立坐标 | 7 | 0 | 1 | 9 | 6 | 100% | 87.5% | 0% |

基线漏掉左、右和双侧的多叶案例，以及已知坐标的重建和无坐标的虚拟化。
当前生产版仍保留重建和虚拟化两个接缝供复核。仅信任 ID 会错连冒号后新段、
重复文字、缺页和同观测反例。几何排除了冒号反例，标点排除了该重复文字反例，
仍错连缺页及同观测反例。独立坐标原型只接通夹具明确给出段落坐标的一个案例，
该坐标来自夹具契约。没有可用于生产的同等来源证据。

所有模型对该批数据的正文 UTF-16 单元损失、额外重复、错误省略均为 0；
重叠案例验证省略长度及完整输出，节点回归另核对正确保留和省略的范围。
所测基线和生产分别约 0.014 和 0.010 ms/接缝，单次非隔离净堆增量约
1.15 和 2.10 MB（各 3,400 次运行）。JIT、GC 和执行顺序会影响数值，不能推出
生产加速或峰值内存结论。小型定向夹具不支持真实读者的准确率外推。

## 复现与下一份真实证据

`node tests/stitch.test.cjs` 验证多叶证明、冲突、锚点、手动段界和页码过滤。
`python tests/browser_cross_page_stitch.py` 采集局部页面，经 v4 导出及重新导入，
离线重建并生成测试 EPUB。它检查原始证据一致、字符覆盖和顺序、单 p 及 strong。
`npm run test:full` 执行既有回归。设置 `COPYFREE_EPUBCHECK_JAR` 指向官方 5.4.0 JAR，
可校验所有本次生成的 EPUB。可选 `COPYFREE_READER_BUNDLES` 指向仓库测试指定版本
的原始 npm 包，运行 EPUB.js 渲染夹具。

下一步证据是匹配的完整 v4 备份和 EPUB，由用户在本地核对哈希，或提供每个候选相邻
记录的脱敏节选。节选需要会话页序、稳定的章节/段落标签、原始树和 witness 引用、
每个相接范围，及手工核验的同段/异段标签；同一来源 ID 和相同文字应一致替换成
假名或等 UTF-16 长度的合成文本。若希望验证真实 reader 的跨 DOM 坐标，还需要重排、
重新加载及重启后的同片段对照。研究不要求把正文、URL 或诊断上传到仓库。

## 真实豆瓣阅读跨 DOM 来源认证

本地与远程基线均为 `d9e17a864f229be815f145d2ebe3aa141135e568`。以真实九页 v4 备份通过正式导入、CSS 解包、离线重建、拼接和 EPUB 导出复现。旧版漏接五处。两侧 `liveNode` 不同，通用 `paragraphId` 为空，部分派生块缺少 witness。以下偏移使用段落内 UTF-16 坐标。

| 采集页 | 段落 PID | 左结束 / 右起点 |
| --- | --- | ---: |
| 2 → 3 | 1578899627 | 236 |
| 3 → 4 | 1578899629 | 551 |
| 4 → 5 | 1578899632 | 303 |
| 6 → 7 | 1578899649 | 66 |
| 7 → 8 | 1578899654 | 448 |

认证要求同一 HTTPS 阅读器 URL、ebook ID、阅读器当前页标记和唯一的原始当前页根节点。物理分页连续且在会话中无重复，证据取自清理后的相邻正文边缘。`source.attrs` 与派生树及原始观察节点的属性须一致，段落须在当前页正文容器内，并具有唯一 PID 和已验证的 `dfn[splited]` 装包结构。段落元素的 `data-offset` 属于布局。只有 `span.word` 的 `data-offset` 和 `data-length` 用于字符坐标。

从原始叶节点的可见范围恢复词元，再逐一和派生树的属性与文本比对。每个词元长度须等于 JavaScript 字符串长度，内部区间与跨页边界须精确相接，拼接词元须等于块文本。空观察和完全不可见的占位节点不补入字符。章标冲突、不同 PID、重录、跳页、倒序、歧义、复杂标记、重叠和缺口均会保留段界。接缝审计记录分页、来源匹配、区间、拒绝原因和状态。人工决定和已有同节点证明仍优先。标点不参与新规则；分号接缝通过了真实验证。

真实样本自动接合 5、误接 0、漏接 0、REVIEW 1。5→6 页的不同 PID 获得分段结论。8→9 页左侧内部偏移有缺口，待复核。正文从 32 段变为 27 段，拼合后的字符序列逐一精确一致，两者均为 6,136 个 UTF-16 代码单元，省略范围为空。TXT 正文与 EPUB 段落一致，v4 往返和原始备份 SHA-256 保持一致。原有离线重建 fallback 保留于第 1、2、4、6、8 页；偏移认证独立核验原始观察。真实导出通过 EPUBCheck 5.4.0，错误 0、警告 0。

用 `python scripts/validate_douban_sample.py <私有备份> <基线EPUB> private-validation/result.epub` 复跑。脚本输出数值和接缝证据，真实文件和衍生文件留在 Git 忽略范围。浏览器反例使用脱敏合成 DOM。真实验证使用已保存的九页记录。窗口重排、调字号、刷新及其他阅读器版本的坐标稳定性仍需独立采样验证。复杂标记和缺少共同来源证据的段落应人工复核。

## 跨页布局包装的 EPUB 输出

单页段落通常有一个 `dfn[splited]`，跨页接合把各页的包装追加为同一派生段落的子节点。`epub.js` 的 `paragraphWrapper()` 原先要求唯一子节点，使合并段落中的布局包装被序列化为定义术语。

豆瓣阅读来源下，只有段落的每个子节点都通过布局包装判定，序列化器才展开它们。每个包装须有 `splited`，包含至少两个带数字偏移和长度的 `span.word` 文本片段，并通过属性保护。带语义属性的包装及混合正文、链接或术语的段落保留其结构。通用包装识别仍要求唯一子节点。转换只发生在 XHTML 输出，采集树、备份和跨页来源证明保持原样。

需要保留样式时，序列化器使用中性的 `span`。真实样本的两处 `pre-wrap` 来自旧样式映射，原布局节点记录的是 `pre-line`。输出保留观察到的 `pre-line`，避免在这两处改变空格折叠规则。

九页备份经生产导入、重建、接合和导出后，五处偏移接合全部保留。与提供的 EPUB 逐段比较，27 段和 6,136 个 UTF-16 代码单元完全相同，布局 `dfn` 从 10 个降至 0 个。回归入口为 `node tests/epub.test.cjs` 与 `python tests/browser_cross_page_stitch.py`。
