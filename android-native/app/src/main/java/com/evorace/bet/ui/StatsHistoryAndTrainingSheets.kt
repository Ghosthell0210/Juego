package com.evorace.bet.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoGraph
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Leaderboard
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Science
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evorace.bet.data.FitnessHistoryPoint
import com.evorace.bet.data.PublicSummaryData
import com.evorace.bet.data.RoomUiState
import com.evorace.bet.data.TrainingReport
import com.evorace.bet.data.mapNameEs
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StatsAndHistoryBottomSheet(
    summary: PublicSummaryData?,
    loading: Boolean,
    fitnessHistory: List<FitnessHistoryPoint>,
    roomState: RoomUiState,
    onRefresh: () -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var tabIndex by remember { mutableIntStateOf(0) }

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
                    Icon(Icons.Rounded.Leaderboard, contentDescription = null, tint = TacticalCyan)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "Estadísticas y evolución",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
                IconButton(
                    onClick = onRefresh,
                    enabled = !loading,
                    modifier = Modifier.size(48.dp)
                ) {
                    if (loading) {
                        CircularProgressIndicator(
                            color = TacticalCyan,
                            strokeWidth = 2.dp,
                            modifier = Modifier.size(18.dp)
                        )
                    } else {
                        Icon(Icons.Rounded.Refresh, contentDescription = "Actualizar", tint = TacticalCyan)
                    }
                }
            }

            TabRow(
                selectedTabIndex = tabIndex,
                containerColor = TacticalBg,
                contentColor = TacticalCyan
            ) {
                Tab(
                    selected = tabIndex == 0,
                    onClick = { tabIndex = 0 },
                    text = { Text("Ranking", fontSize = 12.sp) },
                    icon = { Icon(Icons.Rounded.Leaderboard, contentDescription = null, modifier = Modifier.size(16.dp)) }
                )
                Tab(
                    selected = tabIndex == 1,
                    onClick = { tabIndex = 1 },
                    text = { Text("Historial", fontSize = 12.sp) },
                    icon = { Icon(Icons.Rounded.History, contentDescription = null, modifier = Modifier.size(16.dp)) }
                )
                Tab(
                    selected = tabIndex == 2,
                    onClick = { tabIndex = 2 },
                    text = { Text("Evolución IA", fontSize = 12.sp) },
                    icon = { Icon(Icons.Rounded.AutoGraph, contentDescription = null, modifier = Modifier.size(16.dp)) }
                )
            }

            Spacer(modifier = Modifier.height(10.dp))

            when (tabIndex) {
                0 -> LeaderboardTabContent(summary = summary, loading = loading)
                1 -> MatchHistoryTabContent(summary = summary, loading = loading)
                else -> EvolutionTabContent(history = fitnessHistory, roomState = roomState)
            }
        }
    }
}

@Composable
private fun LeaderboardTabContent(summary: PublicSummaryData?, loading: Boolean) {
    val entries = summary?.leaderboard.orEmpty()
    if (loading && entries.isEmpty()) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .fillMaxWidth()
                .height(180.dp)
        ) {
            CircularProgressIndicator(color = TacticalCyan)
        }
        return
    }
    if (entries.isEmpty()) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .fillMaxWidth()
                .height(160.dp)
        ) {
            Text(
                text = "Aún no hay jugadores registrados en el ranking.",
                color = TacticalMuted,
                fontSize = 12.sp
            )
        }
        return
    }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 180.dp, max = 400.dp)
    ) {
        itemsIndexed(entries, key = { idx, e -> "${e.uid}_$idx" }) { index, entry ->
            val rankColor = when (index) {
                0 -> TacticalAmber
                1 -> TacticalCyan
                2 -> TacticalEmerald
                else -> TacticalMuted
            }
            val profitPrefix = if (entry.netProfit >= 0) "+" else ""
            Surface(
                color = TacticalBg,
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, if (index == 0) TacticalAmber.copy(alpha = 0.6f) else TacticalBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(
                            text = "#${index + 1}",
                            color = rankColor,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 13.sp,
                            modifier = Modifier.width(34.dp)
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = entry.displayName,
                                color = TacticalText,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp,
                                maxLines = 1
                            )
                            Text(
                                text = "${entry.betsWon}/${entry.matchesPlayed} ganadas",
                                color = TacticalMuted,
                                fontSize = 10.sp
                            )
                        }
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = "${entry.credits} cr",
                            color = TacticalEmerald,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 12.sp
                        )
                        Text(
                            text = "$profitPrefix${entry.netProfit}",
                            color = if (entry.netProfit >= 0) TacticalCyan else TacticalRose,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 10.sp
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun MatchHistoryTabContent(summary: PublicSummaryData?, loading: Boolean) {
    val matches = summary?.matches.orEmpty()
    if (loading && matches.isEmpty()) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .fillMaxWidth()
                .height(180.dp)
        ) {
            CircularProgressIndicator(color = TacticalCyan)
        }
        return
    }
    if (matches.isEmpty()) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .fillMaxWidth()
                .height(160.dp)
        ) {
            Text(
                text = "Todavía no hay rondas registradas en el servidor.",
                color = TacticalMuted,
                fontSize = 12.sp
            )
        }
        return
    }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 180.dp, max = 400.dp)
    ) {
        items(matches, key = { it.matchId }) { m ->
            val teamColor = squadColorForTeam(m.winnerCarIndex)
            val weatherLabel = if (m.weather == "wet") "Lluvia" else "Seco"
            Surface(
                color = TacticalBg,
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, TacticalBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp)
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = m.winnerCarName,
                            color = teamColor,
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp,
                            maxLines = 1
                        )
                        Text(
                            text = "${mapNameEs(m.trackKey)} · $weatherLabel · ${m.roomCode}",
                            color = TacticalMuted,
                            fontSize = 11.sp,
                            maxLines = 1
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = "${m.finishTimeMs / 1000}s · G${m.generationReached}",
                            color = TacticalText,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp
                        )
                        Text(
                            text = "Pozo ${m.totalPool} cr",
                            color = TacticalAmber,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 10.sp
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EvolutionTabContent(
    history: List<FitnessHistoryPoint>,
    roomState: RoomUiState
) {
    val latest = history.lastOrNull()
    val avgText = latest?.let { String.format(Locale.US, "%.1f", it.avgFitness) } ?: "-"
    val bestText = latest?.let { String.format(Locale.US, "%.1f", it.bestFitness) } ?: "-"
    val mutText = String.format(Locale.US, "%.1f%%", roomState.arenaMutationRate * 100.0)

    Column(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            MetricCard(label = "Generación", value = "G${roomState.arenaGeneration}", color = TacticalCyan, modifier = Modifier.weight(1f))
            MetricCard(label = "Mutación", value = mutText, color = TacticalAmber, modifier = Modifier.weight(1f))
        }
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            MetricCard(label = "Fitness medio", value = avgText, color = TacticalCyan, modifier = Modifier.weight(1f))
            MetricCard(label = "Mejor fitness", value = bestText, color = TacticalAmber, modifier = Modifier.weight(1f))
        }

        Surface(
            color = TacticalBg,
            shape = RoundedCornerShape(10.dp),
            border = BorderStroke(1.dp, TacticalBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(12.dp)) {
                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "Curva de aprendizaje",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = TacticalText
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("● Medio", color = TacticalCyan, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                        Text("● Mejor", color = TacticalAmber, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                Spacer(modifier = Modifier.height(8.dp))
                if (history.size < 2) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(160.dp)
                    ) {
                        Text(
                            text = "Completa al menos 2 generaciones para graficar la tendencia.",
                            color = TacticalMuted,
                            fontSize = 11.sp
                        )
                    }
                } else {
                    FitnessTrendChart(
                        history = history,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(180.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun MetricCard(
    label: String,
    value: String,
    color: androidx.compose.ui.graphics.Color,
    modifier: Modifier = Modifier
) {
    Surface(
        color = TacticalBg,
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, TacticalBorder),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)) {
            Text(label, color = TacticalMuted, fontSize = 10.sp)
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = value,
                color = color,
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace
            )
        }
    }
}

@Composable
private fun FitnessTrendChart(
    history: List<FitnessHistoryPoint>,
    modifier: Modifier = Modifier
) {
    val minVal = remember(history) {
        history.minOf { minOf(it.avgFitness, it.bestFitness) }.toFloat()
    }
    val maxVal = remember(history) {
        history.maxOf { maxOf(it.avgFitness, it.bestFitness) }.toFloat()
    }
    val span = (maxVal - minVal).coerceAtLeast(1f)
    val firstGen = history.first().generation
    val lastGen = history.last().generation

    Column(modifier = modifier) {
        Row(
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(String.format(Locale.US, "%.0f", maxVal), color = TacticalMuted, fontSize = 9.sp, fontFamily = FontFamily.Monospace)
            Text(String.format(Locale.US, "%.0f", minVal), color = TacticalMuted, fontSize = 9.sp, fontFamily = FontFamily.Monospace)
        }
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .background(TacticalVoid.copy(alpha = 0.5f), RoundedCornerShape(6.dp))
        ) {
            Canvas(modifier = Modifier.fillMaxSize().padding(8.dp)) {
                val w = size.width
                val h = size.height
                val dash = PathEffect.dashPathEffect(floatArrayOf(6f, 6f), 0f)
                for (i in 0..3) {
                    val y = h * (i / 3f)
                    drawLine(
                        color = TacticalBorder,
                        start = Offset(0f, y),
                        end = Offset(w, y),
                        strokeWidth = 1f,
                        pathEffect = dash
                    )
                }

                val stepX = if (history.size > 1) w / (history.size - 1).toFloat() else w
                val avgPath = Path()
                val bestPath = Path()
                history.forEachIndexed { idx, pt ->
                    val x = idx * stepX
                    val yAvg = h - ((pt.avgFitness.toFloat() - minVal) / span) * h
                    val yBest = h - ((pt.bestFitness.toFloat() - minVal) / span) * h
                    if (idx == 0) {
                        avgPath.moveTo(x, yAvg)
                        bestPath.moveTo(x, yBest)
                    } else {
                        avgPath.lineTo(x, yAvg)
                        bestPath.lineTo(x, yBest)
                    }
                }

                drawPath(
                    path = avgPath,
                    color = TacticalCyan,
                    style = Stroke(width = 3f, cap = StrokeCap.Round, join = StrokeJoin.Round)
                )
                drawPath(
                    path = bestPath,
                    color = TacticalAmber,
                    style = Stroke(width = 3f, cap = StrokeCap.Round, join = StrokeJoin.Round)
                )
            }
        }
        Spacer(modifier = Modifier.height(4.dp))
        Row(
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("G$firstGen", color = TacticalMuted, fontSize = 9.sp, fontFamily = FontFamily.Monospace)
            Text("G$lastGen", color = TacticalMuted, fontSize = 9.sp, fontFamily = FontFamily.Monospace)
        }
    }
}

@Composable
fun TrainingReportDialog(
    report: TrainingReport,
    onDismiss: () -> Unit
) {
    val avgSign = if (report.avgImprovementPct >= 0.0) "+" else ""
    val bestSign = if (report.bestImprovementPct >= 0.0) "+" else ""
    val durSec = report.durationMs / 1000L

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = TacticalSurface,
        titleContentColor = TacticalText,
        textContentColor = TacticalText,
        shape = RoundedCornerShape(14.dp),
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Science, contentDescription = null, tint = TacticalAmber)
                Spacer(modifier = Modifier.width(8.dp))
                Text("Informe de entrenamiento", fontWeight = FontWeight.Bold, fontSize = 16.sp)
            }
        },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 420.dp)
                    .verticalScroll(rememberScrollState())
            ) {
                Text(
                    text = "${report.roundsCompleted}/${report.targetRounds} rondas · G${report.startGeneration} → G${report.endGeneration} · ${durSec}s" +
                        if (report.stoppedEarly) " (detenido)" else "",
                    color = TacticalMuted,
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace
                )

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
                            text = String.format(
                                Locale.US,
                                "Fitness medio: %.1f → %.1f (%s%.1f%%)",
                                report.initialAvgFitness,
                                report.finalAvgFitness,
                                avgSign,
                                report.avgImprovementPct
                            ),
                            color = TacticalCyan,
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace
                        )
                        Text(
                            text = String.format(
                                Locale.US,
                                "Mejor fitness: %.1f → %.1f (%s%.1f%%)",
                                report.initialBestFitness,
                                report.finalBestFitness,
                                bestSign,
                                report.bestImprovementPct
                            ),
                            color = TacticalAmber,
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace
                        )
                        Text(
                            text = String.format(
                                Locale.US,
                                "Mutación: %.1f%% → %.1f%%",
                                report.initialMutationRate * 100.0,
                                report.finalMutationRate * 100.0
                            ),
                            color = TacticalMuted,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }

                if (report.squadWins.isNotEmpty()) {
                    val codes = listOf("A", "B", "C", "D", "E", "F")
                    Column(
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        report.squadWins.indices.chunked(3).forEach { rowIndices ->
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                rowIndices.forEach { idx ->
                                    val code = codes.getOrElse(idx) { "S${idx + 1}" }
                                    val color = squadColorForTeam(idx)
                                    Surface(
                                        color = TacticalBg,
                                        shape = RoundedCornerShape(6.dp),
                                        border = BorderStroke(1.dp, color.copy(alpha = 0.55f)),
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Column(
                                            horizontalAlignment = Alignment.CenterHorizontally,
                                            modifier = Modifier.padding(vertical = 6.dp)
                                        ) {
                                            Text("Eq. $code", color = color, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                            Text(
                                                text = "${report.squadWins[idx]}",
                                                color = TacticalText,
                                                fontSize = 14.sp,
                                                fontWeight = FontWeight.Bold,
                                                fontFamily = FontFamily.Monospace
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if (report.roleStats.isNotEmpty()) {
                    HorizontalDivider(color = TacticalBorder)
                    Text("Rendimiento por rol", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    report.roleStats.forEach { st ->
                        val sign = if (st.improvementPct >= 0.0) "+" else ""
                        Row(
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(st.label, color = TacticalText, fontSize = 11.sp, modifier = Modifier.weight(1f))
                            Text(
                                text = String.format(
                                    Locale.US,
                                    "%d bajas · %s%.1f%%",
                                    st.totalKills,
                                    sign,
                                    st.improvementPct
                                ),
                                color = if (st.improvementPct >= 0.0) TacticalEmerald else TacticalRose,
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                    }
                }

                if (report.verdict.isNotBlank()) {
                    HorizontalDivider(color = TacticalBorder)
                    Text(
                        text = report.verdict,
                        color = TacticalText,
                        fontSize = 12.sp
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = onDismiss,
                colors = ButtonDefaults.buttonColors(
                    containerColor = TacticalCyan,
                    contentColor = TacticalVoid
                ),
                modifier = Modifier.height(48.dp)
            ) {
                Text("Entendido", fontWeight = FontWeight.Bold)
            }
        }
    )
}

@Composable
fun AccountDialog(
    nickname: String,
    clientId: String?,
    credits: Int,
    onSaveNickname: (String) -> Unit,
    onResetGuest: () -> Unit,
    onDismiss: () -> Unit
) {
    var draftName by remember(nickname) { mutableStateOf(nickname) }
    val shortId = clientId?.take(12) ?: "-"

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = TacticalSurface,
        titleContentColor = TacticalText,
        textContentColor = TacticalText,
        shape = RoundedCornerShape(14.dp),
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Person, contentDescription = null, tint = TacticalCyan)
                Spacer(modifier = Modifier.width(8.dp))
                Text("Perfil de jugador", fontWeight = FontWeight.Bold)
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Surface(
                    color = TacticalBg,
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, TacticalBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                    ) {
                        Column {
                            Text("Saldo actual", color = TacticalMuted, fontSize = 10.sp)
                            Text(
                                text = "$credits cr",
                                color = TacticalEmerald,
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text("ID sesión", color = TacticalMuted, fontSize = 10.sp)
                            Text(
                                text = shortId,
                                color = TacticalText,
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                    }
                }

                OutlinedTextField(
                    value = draftName,
                    onValueChange = { draftName = it.take(24) },
                    label = { Text("Apodo de invitado") },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = TacticalCyan,
                        unfocusedBorderColor = TacticalBorder,
                        focusedTextColor = TacticalText,
                        unfocusedTextColor = TacticalText
                    ),
                    modifier = Modifier.fillMaxWidth()
                )

                Surface(
                    color = TacticalAmber.copy(alpha = 0.1f),
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, TacticalAmber.copy(alpha = 0.45f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(10.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Info,
                            contentDescription = null,
                            tint = TacticalAmber,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "Tu progreso de invitado se conserva. El inicio con Google en Android requiere configurar SHA-1 y Web Client ID en Google Cloud/Firebase.",
                            color = TacticalText,
                            fontSize = 11.sp
                        )
                    }
                }

                OutlinedButton(
                    onClick = {
                        onResetGuest()
                        onDismiss()
                    },
                    border = BorderStroke(1.dp, TacticalRose),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Logout,
                        contentDescription = null,
                        tint = TacticalRose,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Reiniciar sesión de invitado", color = TacticalRose, fontSize = 12.sp)
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val clean = draftName.trim()
                    if (clean.isNotEmpty()) onSaveNickname(clean)
                    onDismiss()
                },
                enabled = draftName.trim().isNotEmpty(),
                colors = ButtonDefaults.buttonColors(
                    containerColor = TacticalCyan,
                    contentColor = TacticalVoid
                ),
                modifier = Modifier.height(48.dp)
            ) {
                Text("Guardar", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, modifier = Modifier.height(48.dp)) {
                Text("Cerrar", color = TacticalMuted)
            }
        }
    )
}
