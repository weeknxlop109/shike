package com.shike.app.data

import java.io.File
import java.io.IOException
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/**
 * 本地存储。
 *
 * 每个文件都通过同目录临时文件写完后原子替换，避免进程中断留下半份账本。
 * 最后一次写入错误会保留下来供界面显示，不能静默把数据丢掉。
 */
class AppFiles(private val dir: File) {

    private fun file(name: String) = File(dir, name)

    @Volatile
    var lastWriteError: String? = null
        private set

    fun readText(name: String): String? {
        val f = file(name)
        return if (f.exists()) runCatching { f.readText() }.getOrNull() else null
    }

    /** 清除上一次批量写入的错误，供状态机在一次刷新开始时调用。 */
    fun beginWriteBatch() {
        lastWriteError = null
    }

    /** 原子写入一个 UTF-8 文件；失败时保留旧文件并把错误暴露给调用方。 */
    fun writeText(name: String, text: String): Boolean {
        return try {
            if (!dir.exists() && !dir.mkdirs() && !dir.exists()) {
                throw IOException("无法创建本地存储目录")
            }
            val target = file(name)
            val tmp = File(dir, ".${name}.${Thread.currentThread().id}.tmp")
            try {
                tmp.writeText(text)
                try {
                    Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
                } catch (e: AtomicMoveNotSupportedException) {
                    Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
                }
            } finally {
                if (tmp.exists()) tmp.delete()
            }
            true
        } catch (e: Exception) {
            lastWriteError = "保存 $name 失败：${e.message ?: e::class.simpleName}"
            false
        }
    }

    /** 账本行格式：字段用 \u001F 分隔（不会和用户输入冲突），行用 \n 分隔。 */
    fun readRows(name: String): List<List<String>> {
        val text = readText(name) ?: return emptyList()
        return text.lines()
            .filter { it.isNotBlank() }
            .map { it.split(ROW_SEP) }
    }

    fun writeRows(name: String, rows: List<List<String>>): Boolean {
        return writeText(name, rows.joinToString("\n") { it.joinToString(ROW_SEP.toString()) })
    }

    companion object {
        const val ROW_SEP = '\u001F'
    }
}
