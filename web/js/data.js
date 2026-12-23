/**
 * 演示数据：与安卓端 core/Seed.kt 的同一场课（S-0712 · 高等数学 · 第 7 讲）。
 * 时间一律用「相对录音起点」的毫秒数，界面再格式化成 mm:ss —— 和内核保持一致，
 * 不要在这里直接塞「22:00」这种字符串，否则跨设备合并、比对时刻时就对不上了。
 */
window.SHIKE_DEMO = (function () {
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  return {
    course: { title: '高等数学', session: '第 7 讲 · 微分中值定理', venue: 'S-0712' },

    // 时基：声学档（听到提示音），conf 直接给界面用，why 是给用户看的解释
    clock: {
      conf: 0.99,
      tier: 'acoustic',
      lagMs: 1200,
      why: '在预期位置前后 2 s 内听到了提示音（相关度 1.00），此刻的时刻按声学对齐。',
    },

    scene: {
      // 演示现场固定从 2026-12-10 08:00 开始（周四），与安卓 Seed.kt 同一口径。
      startedAt: new Date(2026, 11, 10, 8, 0, 0).getTime(),
      durationMs: 46 * MIN,
      pageCount: 18,
      covered: 10,      // 照片实际覆盖到的页数（含锚点之外补拍的）
      endMs: 34 * MIN,      // 停下的位置：p.12 的 34:00
      currentPage: 12,
      segIndex: 5,
      weakAnchors: 2,
      doneAtMs: 34 * MIN,
    },

    // 7 个锚点：图上页码 → 时刻
    anchors: [
      { tMs: 0, page: 3, conf: 0.99 },
      { tMs: 10 * MIN, page: 5, conf: 0.99 },
      { tMs: 20 * MIN, page: 7, conf: 0.99 },
      { tMs: 22 * MIN, page: 9, conf: 0.30 },
      { tMs: 30 * MIN, page: 10, conf: 0.99 },
      { tMs: 34 * MIN, page: 11, conf: 0.77 },
      { tMs: 40 * MIN, page: 11, conf: 0.88 },
    ],

    // 5 段连续覆盖 0–46:00；第 3、5 段是低置信段
    segments: [
      { id: 's0', startMs: 0, endMs: 10 * MIN, text: '引入：从罗尔到拉格朗日', conf: 0.92, pageTurn: true },
      { id: 's1', startMs: 10 * MIN, endMs: 20 * MIN, text: '三个条件的逐条解释', conf: 0.88, pageTurn: true },
      { id: 's2', startMs: 20 * MIN, endMs: 30 * MIN, text: '（此处信号弱，后半句听不清）', conf: 0.51, pageTurn: true },
      { id: 's3', startMs: 30 * MIN, endMs: 40 * MIN, text: '两道课堂例题', conf: 0.90, pageTurn: true },
      { id: 's4', startMs: 40 * MIN, endMs: 46 * MIN, text: '（课间铃与翻页声，转写基本不可用）', conf: 0.44, pageTurn: false },
    ],

    gaps: [
      {
        kind: 'coverage',
        startMs: 0,
        endMs: 46 * MIN,
        why: '照片只覆盖 10 / 18 页（55.6%，低于 60%）：疑似缺页，缺第 4、9、13、14 等共 8 页。',
      },
    ],

    questions: [
      '为什么 ξ 必须落在开区间，端点为什么不行？',
      '闭区间可导行不行？老师说了不行，没讲原因',
      '拉格朗日与柯西的条件为什么要分两种写法？',
    ],

    // 「现在接着做」：权重 = 紧迫度 × 位置权重，按权重降序
    steps: [
      {
        title: '接着 p.13 往下看',
        detail: '停下的位置（p.12 34:00）之后没有更急的事，接力时先告诉接手的人下一步做什么；权重 1.5 × 紧迫度 1.0。',
      },
      {
        title: '补拍 p.9 的照片（这一页没拍到）',
        detail: '未完成动作，已逾期 0.2 小时；权重 1.2 × 紧迫度 1.0 = 1.2，第 2 位，前三张里它最该先做。',
      },
      {
        title: '把「ξ 在开区间」的条件抄到笔记第一页',
        detail: '未完成动作，不急着催；权重 1.2 × 紧迫度 1.0 = 1.2，第 3 位，排在前三张里相对最不紧的。',
      },
    ],

    said: '先把三个条件分清，再做题',

    // 待确认：三条来源 = 低置信段 / 疑似缺页 / 位置待确认（改版迁移）
    checklist: [
      {
        id: 'c1', kind: 'clock', timeMs: 22 * MIN, page: 9,
        titles: ['待查', '位置变了'],
        title: '这节课的时间只能算「大概」',
        detail: '手机没听到教室的提示音，有几页笔记的时间对不准。回听一下就能定下来。',
      },
      {
        id: 'c2', kind: 'clock', timeMs: 22 * MIN, page: 9,
        titles: ['待查', '位置变了'],
        title: '第 9 页是「大概第 9 页」',
        detail: '这条笔记是点屏时随手记的，没对上课件。看一眼照片，是第 9 页吗？',
      },
      {
        id: 'c3', kind: 'clock', timeMs: 34 * MIN, page: 11,
        titles: ['待查', '位置变了'],
        title: '第 11 页也是「大概第 11 页」',
        detail: '同上：这一页的时间来自手机时钟，只能算个大概。',
      },
      {
        id: 'c4', kind: 'coverage', timeMs: 0, page: 0,
        titles: ['待查', '缺页'],
        title: '有 8 页没拍到',
        detail: '照片只有 10 页，第 4、9、13、14 等 8 页没有板书。补拍这几页，这一讲就齐了。',
      },
      {
        id: 'c5', kind: 'weak', timeMs: 22 * MIN, page: 9,
        titles: ['待查', '静音段'],
        title: '22:00 那句只听到一半',
        detail: '信号弱，后半句没听清。对着录音补一句，结论就稳了。',
      },
      {
        id: 'c6', kind: 'silent', timeMs: 40 * MIN, page: 11,
        titles: ['待查', '静音段'],
        title: '40:00 之后没有可用的声音',
        detail: '课间铃和翻页声占了这一段，不能当内容用。需要的话手动记一条。',
      },
      {
        id: 'c7', kind: 'weak', timeMs: 34 * MIN, page: 11,
        titles: ['待查', '弱网'],
        title: '3 条改动还没送到平板',
        detail: '现在在弱网，改动先排着队；回到网络好会自动补发，顺序不会乱。',
      },
    ],

    // 五盒 Leitner：间隔 1/2/4/7/15 天
    cards: [
      { id: 'k1', box: 1, dueInMs: 1 * DAY, q: '罗尔定理的三个条件分别管什么？', a: '闭区间连续、开区间可导、两端函数值相等；三条缺一不可，缺连续性连最值都保证不了。' },
      { id: 'k2', box: 2, dueInMs: 2 * DAY, q: '拉格朗日与罗尔差在哪一条？', a: '只差「端点值相等」这一条：拉格朗日允许 f(a) ≠ f(b)，于是把结论从 f′(ξ)=0 换成 f′(ξ)=(f(b)−f(a))/(b−a)。' },
      { id: 'k3', box: 3, dueInMs: 4 * DAY, q: '柯西中值定理的两个函数怎么配？', a: '把两个端点写成参数曲线 (g(t), f(t))，对这条曲线用拉格朗日；g 在开区间不能取零导数，否则分母为 0。' },
      // 这一张刻意设成「已过期 2 小时」：演示里要能点开复习、翻面、打分，不能全是未来才到期的
      { id: 'k4', box: 4, dueInMs: -2 * HOUR, q: 'ξ 为什么必须在开区间取？', a: '因为结论要的是导数存在；端点只有单侧导数，令 ξ 落在端点等于偷偷用了「双侧可导」，那是没证的。' },
      { id: 'k5', box: 5, dueInMs: 11 * DAY, q: '中值定理能推出哪些不等式？', a: '把 f(b)−f(a) 写成 f′(ξ)(b−a)，再用 f′ 的上下界夹住，就是常见的不等式估计。' },
      { id: 'k6', box: 3, dueInMs: 1 * DAY, q: "柯西中值定理为什么要求 g'(x) ≠ 0？", a: '否则 (f(b)−f(a))/(g(b)−g(a)) 的分母可能为 0，结论连写都写不出来；这也保证 g 单调、可反解。' },
    ],

    todos: [
      { id: 't1', text: '把「ξ 在开区间」的条件抄到笔记第一页', meta: '课后做 · 权重 1.2', done: false },
      { id: 't2', text: '补拍 p.9 的照片（这一页没拍到）', meta: '未完成动作 · 已逾期 0.2 小时', done: false },
      { id: 't3', text: '回听 20:00 那段，确认「后半句」讲的是哪个条件', meta: '低置信段 · 待复核', done: false },
    ],

    // 多讲次：本讲（第 7 讲）有完整数据；往讲只留摘要与可搜索索引
    lectures: [
      { id: 'L7', n: 7, title: '微分中值定理', date: '周四 08:00', state: 'live', done: 0.61, cards: 6, checked: 7 },
      {
        id: 'L6', n: 6, title: '导数与微分', date: '周一 10:00', state: 'past', done: 1, cards: 4, checked: 5,
        digest: ['可导必连续，连续不一定可导：y=|x| 在 x=0 连续但不可导', '复合函数求导用链式法则：先外层再内层，别漏乘内层导数', '隐函数求导：两边同时对 x 求导，再解出 dy/dx'],
      },
      {
        id: 'L5', n: 5, title: '极限与连续', date: '周三 10:00', state: 'past', done: 1, cards: 3, checked: 2,
        digest: ['左右极限不相等，极限不存在；分段点要先看两侧', '等价无穷小：x→0 时 sin x ~ x，1-cos x ~ x²/2', '闭区间上的连续函数一定有最大值和最小值'],
      },
    ],

    devices: {
      self: { name: '本机手机', kind: '手机', online: true, sync: 0.64 },
      peer: { name: '对端平板', kind: '平板', online: false, sync: 0.88 },
    },

    // 网络档位：loss/rtt 是各档的实测口径，batchMs 决定「攒多久一批再发」
    network: 'weak',
    networkTiers: {
      online: { label: '在线 4G', loss: 0, rtt: 60, batchMs: 0, text: '每写一条立刻发出，对方几秒内就能看到。' },
      weak: { label: '弱网', loss: 12, rtt: 520, batchMs: 2000, text: '改动攒 2 秒一批再发：更稳，但对面看到会慢半拍。' },
      offline: { label: '离线', loss: 100, rtt: null, batchMs: 0, text: '完全离线：改动全部排队，界面照常可用——本机就是证据。' },
    },
    pendingOps: 0,
    handoff: null,
  };
})();

/** 「怎么看这些」：每屏只回答一个问题，用口语写，不出现术语。 */
window.SHIKE_HOW = {
  today: [
    '这一屏只放一件你该做的事：这一讲停在哪、下一步看哪里。',
    '「要带走」那一行是换设备用的：只带笔记、照片、问题，不带录音。',
    '下面「今天要做的」是你自己记下的，做完点一下会淡掉，点错了再点一次就回来。',
  ],
  timeline: [
    '这是你的课表：课程表导入入口就在这一屏最上面，第一眼就能看到。',
    '点其中一门课，会跳到这门课的知识点；想看全部再点「看全部」。',
    '课程只保存在这台浏览器里，不上传；换设备用「我的 → 备份到文件」。',
  ],
  check: [
    '这里是导入材料后整理出的知识点：来自图片、语音、PPT，每条都带出处。',
    '点任意一条，AI 会用这份材料说明它是什么；连不上 AI 时只给原文，不替你编。',
    '上面那排是来源筛选，右上角「导入材料」可以再导一批。',
  ],
  review: [
    '只复习到期的那几张，没过期的不打扰你。',
    '点开看答案，再选「记住了」或「再看一遍」，什么时候再来由它安排。',
  ],
  mine: [
    '导出只生成一个小包：停在哪、哪些没弄懂、几张卡；录音和照片留在本机。',
    '导入时先停在原地，不会自动接着播。',
    '「AI 导入」在本机识别图片、语音、PPT：整理出的重点会指回页号或秒数，放进「知识点」。',
  ],
};
