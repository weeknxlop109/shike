package com.shike.core

import kotlin.math.abs
import kotlin.math.roundToLong

/**
 * 一次导出的结果。
 *
 * @property html 完整的单文件 HTML（自包含，可直接存成 .html 双击打开）
 * @property sizeKb 体积（KB，按 UTF-8 字节算），给界面显示「导出多大一份」用
 * @property note 导出范围说明——用户最关心的是「它不含什么」
 */
data class ExportResult(
    val html: String,
    val sizeKb: Double,
    val note: String,
)

/**
 * 单文件导出：把一份现场变成「发给谁都能打开」的一页纸。
 *
 * 为什么必须是单文件、无外链：
 * 导出物的用途是**离开这个 App**——发给同学、塞进比赛提交材料、一年后翻出来看。
 * 只要它引用了任何一个外部资源（字体、样式表、脚本、图片），
 * 断网、换设备、链接失效的那天它就变成一张白纸。所以样式只能内联在 `<style>` 里，
 * 没有 `<script>`，没有 `<img src>`，没有 `<link>`。
 *
 * 为什么所有用户内容都要转义：
 * 用户笔记里出现一个 `</script>` 或者 `</style>`，整份文档就会被浏览器从中间截断，
 * 后面所有内容静默消失——而且导出时看不出来，只有打开的人发现「少了一半」。
 * 现场是用户自己写的字，导出器对它没有任何信任可言，一律按最长转义处理。
 */
object Exporter {

    /**
     * 生成导出 HTML。
     *
     * @param scene 现场（唯一的真相源：锚点、证据边、进度、意图、未完成）
     * @param segments 低置信段（可选）。由 [Quality] 推断，为空时不显示这一节——
     *   宁可少一节，也不要导出「没有把握的地方：没有」这种让人误以为「全程都对」的句子。
     * @param items 待确认清单（可选）。由 [Quality.checklist] 生成，同样为空时不显示。
     */
    fun export(
        scene: Scene,
        segments: List<Segment> = emptyList(),
        items: List<CheckItem> = emptyList(),
    ): ExportResult {
        val proj = SceneOps.project(scene)
        val pages = scene.material.sumOf { it.pages }
        val openTodos = proj.openTodos
        val referee = refereeQueue(scene, openTodos)
        val doubts = items.filter { it.state != CheckState.PASS }
        val weak = segments.filter { it.conf < Config.CONF_LOW }

        val html = buildString {
            append("<!doctype html>\n")
            append("<html lang=\"zh-CN\"><head><meta charset=\"utf-8\">")
            append("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">")
            append("<title>").append(esc(titleOf(scene))).append("</title>")
            append(STYLE)
            append("</head><body>")

            // 一、现场基本信息
            append("<header><p class=\"brand\">拾课 · 续页导出</p>")
            append("<h1>").append(esc(titleOf(scene))).append("</h1>")
            append("<p class=\"meta\">现场 ")
                .append(esc(scene.id))
                .append(" · 时长 ").append(mmss(scene.durationMs))
                .append(" · 课件 ").append(pages).append(" 页")
                .append(" · 锚点 ").append(scene.anchor.size).append(" 个")
                .append(" · 证据边 ").append(proj.liveEdges.size).append(" 条")
                .append(" · 设备 ").append(scene.devices.size).append(" 台")
                .append(" · 文档版本 ").append(scene.clock.n).append("@").append(esc(scene.clock.dev))
                .append("</p></header>\n")

            // 二、停在哪
            append("<section><h2>停在哪</h2><p class=\"stop\">p.")
                .append(if (proj.page > 0) proj.page else 1)
                .append(" · ").append(mmss(proj.tMs))
                .append(if (proj.intent.isNotEmpty()) " · 意图：" + esc(proj.intent) else "")
                .append("</p>")
            if (openTodos.isNotEmpty()) {
                append("<p class=\"meta\">未完成 ")
                    .append(openTodos.size)
                    .append(" 项：" + openTodos.joinToString("、") { esc(it.text) })
                    .append("</p>")
            }
            append("</section>\n")

            // 三、证据边列表：每条都带「▶ 3:24 / p.12」式回链，点了跳到下面的锚点行
            append("<section><h2>证据边 ").append(proj.liveEdges.size).append(" 条</h2>")
            if (proj.liveEdges.isEmpty()) {
                append("<p class=\"empty\">").append("这个现场还没写下证据边").append("</p>")
            } else {
                append("<ol class=\"edges\">")
                for (e in sortedEdges(proj)) {
                    val a = proj.anchorOf[e.from] ?: proj.anchorOf[e.to]
                    val link = if (a == null) {
                        "▶ 无锚点"
                    } else {
                        "<a href=\"#${esc(a.id)}\">▶ " + mmss(a.tMs) + " / p." + a.page + "</a>"
                    }
                    append("<li>")
                    append("<p class=\"edge-text\">").append(esc(edgeLabel(e))).append("</p>")
                    append("<p class=\"link\">").append(link)
                    if (a != null) append(" · ").append(capsule(a.conf))
                    append("</p></li>")
                }
                append("</ol>")
            }
            append("</section>\n")

            // 四、时间轴：锚点按时间排，低置信的用弱色标出来
            append("<section><h2>时间轴 ").append(scene.anchor.size).append(" 个锚点</h2>")
            if (scene.anchor.isEmpty()) {
                append("<p class=\"empty\">没有锚点</p>")
            } else {
                append("<ol class=\"axis\">")
                for (a in scene.anchor.sortedWith(compareBy({ it.tMs }, { it.id }))) {
                    append("<li id=\"").append(esc(a.id)).append("\">")
                    append("<span class=\"t\">").append(mmss(a.tMs)).append("</span> ")
                    append("<span class=\"p\">p.").append(a.page).append("</span> ")
                    append(capsule(a.conf))
                    if (a.ctx.isNotEmpty()) {
                        append(" <span class=\"ctx\">环境 ").append(esc(a.ctx)).append("</span>")
                    }
                    append("</li>")
                }
                append("</ol>")
            }
            append("</section>\n")

            // 五、待确认清单
            append("<section><h2>待确认 ").append(doubts.size).append(" 项</h2>")
            if (doubts.isEmpty()) {
                append("<p class=\"empty\">这一页没有留给人的问题</p>")
            } else {
                append("<ol class=\"check\">")
                for (ci in doubts.sortedWith(compareBy<CheckItem>({ it.page }, { it.tMs }, { it.id }))) {
                    append("<li><p class=\"check-title\">").append(esc(ci.title)).append("</p>")
                    append("<p class=\"check-detail\">").append(esc(ci.detail))
                    append(" <span class=\"link\">▶ ").append(mmss(ci.tMs)).append(" / p.").append(ci.page).append("</span>")
                    if (ci.stale) append(" <span class=\"stale\">材料换过了，这条结论已过期</span>")
                    append("</p></li>")
                }
                append("</ol>")
            }
            append("</section>\n")

            // 六、待裁决队列：不是「还没想好」，而是「两个人给出了不同的答案，需要有个人拍板」
            append("<section><h2>待裁决 ").append(referee.size).append(" 项</h2>")
            if (referee.isEmpty()) {
                append("<p class=\"empty\">队列清空：没有需要人拍板的冲突</p>")
            } else {
                append("<ol class=\"referee\">")
                for (q in referee) {
                    append("<li><p class=\"check-title\">").append(esc(q.title)).append("</p>")
                    append("<p class=\"check-detail\">").append(esc(q.detail))
                    if (q.where.isNotEmpty()) append(" <span class=\"link\">").append(esc(q.where)).append("</span>")
                    append("</p></li>")
                }
                append("</ol>")
            }
            append("</section>\n")

            // 七、没有把握的地方（低置信段）。默认不显示，因为没有数据时这一节会误导人。
            if (weak.isNotEmpty()) {
                append("<section><h2>没有把握的地方 ").append(weak.size).append(" 段</h2><ol class=\"weak\">")
                for (s in weak.sortedBy { it.startMs }) {
                    append("<li>").append(mmss(s.startMs)).append("–").append(mmss(s.endMs))
                    append(" · 置信 ").append(oneDp(s.conf))
                    if (s.text.isNotEmpty()) append(" · ").append(esc(s.text))
                    append("</li>")
                }
                append("</ol></section>\n")
            }

            // 八、页脚：导出范围。必须说清「不含什么」——学生会拿它当存档，以为录音在里面。
            append("<footer><p>").append(esc(noteOf(scene, doubts, referee, segments))).append("</p>")
            append("<p class=\"sig\">由拾课导出 · 单文件、离线可读</p></footer>\n")
            append("</body></html>")
        }

        return ExportResult(
            html = html,
            sizeKb = html.utf8Size() / 1024.0,
            note = noteOf(scene, doubts, referee, segments),
        )
    }

    // ————————————————————————— 内容整理 —————————————————————————

    private class Referee(val title: String, val detail: String, val where: String)

    /**
     * 待裁决队列：**从现场现算**，而不是从某次合并的结果里拿。
     *
     * 导出可能发生在任何时刻、任何设备上，导出器手上只有这一份现场；
     * 三个来源都在现场里留着痕迹：
     * 1. 墓碑 + 快照内容不一致 —— 「一边删、一边改」，机器不能替人决定留哪个；
     * 2. 置信度低于 [Config.CONF_LOW] 的锚点 —— 页码本身需要人去核；
     * 3. 课上已经到点却还没做的动作 —— 继续做还是撤掉。
     */
    private fun refereeQueue(scene: Scene, openTodos: List<Todo>): List<Referee> {
        val out = ArrayList<Referee>()

        for (e in scene.edges) {
            val snap = e.snapshot ?: continue
            if (!e.deleted) continue
            val changed = snap.text != e.text || snap.from != e.from || snap.to != e.to || snap.kind != e.kind
            if (!changed) continue
            out += Referee(
                title = "一条证据边被删了，另一边改动过",
                detail = "墓碑里留下的原文是「${snap.text}」，本机最后一次记录是「${e.text}」。两边的说法不一样，续页不能替人决定留哪一份。",
                where = "边 ${e.id}",
            )
        }

        for (a in scene.anchor) {
            if (a.conf >= Config.CONF_LOW) continue
            out += Referee(
                title = "位置待确认：这一页真的是 p.${a.page} 吗",
                detail = "这条锚点的置信度只有 ${oneDp(a.conf)}，低于 ${oneDp(Config.CONF_LOW)}。页码错了，挂在它上面的证据边会跟着错一整节课。",
                where = "▶ ${mmss(a.tMs)} / p.${a.page}",
            )
        }

        val endMs = scene.startedAt + scene.durationMs
        for (t in openTodos) {
            val due = t.dueMs ?: continue
            if (due > endMs) continue
            out += Referee(
                title = "到点还没做的动作",
                detail = "「${t.text}」的截止时间在本场课内，库里还留着它没完成。续做，还是撤掉？留着不算错，但它会一直占着接力卡的前三张。",
                where = "动作 ${t.id}",
            )
        }

        return out
    }

    /** 证据边按锚点时间排：一份续页是按「听到哪了」被读的，不是按写入顺序。 */
    private fun sortedEdges(proj: Projection): List<Edge> =
        proj.liveEdges.sortedWith(
            compareBy({ proj.anchorOf[it.from]?.tMs ?: proj.anchorOf[it.to]?.tMs ?: Long.MAX_VALUE }, { it.id }),
        )

    private fun edgeLabel(e: Edge): String {
        val arrow = when (e.kind) {
            Edge.KIND_QUESTION -> "问"
            Edge.KIND_PAIR -> "证"
            else -> e.kind
        }
        val text = if (e.text.isNotEmpty()) e.text else "${e.from} → ${e.to}"
        return "[$arrow] $text"
    }

    /**
     * 置信度胶囊。Anchor 上没有「层级」字段（层级是派生的），所以这里用
     * [Config] 的门槛现推一段人话 —— 三档对应「几毫秒级的对齐 / 半句之内 / 需要人核」。
     * 带毫秒数的那档用 [Config.CHIME_MS]（一个节拍）当量纲，不另造常数。
     */
    private fun capsule(conf: Double): String {
        val text = when {
            conf >= Config.CONF_HIGH -> "位置一致（差不出一个节拍 ${Config.CHIME_MS} ms）"
            conf >= Config.CONF_LOW -> "位置大致对得上（可能差半句）"
            else -> "位置待确认"
        }
        val cls = when {
            conf >= Config.CONF_HIGH -> "cap"
            conf >= Config.CONF_LOW -> "cap mid"
            else -> "cap low"
        }
        return "<span class=\"$cls\">$text</span>"
    }

    private fun titleOf(scene: Scene): String = when {
        scene.course.isNotEmpty() && scene.session.isNotEmpty() -> "${scene.course} · ${scene.session}"
        scene.course.isNotEmpty() -> scene.course
        else -> "现场 ${scene.id}"
    }

    /**
     * 导出范围说明。文案的重心是「不含什么」：
     * 拿到一份 HTML 的人默认会以为录音、课件都在里面，所以必须一句话讲清
     * 这里面只有时间码、没有音频原文件。
     */
    private fun noteOf(
        scene: Scene,
        doubts: List<CheckItem>,
        referee: List<Referee>,
        segments: List<Segment>,
    ): String {
        val parts = mutableListOf<String>()
        parts += "现场 ${scene.id} 的全部记录：${scene.anchor.size} 个锚点、${scene.edges.count { !it.deleted }} 条证据边、" +
            "${scene.todos.count { !it.done }} 项未完成动作"
        parts += "待确认 ${doubts.size} 项、待裁决 ${referee.size} 项"
        if (segments.isNotEmpty()) {
            val from = segments.minOf { it.startMs }
            val to = segments.maxOf { it.endMs }
            parts += "以 ${mmss(from)}–${mmss(to)} 的时间码引用了录音"
        }
        parts += "不含音频原文件，也不含课件原文件；时间码只能在这个 App 里定位，其他设备上看到的是「▶ 3:24」这样的位置标记"
        return "导出范围：" + parts.joinToString("；") + "。"
    }

    // ————————————————————————— 文本工具 —————————————————————————

    /**
     * 最长转义。`'` 也转成 &#39;：属性值里可能出现它，双保险比查一遍所有调用点便宜。
     */
    private fun esc(s: String): String {
        val sb = StringBuilder(s.length + 8)
        for (c in s) {
            when (c) {
                '&' -> sb.append("&amp;")
                '<' -> sb.append("&lt;")
                '>' -> sb.append("&gt;")
                '"' -> sb.append("&quot;")
                '\'' -> sb.append("&#39;")
                else -> sb.append(c)
            }
        }
        return sb.toString()
    }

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

    /**
     * 样式内联在这里：一份 <style>，没有 <link>、没有字体、没有图片。
     * 排版按 A4 打印也能看——导出物最常见的归宿是打印或存 PDF。
     */
    private const val STYLE = """
<style>
:root { color-scheme: light; }
body { margin: 0 auto; padding: 32px 24px 64px; max-width: 760px;
  font-family: -apple-system, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;
  line-height: 1.65; color: #1f2328; background: #fff; }
header { border-bottom: 2px solid #1f2328; padding-bottom: 12px; margin-bottom: 24px; }
.brand { margin: 0; font-size: 12px; letter-spacing: .18em; color: #6b7280; }
h1 { font-size: 22px; margin: 8px 0 6px; }
h2 { font-size: 15px; margin: 0 0 10px; color: #111827; }
section { margin: 0 0 28px; }
.meta, .empty, .check-detail, .edge-text { margin: 4px 0; font-size: 13px; color: #4b5563; }
.stop { margin: 4px 0; font-size: 17px; font-weight: 600; }
ol { margin: 0; padding-left: 20px; }
li { margin: 0 0 10px; }
ol.edges li, ol.check li, ol.referee li { margin-bottom: 12px; }
.check-title { margin: 0; font-size: 14px; font-weight: 600; }
.link { margin: 2px 0 0; font-size: 13px; }
.link a, .link { color: #1d4ed8; text-decoration: none; }
.axis li, .weak li { font-size: 13px; color: #374151; }
.t { font-variant-numeric: tabular-nums; color: #1d4ed8; font-weight: 600; }
.p { color: #111827; }
.ctx { color: #6b7280; }
.cap { font-size: 12px; padding: 1px 6px; border-radius: 999px; background: #eef2ff; color: #3730a3; }
.cap.mid { background: #fef3c7; color: #92400e; }
.cap.low { background: #fee2e2; color: #991b1b; }
.stale { font-size: 12px; color: #991b1b; }
footer { margin-top: 32px; border-top: 1px solid #d1d5db; padding-top: 12px; font-size: 12px; color: #6b7280; }
footer p { margin: 4px 0; }
.sig { letter-spacing: .04em; }
</style>
"""
}
