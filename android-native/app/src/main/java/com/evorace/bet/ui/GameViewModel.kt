package com.evorace.bet.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.evorace.bet.audio.ArenaSoundEngine
import com.evorace.bet.data.ArenaLiveFrame
import com.evorace.bet.data.ArenaProtocolDecoder
import com.evorace.bet.data.ConnectionStatus
import com.evorace.bet.data.EvoRaceClient
import com.evorace.bet.data.HealthCheckResult
import com.evorace.bet.data.RoomUiState
import com.evorace.bet.data.ServerConfigStore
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
    private val soundEngine = ArenaSoundEngine()
    private val client = EvoRaceClient(this)

    private val _serverUrl = MutableStateFlow(configStore.getActiveServerUrl())
    val serverUrl: StateFlow<String> = _serverUrl.asStateFlow()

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

    private var reconnectJob: Job? = null
    private var reconnectAttempt = 0
    private var lastProcessedEventSeq = 0

    init {
        connectNow()
    }

    fun connectNow() {
        reconnectJob?.cancel()
        _connectionStatus.value = ConnectionStatus.Connecting
        client.connect(_serverUrl.value)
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

    fun sendStartRound() {
        client.send(JSONObject().put("type", "race:start"))
    }

    fun sendNextRound() {
        client.send(JSONObject().put("type", "race:next_round"))
    }

    fun sendSetSpeed(speed: Int) {
        client.send(JSONObject().put("type", "race:controls").put("simSpeed", speed))
    }

    fun sendConfigureMap(mapKey: String) {
        client.send(JSONObject().put("type", "room:config").put("arenaMapKey", mapKey))
    }

    fun sendToggleWeather() {
        val next = if (_roomState.value.weather == "dry") "wet" else "dry"
        client.send(JSONObject().put("type", "room:config").put("weather", next))
    }

    fun sendPlaceBet(teamIdx: Int, amount: Int) {
        client.send(
            JSONObject()
                .put("type", "bet:place")
                .put("carIndex", teamIdx)
                .put("amount", amount)
        )
    }

    fun sendCancelBet() {
        client.send(JSONObject().put("type", "bet:cancel"))
    }

    fun sendClaimBonus() {
        client.send(JSONObject().put("type", "user:claim_bonus"))
    }

    fun sendJoinRoom(code: String) {
        client.send(JSONObject().put("type", "room:join").put("roomCode", code.trim().uppercase()))
    }

    fun sendCreatePrivateRoom(mapKey: String) {
        client.send(
            JSONObject()
                .put("type", "room:create")
                .put("arenaMapKey", mapKey)
                .put("arenaSubMode", "rookie")
                .put("weather", _roomState.value.weather)
        )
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
            "room:state" -> {
                val st = json.optJSONObject("state") ?: return
                _roomState.value = ArenaProtocolDecoder.decodeRoomState(st)
                val cid = _myClientId.value
                if (cid != null) {
                    _roomState.value.participants.find { it.clientId == cid }?.let {
                        _myCredits.value = it.credits
                    }
                }
            }
            "arena:soldiers_init" -> {
                lastProcessedEventSeq = 0
                _liveFrame.value = ArenaProtocolDecoder.decodeSoldiersInit(json)
            }
            "arena:frame" -> {
                val prevDoors = _liveFrame.value.doors
                val decoded = ArenaProtocolDecoder.decodeCompactFrame(json, prevDoors)
                _liveFrame.value = decoded
                if (_roomState.value.simSpeed <= 4 && _roomState.value.phase == "RACING") {
                    for (ev in decoded.events) {
                        if (ev.seq <= lastProcessedEventSeq) continue
                        lastProcessedEventSeq = ev.seq
                        when (ev.kind) {
                            "explosion", "flash" -> soundEngine.playExplosion()
                            "door_breach" -> soundEngine.playBreach()
                            "shield_block" -> soundEngine.playShieldPing()
                        }
                    }
                    if (decoded.soldiers.any { it.firing }) {
                        soundEngine.playShot(decoded.soldiers.any { it.firing && it.role == "sniper" })
                    }
                }
            }
            "error" -> {
                val err = json.optString("message", "Error del servidor")
                _toastMessage.value = err
            }
        }
    }

    override fun onClosed(reason: String) {
        _connectionStatus.value = ConnectionStatus.Error(reason)
        scheduleReconnect()
    }

    override fun onFailure(error: String) {
        _connectionStatus.value = ConnectionStatus.Error(error)
        scheduleReconnect()
    }

    override fun onCleared() {
        reconnectJob?.cancel()
        client.disconnect()
        soundEngine.release()
        super.onCleared()
    }
}
