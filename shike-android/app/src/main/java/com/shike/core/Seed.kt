package com.shike.core

import java.util.Calendar

/**
 * 一份演示现场：打开 App 的第一眼就是它。
 *
 * 为什么要带**三种不完美**（低置信段 / 疑似缺页 / 位置待确认的锚点）：
 * 拾课要解决的不是「完美录音的转写」，而是「一段不完美的录音 + 不完整的课件 + 说不清的位置」
 * 里还怎么把话说清楚。一份全是 0.9 置信度的演示数据会让人以为这些机制是装饰；
 * 只有把低置信段、缺页、对不上的页码摆出来，「待确认」「待裁决」才有存在的理由。
 *
 * 数据是固定的（不随运行时间漂移），只有复习卡的到期时间相对「现在」计算——
 * 否则「今天到期」的演示卡过一天就变成过期卡，演示脚本全废。
 */
data class Demo(
    val scene: Scene,
    val segments: List<Segment>,
    val cards: List<Card>,
    val photoPages: Set<Int>,
    val questions: List<String>,
)

/**
 * 演示数据。
 *
 * 它与 [SeedTest] 里的断言是一份「可执行的说明书」：
 * 现场 id 是 `S-0712`、18 页课件、约 46 分钟、时间轴覆盖到第 12 页，
 * 序列化后必须能塞进 [Config.SCENE_MAX_KB]（4 KB）—— 演示数据自己先守住预算，
 * 才不会出现「一打开就超预算」的第一印象。
 */
object Seed {

    /** 演示现场 id。比赛里所有截图都用这一个。 */
    const val SCENE_ID = "S-0712"

    /** 本机设备 id（手机）。 */
    const val DEV_PHONE = "phone"

    /** 对端设备 id（平板）。 */
    const val DEV_TABLET = "tablet"

    /** 演示课的时长：46 分钟。 */
    const val DURATION_MS = 2_760_000L

    /** 演示时钟取下课后三分钟，保证演示复习页始终有已到期卡片。 */
    const val DEMO_NOW_AFTER_END_MS = 3 * 60_000L

    /** 演示课件的总页数。 */
    const val MATERIAL_PAGES = 18

    /** 时间轴覆盖到的最后一页。 */
    const val LAST_COVERED_PAGE = 12

    /**
     * 造出演示数据。每次调用都返回等价的一份（复习卡的到期时间按调用时刻重算）。
     */
    fun demo(): Demo {
        val startedAt = startedAt()
        val now = demoNow(startedAt)
        val stamps = StampSeq()

        val material = listOf(
            Material(
                fp = "sha256:9f7c2a1b4d",
                title = "高等数学 第7讲 微分中值定理.pdf",
                pages = MATERIAL_PAGES,
                kind = "pdf",
            ),
        )

        val devices = listOf(
            Device(id = DEV_PHONE, name = "本机手机", kind = Device.KIND_PHONE, net = "online", battery = 64),
            Device(id = DEV_TABLET, name = "对端平板", kind = Device.KIND_TABLET, net = "weak", battery = 88),
        )

        // 时间轴的 7 个锚点。第 4 个（a5）故意只给 0.30 的置信度、又不带上下文指纹：
        // 它是「位置待确认」——p.9 那页没拍到照片，位置只能靠猜。
        val anchors = listOf(
            Anchor(id = "a1", page = 3, x = 0.62f, tMs = 130_000L, ctx = "9f3c2a71", chunk = "c71d5e8a", conf = 0.93, t = stamps.next()),
            Anchor(id = "a2", page = 12, x = 0.41f, tMs = 204_000L, ctx = "7b1d5e04", chunk = "aa90c211", conf = 0.90, t = stamps.next()),
            Anchor(id = "a3", page = 5, x = 0.78f, tMs = 520_000L, ctx = "3e0d71b9", chunk = "5f2c880d", conf = 0.86, t = stamps.next(DEV_TABLET)),
            Anchor(id = "a4", page = 7, x = 0.22f, tMs = 900_000L, ctx = "b82f4401", chunk = "1d7a3c66", conf = 0.81, t = stamps.next()),
            Anchor(id = "a5", page = 9, x = 0.50f, tMs = 1_320_000L, ctx = "", chunk = "", conf = Config.CONF_SYSTEM, t = stamps.next()),
            Anchor(id = "a6", page = 10, x = 0.35f, tMs = 1_680_000L, ctx = "6c11fe30", chunk = "0ab4d907", conf = 0.84, t = stamps.next(DEV_TABLET)),
            Anchor(id = "a7", page = 11, x = 0.64f, tMs = 2_040_000L, ctx = "d40a9b12", chunk = "77e1c034", conf = 0.77, t = stamps.next()),
        )

        // 5 条证据边：3 条「证」+ 2 条课上的问号。e4 挂在位置待确认的 a5 上，
        // 所以它在导出里会跟着锚点一起显示为「位置待确认」。
        val edges = listOf(
            Edge(id = "e1", from = "a1", to = "a3", kind = Edge.KIND_PAIR, text = "∫ 的符号约定和上一讲相反", t = stamps.next()),
            Edge(id = "e2", from = "a2", to = "a4", kind = Edge.KIND_QUESTION, text = "为什么要求 ξ 落在开区间？", t = stamps.next()),
            Edge(id = "e3", from = "a4", to = "a6", kind = Edge.KIND_PAIR, text = "三个条件缺一个结论就不成立", t = stamps.next()),
            Edge(id = "e4", from = "a5", to = "a7", kind = Edge.KIND_PAIR, text = "老师口误说成「闭区间可导」", t = stamps.next(DEV_TABLET)),
            Edge(id = "e5", from = "a6", to = "a3", kind = Edge.KIND_QUESTION, text = "考试会不会只考拉格朗日？", t = stamps.next()),
        )

        val todos = listOf(
            Todo(id = "t1", text = "把「ξ 在开区间」的条件抄到笔记第一页", t = stamps.next()),
            Todo(id = "t2", text = "补拍 p.9 的照片（这一页没拍到）", t = stamps.next(), dueMs = startedAt + 2_400_000L),
            Todo(id = "t3", text = "问老师拉格朗日与柯西的适用边界", t = stamps.next(DEV_TABLET)),
            Todo(id = "t4", text = "整理 3 道课后题", done = true, t = stamps.next()),
        )

        var scene = SceneOps.create(
            id = SCENE_ID,
            course = "高等数学",
            session = "第 7 讲 · 微分中值定理",
            startedAt = startedAt,
            durationMs = DURATION_MS,
            material = material,
            devices = devices,
        )
        scene = scene.copy(
            anchor = anchors,
            edges = edges,
            todos = todos,
            progress = mapOf(
                "page" to NumField(LAST_COVERED_PAGE.toDouble(), anchors[1].t),
                "seg" to NumField(5.0, anchors[6].t),
                "tMs" to NumField(2_040_000.0, anchors[6].t),
            ),
            intent = Intent("先把三个条件分清，再做题", stamps.next()),
            clock = stamps.clock,
            // a5 这条锚点还没人核过：标记为「陈旧/未核实」，界面据此把它的页码画成虚线。
            derived = Derived(stale = listOf("a5"), checked = 0, total = 3),
        )

        // 录音时间轴：5 段连续覆盖 0–46:00，第 3、5 段是低置信段（< Config.CONF_LOW），
        // 对应「网断了 / 后排太吵」这种真实情况。锚点的 tMs 全部落在这些段里。
        val segments = listOf(
            Segment(startMs = 0L, endMs = 600_000L, conf = 0.92, text = "引入：从罗尔到拉格朗日"),
            Segment(startMs = 600_000L, endMs = 1_200_000L, conf = 0.88, text = "三个条件的逐条解释"),
            Segment(startMs = 1_200_000L, endMs = 1_800_000L, conf = 0.51, text = "（此处信号弱，后半句听不清）"),
            Segment(startMs = 1_800_000L, endMs = 2_400_000L, conf = 0.90, text = "两道课堂例题"),
            Segment(startMs = 2_400_000L, endMs = DURATION_MS, conf = 0.44, text = "（课间铃与翻页声，转写基本不可用）"),
        )

        // 照片：18 页课件只拍了前 12 页，且 p.4、p.9 漏拍 —— 所以 p.9 的锚点只能靠猜位置。
        val photoPages = (1..LAST_COVERED_PAGE).filter { it != 4 && it != 9 }.toSet()

        // 复习卡：6 张铺满 1–5 盒，其中 c6 是「待查证的卡」，c1 今天到期。
        val cards = listOf(
            Card(id = "c1", box = 1, dueMs = now - 2L * 3_600_000L, q = "罗尔定理的三个条件分别管什么？", a = "闭区间连续、开区间可导、端点等值"),
            Card(id = "c2", box = 2, dueMs = now + 24L * 3_600_000L, q = "拉格朗日与罗尔差在哪一条？", a = "差在端点等值这个前提"),
            Card(id = "c3", box = 3, dueMs = now + 3L * 86_400_000L, q = "柯西中值定理的两个函数怎么配？", a = "把 x 换成 g(x)"),
            Card(id = "c4", box = 4, dueMs = now - 36L * 3_600_000L, q = "ξ 为什么必须在开区间取？", a = "端点处可能不可导"),
            Card(id = "c5", box = 5, dueMs = now + 10L * 86_400_000L, q = "中值定理能推出哪些不等式？", a = "常见的有 sin x < x 这类"),
            Card(
                id = "c6",
                box = 3,
                dueMs = now - 30L * 60_000L,
                q = "柯西中值定理为什么要求 g′(x) ≠ 0？",
                a = "（还没想明白，等查证）",
                state = STATE_VERIFYING,
            ),
        )

        val questions = listOf(
            "为什么 ξ 必须落在开区间，端点为什么不行？",
            "闭区间可导行不行？老师说不行，没讲原因",
            "拉格朗日和柯西，考试先考哪个？",
        )

        return Demo(
            scene = scene,
            segments = segments,
            cards = cards,
            photoPages = photoPages,
            questions = questions,
        )
    }

    /** 演示复习页使用的统一时钟，与 [ShikeState] 的 UI 时间保持一致。 */
    fun demoNow(startedAt: Long): Long = startedAt + DURATION_MS + DEMO_NOW_AFTER_END_MS

    /**
     * 固定的上课时刻：2026-12-10 08:00（本地时区）。
     *
     * 用 [Calendar] 而不是 `System.currentTimeMillis() - 46 分钟`：
     * 演示数据的 startedAt 会出现在导出物里，比赛截图上必须是同一天，
     * 而不是每次打开都不一样的一天。
     */
    private fun startedAt(): Long {
        val cal = Calendar.getInstance()
        cal.set(Calendar.YEAR, 2026)
        cal.set(Calendar.MONTH, Calendar.DECEMBER)
        cal.set(Calendar.DAY_OF_MONTH, 10)
        cal.set(Calendar.HOUR_OF_DAY, 8)
        cal.set(Calendar.MINUTE, 0)
        cal.set(Calendar.SECOND, 0)
        cal.set(Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    /**
     * 单调递增的 Lamport 计数发生器。
     *
     * 演示数据里每个字段都要有「谁在第几步写的」；手工写 `Stamp(1,"phone")`、
     * `Stamp(2,"phone")` 很容易写出重复的计数，而重复计数会让 LWW 合并变得不可判定。
     */
    private class StampSeq {
        private var n = 0

        fun next(dev: String = DEV_PHONE): Stamp {
            n += 1
            return Stamp(n, dev)
        }

        val clock: Stamp
            get() = Stamp(n, DEV_PHONE)
    }
}
