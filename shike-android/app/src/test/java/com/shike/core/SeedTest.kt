package com.shike.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 演示数据：固定、三种不完美俱全、自己守住 4 KB 预算。
 *
 * 这组测试是演示脚本的护栏——比赛现场一打开 App 看到的就是这份数据，
 * 它少一样东西，评委就看不到那一样能力。
 */
class SeedTest {

    private val demo = Seed.demo()

    @Test
    fun `现场基本信息是固定的`() {
        val scene = demo.scene
        assertEquals("S-0712", scene.id)
        assertEquals("高等数学", scene.course)
        assertTrue(scene.session.contains("第 7 讲"))
        assertTrue(scene.session.contains("微分中值定理"))
        assertEquals("约 46 分钟", 46L, scene.durationMs / 60_000L)
        assertEquals(18, scene.material.sumOf { it.pages })
        assertTrue(scene.material.first().title.contains("微分中值定理"))
    }

    @Test
    fun `设备至少有手机与平板`() {
        val kinds = demo.scene.devices.map { it.kind }
        assertTrue("本机手机", kinds.contains(Device.KIND_PHONE))
        assertTrue("对端平板", kinds.contains(Device.KIND_TABLET))
        assertTrue(demo.scene.devices.any { it.name.contains("本机") })
        assertTrue(demo.scene.devices.any { it.name.contains("对端") })
    }

    @Test
    fun `三种不完美俱全`() {
        val lowSeg = demo.segments.filter { it.conf < Config.CONF_LOW }
        assertTrue("① 低置信段：录音里必须有听不清的地方", lowSeg.isNotEmpty())

        val uncovered = (1..Seed.LAST_COVERED_PAGE).filter { it !in demo.photoPages }
        assertTrue("② 疑似缺页：时间轴覆盖到的页里必须有没拍到的", uncovered.isNotEmpty())
        assertTrue("照片数要少于覆盖页数", demo.photoPages.size < Seed.LAST_COVERED_PAGE)

        val unsure = demo.scene.anchor.filter { it.conf < Config.CONF_LOW }
        assertTrue("③ 位置待确认：必须有一个锚点自己都不敢确定页码", unsure.isNotEmpty())
        assertTrue("待确认的锚点不能带上下文指纹", unsure.first().ctx.isEmpty())

        // 待确认的那个锚点还挂着一条证据边，导出里它会连同「位置待确认」一起出现
        val unsureId = unsure.first().id
        assertTrue(demo.scene.edges.any { !it.deleted && (it.from == unsureId || it.to == unsureId) })
        assertTrue("界面要能标出这条没核过的锚点", demo.scene.derived.stale.contains(unsureId))
    }

    @Test
    fun `锚点全部落在录音时间轴里`() {
        assertTrue(demo.scene.anchor.isNotEmpty())
        for (a in demo.scene.anchor) {
            val inside = demo.segments.any { a.tMs >= it.startMs && a.tMs <= it.endMs }
            assertTrue("锚点 ${a.id} 的 tMs=${a.tMs} 跑到了录音时间轴外面", inside)
            assertTrue(a.tMs >= 0L && a.tMs <= demo.scene.durationMs)
        }
        assertEquals("时间轴要覆盖到第 12 页", Seed.LAST_COVERED_PAGE, demo.scene.anchor.maxOf { it.page })
        assertEquals("录音从 0 开始", 0L, demo.segments.first().startMs)
        assertEquals("录音录到下课", demo.scene.durationMs, demo.segments.last().endMs)
        // 段与段之间不能有缝：有缝就意味着一整段录音丢了
        for (i in 1 until demo.segments.size) {
            assertEquals(demo.segments[i - 1].endMs, demo.segments[i].startMs)
        }
    }

    @Test
    fun `演示现场塞得进四 KB`() {
        val kb = SceneCodec.sizeKb(demo.scene)
        assertTrue("演示数据 $kb KB 超了 ${Config.SCENE_MAX_KB} KB 上限", kb <= Config.SCENE_MAX_KB)
        assertTrue(SceneCodec.withinBudget(demo.scene))
        assertTrue("净体积小于上限时，预算报告必须说「在……上限内」", SceneCodec.budgetReport(demo.scene).contains("上限内"))
    }

    @Test
    fun `复习卡铺满五盒且有待查证与今天到期`() {
        assertTrue("至少 6 张", demo.cards.size >= 6)
        val boxes = demo.cards.map { it.box }.toSet()
        assertEquals("1 到 5 盒都要有卡", setOf(1, 2, 3, 4, 5), boxes)
        assertTrue(
            "每个盒子都必须落在合法范围里",
            demo.cards.all { it.box in 1..Config.LEITNER_MAX_BOX },
        )
        assertTrue(
            "至少要有一张待查证",
            demo.cards.any { it.state == STATE_VERIFYING },
        )
        val demoNow = Seed.demoNow(demo.scene.startedAt)
        assertTrue(
            "演示时钟下至少要有一张到期卡，保证复习页能展示内容",
            demo.cards.any { it.dueMs <= demoNow },
        )
    }

    @Test
    fun `课上丢下的疑问都不超过四十字`() {
        assertTrue(demo.questions.size >= 2)
        for (q in demo.questions) {
            assertTrue("疑问太长，界面上装不下：$q（${q.length} 字）", q.length <= 40)
            assertTrue(q.trim().isNotEmpty())
        }
    }

    @Test
    fun `未完成动作至少两件且有一件带截止时间`() {
        val open = SceneOps.project(demo.scene).openTodos
        assertTrue("未完成动作至少两件，否则接力卡凑不满", open.size >= 2)
        assertTrue("要有一件带截止时间，才演示得出逾期", open.any { it.dueMs != null })
    }
}
