package com.evorace.bet

import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.MeetingRoom
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.VolumeOff
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.evorace.bet.data.ConnectionStatus
import com.evorace.bet.data.SoldierSnap
import com.evorace.bet.data.mapNameEs
import com.evorace.bet.data.roleLabelEs
import com.evorace.bet.ui.ArenaTacticalCanvas
import com.evorace.bet.ui.BettingBottomSheet
import com.evorace.bet.ui.EvoRaceTacticalTheme
import com.evorace.bet.ui.GameViewModel
import com.evorace.bet.ui.RoomsBottomSheet
import com.evorace.bet.ui.RoundFinishDialog
import com.evorace.bet.ui.ServerSettingsDialog
import com.evorace.bet.ui.TacticalAmber
import com.evorace.bet.ui.TacticalBg
import com.evorace.bet.ui.TacticalBorder
import com.evorace.bet.ui.TacticalCyan
import com.evorace.bet.ui.TacticalEmerald
import com.evorace.bet.ui.TacticalMuted
import com.evorace.bet.ui.TacticalRose
import com.evorace.bet.ui.TacticalSurface
import com.evorace.bet.ui.TacticalText
import com.evorace.bet.ui.TacticalVoid
import com.evorace.bet.ui.parseSquadColor
import com.evorace.bet.ui.squadColorForTeam

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT)
        )
        setContent {
            EvoRaceTacticalTheme {
                EvoRaceNativeScreen()
            }
        }
    }
}

@Composable
private fun EvoRaceNativeScreen(
    vm: GameViewModel = viewModel()
) {
    val serverUrl by vm.serverUrl.collectAsState()
    val connStatus by vm.connectionStatus.collectAsState()
    val roomState by vm.roomState.collectAsState()
    val liveFrame by vm.liveFrame.collectAsState()
    val myClientId by vm.myClientId.collectAsState()
    val myCredits by vm.myCredits.collectAsState()
    val focusedId by vm.focusedSoldierId.collectAsState()
    val muted by vm.muted.collectAsState()
    val toastMsg by vm.toastMessage.collectAsState()

    val snackbarHostState = remember { SnackbarHostState() }
    var showServerDialog by remember { mutableStateOf(false) }
    var showRoomsSheet by remember { mutableStateOf(false) }
    var showBetSheet by remember { mutableStateOf(false) }
    var dismissedFinishTimeMs by remember { mutableStateOf<Long?>(null) }

    LaunchedEffect(toastMsg) {
        val msg = toastMsg ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(msg)
        vm.clearToast()
    }

    val finishInfo = roomState.lastFinish
    val showFinishDialog = roomState.phase == "FINISHED" &&
        finishInfo != null &&
        finishInfo.finishTimeMs != dismissedFinishTimeMs

    val focusedSoldier = remember(liveFrame.soldiers, focusedId) {
        liveFrame.soldiers.find { it.id == focusedId }
            ?: liveFrame.soldiers.firstOrNull { it.alive }
    }

    Scaffold(
        containerColor = TacticalVoid,
        snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
        modifier = Modifier
            .fillMaxSize()
            .background(TacticalVoid)
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            // Top HUD bar
            Surface(
                color = TacticalBg,
                border = BorderStroke(1.dp, TacticalBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 12.dp, end = 4.dp, top = 6.dp, bottom = 6.dp)
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = roomState.roomCode,
                                color = TacticalCyan,
                                fontWeight = FontWeight.Bold,
                                fontSize = 14.sp,
                                fontFamily = FontFamily.Monospace
                            )
                            Text(
                                text = phaseLabelEs(roomState.phase),
                                color = phaseColor(roomState.phase),
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = formatClock(liveFrame.elapsedMs),
                                color = TacticalText,
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                        Text(
                            text = "${mapNameEs(roomState.arenaMapKey)} · $myCredits cr",
                            color = TacticalMuted,
                            fontSize = 11.sp
                        )
                    }

                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconButton(
                            onClick = { vm.toggleMute() },
                            modifier = Modifier.size(48.dp)
                        ) {
                            Icon(
                                imageVector = if (muted) Icons.Rounded.VolumeOff else Icons.Rounded.VolumeUp,
                                contentDescription = if (muted) "Activar sonido" else "Silenciar",
                                tint = if (muted) TacticalMuted else TacticalText
                            )
                        }
                        IconButton(
                            onClick = { showRoomsSheet = true },
                            modifier = Modifier.size(48.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.MeetingRoom,
                                contentDescription = "Salas y mapas",
                                tint = TacticalText
                            )
                        }
                        IconButton(
                            onClick = { showServerDialog = true },
                            modifier = Modifier.size(48.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Settings,
                                contentDescription = "Configurar servidor",
                                tint = if (connStatus is ConnectionStatus.Error) TacticalRose else TacticalCyan
                            )
                        }
                    }
                }
            }

            // Connection warning banner with direct action to open server settings
            if (connStatus !is ConnectionStatus.Connected) {
                val isError = connStatus is ConnectionStatus.Error
                val text = when (val st = connStatus) {
                    is ConnectionStatus.Error -> "Sin conexión: ${st.message}"
                    ConnectionStatus.Connecting -> "Conectando con el servidor..."
                    ConnectionStatus.Disconnected -> "Desconectado del servidor"
                    ConnectionStatus.Connected -> ""
                }
                Surface(
                    color = if (isError) TacticalRose.copy(alpha = 0.16f) else TacticalAmber.copy(alpha = 0.12f),
                    border = BorderStroke(1.dp, if (isError) TacticalRose else TacticalAmber),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 12.dp, end = 6.dp, top = 4.dp, bottom = 4.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Warning,
                                contentDescription = null,
                                tint = if (isError) TacticalRose else TacticalAmber,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = text,
                                color = TacticalText,
                                fontSize = 11.sp,
                                maxLines = 2
                            )
                        }
                        TextButton(
                            onClick = { showServerDialog = true },
                            modifier = Modifier.height(44.dp)
                        ) {
                            Text(
                                text = "Configurar",
                                color = TacticalCyan,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                        }
                    }
                }
            }

            // Squad alive summary strip
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .background(TacticalBg)
                    .padding(horizontal = 10.dp, vertical = 6.dp)
            ) {
                roomState.squadsMeta.forEach { sq ->
                    val alive = liveFrame.soldiers.count { it.team == sq.index && it.alive }
                    val total = liveFrame.soldiers.count { it.team == sq.index }
                    val c = parseSquadColor(sq.colorHex, squadColorForTeam(sq.index))
                    Surface(
                        color = TacticalSurface,
                        shape = RoundedCornerShape(6.dp),
                        border = BorderStroke(1.dp, c.copy(alpha = 0.55f)),
                        modifier = Modifier.weight(1f)
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                        ) {
                            Text(sq.code, color = c, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            Text(
                                text = if (total > 0) "$alive/$total" else "-",
                                color = TacticalText,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }

            // Main hardware-accelerated Arena canvas
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                ArenaTacticalCanvas(
                    arenaMap = roomState.arenaMap,
                    liveFrame = liveFrame,
                    squadsMeta = roomState.squadsMeta,
                    focusedSoldierId = focusedId,
                    weather = roomState.weather,
                    onSelectSoldier = vm::setFocusedSoldier
                )
            }

            // Focused operator telemetry strip
            focusedSoldier?.let { op ->
                FocusedOperatorStrip(op = op)
            }

            // Bottom action dock
            Surface(
                color = TacticalBg,
                border = BorderStroke(1.dp, TacticalBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 10.dp, vertical = 8.dp)
                ) {
                    val isRacing = roomState.phase == "RACING"
                    Button(
                        onClick = {
                            if (roomState.phase == "FINISHED") vm.sendNextRound()
                            else vm.sendStartRound()
                        },
                        enabled = connStatus is ConnectionStatus.Connected && !isRacing,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = TacticalCyan,
                            contentColor = TacticalVoid,
                            disabledContainerColor = TacticalSurface,
                            disabledContentColor = TacticalMuted
                        ),
                        modifier = Modifier
                            .weight(1.25f)
                            .height(48.dp)
                    ) {
                        Icon(
                            imageVector = if (roomState.phase == "FINISHED") Icons.Rounded.SkipNext else Icons.Rounded.PlayArrow,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            text = when {
                                roomState.phase == "FINISHED" -> "Siguiente"
                                isRacing -> "En combate"
                                else -> "Iniciar"
                            },
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp
                        )
                    }

                    // Simulation speed toggle buttons
                    listOf(1, 2, 4).forEach { spd ->
                        val active = roomState.simSpeed == spd
                        OutlinedButton(
                            onClick = { vm.sendSetSpeed(spd) },
                            enabled = connStatus is ConnectionStatus.Connected,
                            border = BorderStroke(1.dp, if (active) TacticalAmber else TacticalBorder),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = if (active) TacticalAmber.copy(alpha = 0.16f) else TacticalSurface,
                                contentColor = if (active) TacticalAmber else TacticalText
                            ),
                            modifier = Modifier
                                .height(48.dp)
                                .width(52.dp),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp)
                        ) {
                            Text("${spd}x", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    OutlinedButton(
                        onClick = { showBetSheet = true },
                        border = BorderStroke(1.dp, TacticalEmerald),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = TacticalEmerald.copy(alpha = 0.12f),
                            contentColor = TacticalEmerald
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 8.dp)
                    ) {
                        Icon(Icons.Rounded.Payments, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("Apostar", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }

    if (showServerDialog) {
        ServerSettingsDialog(
            currentUrl = serverUrl,
            defaultUrl = vm.configStore.defaultServerUrl,
            onDismiss = { showServerDialog = false },
            onTestUrl = vm::testServerUrl,
            onSaveUrl = vm::applyServerUrl,
            onResetDefault = vm::resetServerUrl
        )
    }

    if (showRoomsSheet) {
        RoomsBottomSheet(
            roomState = roomState,
            onDismiss = { showRoomsSheet = false },
            onJoinRoom = vm::sendJoinRoom,
            onCreatePrivateRoom = vm::sendCreatePrivateRoom,
            onSelectMap = vm::sendConfigureMap,
            onToggleWeather = vm::sendToggleWeather
        )
    }

    if (showBetSheet) {
        BettingBottomSheet(
            roomState = roomState,
            myClientId = myClientId,
            myCredits = myCredits,
            onDismiss = { showBetSheet = false },
            onPlaceBet = vm::sendPlaceBet,
            onCancelBet = vm::sendCancelBet,
            onClaimBonus = vm::sendClaimBonus
        )
    }

    if (showFinishDialog && finishInfo != null) {
        RoundFinishDialog(
            finish = finishInfo,
            onDismiss = { dismissedFinishTimeMs = finishInfo.finishTimeMs },
            onNextRound = {
                dismissedFinishTimeMs = finishInfo.finishTimeMs
                vm.sendNextRound()
            }
        )
    }
}

@Composable
private fun FocusedOperatorStrip(op: SoldierSnap) {
    val c = squadColorForTeam(op.team)
    val wounds = buildList {
        if (op.woundsHead) add("CAB")
        if (op.woundsTorso) add("TOR")
        if (op.woundsArms) add("BRA")
        if (op.woundsLegs) add("PIE")
    }
    Surface(
        color = TacticalSurface,
        border = BorderStroke(1.dp, TacticalBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 6.dp)
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "${roleLabelEs(op.role)} · ${op.weaponId.uppercase()} (${op.opticKind.uppercase()})",
                    color = c,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1
                )
                Text(
                    text = "HP ${op.hp}/${op.maxHp} · CH ${op.armor} · CA ${op.helmet} · SUP ${op.suppression}%" +
                        if (wounds.isNotEmpty()) " · ${wounds.joinToString("/")}" else "",
                    color = TacticalText,
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    maxLines = 1
                )
            }
            if (op.hasShield) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.padding(start = 8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Shield,
                        contentDescription = null,
                        tint = TacticalCyan,
                        modifier = Modifier.size(14.dp)
                    )
                    Spacer(modifier = Modifier.width(3.dp))
                    Text(
                        text = "${op.shieldHp}",
                        color = TacticalCyan,
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
    }
}

private fun phaseLabelEs(phase: String): String = when (phase) {
    "LOBBY" -> "Espera"
    "BETTING" -> "Apuestas"
    "RACING" -> "Combate"
    "FINISHED" -> "Final"
    else -> phase
}

private fun phaseColor(phase: String): Color = when (phase) {
    "RACING" -> TacticalRose
    "BETTING" -> TacticalAmber
    "FINISHED" -> TacticalEmerald
    else -> TacticalMuted
}

private fun formatClock(ms: Long): String {
    val totalSec = (ms / 1000L).coerceAtLeast(0L)
    val min = totalSec / 60L
    val sec = totalSec % 60L
    return String.format("%02d:%02d", min, sec)
}
