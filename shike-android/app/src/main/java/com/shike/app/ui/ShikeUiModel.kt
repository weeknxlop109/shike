package com.shike.app.ui

import androidx.compose.runtime.Immutable
import com.shike.core.AuditEntry
import com.shike.core.Card
import com.shike.core.CheckItem
import com.shike.core.ClockTier
import com.shike.core.ExportResult
import com.shike.core.Gap
import com.shike.core.HandoffAction
import com.shike.core.PendingItem
import com.shike.core.Projection
import com.shike.core.Relay
import com.shike.core.Scene
import com.shike.core.Segment
import com.shike.core.SyncTier
import com.shike.core.Tally

/**
 * 一屏所需的全部数据，一次算好。
 *
 * 界面不做任何推导：哪个数该显示、颜色该是哪种，都在 [ShikeState] 里定下来。
 * 这样「时间轴上这一段是黄的」和「待确认里这一条存疑」永远是同一个判断，
 * 不会出现列表说有 4 条、汇总说 3 条的尴尬。
 */
@Immutable
data class ShikeUiModel(
    val scene: Scene,
    val projection: Projection,
    val segments: List<Segment>,
    val gaps: List<Gap>,
    val checkItems: List<CheckItem>,
    val tally: Tally,
    val cards: List<Card>,
    val dueCards: List<Card>,
    val handoff: List<HandoffAction>,
    val clockTier: ClockTier,
    val clockConf: Double,
    val clockWhy: String,
    val clockLagMs: Long,
    val syncTier: SyncTier,
    val syncWhy: String,
    val pendingOps: Int,
    val audit: List<AuditEntry>,
    val pendingQueue: List<PendingItem>,
    val relay: Relay?,
    val export: ExportResult?,
    val photoPages: Set<Int>,
    val questions: List<String>,
    val budget: String,
    val networkLoss: Double,
    val networkRtt: Long,
    val nowMs: Long,
    val demoNowMs: Long,
    val storageError: String? = null,
) {
    val courseTitle: String get() = scene.course.ifBlank { "未命名课堂" }
    val sessionTitle: String get() = scene.session.ifBlank { "本次现场" }
    val resolved: Int get() = tally.pass + tally.fail
    val totalChecks: Int get() = tally.pass + tally.fail + tally.unknown
    val checkProgress: Float get() = if (totalChecks == 0) 0f else resolved.toFloat() / totalChecks
    val openTodos: Int get() = projection.openTodos.size
    val anchorCount: Int get() = scene.anchor.size
    val weakAnchors: Int get() = projection.weakAnchors.size
}
