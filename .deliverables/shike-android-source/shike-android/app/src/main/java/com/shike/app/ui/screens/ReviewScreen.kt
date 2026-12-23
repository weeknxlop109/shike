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
import com.shike.core.Card
import com.shike.core.Config

/**
 * 复习 —— 五盒 + 三态。
 *
 * 盒号不是装饰：1/2/4/7/15 天，答对进下一盒、答错退回第一盒。
 * 三态里最要紧的是「待查证」——课上没听清、还没查到答案的，不进复习循环，
 * 否则会拿一个错的答案反复背，越背越牢。
 */
@Composable
fun ReviewScreen(
    model: ShikeUiModel,
    onGrade: (String, Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val p = ShikeTheme.palette
    val due = model.dueCards

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(start = Dimens.gutter, end = Dimens.gutter, top = 6.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item {
            ShikeCard(tint = p.sheet, border = p.line) {
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(
                        text = "${due.size}",
                        style = MaterialTheme.typography.headlineMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = p.moss,
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = "张到期",
                        style = MaterialTheme.typography.bodyMedium,
                        color = p.inkSoft,
                        modifier = Modifier.padding(bottom = 4.dp),
                    )
                    Spacer(Modifier.weight(1f))
                    Text(
                        text = "共 ${model.cards.size} 张",
                        style = MaterialTheme.typography.labelSmall,
                        color = p.inkFaint,
                        modifier = Modifier.padding(bottom = 4.dp),
                    )
                }
                Spacer(Modifier.height(12.dp))
                BoxDistribution(model.cards)
                Spacer(Modifier.height(10.dp))
                Text(
                    text = "间隔 ${Config.LEITNER_DAYS.values.joinToString("/")} 天 · 答错退回第一盒",
                    style = MaterialTheme.typography.labelSmall,
                    color = p.inkFaint,
                )
            }
        }

        item {
            Spacer(Modifier.height(6.dp))
            // 标题跟着到期数量走：0 张到期时还写"先过这三张"，会让人以为界面漏了东西
            SectionTitle(
                text = when {
                    due.isEmpty() -> "今天到期"
                    due.size == 1 -> "先过这一张"
                    else -> "先过这 ${due.size} 张"
                },
                trailing = if (due.isEmpty()) null else "答完自动进下一盒",
            )
        }

        if (due.isEmpty()) {
            item {
                ShikeCard(tint = p.sheet) {
                    Text(
                        "今天没有到期的卡。新卡会在下一次课后进来。",
                        style = MaterialTheme.typography.bodyMedium,
                        color = p.inkSoft,
                    )
                }
            }
        }

        items(due, key = { it.id }) { card ->
            ReviewCard(card = card, nowMs = model.nowMs, onGrade = onGrade)
        }

        item {
            Spacer(Modifier.height(10.dp))
            SectionTitle(text = "其他卡")
        }
        items(model.cards.filter { c -> due.none { it.id == c.id } }, key = { "rest-${it.id}" }) { card ->
            ShikeCard(tint = p.sheet, contentPadding = PaddingValues(horizontal = 14.dp, vertical = 11.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = "盒 ${card.box}",
                        style = MaterialTheme.typography.labelSmall,
                        color = p.inkFaint,
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = card.q,
                        style = MaterialTheme.typography.bodySmall,
                        color = p.inkSoft,
                        maxLines = 1,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = Fmt.untilText(card.dueMs, model.nowMs),
                        style = MaterialTheme.typography.labelSmall,
                        color = p.inkFaint,
                    )
                }
            }
        }
    }
}

@Composable
private fun BoxDistribution(cards: List<Card>) {
    val p = ShikeTheme.palette
    val counts = (1..Config.LEITNER_MAX_BOX).map { box -> cards.count { it.box == box } }
    val max = counts.maxOrNull()?.coerceAtLeast(1) ?: 1
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        counts.forEachIndexed { i, c ->
            Column(
                modifier = Modifier.weight(1f),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    text = "$c",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (c > 0) p.moss else p.inkFaint,
                )
                Spacer(Modifier.height(3.dp))
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height((6 + 26 * (c.toFloat() / max)).dp)
                        .clip(RoundedCornerShape(3.dp))
                        .background(if (c > 0) p.moss.copy(alpha = 0.75f) else p.line.copy(alpha = 0.5f)),
                )
                Spacer(Modifier.height(3.dp))
                Text(
                    text = "${i + 1}",
                    style = MaterialTheme.typography.labelSmall,
                    color = p.inkFaint,
                )
            }
        }
    }
}

@Composable
private fun ReviewCard(card: Card, nowMs: Long, onGrade: (String, Boolean) -> Unit) {
    val p = ShikeTheme.palette
    var flipped by remember(card.id) { mutableStateOf(false) }

    val stateColor = when (card.state) {
        STATE_UNDERSTOOD -> p.moss
        STATE_VERIFYING -> p.ochre
        else -> p.inkFaint
    }
    val stateBg = when (card.state) {
        STATE_UNDERSTOOD -> p.mossDim
        STATE_VERIFYING -> p.ochreDim
        else -> p.sheetTint
    }

    ShikeCard(
        tint = p.sheet,
        border = if (card.state == STATE_VERIFYING) p.ochre.copy(alpha = 0.5f) else p.line,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            StateChip(text = "盒 ${card.box}", fg = p.inkSoft, bg = p.sheetTint)
            Spacer(Modifier.width(6.dp))
            StateChip(text = stateLabel(card.state), fg = stateColor, bg = stateBg)
            Spacer(Modifier.weight(1f))
            Text(
                text = Fmt.untilText(card.dueMs, nowMs),
                style = MaterialTheme.typography.labelSmall,
                color = p.inkFaint,
            )
        }

        Spacer(Modifier.height(12.dp))
        Text(
            text = card.q,
            style = MaterialTheme.typography.titleSmall,
            color = p.ink,
        )

        if (flipped) {
            Spacer(Modifier.height(10.dp))
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(p.paper)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
            ) {
                Text(
                    text = card.a.ifBlank { "这道题还没有答案——先去把讲义那一页找出来。" },
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (card.a.isBlank()) p.ochre else p.ink,
                )
            }
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GradeButton(
                    text = "想不起来",
                    fg = p.inkSoft,
                    bg = p.sheetTint,
                    modifier = Modifier.weight(1f),
                    onClick = { onGrade(card.id, false) },
                )
                GradeButton(
                    text = "想起来了",
                    fg = p.paper,
                    bg = p.moss,
                    modifier = Modifier.weight(1f),
                    onClick = { onGrade(card.id, true) },
                )
            }
        } else {
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (card.state == STATE_VERIFYING) {
                    EvidenceCapsule(timeText = "待查证", page = null, stale = true)
                    Spacer(Modifier.width(8.dp))
                }
                Text(
                    text = "翻面看答案",
                    style = MaterialTheme.typography.labelLarge,
                    color = p.moss,
                    modifier = Modifier
                        .clip(RoundedCornerShape(Dimens.radiusChip))
                        .clickableNoRipple { flipped = true }
                        .padding(horizontal = 10.dp, vertical = 5.dp),
                )
            }
        }
    }
}

@Composable
private fun GradeButton(text: String, fg: Color, bg: Color, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(11.dp))
            .background(bg)
            .clickableNoRipple(onClick)
            .padding(vertical = 9.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, style = MaterialTheme.typography.labelLarge, color = fg, maxLines = 1)
    }
}

private const val STATE_UNDERSTOOD = "understood"
private const val STATE_VERIFYING = "verifying"

private fun stateLabel(state: String): String = when (state) {
    STATE_UNDERSTOOD -> "已懂"
    STATE_VERIFYING -> "待查证"
    else -> "未解"
}
