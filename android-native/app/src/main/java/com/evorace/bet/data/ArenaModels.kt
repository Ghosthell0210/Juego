package com.evorace.bet.data

data class ArenaObstacle(
    val id: Int,
    val x: Float,
    val y: Float,
    val w: Float,
    val h: Float,
    val kind: String,
    val material: String,
    val elevation: Float
)

data class ElevationZone(
    val id: Int,
    val x: Float,
    val y: Float,
    val w: Float,
    val h: Float,
    val elevation: Float,
    val kind: String
)

data class RoofZone(
    val id: Int,
    val x: Float,
    val y: Float,
    val w: Float,
    val h: Float,
    val material: String
)

data class ArenaDoorDef(
    val id: Int,
    val x: Float,
    val y: Float,
    val length: Float,
    val baseAngle: Float,
    val swingDir: Int,
    val material: String,
    val state: String,
    val openAngle: Float
)

data class DoorSnap(
    val id: Int,
    val openAngle: Float,
    val state: String,
    val hp: Int
)

data class ArenaMapInfo(
    val key: String,
    val name: String,
    val seed: Int,
    val width: Float,
    val height: Float,
    val obstacles: List<ArenaObstacle>,
    val elevationZones: List<ElevationZone>,
    val roofZones: List<RoofZone>,
    val doors: List<ArenaDoorDef>
)

data class SquadMeta(
    val index: Int,
    val code: String,
    val name: String,
    val colorHex: String,
    val accentHex: String
)

data class RoomParticipant(
    val clientId: String,
    val displayName: String,
    val isHost: Boolean,
    val credits: Int
)

data class RoomBetSummary(
    val clientId: String,
    val displayName: String,
    val carIndex: Int,
    val amount: Int
)

data class RaceFinishInfo(
    val winnerCarIndex: Int,
    val winnerCarName: String,
    val mvpName: String,
    val generationReached: Int,
    val finishTimeMs: Long,
    val totalPool: Int
)

data class RoomUiState(
    val roomCode: String = "GLOBAL",
    val isGlobal: Boolean = true,
    val arenaSubMode: String = "rookie",
    val teamCount: Int = 3,
    val phase: String = "LOBBY",
    val arenaMapKey: String = "bunker",
    val weather: String = "dry",
    val simSpeed: Int = 1,
    val showSensorsRoom: Boolean = false,
    val arenaGeneration: Int = 1,
    val arenaMutationRate: Double = 0.0,
    val elapsedMs: Long = 0L,
    val zoneRadius: Float = 960f,
    val rolloverPot: Int = 0,
    val hostClientId: String? = null,
    val participants: List<RoomParticipant> = emptyList(),
    val bets: List<RoomBetSummary> = emptyList(),
    val carPools: List<Int> = listOf(0, 0, 0),
    val squadsMeta: List<SquadMeta> = DEFAULT_SQUADS,
    val arenaMap: ArenaMapInfo? = null,
    val lastFinish: RaceFinishInfo? = null,
    val trainingActive: Boolean = false,
    val trainingCompletedRounds: Int = 0,
    val trainingTargetRounds: Int = 0,
    val arenaFitnessHistory: List<FitnessHistoryPoint> = emptyList()
)

data class FitnessHistoryPoint(
    val generation: Int,
    val avgFitness: Double,
    val bestFitness: Double,
    val mutationRate: Double
)

data class RoleEvolutionStat(
    val role: String,
    val label: String,
    val startAvgFitness: Double,
    val endAvgFitness: Double,
    val improvementPct: Double,
    val totalKills: Int,
    val totalDamage: Int
)

data class TrainingReport(
    val roundsCompleted: Int,
    val targetRounds: Int,
    val stoppedEarly: Boolean,
    val startGeneration: Int,
    val endGeneration: Int,
    val initialAvgFitness: Double,
    val finalAvgFitness: Double,
    val avgImprovementPct: Double,
    val initialBestFitness: Double,
    val finalBestFitness: Double,
    val bestImprovementPct: Double,
    val initialMutationRate: Double,
    val finalMutationRate: Double,
    val durationMs: Long,
    val squadWins: List<Int>,
    val roleStats: List<RoleEvolutionStat>,
    val verdict: String
)

data class LeaderboardEntry(
    val uid: String,
    val displayName: String,
    val credits: Int,
    val matchesPlayed: Int,
    val betsWon: Int,
    val netProfit: Int
)

data class PublicMatchSummary(
    val matchId: String,
    val roomCode: String,
    val trackKey: String,
    val weather: String,
    val winnerCarIndex: Int,
    val winnerCarName: String,
    val generationReached: Int,
    val finishTimeMs: Long,
    val totalPool: Int,
    val createdAt: String
)

data class PublicSummaryData(
    val activeRoomsCount: Int,
    val leaderboard: List<LeaderboardEntry>,
    val matches: List<PublicMatchSummary>
)

data class CombatLogItem(
    val id: Long,
    val elapsedMs: Long,
    val kind: String,
    val category: String,
    val team: Int,
    val text: String
)

data class SoldierSnap(
    val id: Int,
    val team: Int,
    val role: String,
    val weaponId: String,
    val x: Float,
    val y: Float,
    val z: Float,
    val vx: Float,
    val vy: Float,
    val angle: Float,
    val hp: Int,
    val maxHp: Int,
    val armor: Int,
    val maxArmor: Int,
    val helmet: Int,
    val maxHelmet: Int,
    val stamina: Int,
    val suppression: Int,
    val bleedRate: Float,
    val alive: Boolean,
    val firing: Boolean,
    val meleeing: Boolean,
    val healing: Boolean,
    val inCover: Boolean,
    val aiming: Boolean,
    val crouching: Boolean,
    val reloading: Boolean,
    val stunned: Boolean,
    val downed: Boolean,
    val flashed: Boolean,
    val hasShield: Boolean,
    val shieldHp: Int,
    val maxShieldHp: Int,
    val lightOn: Boolean,
    val woundsHead: Boolean,
    val woundsTorso: Boolean,
    val woundsArms: Boolean,
    val woundsLegs: Boolean,
    val ammo: Int,
    val maxAmmo: Int,
    val kills: Int,
    val streak: Int,
    val damageDealt: Int,
    val aiState: String,
    val tacticalAction: String,
    val opticKind: String,
    val juggernaut: Boolean = false
)

data class ProjectileSnap(
    val id: Int,
    val team: Int,
    val kind: String,
    val grenadeType: String?,
    val x: Float,
    val y: Float,
    val z: Float,
    val vx: Float,
    val vy: Float,
    val ricocheted: Boolean,
    val penetrated: Boolean
)

data class SmokeSnap(
    val id: Int,
    val x: Float,
    val y: Float,
    val radius: Float,
    val ttl: Float
)

data class DroneSnap(
    val id: Int,
    val team: Int,
    val kind: String,
    val x: Float,
    val y: Float,
    val angle: Float,
    val hp: Int,
    val maxHp: Int,
    val firing: Boolean,
    val stunned: Boolean
)

data class DeployableSnap(
    val id: Int,
    val team: Int,
    val kind: String,
    val x: Float,
    val y: Float,
    val angle: Float,
    val active: Boolean
)

data class AirstrikeSnap(
    val id: Int,
    val team: Int,
    val startX: Float,
    val startY: Float,
    val endX: Float,
    val endY: Float,
    val radius: Float,
    val phase: String,
    val progress: Float,
    val kind: String = "he"
)

data class FireZoneSnap(
    val id: Int,
    val x: Float,
    val y: Float,
    val radius: Float,
    val ttl: Float,
    val team: Int
)

data class ArenaEventSnap(
    val seq: Int,
    val kind: String,
    val x: Float,
    val y: Float,
    val team: Int,
    val radius: Float,
    val actorId: Int,
    val targetId: Int
)

data class ArenaLiveFrame(
    val soldiers: List<SoldierSnap> = emptyList(),
    val projectiles: List<ProjectileSnap> = emptyList(),
    val smokeClouds: List<SmokeSnap> = emptyList(),
    val drones: List<DroneSnap> = emptyList(),
    val deployables: List<DeployableSnap> = emptyList(),
    val airstrikes: List<AirstrikeSnap> = emptyList(),
    val fireZones: List<FireZoneSnap> = emptyList(),
    val doors: List<DoorSnap> = emptyList(),
    val destroyedObstacleIds: Set<Int> = emptySet(),
    val events: List<ArenaEventSnap> = emptyList(),
    val zoneRadius: Float = 960f,
    val elapsedMs: Long = 0L,
    val generation: Int = 1
)

sealed interface ConnectionStatus {
    data object Disconnected : ConnectionStatus
    data object Connecting : ConnectionStatus
    data object Connected : ConnectionStatus
    data class Error(val message: String) : ConnectionStatus
}

data class HealthCheckResult(
    val ok: Boolean,
    val latencyMs: Long,
    val message: String
)

val SQUAD_ROSTER = listOf(
    SquadMeta(0, "A", "Escuadrón Cian", "#06B6D4", "#67E8F9"),
    SquadMeta(1, "B", "Escuadrón Ámbar", "#F59E0B", "#FDE68A"),
    SquadMeta(2, "C", "Escuadrón Carmesí", "#F43F5E", "#FDA4AF"),
    SquadMeta(3, "D", "Escuadrón Esmeralda", "#10B981", "#6EE7B7"),
    SquadMeta(4, "E", "Escuadrón Violeta", "#A855F7", "#D8B4FE"),
    SquadMeta(5, "F", "Escuadrón Cobre", "#F97316", "#FDBA74")
)

val DEFAULT_SQUADS = SQUAD_ROSTER.take(3)

fun clampTeamCount(count: Int): Int = count.coerceIn(2, 6)

fun squadsForTeamCount(count: Int): List<SquadMeta> = SQUAD_ROSTER.take(clampTeamCount(count))

fun roleLabelEs(role: String): String = when (role) {
    "assault" -> "Asalto"
    "sniper" -> "Francotirador"
    "medic" -> "Médico"
    "cqb" -> "Vanguardia CQB"
    else -> role
}

fun roleShortEs(role: String): String = when (role) {
    "assault" -> "AS"
    "sniper" -> "SN"
    "medic" -> "MD"
    "cqb" -> "CQ"
    else -> "OP"
}

fun mapNameEs(key: String): String = when (key) {
    "bunker" -> "Búnker Central"
    "ruins" -> "Ruinas Cruzadas"
    "compound" -> "Complejo Urbano"
    "nexus" -> "Nexo Táctico"
    "arena_proc" -> "Procedural"
    else -> key
}

fun weaponClassEs(weaponId: String): String = when (weaponId.lowercase()) {
    "mk18", "m4a1", "hk416", "g36c" -> "carbine"
    "ak103", "famas" -> "rifle"
    "scar_h", "fal" -> "battle_rifle"
    "m249", "pkm" -> "lmg"
    "mk14", "sr25", "vss" -> "dmr"
    "m24", "awm", "barrett" -> "sniper"
    "m870", "saiga12", "aa12" -> "shotgun"
    "mpx", "p90", "mp5", "vector", "ump45", "mp7" -> "smg"
    "usp45", "deagle" -> "pistol"
    "m32" -> "launcher"
    "carbine", "rifle", "battle_rifle", "lmg", "dmr", "sniper", "shotgun", "smg", "pistol", "launcher" -> weaponId.lowercase()
    else -> "rifle"
}

fun weaponShortClassEs(weaponId: String): String = when (weaponClassEs(weaponId)) {
    "carbine" -> "CRB"
    "rifle" -> "AR"
    "battle_rifle" -> "BR"
    "lmg" -> "LMG"
    "dmr" -> "DMR"
    "sniper" -> "SNP"
    "shotgun" -> "ESC"
    "smg" -> "SMG"
    "pistol" -> "PST"
    "launcher" -> "LANZ"
    else -> "AR"
}

fun weaponLabelEs(weaponId: String): String = when (weaponId.lowercase()) {
    "mk18" -> "MK18"
    "m4a1" -> "M4A1"
    "hk416" -> "HK416"
    "g36c" -> "G36C"
    "scar_h" -> "SCAR-H"
    "fal" -> "FN FAL"
    "ak103" -> "AK-103"
    "famas" -> "FAMAS"
    "m249" -> "M249"
    "pkm" -> "PKM"
    "mk14" -> "MK14"
    "sr25" -> "SR-25"
    "vss" -> "VSS"
    "m24" -> "M24"
    "awm" -> "AWM"
    "barrett" -> "M82 .50"
    "m870" -> "M870"
    "saiga12" -> "SAIGA-12"
    "aa12" -> "AA-12"
    "mpx" -> "MPX"
    "p90" -> "P90"
    "mp5" -> "MP5"
    "vector" -> "Vector"
    "ump45" -> "UMP-45"
    "mp7" -> "MP7"
    "usp45" -> "USP .45"
    "deagle" -> "DEAGLE .50"
    "m32" -> "M32 40mm"
    else -> weaponId.uppercase()
}
