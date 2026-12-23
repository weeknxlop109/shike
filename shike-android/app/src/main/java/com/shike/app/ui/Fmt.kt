package com.shike.app.ui

import java.time.Instant
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * 时间与百分比的显示格式。
 *
 * 为什么单独抽出来：时间轴里的「▶ 3:24」、证据胶囊里的「p.12」、复习卡的「还有 2 天」
 * 必须是同一套算法，否则同一个时刻在不同屏幕上会显示成 3:24 和 03:24，
 * 用户会以为是两个位置——对「证据可回链」这个卖点是致命的。
 */
object Fmt {

    /** 毫秒 → 「3:24」。超过一小时才带小时位，避免平时多两个字符挤掉页号。 */
    fun mmss(ms: Long): String {
        val total = (if (ms < 0) 0 else ms) / 1000
        val h = total / 3600
        val m = (total % 3600) / 60
        val s = total % 60
        return if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, s)
        else String.format(Locale.US, "%d:%02d", m, s)
    }

    /** 毫秒 → 「46 分钟」。用于现场时长这类概览。 */
    fun minutes(ms: Long): String = "${ms / 60_000} 分钟"

    /** 相对时间：「今天 10:04」「昨天 16:30」「3 天前」。 */
    fun whenText(epochMs: Long, nowMs: Long = System.currentTimeMillis()): String {
        if (epochMs <= 0) return "未记录"
        val zone = ZoneId.systemDefault()
        val day = Instant.ofEpochMilli(epochMs).atZone(zone).toLocalDate()
        val today = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate()
        val clock = Instant.ofEpochMilli(epochMs).atZone(zone)
            .format(DateTimeFormatter.ofPattern("HH:mm", Locale.US))
        return when {
            day == today -> "今天 $clock"
            day == today.minusDays(1) -> "昨天 $clock"
            else -> {
                val days = today.toEpochDay() - day.toEpochDay()
                if (days in 2..6) "$days 天前 $clock" else "$day $clock"
            }
        }
    }

    /** 只到日期：「2026-12-12」。 */
    fun date(epochMs: Long): String =
        Instant.ofEpochMilli(epochMs).atZone(ZoneId.systemDefault()).toLocalDate().toString()

    /** 日期与星期都从现场开始时间推导，避免演示文案硬编码错日。 */
    fun dateWithWeekday(epochMs: Long): String {
        val local = Instant.ofEpochMilli(epochMs).atZone(ZoneId.systemDefault()).toLocalDate()
        val weekday = when (local.dayOfWeek) {
            DayOfWeek.MONDAY -> "周一"
            DayOfWeek.TUESDAY -> "周二"
            DayOfWeek.WEDNESDAY -> "周三"
            DayOfWeek.THURSDAY -> "周四"
            DayOfWeek.FRIDAY -> "周五"
            DayOfWeek.SATURDAY -> "周六"
            DayOfWeek.SUNDAY -> "周日"
        }
        return "${local} · $weekday"
    }

    /**
     * 剩余时间：「还有 3 天 / 还有 5 小时 / 再过 8 分钟 / 已过期 2 天」。
     *
     * 这里不写「今天到期」：到期与否由 `Leitner.due` 判定，而它是严格的 `dueMs <= now`。
     * 卡片还没到期却标「今天到期」，会出现「复习屏说今天到期、到期清单却是空的」这种
     * 自相矛盾的界面——按小时说清楚，两边就一致了。
     */
    fun untilText(dueMs: Long, nowMs: Long): String {
        val diff = dueMs - nowMs
        val day = 86_400_000L
        val hour = 3_600_000L
        return when {
            diff < -day -> "已过期 ${(-diff) / day} 天"
            diff < 0 -> "已过期"
            diff < hour -> "再过 ${(diff / 60_000L).coerceAtLeast(1)} 分钟"
            diff < day -> "还有 ${diff / hour} 小时"
            else -> "还有 ${diff / day} 天"
        }
    }

    fun percent(v: Double): String = "${(v * 100).toInt()}%"

    fun kb(v: Double): String = if (v < 10) String.format(Locale.US, "%.1f KB", v) else "${v.toInt()} KB"

    /** 今天零点（毫秒）。用来算「今日到期」。 */
    fun startOfToday(nowMs: Long = System.currentTimeMillis()): Long =
        LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
}
