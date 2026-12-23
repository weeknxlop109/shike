package com.shike.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 五盒复习的行为契约。
 *
 * 这里断言的是「学生手里的卡片会怎样变」，不是内部实现：
 * 答对进盒 / 答错回第 1 盒 / 待查证的卡一动不动 / 封顶第 5 盒 / 到期只取到点的。
 */
class LeitnerTest {

    private val day = 86_400_000L
    private val now = 1_700_000_000_000L

    private fun card(box: Int, dueMs: Long = now, state: String = STATE_UNDERSTOOD): Card =
        Card(id = "c$box", box = box, dueMs = dueMs, q = "问", a = "答", state = state)

    @Test
    fun `答对进下一盒并按配置的天数推后到期`() {
        val once = Leitner.review(card(box = 2), correct = true, nowMs = now)
        assertEquals(3, once.box)
        // 第 3 盒 = 4 天（Config.LEITNER_DAYS），数字只在 Config 里写一次
        assertEquals(now + 4L * day, once.dueMs)
        assertEquals(STATE_UNDERSTOOD, once.state)
    }

    @Test
    fun `答错回第一盒并且明天再见`() {
        val once = Leitner.review(card(box = 4), correct = false, nowMs = now)
        assertEquals(1, once.box)
        assertEquals(now + 1L * day, once.dueMs)
        assertEquals(STATE_UNRESOLVED, once.state)
    }

    @Test
    fun `待查证的卡盒子与到期时间都不动`() {
        val due = now - 3L * day
        val before = card(box = 3, dueMs = due, state = STATE_VERIFYING)
        val after = Leitner.review(before, correct = true, nowMs = now)
        assertEquals("待查证的卡不该因为答对而进盒", 3, after.box)
        assertEquals("待查证的卡不该被推后到期", due, after.dueMs)
        assertEquals(STATE_VERIFYING, after.state)

        val again = Leitner.review(before, correct = false, nowMs = now)
        assertEquals("答错也不能把待查证的卡拉回第 1 盒", 3, again.box)
        assertEquals(due, again.dueMs)
    }

    @Test
    fun `第五盒封顶不再进盒`() {
        val top = card(box = Config.LEITNER_MAX_BOX)
        val after = Leitner.review(top, correct = true, nowMs = now)
        assertEquals(Config.LEITNER_MAX_BOX, after.box)
        assertEquals(now + Config.LEITNER_DAYS.getValue(Config.LEITNER_MAX_BOX) * day, after.dueMs)
    }

    @Test
    fun `五盒间隔就是配置里的那五个数`() {
        for (box in 1..Config.LEITNER_MAX_BOX) {
            val expected = Config.LEITNER_DAYS.getValue(box).toLong() * day
            assertEquals("第 $box 盒的间隔", expected, Leitner.intervalDays(box) * day)
        }
        assertTrue(Leitner.intervalDays(Config.LEITNER_MAX_BOX) > Leitner.intervalDays(1))
    }

    @Test
    fun `到期时间单调不减`() {
        // 时钟被拨回到答案之后是不可能的，但设备时间回拨很常见：
        // 卡片的到期不能被推到比现在更早，否则刚答完就立刻又到期。
        val future = now + 30L * day
        val once = Leitner.review(card(box = 1, dueMs = future), correct = true, nowMs = now)
        assertTrue("到期时间不能倒退", once.dueMs >= future)

        val wrong = Leitner.review(card(box = 3, dueMs = future), correct = false, nowMs = now)
        assertTrue("答错允许提前到今天，但不早于现在 + 1 天的最小间隔", wrong.dueMs >= now + day)
    }

    @Test
    fun `到期只取到点的卡并按紧迫程度排序`() {
        val late = card(box = 1, dueMs = now - 10L * day)
        val mid = card(box = 2, dueMs = now - 3L * day)
        val soon = card(box = 3, dueMs = now - 1_000L)
        val future = card(box = 4, dueMs = now + 1L)

        val due = Leitner.due(listOf(future, soon, late, mid), nowMs = now)

        assertEquals(3, due.size)
        assertEquals(listOf("c1", "c2", "c3"), due.map { it.id })
        assertEquals("越早到期的越靠前", late.id, due.first().id)

        assertTrue("到点这一刻就算到期", Leitner.due(listOf(future), nowMs = now + 1L).isNotEmpty())
        assertTrue(Leitner.due(emptyList(), nowMs = now).isEmpty())
    }
}
