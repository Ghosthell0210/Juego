package com.evorace.bet

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color as AndroidColor
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button as AndroidButton
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import java.io.PrintWriter
import java.io.StringWriter
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Article
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Leaderboard
import androidx.compose.material.icons.rounded.MeetingRoom
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.VolumeOff
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.evorace.bet.data.ConnectionStatus
import com.evorace.bet.data.GraphicsQuality
import com.evorace.bet.data.SoldierSnap
import com.evorace.bet.data.mapNameEs
import com.evorace.bet.data.roleLabelEs
import com.evorace.bet.data.weaponLabelEs
import com.evorace.bet.data.weaponShortClassEs
import com.evorace.bet.ui.AccountDialog
import com.evorace.bet.ui.ArenaPbrTextures
import com.evorace.bet.ui.ArenaTacticalCanvas
import com.evorace.bet.ui.ArenaViewMode
import com.evorace.bet.ui.ArenaVulkan3DView
import com.evorace.bet.ui.BettingBottomSheet
import com.evorace.bet.ui.CombatLogBottomSheet
import com.evorace.bet.ui.EvoRaceTacticalTheme
import com.evorace.bet.ui.GameViewModel
import com.evorace.bet.ui.OperatorsLeaderboardSheet
import com.evorace.bet.ui.RoomsBottomSheet
import com.evorace.bet.ui.RoundFinishDialog
import com.evorace.bet.ui.ServerSettingsDialog
import com.evorace.bet.ui.StatsAndHistoryBottomSheet
import com.evorace.bet.ui.TacticalAmber
import com.evorace.bet.ui.TacticalBg
import com.evorace.bet.ui.TacticalBorder
import com.evorace.bet.ui.TacticalCyan
import com.evorace.bet.ui.TacticalEmerald
import com.evorace.bet.ui.TacticalMuted
import com.evorace.bet.ui.TacticalRose
import com.evorace.bet.ui.TacticalSurface
import com.evorace.bet.ui.TacticalSurfaceAlt
import com.evorace.bet.ui.TacticalText
import com.evorace.bet.ui.TacticalVoid
import com.evorace.bet.ui.TrainingReportDialog
import com.evorace.bet.ui.GenerationDuelSheet
import com.evorace.bet.ui.MissionsAndAchievementsSheet
import com.evorace.bet.ui.ObjectiveStatusBar
import com.evorace.bet.ui.SquadCustomizerSheet
import com.evorace.bet.ui.TournamentBracketStrip
import com.evorace.bet.ui.parseSquadColor
import com.evorace.bet.ui.squadColorForTeam

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        installCrashRecorder(applicationContext)

        val lastCrash = getCrashPrefs(this).getString(KEY_LAST_CRASH_TRACE, null)
        if (!lastCrash.isNullOrBlank()) {
            setContentView(buildCrashReportView(lastCrash))
            return
        }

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

    private fun buildCrashReportView(trace: String): LinearLayout {
        val density = resources.displayMetrics.density
        fun dp(value: Int): Int = (value * density).toInt()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(AndroidColor.parseColor("#0B0F19"))
            fitsSystemWindows = true
            setPadding(dp(16), dp(20), dp(16), dp(16))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        val title = TextView(this).apply {
            text = "Se detectó un cierre inesperado"
            setTextColor(AndroidColor.parseColor("#FB7185"))
            textSize = 18f
            setTypeface(typeface, Typeface.BOLD)
        }
        root.addView(title)

        val subtitle = TextView(this).apply {
            text = "Copia este diagnóstico para corregirlo o pulsa Reintentar para abrir la app en 2D."
            setTextColor(AndroidColor.parseColor("#94A3B8"))
            textSize = 13f
            setPadding(0, dp(6), 0, dp(12))
        }
        root.addView(subtitle)

        val scroll = ScrollView(this).apply {
            setBackgroundColor(AndroidColor.parseColor("#111827"))
            setPadding(dp(12), dp(12), dp(12), dp(12))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }
        val traceView = TextView(this).apply {
            text = trace
            setTextColor(AndroidColor.parseColor("#E2E8F0"))
            textSize = 11f
            typeface = Typeface.MONOSPACE
            setTextIsSelectable(true)
        }
        scroll.addView(traceView)
        root.addView(scroll)

        val buttons = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
            setPadding(0, dp(14), 0, 0)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        val copyBtn = AndroidButton(this).apply {
            text = "Copiar error"
            setOnClickListener {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                cm?.setPrimaryClip(ClipData.newPlainText("evorace_crash", trace))
                Toast.makeText(this@MainActivity, "Error copiado", Toast.LENGTH_SHORT).show()
            }
        }
        val retryBtn = AndroidButton(this).apply {
            text = "Reintentar"
            setOnClickListener {
                getCrashPrefs(this@MainActivity).edit().remove(KEY_LAST_CRASH_TRACE).commit()
                recreate()
            }
        }
        buttons.addView(copyBtn)
        buttons.addView(retryBtn)
        root.addView(buttons)
        return root
    }

    companion object {
        private const val CRASH_PREFS_NAME = "evorace_crash_prefs"
        private const val KEY_LAST_CRASH_TRACE = "last_crash_trace"
        private const val MAX_TRACE_CHARS = 12_000

        @Volatile
        private var crashHandlerInstalled = false

        private fun getCrashPrefs(context: Context) =
            context.applicationContext.getSharedPreferences(CRASH_PREFS_NAME, Context.MODE_PRIVATE)

        private fun installCrashRecorder(appContext: Context) {
            if (crashHandlerInstalled) return
            synchronized(this) {
                if (crashHandlerInstalled) return
                crashHandlerInstalled = true
                val previous = Thread.getDefaultUncaughtExceptionHandler()
                Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
                    try {
                        val sw = StringWriter()
                        PrintWriter(sw).use { throwable.printStackTrace(it) }
                        val header = buildString {
                            append("Android API: ").append(Build.VERSION.SDK_INT)
                            append(" (").append(Build.VERSION.RELEASE ?: "?").append(")\n")
                            append("Dispositivo: ").append(Build.MANUFACTURER)
                            append(" ").append(Build.MODEL).append("\n")
                            append("Hilo: ").append(thread.name).append("\n\n")
                        }
                        val full = (header + sw.toString()).take(MAX_TRACE_CHARS)
                        getCrashPrefs(appContext).edit()
                            .putString(KEY_LAST_CRASH_TRACE, full)
                            .commit()
                    } catch (recordErr: Throwable) {
                        Log.w("EvoRaceCrash", "Failed to persist crash trace", recordErr)
                    }
                    previous?.uncaughtException(thread, throwable)
                }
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
    val offlineMode by vm.offlineMode.collectAsState()
    val roomState by vm.roomState.collectAsState()
    val liveFrame by vm.liveFrame.collectAsState()
    val myClientId by vm.myClientId.collectAsState()
    val myCredits by vm.myCredits.collectAsState()
    val focusedId by vm.focusedSoldierId.collectAsState()
    val muted by vm.muted.collectAsState()
    val toastMsg by vm.toastMessage.collectAsState()
    val graphicsQuality by vm.graphicsQuality.collectAsState()
    val guestNickname by vm.guestNickname.collectAsState()
    val combatLog by vm.combatLog.collectAsState()
    val fitnessHistory by vm.fitnessHistory.collectAsState()
    val trainingReport by vm.trainingReport.collectAsState()
    val publicSummary by vm.publicSummary.collectAsState()
    val loadingSummary by vm.loadingSummary.collectAsState()
    val progression by vm.progression.collectAsState()
    val aiOverlay by vm.aiOverlay.collectAsState()
    val showAiOverlay by vm.showAiOverlay.collectAsState()

    val snackbarHostState = remember { SnackbarHostState() }
    var showServerDialog by remember { mutableStateOf(false) }
    var showRoomsSheet by remember { mutableStateOf(false) }
    var showBetSheet by remember { mutableStateOf(false) }
    var showCombatLogSheet by remember { mutableStateOf(false) }
    var showOperatorsSheet by remember { mutableStateOf(false) }
    var showStatsSheet by remember { mutableStateOf(false) }
    var showAccountDialog by remember { mutableStateOf(false) }
    var showSquadCustomizerSheet by remember { mutableStateOf(false) }
    var showMissionsSheet by remember { mutableStateOf(false) }
    var showDuelSheet by remember { mutableStateOf(false) }
    var dismissedFinishTimeMs by remember { mutableStateOf<Long?>(null) }
    var viewMode by remember { mutableStateOf(ArenaViewMode.VIEW_2D) }
    var graphicsBackend by remember { mutableStateOf<String?>(null) }
    var firstFrameReady by remember { mutableStateOf(false) }
    var vulkanUnavailable by remember { mutableStateOf(false) }
    var renderErrorToast by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(graphicsQuality) {
        ArenaPbrTextures.prewarmAsync(highRes = graphicsQuality != GraphicsQuality.MEDIUM)
    }

    LaunchedEffect(viewMode, vulkanUnavailable) {
        if (viewMode == ArenaViewMode.VIEW_2D || vulkanUnavailable) {
            firstFrameReady = false
        }
    }

    LaunchedEffect(Unit) {
        val prevPending = vm.configStore.getPending3dInit()
        if (!prevPending.isNullOrBlank()) {
            vm.configStore.mark3dBackendBlocked(prevPending)
            vm.configStore.setPending3dInit(null)
            renderErrorToast = "El intento 3D anterior ($prevPending) se cerró y quedó bloqueado. Abriendo en 2D."
        }
    }

    LaunchedEffect(toastMsg) {
        val msg = toastMsg ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(msg)
        vm.clearToast()
    }

    LaunchedEffect(renderErrorToast) {
        val msg = renderErrorToast ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(msg)
        renderErrorToast = null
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
                        TextButton(
                            onClick = { if (offlineMode) vm.exitOfflineMode() else vm.enterOfflineMode() },
                            modifier = Modifier.height(40.dp)
                        ) {
                            Text(
                                text = if (offlineMode) "Online" else "Offline",
                                color = if (offlineMode) TacticalAmber else TacticalMuted,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp
                            )
                        }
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
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TextButton(
                                onClick = { vm.enterOfflineMode() },
                                modifier = Modifier.height(44.dp)
                            ) {
                                Text(
                                    text = "Modo Offline",
                                    color = TacticalAmber,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.sp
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
            }

            // Squad alive summary strip (up to 6 squads, max 3 per row)
            Column(
                verticalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .background(TacticalBg)
                    .padding(horizontal = 10.dp, vertical = 6.dp)
            ) {
                roomState.squadsMeta.chunked(3).forEach { rowSquads ->
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        rowSquads.forEach { sq ->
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
                }
            }

            // Live training batch progress bar
            if (roomState.trainingActive && roomState.trainingTargetRounds > 0) {
                val ratio = (roomState.trainingCompletedRounds.toFloat() / roomState.trainingTargetRounds.toFloat())
                    .coerceIn(0f, 1f)
                Surface(
                    color = TacticalAmber.copy(alpha = 0.14f),
                    border = BorderStroke(1.dp, TacticalAmber.copy(alpha = 0.65f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 5.dp)
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Entrenamiento turbo: ${roomState.trainingCompletedRounds}/${roomState.trainingTargetRounds} rondas · G${roomState.arenaGeneration}",
                                color = TacticalAmber,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1
                            )
                            Spacer(modifier = Modifier.height(3.dp))
                            LinearProgressIndicator(
                                progress = { ratio },
                                color = TacticalAmber,
                                trackColor = TacticalSurfaceAlt,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(4.dp)
                                    .clip(RoundedCornerShape(2.dp))
                            )
                        }
                        TextButton(
                            onClick = { vm.sendStopTraining() },
                            modifier = Modifier.height(40.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Stop,
                                contentDescription = null,
                                tint = TacticalRose,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(modifier = Modifier.width(2.dp))
                            Text("Parar", color = TacticalRose, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            // Mode objective status bar (Domination / Demolition) & Tournament bracket strip
            roomState.objectives?.let { obj ->
                if (obj.mode == "domination" || obj.mode == "demolition") {
                    ObjectiveStatusBar(objectives = obj, squadsMeta = roomState.squadsMeta)
                }
            }
            roomState.tournament?.let { bracket ->
                TournamentBracketStrip(bracket = bracket, squadsMeta = roomState.squadsMeta)
            }

            // Main hardware-accelerated Arena viewport (Vulkan PBR 3D / Helmet POV / Tactical 2D)
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                if (viewMode == ArenaViewMode.VIEW_2D || vulkanUnavailable) {
                    ArenaTacticalCanvas(
                        arenaMap = roomState.arenaMap,
                        liveFrame = liveFrame,
                        squadsMeta = roomState.squadsMeta,
                        focusedSoldierId = focusedId,
                        weather = roomState.weather,
                        onSelectSoldier = vm::setFocusedSoldier,
                        objectives = roomState.objectives,
                        aiOverlay = aiOverlay,
                        showAiOverlay = showAiOverlay
                    )
                } else {
                    ArenaVulkan3DView(
                        arenaMap = roomState.arenaMap,
                        liveFrame = liveFrame,
                        squadsMeta = roomState.squadsMeta,
                        focusedSoldierId = focusedId,
                        weather = roomState.weather,
                        viewMode = viewMode,
                        quality = graphicsQuality,
                        configStore = vm.configStore,
                        onBackendResolved = { backend -> graphicsBackend = backend },
                        onFirstFrameRendered = { firstFrameReady = true },
                        onRenderError = { err ->
                            firstFrameReady = false
                            vulkanUnavailable = true
                            viewMode = ArenaViewMode.VIEW_2D
                            renderErrorToast = "3D no disponible ($err). Se cambió a vista 2D."
                        }
                    )
                    if (!firstFrameReady) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .fillMaxSize()
                                .background(TacticalVoid)
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                                modifier = Modifier.padding(24.dp)
                            ) {
                                CircularProgressIndicator(
                                    color = TacticalCyan,
                                    strokeWidth = 3.dp,
                                    modifier = Modifier.size(34.dp)
                                )
                                Text(
                                    text = if (graphicsBackend != null) {
                                        "Iniciando escena ${graphicsBackend}..."
                                    } else {
                                        "Iniciando motor Vulkan 3D..."
                                    },
                                    color = TacticalText,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = "Compilando shaders PBR (${graphicsQuality.labelEs})",
                                    color = TacticalMuted,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                        }
                    }
                }

                // Compact top-left view mode switcher (2D / 3D / POV) + graphics API & quality selector badges
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(8.dp)
                ) {
                    listOf(
                        ArenaViewMode.VIEW_2D to "2D",
                        ArenaViewMode.VIEW_3D to "3D",
                        ArenaViewMode.VIEW_TACTICAL to "TÁC",
                        ArenaViewMode.VIEW_POV to "POV"
                    ).forEach { (mode, label) ->
                        val enabled = mode == ArenaViewMode.VIEW_2D || !vulkanUnavailable
                        val active = viewMode == mode
                        Surface(
                            onClick = { if (enabled) viewMode = mode },
                            color = if (active) TacticalCyan else Color(0xCC0B0F19),
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(1.dp, if (active) TacticalCyan else TacticalBorder)
                        ) {
                            Text(
                                text = label,
                                color = if (active) TacticalVoid else if (enabled) TacticalText else TacticalMuted,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }
                    val backendLabel = graphicsBackend
                    if (viewMode != ArenaViewMode.VIEW_2D && !vulkanUnavailable && backendLabel != null) {
                        Surface(
                            color = Color(0xCC0B0F19),
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(
                                1.dp,
                                if (backendLabel == "VULKAN") TacticalEmerald else TacticalAmber
                            )
                        ) {
                            Text(
                                text = backendLabel,
                                color = if (backendLabel == "VULKAN") TacticalEmerald else TacticalAmber,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 6.dp)
                            )
                        }
                    }
                    if (viewMode != ArenaViewMode.VIEW_2D && !vulkanUnavailable) {
                        val qColor = when (graphicsQuality) {
                            GraphicsQuality.MEDIUM -> TacticalMuted
                            GraphicsQuality.HIGH -> TacticalCyan
                            GraphicsQuality.ULTRA -> TacticalAmber
                        }
                        Surface(
                            onClick = { vm.cycleGraphicsQuality() },
                            color = Color(0xCC0B0F19),
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(1.dp, qColor)
                        ) {
                            Text(
                                text = graphicsQuality.labelEs,
                                color = qColor,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 6.dp)
                            )
                        }
                    }
                    // Live AI tactical heatmap & blackboard vector toggle
                    Surface(
                        onClick = { vm.toggleAiOverlay() },
                        color = if (showAiOverlay) TacticalAmber else Color(0xCC0B0F19),
                        shape = RoundedCornerShape(6.dp),
                        border = BorderStroke(1.dp, if (showAiOverlay) TacticalAmber else TacticalBorder)
                    ) {
                        Text(
                            text = "IA",
                            color = if (showAiOverlay) TacticalVoid else TacticalAmber,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
                        )
                    }
                }

                // Quick operator cycle button in Helmet POV mode
                if (viewMode == ArenaViewMode.VIEW_POV && !vulkanUnavailable) {
                    Surface(
                        onClick = {
                            val alive = liveFrame.soldiers.filter { it.alive }
                            if (alive.isNotEmpty()) {
                                val idx = alive.indexOfFirst { it.id == focusedId }
                                val next = alive[(idx + 1) % alive.size]
                                vm.setFocusedSoldier(next.id)
                            }
                        },
                        color = Color(0xCC0B0F19),
                        shape = RoundedCornerShape(6.dp),
                        border = BorderStroke(1.dp, TacticalCyan),
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(8.dp)
                    ) {
                        Text(
                            text = "Sig. casco",
                            color = TacticalCyan,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                }
            }

            // Focused operator telemetry strip (tap to open full 15-operator table)
            focusedSoldier?.let { op ->
                FocusedOperatorStrip(
                    op = op,
                    onClick = { showOperatorsSheet = true }
                )
            }

            // Compact quick-access strip for all ported web panels
            Row(
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .background(TacticalBg)
                    .padding(horizontal = 8.dp, vertical = 4.dp)
            ) {
                QuickNavButton(
                    icon = Icons.Rounded.Article,
                    label = if (combatLog.isNotEmpty()) "Log (${combatLog.size})" else "Log",
                    accent = TacticalCyan,
                    onClick = { showCombatLogSheet = true },
                    modifier = Modifier.weight(1f)
                )
                QuickNavButton(
                    icon = Icons.Rounded.Groups,
                    label = "Equipo",
                    accent = TacticalCyan,
                    onClick = { showOperatorsSheet = true },
                    modifier = Modifier.weight(1f)
                )
                QuickNavButton(
                    icon = Icons.Rounded.Leaderboard,
                    label = "Stats",
                    accent = TacticalAmber,
                    onClick = {
                        showStatsSheet = true
                        vm.refreshPublicSummary()
                    },
                    modifier = Modifier.weight(1f)
                )
                QuickNavButton(
                    icon = Icons.Rounded.MeetingRoom,
                    label = "Salas",
                    accent = if (roomState.arenaSubMode == "training") TacticalAmber else TacticalEmerald,
                    onClick = { showRoomsSheet = true },
                    modifier = Modifier.weight(1f)
                )
                QuickNavButton(
                    icon = Icons.Rounded.Person,
                    label = "Perfil",
                    accent = TacticalText,
                    onClick = { showAccountDialog = true },
                    modifier = Modifier.weight(1f)
                )
            }
            // Secondary quick-access row for v2 expansion features
            Row(
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .background(TacticalBg)
                    .padding(horizontal = 8.dp, vertical = 2.dp)
            ) {
                Surface(
                    onClick = { showSquadCustomizerSheet = true },
                    color = TacticalSurface,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, TacticalBorder),
                    modifier = Modifier
                        .weight(1f)
                        .height(34.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text("Escuadrones", color = TacticalCyan, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                Surface(
                    onClick = {
                        vm.requestProgression()
                        showMissionsSheet = true
                    },
                    color = TacticalSurface,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, TacticalBorder),
                    modifier = Modifier
                        .weight(1f)
                        .height(34.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text("Misiones", color = TacticalAmber, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                Surface(
                    onClick = { showDuelSheet = true },
                    color = TacticalSurface,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, TacticalBorder),
                    modifier = Modifier
                        .weight(1f)
                        .height(34.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text("Duelos IA", color = TacticalEmerald, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            // Bottom action dock
            Surface(
                color = TacticalBg,
                border = BorderStroke(1.dp, TacticalBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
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
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp),
                        modifier = Modifier
                            .height(48.dp)
                    ) {
                        Icon(
                            imageVector = if (roomState.phase == "FINISHED") Icons.Rounded.SkipNext else Icons.Rounded.PlayArrow,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(3.dp))
                        Text(
                            text = when {
                                roomState.phase == "FINISHED" -> "Sig."
                                isRacing -> "Vivo"
                                else -> "Iniciar"
                            },
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp
                        )
                    }

                    // Simulation speed toggle buttons (extended up to 100x in Training mode)
                    val speeds = if (roomState.arenaSubMode == "training") {
                        listOf(1, 2, 4, 25, 50, 100)
                    } else {
                        listOf(1, 2, 4)
                    }
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier
                            .weight(1f)
                            .horizontalScroll(rememberScrollState())
                    ) {
                        speeds.forEach { spd ->
                            val active = roomState.simSpeed == spd
                            val isTurbo = spd >= 25
                            val accent = if (isTurbo) TacticalRose else TacticalAmber
                            OutlinedButton(
                                onClick = { vm.sendSetSpeed(spd) },
                                enabled = connStatus is ConnectionStatus.Connected,
                                border = BorderStroke(1.dp, if (active) accent else TacticalBorder),
                                colors = ButtonDefaults.outlinedButtonColors(
                                    containerColor = if (active) accent.copy(alpha = 0.18f) else TacticalSurface,
                                    contentColor = if (active) accent else TacticalText
                                ),
                                modifier = Modifier
                                    .height(48.dp)
                                    .width(if (spd >= 100) 52.dp else 46.dp),
                                contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp)
                            ) {
                                Text("${spd}x", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }

                    OutlinedButton(
                        onClick = { showBetSheet = true },
                        border = BorderStroke(1.dp, TacticalEmerald),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = TacticalEmerald.copy(alpha = 0.12f),
                            contentColor = TacticalEmerald
                        ),
                        modifier = Modifier.height(48.dp),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp)
                    ) {
                        Icon(Icons.Rounded.Payments, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(3.dp))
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
            onCreatePrivateRoom = { mapKey, subMode, count -> vm.sendCreatePrivateRoom(mapKey, subMode, count) },
            onSelectMap = vm::sendConfigureMap,
            onToggleWeather = vm::sendToggleWeather,
            onSelectSubMode = vm::sendConfigureSubMode,
            onSelectTeamCount = vm::sendConfigureTeamCount,
            onStartTraining = vm::sendStartTraining,
            onStopTraining = vm::sendStopTraining,
            onResetEvolution = vm::sendResetEvolution,
            onSelectMatchMode = vm::sendSetMatchMode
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
            onClaimBonus = vm::sendClaimBonus,
            onPlaceSideBet = vm::sendPlaceSideBet
        )
    }

    if (showCombatLogSheet) {
        CombatLogBottomSheet(
            items = combatLog,
            squadsMeta = roomState.squadsMeta,
            onClear = vm::clearCombatLog,
            onDismiss = { showCombatLogSheet = false }
        )
    }

    if (showOperatorsSheet) {
        OperatorsLeaderboardSheet(
            soldiers = liveFrame.soldiers,
            squadsMeta = roomState.squadsMeta,
            focusedId = focusedId,
            onSelectSoldier = vm::setFocusedSoldier,
            onDismiss = { showOperatorsSheet = false }
        )
    }

    if (showStatsSheet) {
        StatsAndHistoryBottomSheet(
            summary = publicSummary,
            loading = loadingSummary,
            fitnessHistory = fitnessHistory,
            roomState = roomState,
            onRefresh = vm::refreshPublicSummary,
            onDismiss = { showStatsSheet = false }
        )
    }

    if (showAccountDialog) {
        AccountDialog(
            nickname = guestNickname,
            clientId = myClientId,
            credits = myCredits,
            onSaveNickname = vm::updateNickname,
            onResetGuest = vm::sendLogoutAndResetGuest,
            onDismiss = { showAccountDialog = false }
        )
    }

    trainingReport?.let { report ->
        TrainingReportDialog(
            report = report,
            onDismiss = vm::dismissTrainingReport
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

    if (showSquadCustomizerSheet) {
        SquadCustomizerSheet(
            squadsMeta = roomState.squadsMeta,
            profiles = roomState.squadProfiles,
            onDismiss = { showSquadCustomizerSheet = false },
            onSaveProfile = vm::sendUpdateSquadProfile,
            onResetAll = vm::sendResetSquadProfiles
        )
    }

    if (showMissionsSheet) {
        MissionsAndAchievementsSheet(
            progression = progression,
            offlineMode = offlineMode,
            onDismiss = { showMissionsSheet = false },
            onClaimMission = vm::sendClaimMission,
            onClaimAchievement = vm::sendClaimAchievement
        )
    }

    if (showDuelSheet) {
        GenerationDuelSheet(
            vault = roomState.generationVault,
            duelConfig = roomState.duelConfig,
            lastResult = roomState.lastDuelResult,
            offlineMode = offlineMode,
            onDismiss = { showDuelSheet = false },
            onSaveSnapshot = vm::sendSaveGenerationSnapshot,
            onStartDuel = vm::sendStartGenerationDuel,
            onStopDuel = vm::sendStopGenerationDuel
        )
    }
}

@Composable
private fun QuickNavButton(
    icon: ImageVector,
    label: String,
    accent: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        onClick = onClick,
        color = TacticalSurface,
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, TacticalBorder),
        modifier = modifier.height(48.dp)
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
            modifier = Modifier.padding(horizontal = 2.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = accent,
                modifier = Modifier.size(16.dp)
            )
            Text(
                text = label,
                color = TacticalText,
                fontSize = 10.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1
            )
        }
    }
}

@Composable
private fun FocusedOperatorStrip(
    op: SoldierSnap,
    onClick: () -> Unit
) {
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
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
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
                    text = "${roleLabelEs(op.role)} · [${weaponShortClassEs(op.weaponId)}] ${weaponLabelEs(op.weaponId)} (${op.opticKind.uppercase()})",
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
