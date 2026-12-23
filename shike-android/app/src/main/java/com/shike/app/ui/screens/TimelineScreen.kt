package com.shike.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.shike.app.ui.Fmt
import com.shike.app.ui.ShikeUiModel
import com.shike.app.ui.components.EvidenceCapsule
import com.shike.app.ui.components.SectionTitle
import com.shike.app.ui.components.ShikeCard
import com.shike.app.ui.components.StateChip
import com.shike.app.ui.components.clickableNoRipple
import com.shike.app.ui.theme.Dimens
import com.shike.app.ui.theme.ShikeTheme
import com.shike.core.Anchor
import com.shike.core.Band
import com.shike.core.Gap
import com.shike.core.Quality
import com.shike.core.Segment

/**
 * 时间轴 —— 把一节 46 分钟的课压成可扫的一列。
 *
 * 每一段左边是时间（能点开证据），中间是那句话，右边是置信度条。
 * 低置信的段不隐藏、不缺页的地方不留白：缺口必须看得见，
 * 否则用户会以为「这一段就是没讲」，而实际上是我们没听清。
 */
@Composable
fun TimelineScreen(
    model: ShikeUiModel,
    modifier: Modifier = Modifier,
) {
    val p = ShikeTheme.palette
    var openId by remember { mutableStateOf<String?>(null) }

    val rows = remember(model.segments, model.gaps, model.scene.anchor) {
        interleave(model.segments, model.gaps, model.scene.anchor)
    }

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(start = Dimens.gutter, end = Dimens.gutter, top = 6.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item {
            TimelineHeader(model)
        }
        item {
            Spacer(Modifier.height(4.dp))
            SectionTitle(
                text = "逐段记录",
                trailing = "${model.segments.size} 段 · 缺口 ${model.gaps.size}",
            )
        }
        items(rows, key = { it.key }) { row ->
            when (row) {
                is TimelineRow.Seg -> SegmentBlock(
                    segment = row.segment,
                    page = row.page,
                    open = openId == row.segment.startMs.toString(),
                    stale = model.scene.derived.stale.contains(row.segment.startMs.toString()),
                    onToggle = {
                        openId = if (openId == row.segment.startMs.toString()) null else row.segment.startMs.toString()
                    },
                )
                is TimelineRow.Gap -> GapBlock(row.gap)
            }
        }
        if (model.questions.isNotEmpty()) {
            item {
                Spacer(Modifier.height(10.dp))
                SectionTitle(text = "课件里带出来的疑问")
                Spacer(Modifier.height(8.dp))
                ShikeCard(tint = p.sheet) {
                    model.questions.forEachIndexed { i, q ->
                        Row(verticalAlignment = Alignment.Top) {
                            Text(
                                text = "${i + 1}",
                                style = MaterialTheme.typography.labelSmall,
                                color = p.inkFaint,
                                modifier = Modifier.width(16.dp),
                            )
                            Text(
                                text = q,
                                style = MaterialTheme.typography.bodySmall,
                                color = p.inkSoft,
                            )
                        }
                        if (i != model.questions.lastIndex) Spacer(Modifier.height(7.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun TimelineHeader(model: ShikeUiModel) {
    val p = ShikeTheme.palette
    ShikeCard(tint = p.sheet, border = p.line) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                text = Fmt.mmss(model.scene.durationMs),
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.SemiBold,
                color = p.ink,
            )
            Spacer(Modifier.width(8.dp))
            Text(
                text = "一节",
                style = MaterialTheme.typography.bodySmall,
                color = p.inkFaint,
                modifier = Modifier.padding(bottom = 3.dp),
            )
            Spacer(Modifier.weight(1f))
            StateChip(
                text = "${model.anchorCount} 锚点",
                fg = p.moss,
                bg = p.mossDim,
            )
        }
        Spacer(Modifier.height(10.dp))
        Text(
            text = "点任意一段展开原文与证据；灰色虚线处是我们没听清的地方，不是老师没讲。",
            style = MaterialTheme.typography.bodySmall,
            color = p.inkSoft,
        )
    }
}

@Composable
private fun SegmentBlock(
    segment: Segment,
    page: Int?,
    open: Boolean,
    stale: Boolean,
    onToggle: () -> Unit,
) {
    val p = ShikeTheme.palette
    val band = Quality.band(segment.conf)
    val accent = when (band) {
        Band.HIGH -> p.confHigh
        Band.MID -> p.confMid
        else -> p.confLow
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Dimens.radiusCard))
            .background(if (open) p.sheetTint else p.sheet)
            .border(Dimens.hairline, if (open) p.moss.copy(alpha = 0.5f) else p.line, RoundedCornerShape(Dimens.radiusCard))
            .clickableNoRipple(onToggle)
            .padding(horizontal = 13.dp, vertical = 12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        // 左侧：置信度竖条 + 时间
        Box(
            Modifier
                .width(3.dp)
                .height(34.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(accent),
        )
        Spacer(Modifier.width(10.dp))

        Column(Modifier.width(Dimens.timelineMarksWidth)) {
            Text(
                text = Fmt.mmss(segment.startMs),
                style = MaterialTheme.typography.labelLarge,
                color = p.ink,
                maxLines = 1,
            )
            Text(
                text = Fmt.mmss(segment.endMs),
                style = MaterialTheme.typography.labelSmall,
                color = p.inkFaint,
                maxLines = 1,
            )
        }

        Column(Modifier.weight(1f)) {
            Text(
                text = segment.text,
                style = MaterialTheme.typography.bodyMedium,
                color = p.ink,
                maxLines = if (open) 12 else 2,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(7.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                EvidenceCapsule(
                    timeText = Fmt.mmss(segment.startMs),
                    page = page,
                    stale = stale,
                )
                if (segment.pageTurn) {
                    Spacer(Modifier.width(6.dp))
                    Text(
                        text = "翻页",
                        style = MaterialTheme.typography.labelSmall,
                        color = p.ochre,
                    )
                }
                Spacer(Modifier.weight(1f))
                Text(
                    text = when (band) {
                        Band.HIGH -> "听得清楚"
                        Band.MID -> "建议复核"
                        Band.LOW -> "需要确认"
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = accent,
                    maxLines = 1,
                )
            }
            if (open) {
                Spacer(Modifier.height(9.dp))
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(Dimens.hairline)
                        .background(p.line),
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    text = bandHint(band),
                    style = MaterialTheme.typography.bodySmall,
                    color = p.inkSoft,
                )
            }
        }
    }
}

private fun bandHint(band: Band): String = when (band) {
    Band.HIGH -> "这一段听得很清楚，可以直接当笔记用。"
    Band.MID -> "个别词可能有误，对着录音复核一下更稳。"
    Band.LOW -> "这一段有些地方听不清：先别抄结论，点开录音确认后再记。"
}

@Composable
private fun GapBlock(gap: Gap) {
    val p = ShikeTheme.palette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Dimens.radiusCard))
            .border(1.dp, p.ochre.copy(alpha = 0.55f), RoundedCornerShape(Dimens.radiusCard))
            .background(p.ochreDim.copy(alpha = 0.45f))
            .padding(horizontal = 13.dp, vertical = 12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Box(
            Modifier
                .size(3.dp, 34.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(p.ochre),
        )
        Spacer(Modifier.width(10.dp))
        // 材料类缺口（GAP_COVERAGE）不对应任何一段时间，写「0:00–46:00」会让人误以为整节课都没拍到。
        // 时间列改成「材料 / 全篇」，具体页码留在右侧 why 里。
        val materialGap = gap.kind == Quality.GAP_COVERAGE
        Column(Modifier.width(Dimens.timelineMarksWidth)) {
            Text(
                text = if (materialGap) "材料" else Fmt.mmss(gap.startMs),
                style = MaterialTheme.typography.labelLarge,
                color = p.ochre,
                maxLines = 1,
            )
            Text(
                text = if (materialGap) "全篇" else Fmt.mmss(gap.endMs),
                style = MaterialTheme.typography.labelSmall,
                color = p.inkFaint,
                maxLines = 1,
            )
        }
        Column(Modifier.weight(1f)) {
            Text(
                text = gapKindLabel(gap.kind),
                style = MaterialTheme.typography.titleSmall,
                color = p.ink,
            )
            Spacer(Modifier.height(3.dp))
            Text(
                text = gap.why,
                style = MaterialTheme.typography.bodySmall,
                color = p.inkSoft,
            )
        }
    }
}

/** 内核只产出三种缺口（`Quality.GAP_SILENCE` / `GAP_COVERAGE` / `GAP_UNCLEAR`），这里一一对应，不另造名字。 */
fun gapKindLabel(kind: String): String = when (kind) {
    Quality.GAP_SILENCE -> "这段没有声音"
    Quality.GAP_UNCLEAR -> "这段没听清"
    Quality.GAP_COVERAGE -> "材料覆盖不全"
    else -> "需要留意"
}

// —— 行模型 ——

private sealed interface TimelineRow {
    val key: String
    val startMs: Long

    data class Seg(val segment: Segment, val page: Int?) : TimelineRow {
        override val key: String get() = "s-${segment.startMs}"
        override val startMs: Long get() = segment.startMs
    }

    data class Gap(val gap: com.shike.core.Gap) : TimelineRow {
        override val key: String get() = "g-${gap.startMs}-${gap.kind}"
        override val startMs: Long get() = gap.startMs
    }
}

/** 把缺口插到对应的时间位置：缺口必须落在它实际发生的地方，不能统一堆在列表末尾。 */
private fun interleave(segments: List<Segment>, gaps: List<Gap>, anchors: List<Anchor>): List<TimelineRow> {
    val out = ArrayList<TimelineRow>(segments.size + gaps.size)
    val pending = gaps.sortedBy { it.startMs }.toMutableList()
    for (s in segments.sortedBy { it.startMs }) {
        while (pending.isNotEmpty() && pending.first().startMs <= s.startMs) {
            out += TimelineRow.Gap(pending.removeAt(0))
        }
        out += TimelineRow.Seg(s, pageAt(anchors, s.startMs))
    }
    pending.forEach { out += TimelineRow.Gap(it) }
    return out
}

/** 段对应的页码：取开始时刻之前最近的那个锚点。没有锚点就返回 null（界面显示「▶ 3:24」不带页码）。 */
private fun pageAt(anchors: List<Anchor>, tMs: Long): Int? {
    if (anchors.isEmpty()) return null
    return anchors.filter { it.tMs <= tMs }.maxByOrNull { it.tMs }?.page
        ?: anchors.minByOrNull { it.tMs }?.page
}
