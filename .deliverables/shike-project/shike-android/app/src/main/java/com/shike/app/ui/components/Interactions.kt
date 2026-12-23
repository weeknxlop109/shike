package com.shike.app.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.ui.composed
import androidx.compose.ui.draw.alpha

/**
 * 点按反馈：压到 0.92 的透明度再弹回来，不带水波纹。
 *
 * Material 的涟漪在「纸」这种材质上很假——纸被按下去是暗一点，不是泛开一圈光。
 * 整个应用只用这一种按压反馈，按钮与卡片的手感才是一致的。
 */
fun Modifier.clickableNoRipple(onClick: () -> Unit): Modifier = composed {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val alpha by animateFloatAsState(if (pressed) 0.92f else 1f, label = "press")
    this
        .alpha(alpha)
        .clickable(interactionSource = source, indication = null, onClick = onClick)
}

/** 只在有 onClick 时才可点，省得每个调用点都写一次判空。 */
fun Modifier.clickableIf(enabled: Boolean, onClick: () -> Unit): Modifier =
    if (enabled) clickableNoRipple(onClick) else this
