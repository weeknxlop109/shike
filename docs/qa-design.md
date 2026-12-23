# 「问这一讲」内部设计

> 对外文档（README）只讲产品口径：一个只在这一讲里找答案的入口。
> 这份说明写实现，给维护的人看。**界面与源码里都不出现这些词**，所以这里统一用
> 「端点 / 引擎 / 凭据 / 组织句子」这类中性说法。

## 1. 一句话

材料 → 挑几条 → 交给端点上的一句话服务组织答案 → 逐字核出处 → 核不上的丢掉 → 端点不可用时改用本地材料，并在页面上明确说明。
**答案永远只来自这一讲**；正常与降级都标清来源，不在界面上伪装成同一种能力。

```text
web/js/app.js (qaDocsFor / qaAsk)
   │  POST /api/ask  {question, docs:[{id,kind,meta,go,text}]}
   ▼
tools/qa_service.mjs
   ├─ auditCitations()  服务端核一遍（对不上就 dropped）
   └─ composeAnswer()   拼 CONTEXT → 端点 /chat/completions（Bearer 凭据）
   ▼
{ok, answer, citations, dropped, insufficient}
   │
   └─ 前端 qaQuoteOk() 再核一遍（双保险）
```

## 2. 材料怎么挑（`app.js` 的 `qaDocsFor`）

材料来自内核的同一份索引（转写段、待办、疑问、记忆卡、待确认、讲次），每条带 id：

| 前缀 | 含义 | 点击后跳 |
| --- | --- | --- |
| `seg:N` | 第 N 段转写 | 时间轴该段 |
| `card:N` | 第 N 张记忆卡 | 复习该卡 |
| `q:N` | 第 N 条疑问 | 时间轴该疑问 |
| `todo:N` | 第 N 条待办 | 时间轴该待办 |
| `cal:N` | 第 N 件待确认 | 待确认该条 |
| `lec:N` | 讲次摘要 | 课程库并展开该讲 |

打分用内核同一套三字窗（`askGrams`），停用词表 `ASK_STOP` 里是「为什么 / 是什么 / 怎么 / 这个 / 那个 / 这一讲」这类虚词 ——
两字窗会把它们当成命中（问「δ–ε 为什么」能配上一张讲柯西条件的卡，实测过）。

规则：
1. 命中条数多的优先，取前 6 条；
2. **一条都没命中**时给 3 条（让服务知道「这一讲还有什么」，才敢说没有）；
3. 命中不足 3 条时补别的材料到 3 条；
4. 问句有效三字窗不足 2 个 → 直接回「问得再具体一点」，不走服务。

上限：单条材料 420 字、最多 8 条（服务端还会再掐一次）。

## 3. 怎么让它只答材料（`qa_service.mjs` 的 `SYSTEM`）

提示词六条，核心是 1、3、4：只依据 CONTEXT；引用必须逐字；不够就 `insufficient: true` 说「材料里没有」。
输出强制 JSON（`response_format: json_object`），`temperature: 0.2`，`max_tokens: 500`。
上游返回若是 ```json 包裹的，剥掉围栏再 parse。

## 4. 出处怎么核（双保险）

规范化 `norm()`：去掉所有空白 + 中英标点（`，。、；：！？,.;:!?"'「」『』（）()《》【】-—–~…`）。
判定：引文规范化后必须为 **6–60 字**，且 `norm(材料原文).includes(norm(引文))` 对**整段引文**成立；不再只取前 20 字。

- **服务端** `auditCitations()`：逐条核，保留 `kept`，其余进 `dropped` 并给原因（「引文太短（至少 6 个字）」「引文太长（最多 60 个字）」「没有这条材料」「引文在该材料里找不到」）。
- **前端** `qaQuoteOk()`：拿到结果后按同一规则再核一遍（6–60 字、整段归一化子串匹配）—— 防的是服务端被替换/被改，前端不认它的结论。
- **兜底抹除** `redact()` / `qaRedact()`：万一上游把凭据回显进正文或错误里，渲染前再抹一遍（正则 `sk-[A-Za-z0-9_\-]{6,}` 与整串替换）。

## 5. 降级阶梯（页面可见）

| 情况 | 内部行为 | 页面 |
| --- | --- | --- |
| 端点正常 | 走 `/api/ask` | `data-src="remote"`，页脚「出处 N 条」 |
| 端点 5xx / 超时（前端约 14s；服务端上游默认 15s） | catch 后走 `askReply()` | 顶部提示「AI 服务没连上：下面是本地材料里找的」，给「重试连接」；答案卡 `data-src="local"` |
| 端点整个不在 | 同上一行 | 同上，开头明示「本地材料」 |
| 本地三字窗也不达标 | 不再猜 | 「这一讲的材料里没有提到」+「也许你想问」 |

**降级必须可见**：答案的可信度仍来自出处，但用户有权知道这一次是服务组织的一句，还是本地材料检索；面板顶部说明与答案卡 `data-src` 同时标出来源。
`qaProbe()` 每次打开面板探一次 `/api/health` 并校验 `name === 'shike'`，结果存 `state.qa.status`，同时驱动顶部提示与重试按钮。

`?nolive=1` 可把前端固定成「只用本地材料」，给离线演示与自检用。

## 6. 凭据管理与访问边界

- 上游凭据来源优先级：`SHIKE_QA_KEY` 环境变量 → 启动参数 `--key=` → `.secrets/credential` 文件（已 `.gitignore`）。
- 正式服务只监听 `127.0.0.1:8791`（拾课固定端口；8787 留给别的项目）。浏览器 API 只给 `SHIKE_QA_ORIGINS` 白名单内的来源（默认 `http://127.0.0.1:8791`、`http://localhost:8791`、`null` 即 `file://`）返回 CORS 头，不再使用 `*`。正式启动不读取通用的 `PORT`；问答/识别专项自检会显式使用 8794/8793 隔离端口。
- 若 `HOST` 不是回环地址，启动时强制要求 `SHIKE_QA_ACCESS_TOKEN`；`/api/*` 非本机无令牌会返回 401，请求来源不在白名单会返回 403。前端本地页面默认不带令牌，远程访问请在受控反向代理处注入鉴权，不要把无令牌的服务直接暴露公网。
- 限流：同一 IP 每分钟 30 次（内存计数器）。
- 日志只写「凭据 已加载 / 未配置」，**不打任何形态的凭据**；`/api/health` 只回 `{ok, name, ready}`。
- 错误信息经 `redact()` 后才回给前端。

## 7. 接口

```text
GET  /api/health                  → {ok:true, name:"shike", ready:bool}
POST /api/ask   {question, docs}  → {ok, answer, citations[], dropped, droppedReasons[], insufficient}
                                   citations[i] = {id, kind, meta, go, quote}
```

错误码：`BAD_QUESTION` / `BAD_BODY` / `NO_CONTEXT` / `NO_CRED` / `RATE` / `TIMEOUT` / `UPSTREAM` / `ORIGIN` / `AUTH`。

## 8. 自检（`tools/web_check_ask.mjs`，17 项）

`SHIKE_QA_MOCK=1` 起一个不打上游的服务：问句含「注入」时故意混一条不存在的引文，用来断言「会被略去，且页面只说已略去」。
四组断言：

1. 面板标题、开场、答案卡、页脚不含实现细节（`FORBID` 正则；这份脚本保留那些词，因为它的职责就是确认它们不出现）；
2. 出处 ≥2 条且引文可见、点「去原处看」能跳；
3. 注入用例：`data-drop="1"`、页面出现「已略去」、编造那句不出现；
4. 全程 0 JS 异常、DOM / localStorage / `window` 里没有凭据。
5. `test_ask_service.mjs` 覆盖引文完整匹配与 CORS/令牌边界（如脚本存在则一并运行）。

真服务上可另跑 `node tools/test_ask_service.mjs`（会访问固定 8791，看耗时与出处条数）；本轮未执行时不要把结果写成已通过。

## 9. 换端点 / 换引擎

```powershell
$env:SHIKE_QA_BASE   = 'https://your-endpoint/v1'
$env:SHIKE_QA_ENGINE = 'your-engine-id'
$env:SHIKE_QA_KEY    = '...'
node tools/qa_service.mjs
# 正式页面与问答固定在同一端口：http://127.0.0.1:8791/
# web_check_ask.mjs 会自起 mock 服务到隔离端口 8794，不占用 8791
```

要求端点兼容 `/chat/completions`（`messages`、`response_format: {type:'json_object'}` 可被忽略）。

## 10. 没做的

- **多轮**：不带历史 —— 多轮会把「自己上一句」当成依据。
- **流式**：不做 token 流，一次返回 JSON（出处要用完整句子去核）。
- **鉴权与配额**：默认回环部署无需登录；非回环监听必须配 `SHIKE_QA_ACCESS_TOKEN` 并校验 Origin，仍有内存限流。上公网还需 HTTPS、账号配额与密钥管理。
