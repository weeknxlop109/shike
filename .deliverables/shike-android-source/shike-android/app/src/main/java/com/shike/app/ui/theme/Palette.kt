package com.shike.app.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/**
 * 「纸与墨」配色。
 *
 * 为什么不用默认的 Material 紫：这个产品的主体是**纸张**（课件页）与**笔迹**，
 * 而紫蓝色系会把它拉成一个通用效率工具。所以主色取墨绿（像钢笔墨水），
 * 强调色取赭石（像朱批），底色取米白（像纸）。
 *
 * 语义色单独列出来（置信度三档、陈旧标记），因为它们是**数据状态**而不是品牌色，
 * 深色模式下要整体提亮，否则在米白纸上看着合适、在黑底上就糊成一片。
 */
@Immutable
data class ShikePalette(
    val paper: Color,
    val sheet: Color,
    val sheetTint: Color,
    val ink: Color,
    val inkSoft: Color,
    val inkFaint: Color,
    val moss: Color,
    val mossDim: Color,
    val ochre: Color,
    val ochreDim: Color,
    val amber: Color,
    val amberDim: Color,
    val blue: Color,
    val blueDim: Color,
    val line: Color,
    val lineStrong: Color,
    val confHigh: Color,
    val confMid: Color,
    val confLow: Color,
    val waveform: Color,
    val isDark: Boolean,
)

/** 亮色：米白纸 + 墨绿墨 + 赭石朱批。 */
val LightPalette = ShikePalette(
    paper = Color(0xFFF7F5EF),
    sheet = Color(0xFFFFFEFB),
    sheetTint = Color(0xFFF2F0EA),
    ink = Color(0xFF17191C),
    inkSoft = Color(0xFF5B6069),
    inkFaint = Color(0xFF6F6A62),
    moss = Color(0xFF1E7A5C),
    mossDim = Color(0xFFE5EBE3),
    ochre = Color(0xFF9A2E1E),
    ochreDim = Color(0xFFF1E8E1),
    amber = Color(0xFFA96A12),
    amberDim = Color(0xFFF6ECDA),
    blue = Color(0xFF2F6BF6),
    blueDim = Color(0xFFEAF1FE),
    line = Color(0xFFE7E5DD),
    lineStrong = Color(0xFFD8D5CA),
    confHigh = Color(0xFF1E7A5C),
    confMid = Color(0xFFA96A12),
    confLow = Color(0xFF9A2E1E),
    waveform = Color(0xFF6F6A62),
    isDark = false,
)

/** 深色：墨底 + 亮墨绿。所有语义色都提亮过，保证在黑底上仍然能分辨三档。 */
val DarkPalette = ShikePalette(
    paper = Color(0xFF121416),
    sheet = Color(0xFF1B1D21),
    sheetTint = Color(0xFF25282E),
    ink = Color(0xFFF1F2F4),
    inkSoft = Color(0xFFB9BEC7),
    inkFaint = Color(0xFF8D929B),
    moss = Color(0xFF6BC39D),
    mossDim = Color(0xFF20382F),
    ochre = Color(0xFFEF9A86),
    ochreDim = Color(0xFF422824),
    amber = Color(0xFFE9B75E),
    amberDim = Color(0xFF403118),
    blue = Color(0xFF82A7FF),
    blueDim = Color(0xFF253657),
    line = Color(0xFF343840),
    lineStrong = Color(0xFF4A4F58),
    confHigh = Color(0xFF6BC39D),
    confMid = Color(0xFFE9B75E),
    confLow = Color(0xFFEF9A86),
    waveform = Color(0xFF8D929B),
    isDark = true,
)

val LocalPalette = staticCompositionLocalOf { LightPalette }
