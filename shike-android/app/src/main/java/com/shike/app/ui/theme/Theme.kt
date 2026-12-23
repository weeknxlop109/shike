package com.shike.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/** 纯白与墨底：给 ColorScheme 的 onXxx 用，单独命名比到处写 Color(0xFF...) 好读。 */
private val PureWhite = Color(0xFFFFFFFF)
private val NightInk = Color(0xFF121614)

/**
 * 字号为什么这么定：手机上一屏要放进「一句结论 + 一条证据 + 一个动作」，
 * 所以正文压到 13.5 sp（比 Material 默认 14 sp 略小），把省下来的行高给证据胶囊。
 * 时间戳用 10.5 sp，「▶ 3:24」在时间轴窄栏里才不会换行。
 */
private fun shikeTypography(): Typography {
    val base = Typography()
    return base.copy(
        displaySmall = base.displaySmall.copy(fontSize = 30.sp, lineHeight = 38.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Serif),
        headlineMedium = base.headlineMedium.copy(fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.SemiBold),
        headlineSmall = base.headlineSmall.copy(fontSize = 21.sp, lineHeight = 27.sp, fontWeight = FontWeight.SemiBold),
        titleLarge = base.titleLarge.copy(fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold),
        titleMedium = base.titleMedium.copy(fontSize = 15.sp, lineHeight = 21.sp),
        titleSmall = base.titleSmall.copy(fontSize = 16.5.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold),
        bodyLarge = base.bodyLarge.copy(fontSize = 15.sp, lineHeight = 24.sp),
        bodyMedium = base.bodyMedium.copy(fontSize = 15.sp, lineHeight = 24.sp),
        bodySmall = base.bodySmall.copy(fontSize = 12.5.sp, lineHeight = 19.sp),
        labelLarge = base.labelLarge.copy(fontSize = 13.5.sp, lineHeight = 18.sp),
        labelMedium = base.labelMedium.copy(fontSize = 12.sp, lineHeight = 17.sp),
        labelSmall = base.labelSmall.copy(fontSize = 11.sp, lineHeight = 15.sp, letterSpacing = 0.2.sp),
    )
}

private fun lightScheme(p: ShikePalette) = lightColorScheme(
    primary = p.blue,
    onPrimary = PureWhite,
    primaryContainer = p.blueDim,
    onPrimaryContainer = p.ink,
    secondary = p.moss,
    onSecondary = PureWhite,
    secondaryContainer = p.mossDim,
    onSecondaryContainer = p.ink,
    tertiary = p.amber,
    onTertiary = PureWhite,
    tertiaryContainer = p.amberDim,
    onTertiaryContainer = p.ink,
    background = p.paper,
    onBackground = p.ink,
    surface = p.sheet,
    onSurface = p.ink,
    surfaceVariant = p.sheetTint,
    onSurfaceVariant = p.inkSoft,
    outline = p.line,
    outlineVariant = p.line,
    error = p.ochre,
    onError = PureWhite,
)

private fun darkScheme(p: ShikePalette) = darkColorScheme(
    primary = p.blue,
    onPrimary = NightInk,
    primaryContainer = p.blueDim,
    onPrimaryContainer = p.ink,
    secondary = p.moss,
    onSecondary = NightInk,
    secondaryContainer = p.mossDim,
    onSecondaryContainer = p.ink,
    tertiary = p.amber,
    onTertiary = NightInk,
    tertiaryContainer = p.amberDim,
    onTertiaryContainer = p.ink,
    background = p.paper,
    onBackground = p.ink,
    surface = p.sheet,
    onSurface = p.ink,
    surfaceVariant = p.sheetTint,
    onSurfaceVariant = p.inkSoft,
    outline = p.line,
    outlineVariant = p.line,
    error = p.ochre,
    onError = NightInk,
)

@Composable
fun ShikeTheme(darkTheme: Boolean = false, content: @Composable () -> Unit) {
    val palette = if (darkTheme) DarkPalette else LightPalette
    val scheme = if (darkTheme) darkScheme(palette) else lightScheme(palette)
    CompositionLocalProvider(LocalPalette provides palette) {
        MaterialTheme(
            colorScheme = scheme,
            typography = shikeTypography(),
            content = content,
        )
    }
}

/** 取值入口：界面里一律 `ShikeTheme.palette.x`，不要直接拿 MaterialTheme.colorScheme 猜语义。 */
object ShikeTheme {
    val palette: ShikePalette
        @Composable get() = LocalPalette.current
}
