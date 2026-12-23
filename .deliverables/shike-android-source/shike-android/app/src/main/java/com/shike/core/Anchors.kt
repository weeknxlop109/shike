package com.shike.core

/**
 * 迁移等级：课件改了版，这个锚点是靠什么证据重新找到的。
 *
 * 为什么要把「怎么找到的」写进结果而不是只给一个页码：同样一个页码，
 * 指纹命中与「按页码猜」的可信度差一个数量级。界面必须能区分，否则就变成了
 * 静默猜位置——那正是计划书明令禁止的。
 */
enum class MigrateLevel(val label: String) {
    /** 上下文指纹命中：内容一字不差，位置最可信。 */
    FINGERPRINT("上下文指纹"),

    /** 指纹失配但所在分块的内容还在：多半是附近改了几句话。 */
    CHUNK("分块指纹"),

    /** 内容都对不上，只有页码还在：位置仅供参考，界面上要提示「约」。 */
    PAGE_COORD("按页码坐标"),

    /** 页码都不在了：位置待确认，不做任何自动跳转。 */
    UNCONFIRMED("位置待确认"),
}

/** 改版后的一页课件文本。text 是抽出来的纯文本，页码沿用课件自身的页码（从 1 开始）。 */
data class PageText(val page: Int, val text: String)

/**
 * 迁移结果：一条锚点在改版后的课件里落到哪里、靠什么证据、还可不可信。
 *
 * @property page 迁移后的页码；[MigrateLevel.UNCONFIRMED] 时保留原页码但不代表「已找到」。
 * @property tMs 录音时刻原样带过来：改版的是课件，录音没变，时间不该被重新猜。
 * @property conf 本次迁移的可信度，与 [Anchor.conf] 是两件事，界面上分开显示。
 * @property note 一句人话，说明凭什么落到这里；[MigrateLevel.UNCONFIRMED] 时必须含「位置待确认」。
 */
data class Relocated(
    val anchorId: String,
    val page: Int,
    val tMs: Long,
    val level: MigrateLevel,
    val conf: Double,
    val note: String,
)

/**
 * 双锚与改版迁移。
 *
 * 「双锚」指的是一个位置钉两样东西：**页码 + 归一化坐标**（排版信息，弱），
 * 以及 **上下文指纹 + 分块哈希**（内容信息，强）。改版时先用内容找，
 * 内容找不到才退回页码，而且退回时必须显式说出来。
 *
 * 为什么不能让「页码对不上就留空、页码对得上就相信」：课件换版最常见的动作是
 * 在前面插页或删页，页码会整体错位；此时按页码跳过去，会把一整节课的笔记
 * 挂到错误的页上，而且看起来一切正常——错得最安静、代价最大的那种错。
 */
object Anchors {

    /** 十六进制指纹的字符数：8 字节 = 16 个字符，与 anchors.js 的输出一致，可以和旧数据对读。 */
    private const val HEX_DIGITS = 16

    /** FNV-1a 64 位的乘子与偏移基准（无符号 0xCBF29CE484222325，写成有符号 Long）。 */
    private const val FNV_PRIME = 0x100000001B3L
    private const val FNV_OFFSET_BASIS = -0x340D631B7BDDDCDBL

    /**
     * 上下文之间的分隔符。
     *
     * 为什么要插一个分隔符：不插的话，(前段尾 + 后段头) 与 (另一处的连续文本)
     * 可能拼出同一串字符，指纹撞车；插一个正常文本里不会出现的 NUL，
     * 就把「焦点前」和「焦点后」两段强行分开，撞车概率掉到可以忽略。
     */
    private const val CTX_SEPARATOR = '\u0000'

    /**
     * 三级回退的可信度，沿用 anchors.js 的打分（1 / 0.7 / 0.4 / 0，这里 1 写成 0.99）。
     *
     * 为什么不放进 [Config]：这些是迁移算法的内部打分，不是计划书对评委承诺的
     * 「置信度高档 0.80、低档 0.55」那套口径——两套数字混用会让界面上的颜色
     * 依据变得说不清。计划书里承诺的是「全失配显式待确认」，落在这里就是 [CONF_UNCONFIRMED] = 0。
     */
    private const val CONF_FINGERPRINT = 0.99
    private const val CONF_CHUNK = 0.70
    private const val CONF_PAGE = 0.40
    private const val CONF_UNCONFIRMED = 0.0

    /**
     * 取焦点文字前后各 ctxLen 个字符，中间用 [CTX_SEPARATOR] 隔开。
     *
     * 为什么取「前后」而不是「往后取一段」：公式、标题这类内容前后文对称性差，
     * 只用后文时，两个相邻小节的指纹可能只差开头几个字；前后都取，
     * 相当于给这个位置一个「左右邻居」的签名，改版时更容易认出来。
     *
     * 结果必须与 [fingerprintAt] 的口径完全一致：这样
     * `fingerprint(contextOf(text, at))` 就等于「在 at 处就地算的指纹」，
     * 建锚与迁移才会对上同一把尺子。
     */
    fun contextOf(text: String, focus: Int, ctxLen: Int = Config.ANCHOR_CTX): String {
        if (text.isEmpty()) return ""
        val at = focus.coerceIn(0, text.length)
        val len = ctxLen.coerceAtLeast(0)
        val from = maxOf(0, at - len)
        val to = minOf(text.length, at + len)
        if (from == to) return ""
        val before = text.substring(from, at)
        val after = text.substring(at, to)
        return before + CTX_SEPARATOR + after
    }

    /**
     * 上下文指纹：FNV-1a 64 位滚动哈希，输出 16 个十六进制字符（8 字节）。
     *
     * 为什么是滚动哈希而不是 SHA-256：指纹要在每次拍照、每次改版迁移时对
     * 几千个字符位置各算一次，SHA 每秒只能算几万个，滚动哈希是每字符一次乘加，
     * 快两个数量级；而这里要防的只是「巧合撞车」，不是有人恶意构造，64 位足够。
     * 输出按 UTF-16 字符而不是 UTF-8 字节，是为了和 anchors.js 逐位相同，
     * 旧版留下的指纹仍然能对上——测试里钉了几个已知值。
     */
    fun fingerprint(ctx: String): String = toHex(fnv(ctx))

    /**
     * 分块哈希：先把文本切成 [Config.CHUNK_BYTES] 字节的块，再把块级指纹折叠成一个。
     *
     * 为什么要有它：指纹按 40 字符取上下文，附近改一句话就全失配；而一整块
     * 512 字节的正文往往原封不动。先比块，能在「改了但没改到这一块」的情况下
     * 把位置救回来——这是删除整段、插入页之后仍然能找到笔记的第二道保险。
     * 折叠成单个 16 位十六进制是为了跟 [fingerprint] 一样能塞进 [Anchor.chunk]
     * 一个字符串字段里，不必给现场文档加数组字段（现场文档有 4 KB 上限）。
     *
     * 需要逐块比较时用 [chunkHashes]。
     */
    fun chunkHash(text: String): String = toHex(foldChunks(chunkHashes(text)))

    /**
     * 逐块指纹：按 [Config.CHUNK_BYTES] 字节切分 UTF-8 字节串，每块一个 16 位十六进制。
     *
     * 为什么按字节而不是按字符切：课件换版是「文件变了」，字节级切分不会因为
     * 换行符或全角半角的变化把整段块的边界推后，块内容能最大程度保持原样。
     * 跨块改写只会影响它真的碰到的那一块，其余块的指纹不变——这一点被测试钉住。
     */
    fun chunkHashes(text: String): List<String> {
        val bytes = text.toByteArray(Charsets.UTF_8)
        if (bytes.isEmpty()) return emptyList()
        val size = Config.CHUNK_BYTES.coerceAtLeast(1)
        val out = ArrayList<String>((bytes.size + size - 1) / size)
        var from = 0
        while (from < bytes.size) {
            val to = minOf(from + size, bytes.size)
            var hash = FNV_OFFSET_BASIS
            for (i in from until to) {
                // 先 and 0xFF 再转 Long：Kotlin 的 Byte 是有符号的，
                // 不遮一下，0x80 以上的字节会被当成负数，中文文本的指纹就全乱了。
                val b = (bytes[i].toInt() and 0xFF).toLong()
                hash = (hash xor b) * FNV_PRIME
            }
            out.add(toHex(hash))
            from = to
        }
        return out
    }

    /**
     * 三级回退迁移：指纹 → 分块 → 页码坐标，全失配就显式「位置待确认」。
     *
     * 为什么最后一级不干脆返回空：一条笔记没有位置，用户就不知道它讲的是哪一页，
     * 只能自己去翻。保留原页码 + 明确标注「待确认」，是把「我不知道」变成
     * 用户能一眼认出来并顺手纠正的状态；而静默按页码落位，是假装知道。
     * 需求里那句「绝不允许静默按页码跳过去」，说的就是这两种做法的区别。
     */
    fun relocate(anchor: Anchor, newPages: List<PageText>): Relocated {
        val byFingerprint = findByFingerprint(anchor.ctx, newPages)
        if (byFingerprint != null) {
            return Relocated(
                anchorId = anchor.id,
                page = byFingerprint,
                tMs = anchor.tMs,
                level = MigrateLevel.FINGERPRINT,
                conf = CONF_FINGERPRINT,
                note = "上下文指纹在第 ${byFingerprint} 页命中，位置和录音时刻都按原样沿用。",
            )
        }

        val byChunk = findByChunk(anchor.chunk, newPages)
        if (byChunk != null) {
            return Relocated(
                anchorId = anchor.id,
                page = byChunk,
                tMs = anchor.tMs,
                level = MigrateLevel.CHUNK,
                conf = CONF_CHUNK,
                note = "上下文被改写了，但所在分块的内容还在第 ${byChunk} 页，按分块指纹落位。",
            )
        }

        val original = newPages.firstOrNull { it.page == anchor.page }
        if (original != null) {
            return Relocated(
                anchorId = anchor.id,
                page = anchor.page,
                tMs = anchor.tMs,
                level = MigrateLevel.PAGE_COORD,
                conf = CONF_PAGE,
                note = "第 ${anchor.page} 页还在，但上下文与分块都对不上：暂按页码坐标落位，" +
                    "内容尚未校验，请核对后再勾完成。",
            )
        }

        return Relocated(
            anchorId = anchor.id,
            page = anchor.page,
            tMs = anchor.tMs,
            level = MigrateLevel.UNCONFIRMED,
            conf = CONF_UNCONFIRMED,
            note = "原第 ${anchor.page} 页在改版后的课件里已经不存在，位置待确认：" +
                "没有按页码猜一个地方跳过去，请你手动重新定位，确认前这条笔记不进复习。",
        )
    }

    /**
     * 第一级：逐页逐偏移比对上下文指纹。
     *
     * 为什么逐偏移扫而不是先按页比：改版会在任意位置插入或删除字符，
     * 同一句话在第 13 页的偏移可能从 300 变成 420，只有「在这一页里找得到」才是稳定的判据。
     * 每个偏移的代价是 ctxLen 次乘加，一页 4000 字也只有几十万次运算，手机上毫秒级。
     *
     * 老数据里 [Anchor.ctx] 可能不是 16 位十六进制（早期版本存的是原文），
     * 这时退回「原文子串查找」：它同样能定位，只是慢一点，不能因此让老笔记失配。
     */
    private fun findByFingerprint(ctx: String, pages: List<PageText>): Int? {
        if (ctx.isEmpty()) return null
        val wanted = hexToLong(ctx)
        for (page in pages) {
            if (page.text.isEmpty()) continue
            if (wanted != null) {
                // 允许落在末尾：最后一句话的「后文」不足 40 字符，也要能被认出来。
                for (at in 0..page.text.length) {
                    if (fingerprintAt(page.text, at, Config.ANCHOR_CTX) == wanted) return page.page
                }
            } else if (matchesRawContext(ctx, page.text)) {
                return page.page
            }
        }
        return null
    }

    /**
     * 老数据兜底：锚点里存的是 [contextOf] 的原文（含分隔符），不是十六进制指纹。
     *
     * 为什么不直接 `text.contains(ctx)`：原文里夹着 [CTX_SEPARATOR]，而页面正文里没有，
     * 直接查子串永远查不到，等于把「一级命中」悄悄降成二级。这里按分隔符把原文拆开，
     * 先找到前半段的落点，再要求后半段紧接着出现——判据与指纹口径相同，只是慢一些。
     */
    private fun matchesRawContext(ctx: String, text: String): Boolean {
        val separator = ctx.indexOf(CTX_SEPARATOR)
        if (separator < 0) return text.contains(ctx)
        val before = ctx.substring(0, separator)
        val after = ctx.substring(separator + 1)
        if (before.isEmpty()) return text.startsWith(after)
        var from = text.indexOf(before)
        while (from >= 0) {
            if (text.startsWith(after, from + before.length)) return true
            from = text.indexOf(before, from + 1)
        }
        return false
    }

    /**
     * 第二级：分块比对。
     *
     * 先试「逐块命中」——锚点存的是某一块的指纹（anchors.js 的口径），
     * 再试「整页折叠命中」——锚点存的是本类 [chunkHash] 的口径。
     * 两种都试，是因为旧数据和新数据同时存在，缺一种就会让一半锚点静默失配。
     */
    private fun findByChunk(chunk: String, pages: List<PageText>): Int? {
        if (chunk.isEmpty()) return null
        val wanted = hexToLong(chunk)
        for (page in pages) {
            if (page.text.isEmpty()) continue
            val chunks = chunkHashes(page.text)
            if (chunks.contains(chunk)) return page.page
            if (wanted != null && foldChunks(chunks) == wanted) return page.page
        }
        return null
    }

    /**
     * 就地计算「焦点在 at 处」的上下文指纹，不分配中间字符串。
     *
     * 与 [contextOf] + [fingerprint] 的结果必须逐位相同：前者是给建锚用的（要存文本），
     * 后者是给迁移用的（要扫成千上万个位置），两条路走出来的指纹不一致，
     * 建出来的锚就永远迁移不回来——这是最容易犯又最难查的错，所以测试里
     * 用一个插页场景把它钉住。
     */
    private fun fingerprintAt(text: String, at: Int, ctxLen: Int): Long {
        val len = ctxLen.coerceAtLeast(0)
        val from = maxOf(0, at - len)
        val to = minOf(text.length, at + len)
        var hash = FNV_OFFSET_BASIS
        var i = from
        while (i < at) {
            hash = (hash xor text[i].code.toLong()) * FNV_PRIME
            i++
        }
        hash = (hash xor CTX_SEPARATOR.code.toLong()) * FNV_PRIME
        i = at
        while (i < to) {
            hash = (hash xor text[i].code.toLong()) * FNV_PRIME
            i++
        }
        return hash
    }

    /** FNV-1a：逐 UTF-16 字符，与 anchors.js 的 charCodeAt 口径一致。 */
    private fun fnv(text: String): Long {
        var hash = FNV_OFFSET_BASIS
        for (ch in text) {
            hash = (hash xor ch.code.toLong()) * FNV_PRIME
        }
        return hash
    }

    /** 把若干块指纹折叠成一个：把每个 16 位十六进制串当成字符序列再哈希一遍。 */
    private fun foldChunks(chunks: List<String>): Long {
        var hash = FNV_OFFSET_BASIS
        for (chunk in chunks) {
            for (ch in chunk) {
                hash = (hash xor ch.code.toLong()) * FNV_PRIME
            }
        }
        return hash
    }

    /**
     * 十六进制 → Long。16 位十六进制有一半落在无符号区间（首位 ≥ 8），
     * 用 [String.toULong] 解析再 `toLong()`，才不会被当成溢出。
     */
    private fun hexToLong(hex: String): Long? {
        if (hex.length != HEX_DIGITS) return null
        for (ch in hex) {
            if (!isHexDigit(ch)) return null
        }
        return hex.toULong(HEX_RADIX).toLong()
    }

    private fun isHexDigit(ch: Char): Boolean = (ch in '0'..'9') || (ch in 'a'..'f') || (ch in 'A'..'F')

    /** Long → 16 位十六进制（按无符号解释，负数也一样）。 */
    private fun toHex(value: Long): String =
        java.lang.Long.toUnsignedString(value, HEX_RADIX).padStart(HEX_DIGITS, '0')

    /** 十六进制的基数，写成常量是为了让 [toHex] 与 [hexToLong] 用的是同一个数。 */
    private const val HEX_RADIX = 16
}
