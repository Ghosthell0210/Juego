package com.evorace.bet.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

val TacticalVoid = Color(0xFF070A12)
val TacticalBg = Color(0xFF0B0F19)
val TacticalSurface = Color(0xFF111827)
val TacticalSurfaceAlt = Color(0xFF172033)
val TacticalBorder = Color(0xFF243044)
val TacticalText = Color(0xFFE5EDF7)
val TacticalMuted = Color(0xFF94A3B8)

val TacticalCyan = Color(0xFF22D3EE)
val TacticalAmber = Color(0xFFF59E0B)
val TacticalEmerald = Color(0xFF34D399)
val TacticalRose = Color(0xFFF43F5E)
val TacticalViolet = Color(0xFFA855F7)
val TacticalCopper = Color(0xFFF97316)

private val TacticalColorScheme = darkColorScheme(
    primary = TacticalCyan,
    onPrimary = Color(0xFF052028),
    secondary = TacticalAmber,
    onSecondary = Color(0xFF231600),
    tertiary = TacticalEmerald,
    onTertiary = Color(0xFF032318),
    background = TacticalVoid,
    onBackground = TacticalText,
    surface = TacticalBg,
    onSurface = TacticalText,
    surfaceVariant = TacticalSurface,
    onSurfaceVariant = TacticalMuted,
    outline = TacticalBorder,
    error = TacticalRose,
    onError = Color(0xFFFFFFFF)
)

private val TacticalTypography = Typography(
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 16.sp,
        letterSpacing = 0.2.sp,
        color = TacticalText
    ),
    titleSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 13.sp,
        letterSpacing = 0.3.sp,
        color = TacticalText
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 13.sp,
        color = TacticalText
    ),
    bodySmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 11.sp,
        color = TacticalMuted
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 11.sp,
        letterSpacing = 0.5.sp,
        color = TacticalText
    )
)

fun parseSquadColor(hex: String, fallback: Color = TacticalCyan): Color {
    return runCatching {
        Color(android.graphics.Color.parseColor(hex))
    }.getOrDefault(fallback)
}

fun squadColorForTeam(team: Int): Color = when (team) {
    0 -> TacticalCyan
    1 -> TacticalAmber
    2 -> TacticalRose
    3 -> TacticalEmerald
    4 -> TacticalViolet
    5 -> TacticalCopper
    else -> TacticalMuted
}

@Composable
fun EvoRaceTacticalTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = TacticalColorScheme,
        typography = TacticalTypography,
        content = content
    )
}
