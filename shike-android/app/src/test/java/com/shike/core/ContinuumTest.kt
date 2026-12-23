package com.shike.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 接力包与接力卡。
 *
 * 核心两条：过期就是过期（24 小时）；前三张卡片必须各自说清「为什么排在这儿」。
 */
class ContinuumTest {

    private val now = 1_700_000_000_000L
    private val hour = 3_600_000L

    private fun scene(): Scene = SceneOps.create(
        id = "S-0712",
        course = "高等数学",
        session = "第 7 讲 · 微分中值定理",
        startedAt = now - hour,
        durationMs = 2_760_000L,
        material = listOf(Material(fp = "sha256:9f7c", title = "第7讲.pdf", pages = 18)),
        devices = listOf(Device(id = "phone", name = "本机手机")),
    ).copy(
        anchor = listOf(
            Anchor(id = "a1", page = 3, x = 0.6f, tMs = 130_000L, ctx = "9f3c2a71", chunk = "c71d", conf = 0.9),
            Anchor(id = "a2", page = 12, x = 0.4f, tMs = 2_040_000L, ctx = "7b1d5e04", chunk = "aa90", conf = 0.9),
        ),
        progress = mapOf(
            "page" to NumField(12.0, Stamp.ZERO),
            "seg" to NumField(5.0, Stamp.ZERO),
            "tMs" to NumField(2_040_000.0, Stamp.ZERO),
        ),
        todos = listOf(
            Todo(id = "t1", text = "把条件抄到笔记第一页"),
            Todo(id = "t2", text = "补拍 p.9 的照片", dueMs = now - 20L * hour),
            Todo(id = "t3", text = "整理课后题", done = true),
        ),
    )

    @Test
    fun `接力包二十四小时内有效`() {
        val relay = Continuum.pack(scene(), emptyList(), now)
        assertEquals("过期时刻就是打包时刻 + 24 小时", now + Config.RELAY_TTL_HOURS * hour, relay.expiresAt)
        assertEquals("S-0712", relay.sceneId)
        assertTrue(Continuum.isValid(relay, now))
        assertTrue(Continuum.isValid(relay, now + 23L * hour))
    }

    @Test
    fun `接力包过二十五小时失效`() {
        val relay = Continuum.pack(scene(), emptyList(), now)
        assertFalse("恰好到点就失效", Continuum.isValid(relay, now + Config.RELAY_TTL_HOURS * hour))
        assertFalse(Continuum.isValid(relay, now + 25L * hour))
    }

    @Test
    fun `接力包体积用真实序列化字节`() {
        val relay = Continuum.pack(scene(), emptyList(), now)
        assertTrue(relay.payloadKb > 0.0)
        assertTrue(
            "体积不能比现场本身还小——它至少装了整份现场",
            relay.payloadKb >= SceneCodec.sizeKb(scene()),
        )
    }

    @Test
    fun `包里装未合并操作且同 id 只留一条`() {
        val op = Op(id = "phone-1", kind = "edge", payload = "{}", t = Stamp(1, "phone"))
        val relay = Continuum.pack(scene(), listOf(op, op), now)
        assertEquals(1, relay.ops.size)
        assertTrue(relay.slices.contains("S-0712"))
        assertTrue("说明里要写清装了什么", relay.slices.contains("未合并操作"))
    }

    @Test
    fun `接力卡取三个且每张都有理由`() {
        val demo = Seed.demo()
        val cards = Continuum.handoff(demo.scene, demo.cards, Seed.demoNow(demo.scene.startedAt))
        assertEquals(Config.HANDOFF_SIZE, cards.size)
        assertEquals(listOf(1, 2, 3), cards.map { it.index })
        for (c in cards) {
            assertTrue("每张卡都要有标题", c.title.isNotEmpty())
            assertTrue("理由必须说清为什么排在这儿", c.reason.contains("当前排第 ${c.index} 件"))
            assertFalse("理由不应把内部排序术语带给初学者", c.reason.contains("权重") || c.reason.contains("紧迫度"))
        }
        // 三类的 score 是权重 × 紧迫度，排序必须单调不增
        val ranks = cards.map { it.rank }
        assertEquals("得分必须从高到低", ranks.sortedDescending(), ranks)
    }

    @Test
    fun `逾期未完成排在下一自然动作前面`() {
        val cards = Continuum.handoff(scene(), emptyList(), now)
        assertEquals("候选只有三件，刚好装满三张", 3, cards.size)
        assertEquals("逾期 20 小时的未完成动作最该先做", Continuum.KIND_TODO, cards[0].kind)
        assertTrue("逾期的理由要写明已经逾期多久", cards[0].reason.contains("已逾期"))
        assertEquals(Continuum.KIND_NEXT, cards[1].kind)
        assertTrue("下一自然动作要说明是停下的位置之后", cards[1].reason.contains("p.12"))
    }

    @Test
    fun `候选不够就少给不凑数`() {
        val bare = SceneOps.create(id = "S-0001", course = "毛概", durationMs = 600_000L)
        val cards = Continuum.handoff(bare, emptyList(), now)
        assertEquals("只有一个下一自然动作，就只给一张", 1, cards.size)
        assertEquals(Continuum.KIND_NEXT, cards[0].kind)
    }

    @Test
    fun `待查证的卡不进接力卡`() {
        val verifying = Card(
            id = "v1",
            box = 3,
            dueMs = now - 5L * hour,
            q = "柯西为什么要求 g′≠0",
            a = "还没想明白",
            state = STATE_VERIFYING,
        )
        val cards = Continuum.handoff(scene(), listOf(verifying), now)
        assertTrue("待查证的卡还没结论，催它复习没有意义", cards.none { it.kind == Continuum.KIND_CARD })
    }

    @Test
    fun `到期复习卡按逾期程度进榜`() {
        val dueCards = listOf(
            Card(id = "c1", box = 1, dueMs = now - 2L * hour, q = "罗尔的条件", a = "闭区间连续"),
            Card(id = "c2", box = 2, dueMs = now + 1L * hour, q = "还没到期", a = "不该出现"),
        )
        val cards = Continuum.handoff(scene(), dueCards, now)
        assertTrue(cards.any { it.kind == Continuum.KIND_CARD && it.title == "罗尔的条件" })
        assertTrue("没到期的卡不进接力卡", cards.none { it.title == "还没到期" })
    }

    @Test
    fun `摘要说清停在哪与还剩几件`() {
        val text = Continuum.summarize(scene())
        assertTrue(text.contains("高等数学"))
        assertTrue(text.contains("p.12"))
        assertTrue(text.contains("未完成 2 项"))
    }
}
