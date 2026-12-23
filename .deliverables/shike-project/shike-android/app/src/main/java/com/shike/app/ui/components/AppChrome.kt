package com.shike.app.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.shike.app.ui.icons.Glyph
import com.shike.app.ui.icons.ShikeGlyph
import com.shike.app.ui.theme.Dimens
import com.shike.app.ui.theme.ShikeTheme

/** 五个主屏。顺序就是底栏顺序，也是「课前—课中—课后」的自然顺序。 */
enum class Tab(val label: String, val glyph: Glyph) {
    Today("今天", Glyph.Today),
    Timeline("时间轴", Glyph.Timeline),
    Check("待确认", Glyph.Check),
    Review("复习", Glyph.Review),
    Device("我的", Glyph.Device),
}

/**
 * 顶栏。
 *
 * 手机上不放返回键与标题居中那种通用壳子：这个 App 的五个屏是平级的（底栏切换），
 * 没有层级可返回。顶栏只承担一件事——告诉你**现在在哪个现场、时基可不可信**。
 * 时基那一颗小圆点是刻意留在这里的：计划书 O1「不假绿灯」，
 * 用户随时能看见此刻的时间戳是声学对上的、网络校正的、还是纯机器时间。
 */
@Composable
fun ShikeTopBar(
    courseTitle: String,
    subtitle: String,
    tierLabel: String,
    tierColor: Color,
    tierHint: String,
    onTierClick: () -> Unit,
) {
    val palette = ShikeTheme.palette
    Column(
        Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = Dimens.gutter)
            .padding(top = 6.dp, bottom = 10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(
                    text = courseTitle,
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = palette.ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.labelMedium,
                    color = palette.inkFaint,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.width(10.dp))
            // 时基状态：点它进设备页看三档说明
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(Dimens.radiusChip))
                    .background(palette.sheet)
                    .border(Dimens.hairline, palette.line, RoundedCornerShape(Dimens.radiusChip))
                    .clickable(onClick = onTierClick)
                    .padding(horizontal = 9.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Dot(tierColor, 6.dp)
                Spacer(Modifier.width(5.dp))
                Text(
                    text = tierLabel,
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.inkSoft,
                    maxLines = 1,
                )
            }
        }
        if (tierHint.isNotEmpty()) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = tierHint,
                style = MaterialTheme.typography.labelSmall,
                color = palette.inkFaint,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/**
 * 参考图的通栏底栏：五个等宽入口，白色卡片底、顶部细线，选中项用蓝色短线标记。
 * 这套结构把底栏当作页面的一部分，内容区只需为它预留底部空间。
 */
@Composable
fun CapsuleNavBar(
    current: Tab,
    onSelect: (Tab) -> Unit,
    badges: Map<Tab, Int>,
    modifier: Modifier = Modifier,
) {
    val palette = ShikeTheme.palette
    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(palette.sheet)
            .border(Dimens.hairline, palette.line)
            .padding(horizontal = 4.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        for (tab in Tab.entries) {
            NavItem(
                tab = tab,
                selected = tab == current,
                badge = badges[tab] ?: 0,
                modifier = Modifier.weight(1f),
                onClick = { onSelect(tab) },
            )
        }
    }
}

@Composable
private fun NavItem(
    tab: Tab,
    selected: Boolean,
    badge: Int,
    modifier: Modifier,
    onClick: () -> Unit,
) {
    val palette = ShikeTheme.palette
    val tint by animateColorAsState(
        targetValue = if (selected) palette.blue else palette.inkFaint,
        label = "navTint",
    )
    val padV by animateDpAsState(targetValue = if (selected) 3.dp else 4.dp, label = "navPad")

    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .padding(vertical = padV),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box {
            ShikeGlyph(glyph = tab.glyph, tint = tint, dim = 21.dp)
            if (badge > 0) {
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .size(13.dp)
                        .clip(CircleShape)
                        .background(palette.ochre),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = if (badge > 9) "9+" else badge.toString(),
                        style = MaterialTheme.typography.labelSmall,
                        color = palette.sheet,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
        Spacer(Modifier.height(3.dp))
        Text(
            text = tab.label,
            style = MaterialTheme.typography.labelSmall,
            color = tint,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            maxLines = 1,
        )
        Spacer(Modifier.height(3.dp))
        Box(
            Modifier
                .width(if (selected) 24.dp else 0.dp)
                .height(2.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(if (selected) palette.blue else Color.Transparent),
        )
    }
}
