package com.shike.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 单文件导出：自包含、可回链、可读、不炸。
 *
 * 「自包含」是这一组断言里最硬的一条：没有 `<script>`、没有任何 http(s) 外链、
 * 没有 `<link>`。断了网、换台电脑、一年后打开，它仍然要完整。
 */
class ExportTest {

    private fun doubt(): CheckItem = CheckItem(
        id = "g1",
        kind = "gap",
        title = "疑似缺页：p.4 没拍到",
        detail = "这一段录音里有翻页声，但没有对应的照片",
        state = CheckState.FAIL,
        tMs = 520_000L,
        page = 5,
    )

    private fun segment(): Segment = Segment(
        startMs = 2_400_000L,
        endMs = 2_760_000L,
        conf = 0.44,
        text = "课间铃与翻页声，转写基本不可用",
    )

    @Test
    fun `导出物是单个自包含 HTML`() {
        val demo = Seed.demo()
        val html = Exporter.export(demo.scene, demo.segments, listOf(doubt())).html

        assertTrue(html.startsWith("<!doctype html>"))
        assertTrue("要有中文声明，否则在手机上会被当成乱码", html.contains("lang=\"zh-CN\""))
        assertTrue(html.contains("<style>"))
        assertFalse("不能有脚本", html.contains("<script"))
        assertFalse("不能有外链样式表", html.contains("<link"))
        assertFalse("不能引用任何网络资源", html.contains("http://") || html.contains("https://"))
        assertFalse("不能引用外部图片", html.contains("src="))
        assertTrue(html.trimEnd().endsWith("</html>"))
    }

    @Test
    fun `证据边带时间与页码回链`() {
        val demo = Seed.demo()
        val html = Exporter.export(demo.scene, demo.segments, listOf(doubt())).html

        assertTrue("回链必须是「▶ 3:24 / p.12」这个样子：找不到", html.contains("▶ 3:24 / p.12"))
        assertTrue(html.contains("href=\"#a2\""))
        assertTrue("要能跳到锚点行本身", html.contains("id=\"a2\""))
        assertTrue(html.contains("高等数学"))
        assertTrue(html.contains("微分中值定理"))
        assertTrue(html.contains("停在哪"))
    }

    @Test
    fun `待确认清单与待裁决队列都在`() {
        val demo = Seed.demo()
        val html = Exporter.export(demo.scene, demo.segments, listOf(doubt())).html

        assertTrue(html.contains("待确认"))
        assertTrue("待确认的标题要原样出现", html.contains("疑似缺页：p.4 没拍到"))
        assertTrue("待确认项也要带位置", html.contains("▶ 8:40 / p.5"))
        assertTrue(html.contains("待裁决"))
        assertTrue("演数据里 p.9 那个锚点位置待确认，必须进待裁决", html.contains("位置待确认"))
    }

    @Test
    fun `没有待确认项时也不假装没有问题`() {
        val demo = Seed.demo()
        val html = Exporter.export(demo.scene, demo.segments, emptyList()).html
        assertTrue(html.contains("待确认 0 项"))
    }

    @Test
    fun `低置信段只在有数据时才出现`() {
        val demo = Seed.demo()
        val withWeak = Exporter.export(demo.scene, demo.segments, listOf(doubt())).html
        val without = Exporter.export(demo.scene, emptyList(), listOf(doubt())).html
        assertTrue(withWeak.contains("没有把握的地方"))
        assertFalse("没有数据就不要写「没有把握的地方：没有」", without.contains("没有把握的地方"))
    }

    @Test
    fun `用户内容一律转义`() {
        val demo = Seed.demo()
        val nasty = "</script><b onclick=\"x\">粗体</b> & '引号'"
        val scene = demo.scene.copy(
            edges = demo.scene.edges + Edge(id = "e9", from = "a1", to = "a3", text = nasty),
        )
        val html = Exporter.export(scene, demo.segments, listOf(doubt())).html

        assertFalse("用户内容不能把文档截断", html.contains("</script><b"))
        assertTrue(html.contains("&lt;/script&gt;"))
        assertTrue(html.contains("&amp;"))
        assertTrue(html.contains("&quot;") || html.contains("&#39;"))
    }

    @Test
    fun `说明写清不含原文件`() {
        val demo = Seed.demo()
        val result = Exporter.export(demo.scene, demo.segments, listOf(doubt()))
        assertTrue("必须说清不含音频原文件：${result.note}", result.note.contains("不含音频原文件"))
        assertTrue(result.html.contains("不含音频原文件"))
        assertTrue(result.note.contains("导出范围"))
        assertTrue(result.sizeKb > 0.0)
        assertEquals(result.html.utf8Size() / 1024.0, result.sizeKb, 1.0e-9)
    }
}
