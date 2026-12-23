package com.shike.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * 续页序列化：往返一致、体积按字节、预算报告说清超在哪。
 *
 * 往返一致性是「续页」能成立的前提——解出来的现场必须和写出去的一模一样，
 * 否则下一次合并会拿着一份「看起来一样、其实差了字段」的副本去覆盖别人的编辑。
 */
class CodecTest {

    @Test
    fun `演示现场编码解码往返一致`() {
        val scene = Seed.demo().scene
        val decoded = SceneCodec.decode(SceneCodec.encode(scene))
        assertEquals(scene, decoded)
        assertEquals("id 必须原样回来", "S-0712", decoded.id)
        assertEquals("进度是 Map 字段，也要原样回来", 12.0, decoded.progress.getValue("page").v, 0.0)
        assertEquals(7, decoded.anchor.size)
        assertEquals(SCHEMA_VERSION, decoded.schema)
    }

    @Test
    fun `墓碑与原文快照都能往返`() {
        val base = Seed.demo().scene
        val victim = base.edges.first()
        val tomb = victim.copy(deleted = true, snapshot = victim.copy(text = "原来写的是这一句"))
        val scene = base.copy(edges = base.edges - victim + tomb)

        val decoded = SceneCodec.decode(SceneCodec.encode(scene))
        val back = decoded.edges.first { it.id == victim.id }
        assertTrue("删除留墓碑，不是从列表里摘掉", back.deleted)
        assertEquals("删掉的原文要能拿回来", "原来写的是这一句", back.snapshot!!.text)
        assertEquals(scene, decoded)
    }

    @Test
    fun `体积按 UTF-8 字节算而不是按字符`() {
        val scene = Seed.demo().scene
        val text = SceneCodec.encode(scene)
        assertEquals("sizeKb 必须严格等于字节数除 1024", text.utf8Size() / 1024.0, SceneCodec.sizeKb(scene), 1.0e-9)
        assertTrue("一个汉字三字节，体积一定要大于字符数的一半", text.utf8Size() > text.length)
        assertTrue(SceneCodec.withinBudget(scene))
    }

    @Test
    fun `超预算的现场不通过预算检查`() {
        var big = SceneOps.create(id = "S-BIG", course = "高等数学", durationMs = 2_760_000L)
        for (i in 1..200) {
            big = big.copy(
                edges = big.edges + Edge(
                    id = "e$i",
                    from = "a1",
                    to = "a2",
                    text = "这是一条用来把 4 KB 预算撑爆的证据边文字，第 $i 条",
                ),
            )
        }
        assertFalse(SceneCodec.withinBudget(big))
        assertTrue(SceneCodec.sizeKb(big) > Config.SCENE_MAX_KB)
    }

    @Test
    fun `超预算的报告说清超在哪`() {
        var big = SceneOps.create(id = "S-BIG", course = "高等数学", durationMs = 2_760_000L)
        for (i in 1..200) {
            big = big.copy(
                edges = big.edges + Edge(
                    id = "e$i",
                    from = "a1",
                    to = "a2",
                    text = "这是一条用来把 4 KB 预算撑爆的证据边文字，第 $i 条",
                ),
            )
        }
        val report = SceneCodec.budgetReport(big)
        assertTrue("要直说超了多少 KB：$report", report.contains("超预算"))
        assertTrue("要点出是哪一块最大：$report", report.contains("证据边"))
        assertTrue("要说明它是不是单独就超限：$report", report.contains("上限"))
        assertTrue("要给出可执行的收缩建议：$report", report.contains("建议"))
    }

    @Test
    fun `没超预算也要报出各区占比`() {
        val report = SceneCodec.budgetReport(Seed.demo().scene)
        assertTrue("在预算内也要说清还剩多少：$report", report.contains("上限内"))
        assertTrue("每个区都要报出来：$report", report.contains("各区"))
        assertTrue(report.contains("证据边"))
        assertTrue(report.contains("%"))
    }

    @Test
    fun `用户内容里的引号换行与尖括号都能安全往返`() {
        val base = Seed.demo().scene
        val nasty = "第一行\n第二行 \"引号\" </script> & '单引号' 制表\t结束"
        val scene = base.copy(
            edges = base.edges + Edge(id = "e9", from = "a1", to = "a2", text = nasty),
        )
        val decoded = SceneCodec.decode(SceneCodec.encode(scene))
        assertEquals(nasty, decoded.edges.first { it.id == "e9" }.text)
    }

    @Test
    fun `坏输入要说清第几个字符坏了`() {
        try {
            SceneCodec.decode("{\"id\":\"S-1\",\"edges\":[")
            fail("没写完的续页应当直接报错，而不是猜出一份现场")
        } catch (e: IllegalArgumentException) {
            assertTrue("报错要带上位置：${e.message}", e.message!!.contains("第"))
        }
        try {
            SceneCodec.decode("{}")
            fail("没有 id 的续页不构成一份现场")
        } catch (e: IllegalArgumentException) {
            assertTrue(e.message!!.contains("id"))
        }
    }
}
