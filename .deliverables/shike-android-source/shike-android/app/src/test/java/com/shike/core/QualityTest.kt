package com.shike.core

import kotlin.math.exp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 置信度、缺口与待确认清单的测试：对齐 `tests/core.test.mjs` 里
 * segmentConfidence / confTier / detectGaps / buildChecklist / tally / markStale 的断言，
 * 重点钉住计划书 O1「不假绿灯」：拿不准的必须是 unknown，不许并进 pass。
 */
class QualityTest {

    @Test
    fun `单段置信度：两件事相乘，算不出来就按 0`() {
        assertEquals(1.0, Quality.segmentConf(0.0, 0.0), 1e-12)
        assertEquals("exp(avgLogProb) × (1 - noSpeechProb)", exp(-1.0) * 0.5, Quality.segmentConf(-1.0, 0.5), 1e-12)
        assertEquals("算不出来时落到 0，不许把 NaN 传下去", 0.0, Quality.segmentConf(Double.NEGATIVE_INFINITY, 0.0), 1e-12)
        assertTrue("静音概率 0.9 的段必须是低档", Quality.segmentConf(0.0, 0.9) < Config.CONF_LOW)
        assertEquals("概率不许越界", 1.0, Quality.segmentConf(0.0, -0.5), 1e-12)
    }

    @Test
    fun `置信度三段：高低两档的分界点，边界归上档`() {
        assertEquals(Band.HIGH, Quality.band(0.99))
        assertEquals(Band.HIGH, Quality.band(Config.CONF_HIGH))
        assertEquals(Band.MID, Quality.band(Config.CONF_HIGH - 0.01))
        assertEquals(Band.MID, Quality.band(Config.CONF_LOW))
        assertEquals(Band.LOW, Quality.band(Config.CONF_LOW - 0.01))
        assertEquals(Band.LOW, Quality.band(0.0))
    }

    @Test
    fun `缺口 R1：长静音且其间翻过页才算疑似漏录`() {
        val withTurn = listOf(
            Segment(0L, 600_000L, 0.90, "第一节"),
            Segment(800_000L, 1_200_000L, 0.90, "第二节", pageTurn = true),
        )
        val gaps = Quality.detectGaps(withTurn, emptySet(), 0, 1_200_000L)
        val silence = gaps.filter { it.kind == Quality.GAP_SILENCE }
        assertEquals("静音 200 s 且其间翻过页，必须报一条", 1L, silence.size.toLong())
        assertTrue("why 要说清是漏录：${silence.first().why}", silence.first().why.contains("漏录"))
        assertTrue("翻页次数要写进 why", silence.first().why.contains("1"))

        val noTurn = listOf(
            Segment(0L, 600_000L, 0.90, "第一节"),
            Segment(800_000L, 1_200_000L, 0.90, "第二节"),
        )
        assertTrue(
            "没翻页的长静音可能只是下课，不该报漏录",
            Quality.detectGaps(noTurn, emptySet(), 0, 1_200_000L).none { it.kind == Quality.GAP_SILENCE },
        )
    }

    @Test
    fun `缺口 R2：照片覆盖不到六成就算疑似缺页`() {
        val segments = listOf(Segment(0L, 600_000L, 0.90, "全课"))
        val thin = Quality.detectGaps(segments, setOf(1, 2, 3), 10, 600_000L)
        val coverage = thin.filter { it.kind == Quality.GAP_COVERAGE }
        assertEquals("3/10 的覆盖必须报一条", 1L, coverage.size.toLong())
        assertTrue("why 要写清覆盖率与总页数：${coverage.first().why}", coverage.first().why.contains("10"))
        assertTrue("why 要指出缺页：${coverage.first().why}", coverage.first().why.contains("缺"))

        val ok = Quality.detectGaps(segments, (1..8).toSet(), 10, 600_000L)
        assertTrue("八成覆盖不该报缺页", ok.none { it.kind == Quality.GAP_COVERAGE })

        val noMaterial = Quality.detectGaps(segments, emptySet(), 0, 600_000L)
        assertTrue("没有课件页数时不做覆盖率判断", noMaterial.none { it.kind == Quality.GAP_COVERAGE })
    }

    @Test
    fun `缺口 R3：滑窗内低置信占比过高才算听不清`() {
        // 六段低置信、每段相隔 60 s：以任意一段为中心的 [Config.WINDOW_MS] 窗内都有 3/6。
        val lows = (0 until 6).map { Segment(it * 60_000L, it * 60_000L + 60_000L, 0.40, "低置信") }
        assertTrue(
            "成片低置信必须报一条听不清",
            Quality.detectGaps(lows, emptySet(), 0, 360_000L).any { it.kind == Quality.GAP_UNCLEAR },
        )

        // 只有三段低置信：不够统计意义（quality.js 的前置门槛是 4 段），不报。
        val few = (0 until 3).map { Segment(it * 60_000L, it * 60_000L + 60_000L, 0.40, "低置信") }
        assertTrue(
            "段数太少时不报听不清",
            Quality.detectGaps(few, emptySet(), 0, 180_000L).none { it.kind == Quality.GAP_UNCLEAR },
        )

        // 高置信段即使密集也不该报。
        val high = (0 until 6).map { Segment(it * 60_000L, it * 60_000L + 60_000L, 0.92, "清楚") }
        assertTrue(
            "高置信不该报听不清",
            Quality.detectGaps(high, emptySet(), 0, 360_000L).none { it.kind == Quality.GAP_UNCLEAR },
        )
    }

    @Test
    fun `清单三态并存，tally 单独计 unknown`() {
        val scene = Scene(
            id = "S-1",
            startedAt = 1_000L,
            durationMs = 600_000L,
            material = listOf(Material("fp-material", "高等数学", 10)),
            anchor = listOf(Anchor("a1", 3, 0.5f, 120_000L, "c1", "h1", Config.CONF_ACOUSTIC)),
            edges = listOf(Edge("e1", "note-1", "a1", deleted = true, text = "被删的笔记")),
            todos = listOf(Todo("t1", "整理第 3 页的例题")),
        )
        val items = Quality.checklist(scene)
        val states = items.map { it.state }.toSet()
        assertEquals(
            "pass / fail / unknown 必须并存，实测 $states",
            setOf(CheckState.PASS, CheckState.FAIL, CheckState.UNKNOWN),
            states,
        )

        val tally = Quality.tally(items)
        assertEquals("三列之和要等于条数", items.size.toLong(), (tally.pass + tally.fail + tally.unknown).toLong())
        assertTrue("三态都要有计数", tally.pass > 0 && tally.fail > 0 && tally.unknown > 0)

        // unknown 绝不许被折进 pass：一条只有 pass 的清单，pass 必须是 1、unknown 必须是 0。
        val onlyPass = listOf(items.first { it.state == CheckState.PASS })
        assertEquals(Tally(pass = 1, fail = 0, unknown = 0), Quality.tally(onlyPass))
        assertEquals(Tally(pass = 0, fail = 0, unknown = 0), Quality.tally(emptyList()))
    }

    @Test
    fun `降级时基与被删证据都标 stale，拿不准的不冒充 pass`() {
        val scene = Scene(
            id = "S-2",
            startedAt = 1_000L,
            durationMs = 600_000L,
            material = listOf(Material("fp-material", "高等数学", 10)),
            anchor = listOf(
                Anchor("a1", 3, 0.5f, 120_000L, "c1", "h1", Config.CONF_ACOUSTIC),
                // 只有系统时间的锚点：这就是计划书里「降级的时基」。
                Anchor("a5", 5, 0.5f, 300_000L, "c5", "h5", Config.CONF_SYSTEM),
            ),
            edges = listOf(Edge("e1", "note-1", "a5", deleted = true)),
            todos = listOf(Todo("t1", "整理第 5 页的例题")),
        )
        val items = Quality.checklist(scene)

        val clock = items.first { it.id == "chk-clock" }
        assertEquals("时基降级时总览不许给 pass", CheckState.UNKNOWN, clock.state)
        assertTrue("降级的时基要标 stale", clock.stale)
        assertTrue(
            "系统时间锚点要单独进清单并标 stale",
            items.any { it.id == "chk-anchor-a5" && it.stale && it.state == CheckState.UNKNOWN },
        )
        assertTrue(
            "被删的证据要标 stale 且是 fail",
            items.any { it.kind == Quality.KIND_DELETED && it.stale && it.state == CheckState.FAIL },
        )
        assertTrue(
            "未完成的待办要进清单",
            items.any { it.kind == Quality.KIND_TODO && it.state == CheckState.UNKNOWN },
        )
        assertEquals("这一场没有一条能算「通过了」", 0L, Quality.tally(items).pass.toLong())
    }

    @Test
    fun `没有锚点时总览是 unknown，不是 pass`() {
        val scene = Scene(id = "S-3")
        val items = Quality.checklist(scene)
        val clock = items.first { it.id == "chk-clock" }
        assertEquals("没有证据就不许给 pass", CheckState.UNKNOWN, clock.state)
        assertTrue("要说清「还没开始」：${clock.title}", clock.title.contains("还没有"))
    }

    @Test
    fun `清单里的缺口也用同一套三态`() {
        val scene = Scene(
            id = "S-4",
            startedAt = 0L,
            durationMs = 1_200_000L,
            material = listOf(Material("fp-material", "高等数学", 12)),
            anchor = listOf(Anchor("a1", 2, 0.5f, 60_000L, "c1", "h1", Config.CONF_ACOUSTIC)),
        )
        val segments = listOf(
            Segment(0L, 600_000L, 0.90, "第一节"),
            Segment(800_000L, 1_000_000L, 0.40, "第二节", pageTurn = true),
        )
        val items = Quality.checklist(scene, segments, setOf(1, 2))
        assertTrue("缺口条目必须是 unknown，不许是 pass", items.filter { it.kind == Quality.KIND_GAP }.isNotEmpty())
        assertTrue(
            "缺口条目标成 unknown",
            items.filter { it.kind == Quality.KIND_GAP }.all { it.state == CheckState.UNKNOWN },
        )
    }
}
