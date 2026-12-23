package com.shike.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.shike.app.ui.Fmt
import com.shike.app.ui.ShikeUiModel
import com.shike.app.ui.components.Dot
import com.shike.app.ui.components.EvidenceCapsule
import com.shike.app.ui.components.Hairline
import com.shike.app.ui.components.SectionTitle
import com.shike.app.ui.components.ShikeCard
import com.shike.app.ui.components.StatTile
import com.shike.app.ui.components.clickableNoRipple
import com.shike.app.ui.icons.Glyph
import com.shike.app.ui.icons.ShikeGlyph
import com.shike.app.ui.theme.Dimens
import com.shike.app.ui.theme.ShikeTheme

/**
 * 今天 —— 打开就知道下一步做什么。
 *
 * 这一屏是计划书里「对话式」主张的落点：上面是接力卡（A：我此刻在哪 + 三个下一步），
 * 下面是两个动作按钮和两件待办（B：先动手，再展开细节）。
 * 刻意不做仪表盘式的一堆数字——待确认 4 条不是「指标」，是「接下来要处理的四件事」。
 */
@Composable
fun TodayScreen(
    model: ShikeUiModel,
    onCapture: () -> Unit,
    onSpeak: (String) -> Unit,
    onAddTodo: (String) -> Unit,
    onToggleTodo: (String) -> Unit,
    onOpenCheck: () -> Unit,
    onOpenReview: () -> Unit,
    onOpenTimeline: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val p = ShikeTheme.palette
    var composeMode by remember { mutableStateOf<ComposeMode?>(null) }
    var draft by remember { mutableStateOf("") }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = Dimens.gutter),
    ) {
        Spacer(Modifier.height(6.dp))

        NowCard(
            minutesAgo = ((model.nowMs - (model.scene.startedAt + model.scene.durationMs)) / 60_000L),
            page = model.projection.page,
            seg = model.projection.seg,
            tMs = model.projection.tMs,
            total = model.scene.durationMs,
            weak = model.weakAnchors,
        )

        Spacer(Modifier.height(20.dp))
        SectionTitle(
            text = "现在接着做",
            trailing = if (model.handoff.isEmpty()) null else "${model.handoff.size} 步",
        )
        Spacer(Modifier.height(10.dp))
        HandoffBlock(model = model, onOpenCheck = onOpenCheck, onOpenReview = onOpenReview, onOpenTimeline = onOpenTimeline)

        Spacer(Modifier.height(22.dp))
        SectionTitle(text = "一句话现场")
        Spacer(Modifier.height(10.dp))

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            ActionPill(
                glyph = Glyph.Camera,
                label = "拍一页",
                hint = "记下此刻",
                emphasized = true,
                onClick = onCapture,
                modifier = Modifier.weight(1f),
            )
            ActionPill(
                glyph = Glyph.Mic,
                label = "说一句",
                hint = if (model.projection.intent.isBlank()) "还没说" else "已记",
                onClick = { composeMode = ComposeMode.SPEAK },
                modifier = Modifier.weight(1f),
            )
            ActionPill(
                glyph = Glyph.Note,
                label = "记一条",
                hint = "课后做",
                onClick = { composeMode = ComposeMode.TODO },
                modifier = Modifier.weight(1f),
            )
        }

        if (composeMode != null) {
            Spacer(Modifier.height(10.dp))
            ComposeRow(
                mode = composeMode!!,
                draft = draft,
                onDraft = { draft = it },
                onConfirm = {
                    val text = draft.trim()
                    if (composeMode == ComposeMode.SPEAK) onSpeak(text) else onAddTodo(text)
                    draft = ""
                    composeMode = null
                },
                onCancel = { composeMode = null; draft = "" },
            )
        }

        if (model.projection.intent.isNotBlank()) {
            Spacer(Modifier.height(10.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(Dimens.radiusCard))
                    .background(p.mossDim.copy(alpha = 0.55f))
                    .padding(horizontal = 14.dp, vertical = 11.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ShikeGlyph(Glyph.Mic, tint = p.moss, dim = 14.dp)
                Spacer(Modifier.width(8.dp))
                Text(
                    text = model.projection.intent,
                    style = androidx.compose.material3.MaterialTheme.typography.bodyMedium,
                    color = p.ink,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        Spacer(Modifier.height(22.dp))
        SectionTitle(text = "今天的两件事", trailing = null)
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            StatTile(
                value = "${model.checkItems.count { it.state.name == "UNKNOWN" }}",
                label = "待确认",
                tint = p.ochre,
                onClick = onOpenCheck,
                modifier = Modifier.weight(1f),
            )
            StatTile(
                value = "${model.dueCards.size}",
                label = "复习到期",
                tint = p.moss,
                onClick = onOpenReview,
                modifier = Modifier.weight(1f),
            )
        }

        if (model.projection.openTodos.isNotEmpty()) {
            Spacer(Modifier.height(22.dp))
            SectionTitle(text = "未完成动作", trailing = "${model.projection.openTodos.size} 条")
            Spacer(Modifier.height(10.dp))
            ShikeCard(contentPadding = androidx.compose.foundation.layout.PaddingValues(4.dp)) {
                model.projection.openTodos.forEachIndexed { i, todo ->
                    TodoRow(
                        text = todo.text,
                        done = todo.done,
                        onToggle = { onToggleTodo(todo.id) },
                    )
                    if (i != model.projection.openTodos.lastIndex) {
                        Hairline(Modifier.padding(horizontal = 12.dp))
                    }
                }
            }
        }

        Spacer(Modifier.height(22.dp))
        FootNote(model)
        Spacer(Modifier.height(112.dp))
    }
}

private enum class ComposeMode { SPEAK, TODO }

@Composable
private fun NowCard(minutesAgo: Long, page: Int, seg: Int, tMs: Long, total: Long, weak: Int) {
    val p = ShikeTheme.palette
    ShikeCard(tint = p.sheet, border = p.line) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Dot(color = p.ochre, size = 7.dp)
            Spacer(Modifier.width(7.dp))
            Text(
                text = if (minutesAgo <= 0) "课堂进行中" else "课已结束 $minutesAgo 分钟",
                style = androidx.compose.material3.MaterialTheme.typography.labelSmall,
                color = p.inkSoft,
            )
            Spacer(Modifier.weight(1f))
            Text(
                text = "${Fmt.mmss(tMs)} / ${Fmt.mmss(total)}",
                style = androidx.compose.material3.MaterialTheme.typography.labelSmall,
                color = p.inkFaint,
            )
        }

        Spacer(Modifier.height(10.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                text = "p.$page",
                style = androidx.compose.material3.MaterialTheme.typography.headlineMedium,
                color = p.ink,
            )
            Spacer(Modifier.width(10.dp))
            Column(Modifier.padding(bottom = 3.dp)) {
                Text(
                    text = "第 $seg 段 · 已钉 $weak 个弱锚点",
                    style = androidx.compose.material3.MaterialTheme.typography.bodyMedium,
                    color = p.inkSoft,
                )
            }
        }

        Spacer(Modifier.height(12.dp))
        ProgressRail(ratio = if (total <= 0) 0f else (tMs.toFloat() / total).coerceIn(0f, 1f))
    }
}

@Composable
private fun ProgressRail(ratio: Float) {
    val p = ShikeTheme.palette
    Box(
        Modifier
            .fillMaxWidth()
            .height(3.dp)
            .clip(RoundedCornerShape(999.dp))
            .background(p.line.copy(alpha = 0.5f)),
    ) {
        Box(
            Modifier
                .fillMaxWidth(ratio)
                .height(3.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(p.moss),
        )
    }
}

@Composable
private fun HandoffBlock(
    model: ShikeUiModel,
    onOpenCheck: () -> Unit,
    onOpenReview: () -> Unit,
    onOpenTimeline: () -> Unit,
) {
    val p = ShikeTheme.palette
    if (model.handoff.isEmpty()) {
        ShikeCard(tint = p.sheet) {
            Text(
                "这一节没有留下未收口的线索。",
                style = androidx.compose.material3.MaterialTheme.typography.bodyMedium,
                color = p.inkSoft,
            )
        }
        return
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        model.handoff.forEach { action ->
            val accent = when (action.kind) {
                "check" -> p.ochre
                "review" -> p.moss
                else -> p.inkFaint
            }
            ShikeCard(tint = p.sheet, border = p.line) {
                Row(verticalAlignment = Alignment.Top) {
                    Box(
                        Modifier
                            .size(20.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(accent.copy(alpha = 0.14f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = "${action.index}",
                            style = androidx.compose.material3.MaterialTheme.typography.labelSmall,
                            color = accent,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                    Spacer(Modifier.width(11.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = action.title,
                            style = androidx.compose.material3.MaterialTheme.typography.titleSmall,
                            color = p.ink,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(3.dp))
                        Text(
                            text = action.reason,
                            style = androidx.compose.material3.MaterialTheme.typography.bodySmall,
                            color = p.inkSoft,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    val target = when (action.kind) {
                        "check" -> onOpenCheck
                        "review" -> onOpenReview
                        else -> onOpenTimeline
                    }
                    ShikeGlyph(
                        Glyph.ArrowRight,
                        tint = p.inkFaint,
                        dim = 16.dp,
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .padding(4.dp)
                            .clickableNoRipple(target),
                    )
                }
            }
        }
    }
}

@Composable
private fun TodoRow(text: String, done: Boolean, onToggle: () -> Unit) {
    val p = ShikeTheme.palette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Dimens.radiusCard))
            .clickableNoRipple(onToggle)
            .padding(horizontal = 12.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(16.dp)
                .clip(RoundedCornerShape(5.dp))
                .background(if (done) p.moss else p.paper)
                .border(1.dp, if (done) p.moss else p.line, RoundedCornerShape(5.dp)),
            contentAlignment = Alignment.Center,
        ) {
            if (done) {
                Text(
                    "✓",
                    style = androidx.compose.material3.MaterialTheme.typography.labelSmall,
                    color = p.paper,
                )
            }
        }
        Spacer(Modifier.width(11.dp))
        Text(
            text = text,
            style = androidx.compose.material3.MaterialTheme.typography.bodyMedium,
            color = if (done) p.inkFaint else p.ink,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun ActionPill(
    glyph: Glyph,
    label: String,
    hint: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    emphasized: Boolean = false,
) {
    val p = ShikeTheme.palette
    val bg = if (emphasized) p.moss else p.sheet
    val fg = if (emphasized) p.paper else p.ink
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(18.dp))
            .background(bg)
            .border(1.dp, if (emphasized) p.moss else p.line, RoundedCornerShape(18.dp))
            .clickableNoRipple(onClick)
            .padding(vertical = 13.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        ShikeGlyph(glyph, tint = fg, dim = 18.dp)
        Spacer(Modifier.height(6.dp))
        Text(
            text = label,
            style = androidx.compose.material3.MaterialTheme.typography.labelLarge,
            color = fg,
        )
        Text(
            text = hint,
            style = androidx.compose.material3.MaterialTheme.typography.labelSmall,
            color = if (emphasized) fg.copy(alpha = 0.72f) else p.inkFaint,
        )
    }
}

@Composable
private fun ComposeRow(
    mode: ComposeMode,
    draft: String,
    onDraft: (String) -> Unit,
    onConfirm: () -> Unit,
    onCancel: () -> Unit,
) {
    val p = ShikeTheme.palette
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(p.sheet)
            .border(1.dp, p.moss.copy(alpha = 0.45f), RoundedCornerShape(16.dp))
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BasicTextField(
            value = draft,
            onValueChange = onDraft,
            modifier = Modifier.weight(1f),
            textStyle = androidx.compose.material3.MaterialTheme.typography.bodyMedium.copy(color = p.ink),
            cursorBrush = androidx.compose.ui.graphics.SolidColor(p.moss),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { onConfirm() }),
            decorationBox = { inner ->
                Box {
                    if (draft.isEmpty()) {
                        Text(
                            text = if (mode == ComposeMode.SPEAK) "比如：这里的 ξ 为什么存在？" else "比如：把例 3 的第二问抄下来",
                            style = androidx.compose.material3.MaterialTheme.typography.bodyMedium,
                            color = p.inkFaint,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    inner()
                }
            },
        )
        Spacer(Modifier.width(8.dp))
        Text(
            text = "记下",
            style = androidx.compose.material3.MaterialTheme.typography.labelLarge,
            color = if (draft.isBlank()) p.inkFaint else p.moss,
            modifier = Modifier
                .clip(RoundedCornerShape(999.dp))
                .clickableNoRipple { if (draft.isNotBlank()) onConfirm() else onCancel() }
                .padding(horizontal = 8.dp, vertical = 4.dp),
        )
    }
}

@Composable
private fun FootNote(model: ShikeUiModel) {
    val p = ShikeTheme.palette
    Row(verticalAlignment = Alignment.CenterVertically) {
        ShikeGlyph(Glyph.Sync, tint = p.inkFaint, dim = 12.dp)
        Spacer(Modifier.width(5.dp))
        Text(
            text = "本机离线可用 · 现场 ${model.anchorCount} 锚点 · 待上传 ${model.pendingOps} 条",
            style = androidx.compose.material3.MaterialTheme.typography.labelSmall,
            color = p.inkFaint,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
