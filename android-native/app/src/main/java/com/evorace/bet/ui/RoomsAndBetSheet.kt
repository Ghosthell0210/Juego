package com.evorace.bet.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.MeetingRoom
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.RestartAlt
import androidx.compose.material.icons.rounded.Science
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.WaterDrop
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.AlertDialog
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
import com.evorace.bet.data.RaceFinishInfo
import com.evorace.bet.data.RoomUiState
import com.evorace.bet.data.MATCH_MODE_OPTIONS
import com.evorace.bet.data.mapNameEs
import com.evorace.bet.data.weaponClassDisplayEs

private val AVAILABLE_MAPS = listOf("bunker", "ruins", "compound", "nexus", "arena_proc")
private val BET_AMOUNTS = listOf(100, 250, 500)
private val TRAINING_BATCH_TARGETS = listOf(10, 25, 50, 109)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RoomsBottomSheet(
    roomState: RoomUiState,
    onDismiss: () -> Unit,
    onJoinRoom: (String) -> Unit,
    onCreatePrivateRoom: (String, String, Int) -> Unit,
    onSelectMap: (String) -> Unit,
    onToggleWeather: () -> Unit,
    onSelectSubMode: (String) -> Unit = {},
    onSelectTeamCount: (Int) -> Unit = {},
    onStartTraining: (Int) -> Unit = {},
    onStopTraining: () -> Unit = {},
    onResetEvolution: () -> Unit = {},
    onSelectMatchMode: (String) -> Unit = {}
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var roomCodeInput by remember { mutableStateOf("") }
    var selectedMapForCreate by remember(roomState.arenaMapKey) { mutableStateOf(roomState.arenaMapKey) }
    var selectedTeamCount by remember(roomState.teamCount) {
        mutableIntStateOf(roomState.teamCount.coerceIn(2, 6))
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
                Icon(Icons.Rounded.MeetingRoom, contentDescription = null, tint = TacticalCyan)
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "Salas, mapa y entrenamiento (${roomState.roomCode})",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            // Join existing room
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                OutlinedTextField(
                    value = roomCodeInput,
                    onValueChange = { roomCodeInput = it.uppercase().take(10) },
                    label = { Text("Código de sala") },
                    placeholder = { Text("GLOBAL") },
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
                        val code = roomCodeInput.ifBlank { "GLOBAL" }
                        onJoinRoom(code)
                        onDismiss()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = TacticalCyan,
                        contentColor = TacticalVoid
                    ),
                    modifier = Modifier.height(52.dp)
                ) {
                    Text("Entrar", fontWeight = FontWeight.Bold)
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = {
                        onJoinRoom("GLOBAL")
                        onDismiss()
                    },
                    border = BorderStroke(1.dp, TacticalBorder),
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                ) {
                    Text("Sala GLOBAL", color = TacticalText, fontSize = 12.sp)
                }
                Button(
                    onClick = {
                        onCreatePrivateRoom(selectedMapForCreate, "rookie", selectedTeamCount)
                        onDismiss()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = TacticalAmber,
                        contentColor = TacticalVoid
                    ),
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("Crear privada", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }
            }

            HorizontalDivider(color = TacticalBorder)

            // Game mode selector (Eliminación / Dominación / Demolición / Torneo)
            Text(
                text = "Modo de partida",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = TacticalMuted
            )
            MATCH_MODE_OPTIONS.chunked(2).forEach { pair ->
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    pair.forEach { (modeKey, modeLabel) ->
                        val active = roomState.matchMode == modeKey
                        OutlinedButton(
                            onClick = { onSelectMatchMode(modeKey) },
                            border = BorderStroke(1.dp, if (active) TacticalCyan else TacticalBorder),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = if (active) TacticalCyan.copy(alpha = 0.16f) else TacticalBg,
                                contentColor = if (active) TacticalCyan else TacticalText
                            ),
                            modifier = Modifier
                                .weight(1f)
                                .height(46.dp)
                        ) {
                            Text(modeLabel, fontWeight = FontWeight.Bold, fontSize = 12.sp, maxLines = 1)
                        }
                    }
                }
            }

            HorizontalDivider(color = TacticalBorder)

            // Sub-mode selector (Rookie / Entrenamiento IA)
            Text(
                text = "Modo de simulación",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = TacticalMuted
            )
            val isTraining = roomState.arenaSubMode == "training"
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                OutlinedButton(
                    onClick = { onSelectSubMode("rookie") },
                    border = BorderStroke(1.dp, if (!isTraining) TacticalCyan else TacticalBorder),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = if (!isTraining) TacticalCyan.copy(alpha = 0.16f) else TacticalBg,
                        contentColor = if (!isTraining) TacticalCyan else TacticalText
                    ),
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                ) {
                    Text("Rookie", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }
                OutlinedButton(
                    onClick = { onSelectSubMode("training") },
                    enabled = !roomState.isGlobal,
                    border = BorderStroke(1.dp, if (isTraining) TacticalAmber else TacticalBorder),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = if (isTraining) TacticalAmber.copy(alpha = 0.16f) else TacticalBg,
                        contentColor = if (isTraining) TacticalAmber else TacticalText
                    ),
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                ) {
                    Icon(Icons.Rounded.Science, contentDescription = null, modifier = Modifier.size(15.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("Entrenamiento", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }
            }

            if (roomState.isGlobal) {
                Surface(
                    color = TacticalBg,
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, TacticalBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.padding(10.dp)
                    ) {
                        Text(
                            text = "El modo Entrenamiento Turbo (25x–100x) solo está disponible en salas privadas.",
                            color = TacticalMuted,
                            fontSize = 11.sp
                        )
                        Button(
                            onClick = {
                                onCreatePrivateRoom(selectedMapForCreate, "training", selectedTeamCount)
                                onDismiss()
                            },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = TacticalAmber,
                                contentColor = TacticalVoid
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                        ) {
                            Icon(Icons.Rounded.Science, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Crear sala de entrenamiento", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                    }
                }
            } else {
                // Turbo Training Batch controls for private rooms
                Surface(
                    color = TacticalBg,
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, if (roomState.trainingActive) TacticalAmber else TacticalBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.padding(10.dp)
                    ) {
                        Text(
                            text = if (roomState.trainingActive) {
                                "Entrenando: ${roomState.trainingCompletedRounds}/${roomState.trainingTargetRounds} rondas"
                            } else {
                                "Lote de entrenamiento turbo (G${roomState.arenaGeneration})"
                            },
                            color = if (roomState.trainingActive) TacticalAmber else TacticalText,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        if (roomState.trainingActive && roomState.trainingTargetRounds > 0) {
                            val ratio = (roomState.trainingCompletedRounds.toFloat() / roomState.trainingTargetRounds.toFloat())
                                .coerceIn(0f, 1f)
                            LinearProgressIndicator(
                                progress = { ratio },
                                color = TacticalAmber,
                                trackColor = TacticalSurfaceAlt,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(6.dp)
                                    .clip(RoundedCornerShape(3.dp))
                            )
                            Button(
                                onClick = onStopTraining,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = TacticalRose,
                                    contentColor = TacticalText
                                ),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(48.dp)
                            ) {
                                Icon(Icons.Rounded.Stop, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Detener entrenamiento", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                        } else {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                TRAINING_BATCH_TARGETS.forEach { rounds ->
                                    OutlinedButton(
                                        onClick = {
                                            if (!isTraining) onSelectSubMode("training")
                                            onStartTraining(rounds)
                                            onDismiss()
                                        },
                                        border = BorderStroke(1.dp, TacticalAmber.copy(alpha = 0.7f)),
                                        colors = ButtonDefaults.outlinedButtonColors(
                                            containerColor = TacticalAmber.copy(alpha = 0.1f),
                                            contentColor = TacticalAmber
                                        ),
                                        contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp),
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(48.dp)
                                    ) {
                                        Text("${rounds}r", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                    }
                                }
                            }
                        }

                        OutlinedButton(
                            onClick = onResetEvolution,
                            enabled = !roomState.trainingActive,
                            border = BorderStroke(1.dp, TacticalBorder),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.RestartAlt,
                                contentDescription = null,
                                tint = TacticalMuted,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Reiniciar evolución IA", color = TacticalMuted, fontSize = 12.sp)
                        }
                    }
                }
            }

            HorizontalDivider(color = TacticalBorder)

            Text(
                text = "Escuadrones en combate ($selectedTeamCount equipos · ${selectedTeamCount * 5} ops)",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = TacticalMuted
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                (2..6).forEach { count ->
                    val active = selectedTeamCount == count
                    OutlinedButton(
                        onClick = {
                            selectedTeamCount = count
                            if (roomState.phase == "LOBBY") {
                                onSelectTeamCount(count)
                            }
                        },
                        border = BorderStroke(1.dp, if (active) TacticalCyan else TacticalBorder),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = if (active) TacticalCyan.copy(alpha = 0.16f) else TacticalBg,
                            contentColor = if (active) TacticalCyan else TacticalText
                        ),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                    ) {
                        Text("${count} eq", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }

            HorizontalDivider(color = TacticalBorder)

            Text(
                text = "Escenario táctico",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = TacticalMuted
            )

            AVAILABLE_MAPS.chunked(2).forEach { pair ->
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    pair.forEach { key ->
                        val active = roomState.arenaMapKey == key
                        OutlinedButton(
                            onClick = {
                                selectedMapForCreate = key
                                onSelectMap(key)
                            },
                            border = BorderStroke(1.dp, if (active) TacticalCyan else TacticalBorder),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = if (active) TacticalCyan.copy(alpha = 0.14f) else TacticalBg,
                                contentColor = if (active) TacticalCyan else TacticalText
                            ),
                            modifier = Modifier
                                .weight(1f)
                                .height(48.dp)
                        ) {
                            Text(mapNameEs(key), fontSize = 12.sp, maxLines = 1)
                        }
                    }
                    if (pair.size == 1) Spacer(modifier = Modifier.weight(1f))
                }
            }

            OutlinedButton(
                onClick = onToggleWeather,
                border = BorderStroke(1.dp, TacticalBorder),
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = TacticalBg,
                    contentColor = TacticalText
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
            ) {
                Icon(
                    imageVector = if (roomState.weather == "wet") Icons.Rounded.WaterDrop else Icons.Rounded.WbSunny,
                    contentDescription = null,
                    tint = if (roomState.weather == "wet") TacticalCyan else TacticalAmber,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = if (roomState.weather == "wet") "Clima: Lluvia táctica (cambiar a seco)" else "Clima: Seco (cambiar a lluvia)"
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BettingBottomSheet(
    roomState: RoomUiState,
    myClientId: String?,
    myCredits: Int,
    onDismiss: () -> Unit,
    onPlaceBet: (Int, Int) -> Unit,
    onCancelBet: () -> Unit,
    onClaimBonus: () -> Unit,
    onPlaceSideBet: (String, String, Int) -> Unit = { _, _, _ -> }
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var selectedAmount by remember { mutableIntStateOf(100) }
    val myBet = remember(roomState.bets, myClientId) {
        myClientId?.let { cid -> roomState.bets.find { it.clientId == cid } }
    }
    val bettingOpen = roomState.phase == "LOBBY" || roomState.phase == "BETTING"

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
            Row(
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Payments, contentDescription = null, tint = TacticalAmber)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Apuestas tácticas", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                }
                Text(
                    text = "$myCredits cr",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = TacticalEmerald
                )
            }

            // Amount selector
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                BET_AMOUNTS.forEach { amt ->
                    val active = selectedAmount == amt
                    OutlinedButton(
                        onClick = { selectedAmount = amt },
                        border = BorderStroke(1.dp, if (active) TacticalAmber else TacticalBorder),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = if (active) TacticalAmber.copy(alpha = 0.16f) else TacticalBg,
                            contentColor = if (active) TacticalAmber else TacticalText
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                    ) {
                        Text("$amt", fontWeight = FontWeight.Bold)
                    }
                }
            }

            // Squads with live odds & trend arrows
            roomState.liveOdds?.let { lo ->
                if (lo.locked) {
                    Text(
                        text = "Cuotas en vivo bloqueadas${lo.lockReason?.let { ": $it" } ?: ""}",
                        fontSize = 11.sp,
                        color = TacticalRose,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
            roomState.squadsMeta.forEach { sq ->
                val pool = roomState.carPools.getOrElse(sq.index) { 0 }
                val teamColor = parseSquadColor(sq.colorHex, squadColorForTeam(sq.index))
                val isMyPick = myBet?.carIndex == sq.index
                val live = roomState.liveOdds?.teams?.find { it.team == sq.index }
                val trendSymbol = when (live?.trend) {
                    "up" -> "↑"
                    "down" -> "↓"
                    else -> "·"
                }
                val trendColor = when (live?.trend) {
                    "up" -> TacticalEmerald
                    "down" -> TacticalRose
                    else -> TacticalMuted
                }
                Surface(
                    color = if (isMyPick) teamColor.copy(alpha = 0.14f) else TacticalBg,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, if (isMyPick) teamColor else TacticalBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    text = "${sq.code} · ${sq.name}",
                                    color = teamColor,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp
                                )
                                if (live != null) {
                                    Text(
                                        text = "${String.format("%.2f", live.odds)}x $trendSymbol",
                                        color = trendColor,
                                        fontSize = 11.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                            Text(
                                text = "Pozo actual: $pool cr" + if (isMyPick) " · Tu apuesta: ${myBet?.amount} cr" else "",
                                color = TacticalMuted,
                                fontSize = 11.sp
                            )
                        }
                        Button(
                            onClick = {
                                onPlaceBet(sq.index, selectedAmount)
                                onDismiss()
                            },
                            enabled = bettingOpen && myCredits >= selectedAmount,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = teamColor,
                                contentColor = TacticalVoid
                            ),
                            modifier = Modifier.height(48.dp)
                        ) {
                            Text("Apostar", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                    }
                }
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                if (myBet != null && bettingOpen) {
                    OutlinedButton(
                        onClick = {
                            onCancelBet()
                            onDismiss()
                        },
                        border = BorderStroke(1.dp, TacticalRose),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                    ) {
                        Text("Cancelar apuesta", color = TacticalRose, fontSize = 12.sp)
                    }
                }
                OutlinedButton(
                    onClick = onClaimBonus,
                    border = BorderStroke(1.dp, TacticalEmerald),
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                ) {
                    Text("Bono +500 cr", color = TacticalEmerald, fontSize = 12.sp)
                }
            }

            if (!bettingOpen) {
                Text(
                    text = "Las apuestas principales se abren entre rondas.",
                    fontSize = 11.sp,
                    color = TacticalAmber
                )
            }

            // Secondary live markets (First Blood & Winning Weapon Class)
            val fbOpen = roomState.liveOdds?.firstBloodOpen ?: bettingOpen
            if (fbOpen || (roomState.liveOdds?.weaponClassOdds?.isNotEmpty() == true)) {
                HorizontalDivider(color = TacticalBorder)
                Text(
                    text = "Apuestas secundarias ($selectedAmount cr)",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = TacticalCyan
                )
                if (fbOpen) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        roomState.squadsMeta.take(3).forEach { sq ->
                            val c = parseSquadColor(sq.colorHex, squadColorForTeam(sq.index))
                            OutlinedButton(
                                onClick = {
                                    onPlaceSideBet("first_blood", sq.index.toString(), selectedAmount)
                                    onDismiss()
                                },
                                enabled = myCredits >= selectedAmount,
                                border = BorderStroke(1.dp, c.copy(alpha = 0.65f)),
                                contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 4.dp),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(42.dp)
                            ) {
                                Text("1ª ${sq.code}", fontSize = 11.sp, color = c, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
                val wcEntries = roomState.liveOdds?.weaponClassOdds?.entries?.take(4).orEmpty()
                if (wcEntries.isNotEmpty() && bettingOpen) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        wcEntries.forEach { (cls, odd) ->
                            OutlinedButton(
                                onClick = {
                                    onPlaceSideBet("winning_weapon_class", cls, selectedAmount)
                                    onDismiss()
                                },
                                enabled = myCredits >= selectedAmount,
                                border = BorderStroke(1.dp, TacticalBorder),
                                contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 4.dp),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(42.dp)
                            ) {
                                Text(
                                    text = "${weaponClassDisplayEs(cls).take(5)} ${String.format("%.1f", odd)}x",
                                    fontSize = 10.sp,
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun RoundFinishDialog(
    finish: RaceFinishInfo,
    onDismiss: () -> Unit,
    onNextRound: () -> Unit
) {
    val winnerColor = squadColorForTeam(finish.winnerCarIndex)
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = TacticalSurface,
        titleContentColor = TacticalText,
        textContentColor = TacticalText,
        shape = RoundedCornerShape(14.dp),
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.EmojiEvents, contentDescription = null, tint = winnerColor)
                Spacer(modifier = Modifier.width(8.dp))
                Text("Ronda finalizada", fontWeight = FontWeight.Bold)
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "Ganador: ${finish.winnerCarName}",
                    color = winnerColor,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = "MVP: ${finish.mvpName}",
                    fontSize = 13.sp,
                    color = TacticalText
                )
                Text(
                    text = "Duración: ${finish.finishTimeMs / 1000}s · Pozo: ${finish.totalPool} cr",
                    fontSize = 12.sp,
                    color = TacticalMuted
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onNextRound()
                    onDismiss()
                },
                colors = ButtonDefaults.buttonColors(
                    containerColor = TacticalCyan,
                    contentColor = TacticalVoid
                ),
                modifier = Modifier.height(48.dp)
            ) {
                Text("Siguiente ronda", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, modifier = Modifier.height(48.dp)) {
                Text("Cerrar", color = TacticalMuted)
            }
        }
    )
}
