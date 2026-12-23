package com.shike.app.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.shike.app.data.AppFiles
import com.shike.core.Anchors
import com.shike.core.AuditEntry
import com.shike.core.Card
import com.shike.core.CheckItem
import com.shike.core.CheckState
import com.shike.core.ClockTier
import com.shike.core.Config
import com.shike.core.Continuum
import com.shike.core.Demo
import com.shike.core.Edge
import com.shike.core.ExportResult
import com.shike.core.Exporter
import com.shike.core.Gap
import com.shike.core.HandoffAction
import com.shike.core.LagEstimate
import com.shike.core.Leitner
import com.shike.core.MergeResult
import com.shike.core.Op
import com.shike.core.PendingItem
import com.shike.core.Projection
import com.shike.core.Quality
import com.shike.core.Relay
import com.shike.core.Scene
import com.shike.core.SceneCodec
import com.shike.core.SceneMerge
import com.shike.core.SceneOps
import com.shike.core.Seed
import com.shike.core.Segment
import com.shike.core.Stamp
import com.shike.core.SyncTier
import com.shike.core.Tally
import com.shike.core.TimeBase
import com.shike.core.Anchor
import com.shike.core.Sync
import com.shike.core.Todo

/**
 * 界面状态。所有屏幕都只读这里的 [model]，动作一律走下面那些方法。
 *
 * 为什么要一个状态机而不是每个屏自己算：计划书 O3 要求「接续质量可观测」，
 * 那就意味着「待确认数」「到期卡数」「待合并操作数」在五个屏里必须是同一个数。
 * 各自算一遍迟早会对不上，而用户一旦发现两个屏的数字不一样，
 * 就不会再相信任何一处统计。
 */
class ShikeState(private val files: AppFiles?) {

    private val demo: Demo = Seed.demo()
    private val dev = "phone-7f2a"

    private var scene: Scene = loadScene() ?: demo.scene
    private var cards: List<Card> = loadCards() ?: demo.cards
    private var ops: List<Op> = loadOps()
    private var overrides: Map<String, CheckState> = loadOverrides()

    /** 本机模拟的网络条件，用来演示三档同步的判定。 */
    private var loss: Double = 0.12
    private var rttMs: Long = 520
    private var lastFlushMs: Long = 0L
    private var tierNote: String = ""

    private var relay: Relay? = null
    private var exportResult: ExportResult? = null
    private var mergeReport: MergeResult? = null

    /** 拍照之后时基的三档估计，顶栏那颗小圆点显示的就是它。 */
    private var lag: LagEstimate = TimeBase.estimate(
        recording = syntheticRecording(),
        fs = Config.SAMPLE_RATE,
        expectedAtMs = 1_200L,
        rttMs = rttMs,
    )

    var model: ShikeUiModel by mutableStateOf(build())
        private set

    // —— 内部：重建投影 ——

    private fun build(): ShikeUiModel {
        val segments = demo.segments
        val gaps = Quality.detectGaps(
            segments = segments,
            photoPages = demo.photoPages,
            materialPages = scene.material.firstOrNull()?.pages ?: 0,
            durationMs = scene.durationMs,
        )
        val items = Quality.checklist(scene, segments, demo.photoPages)
            .map { if (overrides.containsKey(it.id)) it.copy(state = overrides.getValue(it.id)) else it }
        val now = demoNow()
        return ShikeUiModel(
            scene = scene,
            projection = SceneOps.project(scene),
            segments = segments,
            gaps = gaps,
            checkItems = items,
            tally = Quality.tally(items),
            cards = cards,
            dueCards = Leitner.due(cards, now),
            handoff = Continuum.handoff(scene, cards, now),
            clockTier = lag.tier,
            clockConf = lag.conf,
            clockWhy = lag.why,
            clockLagMs = lag.lagMs,
            syncTier = Sync.tier(loss, rttMs),
            syncWhy = tierNote.ifEmpty { defaultTierWhy() },
            pendingOps = ops.size,
            audit = mergeReport?.audit ?: emptyList(),
            pendingQueue = mergeReport?.pending ?: emptyList(),
            relay = relay,
            export = exportResult,
            photoPages = demo.photoPages,
            questions = demo.questions,
            budget = SceneCodec.budgetReport(scene),
            networkLoss = loss,
            networkRtt = rttMs,
            nowMs = now,
            demoNowMs = now,
            storageError = files?.lastWriteError,
        )
    }

    /**
     * 演示时钟固定取场景结束后三分钟，与 [Seed.demo] 生成卡片时使用同一时刻。
     * 这样复习页展示的「已到期」不会因设备真实日期而漂移。
     */
    private fun demoNow(): Long = Seed.demoNow(scene.startedAt)

    private fun refresh() {
        persist()
        model = build()
    }

    private fun defaultTierWhy(): String = when (Sync.tier(loss, rttMs)) {
        SyncTier.ONLINE -> "丢包 ${(loss * 100).toInt()}% · RTT ${rttMs} ms，走增量直传"
        SyncTier.WEAK -> "丢包 ${(loss * 100).toInt()}% · RTT ${rttMs} ms，攒 2 秒一批再发"
        SyncTier.OFFLINE -> "丢包 ${(loss * 100).toInt()}% · RTT ${rttMs} ms，只写本地日志"
    }

    // —— 动作 ——

    /** 拍一页：真的跑一次声学时基，把估算到的时延写进锚点。 */
    fun capturePage() {
        val nextPage = (SceneOps.project(scene).page + 1).coerceAtMost(scene.material.firstOrNull()?.pages ?: 99)
        val expected = (SceneOps.project(scene).tMs + 48_000L)
        lag = TimeBase.estimate(
            recording = syntheticRecording(),
            fs = Config.SAMPLE_RATE,
            expectedAtMs = expected,
            rttMs = rttMs,
        )
        val at = expected + lag.lagMs
        val anchor = Anchor(
            id = "a-${scene.anchor.size + 1}-p$nextPage",
            page = nextPage,
            x = 0.5f,
            tMs = at,
            ctx = Anchors.contextOf(DEMO_PAGE_TEXT(nextPage), 200),
            chunk = "c-$nextPage",
            conf = lag.conf,
            t = SceneOps.tick(scene.clock, dev),
        )
        scene = scene.copy(
            anchor = (scene.anchor + anchor).take(Config.LIMIT_ANCHOR),
            clock = anchor.t,
        )
        scene = SceneOps.applyProgress(scene, mapOf("page" to nextPage.toDouble(), "tMs" to at.toDouble()), dev)
        tierNote = "刚拍下第 $nextPage 页，时基来自${lag.tier.label}"
        refresh()
    }

    /** 说一句：写一条意图，同时把它留成一条笔记边。 */
    fun speak(text: String) {
        if (text.isBlank()) return
        scene = SceneOps.applyIntent(scene, text.trim(), dev)
        scene = SceneOps.addEdge(
            scene,
            Edge(
                id = "e-${System.currentTimeMillis()}",
                from = "intent",
                to = SceneOps.project(scene).anchorOf.keys.lastOrNull() ?: "a-1",
                text = text.trim().takeBytesLocal(Config.LIMIT_INTENT),
            ),
            dev,
        )
        refresh()
    }

    /** 记一条：进未完成动作，接力卡会把它排进去。 */
    fun addTodo(text: String) {
        if (text.isBlank()) return
        val todo = Todo(
            id = "t-${System.currentTimeMillis()}",
            text = text.trim(),
            dueMs = model.nowMs + 86_400_000L,
        )
        scene = SceneOps.addTodo(scene, todo, dev)
        refresh()
    }

    fun toggleTodo(id: String) {
        scene = SceneOps.toggleTodo(scene, id, dev)
        refresh()
    }

    /** 核对一条：一键改 / 跳过（记为未核对）/ 记为无误。改完会清掉它的 stale 标记。 */
    fun resolve(itemId: String, state: CheckState, fixText: String? = null) {
        overrides = overrides + (itemId to state)
        if (fixText != null) {
            val item = model.checkItems.firstOrNull { it.id == itemId }
            if (item != null) {
                scene = SceneOps.addEdge(
                    scene,
                    Edge(
                        id = "fix-${itemId}",
                        from = "check",
                        to = item.id,
                        kind = Edge.KIND_QUESTION,
                        text = fixText.trim(),
                    ),
                    dev,
                )
            }
        }
        // 被改过的那条不再算 stale
        scene = scene.copy(derived = scene.derived.copy(stale = scene.derived.stale - itemId))
        refresh()
    }

    fun grade(cardId: String, correct: Boolean) {
        cards = cards.map { if (it.id == cardId) Leitner.review(it, correct, model.nowMs) else it }
        refresh()
    }

    /**
     * 手动合并：模拟对端副本（平板）与本地合并。
     * 为了让「删除优先」「结构性冲突」这两条规则真的能看见，
     * 对端副本里故意删掉一条本地改过的证据边，并同时改写另一条。
     */
    fun mergeWithPeer() {
        val peer = scene.copy(
            clock = Stamp(scene.clock.n + 3, "tablet-91c4"),
            edges = scene.edges.mapIndexed { i, e ->
                when {
                    i == 0 && !e.deleted -> e.copy(deleted = true, snapshot = e, t = Stamp(scene.clock.n + 2, "tablet-91c4"))
                    i == 1 -> e.copy(text = e.text + "（平板补了一句）", t = Stamp(scene.clock.n + 1, "tablet-91c4"))
                    else -> e
                }
            },
            todos = scene.todos.map { it.copy(done = it.done || it.text.contains("复习")) },
        )
        mergeReport = SceneMerge.merge(scene, peer, at = model.nowMs)
        scene = mergeReport!!.scene
        tierNote = "已与平板合并：${mergeReport!!.audit.size} 条自动裁决，${mergeReport!!.pending.size} 条待你裁决"
        lastFlushMs = model.nowMs
        refresh()
    }

    fun changeNetwork(nextLoss: Double, nextRtt: Long) {
        loss = nextLoss
        rttMs = nextRtt
        tierNote = ""
        val t = Sync.tier(loss, rttMs)
        val batch = Sync.pending(ops, model.nowMs, lastFlushMs)
        tierNote = "切换到${t.label}：" + defaultTierWhy() + "；" + batch.ops.size + " 条操作" +
            if (t == SyncTier.OFFLINE) "压进接力包" else "待提交"
        refresh()
    }

    fun packRelay() {
        relay = Continuum.pack(scene, ops, model.nowMs)
        refresh()
    }

    fun exportHtml() {
        exportResult = Exporter.export(scene, model.segments, model.checkItems)
        refresh()
    }

    fun dropPendingItem(id: String) {
        mergeReport = mergeReport?.let { it.copy(pending = it.pending.filter { p -> p.target != id }) }
        refresh()
    }

    // —— 持久化 ——

    private fun loadScene(): Scene? =
        files?.readText(FILE_SCENE)?.let { runCatching { SceneCodec.decode(it) }.getOrNull() }

    private fun loadCards(): List<Card>? {
        val rows = files?.readRows(FILE_CARDS) ?: return null
        if (rows.isEmpty()) return null
        return rows.mapNotNull { r ->
            if (r.size < 6) return@mapNotNull null
            Card(
                id = r[0],
                box = r[1].toIntOrNull() ?: 1,
                dueMs = r[2].toLongOrNull() ?: 0L,
                state = r[3],
                q = r[4],
                a = r[5],
            )
        }
    }

    private fun loadOps(): List<Op> {
        val rows = files?.readRows(FILE_OPS) ?: return emptyList()
        return rows.mapNotNull { r ->
            if (r.size < 5) return@mapNotNull null
            Op(id = r[0], kind = r[1], payload = r[2], t = Stamp(r[3].toIntOrNull() ?: 0, r[4]))
        }
    }

    private fun loadOverrides(): Map<String, CheckState> {
        val rows = files?.readRows(FILE_OVERRIDES) ?: return emptyMap()
        return rows.mapNotNull { r ->
            if (r.size < 2) return@mapNotNull null
            val state = runCatching { CheckState.valueOf(r[1]) }.getOrNull() ?: return@mapNotNull null
            r[0] to state
        }.toMap()
    }

    private fun persist() {
        files ?: return
        files.beginWriteBatch()
        files.writeText(FILE_SCENE, SceneCodec.encode(scene))
        files.writeRows(FILE_CARDS, cards.map { listOf(it.id, it.box.toString(), it.dueMs.toString(), it.state, it.q, it.a) })
        files.writeRows(FILE_OPS, ops.map { listOf(it.id, it.kind, it.payload, it.t.n.toString(), it.t.dev) })
        files.writeRows(FILE_OVERRIDES, overrides.map { listOf(it.key, it.value.name) })
    }

    companion object {
        private const val FILE_SCENE = "scene.continuum"
        private const val FILE_CARDS = "cards.txt"
        private const val FILE_OPS = "ops.txt"
        private const val FILE_OVERRIDES = "checks.txt"
    }
}

/** 内核没有暴露 takeBytes，这里按同样的语义截断，避免界面层直接写死 140。 */
private fun String.takeBytesLocal(max: Int): String =
    if (toByteArray(Charsets.UTF_8).size <= max) this
    else {
        var end = length
        while (end > 0 && substring(0, end).toByteArray(Charsets.UTF_8).size > max) end--
        substring(0, end)
    }

private fun syntheticRecording(): DoubleArray {
    // 一段 6 秒的「录音」：底噪 + 1.2 秒处的提示音，用来演示声学时基能真的把时延找回来
    val fs = Config.SAMPLE_RATE
    val n = fs * 6
    val out = DoubleArray(n)
    val chime = TimeBase.chime(fs)
    val rnd = java.util.Random(7)
    for (i in 0 until n) out[i] = (rnd.nextDouble() - 0.5) * 0.02
    val at = fs * 12 / 10
    for (i in chime.indices) if (at + i < n) out[at + i] += chime[i]
    return out
}

/** 演示用的第 n 页讲义文字（锚点上下文指纹从这里取）。 */
private fun DEMO_PAGE_TEXT(page: Int): String = when (page) {
    12 -> "定理 3.2（拉格朗日中值定理）设函数 f 在闭区间 [a,b] 上连续，在开区间 (a,b) 内可导，则存在 ξ∈(a,b) 使 f'(ξ)=(f(b)-f(a))/(b-a)。"
    13 -> "几何意义：曲线上至少存在一点，其切线平行于连接两端点的弦。注意「连续」与「可导」两个条件缺一不可。"
    else -> "第 $page 页讲义内容：微分中值定理的推论与例题。"
}
