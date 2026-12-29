package com.evorace.bet.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.Palette
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Science
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evorace.bet.data.ALL_WEAPON_IDS
import com.evorace.bet.data.AMMO_TYPE_OPTIONS
import com.evorace.bet.data.DuelConfig
import com.evorace.bet.data.DuelResultPayload
import com.evorace.bet.data.GenerationSnapshotSummary
import com.evorace.bet.data.MatchObjectiveState
import com.evorace.bet.data.ProgressionSnapshot
import com.evorace.bet.data.SQUAD_COLOR_PALETTE
import com.evorace.bet.data.SquadCustomProfile
import com.evorace.bet.data.SquadMeta
import com.evorace.bet.data.SquadSlotLoadout
import com.evorace.bet.data.TournamentBracket
import com.evorace.bet.data.roleShortEs
import com.evorace.bet.data.weaponLabelEs

private val SLOT_ROLES = listOf("assault", "assault", "sniper", "medic", "cqb")

@Composable
fun ObjectiveStatusBar(
    objectives: MatchObjectiveState,
    squadsMeta: List<SquadMeta>,
    modifier: Modifier = Modifier
) {
    if (objectives.mode == "domination" && objectives.zones.isNotEmpty()) {
        Surface(
            color = TacticalBg,
            border = BorderStroke(1.dp, TacticalBorder),
            modifier = modifier.fillMaxWidth()
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 5.dp)
            ) {
                Text(
                    text = "DOM",
                    color = TacticalCyan,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    objectives.teamScores.forEachIndexed { idx, score ->
                        val sq = squadsMeta.find { it.index == idx }
                        val c = if (sq != null) parseSquadColor(sq.colorHex, squadColorForTeam(idx)) else squadColorForTeam(idx)
                        Text(
                            text = "${sq?.code ?: "E${idx + 1}"}:$score",
                            color = c,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    objectives.zones.forEach { z ->
                        val zColor = when {
                            z.contested -> TacticalAmber
                            z.ownerTeam >= 0 -> {
                                val sq = squadsMeta.find { it.index == z.ownerTeam }
                                if (sq != null) parseSquadColor(sq.colorHex, squadColorForTeam(z.ownerTeam)) else squadColorForTeam(z.ownerTeam)
                            }
                            else -> TacticalMuted
                        }
                        Surface(
                            color = zColor.copy(alpha = 0.16f),
                            shape = RoundedCornerShape(4.dp),
                            border = BorderStroke(1.dp, zColor)
                        ) {
                            Text(
                                text = if (z.contested) "${z.label}!" else z.label,
                                color = zColor,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp)
                            )
                        }
                    }
                }
            }
        }
    } else if (objectives.mode == "demolition" && objectives.bomb != null) {
        val b = objectives.bomb
        val (statusText, statusColor) = when (b.phase) {
            "planted" -> "BOMBA ${b.siteLabel} · ${String.format("%.1f", b.timer)}s" to TacticalRose
            "carried" -> "C4 EN TRÁNSITO" to TacticalAmber
            "defused" -> "DESACTIVADA" to TacticalEmerald
            "detonated" -> "DETONADA" to TacticalRose
            else -> "C4 EN SUELO" to TacticalMuted
        }
        Surface(
            color = statusColor.copy(alpha = 0.12f),
            border = BorderStroke(1.dp, statusColor.copy(alpha = 0.6f)),
            modifier = modifier.fillMaxWidth()
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 5.dp)
            ) {
                Text(
                    text = statusText,
                    color = statusColor,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace
                )
                if (b.phase == "planted" && b.defuseProgress > 0.01f) {
                    Text(
                        text = "DEF ${(b.defuseProgress * 100).toInt()}%",
                        color = TacticalCyan,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }
    }
}

@Composable
fun TournamentBracketStrip(
    bracket: TournamentBracket,
    squadsMeta: List<SquadMeta>,
    modifier: Modifier = Modifier
) {
    val labelFor: (Int) -> String = { idx ->
        when {
            idx < 0 -> "TBD"
            else -> squadsMeta.find { it.index == idx }?.code ?: "E${idx + 1}"
        }
    }
    Surface(
        color = TacticalBg,
        border = BorderStroke(1.dp, TacticalBorder),
        modifier = modifier.fillMaxWidth()
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 10.dp, vertical = 5.dp)
        ) {
            Icon(Icons.Rounded.EmojiEvents, contentDescription = null, tint = TacticalAmber, modifier = Modifier.size(14.dp))
            if (bracket.championTeam >= 0) {
                Text(
                    text = "CAMPEÓN: ${labelFor(bracket.championTeam)}",
                    color = TacticalAmber,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace
                )
            } else {
                Text(
                    text = "R${bracket.currentRound}",
                    color = TacticalCyan,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace
                )
            }
            bracket.matches.forEach { m ->
                val isActive = m.status == "active"
                val isDone = m.status == "done" || m.status == "bye"
                val borderC = when {
                    isActive -> TacticalCyan
                    isDone -> TacticalEmerald.copy(alpha = 0.55f)
                    else -> TacticalBorder
                }
                Surface(
                    color = if (isActive) TacticalCyan.copy(alpha = 0.14f) else TacticalSurface,
                    shape = RoundedCornerShape(5.dp),
                    border = BorderStroke(1.dp, borderC)
                ) {
                    Text(
                        text = if (m.status == "bye") {
                            "${labelFor(m.winnerTeam)} BYE"
                        } else {
                            "${labelFor(m.teamA)} v ${labelFor(m.teamB)}"
                        },
                        color = if (isActive) TacticalCyan else if (isDone) TacticalEmerald else TacticalMuted,
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = if (isActive) FontWeight.Bold else FontWeight.Medium,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 3.dp)
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SquadCustomizerSheet(
    squadsMeta: List<SquadMeta>,
    profiles: List<SquadCustomProfile>,
    onDismiss: () -> Unit,
    onSaveProfile: (SquadCustomProfile) -> Unit,
    onResetAll: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var selectedTeam by remember { mutableIntStateOf(squadsMeta.firstOrNull()?.index ?: 0) }
    val currentProfile = remember(selectedTeam, profiles) { profiles.find { it.index == selectedTeam } }
    val baseSquad = remember(selectedTeam, squadsMeta) { squadsMeta.find { it.index == selectedTeam } }

    var nameInput by remember(selectedTeam, currentProfile?.name) {
        mutableStateOf(currentProfile?.name ?: baseSquad?.name ?: "Escuadrón ${selectedTeam + 1}")
    }
    var selectedColorHex by remember(selectedTeam, currentProfile?.colorHex) {
        mutableStateOf(currentProfile?.colorHex ?: baseSquad?.colorHex ?: SQUAD_COLOR_PALETTE.first().colorHex)
    }
    val slotWeapons = remember(selectedTeam, currentProfile) {
        mutableStateListOf<String?>().apply {
            for (i in 0 until 5) add(currentProfile?.slots?.getOrNull(i)?.weaponId)
        }
    }
    val slotAmmos = remember(selectedTeam, currentProfile) {
        mutableStateListOf<String?>().apply {
            for (i in 0 until 5) add(currentProfile?.slots?.getOrNull(i)?.ammoType)
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = TacticalSurface,
        contentColor = TacticalText
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp)
                .padding(bottom = 24.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Palette, contentDescription = null, tint = TacticalCyan)
                Spacer(modifier = Modifier.width(8.dp))
                Text("Personalizar escuadrones", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
            ) {
                squadsMeta.forEach { sq ->
                    val active = selectedTeam == sq.index
                    val c = parseSquadColor(sq.colorHex, squadColorForTeam(sq.index))
                    OutlinedButton(
                        onClick = { selectedTeam = sq.index },
                        border = BorderStroke(1.dp, if (active) c else TacticalBorder),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = if (active) c.copy(alpha = 0.16f) else TacticalBg,
                            contentColor = if (active) c else TacticalText
                        ),
                        modifier = Modifier.height(44.dp)
                    ) {
                        Text(sq.code, fontWeight = FontWeight.Bold)
                    }
                }
            }

            OutlinedTextField(
                value = nameInput,
                onValueChange = { nameInput = it.take(18) },
                label = { Text("Nombre del escuadrón (máx. 18)") },
                singleLine = true,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = TacticalCyan,
                    unfocusedBorderColor = TacticalBorder,
                    focusedTextColor = TacticalText,
                    unfocusedTextColor = TacticalText
                ),
                modifier = Modifier.fillMaxWidth()
            )

            Text("Color accesible", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = TacticalMuted)
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
            ) {
                SQUAD_COLOR_PALETTE.forEach { opt ->
                    val c = parseSquadColor(opt.colorHex, TacticalCyan)
                    val active = selectedColorHex.equals(opt.colorHex, ignoreCase = true)
                    Surface(
                        onClick = { selectedColorHex = opt.colorHex },
                        color = if (active) c.copy(alpha = 0.22f) else TacticalBg,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(if (active) 2.dp else 1.dp, if (active) c else TacticalBorder),
                        modifier = Modifier.height(44.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.padding(horizontal = 10.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(12.dp)
                                    .clip(CircleShape)
                                    .background(c)
                            )
                            Text(opt.label, fontSize = 11.sp, color = TacticalText)
                        }
                    }
                }
            }

            HorizontalDivider(color = TacticalBorder)
            Text("Armamento por operador (toca para ciclar)", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = TacticalMuted)
            for (slotIdx in 0 until 5) {
                val curWeapon = slotWeapons[slotIdx]
                val curAmmo = slotAmmos[slotIdx]
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "#${slotIdx + 1} ${roleShortEs(SLOT_ROLES[slotIdx])}",
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        color = TacticalCyan,
                        modifier = Modifier.width(56.dp)
                    )
                    OutlinedButton(
                        onClick = {
                            val idx = if (curWeapon == null) -1 else ALL_WEAPON_IDS.indexOf(curWeapon)
                            val nextIdx = idx + 1
                            slotWeapons[slotIdx] = if (nextIdx >= ALL_WEAPON_IDS.size) null else ALL_WEAPON_IDS[nextIdx]
                        },
                        border = BorderStroke(1.dp, TacticalBorder),
                        contentPadding = PaddingValues(horizontal = 8.dp),
                        modifier = Modifier
                            .weight(1f)
                            .height(44.dp)
                    ) {
                        Text(
                            text = curWeapon?.let { weaponLabelEs(it) } ?: "Auto",
                            fontSize = 11.sp,
                            maxLines = 1
                        )
                    }
                    OutlinedButton(
                        onClick = {
                            val ids = listOf<String?>(null) + AMMO_TYPE_OPTIONS.map { it.first }
                            val idx = ids.indexOf(curAmmo)
                            slotAmmos[slotIdx] = ids[(idx + 1) % ids.size]
                        },
                        border = BorderStroke(1.dp, TacticalBorder),
                        contentPadding = PaddingValues(horizontal = 8.dp),
                        modifier = Modifier
                            .width(74.dp)
                            .height(44.dp)
                    ) {
                        Text(curAmmo?.uppercase() ?: "AUTO", fontSize = 11.sp, fontFamily = FontFamily.Monospace)
                    }
                }
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                OutlinedButton(
                    onClick = {
                        onResetAll()
                        onDismiss()
                    },
                    border = BorderStroke(1.dp, TacticalRose),
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                ) {
                    Text("Restaurar", color = TacticalRose, fontSize = 12.sp)
                }
                Button(
                    onClick = {
                        val pal = SQUAD_COLOR_PALETTE.find { it.colorHex.equals(selectedColorHex, ignoreCase = true) }
                        val slots = (0 until 5).map { idx ->
                            SquadSlotLoadout(weaponId = slotWeapons[idx], ammoType = slotAmmos[idx])
                        }
                        onSaveProfile(
                            SquadCustomProfile(
                                index = selectedTeam,
                                name = nameInput.trim().take(18).ifBlank { null },
                                colorHex = pal?.colorHex,
                                accentHex = pal?.accentHex,
                                slots = slots
                            )
                        )
                        onDismiss()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = TacticalCyan, contentColor = TacticalVoid),
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                ) {
                    Text("Guardar", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MissionsAndAchievementsSheet(
    progression: ProgressionSnapshot?,
    offlineMode: Boolean,
    onDismiss: () -> Unit,
    onClaimMission: (String) -> Unit,
    onClaimAchievement: (String) -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = TacticalSurface,
        contentColor = TacticalText
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp)
                .padding(bottom = 24.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = TacticalAmber)
                Spacer(modifier = Modifier.width(8.dp))
                Text("Misiones y logros", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
            if (offlineMode || progression == null) {
                Text(
                    text = if (offlineMode) "Conéctate al servidor online para seguir misiones diarias y reclamar recompensas." else "Cargando progreso...",
                    fontSize = 12.sp,
                    color = TacticalMuted
                )
            } else {
                Text("Misiones diarias (${progression.dayKey})", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = TacticalCyan)
                progression.missions.forEach { m ->
                    val ratio = (m.progress.toFloat() / m.target.coerceAtLeast(1).toFloat()).coerceIn(0f, 1f)
                    Surface(
                        color = TacticalBg,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, if (m.status == "claimable") TacticalEmerald else TacticalBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.padding(10.dp)
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(m.title, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = TacticalText)
                                    Text(m.description, fontSize = 11.sp, color = TacticalMuted)
                                }
                                Text(
                                    text = "+${m.rewardCredits} cr",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = TacticalAmber
                                )
                            }
                            LinearProgressIndicator(
                                progress = { ratio },
                                color = if (m.status == "claimed") TacticalMuted else TacticalEmerald,
                                trackColor = TacticalSurfaceAlt,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(5.dp)
                                    .clip(RoundedCornerShape(3.dp))
                            )
                            Row(
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "${m.progress}/${m.target}",
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = TacticalMuted
                                )
                                when (m.status) {
                                    "claimable" -> Button(
                                        onClick = { onClaimMission(m.id) },
                                        colors = ButtonDefaults.buttonColors(containerColor = TacticalEmerald, contentColor = TacticalVoid),
                                        contentPadding = PaddingValues(horizontal = 12.dp),
                                        modifier = Modifier.height(36.dp)
                                    ) {
                                        Text("Reclamar", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                    }
                                    "claimed" -> Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = TacticalEmerald, modifier = Modifier.size(14.dp))
                                        Spacer(modifier = Modifier.width(4.dp))
                                        Text("Reclamada", fontSize = 10.sp, color = TacticalEmerald)
                                    }
                                }
                            }
                        }
                    }
                }

                HorizontalDivider(color = TacticalBorder)
                Text("Logros persistentes", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = TacticalAmber)
                progression.achievements.forEach { a ->
                    Surface(
                        color = TacticalBg,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, if (a.unlocked && !a.claimed) TacticalAmber else TacticalBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.padding(10.dp)
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(a.title, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = TacticalText)
                                Text("${a.description} (${a.progress}/${a.target})", fontSize = 10.sp, color = TacticalMuted)
                            }
                            if (a.unlocked && !a.claimed) {
                                Button(
                                    onClick = { onClaimAchievement(a.id) },
                                    colors = ButtonDefaults.buttonColors(containerColor = TacticalAmber, contentColor = TacticalVoid),
                                    contentPadding = PaddingValues(horizontal = 10.dp),
                                    modifier = Modifier.height(36.dp)
                                ) {
                                    Text("+${a.rewardCredits}", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }
                            } else if (a.claimed) {
                                Text("OK", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = TacticalEmerald)
                            } else {
                                Text("+${a.rewardCredits} cr", fontSize = 10.sp, fontFamily = FontFamily.Monospace, color = TacticalMuted)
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
fun GenerationDuelSheet(
    vault: List<GenerationSnapshotSummary>,
    duelConfig: DuelConfig?,
    lastResult: DuelResultPayload?,
    offlineMode: Boolean,
    onDismiss: () -> Unit,
    onSaveSnapshot: (String?) -> Unit,
    onStartDuel: (String, String) -> Unit,
    onStopDuel: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var labelInput by remember { mutableStateOf("") }
    var selectedA by remember(vault) { mutableStateOf(vault.firstOrNull()?.id.orEmpty()) }
    var selectedB by remember(vault) { mutableStateOf(vault.lastOrNull()?.id.orEmpty()) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = TacticalSurface,
        contentColor = TacticalText
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp)
                .padding(bottom = 24.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Science, contentDescription = null, tint = TacticalCyan)
                Spacer(modifier = Modifier.width(8.dp))
                Text("Duelos entre generaciones", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
            if (offlineMode) {
                Text(
                    text = "La bóveda y los duelos A/B requieren conexión al servidor online.",
                    fontSize = 12.sp,
                    color = TacticalMuted
                )
            } else {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    OutlinedTextField(
                        value = labelInput,
                        onValueChange = { labelInput = it.take(28) },
                        label = { Text("Etiqueta opcional") },
                        singleLine = true,
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = TacticalCyan,
                            unfocusedBorderColor = TacticalBorder,
                            focusedTextColor = TacticalText,
                            unfocusedTextColor = TacticalText
                        ),
                        modifier = Modifier.weight(1f)
                    )
                    Button(
                        onClick = {
                            onSaveSnapshot(labelInput.ifBlank { null })
                            labelInput = ""
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = TacticalCyan, contentColor = TacticalVoid),
                        modifier = Modifier.height(52.dp)
                    ) {
                        Icon(Icons.Rounded.Save, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("Guardar", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                }

                if (duelConfig?.active == true) {
                    Surface(
                        color = TacticalAmber.copy(alpha = 0.14f),
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, TacticalAmber),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.padding(10.dp)
                        ) {
                            Text(
                                text = "Duelo activo: ${duelConfig.snapshotALabel} vs ${duelConfig.snapshotBLabel}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = TacticalAmber
                            )
                            Button(
                                onClick = onStopDuel,
                                colors = ButtonDefaults.buttonColors(containerColor = TacticalRose, contentColor = TacticalText),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(44.dp)
                            ) {
                                Icon(Icons.Rounded.Stop, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Cancelar duelo", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                        }
                    }
                }

                if (vault.isEmpty()) {
                    Text("Aún no hay instantáneas guardadas.", fontSize = 12.sp, color = TacticalMuted)
                } else {
                    Text("Selecciona generación A (Cian) y B (Ámbar)", fontSize = 12.sp, color = TacticalMuted)
                    vault.forEach { snap ->
                        val isA = selectedA == snap.id
                        val isB = selectedB == snap.id
                        Surface(
                            color = TacticalBg,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(
                                1.dp,
                                when {
                                    isA -> TacticalCyan
                                    isB -> TacticalAmber
                                    else -> TacticalBorder
                                }
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    if (!isA && !isB) selectedB = snap.id
                                }
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = "${snap.label} (G${snap.generation})",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = TacticalText
                                    )
                                    Text(
                                        text = "Best ${String.format("%.1f", snap.bestFitness)} · Avg ${String.format("%.1f", snap.avgFitness)}",
                                        fontSize = 10.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = TacticalMuted
                                    )
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    OutlinedButton(
                                        onClick = { selectedA = snap.id },
                                        border = BorderStroke(1.dp, if (isA) TacticalCyan else TacticalBorder),
                                        contentPadding = PaddingValues(horizontal = 8.dp),
                                        modifier = Modifier.height(34.dp)
                                    ) {
                                        Text("A", fontSize = 11.sp, color = if (isA) TacticalCyan else TacticalMuted, fontWeight = FontWeight.Bold)
                                    }
                                    OutlinedButton(
                                        onClick = { selectedB = snap.id },
                                        border = BorderStroke(1.dp, if (isB) TacticalAmber else TacticalBorder),
                                        contentPadding = PaddingValues(horizontal = 8.dp),
                                        modifier = Modifier.height(34.dp)
                                    ) {
                                        Text("B", fontSize = 11.sp, color = if (isB) TacticalAmber else TacticalMuted, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }

                    Button(
                        onClick = {
                            if (selectedA.isNotBlank() && selectedB.isNotBlank()) {
                                onStartDuel(selectedA, selectedB)
                                onDismiss()
                            }
                        },
                        enabled = selectedA.isNotBlank() && selectedB.isNotBlank() && duelConfig?.active != true,
                        colors = ButtonDefaults.buttonColors(containerColor = TacticalAmber, contentColor = TacticalVoid),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                    ) {
                        Text("Lanzar duelo A vs B", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    }
                }

                lastResult?.let { res ->
                    HorizontalDivider(color = TacticalBorder)
                    Surface(
                        color = TacticalBg,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, TacticalBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                            modifier = Modifier.padding(10.dp)
                        ) {
                            Text(
                                text = "Último duelo: ${when (res.winnerSide) { "A" -> res.snapshotALabel; "B" -> res.snapshotBLabel; else -> "Empate" }}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = TacticalEmerald
                            )
                            Text(
                                text = "A: ${res.statsA.kills} bajas · ${res.statsA.damage} daño · ${res.statsA.survivors} vivos",
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                color = TacticalCyan
                            )
                            Text(
                                text = "B: ${res.statsB.kills} bajas · ${res.statsB.damage} daño · ${res.statsB.survivors} vivos",
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                color = TacticalAmber
                            )
                        }
                    }
                }
            }
        }
    }
}
