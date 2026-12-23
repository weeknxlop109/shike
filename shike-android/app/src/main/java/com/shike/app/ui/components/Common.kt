package com.shike.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.shike.app.ui.theme.Dimens
import com.shike.app.ui.theme.ShikeTheme

/**
 * 界面的基础零件。
 *
 * 统一的圆角、边框、留白都从这里出：手机屏幕上如果每张卡自己定圆角，
 * 上下滑动的过程中边缘会出现 1~2 px 的跳变，看着像渲染错误。
 */

/** 纸片卡片。可点的时候会有一层很轻的按压底色，不用阴影——纸不该有投影。 */
@Composable
fun ShikeCard(
    modifier: Modifier = Modifier,
    tint: Color? = null,
    border: Color? = null,
    onClick: (() -> Unit)? = null,
    contentPadding: androidx.compose.foundation.layout.PaddingValues = androidx.compose.foundation.layout.PaddingValues(16.dp),
    content: @Composable ColumnScope.() -> Unit,
) {
    val palette = ShikeTheme.palette
    val shape = RoundedCornerShape(Dimens.radiusCard)
    val base = tint ?: palette.sheet
    var box = Modifier
        .fillMaxWidth()
        .clip(shape)
        .background(base)
        .border(Dimens.hairline, border ?: palette.line, shape)
    if (onClick != null) box = box.clickable(onClick = onClick)
    Box(box) {
        Column(Modifier.padding(contentPadding), content = content)
    }
}

/** 小节标题：左侧一条 3dp 的墨线，让眼睛在长列表里能找到分段。 */
@Composable
fun SectionTitle(
    text: String,
    modifier: Modifier = Modifier,
    trailing: String? = null,
) {
    val palette = ShikeTheme.palette
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(width = 3.dp, height = 14.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(palette.moss),
        )
        Spacer(Modifier.width(8.dp))
        Text(
            text = text,
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold,
            color = palette.ink,
        )
        if (trailing != null) {
            Spacer(Modifier.weight(1f))
            Text(
                text = trailing,
                style = MaterialTheme.typography.labelSmall,
                color = palette.inkFaint,
                maxLines = 1,
            )
        }
    }
}

/**
 * 证据胶囊：「▶ 3:24 · p.12」。
 *
 * 这是整个界面里最重要的小零件——计划书的 T5「每条 AI 结论挂可点开的原始位置」，
 * 在界面上就长这样。它必须窄到能和一行笔记同行显示，所以字压到 10.5 sp 且不换行。
 */
@Composable
fun EvidenceCapsule(
    timeText: String,
    page: Int?,
    modifier: Modifier = Modifier,
    stale: Boolean = false,
    onClick: (() -> Unit)? = null,
) {
    val palette = ShikeTheme.palette
    val bg = if (stale) palette.sheetTint else palette.mossDim
    val fg = if (stale) palette.inkFaint else palette.moss
    var box = Modifier
        .clip(RoundedCornerShape(Dimens.radiusChip))
        .background(bg)
    if (onClick != null) box = box.clickable(onClick = onClick)
    Row(
        modifier = box.padding(horizontal = 7.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("▶", style = MaterialTheme.typography.labelSmall, color = fg)
        Spacer(Modifier.width(3.dp))
        Text(
            text = timeText,
            style = MaterialTheme.typography.labelSmall,
            color = fg,
            maxLines = 1,
        )
        if (page != null) {
            Text(" · p.$page", style = MaterialTheme.typography.labelSmall, color = fg, maxLines = 1)
        }
    }
}

/** 小标签：同步档位、三态、待裁决等。颜色由调用方按语义给，避免这里猜错语义。 */
@Composable
fun StateChip(
    text: String,
    fg: Color,
    bg: Color,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier
            .clip(RoundedCornerShape(Dimens.radiusChip))
            .background(bg)
            .padding(horizontal = 8.dp, vertical = 3.dp),
    ) {
        Text(text, style = MaterialTheme.typography.labelSmall, color = fg, maxLines = 1)
    }
}

/** 小圆点：时基可信度、设备在线状态共用。 */
@Composable
fun Dot(color: Color, size: androidx.compose.ui.unit.Dp = 7.dp, modifier: Modifier = Modifier) {
    Box(
        modifier
            .size(size)
            .clip(CircleShape)
            .background(color),
    )
}

/** 细分隔线。比 Divider 细，因为在纸色底上 1dp 已经显得很硬。 */
@Composable
fun Hairline(modifier: Modifier = Modifier, color: Color? = null) {
    val palette = ShikeTheme.palette
    Box(
        modifier
            .fillMaxWidth()
            .height(Dimens.hairline)
            .background(color ?: palette.line),
    )
}

/** 数字 + 说明的三格统计（待确认清单顶部的「已核对 / 未核对 / 不通过」）。 */
@Composable
fun StatTile(
    value: String,
    label: String,
    tint: Color,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
) {
    val palette = ShikeTheme.palette
    var box = modifier
    if (onClick != null) box = box.clickableNoRipple(onClick)
    Column(
        modifier = box,
        horizontalAlignment = Alignment.Start,
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(
            text = value,
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.SemiBold,
            color = tint,
            maxLines = 1,
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = palette.inkFaint,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** 一行「说明 + 右侧值」，用在设备卡与预算报告里。 */
@Composable
fun KeyValueRow(
    key: String,
    value: String,
    modifier: Modifier = Modifier,
    valueColor: Color? = null,
) {
    val palette = ShikeTheme.palette
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(key, style = MaterialTheme.typography.bodySmall, color = palette.inkSoft)
        Spacer(Modifier.weight(1f))
        Text(
            value,
            style = MaterialTheme.typography.bodySmall,
            color = valueColor ?: palette.ink,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
        )
    }
}
