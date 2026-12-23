package com.shike.core

import kotlin.math.roundToInt
import kotlin.math.roundToLong

/**
 * 续页序列化 —— 现场文档的唯一读写入口。
 *
 * 为什么不引 kotlinx.serialization：
 * 1. 现场文档要「人可读、格式开放」（计划书 O4）。一个 4 KB 的 JSON 文本，
 *    发给同学、贴进聊天框、用记事本打开都能看；换成二进制或带库版本号的格式就做不到了。
 * 2. 4 KB 的预算必须能被**解释**——[budgetReport] 要说出「超在哪一块」。
 *    手写写出每个区自己的一段文本，才能量出每一块的字节数；反射式的序列化器
 *    只能给出一个总数。
 * 3. 依赖越少，单元测试越能在纯 JVM 上跑。
 *
 * 取舍：省略与默认值相同的字段（空的 todos、`deleted=false`、`kind="pdf"` 等）。
 * 这让文本明显变短，也让读起来更像「只有发生过的事」。解码时缺字段一律回落到
 * [Model.kt] 里的默认值，所以省略是安全的——但**加字段**不省略，否则老副本读新副本会丢数据。
 */
object SceneCodec {

    /**
     * 把现场写成一行紧凑 JSON。
     *
     * 一行而不是缩进排版：4 KB 的预算下，缩进和换行能吃掉好几百字节；
     * 而「人可读」靠的是字段名和中文内容，不是空格。
     */
    fun encode(scene: Scene): String {
        val parts = regionsOf(scene).flatMap { it.parts }
        val sb = StringBuilder()
        sb.append('{')
        for ((i, p) in parts.withIndex()) {
            if (i > 0) sb.append(',')
            sb.append(p)
        }
        sb.append('}')
        return sb.toString()
    }

    /**
     * 从文本还原现场。
     *
     * 只认字段名，不认顺序；不认识的字段直接忽略（新版本多写了一个字段，
     * 旧版本仍然能读，只是看不见它）。真的坏了就抛 [IllegalArgumentException]，
     * 带上「第几个字符」——排障时这个位置比一句「格式错误」有用得多。
     */
    fun decode(text: String): Scene {
        val root = JsonReader(text).parseObject()
        val id = root.str("id")
        require(id.isNotEmpty()) { "续页里没有现场 id，无法还原成一份现场" }
        return Scene(
            schema = root.int("schema", SCHEMA_VERSION),
            id = id,
            course = root.str("course"),
            session = root.str("session"),
            startedAt = root.lon("startedAt"),
            durationMs = root.lon("durationMs"),
            material = root.items("material").map { materialFrom(anyMap(it)) },
            anchor = root.items("anchor").map { anchorFrom(anyMap(it)) },
            edges = root.items("edges").map { edgeFrom(anyMap(it)) },
            progress = progressFrom(root.obj("progress")),
            intent = intentFrom(root.obj("intent")),
            todos = root.items("todos").map { todoFrom(anyMap(it)) },
            devices = root.items("devices").map { deviceFrom(anyMap(it)) },
            clock = stampFrom(root.obj("clock")),
            derived = derivedFrom(root.obj("derived")),
        )
    }

    /**
     * 现场文档的体积（KB），按 UTF-8 字节算。
     *
     * 为什么必须按字节而不是按字符：上限是按字节写的（[Config.SCENE_MAX_KB]），
     * 一个汉字占 3 字节。按字符算的话，中文用户的现场能超预算三倍还浑然不觉。
     */
    fun sizeKb(scene: Scene): Double = encode(scene).utf8Size() / 1024.0

    /** 是否在 [Config.SCENE_MAX_KB] 以内。恰好等于上限算「在预算内」。 */
    fun withinBudget(scene: Scene): Boolean = sizeKb(scene) <= Config.SCENE_MAX_KB.toDouble()

    /**
     * 预算报告：超了要说清**超在哪**，不超也要报出各区占比。
     *
     * 为什么这段文本会直接上界面：只说「文档太大」等于让用户自己猜该删什么。
     * 说「证据边占 2.1 KB，是七个区里最大的，其中 3 条是墓碑」，
     * 用户立刻知道删哪一条最省地方。数字必须能被用户拿来做事，否则就是噪音。
     */
    fun budgetReport(scene: Scene): String {
        val regions = regionsOf(scene)
        val totalBytes = regions.sumOf { regionBytes(it) }
        val kb = totalBytes / 1024.0
        val limit = Config.SCENE_MAX_KB.toDouble()
        val over = kb - limit
        val ranked = regions
            .map { it.name to regionBytes(it) }
            .filter { it.second > 0 }
            .sortedByDescending { it.second }
        val top = ranked.firstOrNull() ?: ("基本字段" to 0)
        val topKb = top.second / 1024.0
        val share = if (totalBytes > 0) (top.second * 100.0 / totalBytes).roundToInt() else 0

        val head = if (over > 0.0) {
            "现场 ${oneDp(kb)} KB，超预算 ${oneDp(over)} KB（上限 ${oneDp(limit)} KB）。"
        } else {
            "现场 ${oneDp(kb)} KB，在 ${oneDp(limit)} KB 上限内，还剩 ${oneDp(-over)} KB。"
        }

        val topLine = if (over > 0.0) {
            if (topKb > limit) {
                "超在哪：${top.first}占 ${oneDp(topKb)} KB，是 ${ranked.size} 个区里最大的一块（占 $share%），" +
                    "它单独就超过了 ${oneDp(limit)} KB 的上限。"
            } else {
                "超在哪：没有单一区域超限，是几块叠加起来的——最大的一块是${top.first}，" +
                    "占 ${oneDp(topKb)} KB（占 $share%）。"
            }
        } else {
            "${ranked.size} 个区里最大的一块是${top.first}：${oneDp(topKb)} KB，占 $share%。"
        }

        val listLine = "各区：" + ranked.joinToString("、") { (name, bytes) ->
            "$name ${oneDp(bytes / 1024.0)} KB（${if (totalBytes > 0) (bytes * 100.0 / totalBytes).roundToInt() else 0}%）"
        }

        val notes = mutableListOf<String>()
        notes += countNotes(scene)
        if (over > 0.0) notes += "建议：先收缩${top.first}——${shrinkHint(top.first)}"
        notes += tombstoneNote(scene)

        return listOf(head, topLine, listLine)
            .plus(notes.filter { it.isNotEmpty() })
            .joinToString("\n")
    }

    // ————————————————————————— 分区写出 —————————————————————————
    //
    // encode() 与 budgetReport() 共用这一份「分区片段」：报告里每个区的字节数
    // 就是把同一批片段拼起来量的，所以报告说 2.1 KB，编码出来就真是那么多。

    private class Region(val name: String, val parts: List<String>)

    private fun regionsOf(scene: Scene): List<Region> = listOf(
        Region("基本字段", baseParts(scene)),
        Region("课件", wrapped("material", scene.material.map { materialJson(it) })),
        Region("锚点", wrapped("anchor", scene.anchor.map { anchorJson(it) })),
        Region("证据边", wrapped("edges", scene.edges.map { edgeJson(it) })),
        Region(
            "进度与意图",
            wrappedObject("progress", progressParts(scene.progress)) + intentPart(scene.intent),
        ),
        Region("未完成", wrapped("todos", scene.todos.map { todoJson(it) })),
        Region("设备", wrapped("devices", scene.devices.map { deviceJson(it) })),
    )

    private fun regionBytes(region: Region): Int =
        region.parts.joinToString(",").utf8Size()

    /** 把一串子片段包成 `"key":[...]`，空列表时整节省略（省字节，也少一行噪音）。 */
    private fun wrapped(key: String, items: List<String>): List<String> =
        if (items.isEmpty()) emptyList()
        else listOf("\"$key\":" + items.joinToString(",", "[", "]"))

    /**
     * 把一串 `"字段":值` 包成 `"key":{…}`。
     * 数组用 [wrapped]，映射用这个——两者不能混，`progress` 是映射，
     * 写成数组会让解码端拿到空表（用户会以为进度丢了）。
     */
    private fun wrappedObject(key: String, parts: List<String>): List<String> =
        if (parts.isEmpty()) emptyList()
        else listOf("\"$key\":{" + parts.joinToString(",") + "}")

    private fun baseParts(scene: Scene): List<String> {
        val parts = mutableListOf<String>()
        parts += "\"schema\":${scene.schema}"
        parts += "\"id\":" + q(scene.id)
        if (scene.course.isNotEmpty()) parts += "\"course\":" + q(scene.course)
        if (scene.session.isNotEmpty()) parts += "\"session\":" + q(scene.session)
        if (scene.startedAt != 0L) parts += "\"startedAt\":${scene.startedAt}"
        if (scene.durationMs != 0L) parts += "\"durationMs\":${scene.durationMs}"
        if (scene.clock != Stamp.ZERO) parts += "\"clock\":" + stampJson(scene.clock)
        val d = derivedJson(scene.derived)
        if (d.isNotEmpty()) parts += "\"derived\":$d"
        return parts
    }

    private fun materialJson(m: Material): String {
        val sb = StringBuilder()
        sb.append("{\"fp\":").append(q(m.fp))
        sb.append(",\"title\":").append(q(m.title))
        sb.append(",\"pages\":").append(m.pages)
        if (m.kind != "pdf") sb.append(",\"kind\":").append(q(m.kind))
        sb.append('}')
        return sb.toString()
    }

    private fun anchorJson(a: Anchor): String {
        val sb = StringBuilder()
        sb.append("{\"id\":").append(q(a.id))
        sb.append(",\"page\":").append(a.page)
        sb.append(",\"x\":").append(floatText(a.x))
        sb.append(",\"tMs\":").append(a.tMs)
        if (a.ctx.isNotEmpty()) sb.append(",\"ctx\":").append(q(a.ctx))
        if (a.chunk.isNotEmpty()) sb.append(",\"chunk\":").append(q(a.chunk))
        sb.append(",\"conf\":").append(numText(a.conf))
        if (a.t != Stamp.ZERO) sb.append(",\"t\":").append(stampJson(a.t))
        sb.append('}')
        return sb.toString()
    }

    /**
     * 证据边。墓碑（[Edge.deleted]）与原文快照（[Edge.snapshot]）都要写出来：
     * 导出与合并都要靠快照才能回答「这里原来有一条什么」，只写 `deleted:true`
     * 就等于把用户写过的东西静默扔掉了。
     */
    private fun edgeJson(e: Edge): String {
        val sb = StringBuilder()
        sb.append("{\"id\":").append(q(e.id))
        sb.append(",\"from\":").append(q(e.from))
        sb.append(",\"to\":").append(q(e.to))
        if (e.kind != Edge.KIND_PAIR) sb.append(",\"kind\":").append(q(e.kind))
        if (e.text.isNotEmpty()) sb.append(",\"text\":").append(q(e.text))
        if (e.t != Stamp.ZERO) sb.append(",\"t\":").append(stampJson(e.t))
        if (e.deleted) sb.append(",\"deleted\":true")
        if (e.snapshot != null) sb.append(",\"snapshot\":").append(edgeJson(e.snapshot))
        sb.append('}')
        return sb.toString()
    }

    private fun progressParts(progress: Map<String, NumField>): List<String> =
        progress.entries.map { (k, v) -> q(k) + ":{\"v\":" + numText(v.v) + ",\"t\":" + stampJson(v.t) + "}" }

    private fun intentPart(intent: Intent): List<String> {
        if (intent.v.isEmpty() && intent.t == Stamp.ZERO) return emptyList()
        return listOf("\"intent\":" + intentJson(intent))
    }

    private fun intentJson(i: Intent): String =
        "{\"v\":" + q(i.v) + ",\"t\":" + stampJson(i.t) + "}"

    private fun todoJson(t: Todo): String {
        val sb = StringBuilder()
        sb.append("{\"id\":").append(q(t.id))
        sb.append(",\"text\":").append(q(t.text))
        if (t.done) sb.append(",\"done\":true")
        if (t.deleted) sb.append(",\"deleted\":true")
        if (t.dueMs != null) sb.append(",\"dueMs\":").append(t.dueMs)
        if (t.t != Stamp.ZERO) sb.append(",\"t\":").append(stampJson(t.t))
        sb.append('}')
        return sb.toString()
    }

    private fun deviceJson(d: Device): String {
        val sb = StringBuilder()
        sb.append("{\"id\":").append(q(d.id))
        sb.append(",\"name\":").append(q(d.name))
        if (d.kind != Device.KIND_PHONE) sb.append(",\"kind\":").append(q(d.kind))
        if (d.net != "online") sb.append(",\"net\":").append(q(d.net))
        if (d.battery != 100) sb.append(",\"battery\":").append(d.battery)
        sb.append('}')
        return sb.toString()
    }

    private fun derivedJson(d: Derived): String {
        if (d.stale.isEmpty() && d.checked == 0 && d.total == 0) return ""
        val sb = StringBuilder()
        sb.append('{')
        if (d.stale.isNotEmpty()) sb.append("\"stale\":").append(d.stale.joinToString(",", "[", "]") { q(it) }).append(',')
        sb.append("\"checked\":").append(d.checked)
        sb.append(",\"total\":").append(d.total)
        sb.append('}')
        return sb.toString()
    }

    private fun stampJson(t: Stamp): String =
        if (t.dev.isEmpty()) "{\"n\":${t.n}}" else "{\"n\":${t.n},\"dev\":${q(t.dev)}}"

    // ————————————————————————— 解码 —————————————————————————

    private fun materialFrom(m: Map<String, Any?>): Material = Material(
        fp = m.str("fp"),
        title = m.str("title"),
        pages = m.int("pages"),
        kind = m.str("kind", "pdf"),
    )

    private fun anchorFrom(m: Map<String, Any?>): Anchor = Anchor(
        id = m.str("id"),
        page = m.int("page", 1),
        x = m.num("x").toFloat(),
        tMs = m.lon("tMs"),
        ctx = m.str("ctx"),
        chunk = m.str("chunk"),
        conf = m.num("conf", 1.0),
        t = stampFrom(m.obj("t")),
    )

    private fun edgeFrom(m: Map<String, Any?>): Edge {
        val snap = if (m.containsKey("snapshot")) edgeFrom(m.obj("snapshot")) else null
        return Edge(
            id = m.str("id"),
            from = m.str("from"),
            to = m.str("to"),
            kind = m.str("kind", Edge.KIND_PAIR),
            text = m.str("text"),
            t = stampFrom(m.obj("t")),
            deleted = m.bool("deleted"),
            snapshot = snap,
        )
    }

    private fun todoFrom(m: Map<String, Any?>): Todo = Todo(
        id = m.str("id"),
        text = m.str("text"),
        done = m.bool("done"),
        t = stampFrom(m.obj("t")),
        deleted = m.bool("deleted"),
        dueMs = if (m.containsKey("dueMs")) m.lon("dueMs") else null,
    )

    private fun deviceFrom(m: Map<String, Any?>): Device = Device(
        id = m.str("id"),
        name = m.str("name"),
        kind = m.str("kind", Device.KIND_PHONE),
        net = m.str("net", "online"),
        battery = m.int("battery", 100),
    )

    private fun stampFrom(m: Map<String, Any?>): Stamp =
        if (m.isEmpty()) Stamp.ZERO else Stamp(m.int("n"), m.str("dev"))

    private fun progressFrom(m: Map<String, Any?>): Map<String, NumField> {
        val out = LinkedHashMap<String, NumField>()
        for ((k, v) in m) {
            val f = anyMap(v)
            out[k] = NumField(f.num("v"), stampFrom(f.obj("t")))
        }
        return out
    }

    private fun intentFrom(m: Map<String, Any?>): Intent =
        if (m.isEmpty()) Intent() else Intent(m.str("v"), stampFrom(m.obj("t")))

    private fun derivedFrom(m: Map<String, Any?>): Derived = Derived(
        stale = m.items("stale").map { it as? String ?: "" }.filter { it.isNotEmpty() },
        checked = m.int("checked"),
        total = m.int("total"),
    )

    // ————————————————————————— 报告里的说明与建议 —————————————————————————

    private fun countNotes(scene: Scene): String {
        val notes = mutableListOf<String>()
        if (scene.id.utf8Size() > Config.LIMIT_ID) notes += "id 超过 ${Config.LIMIT_ID} 字节"
        if (scene.course.utf8Size() > Config.LIMIT_COURSE) notes += "课程名超过 ${Config.LIMIT_COURSE} 字节"
        if (scene.session.utf8Size() > Config.LIMIT_SESSION) notes += "课次超过 ${Config.LIMIT_SESSION} 字节"
        if (scene.material.size > Config.LIMIT_MATERIAL) notes += "课件超过 ${Config.LIMIT_MATERIAL} 份"
        if (scene.anchor.size > Config.LIMIT_ANCHOR) notes += "锚点超过 ${Config.LIMIT_ANCHOR} 个"
        if (scene.edges.size > Config.LIMIT_EDGES) notes += "证据边超过 ${Config.LIMIT_EDGES} 条"
        if (scene.todos.size > Config.LIMIT_TODOS) notes += "未完成动作超过 ${Config.LIMIT_TODOS} 条"
        if (scene.intent.v.utf8Size() > Config.LIMIT_INTENT) notes += "意图超过 ${Config.LIMIT_INTENT} 字节"
        return notes.joinToString("；")
    }

    private fun tombstoneNote(scene: Scene): String {
        val tombs = scene.edges.count { it.deleted }
        if (tombs == 0) return ""
        return "其中 $tombs 条证据边是墓碑（删除后保留快照），它们和活着的边占一样多的地方"
    }

    private fun shrinkHint(region: String): String = when (region) {
        "证据边" -> "墓碑与快照各占一份字节，确认不需要恢复的可以清掉；一条边的文字控制在 40 字节以内"
        "锚点" -> "只保留真的挂过结论的锚点；ctx 与 chunk 是哈希，不要往里塞原文"
        "未完成" -> "做完的动作直接删掉，别攒到 20 条上限"
        "设备" -> "只留真正参与过这个现场的设备"
        "课件" -> "课件只存指纹与页数，文件名以外的材料内容不进现场文档"
        "进度与意图" -> "意图限 ${Config.LIMIT_INTENT} 字节；进度只有 page / seg / tMs 三个字段"
        "基本字段" -> "标识与课程名都在 ${Config.LIMIT_ID} 字节以内就够，别把标题写进 id"
        else -> "先看这一块的条目数是不是超过了 Config 里的上限"
    }

    // ————————————————————————— 文本工具 —————————————————————————

    /** 数字写成最短形式：整数值不写 `.0`（4 KB 的预算里，每个字节都要有理由）。 */
    private fun numText(v: Double): String {
        if (!v.isFinite()) return "0"
        if (v == 0.0) return "0"
        if (v == kotlin.math.floor(v) && kotlin.math.abs(v) < 1e15) return v.toLong().toString()
        return v.toString()
    }

    /** Float 用 float 自己的最短表示，保证「读回来 == 原来那个 Float」。 */
    private fun floatText(v: Float): String {
        if (!v.isFinite()) return "0"
        if (v == 0f) return "0"
        if (v == kotlin.math.floor(v.toDouble()).toFloat() && kotlin.math.abs(v) < 1e7f) {
            return v.toLong().toString()
        }
        return v.toString()
    }

    private fun oneDp(x: Double): String {
        val r = (x * 10.0).roundToLong()
        val whole = r / 10
        val frac = kotlin.math.abs(r % 10)
        return "$whole.$frac"
    }

    /** 字符串字面量。中文字符原样写出——转成 \uXXXX 会膨胀成 6 倍。 */
    private fun q(s: String): String {
        val sb = StringBuilder(s.length + 2)
        sb.append('"')
        for (c in s) {
            when (c) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (c < ' ') sb.append("\\u").append(hex4(c.code)) else sb.append(c)
            }
        }
        sb.append('"')
        return sb.toString()
    }

    private fun hex4(code: Int): String {
        val digits = "0123456789abcdef"
        val sb = StringBuilder(4)
        for (shift in intArrayOf(12, 8, 4, 0)) {
            sb.append(digits[(code shr shift) and 0xF])
        }
        return sb.toString()
    }
}

// ————————————————————————— 一个够用的 JSON 读 —————————————————————————
//
// 只做「读」这一件事，而且读得比写更宽容：未知字段忽略、缺字段回落默认。
// 不引第三方库的理由见文件头；这里唯一用到的 JDK 之外的设施是 StringBuilder。

private fun anyMap(v: Any?): Map<String, Any?> {
    val m = v as? Map<*, *> ?: return emptyMap()
    val out = LinkedHashMap<String, Any?>(m.size)
    for ((k, value) in m) if (k is String) out[k] = value
    return out
}

private fun Map<String, Any?>.str(key: String, fallback: String = ""): String =
    this[key] as? String ?: fallback

private fun Map<String, Any?>.num(key: String, fallback: Double = 0.0): Double =
    (this[key] as? Number)?.toDouble() ?: fallback

private fun Map<String, Any?>.lon(key: String, fallback: Long = 0L): Long =
    (this[key] as? Number)?.toLong() ?: fallback

private fun Map<String, Any?>.int(key: String, fallback: Int = 0): Int =
    (this[key] as? Number)?.toInt() ?: fallback

private fun Map<String, Any?>.bool(key: String, fallback: Boolean = false): Boolean =
    this[key] as? Boolean ?: fallback

private fun Map<String, Any?>.obj(key: String): Map<String, Any?> =
    anyMap(this[key])

private fun Map<String, Any?>.items(key: String): List<Any?> =
    (this[key] as? List<*>)?.toList() ?: emptyList()

/** 递归下降的 JSON 读。只为现场文档服务，所以错在哪一个字符要说清楚。 */
private class JsonReader(private val src: String) {
    private var i = 0

    fun parseObject(): Map<String, Any?> {
        skipWs()
        if (peek() != '{') fail("续页应当以 { 开头")
        return readObject()
    }

    private fun readObject(): Map<String, Any?> {
        val out = LinkedHashMap<String, Any?>()
        expect('{')
        skipWs()
        if (peek() == '}') {
            i++
            return out
        }
        while (true) {
            skipWs()
            val key = readString()
            skipWs()
            expect(':')
            skipWs()
            out[key] = readValue()
            skipWs()
            when (peek()) {
                ',' -> i++
                '}' -> {
                    i++
                    return out
                }
                else -> fail("对象里缺少 , 或 }")
            }
        }
    }

    private fun readArray(): List<Any?> {
        val out = ArrayList<Any?>()
        expect('[')
        skipWs()
        if (peek() == ']') {
            i++
            return out
        }
        while (true) {
            skipWs()
            out.add(readValue())
            skipWs()
            when (peek()) {
                ',' -> i++
                ']' -> {
                    i++
                    return out
                }
                else -> fail("数组里缺少 , 或 ]")
            }
        }
    }

    private fun readValue(): Any? {
        skipWs()
        return when (peek()) {
            '{' -> readObject()
            '[' -> readArray()
            '"' -> readString()
            't' -> {
                literal("true")
                true
            }
            'f' -> {
                literal("false")
                false
            }
            'n' -> {
                literal("null")
                null
            }
            else -> readNumber()
        }
    }

    private fun readString(): String {
        expect('"')
        val sb = StringBuilder()
        while (true) {
            if (i >= src.length) fail("字符串没有结束引号")
            val c = src[i++]
            when (c) {
                '"' -> return sb.toString()
                '\\' -> {
                    if (i >= src.length) fail("转义符后面没有内容")
                    when (val e = src[i++]) {
                        '"' -> sb.append('"')
                        '\\' -> sb.append('\\')
                        '/' -> sb.append('/')
                        'b' -> sb.append('\b')
                        'f' -> sb.append('\u000C')
                        'n' -> sb.append('\n')
                        'r' -> sb.append('\r')
                        't' -> sb.append('\t')
                        'u' -> {
                            if (i + 4 > src.length) fail("\\u 后面不足 4 位")
                            val hex = src.substring(i, i + 4)
                            i += 4
                            val code = hex.toIntOrNull(16) ?: fail("\\u$hex 不是十六进制")
                            sb.append(code.toChar())
                        }
                        else -> fail("不认识的转义 \\$e")
                    }
                }
                else -> sb.append(c)
            }
        }
    }

    private fun readNumber(): Any {
        val start = i
        if (peek() == '-') i++
        while (i < src.length) {
            val c = src[i]
            val ok = c.isDigit() || c == '.' || c == 'e' || c == 'E' || c == '+' || c == '-'
            if (!ok) break
            i++
        }
        if (start == i) fail("这里应当是一个数字")
        val token = src.substring(start, i)
        val isFloat = token.indexOf('.') >= 0 || token.indexOf('e') >= 0 || token.indexOf('E') >= 0
        if (isFloat) return token.toDoubleOrNull() ?: fail("数字 $token 读不出来")
        return token.toLongOrNull() ?: token.toDoubleOrNull() ?: fail("数字 $token 读不出来")
    }

    private fun literal(word: String) {
        if (!src.startsWith(word, i)) fail("这里应当是 $word")
        i += word.length
    }

    private fun expect(c: Char) {
        if (peek() != c) fail("这里应当是 $c")
        i++
    }

    private fun peek(): Char = if (i < src.length) src[i] else '\u0000'

    private fun skipWs() {
        while (i < src.length && src[i].isWhitespace()) i++
    }

    private fun fail(msg: String): Nothing =
        throw IllegalArgumentException("续页解析失败（第 ${i + 1} 个字符）：$msg")
}
