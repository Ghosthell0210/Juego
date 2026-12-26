package com.evorace.bet.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Article
import androidx.compose.material.icons.rounded.DeleteSweep
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evorace.bet.data.CombatLogItem
import com.evorace.bet.data.SoldierSnap
import com.evorace.bet.data.SquadMeta
import com.evorace.bet.data.roleLabelEs
import com.evorace.bet.data.weaponLabelEs
import com.evorace.bet.data.weaponShortClassEs
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CombatLogBottomSheet(
    items: List<CombatLogItem>,
    squadsMeta: List<SquadMeta>,
    onClear: () -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var selectedFilter by remember { mutableStateOf("all") }

    val filters = listOf(
        "all" to "Todo",
        "kills" to "Bajas",
        "cqb" to "CQB",
        "streaks" to "Rachas"
    )

    val filtered = remember(items, selectedFilter) {
        if (selectedFilter == "all") items else items.filter { it.category == selectedFilter }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = TacticalSurface,
        contentColor = TacticalText
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Article, contentDescription = null, tint = TacticalCyan)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "Registro de combate (${filtered.size})",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
                TextButton(
                    onClick = onClear,
                    enabled = items.isNotEmpty(),
                    modifier = Modifier.height(48.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.DeleteSweep,
                        contentDescription = null,
                        tint = if (items.isNotEmpty()) TacticalRose else TacticalMuted,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = "Limpiar",
                        color = if (items.isNotEmpty()) TacticalRose else TacticalMuted,
                        fontSize = 12.sp
                    )
                }
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(vertical = 8.dp)
            ) {
                filters.forEach { (key, label) ->
                    val active = selectedFilter == key
                    Surface(
                        onClick = { selectedFilter = key },
                        color = if (active) TacticalCyan.copy(alpha = 0.18f) else TacticalBg,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, if (active) TacticalCyan else TacticalBorder)
                    ) {
                        Text(
                            text = label,
                            color = if (active) TacticalCyan else TacticalText,
                            fontSize = 12.sp,
                            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                        )
                    }
                }
            }

            HorizontalDivider(color = TacticalBorder)
            Spacer(modifier = Modifier.height(8.dp))

            if (filtered.isEmpty()) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(140.dp)
                ) {
                    Text(
                        text = "Sin eventos tácticos en esta categoría todavía.",
                        color = TacticalMuted,
                        fontSize = 12.sp
                    )
                }
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 160.dp, max = 400.dp)
                ) {
                    items(filtered, key = { it.id }) { item ->
                        val sq = squadsMeta.find { it.index == item.team }
                        val teamColor = if (sq != null) {
                            parseSquadColor(sq.colorHex, squadColorForTeam(item.team))
                        } else {
                            TacticalMuted
                        }
                        Surface(
                            color = TacticalBg,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, TacticalBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)
                            ) {
                                Text(
                                    text = "[${formatSheetClock(item.elapsedMs)}]",
                                    color = TacticalMuted,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Box(
                                    modifier = Modifier
                                        .size(8.dp)
                                        .clip(CircleShape)
                                        .background(teamColor)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text(
                                    text = item.text,
                                    color = TacticalText,
                                    fontSize = 12.sp,
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OperatorsLeaderboardSheet(
    soldiers: List<SoldierSnap>,
    squadsMeta: List<SquadMeta>,
    focusedId: Int,
    onSelectSoldier: (Int) -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var teamFilter by remember { mutableIntStateOf(-1) }

    val visibleSoldiers = remember(soldiers, teamFilter) {
        val base = if (teamFilter < 0) soldiers else soldiers.filter { it.team == teamFilter }
        base.sortedWith(
            compareByDescending<SoldierSnap> { it.alive }
                .thenByDescending { it.kills }
                .thenByDescending { it.damageDealt }
                .thenBy { it.team }
                .thenBy { it.id }
        )
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = TacticalSurface,
        contentColor = TacticalText
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Rounded.Groups, contentDescription = null, tint = TacticalCyan)
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "Operadores en campo (${soldiers.count { it.alive }}/${soldiers.size})",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Pulsa cualquier operador para seguirlo con la cámara.",
                color = TacticalMuted,
                fontSize = 11.sp
            )

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(vertical = 10.dp)
            ) {
                val allActive = teamFilter == -1
                Surface(
                    onClick = { teamFilter = -1 },
                    color = if (allActive) TacticalCyan.copy(alpha = 0.18f) else TacticalBg,
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, if (allActive) TacticalCyan else TacticalBorder)
                ) {
                    Text(
                        text = "Todos",
                        color = if (allActive) TacticalCyan else TacticalText,
                        fontSize = 12.sp,
                        fontWeight = if (allActive) FontWeight.Bold else FontWeight.Medium,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                    )
                }
                squadsMeta.forEach { sq ->
                    val active = teamFilter == sq.index
                    val c = parseSquadColor(sq.colorHex, squadColorForTeam(sq.index))
                    Surface(
                        onClick = { teamFilter = sq.index },
                        color = if (active) c.copy(alpha = 0.2f) else TacticalBg,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, if (active) c else TacticalBorder)
                    ) {
                        Text(
                            text = "Eq. ${sq.code}",
                            color = if (active) c else TacticalText,
                            fontSize = 12.sp,
                            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                        )
                    }
                }
            }

            HorizontalDivider(color = TacticalBorder)
            Spacer(modifier = Modifier.height(8.dp))

            if (visibleSoldiers.isEmpty()) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(140.dp)
                ) {
                    Text(
                        text = "Esperando despliegue de operadores...",
                        color = TacticalMuted,
                        fontSize = 12.sp
                    )
                }
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 180.dp, max = 440.dp)
                ) {
                    items(visibleSoldiers, key = { it.id }) { op ->
                        val sq = squadsMeta.find { it.index == op.team }
                        val teamColor = if (sq != null) {
                            parseSquadColor(sq.colorHex, squadColorForTeam(op.team))
                        } else {
                            squadColorForTeam(op.team)
                        }
                        val isFocused = op.id == focusedId
                        val hpRatio = if (op.maxHp > 0) (op.hp.toFloat() / op.maxHp).coerceIn(0f, 1f) else 0f
                        val statusTag = when {
                            !op.alive -> "CAÍDO" to TacticalRose
                            op.downed -> "ABATIDO" to TacticalRose
                            op.stunned -> "ATURDIDO" to TacticalAmber
                            op.flashed -> "CEGADO" to TacticalAmber
                            op.healing -> "CURANDO" to TacticalEmerald
                            op.reloading -> "RECARGA" to TacticalCyan
                            op.inCover -> "CUBIERTO" to TacticalEmerald
                            else -> null
                        }

                        Surface(
                            color = if (isFocused) teamColor.copy(alpha = 0.14f) else TacticalBg,
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(
                                width = if (isFocused) 1.5.dp else 1.dp,
                                color = if (isFocused) teamColor else TacticalBorder
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    onSelectSoldier(op.id)
                                    onDismiss()
                                }
                        ) {
                            Column(
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Box(
                                            contentAlignment = Alignment.Center,
                                            modifier = Modifier
                                                .size(22.dp)
                                                .clip(RoundedCornerShape(6.dp))
                                                .background(teamColor.copy(alpha = 0.2f))
                                        ) {
                                            Text(
                                                text = sq?.code ?: "E${op.team + 1}",
                                                color = teamColor,
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = "${roleLabelEs(op.role)} · [${weaponShortClassEs(op.weaponId)}] ${weaponLabelEs(op.weaponId)} (${op.opticKind.uppercase()})",
                                                color = if (op.alive) TacticalText else TacticalMuted,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Bold,
                                                maxLines = 1
                                            )
                                            Text(
                                                text = "HP ${op.hp}/${op.maxHp} · CH ${op.armor} · CA ${op.helmet} · MUN ${op.ammo}/${op.maxAmmo}",
                                                color = TacticalMuted,
                                                fontSize = 10.sp,
                                                fontFamily = FontFamily.Monospace,
                                                maxLines = 1
                                            )
                                        }
                                    }

                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        if (op.hasShield) {
                                            Icon(
                                                imageVector = Icons.Rounded.Shield,
                                                contentDescription = null,
                                                tint = TacticalCyan,
                                                modifier = Modifier.size(13.dp)
                                            )
                                            Spacer(modifier = Modifier.width(2.dp))
                                            Text(
                                                text = "${op.shieldHp}",
                                                color = TacticalCyan,
                                                fontSize = 10.sp,
                                                fontFamily = FontFamily.Monospace
                                            )
                                            Spacer(modifier = Modifier.width(6.dp))
                                        }
                                        if (isFocused) {
                                            Icon(
                                                imageVector = Icons.Rounded.Visibility,
                                                contentDescription = "Enfocado",
                                                tint = teamColor,
                                                modifier = Modifier.size(14.dp)
                                            )
                                        }
                                    }
                                }

                                LinearProgressIndicator(
                                    progress = { hpRatio },
                                    color = if (!op.alive) TacticalRose else if (hpRatio < 0.35f) TacticalAmber else teamColor,
                                    trackColor = TacticalSurfaceAlt,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(4.dp)
                                        .clip(RoundedCornerShape(2.dp))
                                )

                                Row(
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text(
                                        text = "Bajas ${op.kills} · Daño ${op.damageDealt} · Racha ${op.streak}",
                                        color = TacticalText,
                                        fontSize = 10.sp,
                                        fontFamily = FontFamily.Monospace
                                    )
                                    if (statusTag != null) {
                                        Text(
                                            text = statusTag.first,
                                            color = statusTag.second,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold
                                        )
                                    } else if (op.tacticalAction.isNotBlank()) {
                                        Text(
                                            text = op.tacticalAction.uppercase(Locale.US).take(14),
                                            color = TacticalMuted,
                                            fontSize = 10.sp
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun formatSheetClock(ms: Long): String {
    val totalSec = (ms / 1000L).coerceAtLeast(0L)
    val min = totalSec / 60L
    val sec = totalSec % 60L
    return String.format(Locale.US, "%02d:%02d", min, sec)
}
