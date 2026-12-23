package com.shike.app.ui.screens

import androidx.compose.foundation.Canvas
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
import androidx.compose.foundation.text.BasicTextField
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
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.shike.app.ui.Fmt
import com.shike.app.ui.ShikeUiModel
import com.shike.app.ui.components.Dot
import com.shike.app.ui.components.EvidenceCapsule
import com.shike.app.ui.components.SectionTitle
import com.shike.app.ui.components.ShikeCard
import com.shike.app.ui.components.StateChip
import com.shike.app.ui.components.clickableNoRipple
import com.shike.app.ui.theme.Dimens
import com.shike.app.ui.theme.ShikeTheme
import com.shike.core.CheckItem
import com.shike.core.CheckState

/**
 * 待确认 —— 三条规则的可视化 + 一键核对。
 *
 * 这一屏是「不假装听懂了」的地方：低置信、疑似缺页、位置待确认，全都明写出来，
 * 每一条都能一键「改 / 跳过 / 无误」。跳过不是失败——它表示「我知道这里不确定」，
 * 比一个假装通过的勾选诚实得多。
 */
@Composable
fun CheckScreen(
    model: ShikeUiModel,
    onResolve: (String, CheckState, String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var filter by remember { mutableStateOf(CheckFilter.TODO) }

    val shown = remember(model.checkItems, filter) {
        when (filter) {
            CheckFilter.TODO -> model.checkItems.filter { it.state == CheckState.UNKNOWN }
            CheckFilter.DONE -> model.checkItems.filter { it.state != CheckState.UNKNOWN }
            CheckFilter.ALL -> model.checkItems
        }
    }

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(start = Dimens.gutter, end = Dimens.gutter, top = 6.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item { CheckHeader(model) }

        item {
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CheckFilter.entries.forEach { f ->
                    FilterChip(
                        label = f.label,
                        count = when (f) {
                            CheckFilter.TODO -> model.tally.unknown
                            CheckFilter.DONE -> model.tally.pass + model.tally.fail
                            CheckFilter.ALL -> model.totalChecks
                        },
                        selected = filter == f,
                        onClick = { filter = f },
                    )
                }
            }
        }

        if (shown.isEmpty()) {
            item {
                Spacer(Modifier.height(14.dp))
                ShikeCard(tint = ShikeTheme.palette.sheet) {
                    Text(
                        text = if (filter == CheckFilter.TODO) "都核对完了。剩下的时间里这类清单会一直是空的。" else "这里还没有记录。",
                        style = MaterialTheme.typography.bodyMedium,
                        color = ShikeTheme.palette.inkSoft,
                    )
                }
            }
        }

        items(shown, key = { it.id }) { item ->
            CheckRow(item = item, onResolve = onResolve)
        }
    }
}

private enum class CheckFilter(val label: String) {
    TODO("待确认"),
    DONE("已处理"),
    ALL("全部"),
}

@Composable
private fun CheckHeader(model: ShikeUiModel) {
    val p = ShikeTheme.palette
    ShikeCard(tint = p.sheet, border = p.line) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            ProgressRing(
                progress = model.checkProgress,
                center = "${model.resolved}",
                caption = "已核对",
                tint = p.moss,
            )
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    text = if (model.tally.unknown == 0) "这一节没有留尾巴" else "${model.tally.unknown} 条等你确认",
                    style = MaterialTheme.typography.titleSmall,
                    color = p.ink,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "需要确认的三类：没听清的段、可能缺的页、位置待确认。前两类来自识别，第三类来自改版迁移。",
                    style = MaterialTheme.typography.bodySmall,
                    color = p.inkSoft,
                )
            }
        }
        Spacer(Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            TallyDot(color = p.moss, label = "无误 ${model.tally.pass}")
            TallyDot(color = p.ochre, label = "改过 ${model.tally.fail}")
            TallyDot(color = p.inkFaint, label = "未核对 ${model.tally.unknown}")
        }
    }
}

@Composable
private fun TallyDot(color: androidx.compose.ui.graphics.Color, label: String) {
    val p = ShikeTheme.palette
    Row(verticalAlignment = Alignment.CenterVertically) {
        Dot(color = color, size = 6.dp)
        Spacer(Modifier.width(5.dp))
        Text(label, style = MaterialTheme.typography.labelSmall, color = p.inkSoft)
    }
}

@Composable
private fun ProgressRing(progress: Float, center: String, caption: String, tint: androidx.compose.ui.graphics.Color) {
    val p = ShikeTheme.palette
    Box(contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(66.dp)) {
            val stroke = 5.dp.toPx()
            val inset = stroke / 2
            val arcSize = Size(size.width - stroke, size.height - stroke)
            drawArc(
                color = p.line.copy(alpha = 0.55f),
                startAngle = -90f,
                sweepAngle = 360f,
                useCenter = false,
                topLeft = androidx.compose.ui.geometry.Offset(inset, inset),
                size = arcSize,
                style = Stroke(width = stroke),
            )
            if (progress > 0f) {
                drawArc(
                    color = tint,
                    startAngle = -90f,
                    sweepAngle = 360f * progress.coerceIn(0f, 1f),
                    useCenter = false,
                    topLeft = androidx.compose.ui.geometry.Offset(inset, inset),
                    size = arcSize,
                    style = Stroke(width = stroke, cap = androidx.compose.ui.graphics.StrokeCap.Round),
                )
            }
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                text = center,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                color = p.ink,
            )
            Text(text = caption, style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
        }
    }
}

@Composable
private fun FilterChip(label: String, count: Int, selected: Boolean, onClick: () -> Unit) {
    val p = ShikeTheme.palette
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(Dimens.radiusChip))
            .background(if (selected) p.ink else p.sheet)
            .border(Dimens.hairline, if (selected) p.ink else p.line, RoundedCornerShape(Dimens.radiusChip))
            .clickableNoRipple(onClick)
            .padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = if (selected) p.paper else p.inkSoft,
        )
        Spacer(Modifier.width(5.dp))
        Text(
            text = "$count",
            style = MaterialTheme.typography.labelSmall,
            color = if (selected) p.paper.copy(alpha = 0.7f) else p.inkFaint,
        )
    }
}

@Composable
private fun CheckRow(item: CheckItem, onResolve: (String, CheckState, String?) -> Unit) {
    val p = ShikeTheme.palette
    var editing by remember(item.id) { mutableStateOf(false) }
    var draft by remember(item.id) { mutableStateOf("") }

    val accent = when (item.state) {
        CheckState.PASS -> p.moss
        CheckState.FAIL -> p.ochre
        CheckState.UNKNOWN -> p.inkFaint
    }

    ShikeCard(tint = p.sheet, border = if (item.stale) p.ochre.copy(alpha = 0.5f) else p.line) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            StateChip(
                text = kindLabel(item.kind),
                fg = accent,
                bg = when (item.state) {
                    CheckState.PASS -> p.mossDim
                    CheckState.FAIL -> p.ochreDim
                    CheckState.UNKNOWN -> p.sheetTint
                },
            )
            if (item.stale) {
                Spacer(Modifier.width(6.dp))
                StateChip(text = "位置变了", fg = p.ochre, bg = p.ochreDim)
            }
            Spacer(Modifier.weight(1f))
            EvidenceCapsule(
                timeText = Fmt.mmss(item.tMs),
                page = item.page,
                stale = item.stale,
            )
        }

        Spacer(Modifier.height(9.dp))
        Text(
            text = item.title,
            style = MaterialTheme.typography.titleSmall,
            color = p.ink,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.height(4.dp))
        Text(
            text = item.detail,
            style = MaterialTheme.typography.bodySmall,
            color = p.inkSoft,
        )

        if (editing) {
            Spacer(Modifier.height(10.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(p.paper)
                    .border(1.dp, p.moss.copy(alpha = 0.45f), RoundedCornerShape(12.dp))
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                BasicTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    modifier = Modifier.weight(1f),
                    textStyle = MaterialTheme.typography.bodyMedium.copy(color = p.ink),
                    cursorBrush = SolidColor(p.moss),
                    decorationBox = { inner ->
                        Box {
                            if (draft.isEmpty()) {
                                Text(
                                    "改成什么？一句话就够",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = p.inkFaint,
                                )
                            }
                            inner()
                        }
                    },
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = "保存",
                    style = MaterialTheme.typography.labelLarge,
                    color = if (draft.isBlank()) p.inkFaint else p.moss,
                    modifier = Modifier
                        .clip(RoundedCornerShape(Dimens.radiusChip))
                        .clickableNoRipple {
                            if (draft.isNotBlank()) {
                                onResolve(item.id, CheckState.PASS, draft)
                                editing = false
                                draft = ""
                            }
                        }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                )
            }
        }

        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ResolveButton(
                text = "改一下",
                fg = p.ink,
                bg = p.sheetTint,
                modifier = Modifier.weight(1f),
                onClick = { editing = !editing },
            )
            ResolveButton(
                text = "跳过",
                fg = p.inkSoft,
                bg = p.sheetTint,
                modifier = Modifier.weight(1f),
                onClick = { onResolve(item.id, CheckState.UNKNOWN, null) },
            )
            ResolveButton(
                text = "无误",
                fg = p.paper,
                bg = p.moss,
                modifier = Modifier.weight(1f),
                onClick = { onResolve(item.id, CheckState.PASS, null) },
            )
        }
    }
}

@Composable
private fun ResolveButton(text: String, fg: androidx.compose.ui.graphics.Color, bg: androidx.compose.ui.graphics.Color, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(11.dp))
            .background(bg)
            .clickableNoRipple(onClick)
            .padding(vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, style = MaterialTheme.typography.labelLarge, color = fg, maxLines = 1)
    }
}

private fun kindLabel(kind: String): String = when (kind) {
    "low_conf" -> "没听清"
    "missing_page" -> "可能缺页"
    "unconfirmed" -> "位置待确认"
    "silent" -> "静音段"
    else -> "待查"
}
