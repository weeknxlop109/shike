# 拾课 ShiKe · 证据链课堂笔记（Android 客户端 + 网页版）

> 证据链笔记：课堂停下不用记页码，换设备接着学。
> 产品是「拾课」，格式是「续页」；前者回答"怎么看"，后者回答"怎么带走"。

原生 Android（Kotlin + Jetpack Compose）实现的**可运行**工程，外加一份逻辑同源的网页版（`web/`，见 §0）。
内核算法是纯 Kotlin、可跑 JVM 单元测试；界面 100% 为手机竖屏版式（`minSdk 26`，无平板/桌面布局）。

| 项 | 值 |
| --- | --- |
| 产物 | `shike-android/app/build/outputs/apk/debug/app-debug.apk`（10.44 MB / 9.96 MiB，debug；SHA-256 `EFDC510C0EF405B178EB120E0D98C42E3CAFDDE59FB087CA3503314313DC1122`） |
| 版本 | 0.9.0 (versionCode 9) |
| 编译 | `:app:compileDebugKotlin` ✅ &nbsp;`:app:assembleDebug` ✅ |
| 测试 | `:app:testDebugUnitTest` ✅ **80 passed / 0 failed**（11 个测试类，含启动冒烟与 5 屏出图） |
| 依赖 | AGP 8.9.2 · Gradle 8.13 · Kotlin 2.1.20 · Compose BOM 2025.04.01 · Material 3 |

---

## 0. 网页版（`web/`）：同一套内核，浏览器里直接开

网页版是安卓客户端的一套「同逻辑、独立实现」的网页壳：五屏、手机竖屏版式，用于答辩现场演示与评委自己点开体验。
算法与 `core/` 逐条对齐（`web/js/core.js` ↔ `core/` 的常量与公式），不是另写一套：

```powershell
# 直接双击 web/index.html 即可（file:// 能跑，状态在内存里）
start web/index.html
# 若想按 http 打开（行为一致）：
python -m http.server 8000 --directory web     # 然后访问 http://localhost:8000
```

> **评审回应**：《拾课项目体验评估报告》的 10 条问题已逐条落地（能真做的做真的，做不到的写明原因），
> 每条都配了自检与复跑命令，见 [docs/review-response.md](docs/review-response.md)。
> 这一轮的网页自检从 58 条加到 **115 条**（`node tools/web_check.mjs`），另有识别专项 **23 条**（`node tools/web_check_rec.mjs`）。

> **视觉口径**：网页版和安卓客户端都按 `web/shots` 参考图收敛到同一套手机视觉 —— 暖纸底 `#F7F5EF` + 墨黑字 `#17191C` + 强调蓝 `#2F6BF6`，
> 标题用衬线、正文用无衬线，底部五格标签栏（带角标）和顶部状态信息。设计规则写在 `docs/ui-redesign.md`（色板/字阶/圆角/栅格/五个屏的构图），改界面先看它。
> 安卓端的 Compose 实现位于 `shike-android/app/src/main/java/com/shike/app/ui/`：共享色板、20dp 卡片、16dp 按钮、手机底部导航和 112dp 滚动安全区已经落地；信息结构与网页版保持一致。

| | 安卓版 | 网页版 |
| --- | --- | --- |
| 入口 | `MainActivity` → `ShikeRoot`（5 tab） | `web/index.html` → `web/js/app.js`（5 屏 + 底部标签栏） |
| 内核 | `core/`（Kotlin，74 个单元测试） | `web/js/core.js`（`window.SK`，同一组常量与公式） |
| 存档 | DataStore + 导出 JSON | `localStorage`（待确认/复习盒/待办/偏好/接力标记）+ 导出（Markdown / 接力包 / 链接） |
| 出图 / 自检 | Robolectric 渲染 5 屏 | CDP 真点一遍：`node tools/web_check.mjs`（115 项断言）+ `node tools/web_check_ask.mjs`（问答 17 项）+ `node tools/web_check_rec.mjs`（识别 23 项）/ 出图 `node tools/web_shots.mjs`、`node tools/web_shots_ingest.mjs`、`node tools/web_shots_rec.mjs` |

**版式口径**：桌面浏览器里永远是「一台 390×844 的手机」，按窗口等比缩放（`--s`，只缩画框不改内部布局），
所以 4K 屏和 1366 的笔记本上看到的都是同一套手机版式；真的在手机上打开（窗口宽 ≤ 460px）时去掉画框满屏铺开。
（第一版把「窗口矮」也当成手机，笔记本上一开就拉成整页宽 —— 已修，并加了断言守住。）

### 五屏一览

| 今天 | 时间轴 | 待确认 | 复习 | 我的 |
| --- | --- | --- | --- | --- |
| ![](web/shots/today.png) | ![](web/shots/timeline.png) | ![](web/shots/check.png) | ![](web/shots/review-flipped.png) | ![](web/shots/mine.png) |

> 这一版做过一次**减法**：每屏只回答一个问题（今天＝现在做什么；时间轴＝当时讲了什么；待确认＝你要我修什么；
> 复习＝该回忆什么；我的＝这一讲在不在你手上）。原来的「接力」「换设备」两屏并成一行字，
> 图例、覆盖审计、权重、盒号、`p.N mm:ss` 双坐标都从正文拿掉，收进每屏的「怎么看这些」。
> 为什么这样改、改了什么，逐条写在 [docs/ui-simplicity.md](docs/ui-simplicity.md)。

另有 `web/shots/sheet.png`（上课堂三圆钮面板）、
`web/shots/desktop.png`（1910×915 桌面窗口下仍是同一台手机）、`web/shots/review.png`（卡片正面）、
`web/shots/today-bottom.png`（首屏下半段）、`web/shots/night.png`（夜间）、`web/shots/ask.png`（问这一讲）。

### 补上的六个模块（二级页）

对着参考 App 的模块清单查了一遍，拾课缺的不是核心链路，是「一圈日常要用的东西」。网页版先按一套能点的壳补齐：

| 问这一讲 | 搜索 | 课程库 | 报告 |
| --- | --- | --- | --- |
| ![](web/shots/ask.png) | ![](web/shots/search.png) | ![](web/shots/library.png) | ![](web/shots/reports.png) |

| 垃圾箱 | 设置（外观/字号/提示音/备份） | 夜间 |
| --- | --- | --- |
| ![](web/shots/trash.png) | ![](web/shots/settings.png) | ![](web/shots/night.png) |

- **问答（入口叫「问这一讲」）**：界面与源码里都不出现引擎名、凭据、在线状态、耗时，也没有「降级了」的提示 ——
  对外就是一个「只在这一讲里找答案」的入口。每句话都必须指回一条材料，指不回去的那句会被丢掉；
  服务不可用时静默改用本地材料，**答案永远只来自这一讲**。详见下一节。
- **搜索**：六类材料一起搜（转写 / 待办 / 疑问 / 记忆卡 / 待确认 / 讲次），边打边筛，点结果直接跳那屏。
- **课程库**：多讲次（第 5–7 讲），本讲展开看覆盖/卡数/待确认，能新建第 8 讲 —— 原来只有「这一讲」。
- **报告**：听清率 65%（置信 ≥ 0.80 的段按时长加权）、平均置信 75.5%、覆盖 10/18 页（低于 60% 已自动进待确认）、
  接力包 0.3 KB、五盒分布。口径与内核同一份，不是界面自己另算。
- **垃圾箱**：删掉的待确认条目先进垃圾箱，能恢复（回「未处理」）也能清空（真的删掉）。
- **设置**：纸白 / 夜间、三档字号、提示音开关（关掉 → 时基从声学 0.99 退回系统 0.5，是**真改口径**）、
  备份到 JSON / 从备份按 id 合并恢复 / 恢复演示数据。
- **记一条**（右下角常驻圆钮）：任何一屏都能插入 —— 拍板书 / 丢问号 / 记一句 / 补待办，落点都在当前时刻。

### AI 导入：录进来就划好重点、顺手排好计划

这一版把「拍照 / 拷 PPT / 传录音 → 自己再整理一遍」这条路砍掉了：材料一进来，AI 在**整理途中**就把重点定位到
具体的秒数或页号，并把今天做什么、复习哪几张、哪句要补拍一起排掉。学生只做一件事：收下。

| 导入（三种一起） | 正在整理（三步 + 约 33 秒） | 整理完（14 处，每处有落点） | 收下后的今天 |
| --- | --- | --- | --- |
| ![](web/shots/ingest.png) | ![](web/shots/ingest-scan.png) | ![](web/shots/ingest-done.png) | ![](web/shots/today-after.png) |

滚到底还有「今天已经替你排好」：`现在` 接着 p.13 往下看 → `20:30` 复习到期的 2 张 → `明早 8:00` 补拍 p.9
（`web/shots/ingest-plan.png`）。

- **入口（两处，第一屏就有）**：今天页「现在」卡下面一行的「AI 导入 · 图片 / PPT / 语音」；以及我的 → 同一行。整理完的当天，今天页顶部还会多一条「AI 刚整理完 · 再看一遍」。
- **途中就定位**：三步走（看材料 → 找重点 → 排计划），不等全部结束才出结果；「讲到两次以上的、被圈住的、
  老师加重语气的那几句」是它的判断口径，14 处分布在语音 5 处（0:00–44:00）、照片 6 处（p.3–p.16）、课件 3 处（第 4/7/13 页）。
- **不需要你整理**：重点直接写进时间轴（带秒/页），计划排进今天与复习，缺的那句变成「补拍 p.9」这种具体动作；
  收下后回今天，顶部一条可关的说明，不弹窗、不让你复制粘贴。
- **仍然只用这一讲的材料**：演示数据来自这一讲已录下的照片、录音和课件，全程没联网、没上传（页面底部明写）；
  与问答模块同一条边界 —— 外部服务不可用时，结果照样来自本地材料。

### 问答：只答这一讲里有的（材料 / 出处 / 说清降级）

不是把整篇转写丢给别人了事。三层，缺一层就退到下一层：

```text
浏览器 web/js/app.js            tools/qa_service.mjs              端点
  挑材料（≤6 条，带 id）──POST /api/ask──▶ 组织句子 + 核引文  ──凭据──▶ 兼容 /v1 的端点
  逐条再核一遍引文      ◀──{answer, citations, dropped}──
```

1. **只给这几条材料**：先用内核那套三字窗打分，命中多的优先，不足 3 条就补几条别的 —— 得让它看见
   「这一讲还有什么」，才敢说「材料里没有」。每条都带 id（`seg:2`、`cal:3`、`card:0`），只能引这些 id。
2. **出处必须逐字**：要求 `citations[].quote` 是该材料里逐字连续的一段；服务端去掉空白与标点后做子串
   匹配，**对不上就丢**并返回 `dropped` 计数；前端拿到结果后再按同一规则核一遍（双保险，防止服务端被改）。
   页脚只写「出处 N 条 · 逐条对照原文」；有丢的写「有 M 处引文与原文对不上，已略去」。
3. **降级会说清楚**（评审第 5 条）：答不出来时不装成 AI 答的 —— 顶部一块说明写「AI 服务没连上：下面是拿这一讲的本地材料找的」，
   并给「重试连接」。四级里只有本地那一级会说这句话，其余三级页面一致：

| 情况 | 页面表现 | 答案来源 |
| --- | --- | --- |
| 服务在、凭据在、上游正常 | 正常答，逐条出处 | 服务组织句子，出处逐条核对 |
| 服务在但上游 5xx / 超时（14s） | 正常答；本轮结束在顶部提示已用到本地材料 | 本地三字窗，命中即答 |
| 服务整个不在（双击 `index.html` 的常态） | 顶部明写「AI 服务没连上 · 本地材料」+「重试连接」 | 本地三字窗 |
| 本地也检不到 | 「这一讲的材料里没有提到」，并给「也许你想问」 | 不猜 |

   答完还摆 2–3 条「接着问」的**完整问句**（从这次答的出处与待确认里挑），点一下就是下一轮 —— 不假装多轮上下文。

**界面与源码都不外露引擎名与凭据**：面板叫**问这一讲**，副标题「只看这一讲的材料」；DOM 属性是
`data-src="remote|local|fallback"`，写的是「答案从哪来」，不出现端点、模型名、凭据。服务端文件叫 `tools/qa_service.mjs`，变量是 `SHIKE_QA_*`，
凭据放在 `.secrets/credential`。理由很直接：答案可信靠的是出处，不是靠背后接了什么；
把这一层藏起来，评审看的就是材料里的东西。内部设计（提示词规则、校验实现、降级阶梯）见
[docs/qa-design.md](docs/qa-design.md)，README 只留产品口径。

**凭据只在服务端**：`tools/qa_service.mjs` 从环境变量 `SHIKE_QA_KEY` 或 `.secrets/credential`（已进
`.gitignore`）读；浏览器源码里没有任何凭据，服务端日志只写「已加载 / 未配置」，不回显任何形态；页面 DOM、
localStorage、`window` 里都查不到明文（`web_check_ask.mjs` 逐项断言）。

```powershell
# 起服务（同一个端口既发页面又答问题）
node tools/qa_service.mjs
# 打开 http://127.0.0.1:8787/ ；双击 web/index.html 也能用，只是改用本地材料作答

# 只跑问答的自检（mock 模式，不打上游，结果确定）
node tools/web_check_ask.mjs        # 17/17（含「页面与源码都不外露」）
```

> **端口 8787 被别的项目占了 / 打开却是别的页面**：`tools/serve.ps1` 现在先探 `/api/health`（带服务名字段）
> 和首页 `<title>`，确认这个端口返回的真是拾课；被别的项目占了就直接说「端口被占（首页标题：xxx）」并停下，
> 不会假装成功把浏览器打开。也可以换端口：`$env:PORT=8791; node tools/qa_service.mjs`，再开
> `http://127.0.0.1:8791/`。老标签页里残留的页面用 `Ctrl+Shift+R` 硬刷新（页面已发 `Cache-Control: no-store`）。
> 查占用者：`Get-NetTCPConnection -LocalPort 8787 -State Listen | ForEach-Object { Get-Process -Id $_.OwningProcess }`。

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `SHIKE_QA_KEY` | `.secrets/credential` | 凭据来源（优先级最高） |
| `SHIKE_QA_BASE` | `https://desktop-p7h5ufc.tail1d371c.ts.net/v1` | 兼容 /v1 的端点 |
| `SHIKE_QA_ENGINE` | `Qwen4-35B-A3B` | 服务端用的引擎名（只在服务端出现） |
| `PORT` | `8787` | 监听端口（只监听 127.0.0.1） |
| `SHIKE_QA_MOCK=1` | 关 | 不打上游，返回构造好的答案（含一次「引文造假」用例） |

`node tools/web_check_ask.mjs` 断言的正是这套机制：在线时带出处、编造的引文被略去且页面如实说明、
服务不在时改用本地材料且外观一致、DOM / localStorage 里查不到明文凭据、全程 0 JS 异常。

| 真服务上的一句（约 3 秒），界面上只有材料与出处 | 夜间下的同一屏 |
| --- | --- |
| ![](web/shots/ask.png) | ![](web/shots/ask-night.png) |


| 桌面窗口 1910×915 | 上课堂面板 |
| --- | --- |
| ![](web/shots/desktop.png) | ![](web/shots/sheet.png) |

网页版能点通的完整链路（与安卓版逐条对应）：交接卡 → 待确认里「采纳 / 改到别处 / 删掉」（改到别处 ≠ 核对过，
角标不降）→ 撤销回退并留决策日志 → 复习到期卡翻面打分（「有点难」留在本盒不升盒）→ 上课堂**真拍一张**板书
（`capture` → 缩到 900px → 在停下的位置钉锚点，待同步 +1）→ 换设备（**复制接力链接**、在另一台打开先预检再「接上」；
包体积、网络三档、导出 Markdown）。

诚实边界（评审之后收窄了两轮）：拍照、录音（`MediaRecorder` 60 秒）、接力链接都是真的；
**OCR 与 ASR 也已接真引擎，但都在浏览器里本机跑**（Tesseract / Vosk），所以第一次用要等模型加载、认错字要自己改；
`.pptx` / `.docx` 的正文也已能读（浏览器自带解压 + 读 OOXML，不引第三方库、不上传），旧版 `.ppt`、PDF、`.key` 仍读不了
（页面上逐份写明是哪一份、为什么读不了）。多设备仍是「一台设备出链接、另一台打开」，不是自动云同步。

### 本机识别：OCR、ASR、课件正文都是真的（可复跑）

| | 引擎 | 模型 / 体积 | 跑在哪 |
| --- | --- | --- | --- |
| 照片认字 | Tesseract.js 5.1.1（WASM） | `chi_sim` + `eng`（best_int，共约 4.7 MB） | 浏览器 Worker，本机 |
| 录音听写 | vosk-browser 0.0.8 + Vosk small-cn 0.22（WASM） | `model.tar.gz` 41.8 MB（由 `vosk-model-small-cn-0.22.zip` 重打包） | 浏览器 Worker，本机 |
| 课件正文 | 浏览器原生 `DecompressionStream` + 自读 OOXML | 0（无模型、无第三方库） | 浏览器主线程，本机 |

- 资产在 `web/vendor/ocr`（约 21 MB）与 `web/vendor/asr`（`vosk.js` 5.8 MB + 模型 41.8 MB），**不上传、不需要 key**。
  `node tools/get_models.ps1` 可重新下载（走 hf-mirror，约 1 分钟；`alphacephei.com` 原站限速到 ~6 KB/s，别用）。
- 流程：选文件 →「开始整理」→ 照片走 `prepare()`（灰度 + Otsu 二值化 + 限宽 1400）再 OCR；
  录音走 `decodeAudioData` → 16k 单声道 → Vosk 每 0.5 s 一块，末尾补 0.8 s 静音收句；
  `.pptx` 读 `ppt/slides/slideN.xml`（按页号排序，按段落拼行）、`.docx` 读 `word/document.xml`；
  三类都按行/句切成「能对上出处」的重点（出处写「照片 · 第 N 行」「录音 · 第 N 句」「课件 · 第 N 行」）。
- 读不出来时逐份说清原因，不笼统报错：旧版 `.ppt` → 提示「另存为 .pptx 再导入」；PDF → 提示「还没解析，可先转成 .pptx / .docx」；
  全是图片的课件 → 「这份课件里没有文字；要重点请拍下来再导」；OCR 空结果 → 才是「照片太糊或太暗」。
- 收下之后，识别文字进 `state.ingest.texts`，同时进搜索索引与「问这一讲」的材料池（`照片文字` / `录音转写` / `课件文字` 三类），
  所以可以拿板书或课件上的字去问这一讲。
- 自检：`node tools/web_check_rec.mjs` → **40/40**；素材是随项目生成的 `web/shots/fixtures/`
  （`ocr-board.png`、`asr-phrase.wav` 用 `tools/_rec_fixtures.py`；`deck-sample.pptx`、`deck-empty.pptx`、`doc-sample.docx` 用 `tools/_doc_fixtures.py`；
  音频用 Windows 中文语音合成，不联网）。
- 三张现成的图：`web/shots/ingest-real.png`（选了两份材料）、`web/shots/ingest-real-done.png`（认出 135 字、9 处出处）、
  `web/shots/ingest-real-plan.png`（结果页底部：「收下，去今天」/「重新导入」，两个入口都在结果页里，不用退回原页面）；
  课件的三张：`ingest-deck.png`（选了一份 .pptx）、`ingest-deck-done.png`（认出 115 字、出处写「课件 · 第 N 行」）、
  `ingest-deck-mixed.png`（一份 .pptx + 一份 PDF：读得出的照常出重点，读不出的那一栏写清「PDF 还没解析」）。
  全部由 `node tools/web_shots_rec.mjs` 重跑生成。

> 诚实的限制：Vosk small-cn 会听错专名（例句里「拉格朗日」听成「拉个往日」），只按句标出、不改写；
> OCR 约 1.5 s/张、板书清楚时把握 89%，草书/花体认不了；课件只取文字节点（图表、SmartArt、备注页、图片里的字读不到），
> 旧版 `.ppt` / PDF / `.key` 没有解析器 —— 页面上写明是哪一份读不了、为什么，而不是假装读过。

---

## 1. 界面（安卓客户端）：五个屏 + 三个弹层

底部是通栏五格手机标签导航（组件名 `CapsuleNavBar`，选中项用蓝色强调，待确认/复习显示角标，并自动避让系统导航区），对应计划书里"三处断裂"的每个修复点。
（网页版换成 iOS 式底部标签栏 + 顶部灵动岛，信息结构不变，见 §0 与 `docs/ui-redesign.md`。）

| 今天 | 时间轴 | 待确认 | 复习 | 我的 |
| --- | --- | --- | --- | --- |
| ![](docs/screenshots/shot-today.png) | ![](docs/screenshots/shot-timeline.png) | ![](docs/screenshots/shot-check.png) | ![](docs/screenshots/shot-review.png) | ![](docs/screenshots/shot-device.png) |

（上面这批图是 `ScreensShotTest` 用 Robolectric 直接渲染出来的，见 §5.1；改完界面重跑即可更新。）

| 屏 | 文件 | 做了什么 |
| --- | --- | --- |
| **今天** | `ui/screens/TodayScreen.kt` | 一页纸式的今日卡：停在哪儿（页码 + 原句）、录音/拍照/打字三个记录入口、课后续页卡（"接着讲：卷积的频域解释"，赭石色"换过设备"标）、待办与检查提示。 |
| **时间轴** | `ui/screens/TimelineScreen.kt` | 按"课堂 → 路上 → 图书馆 → 宿舍"分段的记录流，每条带**证据胶囊**（`00:42:15 · P12`）；点击胶囊跳页；低置信段画虚线并标"约 / 不可靠"。 |
| **待确认** | `ui/screens/CheckScreen.kt` | 第三态清单：时基不可靠、弱网未同步、内容缺口、材料已改版、待办未完成五类，每条"确认无误 / 保留疑点"两按钮；不假绿灯。 |
| **复习** | `ui/screens/ReviewScreen.kt` | 五盒 Leitner 分布柱 + 到期卡翻面自测（想不起来 / 想起来了），保留 `verifying` 中间态（答题不改到期时间，等查证）。 |
| **我的** | `ui/screens/DeviceScreen.kt` | 本机标识、三档网络切换（在线 4G / 弱网 / 离线，实时影响同步判定）、时基置信度与漂移、与平板合并的自动裁决结果、接力包生成与导出、等你裁决。 |

弹层：`InputSheet`（语音/待办录入，`Dialog` + 自动聚焦）、检查项的处置、「我的」页的合并/裁决确认。

设计取向沿用计划书：**克制的纸面质感**（`ui/theme/Palette.kt`：暖纸底 `#F7F5EF`、墨黑 `#17191C`、强调蓝 `#2F6BF6`、苔绿 `#1E7A5C`），9 个自绘矢量图标（`ui/icons/ShikeGlyph.kt`，不引第三方图标库），
置信度用**线型**表达（0.99 实线 / 0.80 虚线标"约" / 0.30 灰线标"不可靠"），而不是把数字丢给用户。

---

## 2. 内核：`core/`（纯 Kotlin，零 Android 依赖）

| 文件 | 职责 | 计划书对应 |
| --- | --- | --- |
| `Model.kt` | 领域模型：`Scene`（现场）/ `Segment` / `Card` / `Anchor` / `CheckItem` | 2.1 总体架构 · 单一对象 |
| `SceneOps.kt` | 现场的可变操作（追加段、打锚点、加卡、改待办） | 2.2 功能详述 |
| `Anchors.kt` | **双锚定位**：材料锚（页 + 原句指纹 + 前文）与时间锚（`00:42:15`）；三级回退，全失配时**宁可留空**也不按页码猜 | 关键技术 K3 |
| `Quality.kt` | 置信度（`exp(avgLogProb) × (1 - noSpeechProb)`）、三段分档、内容缺口检测、五类检查清单、过期标记 | 关键技术 · 第三态 unknown |
| `TimeBase.kt` | 时基：单次会话内的**时钟漂移**估计（不假设设备间时钟一致），给出档位与"能说到秒吗"的判定 | 关键技术 · 时基 |
| `Leitner.kt` | 五盒复习调度 + `understood / unresolved / verifying` 三态，答对时 `max(dueMs, now+interval)` 防时钟回拨 | 2.2 复习 |
| `SceneMerge.kt` | 跨设备合并：`delete_wins / lww / complete_wins / union` 四条裁决规则 | 2.2 合并 |
| `Sync.kt` | 操作日志（幂等去重、按 id 判定）+ 三档网络下的 pending/flush 判定 | 2.3 其他技术 |
| `Continuum.kt` | **续页**接力包：打包、校验、可操作摘要（top-3 动作）、体积预算 | 关键技术 · 续页格式 |
| `SceneCodec.kt` | 现场 ⇄ JSON 双向编解码 + 体积预算报告（`sizeKb / withinBudget / budgetReport`） | 数据格式 |
| `Exporter.kt` | 导出为单文件 HTML（内联样式、可离线打开） | 2.2 导出 |
| `Seed.kt` | 演示数据：45 分钟一节课、18 页材料、2 760 000 ms 时长、停在 P12 | 演示 |
| `Config.kt` | 所有阈值常量集中一处（置信度分界、漂移分界、预算上限…） | 便于答辩时逐条对表 |

内核只依赖 Kotlin 标准库——`SceneCodec` 的 JSON 编解码是手写的（无反射、无第三方序列化库），
因此 `app/src/test` 里可以直接用 JUnit 跑，**不需要模拟器**。

---

## 3. 架构分层

```
MainActivity ──> ShikeRoot (导航 / 弹层)
                      │
                 ShikeState  ← 唯一可变状态源（单例，ViewModel 等价物）
                 ├─ files: AppFiles        磁盘读写（spot.json / log.json / cards.json）
                 ├─ ui: ShikeUiModel       UI 只读投影（已算好的文案与颜色，屏内不做业务判断）
                 └─ core/*                 纯函数内核
```

- **状态**：`ShikeState` 用 `var model: ShikeUiModel by mutableStateOf(build())`，任何操作走"改内核 → 落盘 → 重算投影 → 通知 Compose"，
  屏只读 `ShikeUiModel`，因此没有一处界面自己算业务。
- **持久化**：`AppFiles`（`filesDir/shike`）四份文件——`scene.continuum`（现场，走 `SceneCodec` 的 JSON）、
  `cards.txt`（复习卡）、`ops.txt`（操作日志）、`checks.txt`（核对结果）；后三者是 `\u001F` 分隔的"账本"文本
  （用户输入里不会出现该字符，所以不必转义）。启动时读，失败回落演示数据。
- **线程**：读写与导出都在 IO 线程，主线程只做投影（投影本身是纯函数，微秒级）。

---

## 4. 构建

### 4.1 Android Studio（推荐）

1. `File ▸ Open` 选 `shike-android/`（**不要**选仓库根目录）。
2. 首次同步会读 `shike-android/local.properties` 里的 `sdk.dir`；换机器时改成自己的 SDK 路径，或删掉该文件让
   Android Studio 自动生成。
3. `Run ▸ app` 即可跑到真机/模拟器（`minSdk 26`）。

### 4.2 命令行

```powershell
# 仓库自带 wrapper（distributionUrl 指向腾讯云镜像，因为 services.gradle.org 在国内不可达）
cd shike-android
.\gradlew.bat :app:assembleDebug        # 产出 app/build/outputs/apk/debug/app-debug.apk
.\gradlew.bat :app:testDebugUnitTest    # 80 个用例（11 个测试类）
```

本机（Windows + 中文路径）已验证的坑，`tools/build.ps1` 已全部封装：

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `Failed to load native library 'native-platform.dll'` | 默认 `GRADLE_USER_HOME` 在 `C:\Users\*\.gradle` | 指到 `.toolchain/gradle-home` |
| `Failed to apply plugin ... > C:\Users\*\.android` | AGP 要在用户目录建 `.android` | `ANDROID_USER_HOME` 指到 `.toolchain/android-home` |
| `AccessDeniedException: kotlin-compiler-in-hie-*.alive` | 沙箱禁止写 `%LOCALAPPDATA%\Temp` | `JAVA_TOOL_OPTIONS=-Djava.io.tmpdir=.toolchain\tmp` |
| `ClassNotFoundException: GradleWorkerMain`；`aapt2: Failed to stat android.jar` | Windows GBK 代码页解码 argv，**中文路径**在 fork 出的 JVM / 原生 exe 里被截断 | `tools/build.ps1` 自动走 ASCII 目录联接 `E:\dswork\shike`（同一棵源码树） |
| `Task '.gradle.native=false' not found` | PowerShell 把 `-Dorg.gradle.native=false` 拆开 | 不要传这个 flag |
| `Failed to apply plugin`（首行）| 项目路径含中文与 `+` | `gradle.properties` 里 `android.overridePathCheck=true` |

```powershell
# 等价的一行（内部就是上面那张表）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\build.ps1 :app:assembleDebug
```

---

## 5. 测试

```
AnchorsTest    8   指纹稳定性、双锚三级回退、全失配留空、改版迁移
QualityTest    9   置信度相乘与越界钳制、三段边界、缺口、清单、过期
TimeBaseTest   7   漂移估计、档位边界、跨零漂移、收敛
LeitnerTest    7   五盒推进、verifying 不改期、时钟回拨保护
SyncTest      10   幂等去重、内容篡改不改 id、三档网络判定
ContinuumTest 10   接力包校验、体积、摘要排序
CodecTest      8   编解码往返、缺字段容错、预算报告
SeedTest       8   演示数据自洽（页数、时长、锚点、卡片）
ExportTest     7   HTML 体积与内容完整性
LaunchSmokeTest 1  Robolectric 启动 MainActivity 并检查首屏布局
ScreensShotTest 5  Robolectric 渲染五屏（今天/时间轴/待确认/复习/我的）
```

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\build.ps1 :app:testDebugUnitTest
# 报告：shike-android/app/build/reports/tests/testDebugUnitTest/index.html
```

### 5.1 界面截图（不需要模拟器 / 真机）

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\build.ps1 :app:testDebugUnitTest "--tests=com.shike.app.ScreensShotTest"
```

`ScreensShotTest` 用 Robolectric 起一个 `ComponentActivity`，把 `ShikeRoot` 挂到 `ComposeView` 上，
手动 idle 主线程后 measure / layout / draw 到 `Bitmap`，产出五个屏的图片：
`shike-android/app/build/outputs/screenshots/shot-{today,timeline,check,review,device}.png`（1233×2673，411×891 dp @3x）。
仓库里 `docs/screenshots/` 放的是同一批图的留档。

> 为什么不用 Compose 自带的测试规则：`createComposeRule().setContent{}` 在 Robolectric 下内部要等 `waitForIdle`，
> 而这个宿主永远不会 idle，直接 `ComposeTimeoutException`；所以这里绕开规则、自己驱动主线程。
> 另外 `qualifiers` 必须给 `w411dp-h891dp-xxhdpi`，否则渲染出来的不是手机比例。

网页版出图与自检（用本机 Edge 的 DevTools 协议，同样是"真渲染"，不出模拟器）：

```powershell
node tools\web_shots.mjs     # 五屏 + 六模块二级页 + 夜间 + 桌面端 + 翻面态 → web/shots/*.png
node tools\web_shots_ingest.mjs  # AI 导入四步 + 计划页 → web/shots/ingest*.png / today-after.png
node tools\web_check.mjs     # 115 项交互断言，退出码非 0 就是有回归
node tools\web_check_rec.mjs # 23 项识别断言（Tesseract OCR / Vosk ASR / 结果页直接重新导入，真跑）
node tools\web_shots_rec.mjs # 识别流程出图（ingest-real*.png）
python tools\montage.py      # 五屏拼成 web/shots/all.png（README 首图）
```

---

## 6. 目录

```
shike-android/          ← Android Studio 请打开这一层
  app/src/main/java/com/shike/
    app/            MainActivity · ShikeApplication · data/AppFiles（磁盘）
    core/           纯 Kotlin 内核 + Config + Seed（见 §2）
    ui/             ShikeRoot · ShikeState · ShikeUiModel · Fmt
      components/   ShikeCard · EvidenceCapsule · StateChip · AppChrome · CapsuleNavBar …
      screens/      今天 / 时间轴 / 待确认 / 复习 / 我的
      icons/        ShikeGlyph（自绘矢量）
      theme/        Palette（纸白墨黑赭石苔绿）· Dimens · Theme
  app/src/test/     9 个 core 测试类（74 例）+ app/LaunchSmokeTest（1 例）+ app/ScreensShotTest（5 例）
web/                   网页版（无构建）：index.html · css/shike.css · js/{core,data,app,recog}.js · shots/ 截图输出（五屏 + 二级页 + 问这一讲 + AI 导入四步 + 识别真实结果 + 夜间 + 桌面 + 拼图 all.png）
  vendor/ocr/          本地 OCR 资产（Tesseract.js 5.1.1 + chi_sim/eng，约 21 MB，可 `node tools/get_models.ps1` 重下）
  vendor/asr/          本地 ASR 资产（vosk-browser + Vosk small-cn 模型 41.8 MB）
docs/screenshots/     五张手机版式截图（今天/时间轴/待确认/复习/我的；Robolectric 渲染，可随时重出）
docs/core-api.md      内核 API 契约表（Kotlin 与网页版共用同一份逻辑说明）
docs/ui-redesign.md   网页版重做的设计规则（取色、字阶、圆角、栅格、五屏构图、与参考图的取舍）
docs/source-package.md Android 源码包的打开、构建与测试依赖说明
docs/ui-simplicity.md 界面减法：三类信息怎么分、五屏「原→现」、留下的四条纪律
docs/review-response.md 评审 10 条问题的逐条回应（做了什么、没做什么、怎么复跑）
docs/contrast-check.txt 小字与正文的 WCAG 对比度实测（全部 ≥ 4.5:1）
tools/                build.ps1（本机构建封装）· install_sdk.ps1 · fetch_sdk.mjs
                      qa_service.mjs（问答服务，唯一持有凭据的地方）
                      web_shots.mjs（CDP 出图）· web_shots_ingest.mjs（导入流程出图）· web_shots_rec.mjs（识别流程出图）· shot_url.mjs（按 URL 出图，验「8787 是不是拾课」）· web_check.mjs（115 项）· web_check_ask.mjs（问答 17 项）· web_check_rec.mjs（识别 23 项）· get_models.ps1（重下 OCR/ASR 资产）· montage.py（拼图）
.secrets/credential    服务端凭据（已 gitignore，不进库）
shike/                早期 Web 原型（HTML/JS，已被本工程取代，仅存档）
plan_dump.txt         《拾课》项目计划书正文文本（写代码时的对照源）
.toolchain/           JDK 21 · Gradle 8.13 · Android SDK 35（约 1.4 GB，可删可重装）
```

---

## 7. 已知限制（诚实清单）

- **安卓端识别仍是演示置信度**：`Segment` 的置信度字段由演示数据注入，真机上需要接 `SpeechRecognizer` / ML Kit，
  接口已留好（`Quality.segmentConf` 只吃 `avgLogProb` 与 `noSpeechProb` 两个数）；**网页版**的 OCR（Tesseract）与 ASR（Vosk small-cn）是真引擎，本机 WASM 跑。
- **跨设备同步走同进程的双设备模拟**：`Sync`/`SceneMerge` 的内核是真的，传输层（局域网或蓝牙）未实现。
- **账号、云备份、多现场管理**未做（计划书 V1.0 范围之外）。
- 时间轴在 1000 条以上未做 `LazyColumn` 的分页/缓存调优（当前用 `LazyColumn` 默认策略，实测 45 分钟一节课无压力）。
- 网页版**会持久化**（`localStorage`），也能真拍照、真录音 60 秒、真接力链接、真本机 OCR / ASR、真读 `.pptx` / `.docx` 正文；不做的只剩自动云同步与旧版 `.ppt` / PDF 文字解析。
  识别会认错：Vosk small-cn 听错专名（「拉格朗日」→「拉个往日」），OCR 对草书/花体无能为力——结果页标「机器识的，错字按原文改」。
- **搜索只搜这一讲**：跨讲次/跨课程要改内核的存储层（当前按「一讲」装数据），所以先做好「按类型 / 按日期」的浏览入口。
- **弹层没有焦点陷阱**：Tab 有可见焦点框、Esc 能关，但 Tab 会走出弹层进底栏；读屏语义也没实测。
- **时间轴是分块渲染（8 段一展开），不是虚拟滚动**：30 段级别已自检，1000 段仍会慢。
- **还没补的模块**（README §0 那六个之外）：`.ics` 课表导入、PDF 阅读器、番茄钟计时、待办看板（列+清单项）。
  这些都需要真文件 / 真服务，壳里做出来只会是假的，所以留着没做（首次引导已补，见 [docs/review-response.md](docs/review-response.md)）。
- **问答仍是单轮的**：每次只带这一讲最多 6 条材料，不带对话历史（服务端 `/api/ask` 无状态）；
  「接着问」靠的是把建议写成完整问句，不是把上一轮答案喂回去。也不做流式输出：14 秒还没答就降级到本地检索，并明示降级。
- **问答服务只够演示**：`tools/qa_service.mjs` 只监听 `127.0.0.1`，没有登录鉴权（只有每分钟 30 次的内存级限流），
  凭据存在 `.secrets/credential` 明文里；真要上公网得换成密钥管理与按账号配额。
- Release 未配置签名与混淆（`isMinifyEnabled = false`），比赛演示用 debug 包。
