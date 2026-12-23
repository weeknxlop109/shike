package com.shike.app.ui.icons

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * 图标全部用 Canvas 现画，不用 material-icons。
 *
 * 两个理由：一是这套图标是**这个产品自己的语义**（时间轴、双锚、五盒），
 * 通用图标库里没有对应的形状，硬凑会很别扭；二是图标库的扩展包有好几 MB，
 * 为一屏五个图标把 APK 撑大不划算。
 *
 * 所有图形都在 0..1 的归一化坐标里描述，所以任何尺寸下笔画比例都一致。
 */
enum class Glyph {
    Today, Timeline, Check, Review, Device, Camera, Mic, Note, Export, Sync, ArrowRight, Handoff,
}

@Composable
fun ShikeGlyph(
    glyph: Glyph,
    tint: Color,
    modifier: Modifier = Modifier,
    dim: Dp = 22.dp,
    strokeScale: Float = 1f,
) {
    Canvas(modifier = modifier.then(Modifier.size(dim))) {
        val unit = size.minDimension
        val w = 1.7f * strokeScale
        when (glyph) {
            Glyph.Today -> drawToday(tint, unit, w)
            Glyph.Timeline -> drawTimeline(tint, unit, w)
            Glyph.Check -> drawCheck(tint, unit, w)
            Glyph.Review -> drawReview(tint, unit, w)
            Glyph.Device -> drawDevice(tint, unit, w)
            Glyph.Camera -> drawCamera(tint, unit, w)
            Glyph.Mic -> drawMic(tint, unit, w)
            Glyph.Note -> drawNote(tint, unit, w)
            Glyph.Export -> drawExport(tint, unit, w)
            Glyph.Sync -> drawSync(tint, unit, w)
            Glyph.ArrowRight -> drawArrow(tint, unit, w)
            Glyph.Handoff -> drawHandoff(tint, unit, w)
        }
    }
}

/* —— 每个图标一个函数：纸页、时间轴、问号折角、五盒、手机 —— */

/** 今天：一页纸 + 右上角折角，像刚撕下来的便签。 */
private fun DrawScope.drawToday(c: Color, u: Float, w: Float) {
    val inset = u * 0.18f
    val side = u * 0.64f
    drawRoundRect(
        color = c,
        topLeft = Offset(inset, inset + u * 0.04f),
        size = Size(side, side),
        cornerRadius = CornerRadius(u * 0.10f),
        style = Stroke(width = w),
    )
    // 两条横线：日期与标题的暗示
    drawLine(c, Offset(u * 0.31f, u * 0.44f), Offset(u * 0.69f, u * 0.44f), w, StrokeCap.Round)
    drawLine(c, Offset(u * 0.31f, u * 0.60f), Offset(u * 0.55f, u * 0.60f), w, StrokeCap.Round)
}

/** 时间轴：一条竖线穿三个点，第三个点实心表示当前位置。 */
private fun DrawScope.drawTimeline(c: Color, u: Float, w: Float) {
    drawLine(c, Offset(u * 0.30f, u * 0.14f), Offset(u * 0.30f, u * 0.86f), w, StrokeCap.Round)
    drawCircle(c, u * 0.075f, Offset(u * 0.30f, u * 0.24f), style = Stroke(width = w))
    drawCircle(c, u * 0.075f, Offset(u * 0.30f, u * 0.50f), style = Stroke(width = w))
    drawCircle(c, u * 0.10f, Offset(u * 0.30f, u * 0.76f))
    drawLine(c, Offset(u * 0.46f, u * 0.24f), Offset(u * 0.82f, u * 0.24f), w, StrokeCap.Round)
    drawLine(c, Offset(u * 0.46f, u * 0.50f), Offset(u * 0.74f, u * 0.50f), w, StrokeCap.Round)
    drawLine(c, Offset(u * 0.46f, u * 0.76f), Offset(u * 0.80f, u * 0.76f), w, StrokeCap.Round)
}

/** 待确认：一个圈里一个「！」，但用竖笔 + 点画，避免字体依赖。 */
private fun DrawScope.drawCheck(c: Color, u: Float, w: Float) {
    drawCircle(c, u * 0.36f, Offset(u * 0.5f, u * 0.5f), style = Stroke(width = w))
    drawLine(c, Offset(u * 0.5f, u * 0.30f), Offset(u * 0.5f, u * 0.56f), w * 1.1f, StrokeCap.Round)
    drawCircle(c, u * 0.055f, Offset(u * 0.5f, u * 0.70f))
}

/** 复习：五个叠在一起的盒子，最上面一个开口。 */
private fun DrawScope.drawReview(c: Color, u: Float, w: Float) {
    val bw = u * 0.44f
    val bh = u * 0.20f
    val left = u * 0.28f
    for (i in 2 downTo 0) {
        val top = u * 0.26f + i * u * 0.17f
        drawRoundRect(
            color = c,
            topLeft = Offset(left, top),
            size = Size(bw, bh),
            cornerRadius = CornerRadius(u * 0.06f),
            style = Stroke(width = if (i == 0) w * 1.15f else w),
        )
    }
    drawCircle(c, u * 0.055f, Offset(u * 0.28f, u * 0.86f))
}

/** 设备：竖着的手机 + 底部小横线。 */
private fun DrawScope.drawDevice(c: Color, u: Float, w: Float) {
    drawRoundRect(
        color = c,
        topLeft = Offset(u * 0.30f, u * 0.10f),
        size = Size(u * 0.40f, u * 0.80f),
        cornerRadius = CornerRadius(u * 0.12f),
        style = Stroke(width = w),
    )
    drawLine(c, Offset(u * 0.43f, u * 0.80f), Offset(u * 0.57f, u * 0.80f), w, StrokeCap.Round)
}

/** 拍一页：取景框 + 中间圆。 */
private fun DrawScope.drawCamera(c: Color, u: Float, w: Float) {
    drawRoundRect(
        color = c,
        topLeft = Offset(u * 0.12f, u * 0.26f),
        size = Size(u * 0.76f, u * 0.58f),
        cornerRadius = CornerRadius(u * 0.12f),
        style = Stroke(width = w),
    )
    drawCircle(c, u * 0.16f, Offset(u * 0.50f, u * 0.55f), style = Stroke(width = w))
    drawLine(c, Offset(u * 0.38f, u * 0.18f), Offset(u * 0.62f, u * 0.18f), w, StrokeCap.Round)
}

/** 说一句：麦克风。 */
private fun DrawScope.drawMic(c: Color, u: Float, w: Float) {
    drawRoundRect(
        color = c,
        topLeft = Offset(u * 0.38f, u * 0.12f),
        size = Size(u * 0.24f, u * 0.46f),
        cornerRadius = CornerRadius(u * 0.12f),
        style = Stroke(width = w),
    )
    val arc = Path().apply {
        moveTo(u * 0.26f, u * 0.52f)
        cubicTo(u * 0.26f, u * 0.80f, u * 0.74f, u * 0.80f, u * 0.74f, u * 0.52f)
    }
    drawPath(arc, c, style = Stroke(width = w, cap = StrokeCap.Round))
    drawLine(c, Offset(u * 0.50f, u * 0.74f), Offset(u * 0.50f, u * 0.88f), w, StrokeCap.Round)
}

/** 记一条：纸 + 铅笔。 */
private fun DrawScope.drawNote(c: Color, u: Float, w: Float) {
    drawRoundRect(
        color = c,
        topLeft = Offset(u * 0.16f, u * 0.16f),
        size = Size(u * 0.56f, u * 0.68f),
        cornerRadius = CornerRadius(u * 0.10f),
        style = Stroke(width = w),
    )
    drawLine(c, Offset(u * 0.28f, u * 0.40f), Offset(u * 0.58f, u * 0.40f), w, StrokeCap.Round)
    drawLine(c, Offset(u * 0.28f, u * 0.56f), Offset(u * 0.50f, u * 0.56f), w, StrokeCap.Round)
    drawLine(c, Offset(u * 0.62f, u * 0.66f), Offset(u * 0.86f, u * 0.42f), w * 1.2f, StrokeCap.Round)
}

/** 导出：一个向外的箭头穿过一条底线（打包后发出去）。 */
private fun DrawScope.drawExport(c: Color, u: Float, w: Float) {
    drawLine(c, Offset(u * 0.50f, u * 0.68f), Offset(u * 0.50f, u * 0.16f), w, StrokeCap.Round)
    drawLine(c, Offset(u * 0.30f, u * 0.36f), Offset(u * 0.50f, u * 0.16f), w, StrokeCap.Round)
    drawLine(c, Offset(u * 0.70f, u * 0.36f), Offset(u * 0.50f, u * 0.16f), w, StrokeCap.Round)
    drawLine(c, Offset(u * 0.18f, u * 0.74f), Offset(u * 0.82f, u * 0.74f), w, StrokeCap.Round)
}

/** 同步：两个首尾相接的弧 + 箭头。 */
private fun DrawScope.drawSync(c: Color, u: Float, w: Float) {
    val top = Path().apply {
        moveTo(u * 0.20f, u * 0.44f)
        cubicTo(u * 0.20f, u * 0.18f, u * 0.80f, u * 0.18f, u * 0.80f, u * 0.44f)
    }
    drawPath(top, c, style = Stroke(width = w, cap = StrokeCap.Round))
    val bottom = Path().apply {
        moveTo(u * 0.80f, u * 0.56f)
        cubicTo(u * 0.80f, u * 0.82f, u * 0.20f, u * 0.82f, u * 0.20f, u * 0.56f)
    }
    drawPath(bottom, c, style = Stroke(width = w, cap = StrokeCap.Round))
    drawCircle(c, u * 0.058f, Offset(u * 0.80f, u * 0.44f))
    drawCircle(c, u * 0.058f, Offset(u * 0.20f, u * 0.56f))
}

/** 右箭头：列表项尾部的「可以进去」。 */
private fun DrawScope.drawArrow(c: Color, u: Float, w: Float) {
    drawLine(c, Offset(u * 0.38f, u * 0.24f), Offset(u * 0.64f, u * 0.50f), w, StrokeCap.Round)
    drawLine(c, Offset(u * 0.64f, u * 0.50f), Offset(u * 0.38f, u * 0.76f), w, StrokeCap.Round)
}

/** 碰一碰交接：两台设备的弧线对接。 */
private fun DrawScope.drawHandoff(c: Color, u: Float, w: Float) {
    drawCircle(c, u * 0.14f, Offset(u * 0.28f, u * 0.50f), style = Stroke(width = w))
    drawCircle(c, u * 0.14f, Offset(u * 0.72f, u * 0.50f), style = Stroke(width = w))
    drawLine(c, Offset(u * 0.42f, u * 0.42f), Offset(u * 0.58f, u * 0.58f), w, StrokeCap.Round)
    drawLine(c, Offset(u * 0.42f, u * 0.58f), Offset(u * 0.58f, u * 0.42f), w, StrokeCap.Round)
}
