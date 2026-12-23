package com.shike.app.ui.theme

import androidx.compose.ui.unit.dp

/**
 * 版式尺寸。
 *
 * 底栏那几个数不是随手写的：借鉴思源笔记移动端的做法——**悬浮胶囊**而不是通栏，
 * 左右各留 16dp 让手指从边缘滑动时不误触；高度 56dp 是拇指自然落点；
 * 宽度上限是「6 个条目宽」，再宽就不像胶囊了。
 *
 * 顶栏 48dp、状态栏 24dp 的说法同样来自那套移动端布局：
 * 手机上纵向空间极贵，顶栏超过 56dp 就等于吃掉一行笔记。
 */
object Dimens {
    /** 参照图的手机内容左右留白。 */
    val gutter = 20.dp

    /** 参照图的纸片卡片与按钮圆角。 */
    val radiusCard = 20.dp
    val radiusButton = 16.dp
    val radiusTile = 12.dp
    val radiusChip = 999.dp
    val radiusSheet = 26.dp

    /** 通栏底栏：五个等宽入口，适合手机拇指区域。 */
    val navHeight = 64.dp
    val navGap = 8.dp
    val navItemMin = 44.dp
    val navMaxWidthFactor = 6f

    /** 顶栏。 */
    val topBarHeight = 52.dp

    /** 三栏时间轴的列宽比例：1:1.1:1.5 —— 笔记最宽，因为要读字。 */
    val timelineMarksWidth = 44.dp
    val timelinePageWidth = 76.dp

    val hairline = 0.6.dp
}
