package com.evorace.bet.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.evorace.bet.audio.ArenaSoundEngine
import com.evorace.bet.data.ArenaEventSnap
import com.evorace.bet.data.ArenaLiveFrame
import com.evorace.bet.data.ArenaProtocolDecoder
import com.evorace.bet.data.CombatLogItem
import com.evorace.bet.data.ConnectionStatus
import com.evorace.bet.data.EvoRaceClient
import com.evorace.bet.data.FitnessHistoryPoint
import com.evorace.bet.data.GraphicsQuality
import com.evorace.bet.data.HealthCheckResult
import com.evorace.bet.data.OfflineArenaEngine
import com.evorace.bet.data.PublicSummaryData
import com.evorace.bet.data.RoomUiState
import com.evorace.bet.data.ServerConfigStore
import com.evorace.bet.data.TrainingReport
import com.evorace.bet.data.AiTelemetryOverlay
import com.evorace.bet.data.ProgressionSnapshot
import com.evorace.bet.data.SquadCustomProfile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONObject

class GameViewModel(application: Application) : AndroidViewModel(application), EvoRaceClient.Listener {
    val configStore = ServerConfigStore(application)
    private val soundEngine = ArenaSoundEngine(application)
    private val client = EvoRaceClient(this)

    private val _serverUrl = MutableStateFlow(configStore.getActiveServerUrl())
    val serverUrl: StateFlow<String> = _serverUrl.asStateFlow()

    private val offlineEngine = OfflineArenaEngine(application)
    private var offlineJob: Job? = null
    private val _offlineMode = MutableStateFlow(false)
    val offlineMode: StateFlow<Boolean> = _offlineMode.asStateFlow()

    private val _connectionStatus = MutableStateFlow<ConnectionStatus>(ConnectionStatus.Connecting)
    val connectionStatus: StateFlow<ConnectionStatus> = _connectionStatus.asStateFlow()

    private val _roomState = MutableStateFlow(RoomUiState())
    val roomState: StateFlow<RoomUiState> = _roomState.asStateFlow()

    private val _liveFrame = MutableStateFlow(ArenaLiveFrame())
    val liveFrame: StateFlow<ArenaLiveFrame> = _liveFrame.asStateFlow()

    private val _myClientId = MutableStateFlow<String?>(null)
    val myClientId: StateFlow<String?> = _myClientId.asStateFlow()

    private val _myCredits = MutableStateFlow(1000)
    val myCredits: StateFlow<Int> = _myCredits.asStateFlow()

    private val _focusedSoldierId = MutableStateFlow(0)
    val focusedSoldierId: StateFlow<Int> = _focusedSoldierId.asStateFlow()

    private val _muted = MutableStateFlow(false)
    val muted: StateFlow<Boolean> = _muted.asStateFlow()

    private val _toastMessage = MutableStateFlow<String?>(null)
    val toastMessage: StateFlow<String?> = _toastMessage.asStateFlow()

    private val _graphicsQuality = MutableStateFlow(configStore.getGraphicsQuality())
    val graphicsQuality: StateFlow<GraphicsQuality> = _graphicsQuality.asStateFlow()

    private val _guestNickname = MutableStateFlow(configStore.getGuestNickname())
    val guestNickname: StateFlow<String> = _guestNickname.asStateFlow()

    private val _combatLog = MutableStateFlow<List<CombatLogItem>>(emptyList())
    val combatLog: StateFlow<List<CombatLogItem>> = _combatLog.asStateFlow()

    private val _fitnessHistory = MutableStateFlow<List<FitnessHistoryPoint>>(emptyList())
    val fitnessHistory: StateFlow<List<FitnessHistoryPoint>> = _fitnessHistory.asStateFlow()

    private val _trainingReport = MutableStateFlow<TrainingReport?>(null)
    val trainingReport: StateFlow<TrainingReport?> = _trainingReport.asStateFlow()

    private val _publicSummary = MutableStateFlow<PublicSummaryData?>(null)
    val publicSummary: StateFlow<PublicSummaryData?> = _publicSummary.asStateFlow()

    private val _loadingSummary = MutableStateFlow(false)
    val loadingSummary: StateFlow<Boolean> = _loadingSummary.asStateFlow()

    private val _progression = MutableStateFlow<ProgressionSnapshot?>(null)
    val progression: StateFlow<ProgressionSnapshot?> = _progression.asStateFlow()

    private val _aiOverlay = MutableStateFlow<AiTelemetryOverlay?>(null)
    val aiOverlay: StateFlow<AiTelemetryOverlay?> = _aiOverlay.asStateFlow()

    private val _showAiOverlay = MutableStateFlow(false)
    val showAiOverlay: StateFlow<Boolean> = _showAiOverlay.asStateFlow()

    private var reconnectJob: Job? = null
    private var reconnectAttempt = 0
    private var lastProcessedEventSeq = 0
    private var nextLogId = 1L

    init {
        connectNow()
    }

    fun connectNow() {
        if (_offlineMode.value) return
        reconnectJob?.cancel()
        _connectionStatus.value = ConnectionStatus.Connecting
        client.connect(_serverUrl.value)
    }

    fun enterOfflineMode() {
        if (_offlineMode.value) return
        reconnectJob?.cancel()
        client.disconnect()
        _offlineMode.value = true
        lastProcessedEventSeq = 0
        _combatLog.value = emptyList()
        _myClientId.value = "offline-local"
        _myCredits.value = offlineEngine.getCredits()
        _roomState.value = offlineEngine.buildRoomState()
        _liveFrame.value = offlineEngine.buildLiveFrame()
        _connectionStatus.value = ConnectionStatus.Connected
        _toastMessage.value = "Modo offline activo (créditos locales independientes)"
        offlineJob?.cancel()
        offlineJob = viewModelScope.launch {
            while (_offlineMode.value) {
                delay(33L)
                offlineEngine.step(0.033f)
                val frame = offlineEngine.buildLiveFrame()
                val room = offlineEngine.buildRoomState()
                _liveFrame.value = frame
                _roomState.value = room
                _myCredits.value = offlineEngine.getCredits()
                if (_showAiOverlay.value) {
                    _aiOverlay.value = offlineEngine.getAiTelemetryOverlay()
                }
                handleFrameEvents(frame)
            }
        }
    }

    fun exitOfflineMode() {
        if (!_offlineMode.value) return
        offlineJob?.cancel()
        offlineJob = null
        _offlineMode.value = false
        lastProcessedEventSeq = 0
        _combatLog.value = emptyList()
        _myClientId.value = null
        reconnectAttempt = 0
        _toastMessage.value = "Volviendo al servidor online..."
        connectNow()
    }

    private fun scheduleReconnect() {
        reconnectJob?.cancel()
        val delayMs = minOf(12_000L, 1_500L * (1L shl reconnectAttempt.coerceAtMost(3)))
        reconnectAttempt += 1
        reconnectJob = viewModelScope.launch {
            delay(delayMs)
            connectNow()
        }
    }

    suspend fun testServerUrl(rawUrl: String): HealthCheckResult =
        kotlinx.coroutines.withContext(Dispatchers.IO) {
            client.probeHealth(rawUrl)
        }

    fun applyServerUrl(rawUrl: String): Result<String> {
        val result = configStore.saveCustomServerUrl(rawUrl)
        result.onSuccess { cleanUrl ->
            reconnectAttempt = 0
            _serverUrl.value = cleanUrl
            connectNow()
        }
        return result
    }

    fun resetServerUrl() {
        reconnectAttempt = 0
        _serverUrl.value = configStore.resetToDefault()
        connectNow()
    }

    fun setFocusedSoldier(id: Int) {
        _focusedSoldierId.value = id
    }

    fun toggleMute() {
        val next = !_muted.value
        _muted.value = next
        soundEngine.muted = next
    }

    fun clearToast() {
        _toastMessage.value = null
    }

    fun setGraphicsQuality(quality: GraphicsQuality) {
        _graphicsQuality.value = quality
        configStore.saveGraphicsQuality(quality)
        soundEngine.playUiClick()
        _toastMessage.value = "Calidad 3D: ${quality.labelEs}"
    }

    fun cycleGraphicsQuality() {
        setGraphicsQuality(_graphicsQuality.value.next())
    }

    fun sendStartRound() {
        soundEngine.playRoundStart()
        if (_offlineMode.value) {
            offlineEngine.startMatch()
            _roomState.value = offlineEngine.buildRoomState()
            return
        }
        client.send(JSONObject().put("type", "race:start"))
    }

    fun sendNextRound() {
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            offlineEngine.resetRound(keepLobby = false)
            _roomState.value = offlineEngine.buildRoomState()
            _liveFrame.value = offlineEngine.buildLiveFrame()
            return
        }
        client.send(JSONObject().put("type", "race:next_round"))
    }

    fun sendSetSpeed(speed: Int) {
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            offlineEngine.setSimSpeed(speed)
            _roomState.value = offlineEngine.buildRoomState()
            return
        }
        client.send(JSONObject().put("type", "race:controls").put("simSpeed", speed))
    }

    fun sendConfigureMap(mapKey: String) {
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            offlineEngine.setMap(mapKey)
            _roomState.value = offlineEngine.buildRoomState()
            _liveFrame.value = offlineEngine.buildLiveFrame()
            return
        }
        client.send(JSONObject().put("type", "room:config").put("arenaMapKey", mapKey))
    }

    fun sendConfigureSubMode(subMode: String) {
        soundEngine.playUiClick()
        if (_offlineMode.value) return
        client.send(JSONObject().put("type", "room:config").put("arenaSubMode", subMode))
    }

    fun sendConfigureTeamCount(teamCount: Int) {
        val clean = teamCount.coerceIn(2, 6)
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            offlineEngine.setTeamCount(clean)
            _myCredits.value = offlineEngine.getCredits()
            _roomState.value = offlineEngine.buildRoomState()
            val frame = offlineEngine.buildLiveFrame()
            _liveFrame.value = frame
            if (frame.soldiers.isNotEmpty() && frame.soldiers.none { it.id == _focusedSoldierId.value }) {
                _focusedSoldierId.value = frame.soldiers.first().id
            }
            return
        }
        client.send(JSONObject().put("type", "room:config").put("teamCount", clean))
    }

    fun sendToggleWeather() {
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            offlineEngine.toggleWeather()
            _roomState.value = offlineEngine.buildRoomState()
            return
        }
        val next = if (_roomState.value.weather == "dry") "wet" else "dry"
        client.send(JSONObject().put("type", "room:config").put("weather", next))
    }

    fun sendPlaceBet(teamIdx: Int, amount: Int) {
        soundEngine.playBetConfirm()
        if (_offlineMode.value) {
            val err = offlineEngine.placeBet(teamIdx, amount)
            if (err != null) _toastMessage.value = err
            _myCredits.value = offlineEngine.getCredits()
            _roomState.value = offlineEngine.buildRoomState()
            return
        }
        client.send(
            JSONObject()
                .put("type", "bet:place")
                .put("carIndex", teamIdx)
                .put("amount", amount)
        )
    }

    fun sendCancelBet() {
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            offlineEngine.cancelBet()
            _myCredits.value = offlineEngine.getCredits()
            _roomState.value = offlineEngine.buildRoomState()
            return
        }
        client.send(JSONObject().put("type", "bet:cancel"))
    }

    fun sendClaimBonus() {
        soundEngine.playBetConfirm()
        if (_offlineMode.value) {
            _toastMessage.value = offlineEngine.claimBonus()
            _myCredits.value = offlineEngine.getCredits()
            _roomState.value = offlineEngine.buildRoomState()
            return
        }
        client.send(JSONObject().put("type", "user:claim_bonus"))
    }

    fun sendJoinRoom(code: String) {
        soundEngine.playUiClick()
        client.send(JSONObject().put("type", "room:join").put("roomCode", code.trim().uppercase()))
    }

    fun sendCreatePrivateRoom(
        mapKey: String,
        subMode: String = "rookie",
        teamCount: Int = _roomState.value.teamCount
    ) {
        soundEngine.playUiClick()
        client.send(
            JSONObject()
                .put("type", "room:create")
                .put("arenaMapKey", mapKey)
                .put("arenaSubMode", subMode)
                .put("teamCount", teamCount.coerceIn(2, 6))
                .put("weather", _roomState.value.weather)
        )
    }

    fun sendStartTraining(targetRounds: Int) {
        soundEngine.playRoundStart()
        client.send(JSONObject().put("type", "arena:start_training").put("targetRounds", targetRounds))
    }

    fun sendStopTraining() {
        soundEngine.playUiClick()
        client.send(JSONObject().put("type", "arena:stop_training"))
    }

    fun sendResetEvolution() {
        soundEngine.playUiClick()
        client.send(JSONObject().put("type", "evo:reset"))
    }

    fun dismissTrainingReport() {
        _trainingReport.value = null
    }

    fun sendSetMatchMode(mode: String) {
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            offlineEngine.setMatchMode(mode)
            _roomState.value = offlineEngine.buildRoomState()
            _liveFrame.value = offlineEngine.buildLiveFrame()
            return
        }
        client.setMatchMode(mode)
    }

    fun sendPlaceSideBet(market: String, selection: String, amount: Int) {
        soundEngine.playBetConfirm()
        if (_offlineMode.value) {
            _toastMessage.value = "Apuestas secundarias disponibles en modo online."
            return
        }
        client.placeSideBet(market, selection, amount)
    }

    fun sendUpdateSquadProfile(profile: SquadCustomProfile) {
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            offlineEngine.updateSquadProfile(profile)
            _roomState.value = offlineEngine.buildRoomState()
            _liveFrame.value = offlineEngine.buildLiveFrame()
            _toastMessage.value = "Escuadrón actualizado localmente"
            return
        }
        client.updateSquadProfile(profile)
    }

    fun sendResetSquadProfiles() {
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            offlineEngine.resetSquadProfiles()
            _roomState.value = offlineEngine.buildRoomState()
            _liveFrame.value = offlineEngine.buildLiveFrame()
            _toastMessage.value = "Escuadrones restaurados"
            return
        }
        client.resetSquadProfiles()
    }

    fun sendSaveGenerationSnapshot(label: String? = null) {
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            _toastMessage.value = "Bóveda de generaciones disponible en modo online."
            return
        }
        client.saveGenerationSnapshot(label)
    }

    fun sendStartGenerationDuel(snapshotAId: String, snapshotBId: String) {
        soundEngine.playRoundStart()
        if (_offlineMode.value) {
            _toastMessage.value = "Duelos entre generaciones disponibles en modo online."
            return
        }
        client.startGenerationDuel(snapshotAId, snapshotBId)
    }

    fun sendStopGenerationDuel() {
        soundEngine.playUiClick()
        if (_offlineMode.value) return
        client.stopGenerationDuel()
    }

    fun toggleAiOverlay() {
        val next = !_showAiOverlay.value
        _showAiOverlay.value = next
        soundEngine.playUiClick()
        if (_offlineMode.value) {
            _aiOverlay.value = if (next) offlineEngine.getAiTelemetryOverlay() else null
            return
        }
        if (!next) _aiOverlay.value = null
        client.setAiOverlay(next)
    }

    fun requestProgression() {
        if (_offlineMode.value) return
        client.requestProgression()
    }

    fun sendClaimMission(missionId: String) {
        soundEngine.playBetConfirm()
        if (_offlineMode.value) return
        client.claimMission(missionId)
    }

    fun sendClaimAchievement(achievementId: String) {
        soundEngine.playBetConfirm()
        if (_offlineMode.value) return
        client.claimAchievement(achievementId)
    }

    fun clearCombatLog() {
        _combatLog.value = emptyList()
    }

    fun updateNickname(rawName: String) {
        val clean = rawName.trim().take(24)
        if (clean.isEmpty()) return
        configStore.saveGuestNickname(clean)
        _guestNickname.value = clean
        val payload = JSONObject()
            .put("type", "auth:guest")
            .put("nickname", clean)
        configStore.getGuestSessionId()?.let { payload.put("guestSessionId", it) }
        client.send(payload)
        _toastMessage.value = "Apodo actualizado: $clean"
    }

    fun sendLogoutAndResetGuest() {
        client.send(JSONObject().put("type", "auth:logout"))
        _toastMessage.value = "Sesión reiniciada"
        connectNow()
    }

    fun refreshPublicSummary() {
        val url = _serverUrl.value
        _loadingSummary.value = true
        viewModelScope.launch(Dispatchers.IO) {
            val res = client.fetchPublicSummary(url)
            res.onSuccess { data ->
                _publicSummary.value = data
            }.onFailure { err ->
                _toastMessage.value = err.message ?: "No se pudo cargar el historial"
            }
            _loadingSummary.value = false
        }
    }

    override fun onOpen() {
        reconnectAttempt = 0
        _connectionStatus.value = ConnectionStatus.Connected
        val guestPayload = JSONObject()
            .put("type", "auth:guest")
            .put("nickname", configStore.getGuestNickname())
        configStore.getGuestSessionId()?.let { guestPayload.put("guestSessionId", it) }
        client.send(guestPayload)
    }

    override fun onMessage(json: JSONObject) {
        when (json.optString("type")) {
            "ws:connected" -> {
                _myClientId.value = json.optString("clientId")
            }
            "auth:ok" -> {
                val sid = json.optString("guestSessionId")
                if (sid.isNotBlank()) configStore.saveGuestSessionId(sid)
                if (json.has("credits")) _myCredits.value = json.optInt("credits", _myCredits.value)
            }
            "user:credits" -> {
                if (json.has("credits")) _myCredits.value = json.optInt("credits", _myCredits.value)
            }
            "user:bonus_claimed" -> {
                if (json.has("credits")) _myCredits.value = json.optInt("credits", _myCredits.value)
                _toastMessage.value = "+500 créditos añadidos"
            }
            "room:state" -> {
                val st = json.optJSONObject("state") ?: return
                val decoded = ArenaProtocolDecoder.decodeRoomState(st)
                _roomState.value = decoded
                soundEngine.wetWeather = decoded.weather == "wet"
                if (decoded.arenaFitnessHistory.isNotEmpty()) {
                    _fitnessHistory.value = decoded.arenaFitnessHistory
                }
                val cid = _myClientId.value
                if (cid != null) {
                    decoded.participants.find { it.clientId == cid }?.let {
                        _myCredits.value = it.credits
                    }
                }
            }
            "arena:training_progress" -> {
                val pts = ArenaProtocolDecoder.decodeFitnessHistory(json.optJSONArray("historyPoints"))
                if (pts.isNotEmpty()) {
                    val merged = (_fitnessHistory.value + pts).takeLast(250)
                    _fitnessHistory.value = merged
                }
                val tb = json.optJSONObject("trainingBatch")
                if (tb != null) {
                    _roomState.value = _roomState.value.copy(
                        trainingActive = tb.optBoolean("active", false),
                        trainingCompletedRounds = tb.optInt("completedRounds", 0),
                        trainingTargetRounds = tb.optInt("targetRounds", 0)
                    )
                }
            }
            "arena:training_completed" -> {
                val reportObj = json.optJSONObject("report")
                if (reportObj != null) {
                    _trainingReport.value = ArenaProtocolDecoder.decodeTrainingReport(reportObj)
                    soundEngine.playVictory()
                }
            }
            "race:finished" -> {
                soundEngine.playVictory()
                refreshPublicSummary()
            }
            "arena:soldiers_init" -> {
                lastProcessedEventSeq = 0
                val initFrame = ArenaProtocolDecoder.decodeSoldiersInit(json)
                _liveFrame.value = initFrame
                if (initFrame.soldiers.isNotEmpty() && initFrame.soldiers.none { it.id == _focusedSoldierId.value }) {
                    _focusedSoldierId.value = initFrame.soldiers.first().id
                }
            }
            "arena:frame" -> {
                val prevDoors = _liveFrame.value.doors
                val decoded = ArenaProtocolDecoder.decodeCompactFrame(json, prevDoors)
                _liveFrame.value = decoded
                decoded.objectives?.let { obj ->
                    _roomState.value = _roomState.value.copy(objectives = obj)
                }
                if (decoded.events.isNotEmpty() && decoded.events.maxOf { it.seq } < lastProcessedEventSeq) {
                    lastProcessedEventSeq = 0
                }
                handleFrameEvents(decoded)
            }
            "room:live_odds" -> {
                val oddsObj = json.optJSONObject("liveOdds") ?: json
                val decodedOdds = ArenaProtocolDecoder.decodeLiveOdds(oddsObj)
                _roomState.value = _roomState.value.copy(liveOdds = decodedOdds)
            }
            "user:progression" -> {
                val pObj = json.optJSONObject("progression") ?: return
                _progression.value = ArenaProtocolDecoder.decodeProgression(pObj)
            }
            "arena:ai_overlay" -> {
                val ovObj = json.optJSONObject("overlay") ?: json
                _aiOverlay.value = ArenaProtocolDecoder.decodeAiOverlay(ovObj)
            }
            "arena:duel_completed" -> {
                val resObj = json.optJSONObject("result") ?: return
                val res = ArenaProtocolDecoder.decodeDuelResult(resObj)
                _roomState.value = _roomState.value.copy(lastDuelResult = res)
                val winLabel = when (res.winnerSide) {
                    "A" -> res.snapshotALabel
                    "B" -> res.snapshotBLabel
                    else -> "Empate"
                }
                _toastMessage.value = "Duelo IA finalizado: $winLabel"
            }
            "error" -> {
                val err = json.optString("message", "Error del servidor")
                _toastMessage.value = err
            }
        }
    }

    private fun handleFrameEvents(decoded: ArenaLiveFrame) {
        val playAudio = _roomState.value.simSpeed <= 4 && _roomState.value.phase == "RACING"
        val newLogs = mutableListOf<CombatLogItem>()
        for (ev in decoded.events) {
            if (ev.seq <= lastProcessedEventSeq) continue
            lastProcessedEventSeq = ev.seq
            val logEntry = formatCombatLogEvent(ev, decoded.elapsedMs)
            if (logEntry != null) newLogs.add(logEntry)
            if (playAudio) {
                when (ev.kind) {
                    "explosion", "claymore_trip" -> soundEngine.playExplosion(heavy = ev.radius >= 85f)
                    "flash" -> soundEngine.playExplosion(heavy = false)
                    "door_breach", "streak_juggernaut" -> soundEngine.playBreach()
                    "shield_block", "trophy_intercept" -> soundEngine.playShieldPing()
                    "grenade" -> soundEngine.playGrenadeThrow()
                    "smoke", "streak_smoke_mortar" -> soundEngine.playSmoke()
                    "emp" -> soundEngine.playEmp()
                    "melee" -> soundEngine.playMelee()
                    "streak_drone", "streak_sentry", "streak_supply", "streak_jammer",
                    "streak_kamikaze", "streak_swarm", "streak_trophy", "streak_claymore" -> soundEngine.playDroneDeploy()
                    "streak_napalm", "streak_airstrike" -> soundEngine.playExplosion(heavy = true)
                    "reload" -> soundEngine.playReload()
                    "kill" -> soundEngine.playKill()
                    "heal", "revive", "bandage", "streak_medic", "streak_reinforce" -> soundEngine.playHeal()
                }
            }
        }
        if (newLogs.isNotEmpty()) {
            _combatLog.value = (newLogs.reversed() + _combatLog.value).take(80)
        }
        if (playAudio) {
            val shooter = decoded.soldiers.firstOrNull { it.firing }
            if (shooter != null) {
                soundEngine.playShot(shooter.role, shooter.weaponId)
            }
        }
    }

    private fun formatCombatLogEvent(ev: ArenaEventSnap, elapsedMs: Long): CombatLogItem? {
        val teamCode = _roomState.value.squadsMeta.find { it.index == ev.team }?.code ?: "E${ev.team + 1}"
        val (cat, txt) = when (ev.kind) {
            "kill" -> "kills" to "$teamCode confirmó baja"
            "downed" -> "kills" to "$teamCode abatió a un operador"
            "revive" -> "cqb" to "$teamCode reanimó a un aliado"
            "bandage" -> "cqb" to "$teamCode vendó una herida"
            "door_peek" -> "cqb" to "$teamCode asomó una puerta"
            "door_open" -> "cqb" to "$teamCode abrió una puerta"
            "door_breach" -> "cqb" to "$teamCode brechó una puerta"
            "shield_block" -> "cqb" to "Escudo balístico absorbió impacto"
            "explosion" -> "kills" to "Detonación explosiva"
            "flash" -> "cqb" to "Flashbang detonada"
            "smoke" -> "cqb" to "Cortina de humo desplegada"
            "emp" -> "streaks" to "Pulso PEM detonado"
            "streak_drone" -> "streaks" to "$teamCode desplegó dron táctico"
            "streak_airstrike" -> "streaks" to "$teamCode pidió ataque aéreo"
            "streak_sentry" -> "streaks" to "$teamCode desplegó torreta"
            "streak_supply" -> "streaks" to "$teamCode lanzó suministros"
            "streak_jammer" -> "streaks" to "$teamCode activó inhibidor PEM"
            "streak_smoke_mortar" -> "streaks" to "$teamCode lanzó mortero de humo"
            "streak_napalm" -> "streaks" to "$teamCode desató mortero de napalm"
            "streak_trophy" -> "streaks" to "$teamCode desplegó sistema Trophy"
            "streak_kamikaze" -> "streaks" to "$teamCode lanzó dron kamikaze"
            "streak_swarm" -> "streaks" to "$teamCode desplegó enjambre de drones"
            "streak_medic" -> "streaks" to "$teamCode colocó médico de campo"
            "streak_claymore" -> "streaks" to "$teamCode armó mina Claymore láser"
            "streak_juggernaut" -> "streaks" to "$teamCode activó blindaje Juggernaut"
            "streak_reinforce" -> "streaks" to "$teamCode llamó refuerzos"
            "trophy_intercept" -> "streaks" to "Sistema Trophy interceptó granada"
            "claymore_trip" -> "kills" to "Mina Claymore detonó por láser"
            "destroy" -> "cqb" to "Estructura u objeto destruido"
            "melee" -> "kills" to "Impacto cuerpo a cuerpo"
            else -> return null
        }
        return CombatLogItem(
            id = nextLogId++,
            elapsedMs = elapsedMs,
            kind = ev.kind,
            category = cat,
            team = ev.team,
            text = txt
        )
    }

    override fun onClosed(reason: String) {
        if (_offlineMode.value) return
        _connectionStatus.value = ConnectionStatus.Error(reason)
        scheduleReconnect()
    }

    override fun onFailure(error: String) {
        if (_offlineMode.value) return
        _connectionStatus.value = ConnectionStatus.Error(error)
        scheduleReconnect()
    }

    override fun onCleared() {
        offlineJob?.cancel()
        reconnectJob?.cancel()
        client.disconnect()
        soundEngine.release()
        super.onCleared()
    }
}
