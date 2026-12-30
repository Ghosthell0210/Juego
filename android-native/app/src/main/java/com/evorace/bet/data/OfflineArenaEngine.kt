package com.evorace.bet.data

import android.content.Context
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/**
 * Lightweight native Kotlin offline arena simulator powering 2D Canvas and 3D Vulkan/GL views
 * without requiring network access. Uses isolated SharedPreferences credits (evorace_offline_prefs).
 */
class OfflineArenaEngine(private val store: OfflineArenaStore) {
    constructor(context: Context) : this(SharedPrefsOfflineArenaStore(context))

    private var credits: Int = store.getInt("credits", 1000).coerceAtLeast(0)
    private var generation: Int = store.getInt("generation", 1).coerceAtLeast(1)
    private var mapKey: String = store.getString("map_key", "bunker")
    private var weather: String = store.getString("weather", "dry")
    private var teamCount: Int = clampTeamCount(store.getInt("team_count", 3))
    private val obstacleHp = HashMap<Int, Int>()
    private val destroyedObstacleIds = HashSet<Int>()
    private var simSpeed: Int = 1
    private var phase: String = "LOBBY"
    private var seed: Int = 4201
    private var elapsedSec: Float = 0f
    private var zoneRadius: Float = 960f
    private var nextEventSeq: Int = 1
    private var nextProjId: Int = 1
    private var nextDroneId: Int = 1
    private var nextDeployableId: Int = 1
    private var nextSmokeId: Int = 1
    private var nextStrikeId: Int = 1
    private var nextFireId: Int = 1
    private var betTeam: Int? = null
    private var betAmount: Int = 0
    private var lastFinish: RaceFinishInfo? = null
    private var reinforcedTeams = mutableSetOf<Int>()
    private var matchMode: String = "elimination"
    private var squadProfiles: MutableMap<Int, SquadCustomProfile> = mutableMapOf()
    private var tournament: TournamentBracket? = null
    private var objectives: MatchObjectiveState? = null
    private var dominationScoreAccum: FloatArray = FloatArray(6)
    private var firstBloodTeam: Int = -1
    private var firstBloodSoldierId: Int = -1
    private var prevLiveProbs: DoubleArray = DoubleArray(6) { 0.33 }
    private var liveOddsSnapshot: LiveOddsSnapshot? = null
    private var liveOddsTickCounter: Int = 0

    private val mapW = 1600f
    private val mapH = 1000f
    private val navCellSize = 40f
    private val navCols = 40
    private val navRows = 25
    private val influenceHeat = FloatArray(navCols * navRows)
    private var currentMap: ArenaMapInfo = buildMap(mapKey, seed)

    private class SimSoldier(
        val id: Int,
        val team: Int,
        val role: String,
        val weaponId: String,
        var x: Float,
        var y: Float,
        var angle: Float,
        var hp: Int,
        val maxHp: Int,
        var armor: Int,
        var alive: Boolean = true,
        var ammo: Int = 30,
        var maxAmmo: Int = 30,
        var fireCd: Float = 0f,
        var firingTimer: Float = 0f,
        var reloadTimer: Float = 0f,
        var healTimer: Float = 0f,
        var juggernautTimer: Float = 0f,
        var opticKind: String = "holo",
        var kills: Int = 0,
        var streak: Int = 0,
        var lastStreak: String? = null,
        var damageDealt: Int = 0,
        var vx: Float = 0f,
        var vy: Float = 0f,
        var suppression: Float = 0f,
        var inCover: Boolean = false,
        var aiming: Boolean = false,
        var crouching: Boolean = false,
        var aiState: String = "advance",
        var tacticalAction: String = "none",
        var kickTimer: Float = 0f,
        var grenadeCd: Float = 2.0f,
        var fragGrenades: Int = 1,
        var smokeGrenades: Int = 1,
        var lastEnemyId: Int = -1,
        var lastEnemyX: Float = 800f,
        var lastEnemyY: Float = 500f,
        var lastEnemyTime: Float = -99f
    )

    private class SimProj(
        val id: Int,
        val ownerId: Int,
        val team: Int,
        var x: Float,
        var y: Float,
        var vx: Float,
        var vy: Float,
        val damage: Int,
        var life: Float,
        val kind: String = "bullet",
        val grenadeType: String? = null,
        val blastRadius: Float = 0f
    )

    private class SimDoor(
        val id: Int,
        val x: Float,
        val y: Float,
        val length: Float,
        val baseAngle: Float,
        val swingDir: Int,
        var state: String = "closed",
        var openAngle: Float = 0f,
        var targetAngle: Float = 0f,
        var hp: Int = 120
    )

    private data class ContactMemory(
        val enemyId: Int,
        val x: Float,
        val y: Float,
        val vx: Float,
        val vy: Float,
        val seenAt: Float,
        val deliveredAt: Float = seenAt,
        val lastKnownHpRatio: Float = 1f,
        val source: String = "direct",
        val reportedById: Int = -1
    )

    private class SquadBlackboard {
        val contacts = HashMap<Int, ContactMemory>()
        var focusEnemyId: Int = -1
        var focusX: Float = 0f
        var focusY: Float = 0f
        var woundedAlly: SimSoldier? = null
        var suppressorId: Int = -1
        var flankerId: Int = -1
        var breacherId: Int = -1
        var breachDoorId: Int = -1
    }

    private class SimDrone(
        val id: Int,
        val ownerId: Int,
        val team: Int,
        val kind: String,
        var x: Float,
        var y: Float,
        var angle: Float,
        var hp: Int,
        val maxHp: Int,
        var ttl: Float,
        var fireCd: Float = 0.4f,
        var firingTimer: Float = 0f,
        var orbitPhase: Float = 0f
    )

    private class SimDeployable(
        val id: Int,
        val ownerId: Int,
        val team: Int,
        val kind: String,
        val x: Float,
        val y: Float,
        var angle: Float,
        var ttl: Float,
        var cd: Float = 0.5f,
        var usesLeft: Int = 3,
        var armTimer: Float = 0.6f,
        var activeTimer: Float = 0f
    )

    private class SimSmoke(
        val id: Int,
        val x: Float,
        val y: Float,
        val radius: Float,
        var ttl: Float
    )

    private class SimStrike(
        val id: Int,
        val ownerId: Int,
        val team: Int,
        val kind: String,
        val startX: Float,
        val startY: Float,
        val endX: Float,
        val endY: Float,
        val radius: Float,
        var timer: Float = 1.6f,
        var phase: String = "warning",
        var dropped: Boolean = false
    )

    private class SimFireZone(
        val id: Int,
        val ownerId: Int,
        val team: Int,
        val x: Float,
        val y: Float,
        val radius: Float,
        var ttl: Float,
        var tickCd: Float = 0.45f
    )

    private val soldiers = mutableListOf<SimSoldier>()
    private val projs = mutableListOf<SimProj>()
    private val drones = mutableListOf<SimDrone>()
    private val deployables = mutableListOf<SimDeployable>()
    private val smokes = mutableListOf<SimSmoke>()
    private val strikes = mutableListOf<SimStrike>()
    private val fireZones = mutableListOf<SimFireZone>()
    private val doors = mutableListOf<SimDoor>()
    private val squadBlackboards = Array(6) { SquadBlackboard() }
    private val events = mutableListOf<ArenaEventSnap>()
    private val rng = Random(System.currentTimeMillis())

    private data class WeaponSpecOffline(
        val id: String,
        val wClass: String,
        val damage: Int,
        val fireRate: Float,
        val speed: Float,
        val spread: Float,
        val ammo: Int,
        val pellets: Int = 1,
        val blastRadius: Float = 0f
    )

    companion object {
        private const val SQUAD_RADIO_RANGE = 520f
        private const val SQUAD_RADIO_DELAY = 0.25f
        private const val RECON_SCAN_RADIUS = 420f
        private const val EMP_JAMMER_RADIUS = 220f
        private val TIER_1 = listOf("recon_drone", "claymore_mine", "smoke_mortar", "supply_drop")
        private val TIER_2 = listOf("hunter_drone", "trophy_system", "kamikaze_drone", "field_medic", "sentry_turret", "emp_jammer")
        private val TIER_3 = listOf("airstrike", "napalm_mortar", "drone_swarm", "juggernaut", "reinforcement")
        private val ROLE_PATTERN = arrayOf("assault", "sniper", "medic", "cqb", "assault")
        private val ROLE_WEAPONS_OFFLINE = mapOf(
            "assault" to listOf("mk18", "m4a1", "hk416", "scar_h", "fal", "ak103", "famas", "m249", "pkm"),
            "sniper" to listOf("m24", "mk14", "sr25", "vss", "awm", "barrett"),
            "medic" to listOf("mp5", "vector", "ump45", "mp7", "g36c", "usp45", "deagle"),
            "cqb" to listOf("m870", "saiga12", "aa12", "mpx", "p90", "m32")
        )
        private val WEAPON_SPECS_OFFLINE = mapOf(
            "mk18" to WeaponSpecOffline("mk18", "carbine", 11, 0.19f, 680f, 0.13f, 30),
            "m4a1" to WeaponSpecOffline("m4a1", "carbine", 11, 0.21f, 700f, 0.11f, 30),
            "hk416" to WeaponSpecOffline("hk416", "carbine", 12, 0.20f, 710f, 0.10f, 30),
            "g36c" to WeaponSpecOffline("g36c", "carbine", 11, 0.19f, 690f, 0.12f, 30),
            "scar_h" to WeaponSpecOffline("scar_h", "battle_rifle", 17, 0.30f, 760f, 0.09f, 20),
            "fal" to WeaponSpecOffline("fal", "battle_rifle", 18, 0.32f, 780f, 0.10f, 20),
            "ak103" to WeaponSpecOffline("ak103", "rifle", 13, 0.24f, 720f, 0.12f, 30),
            "famas" to WeaponSpecOffline("famas", "rifle", 11, 0.17f, 705f, 0.13f, 25),
            "m249" to WeaponSpecOffline("m249", "lmg", 10, 0.16f, 690f, 0.16f, 80),
            "pkm" to WeaponSpecOffline("pkm", "lmg", 13, 0.20f, 720f, 0.15f, 75),
            "mk14" to WeaponSpecOffline("mk14", "dmr", 21, 0.42f, 820f, 0.06f, 14),
            "sr25" to WeaponSpecOffline("sr25", "dmr", 20, 0.39f, 820f, 0.05f, 15),
            "vss" to WeaponSpecOffline("vss", "dmr", 17, 0.28f, 740f, 0.05f, 20),
            "m24" to WeaponSpecOffline("m24", "sniper", 30, 0.90f, 920f, 0.03f, 5),
            "awm" to WeaponSpecOffline("awm", "sniper", 32, 0.96f, 940f, 0.025f, 5),
            "barrett" to WeaponSpecOffline("barrett", "sniper", 42, 1.25f, 980f, 0.02f, 5),
            "m870" to WeaponSpecOffline("m870", "shotgun", 7, 0.56f, 600f, 0.32f, 8, pellets = 6),
            "saiga12" to WeaponSpecOffline("saiga12", "shotgun", 6, 0.38f, 595f, 0.30f, 8, pellets = 5),
            "aa12" to WeaponSpecOffline("aa12", "shotgun", 5, 0.28f, 580f, 0.34f, 20, pellets = 4),
            "mpx" to WeaponSpecOffline("mpx", "smg", 9, 0.14f, 635f, 0.14f, 30),
            "p90" to WeaponSpecOffline("p90", "smg", 8, 0.14f, 640f, 0.15f, 50),
            "mp5" to WeaponSpecOffline("mp5", "smg", 8, 0.15f, 620f, 0.16f, 32),
            "vector" to WeaponSpecOffline("vector", "smg", 7, 0.12f, 610f, 0.18f, 30),
            "ump45" to WeaponSpecOffline("ump45", "smg", 10, 0.19f, 610f, 0.14f, 25),
            "mp7" to WeaponSpecOffline("mp7", "smg", 8, 0.13f, 650f, 0.15f, 40),
            "usp45" to WeaponSpecOffline("usp45", "pistol", 11, 0.26f, 575f, 0.13f, 12),
            "deagle" to WeaponSpecOffline("deagle", "pistol", 16, 0.42f, 660f, 0.10f, 8),
            "m32" to WeaponSpecOffline("m32", "launcher", 38, 1.15f, 440f, 0.08f, 6, pellets = 1, blastRadius = 88f)
        )
    }

    init {
        resetRound(keepLobby = true)
    }

    fun getCredits(): Int = credits

    fun startMatch() {
        if (phase == "LOBBY") {
            phase = "RACING"
            lastFinish = null
        }
    }

    fun setSimSpeed(speed: Int) {
        simSpeed = when (speed) {
            2 -> 2
            4 -> 4
            else -> 1
        }
    }

    fun setMap(key: String) {
        mapKey = key
        store.putString("map_key", key)
        resetRound(keepLobby = phase == "LOBBY")
    }

    fun setTeamCount(count: Int) {
        val next = clampTeamCount(count)
        if (next == teamCount) return
        teamCount = next
        store.putInt("team_count", teamCount)
        if (phase == "LOBBY" && betTeam != null && betTeam!! >= teamCount) {
            credits += betAmount
            betTeam = null
            betAmount = 0
            store.putInt("credits", credits)
        }
        resetRound(keepLobby = phase == "LOBBY")
    }

    fun toggleWeather() {
        weather = if (weather == "dry") "wet" else "dry"
        store.putString("weather", weather)
    }

    fun getMatchMode(): String = matchMode

    fun setMatchMode(mode: String) {
        val next = when (mode) {
            "domination", "demolition", "tournament" -> mode
            else -> "elimination"
        }
        if (next == matchMode) return
        matchMode = next
        if (next == "demolition" && teamCount != 2) {
            teamCount = 2
            store.putInt("team_count", teamCount)
        }
        tournament = if (next == "tournament") buildOfflineTournament(teamCount) else null
        resetRound(keepLobby = phase == "LOBBY")
    }

    fun updateSquadProfile(profile: SquadCustomProfile) {
        val safeIdx = profile.index.coerceIn(0, 5)
        val cleanName = profile.name?.replace(Regex("[^\\w\\sáéíóúñÁÉÍÓÚÑ-]"), "")?.trim()?.take(18)
        val pal = SQUAD_COLOR_PALETTE.find { it.colorHex.equals(profile.colorHex, ignoreCase = true) }
        val cleanSlots = profile.slots.take(5).map { slot ->
            SquadSlotLoadout(
                weaponId = slot.weaponId?.takeIf { WEAPON_SPECS_OFFLINE.containsKey(it) },
                ammoType = slot.ammoType?.takeIf { it == "fmj" || it == "ap" || it == "jhp" }
            )
        }
        squadProfiles[safeIdx] = SquadCustomProfile(
            index = safeIdx,
            name = cleanName?.takeIf { it.isNotEmpty() },
            colorHex = pal?.colorHex,
            accentHex = pal?.accentHex,
            slots = cleanSlots
        )
        if (phase == "LOBBY") {
            resetRound(keepLobby = true)
        }
    }

    fun resetSquadProfiles() {
        squadProfiles.clear()
        if (phase == "LOBBY") {
            resetRound(keepLobby = true)
        }
    }

    private fun getEffectiveSquadsMeta(): List<SquadMeta> {
        val activeTeams = if (matchMode == "tournament" && tournament != null) 2 else teamCount
        val base = squadsForTeamCount(activeTeams)
        return base.map { sq ->
            val p = squadProfiles[sq.index]
            if (p == null) sq
            else sq.copy(
                name = p.name ?: sq.name,
                colorHex = p.colorHex ?: sq.colorHex,
                accentHex = p.accentHex ?: sq.accentHex
            )
        }
    }

    private fun buildOfflineTournament(teams: Int): TournamentBracket {
        val count = clampTeamCount(teams)
        val slots = MutableList(1) { 1 }.let {
            var size = 2
            while (size < count) size *= 2
            size
        }
        val seedList = (0 until slots).map { if (it < count) it else -1 }
        val matches = mutableListOf<TournamentMatch>()
        var round = 1
        var roundCount = slots / 2
        for (i in 0 until roundCount) {
            val a = seedList[i * 2]
            val b = seedList[i * 2 + 1]
            val isBye = a == -1 || b == -1
            matches += TournamentMatch(
                matchId = "r${round}_m${i + 1}",
                round = round,
                slot = i,
                teamA = a,
                teamB = b,
                winnerTeam = if (isBye) max(a, b) else -1,
                status = if (isBye) "bye" else "pending"
            )
        }
        while (roundCount > 1) {
            round += 1
            roundCount /= 2
            for (i in 0 until roundCount) {
                matches += TournamentMatch(
                    matchId = "r${round}_m${i + 1}",
                    round = round,
                    slot = i,
                    teamA = -1,
                    teamB = -1,
                    winnerTeam = -1,
                    status = "pending"
                )
            }
        }
        val bracket = TournamentBracket(
            active = true,
            totalTeams = count,
            currentRound = 1,
            activeMatchId = null,
            championTeam = -1,
            matches = matches
        )
        return resolveOfflineTournamentNext(bracket)
    }

    private fun resolveOfflineTournamentNext(bracket: TournamentBracket): TournamentBracket {
        val list = bracket.matches.toMutableList()
        // Propagate done/bye winners forward
        val maxRound = list.maxOfOrNull { it.round } ?: 1
        for (r in 1 until maxRound) {
            val rMatches = list.filter { it.round == r }.sortedBy { it.slot }
            rMatches.forEach { m ->
                if (m.status == "done" || m.status == "bye") {
                    val nextSlot = m.slot / 2
                    val nextIdx = list.indexOfFirst { it.round == r + 1 && it.slot == nextSlot }
                    if (nextIdx >= 0) {
                        val nextM = list[nextIdx]
                        list[nextIdx] = if (m.slot % 2 == 0) nextM.copy(teamA = m.winnerTeam) else nextM.copy(teamB = m.winnerTeam)
                    }
                }
            }
        }
        val nextActiveIdx = list.indexOfFirst { it.status == "pending" && it.teamA >= 0 && it.teamB >= 0 }
        if (nextActiveIdx >= 0) {
            val m = list[nextActiveIdx]
            list[nextActiveIdx] = m.copy(status = "active")
            return bracket.copy(active = true, currentRound = m.round, activeMatchId = m.matchId, matches = list)
        }
        val finalMatch = list.maxByOrNull { it.round }
        val champ = finalMatch?.winnerTeam ?: -1
        return bracket.copy(active = champ < 0, currentRound = maxRound, activeMatchId = null, championTeam = champ, matches = list)
    }

    private fun buildInitialOfflineObjectives(activeTeams: Int): MatchObjectiveState {
        return when (matchMode) {
            "domination" -> MatchObjectiveState(
                mode = "domination",
                targetScore = 100,
                teamScores = List(activeTeams) { 0 },
                zones = listOf(
                    CaptureZoneSnapshot(0, "A", mapW * 0.25f, mapH * 0.50f, 76f, -1, 0f, -1, false),
                    CaptureZoneSnapshot(1, "B", mapW * 0.50f, mapH * 0.50f, 82f, -1, 0f, -1, false),
                    CaptureZoneSnapshot(2, "C", mapW * 0.75f, mapH * 0.50f, 76f, -1, 0f, -1, false)
                ),
                bomb = null,
                firstBloodTeam = -1,
                firstBloodSoldierId = -1
            )
            "demolition" -> MatchObjectiveState(
                mode = "demolition",
                targetScore = 1,
                teamScores = List(activeTeams) { 0 },
                zones = emptyList(),
                bomb = BombObjectiveSnapshot(
                    phase = "idle",
                    attackerTeam = 0,
                    defenderTeam = 1,
                    carrierId = -1,
                    x = mapW * 0.22f,
                    y = mapH * 0.50f,
                    siteLabel = "",
                    timer = 0f,
                    maxTimer = 18f,
                    defuseProgress = 0f,
                    sites = listOf(
                        BombSiteDef("A", mapW * 0.72f, mapH * 0.28f, 62f),
                        BombSiteDef("B", mapW * 0.72f, mapH * 0.72f, 62f)
                    )
                ),
                firstBloodTeam = -1,
                firstBloodSoldierId = -1
            )
            else -> MatchObjectiveState(
                mode = matchMode,
                targetScore = 0,
                teamScores = List(activeTeams) { 0 },
                zones = emptyList(),
                bomb = null,
                firstBloodTeam = -1,
                firstBloodSoldierId = -1
            )
        }
    }

    fun getAiTelemetryOverlay(): AiTelemetryOverlay {
        val cols = 20
        val rows = 13
        val heat = MutableList(cols * rows) { 0 }
        val maxVal = influenceHeat.maxOrNull()?.coerceAtLeast(1f) ?: 1f
        for (r in 0 until rows) {
            for (c in 0 until cols) {
                val srcC = ((c + 0.5f) / cols * navCols).toInt().coerceIn(0, navCols - 1)
                val srcR = ((r + 0.5f) / rows * navRows).toInt().coerceIn(0, navRows - 1)
                val v = (influenceHeat[srcR * navCols + srcC] / maxVal * 100f).toInt().coerceIn(0, 100)
                heat[r * cols + c] = v
            }
        }
        val activeTeams = if (matchMode == "tournament") 2 else teamCount
        val bbs = (0 until activeTeams).map { t ->
            val bb = squadBlackboards[t]
            AiBlackboardEntry(
                team = t,
                focusTargetId = bb.focusEnemyId,
                suppressorId = bb.suppressorId,
                flankerId = bb.flankerId,
                breacherId = bb.breacherId,
                breachDoorId = bb.breachDoorId,
                woundedAllyId = bb.woundedAlly?.id ?: -1,
                downedAllyId = -1,
                hasRecon = drones.any { it.team == t && it.kind == "recon" },
                contactCount = bb.contacts.size
            )
        }
        return AiTelemetryOverlay(cols, rows, heat, bbs, System.currentTimeMillis())
    }

    fun placeBet(teamIdx: Int, amount: Int): String? {
        if (phase != "LOBBY") return "Solo puedes apostar en el lobby offline."
        if (teamIdx !in 0 until teamCount || amount <= 0) return "Apuesta inválida."
        betTeam?.let { credits += betAmount }
        val clamped = min(credits, amount)
        if (clamped <= 0) return "Sin créditos offline suficientes."
        credits -= clamped
        betTeam = teamIdx
        betAmount = clamped
        store.putInt("credits", credits)
        return null
    }

    fun cancelBet() {
        if (phase == "LOBBY" && betTeam != null) {
            credits += betAmount
            betTeam = null
            betAmount = 0
            store.putInt("credits", credits)
        }
    }

    fun claimBonus(): String {
        return if (credits < 200) {
            credits = 1000
            store.putInt("credits", credits)
            "Créditos offline recargados a 1000 cr."
        } else {
            "Recarga offline disponible al bajar de 200 cr."
        }
    }

    private fun decayInfluence(dt: Float) {
        val factor = exp(-0.22f * dt)
        for (i in influenceHeat.indices) {
            val v = influenceHeat[i] * factor
            influenceHeat[i] = if (v < 0.01f) 0f else v
        }
    }

    private fun stampInfluence(x: Float, y: Float, radius: Float, amount: Float) {
        val minC = max(0, floor((x - radius) / navCellSize).toInt())
        val maxC = min(navCols - 1, floor((x + radius) / navCellSize).toInt())
        val minR = max(0, floor((y - radius) / navCellSize).toInt())
        val maxR = min(navRows - 1, floor((y + radius) / navCellSize).toInt())
        val rSq = radius * radius
        for (r in minR..maxR) {
            val cy = (r + 0.5f) * navCellSize
            for (c in minC..maxC) {
                val cx = (c + 0.5f) * navCellSize
                val dx = cx - x
                val dy = cy - y
                val dSq = dx * dx + dy * dy
                if (dSq <= rSq) {
                    val falloff = 1f - hypot(dx, dy) / max(1f, radius)
                    val idx = r * navCols + c
                    influenceHeat[idx] = min(12f, influenceHeat[idx] + amount * (0.35f + 0.65f * falloff))
                }
            }
        }
    }

    private fun getInfluenceAt(x: Float, y: Float): Float {
        val c = floor(x / navCellSize).toInt().coerceIn(0, navCols - 1)
        val r = floor(y / navCellSize).toInt().coerceIn(0, navRows - 1)
        return influenceHeat[r * navCols + c]
    }

    private fun findObstacleAt(x: Float, y: Float, pad: Float = 0f): ArenaObstacle? {
        for (ob in currentMap.obstacles) {
            if (ob.id in destroyedObstacleIds) continue
            if (x >= ob.x - pad && x <= ob.x + ob.w + pad && y >= ob.y - pad && y <= ob.y + ob.h + pad) {
                return ob
            }
        }
        return null
    }

    private fun pointInsideObstacle(x: Float, y: Float, pad: Float = 14f): Boolean =
        findObstacleAt(x, y, pad) != null

    private fun obstacleMaxHp(ob: ArenaObstacle): Int = when (ob.kind) {
        "barrel" -> 30
        "crate" -> 65
        "cover" -> 95
        else -> -1
    }

    private fun resetObstacleState() {
        obstacleHp.clear()
        destroyedObstacleIds.clear()
        for (ob in currentMap.obstacles) {
            val maxHp = obstacleMaxHp(ob)
            if (maxHp > 0) obstacleHp[ob.id] = maxHp
        }
    }

    private fun damageObstacle(ob: ArenaObstacle, dmg: Int, ownerId: Int, team: Int) {
        if (dmg <= 0 || ob.id in destroyedObstacleIds) return
        val curHp = obstacleHp[ob.id] ?: return
        val nextHp = curHp - dmg
        obstacleHp[ob.id] = nextHp
        if (nextHp <= 0) {
            destroyedObstacleIds.add(ob.id)
            val cx = ob.x + ob.w * 0.5f
            val cy = ob.y + ob.h * 0.5f
            pushEvent("destroy", cx, cy, team, max(ob.w, ob.h), ownerId, ob.id)
            if (ob.kind == "barrel") {
                explodeAt(ownerId, team, cx, cy, 105f, 44)
            }
        }
    }

    private fun segmentIntersectsRect(
        x1: Float, y1: Float, x2: Float, y2: Float,
        rx: Float, ry: Float, rw: Float, rh: Float
    ): Boolean {
        var t0 = 0f
        var t1 = 1f
        val dx = x2 - x1
        val dy = y2 - y1
        val p = floatArrayOf(-dx, dx, -dy, dy)
        val q = floatArrayOf(x1 - rx, rx + rw - x1, y1 - ry, ry + rh - y1)
        for (i in 0 until 4) {
            if (kotlin.math.abs(p[i]) < 1e-6f) {
                if (q[i] < 0f) return false
            } else {
                val t = q[i] / p[i]
                if (p[i] < 0f) {
                    if (t > t1) return false
                    if (t > t0) t0 = t
                } else {
                    if (t < t0) return false
                    if (t < t1) t1 = t
                }
            }
        }
        return t0 <= t1
    }

    private fun doorSegment(d: SimDoor): FloatArray {
        val ang = d.baseAngle + d.swingDir * d.openAngle * (PI.toFloat() * 0.56f)
        return floatArrayOf(d.x, d.y, d.x + cos(ang) * d.length, d.y + sin(ang) * d.length)
    }

    private fun segmentsCross(ax: Float, ay: Float, bx: Float, by: Float, cx: Float, cy: Float, dx: Float, dy: Float): Boolean {
        val rdx = bx - ax
        val rdy = by - ay
        val sdx = dx - cx
        val sdy = dy - cy
        val denom = rdx * sdy - rdy * sdx
        if (kotlin.math.abs(denom) < 1e-5f) return false
        val qpx = cx - ax
        val qpy = cy - ay
        val t = (qpx * sdy - qpy * sdx) / denom
        val u = (qpx * rdy - qpy * rdx) / denom
        return t in 0f..1f && u in 0f..1f
    }

    private fun hasLineOfSight(x1: Float, y1: Float, x2: Float, y2: Float): Boolean {
        for (ob in currentMap.obstacles) {
            if (ob.id in destroyedObstacleIds || ob.kind == "cover") continue
            if (segmentIntersectsRect(x1, y1, x2, y2, ob.x, ob.y, ob.w, ob.h)) return false
        }
        for (d in doors) {
            if (d.state == "open" || d.state == "breached" || d.openAngle >= 0.45f) continue
            val seg = doorSegment(d)
            if (segmentsCross(x1, y1, x2, y2, seg[0], seg[1], seg[2], seg[3])) return false
        }
        for (sm in smokes) {
            val l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1)
            if (l2 > 1f) {
                val t = (((sm.x - x1) * (x2 - x1) + (sm.y - y1) * (y2 - y1)) / l2).coerceIn(0f, 1f)
                val px = x1 + t * (x2 - x1)
                val py = y1 + t * (y2 - y1)
                if (hypot(px - sm.x, py - sm.y) <= sm.radius * 0.85f) return false
            }
        }
        return true
    }

    private fun findBestCoverNear(sx: Float, sy: Float, threatX: Float, threatY: Float): Pair<Float, Float>? {
        var bestX = 0f
        var bestY = 0f
        var bestScore = -1e9f
        var found = false
        for (ob in currentMap.obstacles) {
            if (ob.id in destroyedObstacleIds || ob.kind == "barrel") continue
            val cx = ob.x + ob.w * 0.5f
            val cy = ob.y + ob.h * 0.5f
            if (hypot(cx - sx, cy - sy) > 320f) continue
            val awayX = cx - threatX
            val awayY = cy - threatY
            val len = hypot(awayX, awayY).coerceAtLeast(1f)
            val nx = awayX / len
            val ny = awayY / len
            val px = (cx + nx * (ob.w * 0.5f + 24f)).coerceIn(40f, mapW - 40f)
            val py = (cy + ny * (ob.h * 0.5f + 24f)).coerceIn(40f, mapH - 40f)
            if (pointInsideObstacle(px, py, 14f)) continue
            val blocksLoS = segmentIntersectsRect(px, py, threatX, threatY, ob.x, ob.y, ob.w, ob.h)
            val score = (if (blocksLoS) 120f else -20f) - hypot(px - sx, py - sy) * 0.55f - getInfluenceAt(px, py) * 18f
            if (score > bestScore) {
                bestScore = score
                bestX = px
                bestY = py
                found = true
            }
        }
        return if (found) bestX to bestY else null
    }

    private fun findFlankPoint(sx: Float, sy: Float, tx: Float, ty: Float, flankSide: Int): Pair<Float, Float> {
        val dx = tx - sx
        val dy = ty - sy
        val dist = hypot(dx, dy).coerceAtLeast(1f)
        val ux = dx / dist
        val uy = dy / dist
        val px = -uy * flankSide
        val py = ux * flankSide
        var bestX = tx
        var bestY = ty
        var bestScore = -1e9f
        for (scale in floatArrayOf(1.0f, 1.35f, 0.7f, -0.95f)) {
            val lat = dist.coerceIn(120f, 260f) * scale
            val cx = (tx - ux * 110f + px * lat).coerceIn(55f, mapW - 55f)
            val cy = (ty - uy * 110f + py * lat).coerceIn(55f, mapH - 55f)
            if (pointInsideObstacle(cx, cy, 16f)) continue
            val sc = 100f - getInfluenceAt(cx, cy) * 22f
            if (sc > bestScore) {
                bestScore = sc
                bestX = cx
                bestY = cy
            }
        }
        return bestX to bestY
    }

    private fun buildBalancedSpawns(count: Int): List<List<Pair<Float, Float>>> {
        val cX = mapW * 0.5f
        val cY = mapH * 0.5f
        fun aimCenter(cx: Float, cy: Float) = Triple(cx, cy, atan2(cY - cy, cX - cx))
        val anchors = when (count) {
            2 -> listOf(aimCenter(235f, 205f), aimCenter(1365f, 815f))
            3 -> listOf(
                Triple(235f, 205f, 0.52f),
                Triple(1365f, 205f, PI.toFloat() - 0.52f),
                Triple(800f, 860f, -PI.toFloat() * 0.5f)
            )
            4 -> listOf(
                aimCenter(235f, 200f),
                aimCenter(1365f, 200f),
                aimCenter(1365f, 825f),
                aimCenter(235f, 825f)
            )
            5 -> listOf(
                aimCenter(220f, 195f),
                aimCenter(1380f, 195f),
                aimCenter(1495f, 535f),
                aimCenter(800f, 870f),
                aimCenter(105f, 535f)
            )
            else -> listOf(
                aimCenter(220f, 190f),
                aimCenter(1380f, 190f),
                aimCenter(1505f, 500f),
                aimCenter(1380f, 825f),
                aimCenter(220f, 825f),
                aimCenter(95f, 500f)
            )
        }
        val offsets = arrayOf(
            18f to -34f,
            18f to 34f,
            -26f to 0f,
            -12f to -48f,
            36f to 0f
        )
        return anchors.map { (ax, ay, ang) ->
            val fx = cos(ang)
            val fy = sin(ang)
            val sx = -fy
            val sy = fx
            offsets.map { (fwd, side) ->
                var px = (ax + fx * fwd + sx * side).coerceIn(55f, mapW - 55f)
                var py = (ay + fy * fwd + sy * side).coerceIn(55f, mapH - 55f)
                if (pointInsideObstacle(px, py, 20f)) {
                    for (r in intArrayOf(34, 62, 92)) {
                        var fixed = false
                        for (k in 0 until 8) {
                            val a = k * (PI.toFloat() / 4f)
                            val nx = (px + cos(a) * r).coerceIn(55f, mapW - 55f)
                            val ny = (py + sin(a) * r).coerceIn(55f, mapH - 55f)
                            if (!pointInsideObstacle(nx, ny, 20f)) {
                                px = nx
                                py = ny
                                fixed = true
                                break
                            }
                        }
                        if (fixed) break
                    }
                }
                px to py
            }
        }
    }

    fun resetRound(keepLobby: Boolean = false) {
        seed = 1000 + rng.nextInt(8999)
        currentMap = buildMap(mapKey, seed)
        resetObstacleState()
        soldiers.clear()
        projs.clear()
        drones.clear()
        deployables.clear()
        smokes.clear()
        strikes.clear()
        fireZones.clear()
        doors.clear()
        currentMap.doors.forEach { d ->
            doors.add(SimDoor(d.id, d.x, d.y, d.length, d.baseAngle, d.swingDir, d.state, d.openAngle, d.openAngle))
        }
        squadBlackboards.forEach { bb ->
            bb.contacts.clear()
            bb.focusEnemyId = -1
            bb.focusX = 0f
            bb.focusY = 0f
            bb.woundedAlly = null
            bb.suppressorId = -1
            bb.flankerId = -1
            bb.breacherId = -1
            bb.breachDoorId = -1
        }
        influenceHeat.fill(0f)
        events.clear()
        reinforcedTeams.clear()
        dominationScoreAccum.fill(0f)
        firstBloodTeam = -1
        firstBloodSoldierId = -1
        elapsedSec = 0f
        zoneRadius = 960f
        lastFinish = null
        liveOddsTickCounter = 0
        if (matchMode == "tournament" && (tournament == null || tournament?.championTeam ?: -1 >= 0)) {
            tournament = buildOfflineTournament(teamCount)
        }
        val activeTeams = when {
            matchMode == "demolition" -> 2
            matchMode == "tournament" -> 2
            else -> teamCount
        }
        objectives = buildInitialOfflineObjectives(activeTeams)
        phase = if (keepLobby) "LOBBY" else "RACING"

        val teamSpawns = buildBalancedSpawns(activeTeams)
        for (team in 0 until activeTeams) {
            val slotPositions = teamSpawns[team]
            val profile = squadProfiles[team]
            for (slot in 0 until 5) {
                val id = team * 5 + slot
                val (sx, sy) = slotPositions[slot]
                val role = ROLE_PATTERN[slot]
                val pool = ROLE_WEAPONS_OFFLINE[role] ?: listOf("m4a1")
                val overrideWeapon = profile?.slots?.getOrNull(slot)?.weaponId
                val chosenWeaponId = if (overrideWeapon != null && WEAPON_SPECS_OFFLINE.containsKey(overrideWeapon)) {
                    overrideWeapon
                } else {
                    pool[rng.nextInt(pool.size)]
                }
                val spec = WEAPON_SPECS_OFFLINE[chosenWeaponId] ?: WEAPON_SPECS_OFFLINE["m4a1"]!!
                val optic = when (spec.wClass) {
                    "sniper", "dmr" -> "scope"
                    "pistol", "launcher" -> "iron"
                    else -> if (rng.nextFloat() > 0.45f) "holo" else "acog"
                }
                val maxHp = if (role == "cqb") 120 else 100
                soldiers.add(
                    SimSoldier(
                        id = id,
                        team = team,
                        role = role,
                        weaponId = chosenWeaponId,
                        x = sx,
                        y = sy,
                        angle = atan2(mapH * 0.5f - sy, mapW * 0.5f - sx),
                        hp = maxHp,
                        maxHp = maxHp,
                        armor = if (role == "cqb") 75 else 50,
                        ammo = spec.ammo,
                        maxAmmo = spec.ammo,
                        opticKind = optic,
                        grenadeCd = 1.6f + rng.nextFloat() * 1.4f,
                        fragGrenades = if (role == "assault" || role == "cqb") 2 else 1,
                        smokeGrenades = if (role == "medic") 2 else 1
                    )
                )
            }
        }
    }

    fun step(dtBase: Float) {
        if (phase != "RACING") return
        val subSteps = simSpeed.coerceIn(1, 4)
        repeat(subSteps) {
            if (phase == "RACING") stepOnce(dtBase.coerceIn(0.01f, 0.05f))
        }
    }

    private fun pushEvent(kind: String, x: Float, y: Float, team: Int, radius: Float, actorId: Int = -1, targetId: Int = -1) {
        events.add(ArenaEventSnap(nextEventSeq++, kind, x, y, team, radius, actorId, targetId))
        if (events.size > 48) events.removeAt(0)
    }

    private fun stepOnce(dt: Float) {
        elapsedSec += dt
        decayInfluence(dt)
        for (fz in fireZones) {
            stampInfluence(fz.x, fz.y, fz.radius + 18f, 0.32f * dt * 10f)
        }
        val ringDelay = when (matchMode) {
            "domination" -> 95f
            "demolition" -> 75f
            else -> 18f
        }
        if (elapsedSec > ringDelay) {
            zoneRadius = max(130f, zoneRadius - dt * 11f)
        }

        for (d in doors) {
            if (kotlin.math.abs(d.targetAngle - d.openAngle) > 0.01f) {
                d.openAngle += (d.targetAngle - d.openAngle) * min(1f, dt * 6f)
            }
        }

        // Layer 2: Update Squad Blackboards (shared contacts, focus target, suppressor, flanker, breacher)
        for (t in 0 until teamCount) {
            val bb = squadBlackboards[t]
            bb.focusEnemyId = -1
            bb.focusX = 0f
            bb.focusY = 0f
            bb.woundedAlly = null
            bb.suppressorId = -1
            bb.flankerId = -1
            bb.breacherId = -1
            bb.breachDoorId = -1
            val memIt = bb.contacts.entries.iterator()
            while (memIt.hasNext()) {
                val entry = memIt.next()
                val en = soldiers.getOrNull(entry.key)
                if (en == null || !en.alive || elapsedSec - entry.value.seenAt > 6.5f) {
                    memIt.remove()
                }
            }
            var squadCx = 0f
            var squadCy = 0f
            var aliveCount = 0
            var lowestRatio = 0.78f
            for (sol in soldiers) {
                if (!sol.alive || sol.team != t) continue
                squadCx += sol.x
                squadCy += sol.y
                aliveCount++
                val ratio = sol.hp.toFloat() / sol.maxHp.toFloat()
                if (ratio < lowestRatio) {
                    lowestRatio = ratio
                    bb.woundedAlly = sol
                }
            }
            if (aliveCount > 0) {
                squadCx /= aliveCount
                squadCy /= aliveCount
                // Select focus strictly from valid contacts delivered to at least one alive team member
                var bestEnemyScore = -1e9f
                var bestContact: ContactMemory? = null
                for (mem in bb.contacts.values) {
                    val anyReceiver = soldiers.any { sol ->
                        sol.alive && sol.team == t && canSoldierReceiveContact(sol, mem, isPositionEmpJammed(sol.x, sol.y, t))
                    }
                    if (!anyReceiver) continue
                    val d = hypot(mem.x - squadCx, mem.y - squadCy)
                    val age = (elapsedSec - mem.seenAt).coerceAtLeast(0f)
                    val freshness = (1f - (age / 6.5f).coerceIn(0f, 1f)) * 20f
                    val sc = (1f - mem.lastKnownHpRatio) * 140f + freshness - d * 0.45f
                    if (sc > bestEnemyScore) {
                        bestEnemyScore = sc
                        bestContact = mem
                    }
                }
                if (bestContact != null) {
                    bb.focusEnemyId = bestContact.enemyId
                    bb.focusX = bestContact.x
                    bb.focusY = bestContact.y
                    val fxPos = bestContact.x
                    val fyPos = bestContact.y
                    val receivedIds = soldiers
                        .filter { sol ->
                            sol.alive && sol.team == t && canSoldierReceiveContact(sol, bestContact, isPositionEmpJammed(sol.x, sol.y, t))
                        }
                        .map { it.id }
                        .toSet()
                    var bestSupScore = -1e9f
                    var bestFlankScore = -1e9f
                    for (sol in soldiers) {
                        if (sol.id !in receivedIds) continue
                        val spec = WEAPON_SPECS_OFFLINE[sol.weaponId]
                        val hasLoS = hasLineOfSight(sol.x, sol.y, fxPos, fyPos)
                        val supScore = (if (spec?.wClass == "lmg") 95f else if (sol.role == "sniper") 55f else 30f) +
                            (if (hasLoS) 45f else 0f) + (if (sol.inCover) 22f else 0f)
                        if (supScore > bestSupScore) {
                            bestSupScore = supScore
                            bb.suppressorId = sol.id
                        }
                    }
                    for (sol in soldiers) {
                        if (sol.id !in receivedIds || sol.id == bb.suppressorId) continue
                        val flankScore = (if (sol.role == "cqb") 85f else if (sol.role == "assault") 50f else 15f) +
                            (sol.hp.toFloat() / sol.maxHp.toFloat()) * 45f -
                            hypot(sol.x - fxPos, sol.y - fyPos) * 0.08f
                        if (flankScore > bestFlankScore) {
                            bestFlankScore = flankScore
                            bb.flankerId = sol.id
                        }
                    }
                    var bestDoorScore = -1e9f
                    for (dr in doors) {
                        if (dr.state != "closed") continue
                        val seg = doorSegment(dr)
                        val dmx = (seg[0] + seg[2]) * 0.5f
                        val dmy = (seg[1] + seg[3]) * 0.5f
                        for (sol in soldiers) {
                            if (sol.id !in receivedIds) continue
                            val dDoor = hypot(sol.x - dmx, sol.y - dmy)
                            if (dDoor > 205f) continue
                            val crosses = segmentsCross(sol.x, sol.y, fxPos, fyPos, seg[0], seg[1], seg[2], seg[3])
                            val score = (if (crosses) 110f else 20f) - dDoor * 0.4f + (if (sol.role == "cqb") 35f else 0f)
                            if (score > bestDoorScore) {
                                bestDoorScore = score
                                bb.breacherId = sol.id
                                bb.breachDoorId = dr.id
                            }
                        }
                    }
                }
            }
        }

        // Layer 3 & 4: Soldier perception, contact memory, Utility AI, and GOAP actions
        val visionRange = if (weather == "wet") 480f else 680f
        for (s in soldiers) {
            if (!s.alive) continue
            s.fireCd = max(0f, s.fireCd - dt)
            s.firingTimer = max(0f, s.firingTimer - dt)
            s.healTimer = max(0f, s.healTimer - dt)
            s.juggernautTimer = max(0f, s.juggernautTimer - dt)
            s.kickTimer = max(0f, s.kickTimer - dt)
            s.grenadeCd = max(0f, s.grenadeCd - dt)
            s.suppression = max(0f, s.suppression - (if (s.inCover) 24f else 16f) * dt)

            // Storm ring damage
            val dCenter = hypot(s.x - mapW * 0.5f, s.y - mapH * 0.5f)
            if (dCenter > zoneRadius) {
                s.hp -= (if (rng.nextFloat() < dt * 2.5f) 3 else 0)
                if (s.hp <= 0) {
                    s.alive = false
                    stampInfluence(s.x, s.y, 120f, 3.2f)
                    pushEvent("kill", s.x, s.y, s.team, 24f, -1, s.id)
                    continue
                }
            }

            if (s.reloadTimer > 0f) {
                s.reloadTimer -= dt
                if (s.reloadTimer <= 0f) s.ammo = s.maxAmmo
            }

            // Check nearby cover
            var touchingCover = false
            for (ob in currentMap.obstacles) {
                if (ob.id in destroyedObstacleIds) continue
                val cx = s.x.coerceIn(ob.x, ob.x + ob.w)
                val cy = s.y.coerceIn(ob.y, ob.y + ob.h)
                if (hypot(s.x - cx, s.y - cy) < 28f && (ob.kind == "cover" || ob.kind == "crate" || ob.kind == "wall")) {
                    touchingCover = true
                    break
                }
            }
            s.inCover = touchingCover
            s.crouching = s.inCover && (s.hp < s.maxHp * 0.58f || s.suppression > 42f)

            val bb = squadBlackboards[s.team]
            var bestEnemy: SimSoldier? = null
            var bestEnemyDist = 1e9f
            var bestVisible = false
            for (en in soldiers) {
                if (!en.alive || en.team == s.team) continue
                val d = hypot(en.x - s.x, en.y - s.y)
                val vis = d <= visionRange && hasLineOfSight(s.x, s.y, en.x, en.y)
                if (vis) {
                    val prev = bb.contacts[en.id]
                    val keepRelayTime = if (prev != null && prev.source == "direct" && prev.reportedById == s.id) {
                        prev.deliveredAt
                    } else {
                        elapsedSec + SQUAD_RADIO_DELAY
                    }
                    bb.contacts[en.id] = ContactMemory(
                        en.id,
                        en.x,
                        en.y,
                        en.vx,
                        en.vy,
                        elapsedSec,
                        keepRelayTime,
                        en.hp.toFloat() / en.maxHp.coerceAtLeast(1).toFloat(),
                        "direct",
                        s.id
                    )
                    if (d < bestEnemyDist) {
                        bestEnemy = en
                        bestEnemyDist = d
                        bestVisible = true
                    }
                }
            }
            val receiverJammed = isPositionEmpJammed(s.x, s.y, s.team)
            if (bestEnemy != null && bestVisible) {
                s.lastEnemyId = bestEnemy.id
                s.lastEnemyX = bestEnemy.x
                s.lastEnemyY = bestEnemy.y
                s.lastEnemyTime = elapsedSec
            } else if (bb.contacts.isNotEmpty()) {
                val closestMem = bb.contacts.values
                    .filter { canSoldierReceiveContact(s, it, receiverJammed) }
                    .minByOrNull { hypot(it.x - s.x, it.y - s.y) }
                if (closestMem != null) {
                    s.lastEnemyId = closestMem.enemyId
                    s.lastEnemyX = closestMem.x
                    s.lastEnemyY = closestMem.y
                    s.lastEnemyTime = closestMem.seenAt
                } else {
                    s.lastEnemyId = -1
                    s.lastEnemyTime = -99f
                }
            } else {
                s.lastEnemyId = -1
                s.lastEnemyTime = -99f
            }

            val rawFocusContact = if (bb.focusEnemyId >= 0) bb.contacts[bb.focusEnemyId] else null
            val focusContact = if (rawFocusContact != null && canSoldierReceiveContact(s, rawFocusContact, receiverJammed)) rawFocusContact else null

            // GOAP Door Breach action (strictly gated on soldier having received the focus contact)
            var goapDoorPos: Pair<Float, Float>? = null
            if (focusContact != null && bb.breacherId == s.id && bb.breachDoorId >= 0) {
                var dr: SimDoor? = null
                for (di in doors.indices) {
                    val cand = doors[di]
                    if (cand.id == bb.breachDoorId && cand.state == "closed") {
                        dr = cand
                        break
                    }
                }
                if (dr != null) {
                    val seg = doorSegment(dr)
                    val mx = (seg[0] + seg[2]) * 0.5f
                    val my = (seg[1] + seg[3]) * 0.5f
                    val dd = hypot(s.x - mx, s.y - my)
                    goapDoorPos = mx to my
                    if (dd < 48f) {
                        if (s.role == "cqb" || s.role == "assault") {
                            dr.state = "open"
                            dr.targetAngle = 0.94f
                            dr.openAngle = max(dr.openAngle, 0.55f)
                            s.kickTimer = 0.35f
                            pushEvent("door_breach", mx, my, s.team, dr.length, s.id)
                        } else {
                            dr.state = "ajar"
                            dr.targetAngle = 0.85f
                            pushEvent("door_open", mx, my, s.team, dr.length, s.id)
                        }
                    }
                }
            }

            val hasMemory = focusContact != null || (s.lastEnemyId >= 0 && elapsedSec - s.lastEnemyTime <= 5.5f)
            val hasKnownTarget = (bestEnemy != null && bestVisible) || hasMemory
            val tx = when {
                bestEnemy != null && bestVisible -> bestEnemy.x
                focusContact != null -> focusContact.x
                hasMemory -> s.lastEnemyX
                else -> mapW * 0.5f
            }
            val ty = when {
                bestEnemy != null && bestVisible -> bestEnemy.y
                focusContact != null -> focusContact.y
                hasMemory -> s.lastEnemyY
                else -> mapH * 0.5f
            }
            val tDist = hypot(tx - s.x, ty - s.y).coerceAtLeast(1f)

            // GOAP Smoke Concealment & Cover-Flush Frag Grenade (only against visible or remembered contact)
            if (s.grenadeCd <= 0f) {
                if (s.smokeGrenades > 0 && !s.inCover && s.hp < s.maxHp * 0.52f && bestVisible) {
                    s.smokeGrenades -= 1
                    s.grenadeCd = 4.2f
                    val mx = (s.x + (tx - s.x) * 0.38f).coerceIn(50f, mapW - 50f)
                    val my = (s.y + (ty - s.y) * 0.38f).coerceIn(50f, mapH - 50f)
                    val ang = atan2(my - s.y, mx - s.x)
                    projs.add(SimProj(nextProjId++, s.id, s.team, s.x, s.y, cos(ang) * 260f, sin(ang) * 260f, 0, 0.85f, "grenade", "smoke", 75f))
                    pushEvent("grenade", s.x, s.y, s.team, 18f, s.id)
                } else if (s.fragGrenades > 0 && hasKnownTarget && tDist in 115f..340f && (!bestVisible || (bestEnemy?.inCover == true))) {
                    s.fragGrenades -= 1
                    s.grenadeCd = 4.6f
                    val ang = atan2(ty - s.y, tx - s.x)
                    val spd = (tDist / 0.95f).coerceIn(180f, 340f)
                    projs.add(SimProj(nextProjId++, s.id, s.team, s.x, s.y, cos(ang) * spd, sin(ang) * spd, 46, 0.95f, "grenade", "frag", 86f))
                    pushEvent("grenade", s.x, s.y, s.team, 18f, s.id)
                }
            }

            // Medic heal utility
            val wounded = bb.woundedAlly
            val wantsHealAlly = s.role == "medic" && wounded != null && wounded.id != s.id &&
                hypot(wounded.x - s.x, wounded.y - s.y) < 260f && s.hp > 40
            if (wantsHealAlly && wounded != null && hypot(wounded.x - s.x, wounded.y - s.y) < 64f && s.healTimer <= 0f) {
                wounded.hp = min(wounded.maxHp, wounded.hp + 20)
                wounded.healTimer = 0.7f
                s.healTimer = 1.6f
                pushEvent("heal", wounded.x, wounded.y, s.team, 28f, s.id, wounded.id)
            }

            // Utility AI intent selection
            val hpRatio = s.hp.toFloat() / s.maxHp.toFloat()
            val localHeat = getInfluenceAt(s.x, s.y)
            val needsCover = hpRatio < 0.45f || s.suppression > 60f || s.reloadTimer > 0f || localHeat > 3.2f
            val isFlanker = focusContact != null && bb.flankerId == s.id
            val isSuppressor = focusContact != null && bb.suppressorId == s.id

            var goalX = tx
            var goalY = ty
            when {
                wantsHealAlly && wounded != null -> {
                    s.aiState = "support"
                    goalX = wounded.x
                    goalY = wounded.y
                }
                goapDoorPos != null -> {
                    s.aiState = "breach"
                    goalX = goapDoorPos.first
                    goalY = goapDoorPos.second
                }
                needsCover -> {
                    s.aiState = "retreat"
                    val cov = findBestCoverNear(s.x, s.y, tx, ty)
                    if (cov != null) {
                        goalX = cov.first
                        goalY = cov.second
                    } else {
                        goalX = mapW * 0.5f
                        goalY = mapH * 0.5f
                    }
                }
                isFlanker -> {
                    s.aiState = "flank"
                    val side = if (s.id % 2 == 0) 1 else -1
                    val fl = findFlankPoint(s.x, s.y, tx, ty, side)
                    goalX = fl.first
                    goalY = fl.second
                }
                isSuppressor && s.inCover -> {
                    s.aiState = "hold_angle"
                    goalX = s.x
                    goalY = s.y
                }
                else -> {
                    s.aiState = if (bestVisible) "engage" else "advance"
                    val desired = if (s.role == "sniper") 400f else if (s.role == "cqb") 105f else 220f
                    if (tDist < desired - 24f) {
                        goalX = (s.x - (tx - s.x) / tDist * 80f).coerceIn(55f, mapW - 55f)
                        goalY = (s.y - (ty - s.y) / tDist * 80f).coerceIn(55f, mapH - 55f)
                    } else if (tDist <= desired + 30f && bestVisible) {
                        goalX = s.x - (ty - s.y) / tDist * 48f * sin(elapsedSec * 2.0f + s.id)
                        goalY = s.y + (tx - s.x) / tDist * 48f * sin(elapsedSec * 2.0f + s.id)
                    }
                }
            }

            if (dCenter > zoneRadius - 75f) {
                goalX = mapW * 0.5f
                goalY = mapH * 0.5f
            } else {
                // Objective-aware steering for domination & demolition
                val obj = objectives
                if (obj != null && matchMode == "domination" && !needsCover && !wantsHealAlly && !bestVisible) {
                    val targetZone = obj.zones.filter { it.ownerTeam != s.team }.minByOrNull { hypot(it.x - s.x, it.y - s.y) }
                    if (targetZone != null) {
                        goalX = targetZone.x
                        goalY = targetZone.y
                        s.aiState = "advance"
                    }
                } else if (obj?.bomb != null && matchMode == "demolition" && !needsCover && !wantsHealAlly) {
                    val b = obj.bomb
                    if (s.team == b.attackerTeam) {
                        if (b.phase == "idle" && !bestVisible) {
                            goalX = b.x
                            goalY = b.y
                        } else if (b.phase == "carried" && b.carrierId == s.id) {
                            val site = b.sites.minByOrNull { hypot(it.x - s.x, it.y - s.y) }
                            if (site != null) {
                                goalX = site.x
                                goalY = site.y
                            }
                        }
                    } else if (b.phase == "planted") {
                        goalX = b.x
                        goalY = b.y
                    }
                }
            }

            s.tacticalAction = when {
                s.kickTimer > 0f -> "kick_door"
                s.role == "cqb" -> "shield_advance"
                s.aiState == "hold_angle" -> "pie_corner"
                else -> "none"
            }

            val gdx = goalX - s.x
            val gdy = goalY - s.y
            val gDist = hypot(gdx, gdy)
            if (gDist > 8f) {
                var mx = gdx / gDist
                var my = gdy / gDist
                // Obstacle nudge around blocking walls
                val probeX = s.x + mx * 26f
                val probeY = s.y + my * 26f
                if (pointInsideObstacle(probeX, probeY, 12f)) {
                    val perpX = -my
                    val perpY = mx
                    val sign = if (!pointInsideObstacle(s.x + perpX * 28f, s.y + perpY * 28f, 12f)) 1f else -1f
                    mx = perpX * sign
                    my = perpY * sign
                }
                val spd = if (s.juggernautTimer > 0f) 66f else if (s.crouching) 72f else 94f
                s.vx = mx * spd
                s.vy = my * spd
                val nextX = (s.x + s.vx * dt).coerceIn(55f, mapW - 55f)
                val nextY = (s.y + s.vy * dt).coerceIn(55f, mapH - 55f)
                if (!pointInsideObstacle(nextX, s.y, 12f)) s.x = nextX
                if (!pointInsideObstacle(s.x, nextY, 12f)) s.y = nextY
            } else {
                s.vx = 0f
                s.vy = 0f
            }

            if (hasKnownTarget) {
                s.angle = atan2(ty - s.y, tx - s.x)
                s.aiming = bestVisible && s.reloadTimer <= 0f
                val canSuppress = isSuppressor && hasMemory && tDist < 620f && s.ammo > s.maxAmmo * 0.25f
                if (s.reloadTimer <= 0f && s.fireCd <= 0f && ((bestVisible && bestEnemyDist < 680f) || canSuppress)) {
                    val spec = WEAPON_SPECS_OFFLINE[s.weaponId] ?: WEAPON_SPECS_OFFLINE["m4a1"]!!
                    if (s.ammo <= 0) {
                        s.reloadTimer = if (spec.wClass == "lmg") 2.1f else 1.4f
                        pushEvent("reload", s.x, s.y, s.team, 12f, s.id, -1)
                    } else if (spec.wClass != "launcher" || tDist > 72f) {
                        s.ammo -= 1
                        s.firingTimer = 0.14f
                        s.fireCd = if (canSuppress && !bestVisible) spec.fireRate * 1.45f else spec.fireRate
                        stampInfluence(s.x, s.y, 130f, 0.45f)
                        val isRocket = spec.wClass == "launcher"
                        val pKind = when {
                            isRocket -> "rocket"
                            spec.pellets > 1 -> "pellet"
                            spec.wClass == "sniper" || spec.wClass == "dmr" -> "sniper"
                            else -> "bullet"
                        }
                        repeat(spec.pellets) {
                            val spread = (rng.nextFloat() - 0.5f) * spec.spread
                            val ang = s.angle + spread
                            projs.add(
                                SimProj(
                                    id = nextProjId++,
                                    ownerId = s.id,
                                    team = s.team,
                                    x = s.x + cos(ang) * 18f,
                                    y = s.y + sin(ang) * 18f,
                                    vx = cos(ang) * spec.speed,
                                    vy = sin(ang) * spec.speed,
                                    damage = spec.damage,
                                    life = if (isRocket) (tDist / spec.speed + 0.12f).coerceIn(0.25f, 1.35f) else 1.25f,
                                    kind = pKind,
                                    blastRadius = spec.blastRadius
                                )
                            )
                        }
                    }
                }
            } else {
                s.aiming = false
            }
        }

        stepProjectiles(dt)
        stepDrones(dt)
        stepDeployables(dt)
        stepStrikes(dt)
        stepFireZones(dt)
        smokes.forEach { it.ttl -= dt }
        smokes.removeAll { it.ttl <= 0f }

        val objWinner = stepObjectivesOffline(dt)
        if (objWinner != null) {
            finishRound(objWinner)
            return
        }

        liveOddsTickCounter += 1
        if (liveOddsTickCounter >= 12) {
            liveOddsTickCounter = 0
            updateOfflineLiveOdds()
        }

        // Check winner
        val aliveTeams = soldiers.filter { it.alive }.map { it.team }.distinct()
        val bombPlanted = objectives?.bomb?.phase == "planted"
        if (aliveTeams.size <= 1) {
            val winnerTeam = aliveTeams.firstOrNull() ?: 0
            if (matchMode == "demolition" && bombPlanted && winnerTeam == objectives?.bomb?.defenderTeam) {
                // Defenders must defuse the planted bomb first
            } else if (matchMode == "demolition" && bombPlanted && winnerTeam == objectives?.bomb?.attackerTeam) {
                finishRound(winnerTeam)
            } else if (!bombPlanted) {
                finishRound(winnerTeam)
            }
        }
    }

    private fun stepObjectivesOffline(dt: Float): Int? {
        val obj = objectives ?: return null
        if (matchMode == "domination") {
            val scores = obj.teamScores.toMutableList()
            val updatedZones = obj.zones.map { z ->
                val counts = mutableMapOf<Int, Int>()
                soldiers.forEach { s ->
                    if (s.alive && hypot(s.x - z.x, s.y - z.y) <= z.radius) {
                        counts[s.team] = (counts[s.team] ?: 0) + 1
                    }
                }
                val activeTeamsInZone = counts.keys.toList()
                val contested = activeTeamsInZone.size >= 2
                var owner = z.ownerTeam
                var prog = z.progress
                var capturing = -1
                if (!contested && activeTeamsInZone.size == 1) {
                    val t = activeTeamsInZone.first()
                    capturing = t
                    val rate = 22f + min(2, (counts[t] ?: 1) - 1) * 10f
                    if (owner == t) {
                        prog = min(100f, prog + rate * dt)
                    } else if (owner != -1) {
                        prog = max(0f, prog - rate * dt)
                        if (prog <= 0f) owner = -1
                    } else {
                        prog = min(100f, prog + rate * dt)
                        if (prog >= 100f) owner = t
                    }
                }
                if (owner in scores.indices) {
                    dominationScoreAccum[owner] += 1.6f * dt
                    while (dominationScoreAccum[owner] >= 1f) {
                        dominationScoreAccum[owner] -= 1f
                        scores[owner] += 1
                    }
                }
                z.copy(ownerTeam = owner, progress = prog, capturingTeam = capturing, contested = contested)
            }
            objectives = obj.copy(
                teamScores = scores,
                zones = updatedZones,
                firstBloodTeam = firstBloodTeam,
                firstBloodSoldierId = firstBloodSoldierId
            )
            val winTeam = scores.indexOfFirst { it >= obj.targetScore }
            if (winTeam >= 0) return winTeam
            return null
        }
        if (matchMode == "demolition" && obj.bomb != null) {
            var b = obj.bomb
            when (b.phase) {
                "idle" -> {
                    val picker = soldiers.firstOrNull {
                        it.alive && it.team == b.attackerTeam && hypot(it.x - b.x, it.y - b.y) <= 44f
                    }
                    if (picker != null) {
                        b = b.copy(phase = "carried", carrierId = picker.id, x = picker.x, y = picker.y)
                    }
                }
                "carried" -> {
                    val carrier = soldiers.find { it.id == b.carrierId && it.alive }
                    if (carrier == null) {
                        b = b.copy(phase = "idle", carrierId = -1)
                    } else {
                        b = b.copy(x = carrier.x, y = carrier.y)
                        val site = b.sites.firstOrNull { hypot(carrier.x - it.x, carrier.y - it.y) <= it.radius }
                        if (site != null) {
                            b = b.copy(
                                phase = "planted",
                                carrierId = -1,
                                x = site.x,
                                y = site.y,
                                siteLabel = site.label,
                                timer = b.maxTimer,
                                defuseProgress = 0f
                            )
                        }
                    }
                }
                "planted" -> {
                    val nextTimer = max(0f, b.timer - dt)
                    val defusing = soldiers.any {
                        it.alive && it.team == b.defenderTeam && hypot(it.x - b.x, it.y - b.y) <= 46f
                    }
                    val nextDefuse = if (defusing) min(1f, b.defuseProgress + dt / 3.2f) else max(0f, b.defuseProgress - dt * 0.35f)
                    if (nextDefuse >= 1f) {
                        b = b.copy(phase = "defused", timer = nextTimer, defuseProgress = 1f)
                        objectives = obj.copy(bomb = b, firstBloodTeam = firstBloodTeam, firstBloodSoldierId = firstBloodSoldierId)
                        return b.defenderTeam
                    }
                    if (nextTimer <= 0f) {
                        b = b.copy(phase = "detonated", timer = 0f, defuseProgress = nextDefuse)
                        explodeAt(-1, b.attackerTeam, b.x, b.y, 160f, 120)
                        objectives = obj.copy(bomb = b, firstBloodTeam = firstBloodTeam, firstBloodSoldierId = firstBloodSoldierId)
                        return b.attackerTeam
                    }
                    b = b.copy(timer = nextTimer, defuseProgress = nextDefuse)
                }
            }
            objectives = obj.copy(bomb = b, firstBloodTeam = firstBloodTeam, firstBloodSoldierId = firstBloodSoldierId)
        } else {
            objectives = obj.copy(firstBloodTeam = firstBloodTeam, firstBloodSoldierId = firstBloodSoldierId)
        }
        return null
    }

    private fun updateOfflineLiveOdds() {
        val activeTeams = if (matchMode == "tournament" || matchMode == "demolition") 2 else teamCount
        val weights = DoubleArray(activeTeams) { t ->
            val teamSoldiers = soldiers.filter { it.team == t }
            val aliveHp = teamSoldiers.filter { it.alive }.sumOf { it.hp }.toDouble()
            val scoreBonus = (objectives?.teamScores?.getOrNull(t) ?: 0) * 1.8
            (aliveHp * 0.8 + scoreBonus + 20.0).coerceAtLeast(1.0)
        }
        val total = weights.sum().coerceAtLeast(1.0)
        val teams = (0 until activeTeams).map { t ->
            val prob = (weights[t] / total).coerceIn(0.02, 0.98)
            val prev = prevLiveProbs[t]
            val trend = when {
                prob - prev > 0.015 -> "up"
                prev - prob > 0.015 -> "down"
                else -> "flat"
            }
            prevLiveProbs[t] = prob
            val odds = (0.94 / prob).coerceIn(1.08, 15.0)
            TeamLiveOdds(t, prob, kotlin.math.round(odds * 100.0) / 100.0, trend)
        }
        val maxProb = teams.maxOfOrNull { it.probability } ?: 0.5
        val bombSoon = objectives?.bomb?.let { it.phase == "planted" && it.timer < 5f } ?: false
        liveOddsSnapshot = LiveOddsSnapshot(
            locked = phase != "RACING" && phase != "LOBBY" && phase != "BETTING" || maxProb >= 0.94 || bombSoon,
            lockReason = when {
                bombSoon -> "Bomba crítica"
                maxProb >= 0.94 -> "Ventaja decisiva"
                else -> null
            },
            teams = teams,
            firstBloodOpen = firstBloodTeam < 0 && phase == "RACING",
            weaponClassOdds = mapOf("carbine" to 2.2, "rifle" to 2.8, "sniper" to 3.4, "shotgun" to 3.8, "smg" to 3.1, "lmg" to 4.2, "launcher" to 5.5),
            updatedAt = System.currentTimeMillis()
        )
    }

    private fun stepProjectiles(dt: Float) {
        val it = projs.iterator()
        while (it.hasNext()) {
            val p = it.next()
            p.x += p.vx * dt
            p.y += p.vy * dt
            if (p.kind == "grenade") {
                p.vx *= 0.96f
                p.vy *= 0.96f
            }
            p.life -= dt
            if (p.kind != "grenade") {
                val hitOb = findObstacleAt(p.x, p.y, 0f)
                if (hitOb != null) {
                    if (p.kind == "rocket" && p.blastRadius > 0f) {
                        explodeAt(p.ownerId, p.team, p.x.coerceIn(20f, mapW - 20f), p.y.coerceIn(20f, mapH - 20f), p.blastRadius, p.damage)
                    } else {
                        damageObstacle(hitOb, p.damage, p.ownerId, p.team)
                    }
                    it.remove()
                    continue
                }
            }
            if (p.life <= 0f || p.x < 0f || p.x > mapW || p.y < 0f || p.y > mapH) {
                if (p.kind == "grenade") {
                    val cx = p.x.coerceIn(24f, mapW - 24f)
                    val cy = p.y.coerceIn(24f, mapH - 24f)
                    if (p.grenadeType == "smoke") {
                        smokes.add(SimSmoke(nextSmokeId++, cx, cy, p.blastRadius, 7.5f))
                        pushEvent("smoke", cx, cy, p.team, p.blastRadius, p.ownerId)
                    } else {
                        explodeAt(p.ownerId, p.team, cx, cy, p.blastRadius, p.damage)
                    }
                } else if (p.kind == "rocket" && p.blastRadius > 0f) {
                    explodeAt(p.ownerId, p.team, p.x.coerceIn(20f, mapW - 20f), p.y.coerceIn(20f, mapH - 20f), p.blastRadius, p.damage)
                }
                it.remove()
                continue
            }
            if (p.kind == "grenade") continue
            // Hit check
            val victim = soldiers.firstOrNull { s ->
                s.alive && s.team != p.team && hypot(s.x - p.x, s.y - p.y) < (if (p.kind == "rocket") 24f else 19f)
            }
            if (victim != null) {
                if (p.kind == "rocket" && p.blastRadius > 0f) {
                    explodeAt(p.ownerId, p.team, p.x, p.y, p.blastRadius, p.damage)
                } else {
                    val dmg = if (victim.juggernautTimer > 0f) max(1, (p.damage * 0.6f).toInt()) else p.damage
                    applyDamage(p.ownerId, victim, dmg, p.x, p.y)
                }
                it.remove()
            }
        }
    }

    private fun applyDamage(attackerId: Int, victim: SimSoldier, amount: Int, x: Float, y: Float) {
        if (!victim.alive) return
        val attacker = soldiers.find { it.id == attackerId }
        victim.hp -= amount
        victim.suppression = min(100f, victim.suppression + 18f)
        attacker?.damageDealt = (attacker?.damageDealt ?: 0) + amount
        if (victim.hp <= 0) {
            victim.hp = 0
            victim.alive = false
            stampInfluence(x, y, 120f, 3.2f)
            pushEvent("kill", x, y, attacker?.team ?: victim.team, 28f, attackerId, victim.id)
            if (firstBloodTeam < 0 && attacker != null) {
                firstBloodTeam = attacker.team
                firstBloodSoldierId = attacker.id
            }
            if (attacker != null && attacker.alive) {
                attacker.kills += 1
                attacker.streak += 1
                if (attacker.streak >= 2) {
                    val chosen = pickKillstreak(attacker)
                    triggerKillstreak(attacker, chosen)
                }
            }
        }
    }

    private fun pickKillstreak(s: SimSoldier): String {
        val pool = when {
            s.streak <= 3 -> TIER_1
            s.streak <= 5 -> TIER_2
            else -> TIER_3
        }.filter { kind ->
            if (kind == s.lastStreak) return@filter false
            if (kind == "reinforcement" && reinforcedTeams.contains(s.team)) return@filter false
            true
        }
        val list = if (pool.isNotEmpty()) pool else TIER_1
        val pick = list[rng.nextInt(list.size)]
        s.lastStreak = pick
        return pick
    }

    private fun triggerKillstreak(s: SimSoldier, kind: String) {
        val enemy = findNearestEnemy(s.x, s.y, s.team)
        val tx = enemy?.x ?: mapW * 0.5f
        val ty = enemy?.y ?: mapH * 0.5f
        when (kind) {
            "recon_drone" -> {
                drones.add(SimDrone(nextDroneId++, s.id, s.team, "recon", s.x, s.y, s.angle, 65, 65, 16f))
                pushEvent("streak_drone", s.x, s.y, s.team, 48f, s.id)
            }
            "hunter_drone" -> {
                drones.add(SimDrone(nextDroneId++, s.id, s.team, "hunter", s.x, s.y, s.angle, 90, 90, 18f))
                pushEvent("streak_drone", s.x, s.y, s.team, 64f, s.id)
            }
            "kamikaze_drone" -> {
                drones.add(SimDrone(nextDroneId++, s.id, s.team, "kamikaze", s.x, s.y, s.angle, 40, 40, 12f))
                pushEvent("streak_kamikaze", s.x, s.y, s.team, 60f, s.id)
            }
            "drone_swarm" -> {
                repeat(3) { idx ->
                    drones.add(SimDrone(nextDroneId++, s.id, s.team, "swarm", s.x + (idx - 1) * 20f, s.y, s.angle, 45, 45, 15f, orbitPhase = idx * 2.1f))
                }
                pushEvent("streak_swarm", s.x, s.y, s.team, 70f, s.id)
            }
            "claymore_mine" -> {
                deployables.add(SimDeployable(nextDeployableId++, s.id, s.team, "claymore_mine", s.x, s.y, s.angle, 35f))
                pushEvent("streak_claymore", s.x, s.y, s.team, 36f, s.id)
            }
            "trophy_system" -> {
                deployables.add(SimDeployable(nextDeployableId++, s.id, s.team, "trophy_system", s.x, s.y, 0f, 24f, usesLeft = 3))
                pushEvent("streak_trophy", s.x, s.y, s.team, 58f, s.id)
            }
            "field_medic" -> {
                deployables.add(SimDeployable(nextDeployableId++, s.id, s.team, "field_medic", s.x, s.y, 0f, 20f))
                pushEvent("streak_medic", s.x, s.y, s.team, 68f, s.id)
            }
            "sentry_turret" -> {
                deployables.add(SimDeployable(nextDeployableId++, s.id, s.team, "sentry_turret", s.x, s.y, s.angle, 22f))
                pushEvent("streak_sentry", s.x, s.y, s.team, 48f, s.id)
            }
            "supply_drop" -> {
                deployables.add(SimDeployable(nextDeployableId++, s.id, s.team, "supply_drop", s.x, s.y, 0f, 18f))
                soldiers.filter { it.alive && it.team == s.team }.forEach { ally ->
                    ally.hp = min(ally.maxHp, ally.hp + 25)
                    ally.ammo = ally.maxAmmo
                }
                pushEvent("streak_supply", s.x, s.y, s.team, 54f, s.id)
            }
            "emp_jammer" -> {
                deployables.add(SimDeployable(nextDeployableId++, s.id, s.team, "emp_jammer", s.x, s.y, 0f, 18f))
                pushEvent("streak_jammer", s.x, s.y, s.team, 80f, s.id)
            }
            "smoke_mortar" -> {
                strikes.add(SimStrike(nextStrikeId++, s.id, s.team, "smoke", tx - 140f, ty - 40f, tx + 140f, ty + 40f, 76f))
                pushEvent("streak_smoke_mortar", tx, ty, s.team, 76f, s.id)
            }
            "napalm_mortar" -> {
                strikes.add(SimStrike(nextStrikeId++, s.id, s.team, "napalm", tx - 150f, ty, tx + 150f, ty, 68f))
                pushEvent("streak_napalm", tx, ty, s.team, 72f, s.id)
            }
            "airstrike" -> {
                strikes.add(SimStrike(nextStrikeId++, s.id, s.team, "he", tx - 180f, ty, tx + 180f, ty, 64f))
                pushEvent("streak_airstrike", tx, ty, s.team, 72f, s.id)
            }
            "juggernaut" -> {
                s.juggernautTimer = 14f
                s.hp = min(s.maxHp + 45, s.hp + 60)
                s.armor = 100
                pushEvent("streak_juggernaut", s.x, s.y, s.team, 52f, s.id)
            }
            "reinforcement" -> {
                val fallen = soldiers.firstOrNull { !it.alive && it.team == s.team }
                if (fallen != null) {
                    reinforcedTeams.add(s.team)
                    fallen.alive = true
                    fallen.hp = fallen.maxHp
                    fallen.ammo = fallen.maxAmmo
                    fallen.x = (s.x + 28f).coerceIn(70f, mapW - 70f)
                    fallen.y = (s.y + 20f).coerceIn(70f, mapH - 70f)
                    pushEvent("streak_reinforce", fallen.x, fallen.y, s.team, 56f, s.id, fallen.id)
                }
            }
        }
    }

    private fun isPositionEmpJammed(x: Float, y: Float, team: Int): Boolean {
        return deployables.any { dp ->
            dp.kind == "emp_jammer" && dp.team != team && hypot(dp.x - x, dp.y - y) <= EMP_JAMMER_RADIUS
        }
    }

    private fun canSoldierReceiveContact(receiver: SimSoldier, mem: ContactMemory, receiverJammed: Boolean): Boolean {
        if (mem.source == "direct" && mem.reportedById == receiver.id) return true
        if (receiverJammed) return false
        if (elapsedSec < mem.deliveredAt) return false
        if (mem.source == "recon_drone") {
            val drone = drones.firstOrNull { it.id == mem.reportedById && it.team == receiver.team && it.kind == "recon" } ?: return false
            if (isPositionEmpJammed(drone.x, drone.y, receiver.team)) return false
            return hypot(drone.x - receiver.x, drone.y - receiver.y) <= SQUAD_RADIO_RANGE
        }
        val reporter = soldiers.getOrNull(mem.reportedById) ?: return false
        if (!reporter.alive || reporter.team != receiver.team) return false
        if (isPositionEmpJammed(reporter.x, reporter.y, receiver.team)) return false
        return hypot(reporter.x - receiver.x, reporter.y - receiver.y) <= SQUAD_RADIO_RANGE
    }

    private fun stepDrones(dt: Float) {
        val it = drones.iterator()
        while (it.hasNext()) {
            val dr = it.next()
            dr.ttl -= dt
            dr.fireCd = max(0f, dr.fireCd - dt)
            dr.firingTimer = max(0f, dr.firingTimer - dt)
            if (dr.ttl <= 0f || dr.hp <= 0) {
                it.remove()
                continue
            }
            if (isPositionEmpJammed(dr.x, dr.y, dr.team)) continue
            if (dr.kind == "recon") {
                val bb = squadBlackboards.getOrNull(dr.team)
                if (bb != null) {
                    for (cand in soldiers) {
                        if (!cand.alive || cand.team == dr.team) continue
                        if (hypot(cand.x - dr.x, cand.y - dr.y) <= RECON_SCAN_RADIUS &&
                            hasLineOfSight(dr.x, dr.y, cand.x, cand.y)
                        ) {
                            val prev = bb.contacts[cand.id]
                            val keepRelayTime = if (prev != null && prev.source == "recon_drone" && prev.reportedById == dr.id) {
                                prev.deliveredAt
                            } else {
                                elapsedSec + SQUAD_RADIO_DELAY
                            }
                            bb.contacts[cand.id] = ContactMemory(
                                cand.id,
                                cand.x,
                                cand.y,
                                cand.vx,
                                cand.vy,
                                elapsedSec,
                                keepRelayTime,
                                cand.hp.toFloat() / cand.maxHp.coerceAtLeast(1).toFloat(),
                                "recon_drone",
                                dr.id
                            )
                        }
                    }
                }
            }
            val enemy = findNearestEnemy(dr.x, dr.y, dr.team) ?: continue
            val dx = enemy.x - dr.x
            val dy = enemy.y - dr.y
            val dist = hypot(dx, dy).coerceAtLeast(1f)
            dr.angle = atan2(dy, dx)
            if (dr.kind == "kamikaze") {
                dr.x += (dx / dist) * 210f * dt
                dr.y += (dy / dist) * 210f * dt
                if (dist < 32f) {
                    explodeAt(dr.ownerId, dr.team, dr.x, dr.y, 92f, 48)
                    it.remove()
                }
            } else {
                val spd = if (dr.kind == "swarm") 145f else 115f
                val targetX = enemy.x + cos(elapsedSec * 1.9f + dr.orbitPhase) * 90f
                val targetY = enemy.y + sin(elapsedSec * 1.9f + dr.orbitPhase) * 90f
                val tx = targetX - dr.x
                val ty = targetY - dr.y
                val td = hypot(tx, ty).coerceAtLeast(1f)
                dr.x += (tx / td) * spd * dt
                dr.y += (ty / td) * spd * dt
                if (dr.fireCd <= 0f && dist < 340f) {
                    dr.fireCd = if (dr.kind == "swarm") 0.55f else 0.72f
                    dr.firingTimer = 0.14f
                    applyDamage(dr.ownerId, enemy, if (dr.kind == "hunter") 12 else 7, enemy.x, enemy.y)
                }
            }
        }
    }

    private fun stepDeployables(dt: Float) {
        val it = deployables.iterator()
        while (it.hasNext()) {
            val dp = it.next()
            dp.ttl -= dt
            dp.cd = max(0f, dp.cd - dt)
            dp.armTimer = max(0f, dp.armTimer - dt)
            dp.activeTimer = max(0f, dp.activeTimer - dt)
            if (dp.ttl <= 0f || dp.usesLeft <= 0) {
                it.remove()
                continue
            }
            when (dp.kind) {
                "claymore_mine" -> {
                    if (dp.armTimer <= 0f) {
                        val enemy = soldiers.firstOrNull { s ->
                            if (!s.alive || s.team == dp.team) return@firstOrNull false
                            val dx = s.x - dp.x
                            val dy = s.y - dp.y
                            val dist = hypot(dx, dy)
                            if (dist > 95f) return@firstOrNull false
                            val dot = (dx * cos(dp.angle) + dy * sin(dp.angle)) / dist.coerceAtLeast(1f)
                            dot >= 0.70f
                        }
                        if (enemy != null) {
                            pushEvent("claymore_trip", dp.x, dp.y, dp.team, 92f, dp.ownerId, enemy.id)
                            explodeAt(dp.ownerId, dp.team, dp.x, dp.y, 92f, 54)
                            it.remove()
                        }
                    }
                }
                "trophy_system" -> {
                    val hostileGren = projs.firstOrNull { p ->
                        (p.kind == "grenade" || p.kind == "rocket") && p.team != dp.team && hypot(p.x - dp.x, p.y - dp.y) < 165f
                    }
                    if (hostileGren != null) {
                        projs.remove(hostileGren)
                        dp.usesLeft -= 1
                        dp.activeTimer = 0.5f
                        pushEvent("trophy_intercept", hostileGren.x, hostileGren.y, dp.team, 48f, dp.ownerId)
                    }
                }
                "field_medic" -> {
                    if (dp.cd <= 0f) {
                        dp.cd = 1.2f
                        dp.activeTimer = 0.6f
                        soldiers.filter { it.alive && it.team == dp.team && hypot(it.x - dp.x, it.y - dp.y) < 105f }.forEach { ally ->
                            if (ally.hp < ally.maxHp) {
                                ally.hp = min(ally.maxHp, ally.hp + 10)
                                ally.healTimer = 0.4f
                            }
                        }
                    }
                }
                "sentry_turret" -> {
                    val enemy = findNearestEnemy(dp.x, dp.y, dp.team)
                    if (enemy != null && hypot(enemy.x - dp.x, enemy.y - dp.y) < 340f) {
                        dp.angle = atan2(enemy.y - dp.y, enemy.x - dp.x)
                        if (dp.cd <= 0f) {
                            dp.cd = 0.45f
                            dp.activeTimer = 0.25f
                            applyDamage(dp.ownerId, enemy, 8, enemy.x, enemy.y)
                        }
                    }
                }
            }
        }
    }

    private fun stepStrikes(dt: Float) {
        val it = strikes.iterator()
        while (it.hasNext()) {
            val st = it.next()
            st.timer -= dt
            if (st.phase == "warning" && st.timer <= 0f) {
                st.phase = "striking"
                st.timer = 1.1f
            } else if (st.phase == "striking" && !st.dropped && st.timer < 0.65f) {
                st.dropped = true
                when (st.kind) {
                    "smoke" -> {
                        for (frac in floatArrayOf(0.2f, 0.5f, 0.8f)) {
                            smokes.add(SimSmoke(nextSmokeId++, st.startX + (st.endX - st.startX) * frac, st.startY + (st.endY - st.startY) * frac, 92f, 8.5f))
                        }
                        pushEvent("smoke", (st.startX + st.endX) * 0.5f, (st.startY + st.endY) * 0.5f, st.team, 92f, st.ownerId)
                    }
                    "napalm" -> {
                        for (frac in floatArrayOf(0.15f, 0.38f, 0.62f, 0.85f)) {
                            val fx = st.startX + (st.endX - st.startX) * frac
                            val fy = st.startY + (st.endY - st.startY) * frac
                            fireZones.add(SimFireZone(nextFireId++, st.ownerId, st.team, fx, fy, 56f, 6.5f))
                        }
                        pushEvent("explosion", (st.startX + st.endX) * 0.5f, (st.startY + st.endY) * 0.5f, st.team, 78f, st.ownerId)
                    }
                    else -> {
                        for (frac in floatArrayOf(0.25f, 0.5f, 0.75f)) {
                            explodeAt(st.ownerId, st.team, st.startX + (st.endX - st.startX) * frac, st.startY + (st.endY - st.startY) * frac, st.radius, 42)
                        }
                    }
                }
            } else if (st.phase == "striking" && st.timer <= 0f) {
                it.remove()
            }
        }
    }

    private fun stepFireZones(dt: Float) {
        val it = fireZones.iterator()
        while (it.hasNext()) {
            val fz = it.next()
            fz.ttl -= dt
            fz.tickCd -= dt
            if (fz.ttl <= 0f) {
                it.remove()
                continue
            }
            if (fz.tickCd <= 0f) {
                fz.tickCd = 0.45f
                soldiers.filter { it.alive && it.team != fz.team && hypot(it.x - fz.x, it.y - fz.y) <= fz.radius }.forEach { s ->
                    val dmg = if (s.juggernautTimer > 0f) 5 else 9
                    applyDamage(fz.ownerId, s, dmg, s.x, s.y)
                }
            }
        }
    }

    private fun explodeAt(ownerId: Int, team: Int, x: Float, y: Float, radius: Float, baseDmg: Int) {
        stampInfluence(x, y, radius + 45f, 3.6f)
        pushEvent("explosion", x, y, team, radius, ownerId)
        soldiers.filter { it.alive && it.team != team && hypot(it.x - x, it.y - y) <= radius }.forEach { s ->
            val dmg = if (s.juggernautTimer > 0f) max(1, (baseDmg * 0.6f).toInt()) else baseDmg
            applyDamage(ownerId, s, dmg, s.x, s.y)
        }
        val toDamage = currentMap.obstacles.filter { ob ->
            if (ob.id in destroyedObstacleIds) return@filter false
            val cx = x.coerceIn(ob.x, ob.x + ob.w)
            val cy = y.coerceIn(ob.y, ob.y + ob.h)
            hypot(x - cx, y - cy) <= radius
        }
        for (ob in toDamage) {
            val cx = x.coerceIn(ob.x, ob.x + ob.w)
            val cy = y.coerceIn(ob.y, ob.y + ob.h)
            val dist = hypot(x - cx, y - cy)
            val falloff = (1f - dist / radius.coerceAtLeast(1f)).coerceIn(0.35f, 1f)
            damageObstacle(ob, (baseDmg * 1.4f * falloff).toInt().coerceAtLeast(1), ownerId, team)
        }
    }

    private fun findNearestEnemy(x: Float, y: Float, team: Int): SimSoldier? =
        soldiers.filter { it.alive && it.team != team }.minByOrNull { hypot(it.x - x, it.y - y) }

    private fun finishRound(winnerTeam: Int) {
        phase = "FINISHED"
        generation += 1
        var pool = 0
        if (betTeam != null) {
            pool = betAmount
            if (betTeam == winnerTeam) {
                credits += (betAmount * (1.7f + 0.3f * teamCount)).toInt()
            }
            betTeam = null
            betAmount = 0
        }
        if (matchMode == "tournament" && tournament != null) {
            val cur = tournament!!
            val activeId = cur.activeMatchId
            if (activeId != null) {
                val updated = cur.matches.map { m ->
                    if (m.matchId == activeId) m.copy(winnerTeam = winnerTeam, status = "done") else m
                }
                tournament = resolveOfflineTournamentNext(cur.copy(matches = updated))
            }
        }
        store.putInt("credits", credits)
        store.putInt("generation", generation)
        val winnerMeta = getEffectiveSquadsMeta().getOrNull(winnerTeam)
        val winnerName = winnerMeta?.name ?: SQUAD_ROSTER.getOrNull(winnerTeam)?.name ?: "Escuadrón ${winnerTeam + 1}"
        val mvp = soldiers.maxByOrNull { it.kills * 200 + it.damageDealt }
        lastFinish = RaceFinishInfo(
            winnerCarIndex = winnerTeam,
            winnerCarName = winnerName,
            mvpName = if (mvp != null) "Op #${mvp.id + 1}" else "—",
            generationReached = generation,
            finishTimeMs = (elapsedSec * 1000L).toLong(),
            totalPool = pool
        )
    }

    fun buildRoomState(): RoomUiState {
        val activeTeams = if (matchMode == "tournament" || matchMode == "demolition") 2 else teamCount
        val pools = MutableList(activeTeams) { 0 }
        betTeam?.let { if (it in 0 until activeTeams) pools[it] += betAmount }
        return RoomUiState(
            roomCode = "OFFLINE",
            isGlobal = false,
            arenaSubMode = "rookie",
            teamCount = teamCount,
            phase = phase,
            arenaMapKey = mapKey,
            weather = weather,
            simSpeed = simSpeed,
            arenaGeneration = generation,
            elapsedMs = (elapsedSec * 1000L).toLong(),
            zoneRadius = zoneRadius,
            hostClientId = "offline-local",
            participants = listOf(RoomParticipant("offline-local", "Offline", true, credits)),
            bets = if (betTeam != null) listOf(RoomBetSummary("offline-local", "Offline", betTeam!!, betAmount)) else emptyList(),
            carPools = pools,
            squadsMeta = getEffectiveSquadsMeta(),
            arenaMap = currentMap,
            lastFinish = lastFinish,
            matchMode = matchMode,
            objectives = objectives,
            tournament = tournament,
            liveOdds = liveOddsSnapshot,
            squadProfiles = squadProfiles.values.toList()
        )
    }

    fun buildLiveFrame(): ArenaLiveFrame {
        val soldierSnaps = soldiers.map { s ->
            SoldierSnap(
                id = s.id,
                team = s.team,
                role = s.role,
                weaponId = s.weaponId,
                x = s.x,
                y = s.y,
                z = 0f,
                vx = s.vx,
                vy = s.vy,
                angle = s.angle,
                hp = s.hp,
                maxHp = s.maxHp,
                armor = s.armor,
                maxArmor = 100,
                helmet = 50,
                maxHelmet = 50,
                stamina = 100,
                suppression = s.suppression.toInt(),
                bleedRate = 0f,
                alive = s.alive,
                firing = s.firingTimer > 0f,
                meleeing = false,
                healing = s.healTimer > 0f,
                inCover = s.inCover,
                aiming = s.aiming,
                crouching = s.crouching,
                reloading = s.reloadTimer > 0f,
                stunned = false,
                downed = false,
                flashed = false,
                hasShield = s.role == "cqb",
                shieldHp = if (s.role == "cqb") 80 else 0,
                maxShieldHp = if (s.role == "cqb") 80 else 0,
                lightOn = weather == "wet",
                woundsHead = false,
                woundsTorso = false,
                woundsArms = false,
                woundsLegs = false,
                ammo = s.ammo,
                maxAmmo = s.maxAmmo,
                kills = s.kills,
                streak = s.streak,
                damageDealt = s.damageDealt,
                aiState = if (s.juggernautTimer > 0f) "push" else s.aiState,
                tacticalAction = s.tacticalAction,
                opticKind = s.opticKind,
                juggernaut = s.juggernautTimer > 0f
            )
        }
        val drained = events.toList()
        events.clear()
        return ArenaLiveFrame(
            soldiers = soldierSnaps,
            projectiles = projs.map { ProjectileSnap(it.id, it.team, it.kind, it.grenadeType, it.x, it.y, 0f, it.vx, it.vy, false, false) },
            smokeClouds = smokes.map { SmokeSnap(it.id, it.x, it.y, it.radius, it.ttl) },
            drones = drones.map { DroneSnap(it.id, it.team, it.kind, it.x, it.y, it.angle, it.hp, it.maxHp, it.firingTimer > 0f, false) },
            deployables = deployables.map { DeployableSnap(it.id, it.team, it.kind, it.x, it.y, it.angle, it.activeTimer > 0f || it.kind == "claymore_mine") },
            airstrikes = strikes.map { AirstrikeSnap(it.id, it.team, it.startX, it.startY, it.endX, it.endY, it.radius, it.phase, 1f - (it.timer / 1.6f).coerceIn(0f, 1f), it.kind) },
            fireZones = fireZones.map { FireZoneSnap(it.id, it.x, it.y, it.radius, it.ttl, it.team) },
            doors = doors.map { DoorSnap(it.id, it.openAngle, it.state, it.hp) },
            events = drained,
            zoneRadius = zoneRadius,
            elapsedMs = (elapsedSec * 1000L).toLong(),
            generation = generation,
            destroyedObstacleIds = destroyedObstacleIds.toSet(),
            objectives = objectives
        )
    }

    private fun buildMap(key: String, mapSeed: Int): ArenaMapInfo {
        val obs = mutableListOf<ArenaObstacle>()
        fun addOb(x: Float, y: Float, w: Float, h: Float, kind: String, material: String = "concrete", z: Float = 0f) {
            obs.add(ArenaObstacle(obs.size + 1, x, y, w, h, kind, material, z))
        }
        val elevs = mutableListOf<ElevationZone>()
        val roofs = mutableListOf<RoofZone>()
        val doors = mutableListOf<ArenaDoorDef>()

        when (key) {
            "bunker" -> {
                elevs += ElevationZone(1, 685f, 410f, 230f, 180f, 18f, "platform")
                elevs += ElevationZone(2, 135f, 375f, 175f, 255f, 28f, "bunker_roof")
                elevs += ElevationZone(3, 1290f, 375f, 175f, 255f, 28f, "bunker_roof")
                elevs += ElevationZone(4, 690f, 130f, 220f, 115f, 16f, "bunker_roof")
                addOb(645f, 375f, 105f, 28f, "wall", "concrete", 18f)
                addOb(850f, 375f, 105f, 28f, "wall", "concrete", 18f)
                addOb(645f, 597f, 105f, 28f, "wall", "concrete", 18f)
                addOb(850f, 597f, 105f, 28f, "wall", "concrete", 18f)
                addOb(645f, 403f, 28f, 58f, "wall", "concrete", 18f)
                addOb(645f, 539f, 28f, 58f, "wall", "concrete", 18f)
                addOb(927f, 403f, 28f, 58f, "wall", "concrete", 18f)
                addOb(927f, 539f, 28f, 58f, "wall", "concrete", 18f)
                addOb(766f, 468f, 68f, 64f, "pillar", "metal", 18f)
                addOb(675f, 110f, 85f, 26f, "wall", "concrete", 16f)
                addOb(840f, 110f, 85f, 26f, "wall", "concrete", 16f)
                addOb(720f, 222f, 160f, 24f, "cover", "sandbag", 16f)
                addOb(282f, 408f, 26f, 184f, "cover", "sandbag", 28f)
                addOb(1292f, 408f, 26f, 184f, "cover", "sandbag", 28f)
                addOb(420f, 242f, 122f, 28f, "cover", "sandbag")
                addOb(1058f, 242f, 122f, 28f, "cover", "sandbag")
                addOb(505f, 540f, 66f, 66f, "pillar", "concrete")
                addOb(1029f, 540f, 66f, 66f, "pillar", "concrete")
                addOb(595f, 705f, 125f, 28f, "cover", "sandbag")
                addOb(880f, 705f, 125f, 28f, "cover", "sandbag")
                addOb(560f, 312f, 26f, 26f, "barrel", "metal")
                addOb(1014f, 312f, 26f, 26f, "barrel", "metal")
                addOb(784f, 298f, 32f, 32f, "crate", "wood")
                addOb(784f, 668f, 32f, 32f, "crate", "wood")
                roofs += RoofZone(1, 645f, 375f, 310f, 250f, "concrete")
                roofs += RoofZone(2, 675f, 110f, 250f, 136f, "concrete")
                doors += ArenaDoorDef(1, 750f, 389f, 100f, 0f, 1, "metal", "closed", 0f)
                doors += ArenaDoorDef(2, 750f, 611f, 100f, 0f, -1, "metal", "closed", 0f)
            }
            "ruins" -> {
                elevs += ElevationZone(1, 340f, 155f, 225f, 138f, 30f, "ruin_ledge")
                elevs += ElevationZone(2, 1035f, 155f, 225f, 138f, 30f, "ruin_ledge")
                elevs += ElevationZone(3, 680f, 635f, 240f, 125f, 24f, "ruin_ledge")
                elevs += ElevationZone(4, 565f, 385f, 470f, 195f, 14f, "platform")
                addOb(388f, 262f, 130f, 26f, "cover", "stone", 30f)
                addOb(1082f, 262f, 130f, 26f, "cover", "stone", 30f)
                addOb(725f, 642f, 150f, 26f, "cover", "stone", 24f)
                addOb(545f, 365f, 30f, 128f, "wall", "stone", 14f)
                addOb(1025f, 365f, 30f, 128f, "wall", "stone", 14f)
                addOb(615f, 355f, 120f, 28f, "wall", "stone", 14f)
                addOb(865f, 355f, 120f, 28f, "wall", "stone", 14f)
                addOb(742f, 452f, 116f, 36f, "cover", "stone", 14f)
                addOb(635f, 445f, 54f, 54f, "pillar", "stone", 14f)
                addOb(911f, 445f, 54f, 54f, "pillar", "stone", 14f)
                addOb(245f, 420f, 72f, 72f, "pillar", "stone")
                addOb(1283f, 420f, 72f, 72f, "pillar", "stone")
                addOb(215f, 675f, 118f, 30f, "wall", "stone")
                addOb(1267f, 675f, 118f, 30f, "wall", "stone")
                addOb(495f, 332f, 26f, 26f, "barrel", "metal")
                addOb(1079f, 332f, 26f, 26f, "barrel", "metal")
                addOb(392f, 395f, 32f, 32f, "crate", "wood")
                addOb(1176f, 395f, 32f, 32f, "crate", "wood")
                roofs += RoofZone(1, 545f, 355f, 510f, 248f, "stone")
                doors += ArenaDoorDef(1, 560f, 493f, 84f, (PI / 2).toFloat(), 1, "wood", "closed", 0f)
                doors += ArenaDoorDef(2, 1040f, 493f, 84f, (PI / 2).toFloat(), -1, "wood", "closed", 0f)
            }
            "compound" -> {
                elevs += ElevationZone(1, 135f, 340f, 118f, 300f, 34f, "catwalk")
                elevs += ElevationZone(2, 1347f, 340f, 118f, 300f, 34f, "catwalk")
                elevs += ElevationZone(3, 680f, 115f, 240f, 110f, 22f, "platform")
                elevs += ElevationZone(4, 635f, 385f, 330f, 230f, 12f, "platform")
                addOb(615f, 365f, 135f, 28f, "wall", "concrete", 12f)
                addOb(850f, 365f, 135f, 28f, "wall", "concrete", 12f)
                addOb(615f, 607f, 135f, 28f, "wall", "concrete", 12f)
                addOb(850f, 607f, 135f, 28f, "wall", "concrete", 12f)
                addOb(745f, 472f, 110f, 56f, "cover", "metal", 12f)
                addOb(335f, 270f, 170f, 28f, "wall", "concrete")
                addOb(335f, 475f, 170f, 28f, "wall", "concrete")
                addOb(1095f, 270f, 170f, 28f, "wall", "concrete")
                addOb(1095f, 475f, 170f, 28f, "wall", "concrete")
                addOb(225f, 420f, 24f, 136f, "cover", "metal", 34f)
                addOb(1351f, 420f, 24f, 136f, "cover", "metal", 34f)
                addOb(420f, 650f, 130f, 30f, "cover", "sandbag")
                addOb(1050f, 650f, 130f, 30f, "cover", "sandbag")
                addOb(558f, 312f, 26f, 26f, "barrel", "metal")
                addOb(1016f, 312f, 26f, 26f, "barrel", "metal")
                addOb(405f, 368f, 32f, 32f, "crate", "wood")
                addOb(1163f, 368f, 32f, 32f, "crate", "wood")
                roofs += RoofZone(1, 615f, 365f, 370f, 270f, "metal")
                roofs += RoofZone(2, 335f, 270f, 170f, 233f, "concrete")
                roofs += RoofZone(3, 1095f, 270f, 170f, 233f, "concrete")
                doors += ArenaDoorDef(1, 750f, 379f, 100f, 0f, 1, "metal", "closed", 0f)
                doors += ArenaDoorDef(2, 750f, 621f, 100f, 0f, -1, "metal", "closed", 0f)
            }
            "nexus" -> {
                elevs += ElevationZone(1, 670f, 390f, 260f, 220f, 28f, "core_dais")
                elevs += ElevationZone(2, 265f, 420f, 150f, 160f, 24f, "catwalk")
                elevs += ElevationZone(3, 1185f, 420f, 150f, 160f, 24f, "catwalk")
                elevs += ElevationZone(4, 700f, 135f, 200f, 100f, 20f, "catwalk")
                elevs += ElevationZone(5, 700f, 660f, 200f, 92f, 18f, "catwalk")
                addOb(695f, 310f, 210f, 28f, "wall", "metal")
                addOb(695f, 662f, 210f, 28f, "wall", "metal")
                addOb(560f, 385f, 30f, 230f, "wall", "metal")
                addOb(1010f, 385f, 30f, 230f, "wall", "metal")
                addOb(765f, 455f, 70f, 90f, "pillar", "metal", 28f)
                addOb(385f, 205f, 118f, 28f, "cover", "metal")
                addOb(1097f, 205f, 118f, 28f, "cover", "metal")
                addOb(465f, 735f, 130f, 28f, "cover", "metal")
                addOb(1005f, 735f, 130f, 28f, "cover", "metal")
                addOb(175f, 340f, 66f, 66f, "pillar", "metal")
                addOb(1359f, 340f, 66f, 66f, "pillar", "metal")
                addOb(618f, 336f, 26f, 26f, "barrel", "metal")
                addOb(956f, 336f, 26f, 26f, "barrel", "metal")
                addOb(468f, 484f, 32f, 32f, "crate", "metal")
                addOb(1100f, 484f, 32f, 32f, "crate", "metal")
                roofs += RoofZone(1, 560f, 310f, 480f, 380f, "metal")
                doors += ArenaDoorDef(1, 575f, 324f, 120f, 0f, 1, "metal", "closed", 0f)
                doors += ArenaDoorDef(2, 905f, 324f, 120f, 0f, 1, "metal", "closed", 0f)
            }
            else -> {
                val pRng = Random(mapSeed)
                elevs += ElevationZone(1, 680f, 395f, 240f, 210f, 22f, "platform")
                addOb(760f, 460f, 80f, 80f, "pillar", "concrete", 22f)
                addOb(635f, 360f, 90f, 28f, "wall", "concrete")
                addOb(875f, 360f, 90f, 28f, "wall", "concrete")
                addOb(635f, 612f, 90f, 28f, "wall", "concrete")
                addOb(875f, 612f, 90f, 28f, "wall", "concrete")
                repeat(8) {
                    val x = (220f + pRng.nextFloat() * 380f)
                    val y = (165f + pRng.nextFloat() * 640f)
                    val k = when (pRng.nextInt(4)) { 0 -> "crate"; 1 -> "barrel"; 2 -> "cover"; else -> "pillar" }
                    val w = if (k == "barrel") 26f else if (k == "crate") 32f else if (k == "cover") 96f else 62f
                    val h = if (k == "barrel") 26f else if (k == "crate") 32f else if (k == "cover") 28f else 62f
                    addOb(x, y, w, h, k, if (k == "cover") "sandbag" else "concrete")
                    addOb(mapW - x - w, y, w, h, k, if (k == "cover") "sandbag" else "concrete")
                }
            }
        }
        return ArenaMapInfo(
            key = key,
            name = mapNameEs(key),
            seed = mapSeed,
            width = mapW,
            height = mapH,
            obstacles = obs,
            elevationZones = elevs,
            roofZones = roofs,
            doors = doors
        )
    }
}
