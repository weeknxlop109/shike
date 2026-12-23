package com.shike.core

import kotlin.math.exp
import kotlin.math.roundToInt

/**
 * 置信度档位。
 *
 * 为什么是三档而不是直接给一个数字：用户不需要知道 0.83 与 0.79 的区别，
 * 需要知道的是「这条可以信」「这条大概对」「这条别信」。三档对应界面上的
 * 不标色 / 标黄 / 标黄并进待确认清单。
 */
enum class Band(val label: String) {
    /** ≥ [Config.CONF_HIGH]：不标色。 */
    HIGH("高"),

    /** [Config.CONF_LOW] ~ [Config.CONF_HIGH]：标「约」。 */
    MID("中"),

    /** < [Config.CONF_LOW]：标黄并进待确认清单。 */
    LOW("低"),
}

/**
 * 待确认清单的三种状态。
 *
 * 为什么必须有 [UNKNOWN] 这一档：计划书 O1「不假绿灯」——校正不出来的时候
 * 返回「通过」，用户会以为已经对过了。把「拿不准」单列一档，界面上是个待办，
 * 用户知道还有事要做；并进「通过」或者并进「失败」都会丢掉这个信息。
 */
enum class CheckState(val label: String) {
    PASS("通过"),
    FAIL("失败"),
    UNKNOWN("待确认"),
}

/**
 * 一段转写片段的置信度与位置。
 *
 * @property pageTurn 该段起点处是否翻过页。静音缺口要靠它区分「老师停下来喝水」与
 * 「老师翻了页、我们又漏录了」，所以翻页事件必须挂在片段上而不是单独一张表。
 */
data class Segment(
    val startMs: Long,
    val endMs: Long,
    val conf: Double,
    val text: String,
    val pageTurn: Boolean = false,
)

/**
 * 一个疑似缺口。
 *
 * kind 只用 [Quality.GAP_SILENCE] / [Quality.GAP_COVERAGE] / [Quality.GAP_UNCLEAR] 三种，
 * 与计划书的 R1 / R2 / R3 一一对应：缺口的类型决定了补录方式（补录 / 补拍 / 回听），
 * 混成一种「有缺口」用户就不知道该干什么。
 */
data class Gap(val kind: String, val startMs: Long, val endMs: Long, val why: String)

/**
 * 待确认清单的一条。
 *
 * @property stale 该条依赖的证据在本次编辑/迁移里已经不可靠（被删的边、降级的时基）。
 * 界面要把它画成「过期」而不是「新出现的问题」——两者的处理动作不一样。
 */
data class CheckItem(
    val id: String,
    val kind: String,
    val title: String,
    val detail: String,
    val state: CheckState,
    val tMs: Long,
    val page: Int,
    val stale: Boolean = false,
)

/** 清单的三种状态各有多少条；`unknown` 单独计数，绝不并进 `pass`（否则就是假绿灯）。 */
data class Tally(val pass: Int, val fail: Int, val unknown: Int)

/**
 * 置信度、缺口与待确认清单。
 *
 * 这一层回答的是「这份记录还信不信得过」：转写的每一段有多可信、哪里可能漏了、
 * 哪些地方必须由人确认过才能算完成。它不做任何修补动作——修补要人来做，
 * 它只负责把「不放心」的地方摆到桌面上。
 */
object Quality {

    /** R1：静音 + 翻页 → 疑似漏录。 */
    const val GAP_SILENCE = "silence"

    /** R2：照片覆盖率不够 → 疑似缺页。 */
    const val GAP_COVERAGE = "coverage"

    /** R3：滑窗内低置信占比过高 → 疑似听不清。 */
    const val GAP_UNCLEAR = "unclear"

    /** 清单条目类别：时基整体、弱锚点、缺口、被删证据、未完成待办。 */
    const val KIND_CLOCK = "clock"
    const val KIND_WEAK = "weak"
    const val KIND_GAP = "gap"
    const val KIND_DELETED = "deleted"
    const val KIND_TODO = "todo"

    /**
     * R3 的前置门槛：低置信段少于 4 段时不做「滑窗占比」判断。
     *
     * 为什么沿用 quality.js 的这个门槛：三段里有一段低置信，占比就是 33%，
     * 四段里有一段就是 25%——段数太少时「占比」这个词没有统计意义。
     * 阈值本身是内部判据，不在 [Config] 的对外承诺里，故写在这里并说明来源。
     */
    private const val MIN_LOW_SEGMENTS = 4

    /** 缺口提示里最多列几个页码，再多只说总数，否则清单一行写不下。 */
    private const val PAGE_LIST_LIMIT = 4

    /**
     * 单段置信度：`exp(avgLogProb) * (1 - noSpeechProb)`。
     *
     * 为什么是相乘：`exp(avgLogProb)` 回答「这句像不像人话」，`(1 - noSpeechProb)`
     * 回答「这段里到底有没有人说话」。只有两件事都成立才算听清了——
     * 一段静音里凭空转出的话，语言模型给出的平均对数概率可能并不低。
     * 结果夹在 [0, 1]，个位数上溢/下溢（模型偶尔给出 -inf 或 NaN）一律按 0 处理，
     * 让「算不出来」落到低档，而不是落到 NaN 把后续比较全部污染。
     */
    fun segmentConf(avgLogProb: Double, noSpeechProb: Double): Double {
        val keep = 1.0 - noSpeechProb
        val value = exp(avgLogProb) * keep
        if (!value.isFinite()) return 0.0
        return value.coerceIn(0.0, 1.0)
    }

    /** 置信度分档，阈值取 [Config.CONF_HIGH] 与 [Config.CONF_LOW]。 */
    fun band(conf: Double): Band = when {
        conf >= Config.CONF_HIGH -> Band.HIGH
        conf >= Config.CONF_LOW -> Band.MID
        else -> Band.LOW
    }

    /**
     * 缺口检测：R1 静音且其间翻页、R2 照片覆盖不足、R3 滑窗内低置信占比过高。
     *
     * 三条规则回答的是三种不同的「漏」：漏录了声音、漏拍了页面、录进来的听不懂。
     * 它们各自的补救动作不同，所以宁可分别报，也不要合成「有缺口」一条。
     *
     * @param photoPages 已去重的照片页码（调用方负责去重，本函数只做覆盖统计）。
     * @param materialPages 课件总页数。
     */
    fun detectGaps(
        segments: List<Segment>,
        photoPages: Set<Int>,
        materialPages: Int,
        durationMs: Long,
    ): List<Gap> {
        val gaps = ArrayList<Gap>()
        val ordered = segments.sortedBy { it.startMs }

        // R1：相邻两段之间的静音足够长，且这段静音里翻过页——翻页说明老师在继续讲，
        // 只是我们没录到，这才算「疑似漏录」；没有翻页的长静音多半是下课或自习。
        for (i in 0 until ordered.size - 1) {
            val from = ordered[i].endMs
            val to = ordered[i + 1].startMs
            val silent = to - from
            if (silent < Config.SILENT_MS) continue
            val turns = ordered.count { it.pageTurn && it.startMs > from && it.startMs <= to }
            if (turns == 0) continue
            gaps.add(
                Gap(
                    kind = GAP_SILENCE,
                    startMs = from,
                    endMs = to,
                    why = "中间静了 ${silent / 1000L} s，其间还翻过 ${turns} 次页：疑似漏录，请补录或标为不适用。",
                ),
            )
        }

        // R2：照片覆盖的页数不到课件页数的 [Config.PAGE_COVER]。只统计落在课件页码范围内的照片，
        // 白板照、走廊照没有页码，不该拉高覆盖率也不该拉低。
        if (materialPages > 0) {
            val covered = photoPages.filter { it >= 1 && it <= materialPages }.toSortedSet()
            val ratio = covered.size.toDouble() / materialPages.toDouble()
            if (ratio < Config.PAGE_COVER) {
                val missing = (1..materialPages).filter { it !in covered }
                gaps.add(
                    Gap(
                        kind = GAP_COVERAGE,
                        startMs = 0L,
                        endMs = durationMs,
                        why = "照片只覆盖 ${covered.size} / ${materialPages} 页" +
                            "（${pct(ratio)}，低于 ${pct(Config.PAGE_COVER)}）：疑似缺页，缺第 ${pageList(missing)} 页。",
                    ),
                )
            }
        }

        // R3：低置信段成片出现才算「听不清」。窗口以每个低置信段为中心、宽度
        // [Config.WINDOW_MS]，取占比最高的那一段报出来——只报一处，避免同一片噪声刷出十条。
        val lows = segments.filter { it.conf < Config.CONF_LOW }
        if (lows.size >= MIN_LOW_SEGMENTS) {
            val half = Config.WINDOW_MS / 2L
            var worst: Segment? = null
            var worstRatio = -1.0
            for (segment in lows) {
                val from = segment.startMs - half
                val to = segment.startMs + half
                val inside = lows.count { it.startMs in from..to }
                val ratio = inside.toDouble() / lows.size.toDouble()
                if (ratio > Config.LOW_RATIO && ratio > worstRatio) {
                    worstRatio = ratio
                    worst = segment
                }
            }
            val hit = worst
            if (hit != null) {
                gaps.add(
                    Gap(
                        kind = GAP_UNCLEAR,
                        startMs = hit.startMs,
                        endMs = hit.endMs,
                        why = "这一段前后 ${Config.WINDOW_MS / 1000L} s 内低置信段占 ${pct(worstRatio)}" +
                            "（阈值 ${pct(Config.LOW_RATIO)}）：疑似听不清，建议回听这一段再决定要不要补记。",
                    ),
                )
            }
        }

        return gaps.sortedBy { it.startMs }
    }

    /**
     * 待确认清单：把「必须由人确认」的事摆成一张表，三种状态并存。
     *
     * 为什么会存在「全 PASS」以外的条目：时基降级、弱锚点、缺口、被删证据、未完成的待办，
     * 这五类都没有自动结论，一律进 [CheckState.UNKNOWN]；只有「本场所有锚点都有强时基」
     * 这种能被证据支撑的事才敢给 [CheckState.PASS]；只有确实坏了的事（证据被删）才是
     * [CheckState.FAIL]。拿不准的一律 UNKNOWN，这是 O1 的直接落地。
     *
     * @param segments 转写片段，用于 R1/R3；不传则只做与声音无关的检查。
     * @param photoPages 已去重的照片页码，用于 R2。
     */
    fun checklist(
        scene: Scene,
        segments: List<Segment> = emptyList(),
        photoPages: Set<Int> = emptySet(),
    ): List<CheckItem> {
        val items = ArrayList<CheckItem>()
        items.add(clockOverview(scene))

        for (anchor in scene.anchor) {
            if (anchor.conf >= Config.CONF_HIGH) continue
            // 用可信度反推时基档位：现场文档只有 conf 一个字段，三档的取值在 Config 里是
            // 互不重叠的 0.99 / 0.80 / 0.30，所以反推是安全的，且不必给 Anchor 加字段。
            val systemTier = anchor.conf < Config.CONF_NETWORK
            items.add(
                CheckItem(
                    id = "chk-anchor-${anchor.id}",
                    kind = if (systemTier) KIND_CLOCK else KIND_WEAK,
                    title = if (systemTier) {
                        "第 ${anchor.page} 页的锚点只有系统时间"
                    } else {
                        "第 ${anchor.page} 页的锚点位置偏弱"
                    },
                    detail = if (systemTier) {
                        "这条笔记的时刻来自系统时间（可信度 ${fmt2(anchor.conf)}），只能算「大概在第 ${anchor.page} 页」，请回听确认。"
                    } else {
                        "这条笔记的位置可信度 ${fmt2(anchor.conf)} 没到高档（${fmt2(Config.CONF_HIGH)}），请核对页码。"
                    },
                    state = CheckState.UNKNOWN,
                    tMs = anchor.tMs,
                    page = anchor.page,
                    // 系统时间锚点就是「降级的时基」，它依赖的证据在迁移后已经不可靠。
                    stale = systemTier,
                ),
            )
        }

        val materialPages = scene.material.sumOf { it.pages }
        for (gap in detectGaps(segments, photoPages, materialPages, scene.durationMs)) {
            items.add(
                CheckItem(
                    id = "chk-gap-${gap.kind}-${gap.startMs}",
                    kind = KIND_GAP,
                    title = when (gap.kind) {
                        GAP_SILENCE -> "疑似漏录"
                        GAP_COVERAGE -> "疑似缺页"
                        else -> "疑似听不清"
                    },
                    detail = gap.why,
                    state = CheckState.UNKNOWN,
                    tMs = gap.startMs,
                    page = pageAt(scene, gap.startMs),
                    stale = false,
                ),
            )
        }

        // 被删的证据：它是真的「不对」而不是「拿不准」，所以是 FAIL，并标 stale——
        // 界面上要能看出「这条曾经存在、现在被删了」，否则用户会以为自己看错了。
        for (edge in scene.edges) {
            if (!edge.deleted) continue
            val anchor = scene.anchor.firstOrNull { it.id == edge.to }
            items.add(
                CheckItem(
                    id = "chk-edge-${edge.id}",
                    kind = KIND_DELETED,
                    title = "有一条笔记的证据已被删掉",
                    detail = "「${if (edge.text.isEmpty()) edge.id else edge.text}」的证据被删除，挂在它上面的复习卡片已经失效。",
                    state = CheckState.FAIL,
                    tMs = anchor?.tMs ?: scene.startedAt,
                    page = anchor?.page ?: 0,
                    stale = true,
                ),
            )
        }

        for (todo in scene.todos) {
            if (todo.done || todo.deleted) continue
            items.add(
                CheckItem(
                    id = "chk-todo-${todo.id}",
                    kind = KIND_TODO,
                    title = "课上写下的动作还没做完",
                    detail = todo.text,
                    state = CheckState.UNKNOWN,
                    tMs = todo.dueMs ?: scene.startedAt,
                    page = pageAt(scene, todo.dueMs ?: scene.startedAt),
                    stale = false,
                ),
            )
        }

        return items
    }

    /**
     * 清单计数：三态各数各的。
     *
     * 为什么 unknown 不并进任何一边：并进 pass 就是假绿灯（用户以为没事），
     * 并进 fail 会让「还没确认的事」看起来像「已经坏了的事」，两种都会让用户
     * 做出错误动作。所以 [Tally] 里它是独立的一列。
     */
    fun tally(items: List<CheckItem>): Tally {
        var pass = 0
        var fail = 0
        var unknown = 0
        for (item in items) {
            when (item.state) {
                CheckState.PASS -> pass++
                CheckState.FAIL -> fail++
                CheckState.UNKNOWN -> unknown++
            }
        }
        return Tally(pass = pass, fail = fail, unknown = unknown)
    }

    /**
     * 时基总览：用一条汇总回答「这一节课的时间轴到底能不能信」。
     *
     * 没有任何锚点时**不给 PASS**：没有证据就不是「通过了」，而是「还没开始」，
     * 这与 O1 是同一件事。降级时把最低的那条拎出来，用户才知道该先补哪一段。
     */
    private fun clockOverview(scene: Scene): CheckItem {
        if (scene.anchor.isEmpty()) {
            return CheckItem(
                id = "chk-clock",
                kind = KIND_CLOCK,
                title = "还没有任何锚点，时基尚未建立",
                detail = "本场还没有拍照或笔记锚点；拍第一张带提示音的页面后，时刻会自动对齐。",
                state = CheckState.UNKNOWN,
                tMs = scene.startedAt,
                page = 0,
                stale = false,
            )
        }
        val degraded = scene.anchor.filter { it.conf < Config.CONF_HIGH }
        if (degraded.isEmpty()) {
            return CheckItem(
                id = "chk-clock",
                kind = KIND_CLOCK,
                title = "时基已用提示音对齐",
                detail = "本场 ${scene.anchor.size} 个锚点都落在声学或网络校正的时基上，时刻误差在毫秒量级。",
                state = CheckState.PASS,
                tMs = scene.anchor.first().tMs,
                page = scene.anchor.first().page,
                stale = false,
            )
        }
        val worst = degraded.minByOrNull { it.conf } ?: degraded.first()
        return CheckItem(
            id = "chk-clock",
            kind = KIND_CLOCK,
            title = "时基降级了，本场时刻只能算「约」",
            detail = "${degraded.size} 个锚点没对齐到提示音（最低可信度 ${fmt2(worst.conf)}），" +
                "界面用虚线标「约」；补齐带提示音的录音后可以重算。",
            state = CheckState.UNKNOWN,
            tMs = worst.tMs,
            page = worst.page,
            stale = true,
        )
    }

    /** 给一个时刻找它落在哪一页：取不晚于该时刻的最后一个锚点的页码，找不到就返回 0。 */
    private fun pageAt(scene: Scene, tMs: Long): Int {
        var page = 0
        var best = Long.MIN_VALUE
        for (anchor in scene.anchor) {
            if (anchor.tMs <= tMs && anchor.tMs > best) {
                best = anchor.tMs
                page = anchor.page
            }
        }
        return page
    }

    /** 百分比显示：整数就只显示整数，避免「30.0%」这种啰嗦写法；不用 String.format 以避开地区差异。 */
    private fun pct(value: Double): String {
        val tenths = (value * 1000.0).roundToInt()
        val whole = tenths / 10
        val frac = tenths % 10
        return if (frac == 0) "$whole%" else "$whole.$frac%"
    }

    /** 可信度的两位小数显示。 */
    private fun fmt2(value: Double): String {
        val scaled = (value * 100.0).roundToInt()
        val whole = scaled / 100
        val frac = scaled % 100
        return "$whole.${frac.toString().padStart(2, '0')}"
    }

    /** 缺页提示里的页码列表，最多列 [PAGE_LIST_LIMIT] 个，其余只说总数。 */
    private fun pageList(pages: List<Int>): String {
        if (pages.isEmpty()) return "无"
        val head = pages.take(PAGE_LIST_LIMIT).joinToString("、")
        return if (pages.size > PAGE_LIST_LIMIT) "$head 等共 ${pages.size} 页" else head
    }
}
