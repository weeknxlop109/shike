package com.shike.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 双锚与改版迁移的测试：对齐 `tests/core.test.mjs` 里关于指纹、分块与三级回退的断言，
 * 另补一条最关键的态度测试——全失配时宁可留空，也不许按页码猜一个位置跳过去。
 */
class AnchorsTest {

    @Test
    fun `指纹：同文本稳定、异文本不同，且与 anchors js 逐位相同`() {
        // 三个基准值是用 anchors.js 的 fnv 跑出来的：能对上，说明书旧数据还能读。
        assertEquals("e71fa2190541574b", Anchors.fingerprint("abc"))
        assertEquals("e71fa71905415fca", Anchors.fingerprint("abd"))
        assertEquals("cbf29ce484222325", Anchors.fingerprint(""))
        assertEquals("指纹固定 8 字节 = 16 个十六进制字符", 16L, Anchors.fingerprint("同一个位置要稳定").length.toLong())
        assertEquals(Anchors.fingerprint("卷积是线性时不变系统的核心工具"), Anchors.fingerprint("卷积是线性时不变系统的核心工具"))
        assertTrue(
            "异文本必须不同",
            Anchors.fingerprint("卷积是线性时不变系统的核心工具") != Anchors.fingerprint("卷积是线性时变系统的核心工具"),
        )
    }

    @Test
    fun `上下文：取前后各 40 字符，中间有分隔符，边界不越界`() {
        val text = longText("信号与系统", 400)
        val ctx = Anchors.contextOf(text, 200)
        // 40 前 + 1 个分隔符 + 40 后
        assertEquals((Config.ANCHOR_CTX * 2 + 1).toLong(), ctx.length.toLong())
        assertTrue("前后两段之间必须有分隔符，否则会拼出别处的巧合", ctx.contains('\u0000'))

        val head = Anchors.contextOf(text, 0)
        assertEquals("焦点在开头时只有后文", (Config.ANCHOR_CTX + 1).toLong(), head.length.toLong())
        assertEquals("空文本没有上下文", "", Anchors.contextOf("", 0))
        assertEquals("焦点为负要夹到开头", Anchors.contextOf(text, 0), Anchors.contextOf(text, -99))
        assertEquals("焦点越界要夹到末尾", Anchors.contextOf(text, text.length), Anchors.contextOf(text, text.length + 99))
    }

    @Test
    fun `分块哈希：512 字节一块，跨块改写只动受影响的那块`() {
        val text = longText("数据结构", 1400)
        val chunks = Anchors.chunkHashes(text)
        assertTrue("1400 字符（中文按 3 字节算）应落在多块上，实测 ${chunks.size} 块", chunks.size >= 3)
        assertEquals(16L, chunks.first().length.toLong())
        assertEquals("整页折叠后仍是 16 位十六进制", 16L, Anchors.chunkHash(text).length.toLong())

        // 只改末尾几个字：前面的块一个字节都没动，最后一块必须变。
        val edited = text.dropLast(4) + "改动"
        val editedChunks = Anchors.chunkHashes(edited)
        assertEquals("前面的块不许被动到", chunks.first(), editedChunks.first())
        assertTrue("被改到的那块必须变", chunks.last() != editedChunks.last())
    }

    @Test
    fun `迁移一级：指纹命中，页码跟着内容走，插页也不移位`() {
        val pages = (1..20).map { PageText(it, longText("第${it}页 知识点", 300)) }
        val target = pages[2] // 第 3 页
        val anchor = Anchor(
            id = "a1",
            page = target.page,
            x = 0.5f,
            tMs = 720_000L,
            ctx = Anchors.fingerprint(Anchors.contextOf(target.text, 150)),
            chunk = Anchors.chunkHashes(target.text).first(),
            conf = Config.CONF_ACOUSTIC,
        )
        // 改版：最前面插入一页封面，后面所有页码整体后移一位。
        val newPages = listOf(PageText(1, longText("新插入的封面", 300))) +
            pages.map { PageText(it.page + 1, it.text) }

        val moved = Anchors.relocate(anchor, newPages)
        assertEquals(MigrateLevel.FINGERPRINT, moved.level)
        assertEquals("内容仍在原来的页，页码跟着后移一位", 4L, moved.page.toLong())
        assertEquals(0.99, moved.conf, 1e-9)
        assertEquals("录音时刻不因课件改版而变", 720_000L, moved.tMs)
        assertTrue("note 要说清落在第几页：${moved.note}", moved.note.contains("第 4 页"))

        // 界面里也可能直接存上下文原文（带分隔符），它同样必须在一级命中，不许白白降到二级。
        val rawAnchor = anchor.copy(ctx = Anchors.contextOf(target.text, 150))
        val rawMoved = Anchors.relocate(rawAnchor, newPages)
        assertEquals("原文式上下文也要一级命中", MigrateLevel.FINGERPRINT, rawMoved.level)
        assertEquals(4L, rawMoved.page.toLong())
    }

    @Test
    fun `迁移二级：上下文被改写就降到分块级`() {
        val text = longText("线性代数", 1500)
        val at = 700
        val chunks = Anchors.chunkHashes(text)
        // 锚点刻意存的是「另一块」的指纹（anchors.js 的做法），这样上下文被改坏时还有退路。
        val anchor = Anchor(
            id = "a2",
            page = 5,
            x = 0.4f,
            tMs = 90_000L,
            ctx = Anchors.contextOf(text, at),
            chunk = chunks.first(),
            conf = Config.CONF_ACOUSTIC,
        )
        // 只改锚点附近那一句：指纹失效，但开头那一块（改点之前）原封不动。
        val broken = text.substring(0, at - 5) + "整句被改写" + text.substring(at + 5)

        val hit = Anchors.relocate(anchor, listOf(PageText(5, broken)))
        assertEquals(MigrateLevel.CHUNK, hit.level)
        assertEquals(0.70, hit.conf, 1e-9)
        assertEquals(5L, hit.page.toLong())
        assertTrue("note 要说明是靠分块救回来的：${hit.note}", hit.note.contains("分块"))
    }

    @Test
    fun `迁移二级：整页分块指纹一致也能救回来`() {
        val text = longText("概率论", 900)
        val anchor = Anchor(
            id = "a3",
            page = 7,
            x = 0.2f,
            tMs = 30_000L,
            // 老数据里可能存的是原文而不是指纹，这里故意让它解析不出指纹。
            ctx = "老版本存的是一段原文，不是十六进制指纹",
            chunk = Anchors.chunkHash(text),
            conf = Config.CONF_ACOUSTIC,
        )
        val hit = Anchors.relocate(anchor, listOf(PageText(9, text)))
        assertEquals(MigrateLevel.CHUNK, hit.level)
        assertEquals(9L, hit.page.toLong())
    }

    @Test
    fun `迁移三级：只剩页码时显式降级到页码坐标`() {
        val anchor = Anchor(
            id = "a4",
            page = 5,
            x = 0.5f,
            tMs = 12_000L,
            ctx = "0000000000000000",
            chunk = "1111111111111111",
            conf = Config.CONF_ACOUSTIC,
        )
        val pages = (1..8).map { PageText(it, longText("第${it}页 别的课", 300)) }

        val hit = Anchors.relocate(anchor, pages)
        assertEquals(MigrateLevel.PAGE_COORD, hit.level)
        assertEquals(5L, hit.page.toLong())
        assertTrue("页码坐标的可信度必须明显更低", hit.conf < Config.CONF_LOW)
        assertTrue("note 要说清内容尚未校验：${hit.note}", hit.note.contains("尚未校验"))
    }

    @Test
    fun `迁移全失配：必须显式写位置待确认，绝不按页码猜`() {
        val anchor = Anchor(
            id = "a5",
            page = 5,
            x = 0.5f,
            tMs = 12_000L,
            ctx = "ffffffffffffffff",
            chunk = "eeeeeeeeeeeeeeee",
            conf = Config.CONF_ACOUSTIC,
        )
        // 改版后只剩三页，原第 5 页已经不存在。
        val pages = (1..3).map { PageText(it, longText("第${it}页", 200)) }

        val hit = Anchors.relocate(anchor, pages)
        assertEquals(MigrateLevel.UNCONFIRMED, hit.level)
        assertTrue("note 必须明确写「位置待确认」，实测：${hit.note}", hit.note.contains("位置待确认"))
        assertEquals("全失配的可信度必须是 0", 0.0, hit.conf, 1e-9)
        assertTrue("全失配不许被当成「按页码落好了」", hit.level != MigrateLevel.PAGE_COORD)
    }

    /** 造一段长度可控的确定性文本：同一个种子永远拼出同样的字，测试不会因平台而变。 */
    private fun longText(seed: String, count: Int): String {
        val sb = StringBuilder(count + 64)
        var i = 0
        while (sb.length < count) {
            sb.append(seed).append(" / 第 ").append(i).append(" 句：卷积、极点、稳定域，先看条件再看结论。")
            i++
        }
        return sb.toString()
    }
}
