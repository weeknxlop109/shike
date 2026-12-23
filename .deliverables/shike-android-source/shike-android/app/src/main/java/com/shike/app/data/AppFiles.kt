package com.shike.app.data

import java.io.File

/**
 * 本地存储。
 *
 * 原则：**只把现场当数据，其余都是账本**。
 * 现场走 `SceneCodec`（有版本号、有 4 KB 预算、能跨设备传），
 * 复习卡与核对结果只是这台设备上的小账本，用管道符分隔的文本就够，
 * 不值得为它们再发明一套格式——格式越多，导出与迁移时越容易丢东西。
 */
class AppFiles(private val dir: File) {

    private fun file(name: String) = File(dir, name)

    fun readText(name: String): String? {
        val f = file(name)
        return if (f.exists()) runCatching { f.readText() }.getOrNull() else null
    }

    fun writeText(name: String, text: String) {
        if (!dir.exists()) dir.mkdirs()
        runCatching { file(name).writeText(text) }
    }

    /** 账本行格式：字段用 \u001F 分隔（不会和用户输入冲突），行用 \n 分隔。 */
    fun readRows(name: String): List<List<String>> {
        val text = readText(name) ?: return emptyList()
        return text.lines()
            .filter { it.isNotBlank() }
            .map { it.split(ROW_SEP) }
    }

    fun writeRows(name: String, rows: List<List<String>>) {
        writeText(name, rows.joinToString("\n") { it.joinToString(ROW_SEP.toString()) })
    }

    companion object {
        const val ROW_SEP = '\u001F'
    }
}
