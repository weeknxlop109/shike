# 拾课 ShiKe · 证据链课堂笔记（Android 客户端 + 网页版）

> 证据链笔记：课堂停下不用记页码，换设备接着学。
> 产品是「拾课」，格式是「续页」；前者回答"怎么看"，后者回答"怎么带走"。

原生 Android（Kotlin + Jetpack Compose）实现的**可运行**工程，外加一份逻辑同源的网页版（`web/`，见 §0）。
内核算法是纯 Kotlin、可跑 JVM 单元测试；界面 100% 为手机竖屏版式（`minSdk 26`，无平板/桌面布局）。

| 项 | 值 |
| --- | --- |
| 产物 | `shike-android/app/build/outputs/apk/debug/app-debug.apk`（10.54 MB / 10.05 MiB，debug；SHA-256 `9288C77E2D4FC08CEFAEF562731C9887F7202F4408D7473FD752CED8245358B6`） |
| 版本 | 0.9.0 (versionCode 9) |
| 编译 | `:app:compileDebugKotlin` ✅ &nbsp;`:app:assembleDebug` ✅ |
| 测试 | `tools\build.ps1 :app:testDebugUnitTest --rerun-tasks` 最近一次 **82 passed / 0 failed**（11 个测试类，含启动冒烟、5 屏出图、1000 段首屏与到期卡断言）；使用项目 JDK 21 / Gradle 8.13 wrapper |
| 依赖 | AGP 8.9.2 · Gradle 8.13 · Kotlin 2.1.20 · Compose BOM 2025.04.01 · Material 3 |

---

## 0. 网页版（`web/`）：同一套内核，浏览器里直接开

网页版是安卓客户端的一套「同逻辑、独立实现」的网页壳：五屏、手机竖屏版式，用于答辩现场演示与评委自己点开体验。
算法与 `core/` 逐条对齐（`web/js/core.js` ↔ `core/` 的常量与公式），不是另写一套：

```powershell
# 一键启动：固定监听 127.0.0.1:8791（同一端口发页面、也答「问这一讲」）
tools\serve.cmd
# 浏览器打开 http://127.0.0.1:8791/
```

> **拾课固定使用 8791**，8787 留给其他项目，不会抢占、探测或自动回退。推荐通过 `tools\\serve.cmd` 启动后访问 `http://127.0.0.1:8791/`；
> `file://` 仍不保证麦克风权限和问答服务；但如果本机 8791 服务已经启动，课程表图片/语音识别会借用它的 OCR/ASR 资产（静态资源已放开 CORS），服务没启动时会明确提示先运行 `tools\\serve.cmd`。最稳妥的用法仍然是从 `http://127.0.0.1:8791/` 打开。

> **评审回应**：《拾课项目体验评估报告》的 P0/P1/P2 问题已逐条核对与处理（能真做的做真的，仍有边界的照实写明），
> 每条都配了自检与复跑命令，见 [docs/review-response.md](docs/review-response.md)。
> 当前脚本的正常路径断言为 **181 / 17 / 47 / 12 / 65 项**（分别是 `web_check.mjs` / `web_check_ask.mjs` / `web_check_rec.mjs` / `web_check_lifecycle.mjs` / `web_check_timetable.mjs`）；除生命周期脚本外，其余四个脚本各自另有 1 个仅在异常路径执行的 `check(false)` 兜底调用，静态调用总数是主自检 182、问答 18、识别 48、课表 66（生命周期脚本无兜底调用，正常路径与静态调用同为 12）。旧版复核记录（主交互 **171/171 passed**、问答 **17/17 passed**、识别 **47/47 passed**、生命周期 **12/12 passed**）是旧版脚本的历史口径，不代表当前脚本；以命令退出码和末尾汇总为准。

> **视觉口径**：网页版和安卓客户端都按 `web/shots` 参考图收敛到同一套手机视觉 —— 暖纸底 `#F7F5EF` + 墨黑字 `#17191C` + 强调蓝 `#2F6BF6`，
> 标题用衬线、正文用无衬线，底部五格标签栏（带角标）和顶部状态信息。设计规则写在 `docs/ui-redesign.md`（色板/字阶/圆角/栅格/五屏构图；其屏名沿用旧版「待确认」，当前第三屏已改「知识点」），改界面先看它；当前界面减法与屏名以 `docs/ui-simplicity.md` 为准。
> 安卓端的 Compose 实现位于 `shike-android/app/src/main/java/com/shike/app/ui/`：共享色板、20dp 卡片、16dp 按钮、手机底部导航和 112dp 滚动安全区已经落地；今天 / 时间轴 / 复习 / 我的与网页版对应，安卓第三屏仍是「待确认」，网页版第三屏已改为「知识点」。网页版的 Today 快捷导入、知识点、多课程课表与真实采集目前没有搬进安卓，逐项见下表与 §7。

| | 安卓版 | 网页版 |
| --- | --- | --- |
| 入口 | `MainActivity` → `ShikeRoot`（5 tab） | `web/index.html` → `web/js/app.js`（5 屏 + 底部标签栏） |
| 内核 | `core/`（Kotlin，74 个单元测试） | `web/js/core.js`（`window.SK`，同一组常量与公式） |
| 存档 | `filesDir/shike` 四份文件（现场 JSON + 卡/操作/核对账本）+ 导出 JSON | `localStorage` 的 `shike.web.v1`（v2 快照，含笔记/日志/待办/导入结果）+ 导出（Markdown / 接力包 / 链接） |
| 出图 / 自检 | Robolectric 渲染 5 屏 + 到期卡断言 + 1000 段首屏压力测试 | CDP 真点一遍：`node tools/web_check.mjs`（正常路径 181 项）+ `node tools/web_check_ask.mjs`（17 项）+ `node tools/web_check_rec.mjs`（47 项）+ `node tools/web_check_lifecycle.mjs`（12 项）+ `node tools/web_check_timetable.mjs`（65 项）；正式主界面出图 `node tools/web_shots.mjs`（输出 `web/shots/`）、导入流程出图 `node tools/web_shots_ingest.mjs`、识别流程出图 `node tools/web_shots_rec.mjs`。脚本定义数不代表每次都已通过，须以命令末尾汇总为准。 |

**网页版 vs 安卓版能力对照**

| 能力 | 网页版（`web/`） | 安卓版（`shike-android/`） |
| --- | --- | --- |
| 五个主屏 | 今天 / 时间轴 / **知识点** / 复习 / 我的 | 今天 / 时间轴 / **待确认** / 复习 / 我的 |
| 今天的快捷导入 | 图片（拍照 / 相册）、语音（选择录音）、PPT（选择课件）三个按钮；下方才是「接着做」 | 没有快捷导入；拍一页 / 说一句 / 记一条标「演示」，只写示例课 |
| 真实采集与识别 | 图片 / 录音文件本机 OCR、ASR；`.pptx` / `.docx` 读正文；原图/原声不上传；课表图片的 AI 自动/手动补全只发送识别文字（配置在线模型时由本机服务转发） | 无真实相机 / 麦克风，无 OCR / ASR / 课件解析 |
| 知识点屏 | 有：列出导入内容，可按图片 / 语音 / PPT 筛选、搜本讲，按来源与出处排 | 无（第三屏是待确认） |
| 多课程课表 | 有：手动添加、CSV / XLSX / JSON / ICS / HTML / TXT 导入、图片本机 OCR 自动生成（读不全时自动 AI 补全）、粘贴与公开链接导入、预览逐行核对、学期按周显示、周课表网格（课程明细可展开改删）、今天页按周联动、判重、本机保存、JSON 导出 | 无 |
| 问这一讲 | 顶栏入口；服务不在时回退本讲材料 | Today 入口；只查本讲演示内容 |
| 搜索 / 课程库 / 报告 / 设置 | 都有 | 都没有 |
| 多设备接力 | 真实接力包 / 链接与另一台设备的预检、接上 | 本机演示：合并预演与接力包（界面标「演示占位」） |

**版式口径**：桌面浏览器里永远是「一台 390×844 的手机」，按窗口等比缩放（`--s`，只缩画框不改内部布局），
所以 4K 屏和 1366 的笔记本上看到的都是同一套手机版式；真的在手机上打开（窗口宽 ≤ 460px）时去掉画框满屏铺开。
（第一版把「窗口矮」也当成手机，笔记本上一开就拉成整页宽 —— 已修，并加了断言守住。）

### 五屏一览

| 今天 | 时间轴 | 知识点 | 复习 | 我的 |
| --- | --- | --- | --- | --- |
| ![](web/shots/today.png) | ![](web/shots/timeline.png) | ![](web/shots/check.png) | ![](web/shots/review-flipped.png) | ![](web/shots/mine.png) |

> 当前版截图留档在 `web/shots/`：主界面 17 张由 `node tools/web_shots.mjs`（默认输出 `web/shots/`）从固定 8791 服务生成并逐张检查非空 PNG、页面标题与主屏/弹层状态；`check.png` 是当前「知识点」屏。导入流程与识别流程示意图分别由 `node tools/web_shots_ingest.mjs`、`node tools/web_shots_rec.mjs` 追加。若截图与当前界面不一致，以实际运行结果为准。
> 这一版做过一次**减法**：每屏只回答一个问题（今天＝接下来做什么；时间轴＝当时讲了什么；知识点＝导入了什么、出处在哪；
> 复习＝该回忆什么；我的＝这一讲在不在你手上；安卓第三屏仍是待确认＝你要我修什么）。原来的「接力」「换设备」两屏并成一行字，
> 图例、覆盖审计、权重、盒号、`p.N mm:ss` 双坐标都从正文拿掉，收进每屏的「怎么看这些」。
> 为什么这样改、改了什么，逐条写在 [docs/ui-simplicity.md](docs/ui-simplicity.md)。

### 知识点（网页版底栏第三屏）

- 底栏第三格现在叫「知识点」（内部 key 仍是 `check`，旧链接还能打开）；网页版第三屏由此前的「待确认」让位给它，安卓第三屏仍是「待确认」。
- 只列**已经收下的导入材料**：来源是图片 OCR、录音 ASR、PPT / Word 正文提取；每条显示一段知识点原文、页号 / 秒数、来源文件名和来源标签。右上角「导入材料」继续走本机导入，空状态也给这个入口。
- 可以按 **图片 / 语音 / PPT** 筛选，也可以搜本讲的知识点、出处或文件名；排序是本地规则：先按来源（语音 → 图片 → PPT → 其他），再按来源文件、页 / 秒位置。
- 演示材料逐条标「演示」；界面上的「AI 辅助排序」是这套本地规则的名字，不是云端生成，也没有把材料上传去总结。真实材料不改写原文，只把识别出的句子 / 行按出处列出来。
- 没有导入记录时显示空状态，不会用示例内容冒充本讲知识点。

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

- **问答（入口叫「问这一讲」）**：界面与源码里都不出现引擎名、凭据或内部实现细节；对外就是一个「只在这一讲里找答案」的入口。每句话都必须指回一条材料，指不回去的那句会被丢掉。
  服务不可用或超时约 14 秒时，页面明确写「AI 服务没连上：下面是拿这一讲的本地材料找的」并给「重试连接」，**答案永远只来自这一讲**。详见下一节。
- **搜索**：当前讲的六类材料一起搜（转写 / 待办 / 疑问 / 记忆卡 / 待确认 / 讲次），并索引往讲的**可搜索摘要**；边打边筛、命中高亮，点结果跳到对应内容或展开那讲课程库。往讲不再假装有完整历史正文。
- **课程库**：多讲次（第 5–7 讲），本讲展开看覆盖/卡数/待确认，能新建第 8 讲 —— 原来只有「这一讲」。
- **报告**：听清率 65%（置信 ≥ 0.80 的段按时长加权）、平均置信 75.5%、覆盖 10/18 页（低于 60% 已自动进待确认）、
  接力包 0.3 KB、五盒分布。口径与内核同一份，不是界面自己另算。
- **垃圾箱**：删掉的待确认条目先进垃圾箱，能恢复（回「未处理」）也能清空（真的删掉）。**当前状态**：第三屏改为「知识点」后，主界面没有打开待确认逐条处置或垃圾箱的入口；待确认数据、弹层代码与安卓端待确认页仍保留（见 §7）。
- **设置**：纸白 / 夜间、三档字号、提示音开关（关掉 → 时基从声学 0.99 退回系统 0.5，是**真改口径**）、
  备份到 JSON / 从备份按 id 合并恢复 / 恢复演示数据。
- **记一条**（滚动区外的固定操作条）：任何一屏都能插入 —— 拍板书 / 丢问号 / 记一句 / 补待办，落点都在当前时刻；不再用悬浮圆钮压正文，toast 也固定在这条操作区内。

### 多课程课表：我的 → 课程表（网页版）

- 入口在「我的」里；是一个独立的本地课表浮层，不新增端口，图片 OCR 默认在本机跑。只有本机识别结果缺时间、地点或有没读全的行时，才自动把识别出的**文字**发给本机问答服务补全（自动补全失败或仍有缺项时会保留原文和预览，可再点「AI 辅助整理」；配置了在线模型时由该服务转发，不发原图）。
- **手动添加**：课程名、星期、开始时间、结束时间、地点、周次、教师（后三项可选）；表单逐项校验。
- **多来源导入**（选文件 / 拍照 / 选图片 / 粘贴 / 公开链接）：CSV、XLSX、JSON、ICS、HTML、TXT 选文件；图片走**本机 OCR**（Tesseract，不上传）；粘贴支持纯文本行或从教务页复制的网页表格；链接由本机服务读取公开页面（拒绝本机与内网地址，不携带登录信息）。导入方式面板里可下载空白 CSV 模板。
- **先预览或直接生成**：CSV / XLSX / JSON / ICS / HTML / TXT / 粘贴 / 链接先给草稿，逐行可改、可取消勾选，点「合并可用课程」才写入。图片本机 OCR 后若每行都填齐，直接写入并提示「已按识别结果直接生成课表」，不再要求用户逐行确认；AI 补全后的结果也直接写入，不额外询问。两种方式写入后都有「撤销刚才那次导入」。
- **识别不到也不丢**：图片 OCR 的整段识别原文会留在草稿里；没排进课表的行可以点「加入草稿」逐行补。网格只读得出「第1-2节」而没有具体钟点、甚至左侧时间行完全没读出时，会先按星期列和文字块出可补全的行，不再整个丢弃。只写节次的按默认作息转成钟点（如 `[01-02]节` → 08:00–09:40，`[03-04]节` → 10:00–11:40；第 1–12 节各档都内置），学校作息不同可在预览里改。
- **清单与网格两种版式**：清单按表头映射（课程名 / 星期 / 开始时间 / 结束时间 / 地点 / 周次 / 教师）；网格按「星期列 × 时间行」还原。图片识别能填齐时直接生成课表；识别不全或 AI 自动补全失败时保留原文和预览，并标明是识别结果、可逐行核对。
- **AI 自动补全 + 手动辅助**：本机 OCR 缺地点、缺时间或有一行没读全时，自动调用本机问答服务整理识别文字；缺地点/时间或有一格多门课时按节次拆成多行，字数/周次/教师/地点按原文保留，只写了节次时按默认作息补钟点。能填齐便直接写入课表并标记用了 AI，不再要求用户二次确认；AI 失败时保留本机识别原文和草稿，可逐行补或点「AI 辅助整理」再试，AI 结果不对可一键恢复本机 OCR 结果；AI 若少返回本机已读出的有效行，会保留漏掉的行，避免直接生成时丢课。
- **学期与周次**：可设学期（名称、周一开始日、总周数），课表按当前周显示；「本周 / 全部周 / 上一周 / 下一周」可切换；周次支持 `1-16周`、`1-16周(单)`、`2-14周`、`2-16(周)`、`2-16(双周)`、连写 `791214(周)` 等写法。
- **周课表视图**：课程默认按「星期列 × 两节一行」排成周课表（周一到周六，有周日课自动加一列）；每格显示课程名、教师、地点，按课程名上柔和色块；同格多课并排，当前周高亮今天的列；时间对不上内置作息的课放进「其他时段」，不丢课。点「课程明细」可展开原来的列表继续改、删，旧入口保持可用；411px 手机宽不横向溢出。
- **判重**：按「课程名 + 星期 + 开始时间 + 结束时间 + 周次」跳过重复时段；地点或教师不同则更新已有条目。课程按星期、开始时间排序。
- **本机保存与导出**：只存浏览器 `localStorage`（带版次的 v2 结构，旧版 v1 数组自动迁移）；可删单条，可导出 `shike-timetable.json`（`{ app, version: 2, semester, courses }`）。
- **与「今天」联动**：今天页会列出当天的课（按学期周次过滤，标出「正在上 / 下一节」，点一行进入课表）；这是课表管理，不是排课或日历同步，仍不联动当前讲或复习；安卓端没有这项。
- **直接打开本地文件（`file://`）时**：若本机 8791 服务在跑，图片识别会借用 8791 的模型资源；否则会提示先启动 `tools\\serve.cmd`，不再误报成「缺文件」。推荐用 8791 打开。
- 自检：`node tools/web_check_timetable.mjs`（65 项，含链接守卫、CSV/ICS/粘贴/链接/图片 OCR/XLSX/模板、原文保留与逐行补、图片自动生成与一键撤销（含 AI 漏行保护）、AI 自动/手动补全与恢复（mock）、节次默认作息、逐行校验即时刷新、学期按周、周课表网格与课程明细折叠、今天页联动、v1 迁移、备份恢复、file:// 借本机 OCR），最近一次复跑 **65/65 passed**。

### AI 导入：录进来就划好重点、顺手排好计划

这一版把「拍照 / 拷 PPT / 传录音 → 自己再整理一遍」这条路砍掉了：材料一进来，AI 在**整理途中**就把重点定位到
具体的秒数或页号，并把今天做什么、复习哪几张、哪句要补拍一起排掉。学生只做一件事：收下。

> 本节的截图与数字是**演示流程**：页面会标「演示材料」，不联网、不调用真实模型；时间固定在演示时钟（周四 08:00 开始，下课后 3 分钟即 08:49）。
> 真实的照片/PPT/录音导入仍在本机解析（OCR / ASR / OOXML），见「本机识别」一节。演示与真实两条路径在界面文案上分开显示。

| 导入（三种一起） | 正在整理（三步 + 约 33 秒） | 整理完（14 处，每处有落点） | 收下后的今天 |
| --- | --- | --- | --- |
| ![](web/shots/ingest.png) | ![](web/shots/ingest-scan.png) | ![](web/shots/ingest-done.png) | ![](web/shots/today-after.png) |

滚到底还有「今天已经替你排好」：`现在` 接着 p.13 往下看 → `20:30` 复习到期的 2 张 → `明早 8:00` 补拍 p.9
（`web/shots/ingest-plan.png`）。

- **入口**：今天页先显示「今天的课」，再是导入区。还没收下材料（或还没看过引导）时，导入区是三步引导 + 「拍照导入 / 录音导入 / 课件导入」三个主按钮（图片：拍照 / 相册；语音：选择录音；PPT：选择课件），下方是「查看演示效果」；收下并看过引导后换成「再导入一节课的材料」三个快捷按钮和「没有材料？先用演示材料体验」。我的页保留「AI 导入 · 图片 / PPT / 语音」整页入口。整理完的当天，今天页靠上会多一条成功说明：演示材料写「演示完成 · AI 整理了 N 个知识点，M 条复习计划」，并带「查看效果 / 导入材料」；真实材料写「导入完成 · 已整理 N 个知识点，M 条复习计划」，并带「查看知识点 / 开始复习」。
- **途中就定位**：三步走（看材料 → 找重点 → 排计划），不等全部结束才出结果；「讲到两次以上的、被圈住的、
  老师加重语气的那几句」是它的判断口径，14 处分布在语音 5 处（0:00–44:00）、照片 6 处（p.3–p.16）、课件 3 处（第 4/7/13 页）。
- **不需要你整理**：重点直接写进时间轴（带秒/页），计划排进今天与复习，缺的那句变成「补拍 p.9」这种具体动作；
  收下后回今天，靠上一条可关的说明，不弹窗、不让你复制粘贴。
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
2. **出处必须逐字**：要求 `citations[].quote` 是该材料里逐字连续的一段，长度为规范化后 6–60 字；服务端去掉空白与标点后做**整段**子串
   匹配，**对不上就丢**并返回 `dropped` 计数；前端拿到结果后按同一规则再核一遍（双保险，防止服务端被改）。
   页脚只写「出处 N 条 · 逐条对照原文」；有丢的写「有 M 处引文与原文对不上，已略去」。
3. **降级会说清楚**（评审第 5 条）：答不出来时不装成 AI 答的 —— 顶部一块说明写「AI 服务没连上：下面是拿这一讲的本地材料找的」，
   并给「重试连接」。四级里只有本地那一级会说这句话，其余三级页面一致：

| 情况 | 页面表现 | 答案来源 |
| --- | --- | --- |
| 服务在、凭据在、上游正常 | 正常答，逐条出处 | 服务组织句子，出处逐条核对 |
| 服务在但上游 5xx / 超时（前端约 14s；服务端上游默认 15s） | 顶部明确提示已改用本地材料，并给「重试连接」 | 本地三字窗，命中即答 |
| 服务整个不在（或以 `file://` 打开页面） | 顶部明写「AI 服务没连上 · 本地材料」+「重试连接」 | 本地三字窗（仅限当前浏览器已读入的材料；OCR/ASR 资源探测在 `file://` 下不保证可用） |
| 本地也检不到 | 「这一讲的材料里没有提到」，并给「也许你想问」 | 不猜 |

   答完还摆 2–3 条「接着问」的**完整问句**（从这次答的出处与待确认里挑），点一下就是下一轮 —— 不假装多轮上下文。

**界面与源码都不外露引擎名与凭据**：面板叫**问这一讲**，副标题「只看这一讲的材料」；DOM 属性是
`data-src="remote|local|fallback"`，写的是「答案从哪来」，不出现端点、模型名、凭据。服务端文件叫 `tools/qa_service.mjs`，变量是 `SHIKE_QA_*`，
凭据放在 `.secrets/credential`。理由很直接：答案可信靠的是出处，不是靠背后接了什么；
把这一层藏起来，评审看的就是材料里的东西。内部设计（提示词规则、校验实现、降级阶梯）见
[docs/qa-design.md](docs/qa-design.md)，README 只留产品口径。

**凭据只在服务端**：`tools/qa_service.mjs` 按 `SHIKE_QA_KEY` 环境变量 → 命令行 `--key=` → `.secrets/credential` 文件的顺序读取（`.secrets/` 已进 `.gitignore`）；浏览器源码里没有任何凭据，服务端日志只写「已加载 / 未配置」，不回显任何形态；页面 DOM、localStorage、`window` 里都查不到明文（`web_check_ask.mjs` 逐项断言）。

```powershell
# 起服务（同一个端口既发页面又答问题；默认且固定 127.0.0.1:8791）
node tools/qa_service.mjs
# 打开 http://127.0.0.1:8791/（推荐且受支持）；file:// 只适合静态查看，不保证麦克风、OCR/ASR 或问答服务可用

# 只跑问答的自检（mock 模式，不打上游；使用测试沙箱端口 8794，不占用 8791）
node tools/web_check_ask.mjs        # 正常路径定义 17 项；是否通过以末尾汇总和退出码为准
```

> **端口固定为 8791**：`tools/serve.ps1` 会先探 `/api/health`（要求 `name === "shike"`）和首页 `<title>`，
> 确认 8791 返回的真是拾课；被别的项目占了就直接报出占用者的首页标题并停下，不会假装成功，也不会自动换端口。
> 8787 上出现别的项目与拾课无关——请把地址栏改成 `http://127.0.0.1:8791/`。老标签页残留用 `Ctrl+Shift+R` 硬刷新
> （页面已发 `Cache-Control: no-store`）。查占用者：
> `Get-NetTCPConnection -LocalPort 8791 -State Listen | ForEach-Object { Get-Process -Id $_.OwningProcess }`。

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `SHIKE_QA_KEY` | 未设置 | 凭据来源 1（最高优先级；随后才看 `--key=`，再回退到 `.secrets/credential`） |
| `SHIKE_QA_BASE` | `https://desktop-p7h5ufc.tail1d371c.ts.net/v1` | 兼容 /v1 的端点 |
| `SHIKE_QA_ENGINE` | `Qwen4-35B-A3B` | 服务端用的引擎名（只在服务端出现） |
| `SHIKE_PORT` | `8791` | 监听端口；默认与正式文档使用 8791，自动化测试可覆盖它做端口隔离；不读取通用的 `PORT` |
| `SHIKE_QA_MOCK=1` | 关 | 不打上游，返回构造好的答案（含一次「引文造假」用例） |

`node tools/web_check_ask.mjs` 断言的正是这套机制：在线时带出处、编造的引文被略去且页面如实说明、
服务不在时改用本地材料且外观一致、DOM / localStorage 里查不到明文凭据、全程 0 JS 异常。

| 真服务上的一句（约 3 秒），界面上只有材料与出处 | 夜间下的同一屏 |
| --- | --- |
| ![](web/shots/ask.png) | ![](web/shots/ask-night.png) |


| 桌面窗口 1910×915 | 上课堂面板 |
| --- | --- |
| ![](web/shots/desktop.png) | ![](web/shots/sheet.png) |

网页版当前仍可点通的主链路：复习到期卡翻面打分（「有点难」留在本盒不升盒）→ 上课堂**真拍一张**板书
（`capture` → 缩到 900px → 在停下的位置钉锚点，待同步 +1）→ 换设备（**复制接力链接**、在另一台打开先预检再「接上」；
包体积、网络三档、导出 Markdown）。原网页版「交接卡 → 待确认采纳 / 改到别处 / 删掉 → 撤销」这条流程随第三屏改为「知识点」后不再有独立主屏；
内核、数据与安卓端待确认页都还在（见 §7）。

**网页版**的诚实边界（评审之后收窄了两轮）：网页版的拍照、录音（`MediaRecorder`，按需录单段最长 60 秒，可试听/转文字，保存只留文字不落盘原声）、接力链接都是真的；
**OCR 与 ASR 也已接真引擎，但都在浏览器里本机跑**（Tesseract / Vosk），所以第一次用要等模型加载、认错字要自己改；
`.pptx` / `.docx` 的正文也已能读（浏览器自带解压 + 读 OOXML，不引第三方库、不上传），旧版 `.ppt`、PDF、`.key` 仍读不了
（页面上逐份写明是哪一份、为什么读不了）。多设备仍是「一台设备出链接、另一台打开」，不是自动云同步。
**安卓端不接真实相机/麦克风**：三个记录入口明确标「演示」，只写示例课，不申请权限（见 §7）。

### 本机识别：OCR、ASR、课件正文都是真的（可复跑）

| | 引擎 | 模型 / 体积 | 跑在哪 |
| --- | --- | --- | --- |
| 照片认字 | Tesseract.js 5.1.1（WASM） | `chi_sim` + `eng`（best_int，共约 4.7 MB） | 浏览器 Worker，本机 |
| 录音听写 | vosk-browser 0.0.8 + Vosk small-cn 0.22（WASM） | `model.tar.gz` 41.8 MB（由 `vosk-model-small-cn-0.22.zip` 重打包） | 浏览器 Worker，本机 |
| 课件正文 | 浏览器原生 `DecompressionStream` + 自读 OOXML | 0（无模型、无第三方库） | 浏览器主线程，本机 |

- 资产在 `web/vendor/ocr`（约 21 MB）与 `web/vendor/asr`（`vosk.js` 5.8 MB + 模型 41.8 MB），**不上传、不需要 key**。
  `node tools/get_models.ps1` 可重新下载（走 hf-mirror，约 1 分钟；`alphacephei.com` 原站限速到 ~6 KB/s，别用）。
- 流程：选文件 →「开始整理」→ 照片走 `prepare()`（灰度 + Otsu 二值化 + 限宽 1400）再 OCR；
  录音走 `decodeAudioData` → 16k 单声道 → Vosk 每 0.5 s 一块，末尾补 1 s 静音收句；每块音频都等 worker 回包，全部到齐才收口（不会只听第一句），每个收句结果单独成行；
  `.pptx` 读 `ppt/slides/slideN.xml`（按页号排序，按段落拼行）、`.docx` 读 `word/document.xml`；
  三类都按行/句切成「能对上出处」的重点（出处写「照片 · 第 N 行」「录音 · 第 N 句」「课件 · 第 N 行」）。
- 读不出来时逐份说清原因，不笼统报错：旧版 `.ppt` → 提示「另存为 .pptx 再导入」；PDF → 提示「还没解析，可先转成 .pptx / .docx」；
  全是图片的课件 → 「这份课件里没有文字；要重点请拍下来再导」；OCR 空结果 → 才是「照片太糊或太暗」；录音解码失败 → 明确提示格式不支持或文件损坏，并建议转成 M4A / MP3 / WAV。
- 导入页支持把文件直接拖进来；照片、录音和课件都可多选。录音接受 WebM / M4A / MP3 / WAV / FLAC / Opus 等浏览器能解码的格式，AMR 等浏览器解不了的会逐份说明原因。
- 课内「记一条」可按需录一句（单段最长 60 秒）：录完可当场「试听」或「转文字」，保存时把转写和时长记入笔记；不保存原声，关闭面板后录音对象即释放。
- 收下之后，识别文字进 `state.ingest.texts`，同时进搜索索引与「问这一讲」的材料池（`照片文字` / `录音转写` / `课件文字` 三类），
  所以可以拿板书或课件上的字去问这一讲。
- 自检：`node tools/web_check_rec.mjs` 当前定义正常路径 **47 项**（测试沙箱端口 8793）；新增 3 条断言后的最新复跑为 **47/47 passed**。此前 44 项是新增断言前的历史口径。素材是随项目生成的 `web/shots/fixtures/`
  （`ocr-board.png`、`asr-phrase.wav` 用 `tools/_rec_fixtures.py`；`asr-two.wav` 是同一句念两遍、间隔 1 秒静音的长录音回归素材；`deck-sample.pptx`、`deck-empty.pptx`、`doc-sample.docx` 用 `tools/_doc_fixtures.py`；
  音频用 Windows 中文语音合成，不联网）。
- 三张现成的图：`web/shots/ingest-real.png`（选了两份材料）、`web/shots/ingest-real-done.png`（认出 135 字、9 处出处）、
  `web/shots/ingest-real-plan.png`（结果页底部：「收下，去今天」/「重新导入」，两个入口都在结果页里，不用退回原页面）；
  课件的三张：`ingest-deck.png`（选了一份 .pptx）、`ingest-deck-done.png`（认出 115 字、出处写「课件 · 第 N 行」）、
  `ingest-deck-mixed.png`（一份 .pptx + 一份 PDF：读得出的照常出重点，读不出的那一栏写清「PDF 还没解析」）。
  可由 `node tools/web_shots_rec.mjs` 重跑生成；本轮未重新出图时不把这些 PNG 写成当前验收证据。

> 诚实的限制：Vosk small-cn 会听错专名（例句里「拉格朗日」听成「拉个往日」），只按句标出、不改写；
> OCR 约 1.5 s/张、板书清楚时把握 89%，草书/花体认不了；课件只取文字节点（图表、SmartArt、备注页、图片里的字读不到），
> 旧版 `.ppt` / PDF / `.key` 没有解析器 —— 页面上写明是哪一份读不了、为什么，而不是假装读过。

---

## 1. 界面（安卓客户端）：五个屏 + 三个弹层

底部是通栏五格手机标签导航（组件名 `CapsuleNavBar`，选中项用蓝色强调，待确认/复习显示角标，并自动避让系统导航区），对应计划书里"三处断裂"的每个修复点。
（网页版换成 iOS 式底部标签栏 + 顶部灵动岛：五格仍在，但第三格是「知识点」，安卓端第三格仍是「待确认」；见 §0 与 `docs/ui-redesign.md`。）

| 今天 | 时间轴 | 待确认 | 复习 | 我的 |
| --- | --- | --- | --- | --- |
| ![](docs/screenshots/shot-today.png) | ![](docs/screenshots/shot-timeline.png) | ![](docs/screenshots/shot-check.png) | ![](docs/screenshots/shot-review.png) | ![](docs/screenshots/shot-device.png) |

（上面这批图是 `ScreensShotTest` 用 Robolectric 直接渲染出来的，见 §5.1；改完界面重跑即可更新。）

| 屏 | 文件 | 做了什么 |
| --- | --- | --- |
| **今天** | `ui/screens/TodayScreen.kt` | 一页纸式的今日卡：停在哪儿、三个**演示**记录入口（拍/说/记，不打开相机或麦克风）、首次看懂卡、仅本讲本地问答入口、课后续页卡、待办与检查提示。 |
| **时间轴** | `ui/screens/TimelineScreen.kt` | 按课堂时间排列的记录流，每条带**证据胶囊**（`00:42:15 · P12`）；点击胶囊跳页；低/中把握段用线型与“需要确认 / 建议复核”文字同时标注，不只靠颜色。 |
| **待确认** | `ui/screens/CheckScreen.kt` | 第三态清单：没听清、可能缺页、位置待确认等条目，每条可“无误 / 跳过 / 改一下”；不假绿灯。 |
| **复习** | `ui/screens/ReviewScreen.kt` | 到期卡翻面自测（想不起来 / 想起来了），按记忆节奏安排；演示时钟固定，复习页至少有一张到期卡；保留 `verifying` 中间态（答题不改到期时间，等查证）。 |
| **我的** | `ui/screens/DeviceScreen.kt` | 本机标识、三档网络切换（在线 4G / 弱网 / 离线，实时影响同步判定）、时基档位、跨设备合并预演、接力包生成与导出（界面标明“本地演示规则 / 演示占位”）。 |

弹层：`InputSheet`（语音/待办录入，`Dialog` + 自动聚焦）、检查项的处置、「我的」页的合并/裁决确认。

设计取向沿用计划书：**克制的纸面质感**（`ui/theme/Palette.kt`：暖纸底 `#F7F5EF`、墨黑 `#17191C`、强调蓝 `#2F6BF6`、苔绿 `#1E7A5C`），9 个自绘矢量图标（`ui/icons/ShikeGlyph.kt`，不引第三方图标库），
把握程度用**线型 + 文字**同时表达（听得清楚 / 建议复核 / 需要确认），不再把权重、置信百分比和盒号当正文数字丢给用户。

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
  屏只读 `ShikeUiModel`，因此没有一处界面自己算业务。每次落盘先开一个写批次（`beginWriteBatch`），失败会记到
  `files.lastWriteError`，再由顶部横幅和设置提示露出，而不是静默丢失。
- **持久化**：`AppFiles`（`filesDir/shike`）四份文件——`scene.continuum`（现场，走 `SceneCodec` 的 JSON）、
  `cards.txt`（复习卡）、`ops.txt`（操作日志）、`checks.txt`（核对结果）；后三者是 `\u001F` 分隔的"账本"文本
  （用户输入里不会出现该字符，所以不必转义）。写入先写临时文件再重命名，避免半份文件。启动时读，损坏/读失败时回落演示数据并保留错误提示，不覆盖坏档。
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
.\gradlew.bat :app:testDebugUnitTest    # 82 个用例（11 个测试类）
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
ScreensShotTest 7  Robolectric 渲染五屏 + 1000 段首屏 + 演示状态至少一张到期卡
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
# 截图脚本默认打开 http://127.0.0.1:8791/ ；8791 上没有服务时会自动启动，已有服务则复用，
# 被别的项目占用会直接失败（不会改拍别的页面）。
node tools\web_shots.mjs     # 五屏 + 六模块二级页 + 夜间 + 桌面端 + 翻面态 → web/shots/*.png
node tools\web_shots_ingest.mjs  # AI 导入四步 + 计划页 → web/shots/ingest*.png / today-after.png
node tools\web_check.mjs     # 正常路径 181 项交互断言（静态 check 调用总数 182；含时钟、知识点、快捷导入、课表、跨讲摘要搜索、1000 段时间轴、刷新不丢、焦点循环、底部操作条不遮正文）
node tools\web_check_ask.mjs # 17 项问答断言（静态 check 调用总数 18；脚本自起 mock 服务，测试端口 8794，不占 8791）
node tools\web_check_rec.mjs # 47 项识别断言（静态 check 调用总数 48；Tesseract OCR / Vosk ASR / 结果页直接重新导入，测试端口 8793）
node tools\web_check_lifecycle.mjs # 录音/导入生命周期 12 项断言
node tools\web_check_timetable.mjs # 65 项课表断言（多来源导入、图片本机 OCR 自动生成、原文保留与逐行补、AI 自动/手动补全、漏行保护并直接生成与恢复、XLSX、节次默认作息、逐行校验、撤销、学期按周、周课表网格与课程明细折叠、今天页联动、旧数据迁移、file:// 借本机 OCR 资源；自起 8795/8796 服务）
node tools\web_shots_rec.mjs # 识别流程出图（ingest-real*.png；从 8791 打开）
python tools\montage.py      # 五屏拼成 web/shots/all.png（README 首图）
```

> 说明：网页自检数量按脚本正常路径断言统计（`web_check.mjs` 181 项、问答 17 项、识别 47 项、生命周期 12 项、课表 65 项；除生命周期外，其余四个脚本各自另有 1 个异常路径 `check(false)` 兜底调用，静态调用总数为主自检 182、问答 18、识别 48、课表 66）。主脚本当前已包含 Today 快捷导入、知识点屏、多课程课表、刷新恢复、坏 JSON 保护、录音与导入取消竞态等断言；问答/识别脚本也分别覆盖降级、凭据不泄漏与本机 OCR/ASR/课件导入。实际是否通过以命令末尾汇总为准。安卓端项目 wrapper 最近一次强制复跑为 11 个测试类、82 个用例、0 失败。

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
  app/src/test/     9 个 core 测试类（74 例）+ app/LaunchSmokeTest（1 例）+ app/ScreensShotTest（7 例）
web/                   网页版（无构建）：index.html · css/shike.css · js/{core,data,app,recog}.js · shots/ 截图输出（五屏 + 二级页 + 问这一讲 + AI 导入四步 + 识别真实结果 + 夜间 + 桌面 + 拼图 all.png）
  vendor/ocr/          本地 OCR 资产（Tesseract.js 5.1.1 + chi_sim/eng，约 21 MB，可 `node tools/get_models.ps1` 重下）
  vendor/asr/          本地 ASR 资产（vosk-browser + Vosk small-cn 模型 41.8 MB）
docs/screenshots/     五张手机版式截图（今天/时间轴/待确认/复习/我的；Robolectric 渲染，可随时重出）
shike-android/docs/core-api.md 内核 API 契约（README §2 为摘要；docs/source-package.md 另述打包与测试依赖）
docs/ui-redesign.md   网页版重做的设计规则（取色、字阶、圆角、栅格、五屏构图、与参考图的取舍）
docs/source-package.md Android 源码包的打开、构建与测试依赖说明
docs/ui-simplicity.md 界面减法：三类信息怎么分、五屏「原→现」、留下的四条纪律
docs/review-response.md 评审 10 条问题的逐条回应（做了什么、没做什么、怎么复跑）
docs/contrast-check.txt 小字与正文的 WCAG 对比度实测（全部 ≥ 4.5:1）
tools/                build.ps1（本机构建封装）· install_sdk.ps1 · fetch_sdk.mjs
                      qa_service.mjs（问答服务，唯一持有凭据的地方；默认固定 8791）
                      shike_server.mjs（截图为 8791 检查/复用/启动拾课服务，拒绝别的项目）
                      web_shots.mjs（CDP 出图，从 8791 加载）· web_shots_ingest.mjs（导入流程出图）· web_shots_rec.mjs（识别流程出图）· shot_url.mjs（按 URL 出图，验「8791 是不是拾课」）· web_check.mjs（正常路径 181 项；静态调用 182）· web_check_lifecycle.mjs（录音/导入生命周期 12 项）· web_check_ask.mjs（问答 17 项，测试端口 8794）· web_check_rec.mjs（识别 47 项，静态调用 48，测试端口 8793）· web_check_timetable.mjs（课表 65 项，静态调用 66，测试端口 8795/8796）· get_models.ps1（重下 OCR/ASR 资产）· montage.py（拼图）
.secrets/credential    服务端凭据（已 gitignore，不进库）
plan_dump.txt         《拾课》项目计划书正文文本（写代码时的对照源）
.toolchain/           JDK 21 · Gradle 8.13 · Android SDK 35（约 1.4 GB，可删可重装）
```

---

## 7. 已知限制（诚实清单）

- **安卓端识别仍是演示置信度**：`Segment` 的置信度字段由演示数据注入，真机上需要接 `SpeechRecognizer` / ML Kit，
  接口已留好（`Quality.segmentConf` 只吃 `avgLogProb` 与 `noSpeechProb` 两个数）；**网页版**的 OCR（Tesseract）与 ASR（Vosk small-cn）是真引擎，本机 WASM 跑。
- **安卓端三个记录入口是演示入口**：拍一页 / 说一句 / 记一条只写这场示例课，不打开相机或麦克风，不申请运行权限；
  真实拍照、录音、本机 OCR/ASR、接力链接、Today 快捷导入、知识点屏与多课程课表目前只在网页版。安卓的搜索、课程库、报告、设置、垃圾箱五个二级页也尚未做（合并预演与接力包标「演示占位」）。
- **跨设备同步走同进程的双设备模拟**：`Sync`/`SceneMerge` 的内核是真的，传输层（局域网或蓝牙）未实现。
- **账号、云备份、多现场管理**未做（计划书 V1.0 范围之外）。
- 网页时间轴采用固定批次渲染（先 8 段，滚到底自动加载下一批），并用 `content-visibility` 做浏览器级离屏跳过；`web_check.mjs` 含 1000 段首屏只画 8 段的断言（当前正常路径共 181 项）。安卓 `LazyColumn` 也有 1000 段 Robolectric 用例，项目 wrapper 强制复跑的 82 个单测全部通过。两者都不是逐项回收 DOM 的完整虚拟列表。
- 网页版**会持久化**（`localStorage`，v2 快照），也能真拍照、真录音（按需，单段 60 秒，转文字不存原声）、真接力链接、真本机 OCR / ASR、真读 `.pptx` / `.docx` 正文；不做的只剩自动云同步与旧版 `.ppt` / PDF 文字解析。
  识别会认错：Vosk small-cn 听错专名（「拉格朗日」→「拉个往日」），OCR 对草书/花体无能为力——结果页标「机器识的，错字按原文改」。
- **往讲搜索只到摘要级**：当前讲可全文搜；往讲只存可搜索摘要（完整历史正文还在原设备），不假装跨设备拿到全文。安卓没有搜索。
- **无障碍还有边界**：弹层已实现 Tab 循环、Esc 关闭和关闭后焦点恢复（`web_check.mjs` 有断言）；顶栏四个按钮的中文标签是真实 DOM 文本，
  不再依赖 CSS 伪元素，但屏幕阅读器未做实机验证；时间轴卡片没有 `aria-live` 播报。
- **时间轴是分批渲染而非完整虚拟列表**：网页先画 8 段、滚到底自动续 8 段；源码含 1000 段首屏断言（当前正常路径共 181 项）。安卓 `LazyColumn` 也有 1000 段首屏用例，项目 wrapper 强制复跑为 82/0。未做逐项 DOM 回收，也未做万条级/低端真机 benchmark。
- **网页版当前第三屏是「知识点」**：原「待确认」主屏让位后，待确认的逐条处理（采纳 / 改到别处 / 删掉）与垃圾箱当前没有独立主界面入口；待确认数据、弹层代码与安卓端待确认屏仍保留。
- **知识点不是云端生成**：只列已导入材料，来源为本机 OCR / ASR / PPT（`.pptx` / `.docx`）正文提取；排序按来源、来源文件、页 / 秒位置，不调用云端模型，不改写原文，演示材料标「演示」。
- **多课程课表是独立管理页**：支持手动添加、多来源导入（CSV / XLSX / JSON / ICS / HTML / TXT / 图片本机 OCR / 粘贴 / 公开链接）、学期按周显示、周课表网格（点「课程明细」展开列表改删）、判重、本机保存与 JSON 导出。图片识别能填齐时直接生成课表；缺地点/时间或有一格多门课时自动把识别文字交给本机问答服务，按默认作息把节次补成钟点、按节次拆行后直接写入，完成后仍可一键撤销，失败则保留原文和可编辑草稿。今天页会按学期周显示当天的课（正在上 / 下一节，点一行进课表），但仍不联动当前讲 / 复习，安卓端没有。
- **截图不能替代源码验收**：当前版五屏与二级页截图在 `web/shots/`，由 `node tools/web_shots.mjs`（默认输出 `web/shots/`）从固定 8791 服务生成，脚本逐张做标题/PNG/状态检查；导入/录音流程与识别流程的专用截图脚本 `node tools/web_shots_ingest.mjs`、`node tools/web_shots_rec.mjs` 另出流程截图。主界面 17 张图与流程截图均已留档，主交互自检脚本也包含这些功能的断言（见 §5）。
  真实文件 / 真服务仍需按命令复跑；没有跑过的命令不要写成已通过（首次引导已补，见 [docs/review-response.md](docs/review-response.md)）。
- **问答仍是单轮的**：每次只带这一讲最多 6 条材料，不带对话历史（服务端 `/api/ask` 无状态）；
  「接着问」靠的是把建议写成完整问句，不是把上一轮答案喂回去。也不做流式输出：14 秒还没答就降级到本地检索，并明示降级。
- **问答服务只够本机演示**：默认监听 `127.0.0.1:8791`，同一 IP 每分钟最多 30 次；可用 `HOST` / `SHIKE_PORT` 覆盖监听地址和端口，但非回环监听会强制要求 `SHIKE_QA_ACCESS_TOKEN`，并校验 Origin。凭据按 `SHIKE_QA_KEY` → `--key=` → `.secrets/credential` 读取，文件不进库；真要上公网仍需 HTTPS、账号配额、密钥管理和发布安全审计。
- Release 未配置签名与混淆（`isMinifyEnabled = false`），比赛演示用 debug 包。
