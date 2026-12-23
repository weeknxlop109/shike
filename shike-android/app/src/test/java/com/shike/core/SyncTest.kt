package com.shike.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * 三档同步：判定、幂等、攒批。
 *
 * 三条断言分别对应计划书里的三句话：
 * 「阈值全在 Config」、「重放不产生重复」、「弱网攒满 2 秒再发」。
 */
class SyncTest {

    private val now = 1_700_000_000_000L

    private fun op(id: String, n: Int = 1): Op = Op(id = id, kind = "edge", payload = "{}", t = Stamp(n, "phone"))

    @Test
    fun `丢包与延迟决定三档`() {
        assertEquals(SyncTier.ONLINE, Sync.tier(0.01, 80L))
        assertEquals(SyncTier.WEAK, Sync.tier(0.12, 620L))
        assertEquals("丢包过半一律离线，不看延迟", SyncTier.OFFLINE, Sync.tier(0.50, 60L))
        assertEquals("延迟超 1200 ms 也是离线", SyncTier.OFFLINE, Sync.tier(0.01, 1_500L))
        assertEquals("丢包为 0 但延迟 900 ms 是弱网", SyncTier.WEAK, Sync.tier(0.0, 900L))
        assertEquals("丢包 20% 但延迟很小仍是弱网", SyncTier.WEAK, Sync.tier(0.20, 90L))
    }

    @Test
    fun `门限本身归于弱网档`() {
        // 5–30% / 400–1200 ms 是闭区间的写法：恰好踩在门限上不算在线，也不算离线。
        assertEquals(SyncTier.WEAK, Sync.tier(Config.LOSS_ONLINE, 100L))
        assertEquals(SyncTier.WEAK, Sync.tier(0.0, Config.RTT_OK_MS))
        assertEquals(SyncTier.WEAK, Sync.tier(Config.LOSS_WEAK, 1_100L))
        assertEquals(SyncTier.WEAK, Sync.tier(0.0, Config.RTT_WEAK_MS))
        assertEquals("超过 30% 才离线", SyncTier.OFFLINE, Sync.tier(0.3001, 100L))
    }

    @Test
    fun `测不出网络时按最差算`() {
        assertEquals(SyncTier.OFFLINE, Sync.tier(Double.NaN, 100L))
        assertEquals("负延迟当 0 处理，不能因此判离线", SyncTier.ONLINE, Sync.tier(0.0, -5L))
    }

    @Test
    fun `同一条操作重放只留一条`() {
        val one = op("phone-1", n = 1)
        val log = Sync.append(Sync.append(emptyList(), one), one)
        assertEquals(1, log.size)

        // 重放时内容被改过也不行：幂等靠 id，不靠内容
        val tampered = one.copy(payload = "{\"changed\":true}")
        val log2 = Sync.append(log, tampered)
        assertEquals(1, log2.size)
        assertEquals("保留第一次的样子", "{}", log2.first().payload)

        val other = op("phone-1", n = 2)
        assertEquals(1, Sync.append(listOf(one), other).size)
    }

    @Test
    fun `空 id 的操作拒绝入账`() {
        try {
            Sync.append(emptyList(), op(""))
            fail("空 id 应当被拒绝：幂等重放没有 id 就认不出人")
        } catch (e: IllegalArgumentException) {
            assertTrue(e.message!!.contains("id"))
        }
    }

    @Test
    fun `在线档立刻发`() {
        Sync.setNetwork(0.01, 80L)
        val log = listOf(op("a", 3), op("b", 1))
        val batch = Sync.pending(log, now, now)
        assertEquals(SyncTier.ONLINE, batch.tier)
        assertEquals(2, batch.ops.size)
        assertEquals("在线档的 flushAtMs 就是现在", now, batch.flushAtMs)
        assertEquals("按 Lamport 排序后发", listOf("b", "a"), batch.ops.map { it.id })
        assertTrue(batch.why.contains("在线"))
    }

    @Test
    fun `弱网不足两秒先攒着`() {
        Sync.setNetwork(0.12, 620L)
        val log = listOf(op("a"))
        val batch = Sync.pending(log, now, now)
        assertEquals(SyncTier.WEAK, batch.tier)
        assertTrue("不到 2 秒不发", batch.ops.isEmpty())
        assertEquals(now + Config.SYNC_BATCH_MS, batch.flushAtMs)
        assertTrue("理由要说清是谁越了线", batch.why.contains("丢包"))
    }

    @Test
    fun `弱网攒满两秒一起发`() {
        Sync.setNetwork(0.12, 620L)
        val log = listOf(op("a", 1), op("b", 2))
        val batch = Sync.pending(log, now + Config.SYNC_BATCH_MS, now)
        assertEquals(SyncTier.WEAK, batch.tier)
        assertEquals("攒满 2 秒后整批发，不半批发", 2, batch.ops.size)
        assertEquals(now + Config.SYNC_BATCH_MS, batch.flushAtMs)
        assertTrue(batch.why.contains("攒满"))
    }

    @Test
    fun `离线档不发只说清恢复后什么时候发`() {
        Sync.setNetwork(0.60, 3_000L)
        val log = listOf(op("a"))
        val batch = Sync.pending(log, now, now)
        assertEquals(SyncTier.OFFLINE, batch.tier)
        assertTrue("离线档一条也不发", batch.ops.isEmpty())
        assertEquals("一恢复就发，所以最早可发时刻是此刻", now, batch.flushAtMs)
        assertTrue(batch.why.contains("恢复"))
    }

    @Test
    fun `没有待发操作时不编造理由`() {
        Sync.setNetwork(0.0, 50L)
        val batch = Sync.pending(emptyList(), now, now)
        assertEquals(0, batch.ops.size)
        assertTrue(batch.why.contains("没有待发操作"))
        assertTrue("理由里仍然要说清档位判据", batch.why.contains("往返"))
    }
}
