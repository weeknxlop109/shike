package com.shike.core

import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToLong

/**
 * 接力包：把一整场课「打包」给另一个人/另一台设备。
 *
 * 为什么是 24 小时（[Config.RELAY_TTL_HOURS]）：
 * 接力发生在「同一天的下半段」——课上到一半换人记、回宿舍换平板接着做。
 * 有效期太长，一个两周前的现场会在完全不同的语境里被别人接着续，
 * 接着续的人看见的「停在哪」早已失效；太短（比如 2 小时）又不够跨过两节课的间隔。
 * 一天是「同一份记忆」的自然长度。
 *
 * @property sceneId 打包的现场 id
 * @property packedAt 打包时刻（墙钟毫秒）
 * @property expiresAt 失效时刻 = packedAt + [Config.RELAY_TTL_HOURS] 小时
 * @property slices 一句话说清包里装了什么（现场 + 材料切片 + 未合并操作）
 * @property ops 包里带的未合并操作，按 id 去重（重放不会产生重复）
 * @property payloadKb 真实序列化体积（KB，按 UTF-8 字节），不是估算
 */
data class Relay(
    val sceneId: String,
    val packedAt: Long,
    val expiresAt: Long,
    val slices: String,
    val ops: List<Op>,
    val payloadKb: Double,
)

/**
 * 接力卡：一张「接手之后先干这个」的卡片。
 *
 * @property index 它排第几（从 1 开始，最多 [Config.HANDOFF_SIZE] 张）
 * @property kind 动作类型：`"todo"` 未完成动作 / `"card"` 到期复习卡 / `"next"` 下一自然动作
 * @property title 一句话的动作标题，直接上卡片
 * @property reason 为什么它排在这儿——这一条比 title 更重要，
 *   因为接力的人只有一个屏幕的时间理解「我为什么从这件事开始」
 * @property dueMs 这件事的截止时刻；没有截止时间的填「现在」，表示不催
 * @property rank 排序得分（权重 × 紧迫度），保留三位小数便于对照
 */
data class HandoffAction(
    val index: Int,
    val kind: String,
    val title: String,
    val reason: String,
    val dueMs: Long,
    val rank: Double,
)

/**
 * 接力包与接力卡。
 *
 * 设计要点：接力不是「把文件发过去」，而是「把一个人的状态装进另一个人的脑子」。
 * 所以包里必须有现场（停在哪儿、写了什么）、有材料切片描述（对方手上有没有同一份课件）、
 * 有未合并的操作（否则对方从旧副本开始，两个人越走越远）。
 */
object Continuum {

    /** 未完成动作。 */
    const val KIND_TODO = "todo"

    /** 到期复习卡。 */
    const val KIND_CARD = "card"

    /** 当前位置之后的下一自然动作。 */
    const val KIND_NEXT = "next"

    private const val HOUR_MS = 3_600_000L

    /** 权重：三类动作的「水线」不同，见 [weightOf]。 */
    private const val WEIGHT_TODO = 1.2
    private const val WEIGHT_CARD = 1.0
    private const val WEIGHT_NEXT = 1.5

    /** 紧迫度上限（[Config] 里没有这个数，原因见 [urgencyOf]）。 */
    private const val MAX_URGENCY = 4.0

    /**
     * 打包。
     *
     * @param scene 要交出去的现场
     * @param ops 尚未合并到对端的操作；同 id 只留一条，因为网络重放会重复投递
     * @param nowMs 打包时刻
     *
     * [Relay.payloadKb] 用 [SceneCodec.encode] 的真实字节数：
     * 体积只报估算值的话，4 KB 的预算在真机上会被下一次分包击穿，
     * 而用户看到的是「发送成功」。
     */
    fun pack(scene: Scene, ops: List<Op>, nowMs: Long): Relay {
        val merged = ops.fold(emptyList<Op>()) { acc, op -> Sync.append(acc, op) }
        val expiresAt = nowMs + Config.RELAY_TTL_HOURS * HOUR_MS
        val payload = SceneCodec.encode(scene).utf8Size() + opsText(merged).utf8Size()
        return Relay(
            sceneId = scene.id,
            packedAt = nowMs,
            expiresAt = expiresAt,
            slices = slicesOf(scene, merged),
            ops = merged,
            payloadKb = payload / 1024.0,
        )
    }

    /**
     * 接力包是否还能用：24 小时内有效，过期失效。
     *
     * 用 `nowMs < expiresAt` 而不是 `<=`：恰好到点的那一刻，
     * 包里「停在哪」已经是一天前的状态，按失效处理更诚实。
     * 这个判断不依赖本地时钟以外的任何东西，所以设备时间被改过时行为依然可预测。
     */
    fun isValid(relay: Relay, nowMs: Long): Boolean = nowMs < relay.expiresAt

    /**
     * 接力卡：三动作 = 未完成动作 + 到期复习卡 + 当前位置的下一自然动作，
     * 排序键 = 到期紧迫度 × 未完成权重，取前 [Config.HANDOFF_SIZE]（3）个。
     *
     * 为什么只给三张：接力的人拿到二十件事等于没拿到。三个是「一屏能读完」的上限，
     * 不足三个就少给，不凑数（[Config.HANDOFF_SIZE] 是上限不是指标）。
     *
     * @param cards 全部复习卡；只有**已到期**且不是「待查证」的卡会进来——
     *   待查证的卡还没有结论，催它复习只会让人对着一个「我还没想明白」的问题发呆。
     */
    fun handoff(scene: Scene, cards: List<Card>, nowMs: Long): List<HandoffAction> {
        val proj = SceneOps.project(scene)
        val cands = ArrayList<Cand>()

        // 一、未完成动作
        for (t in proj.openTodos) {
            val due = t.dueMs ?: nowMs
            val u = urgencyOf(due, nowMs)
            cands += Cand(KIND_TODO, clip(t.text), WEIGHT_TODO * u, due, ORDER_TODO)
        }

        // 二、到期复习卡
        for (c in cards) {
            if (c.state == STATE_VERIFYING) continue
            if (c.dueMs > nowMs) continue
            val u = urgencyOf(c.dueMs, nowMs)
            cands += Cand(KIND_CARD, clip(c.q), WEIGHT_CARD * u, c.dueMs, ORDER_CARD)
        }

        // 三、当前位置的下一自然动作
        val pages = scene.material.sumOf { it.pages }
        val page = if (proj.page > 0) proj.page else 1
        val nextPage = page + 1
        val nextTitle = if (pages >= nextPage) "接着 p.$nextPage 往下看" else "接着 ${mmss(proj.tMs)} 往下听"
        cands += Cand(KIND_NEXT, nextTitle, WEIGHT_NEXT * urgencyOf(nowMs, nowMs), nowMs, ORDER_NEXT)

        val top = cands
            .sortedWith(
                compareByDescending<Cand> { it.rank }
                    .thenBy { it.dueMs }
                    .thenBy { it.order }
                    .thenBy { it.title },
            )
            .take(Config.HANDOFF_SIZE)

        return top.mapIndexed { i, c ->
            HandoffAction(
                index = i + 1,
                kind = c.kind,
                title = c.title,
                reason = reasonOf(c, i + 1, top.size, proj, nowMs),
                dueMs = c.dueMs,
                rank = round3(c.rank),
            )
        }
    }

    /**
     * 一句话摘要（对应 JS `summarize`）：课程 · 停在 p.N m:ss · 未完成 k 项。
     * 接力包的聊天卡片、通知栏都用这一行。
     */
    fun summarize(scene: Scene): String {
        val proj = SceneOps.project(scene)
        val page = if (proj.page > 0) proj.page else 1
        val name = when {
            scene.course.isNotEmpty() && scene.session.isNotEmpty() -> "${scene.course} · ${scene.session}"
            scene.course.isNotEmpty() -> scene.course
            else -> scene.id
        }
        return "$name · 停在 p.$page ${mmss(proj.tMs)} · 未完成 ${proj.openTodos.size} 项"
    }

    // ————————————————————————— 内部 —————————————————————————

    private const val ORDER_TODO = 0
    private const val ORDER_CARD = 1
    private const val ORDER_NEXT = 2

    private class Cand(
        val kind: String,
        val title: String,
        val rank: Double,
        val dueMs: Long,
        val order: Int,
    )

    /**
     * 紧迫度：1 + 逾期程度，逾期越久越大，封顶 [MAX_URGENCY]。
     *
     * 为什么分母是 6 小时：一节课的长度量级。逾期一节晚自习就该明显抬头，
     * 逾期一整天则已经「和所有事一样急」，再涨也没有排序意义——所以封顶而不是线性放大。
     * 这个数没进 [Config]：它是启发式参数，不是任何外部契约的一部分。
     */
    private fun urgencyOf(dueMs: Long, nowMs: Long): Double {
        val overdue = nowMs - dueMs
        if (overdue <= 0L) return 1.0
        val ratio = overdue.toDouble() / (6.0 * HOUR_MS)
        return 1.0 + min(MAX_URGENCY - 1.0, ratio)
    }

    private fun weightOf(kind: String): Double = when (kind) {
        KIND_TODO -> WEIGHT_TODO
        KIND_CARD -> WEIGHT_CARD
        else -> WEIGHT_NEXT
    }

    /**
     * 理由文本：把「为什么排在这儿」摊开成用户能读懂的两件事——
     * 它是哪一类（权重从哪来），它有多急（紧迫度从哪来）。
     * 只给一句「优先级高」等于什么都没说。
     */
    private fun reasonOf(c: Cand, index: Int, total: Int, proj: Projection, nowMs: Long): String {
        val w = weightOf(c.kind)
        val overdueH = (nowMs - c.dueMs).toDouble() / HOUR_MS
        val tail = if (index == total && total > 1) "排在最后：前三张里它是相对不最急的一件" else "前三张里它最该先做"
        val urgencyText = if (c.dueMs > nowMs || overdueH <= 0.0) {
            "不急着催"
        } else {
            "已逾期 ${oneDp(overdueH)} 小时"
        }
        val head = when (c.kind) {
            KIND_TODO -> "未完成动作，$urgencyText"
            KIND_CARD -> "到期复习卡，$urgencyText"
            else -> "停下的位置（p.${if (proj.page > 0) proj.page else 1} ${mmss(proj.tMs)}）之后没有更急的事，" +
                "接力时先告诉接手的人下一步做什么"
        }
        return "$head；权重 ${oneDp(w)} × 紧迫度 ${oneDp(c.rank / w)} = ${oneDp(round3(c.rank))}，第 $index 位，$tail"
    }

    /**
     * 包内说明：对方看到这几行就知道「我接的是什么、手上有没有同一份材料」。
     */
    private fun slicesOf(scene: Scene, ops: List<Op>): String {
        val pages = scene.material.sumOf { it.pages }
        val anchorPages = scene.anchor.map { it.page }
        val maxPage = anchorPages.maxOrNull() ?: 0
        val proj = SceneOps.project(scene)
        val material = when {
            scene.material.isEmpty() -> "无课件"
            maxPage > 0 -> "p.1–p.$maxPage 共 $pages 页的切片描述"
            else -> "共 $pages 页的切片描述"
        }
        val todoCount = proj.openTodos.size
        return "现场 ${scene.id}（${scene.course}·${scene.session}，${mmss(scene.durationMs)}）；" +
            "材料 $material；未合并操作 ${ops.size} 条；未完成 $todoCount 项"
    }

    /** 未合并操作的文本指纹：只用来量体积，不参与编解码（场景才是真相）。 */
    private fun opsText(ops: List<Op>): String {
        if (ops.isEmpty()) return ""
        val sb = StringBuilder()
        for (op in ops) {
            sb.append(op.id).append(':').append(op.kind).append('@').append(op.t.n).append(';')
        }
        return sb.toString()
    }

    /**
     * 卡片标题只占一行。上限借用 [Config.LIMIT_INTENT]：
     * 它本来就是「一句话文本」的字节上限，再长就装不进一张卡片的宽度了。
     */
    private fun clip(s: String): String {
        val text = s.trim()
        return if (text.length <= Config.LIMIT_INTENT) text else text.take(Config.LIMIT_INTENT - 1) + "…"
    }

    private fun round3(x: Double): Double = (x * 1000.0).roundToLong() / 1000.0

    private fun mmss(ms: Long): String {
        val total = if (ms < 0) 0L else ms / 1000L
        val m = total / 60L
        val s = total % 60L
        return "$m:${if (s < 10) "0$s" else "$s"}"
    }

    private fun oneDp(x: Double): String {
        val r = (x * 10.0).roundToLong()
        val whole = r / 10
        val frac = abs(r % 10)
        return "$whole.$frac"
    }
}
