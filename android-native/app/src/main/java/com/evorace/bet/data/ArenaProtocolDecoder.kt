package com.evorace.bet.data

import org.json.JSONArray
import org.json.JSONObject

object ArenaProtocolDecoder {
    private val IDX_TO_ROLE = arrayOf("assault", "sniper", "medic", "cqb")
    private val IDX_TO_PROJ = arrayOf("bullet", "sniper", "grenade", "drone", "rocket")
    private val IDX_TO_GRENADE = arrayOf("frag", "emp", "smoke", "flashbang")
    private val IDX_TO_DRONE = arrayOf("recon", "hunter", "kamikaze", "swarm")
    private val IDX_TO_DEPLOYABLE = arrayOf(
        "sentry_turret", "supply_drop", "emp_jammer", "trophy_system", "claymore_mine", "field_medic"
    )
    private val IDX_TO_AIRSTRIKE_KIND = arrayOf("he", "smoke", "napalm")
    private val IDX_TO_WEAPON_ID = arrayOf(
        "mk18", "scar_h", "ak103", "m24", "mk14", "awm",
        "m870", "mpx", "p90", "mp5", "vector", "usp45",
        "m4a1", "hk416", "g36c", "famas", "fal", "m249",
        "pkm", "sr25", "vss", "barrett", "saiga12", "aa12",
        "ump45", "mp7", "deagle", "m32"
    )
    private val IDX_TO_DOOR_STATE = arrayOf("closed", "ajar", "open", "breached")
    private val IDX_TO_OPTIC = arrayOf("holo", "acog", "scope", "iron")
    private val IDX_TO_TACTICAL_ACTION = arrayOf(
        "none", "kick_door", "peek_door", "pie_corner", "shield_advance"
    )
    private val IDX_TO_EV = arrayOf(
        "kill", "grenade", "explosion", "heal", "melee", "hit", "destroy", "reload",
        "emp", "smoke", "streak_drone", "streak_airstrike", "flash", "ricochet",
        "penetration", "downed", "revive", "bandage", "streak_sentry", "streak_supply",
        "streak_jammer", "door_peek", "door_open", "door_breach", "shield_block",
        "streak_smoke_mortar", "streak_napalm", "streak_trophy", "streak_kamikaze",
        "streak_swarm", "streak_medic", "streak_claymore", "streak_juggernaut",
        "streak_reinforce", "trophy_intercept", "claymore_trip"
    )

    fun decodeRoomState(obj: JSONObject): RoomUiState {
        val squadsArr = obj.optJSONArray("squadsMeta")
        val squads = if (squadsArr != null && squadsArr.length() > 0) {
            buildList {
                for (i in 0 until squadsArr.length()) {
                    val s = squadsArr.optJSONObject(i) ?: continue
                    add(
                        SquadMeta(
                            index = s.optInt("index", i),
                            code = s.optString("code", "S${i + 1}"),
                            name = s.optString("name", "Escuadrón ${i + 1}"),
                            colorHex = s.optString("color", "#06B6D4"),
                            accentHex = s.optString("accent", "#67E8F9")
                        )
                    )
                }
            }
        } else {
            DEFAULT_SQUADS
        }

        val participantsArr = obj.optJSONArray("participants")
        val participants = buildList {
            if (participantsArr != null) {
                for (i in 0 until participantsArr.length()) {
                    val p = participantsArr.optJSONObject(i) ?: continue
                    add(
                        RoomParticipant(
                            clientId = p.optString("clientId"),
                            displayName = p.optString("displayName", "Operador"),
                            isHost = p.optBoolean("isHost", false),
                            credits = p.optInt("credits", 0)
                        )
                    )
                }
            }
        }

        val betsArr = obj.optJSONArray("bets")
        val bets = buildList {
            if (betsArr != null) {
                for (i in 0 until betsArr.length()) {
                    val b = betsArr.optJSONObject(i) ?: continue
                    add(
                        RoomBetSummary(
                            clientId = b.optString("clientId"),
                            displayName = b.optString("displayName", "Operador"),
                            carIndex = b.optInt("carIndex", 0),
                            amount = b.optInt("amount", 0)
                        )
                    )
                }
            }
        }

        val resolvedTeamCount = obj.optInt(
            "teamCount",
            if (squadsArr != null && squadsArr.length() in 2..6) squadsArr.length() else squads.size
        ).coerceIn(2, 6)

        val poolsArr = obj.optJSONArray("carPools")
        val carPools = List(resolvedTeamCount) { idx ->
            poolsArr?.optInt(idx, 0) ?: 0
        }

        val finishObj = obj.optJSONObject("lastFinish")
        val lastFinish = finishObj?.let {
            RaceFinishInfo(
                winnerCarIndex = it.optInt("winnerCarIndex", 0),
                winnerCarName = it.optString("winnerCarName", "Escuadrón"),
                mvpName = it.optString("mvpName", ""),
                generationReached = it.optInt("generationReached", 1),
                finishTimeMs = it.optLong("finishTimeMs", 0L),
                totalPool = it.optInt("totalPool", 0)
            )
        }

        val tbObj = obj.optJSONObject("trainingBatch")
        val mapObj = obj.optJSONObject("arenaMap")

        return RoomUiState(
            roomCode = obj.optString("roomCode", "GLOBAL"),
            isGlobal = obj.optBoolean("isGlobal", true),
            arenaSubMode = obj.optString("arenaSubMode", "rookie"),
            teamCount = resolvedTeamCount,
            phase = obj.optString("phase", "LOBBY"),
            arenaMapKey = obj.optString("arenaMapKey", "bunker"),
            weather = obj.optString("weather", "dry"),
            simSpeed = obj.optInt("simSpeed", 1),
            showSensorsRoom = obj.optBoolean("showSensorsRoom", false),
            arenaGeneration = obj.optInt("arenaGeneration", 1),
            arenaMutationRate = obj.optDouble("arenaMutationRate", 0.0),
            elapsedMs = obj.optLong("elapsedMs", 0L),
            zoneRadius = obj.optDouble("zoneRadius", 960.0).toFloat(),
            rolloverPot = obj.optInt("rolloverPot", 0),
            hostClientId = obj.optString("hostClientId").takeIf { it.isNotBlank() && it != "null" },
            participants = participants,
            bets = bets,
            carPools = carPools,
            squadsMeta = squads,
            arenaMap = mapObj?.let { decodeMap(it) },
            lastFinish = lastFinish,
            trainingActive = tbObj?.optBoolean("active", false) ?: false,
            trainingCompletedRounds = tbObj?.optInt("completedRounds", 0) ?: 0,
            trainingTargetRounds = tbObj?.optInt("targetRounds", 0) ?: 0,
            arenaFitnessHistory = decodeFitnessHistory(obj.optJSONArray("arenaFitnessHistory")),
            matchMode = obj.optString("matchMode", "elimination"),
            objectives = obj.optJSONObject("objectives")?.let { decodeObjectives(it) },
            tournament = obj.optJSONObject("tournament")?.let { decodeTournament(it) },
            liveOdds = obj.optJSONObject("liveOdds")?.let { decodeLiveOdds(it) },
            sideBets = decodeSideBets(obj.optJSONArray("sideBets")),
            squadProfiles = decodeSquadProfiles(obj.optJSONArray("squadProfiles")),
            duelConfig = obj.optJSONObject("duelConfig")?.let { decodeDuelConfig(it) },
            lastDuelResult = obj.optJSONObject("lastDuelResult")?.let { decodeDuelResult(it) },
            generationVault = decodeGenerationVault(obj.optJSONArray("generationVault")),
            aiOverlaySubscribers = obj.optInt("aiOverlaySubscribers", 0)
        )
    }

    fun decodeFitnessHistory(arr: JSONArray?): List<FitnessHistoryPoint> = buildList {
        if (arr == null) return@buildList
        for (i in 0 until arr.length()) {
            val pt = arr.optJSONObject(i) ?: continue
            add(
                FitnessHistoryPoint(
                    generation = pt.optInt("generation", i + 1),
                    avgFitness = pt.optDouble("avgFitness", 0.0),
                    bestFitness = pt.optDouble("bestFitness", 0.0),
                    mutationRate = pt.optDouble("mutationRate", 0.0)
                )
            )
        }
    }

    fun decodeTrainingReport(obj: JSONObject): TrainingReport {
        val winsArr = obj.optJSONArray("squadWins")
        val wins = if (winsArr != null && winsArr.length() > 0) {
            List(winsArr.length()) { idx -> winsArr.optInt(idx, 0) }
        } else {
            listOf(0, 0, 0)
        }
        val roleArr = obj.optJSONArray("roleStats")
        val roleStats = buildList {
            if (roleArr != null) {
                for (i in 0 until roleArr.length()) {
                    val r = roleArr.optJSONObject(i) ?: continue
                    add(
                        RoleEvolutionStat(
                            role = r.optString("role", "assault"),
                            label = r.optString("label", roleLabelEs(r.optString("role", "assault"))),
                            startAvgFitness = r.optDouble("startAvgFitness", 0.0),
                            endAvgFitness = r.optDouble("endAvgFitness", 0.0),
                            improvementPct = r.optDouble("improvementPct", 0.0),
                            totalKills = r.optInt("totalKills", 0),
                            totalDamage = r.optInt("totalDamage", 0)
                        )
                    )
                }
            }
        }
        return TrainingReport(
            roundsCompleted = obj.optInt("roundsCompleted", 0),
            targetRounds = obj.optInt("targetRounds", 0),
            stoppedEarly = obj.optBoolean("stoppedEarly", false),
            startGeneration = obj.optInt("startGeneration", 1),
            endGeneration = obj.optInt("endGeneration", 1),
            initialAvgFitness = obj.optDouble("initialAvgFitness", 0.0),
            finalAvgFitness = obj.optDouble("finalAvgFitness", 0.0),
            avgImprovementPct = obj.optDouble("avgImprovementPct", 0.0),
            initialBestFitness = obj.optDouble("initialBestFitness", 0.0),
            finalBestFitness = obj.optDouble("finalBestFitness", 0.0),
            bestImprovementPct = obj.optDouble("bestImprovementPct", 0.0),
            initialMutationRate = obj.optDouble("initialMutationRate", 0.0),
            finalMutationRate = obj.optDouble("finalMutationRate", 0.0),
            durationMs = obj.optLong("durationMs", 0L),
            squadWins = wins,
            roleStats = roleStats,
            verdict = obj.optString("verdict", "")
        )
    }

    fun decodePublicSummary(obj: JSONObject): PublicSummaryData {
        val lbArr = obj.optJSONArray("leaderboard")
        val leaderboard = buildList {
            if (lbArr != null) {
                for (i in 0 until lbArr.length()) {
                    val u = lbArr.optJSONObject(i) ?: continue
                    add(
                        LeaderboardEntry(
                            uid = u.optString("uid"),
                            displayName = u.optString("displayName", "Operador"),
                            credits = u.optInt("credits", 0),
                            matchesPlayed = u.optInt("matchesPlayed", 0),
                            betsWon = u.optInt("betsWon", 0),
                            netProfit = u.optInt("netProfit", 0)
                        )
                    )
                }
            }
        }
        val mArr = obj.optJSONArray("matches")
        val matches = buildList {
            if (mArr != null) {
                for (i in 0 until mArr.length()) {
                    val m = mArr.optJSONObject(i) ?: continue
                    add(
                        PublicMatchSummary(
                            matchId = m.optString("matchId"),
                            roomCode = m.optString("roomCode", "GLOBAL"),
                            trackKey = m.optString("trackKey", "bunker"),
                            weather = m.optString("weather", "dry"),
                            winnerCarIndex = m.optInt("winnerCarIndex", 0),
                            winnerCarName = m.optString("winnerCarName", "Escuadrón"),
                            generationReached = m.optInt("generationReached", 1),
                            finishTimeMs = m.optLong("finishTimeMs", 0L),
                            totalPool = m.optInt("totalPool", 0),
                            createdAt = m.optString("createdAt")
                        )
                    )
                }
            }
        }
        return PublicSummaryData(
            activeRoomsCount = obj.optInt("activeRoomsCount", 0),
            leaderboard = leaderboard,
            matches = matches
        )
    }

    private fun decodeMap(obj: JSONObject): ArenaMapInfo {
        val obstacles = buildList {
            val arr = obj.optJSONArray("obstacles") ?: return@buildList
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(
                    ArenaObstacle(
                        id = o.optInt("id"),
                        x = o.optDouble("x").toFloat(),
                        y = o.optDouble("y").toFloat(),
                        w = o.optDouble("w").toFloat(),
                        h = o.optDouble("h").toFloat(),
                        kind = o.optString("kind", "cover"),
                        material = o.optString("material", "concrete"),
                        elevation = o.optDouble("elevation", 0.0).toFloat()
                    )
                )
            }
        }
        val elevZones = buildList {
            val arr = obj.optJSONArray("elevationZones") ?: return@buildList
            for (i in 0 until arr.length()) {
                val z = arr.optJSONObject(i) ?: continue
                add(
                    ElevationZone(
                        id = z.optInt("id"),
                        x = z.optDouble("x").toFloat(),
                        y = z.optDouble("y").toFloat(),
                        w = z.optDouble("w").toFloat(),
                        h = z.optDouble("h").toFloat(),
                        elevation = z.optDouble("elevation", 0.0).toFloat(),
                        kind = z.optString("kind", "platform")
                    )
                )
            }
        }
        val roofZones = buildList {
            val arr = obj.optJSONArray("roofZones") ?: return@buildList
            for (i in 0 until arr.length()) {
                val rz = arr.optJSONObject(i) ?: continue
                add(
                    RoofZone(
                        id = rz.optInt("id"),
                        x = rz.optDouble("x").toFloat(),
                        y = rz.optDouble("y").toFloat(),
                        w = rz.optDouble("w").toFloat(),
                        h = rz.optDouble("h").toFloat(),
                        material = rz.optString("material", "concrete")
                    )
                )
            }
        }
        val doors = buildList {
            val arr = obj.optJSONArray("doors") ?: return@buildList
            for (i in 0 until arr.length()) {
                val d = arr.optJSONObject(i) ?: continue
                add(
                    ArenaDoorDef(
                        id = d.optInt("id"),
                        x = d.optDouble("x").toFloat(),
                        y = d.optDouble("y").toFloat(),
                        length = d.optDouble("length", 68.0).toFloat(),
                        baseAngle = d.optDouble("baseAngle", 0.0).toFloat(),
                        swingDir = d.optInt("swingDir", 1),
                        material = d.optString("material", "wood"),
                        state = d.optString("state", "closed"),
                        openAngle = d.optDouble("openAngle", 0.0).toFloat()
                    )
                )
            }
        }
        return ArenaMapInfo(
            key = obj.optString("key", "bunker"),
            name = obj.optString("name", "Búnker Central"),
            seed = obj.optInt("seed", 4201),
            width = obj.optDouble("width", 1600.0).toFloat(),
            height = obj.optDouble("height", 1000.0).toFloat(),
            obstacles = obstacles,
            elevationZones = elevZones,
            roofZones = roofZones,
            doors = doors
        )
    }

    fun decodeSoldiersInit(msg: JSONObject): ArenaLiveFrame {
        val soldiers = buildList {
            val arr = msg.optJSONArray("soldiers") ?: return@buildList
            for (i in 0 until arr.length()) {
                val s = arr.optJSONObject(i) ?: continue
                val w = s.optJSONObject("wounds")
                add(
                    SoldierSnap(
                        id = s.optInt("id"),
                        team = s.optInt("team"),
                        role = s.optString("role", "assault"),
                        weaponId = s.optString("weaponId", "mk18"),
                        x = s.optDouble("x").toFloat(),
                        y = s.optDouble("y").toFloat(),
                        z = s.optDouble("z", 0.0).toFloat(),
                        vx = s.optDouble("vx", 0.0).toFloat(),
                        vy = s.optDouble("vy", 0.0).toFloat(),
                        angle = s.optDouble("angle", 0.0).toFloat(),
                        hp = s.optInt("hp"),
                        maxHp = s.optInt("maxHp", 100),
                        armor = s.optInt("armor", 0),
                        maxArmor = s.optInt("maxArmor", 0),
                        helmet = s.optInt("helmet", 0),
                        maxHelmet = s.optInt("maxHelmet", 0),
                        stamina = s.optInt("stamina", 100),
                        suppression = s.optInt("suppression", 0),
                        bleedRate = s.optDouble("bleedRate", 0.0).toFloat(),
                        alive = s.optBoolean("alive", true),
                        firing = s.optBoolean("firing", false),
                        meleeing = s.optBoolean("meleeing", false),
                        healing = s.optBoolean("healing", false),
                        inCover = s.optBoolean("inCover", false),
                        aiming = s.optBoolean("aiming", false),
                        crouching = s.optBoolean("crouching", false),
                        reloading = s.optBoolean("reloading", false),
                        stunned = s.optBoolean("stunned", false),
                        downed = s.optBoolean("downed", false),
                        flashed = s.optBoolean("flashed", false),
                        hasShield = s.optBoolean("hasShield", false),
                        shieldHp = s.optInt("shieldHp", 0),
                        maxShieldHp = s.optInt("maxShieldHp", 0),
                        lightOn = s.optBoolean("lightOn", false),
                        woundsHead = w?.optBoolean("head", false) ?: false,
                        woundsTorso = w?.optBoolean("torso", false) ?: false,
                        woundsArms = w?.optBoolean("arms", false) ?: false,
                        woundsLegs = w?.optBoolean("legs", false) ?: false,
                        ammo = s.optInt("ammo", 0),
                        maxAmmo = s.optInt("maxAmmo", 20),
                        kills = s.optInt("kills", 0),
                        streak = s.optInt("streak", 0),
                        damageDealt = s.optInt("damageDealt", 0),
                        aiState = s.optString("aiState", "advance"),
                        tacticalAction = s.optString("tacticalAction", "none"),
                        opticKind = s.optString("opticKind", "iron")
                    )
                )
            }
        }
        val doors = buildList {
            val arr = msg.optJSONArray("doors") ?: return@buildList
            for (i in 0 until arr.length()) {
                val d = arr.optJSONObject(i) ?: continue
                add(
                    DoorSnap(
                        id = d.optInt("id"),
                        openAngle = d.optDouble("openAngle", 0.0).toFloat(),
                        state = d.optString("state", "closed"),
                        hp = d.optInt("hp", 0)
                    )
                )
            }
        }
        val destroyed = buildSet {
            val arr = msg.optJSONArray("destroyedObstacleIds") ?: return@buildSet
            for (i in 0 until arr.length()) add(arr.optInt(i))
        }
        return ArenaLiveFrame(
            soldiers = soldiers,
            doors = doors,
            destroyedObstacleIds = destroyed,
            zoneRadius = msg.optDouble("zoneRadius", 960.0).toFloat()
        )
    }

    fun decodeCompactFrame(msg: JSONObject, previousDoors: List<DoorSnap>): ArenaLiveFrame {
        val sArr = msg.optJSONArray("s") ?: JSONArray()
        val soldiers = buildList(sArr.length()) {
            for (i in 0 until sArr.length()) {
                val a = sArr.optJSONArray(i) ?: continue
                val flags = a.optInt(8, 0)
                val roleIdx = a.optInt(2, 0).coerceIn(0, IDX_TO_ROLE.lastIndex)
                val wIdx = a.optInt(25, 0).coerceIn(0, IDX_TO_WEAPON_ID.lastIndex)
                val tActIdx = a.optInt(37, 0).coerceIn(0, IDX_TO_TACTICAL_ACTION.lastIndex)
                val optIdx = a.optInt(38, 3).coerceIn(0, IDX_TO_OPTIC.lastIndex)
                add(
                    SoldierSnap(
                        id = a.optInt(0),
                        team = a.optInt(1),
                        role = IDX_TO_ROLE[roleIdx],
                        weaponId = IDX_TO_WEAPON_ID[wIdx],
                        x = a.optDouble(3).toFloat(),
                        y = a.optDouble(4).toFloat(),
                        z = a.optDouble(18, 0.0).toFloat(),
                        vx = a.optDouble(23, 0.0).toFloat(),
                        vy = a.optDouble(24, 0.0).toFloat(),
                        angle = a.optDouble(5, 0.0).toFloat(),
                        hp = a.optInt(6, 0),
                        maxHp = a.optInt(7, 100),
                        armor = a.optInt(27, 0),
                        maxArmor = a.optInt(28, 0),
                        helmet = a.optInt(29, 0),
                        maxHelmet = a.optInt(30, 0),
                        stamina = a.optInt(31, 100),
                        suppression = a.optInt(32, 0),
                        bleedRate = a.optDouble(33, 0.0).toFloat() / 10f,
                        alive = (flags and 1) != 0,
                        firing = (flags and 2) != 0,
                        meleeing = (flags and 4) != 0,
                        healing = (flags and 8) != 0,
                        inCover = (flags and 16) != 0,
                        aiming = (flags and 32) != 0,
                        crouching = (flags and 64) != 0,
                        reloading = (flags and 256) != 0,
                        stunned = (flags and 512) != 0,
                        downed = (flags and 2048) != 0,
                        flashed = (flags and 4096) != 0,
                        hasShield = (flags and 262144) != 0,
                        shieldHp = a.optInt(35, 0),
                        maxShieldHp = a.optInt(36, 0),
                        lightOn = (flags and 524288) != 0,
                        woundsHead = (flags and 16384) != 0,
                        woundsTorso = (flags and 32768) != 0,
                        woundsArms = (flags and 65536) != 0,
                        woundsLegs = (flags and 131072) != 0,
                        ammo = a.optInt(15, 0),
                        maxAmmo = a.optInt(16, 20),
                        kills = a.optInt(9, 0),
                        streak = a.optInt(19, 0),
                        damageDealt = a.optInt(10, 0),
                        aiState = a.optString(21, "advance"),
                        tacticalAction = IDX_TO_TACTICAL_ACTION[tActIdx],
                        opticKind = IDX_TO_OPTIC[optIdx],
                        juggernaut = (flags and 1048576) != 0
                    )
                )
            }
        }

        val pArr = msg.optJSONArray("p")
        val projectiles = buildList {
            if (pArr != null) {
                for (i in 0 until pArr.length()) {
                    val a = pArr.optJSONArray(i) ?: continue
                    val kIdx = a.optInt(2, 0).coerceIn(0, IDX_TO_PROJ.lastIndex)
                    val kind = IDX_TO_PROJ[kIdx]
                    val pFlags = a.optInt(12, 0)
                    val gIdx = a.optInt(8, 0).coerceIn(0, IDX_TO_GRENADE.lastIndex)
                    add(
                        ProjectileSnap(
                            id = a.optInt(0),
                            team = a.optInt(1),
                            kind = kind,
                            grenadeType = if (kind == "grenade") IDX_TO_GRENADE[gIdx] else null,
                            x = a.optDouble(3).toFloat(),
                            y = a.optDouble(4).toFloat(),
                            z = a.optDouble(9, 0.0).toFloat(),
                            vx = a.optDouble(5, 0.0).toFloat(),
                            vy = a.optDouble(6, 0.0).toFloat(),
                            ricocheted = (pFlags and 1) != 0,
                            penetrated = (pFlags and 2) != 0
                        )
                    )
                }
            }
        }

        val smArr = msg.optJSONArray("sm")
        val smokes = buildList {
            if (smArr != null) {
                for (i in 0 until smArr.length()) {
                    val a = smArr.optJSONArray(i) ?: continue
                    add(
                        SmokeSnap(
                            id = a.optInt(0),
                            x = a.optDouble(1).toFloat(),
                            y = a.optDouble(2).toFloat(),
                            radius = a.optDouble(3, 55.0).toFloat(),
                            ttl = a.optDouble(4, 1.0).toFloat()
                        )
                    )
                }
            }
        }

        val drArr = msg.optJSONArray("dr")
        val drones = buildList {
            if (drArr != null) {
                for (i in 0 until drArr.length()) {
                    val a = drArr.optJSONArray(i) ?: continue
                    val dFlags = a.optInt(10, 0)
                    val kIdx = a.optInt(3, 0).coerceIn(0, IDX_TO_DRONE.lastIndex)
                    add(
                        DroneSnap(
                            id = a.optInt(0),
                            team = a.optInt(2),
                            kind = IDX_TO_DRONE[kIdx],
                            x = a.optDouble(4).toFloat(),
                            y = a.optDouble(5).toFloat(),
                            angle = a.optDouble(7, 0.0).toFloat(),
                            hp = a.optInt(8, 0),
                            maxHp = a.optInt(9, 40),
                            stunned = (dFlags and 1) != 0,
                            firing = (dFlags and 2) != 0
                        )
                    )
                }
            }
        }

        val dpArr = msg.optJSONArray("dp")
        val deployables = buildList {
            if (dpArr != null) {
                for (i in 0 until dpArr.length()) {
                    val a = dpArr.optJSONArray(i) ?: continue
                    val kIdx = a.optInt(3, 0).coerceIn(0, IDX_TO_DEPLOYABLE.lastIndex)
                    add(
                        DeployableSnap(
                            id = a.optInt(0),
                            team = a.optInt(2),
                            kind = IDX_TO_DEPLOYABLE[kIdx],
                            x = a.optDouble(4).toFloat(),
                            y = a.optDouble(5).toFloat(),
                            angle = a.optDouble(7, 0.0).toFloat(),
                            active = a.optInt(11, 0) != 0
                        )
                    )
                }
            }
        }

        val asArr = msg.optJSONArray("as")
        val airstrikes = buildList {
            if (asArr != null) {
                for (i in 0 until asArr.length()) {
                    val a = asArr.optJSONArray(i) ?: continue
                    add(
                        AirstrikeSnap(
                            id = a.optInt(0),
                            team = a.optInt(2),
                            startX = a.optDouble(3).toFloat(),
                            startY = a.optDouble(4).toFloat(),
                            endX = a.optDouble(5).toFloat(),
                            endY = a.optDouble(6).toFloat(),
                            radius = a.optDouble(7, 50.0).toFloat(),
                            phase = if (a.optInt(8, 0) == 0) "warning" else "striking",
                            progress = a.optDouble(9, 0.0).toFloat(),
                            kind = IDX_TO_AIRSTRIKE_KIND[a.optInt(10, 0).coerceIn(0, IDX_TO_AIRSTRIKE_KIND.lastIndex)]
                        )
                    )
                }
            }
        }

        val fzArr = msg.optJSONArray("fz")
        val fireZones = buildList {
            if (fzArr != null) {
                for (i in 0 until fzArr.length()) {
                    val a = fzArr.optJSONArray(i) ?: continue
                    add(
                        FireZoneSnap(
                            id = a.optInt(0),
                            x = a.optDouble(1).toFloat(),
                            y = a.optDouble(2).toFloat(),
                            radius = a.optDouble(3, 52.0).toFloat(),
                            ttl = a.optDouble(4, 3.0).toFloat(),
                            team = a.optInt(5, 0)
                        )
                    )
                }
            }
        }

        val doorsArr = msg.optJSONArray("drs")
        val doors = if (doorsArr != null) {
            buildList {
                for (i in 0 until doorsArr.length()) {
                    val a = doorsArr.optJSONArray(i) ?: continue
                    val stIdx = a.optInt(2, 0).coerceIn(0, IDX_TO_DOOR_STATE.lastIndex)
                    add(
                        DoorSnap(
                            id = a.optInt(0),
                            openAngle = a.optDouble(1, 0.0).toFloat() / 100f,
                            state = IDX_TO_DOOR_STATE[stIdx],
                            hp = a.optInt(3, 0)
                        )
                    )
                }
            }
        } else {
            previousDoors
        }

        val doArr = msg.optJSONArray("do")
        val destroyed = buildSet {
            if (doArr != null) {
                for (i in 0 until doArr.length()) add(doArr.optInt(i))
            }
        }

        val evArr = msg.optJSONArray("ev")
        val events = buildList {
            if (evArr != null) {
                for (i in 0 until evArr.length()) {
                    val a = evArr.optJSONArray(i) ?: continue
                    val eIdx = a.optInt(2, 5).coerceIn(0, IDX_TO_EV.lastIndex)
                    add(
                        ArenaEventSnap(
                            seq = a.optInt(0),
                            kind = IDX_TO_EV[eIdx],
                            x = a.optDouble(3).toFloat(),
                            y = a.optDouble(4).toFloat(),
                            team = a.optInt(5, 0),
                            radius = a.optDouble(6, 16.0).toFloat(),
                            actorId = a.optInt(7, -1),
                            targetId = a.optInt(8, -1)
                        )
                    )
                }
            }
        }

        return ArenaLiveFrame(
            soldiers = soldiers,
            projectiles = projectiles,
            smokeClouds = smokes,
            drones = drones,
            deployables = deployables,
            airstrikes = airstrikes,
            fireZones = fireZones,
            doors = doors,
            destroyedObstacleIds = destroyed,
            events = events,
            zoneRadius = msg.optDouble("zr", 960.0).toFloat(),
            elapsedMs = msg.optLong("t", 0L),
            generation = msg.optInt("gen", 1),
            objectives = msg.optJSONObject("obj")?.let { decodeObjectives(it) }
        )
    }

    fun decodeObjectives(obj: JSONObject): MatchObjectiveState {
        val scoresArr = obj.optJSONArray("teamScores")
        val scores = buildList {
            if (scoresArr != null) {
                for (i in 0 until scoresArr.length()) add(scoresArr.optInt(i, 0))
            }
        }
        val zonesArr = obj.optJSONArray("zones")
        val zones = buildList {
            if (zonesArr != null) {
                for (i in 0 until zonesArr.length()) {
                    val z = zonesArr.optJSONObject(i) ?: continue
                    add(
                        CaptureZoneSnapshot(
                            id = z.optInt("id", i),
                            label = z.optString("label", "A"),
                            x = z.optDouble("x", 0.0).toFloat(),
                            y = z.optDouble("y", 0.0).toFloat(),
                            radius = z.optDouble("radius", 72.0).toFloat(),
                            ownerTeam = z.optInt("ownerTeam", -1),
                            progress = z.optDouble("progress", 0.0).toFloat(),
                            capturingTeam = z.optInt("capturingTeam", -1),
                            contested = z.optBoolean("contested", false)
                        )
                    )
                }
            }
        }
        val bombObj = obj.optJSONObject("bomb")
        val bomb = bombObj?.let { b ->
            val sitesArr = b.optJSONArray("sites")
            val sites = buildList {
                if (sitesArr != null) {
                    for (i in 0 until sitesArr.length()) {
                        val s = sitesArr.optJSONObject(i) ?: continue
                        add(
                            BombSiteDef(
                                label = s.optString("label", if (i == 0) "A" else "B"),
                                x = s.optDouble("x", 0.0).toFloat(),
                                y = s.optDouble("y", 0.0).toFloat(),
                                radius = s.optDouble("radius", 56.0).toFloat()
                            )
                        )
                    }
                }
            }
            BombObjectiveSnapshot(
                phase = b.optString("phase", "idle"),
                attackerTeam = b.optInt("attackerTeam", 0),
                defenderTeam = b.optInt("defenderTeam", 1),
                carrierId = b.optInt("carrierId", -1),
                x = b.optDouble("x", 0.0).toFloat(),
                y = b.optDouble("y", 0.0).toFloat(),
                siteLabel = b.optString("siteLabel", ""),
                timer = b.optDouble("timer", 0.0).toFloat(),
                maxTimer = b.optDouble("maxTimer", 18.0).toFloat(),
                defuseProgress = b.optDouble("defuseProgress", 0.0).toFloat(),
                sites = sites
            )
        }
        return MatchObjectiveState(
            mode = obj.optString("mode", "elimination"),
            targetScore = obj.optInt("targetScore", 100),
            teamScores = scores,
            zones = zones,
            bomb = bomb,
            firstBloodTeam = obj.optInt("firstBloodTeam", -1),
            firstBloodSoldierId = obj.optInt("firstBloodSoldierId", -1)
        )
    }

    fun decodeTournament(obj: JSONObject): TournamentBracket {
        val mArr = obj.optJSONArray("matches")
        val matches = buildList {
            if (mArr != null) {
                for (i in 0 until mArr.length()) {
                    val m = mArr.optJSONObject(i) ?: continue
                    add(
                        TournamentMatch(
                            matchId = m.optString("matchId"),
                            round = m.optInt("round", 1),
                            slot = m.optInt("slot", i),
                            teamA = m.optInt("teamA", -1),
                            teamB = m.optInt("teamB", -1),
                            winnerTeam = m.optInt("winnerTeam", -1),
                            status = m.optString("status", "pending")
                        )
                    )
                }
            }
        }
        return TournamentBracket(
            active = obj.optBoolean("active", false),
            totalTeams = obj.optInt("totalTeams", 0),
            currentRound = obj.optInt("currentRound", 1),
            activeMatchId = obj.optString("activeMatchId").takeIf { it.isNotBlank() && it != "null" },
            championTeam = obj.optInt("championTeam", -1),
            matches = matches
        )
    }

    fun decodeLiveOdds(obj: JSONObject): LiveOddsSnapshot {
        val tArr = obj.optJSONArray("teams")
        val teams = buildList {
            if (tArr != null) {
                for (i in 0 until tArr.length()) {
                    val t = tArr.optJSONObject(i) ?: continue
                    add(
                        TeamLiveOdds(
                            team = t.optInt("team", i),
                            probability = t.optDouble("probability", 0.33),
                            odds = t.optDouble("odds", 2.0),
                            trend = t.optString("trend", "flat")
                        )
                    )
                }
            }
        }
        val wcObj = obj.optJSONObject("weaponClassOdds")
        val wcOdds = buildMap<String, Double> {
            if (wcObj != null) {
                val keys = wcObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    put(k, wcObj.optDouble(k, 2.5))
                }
            }
        }
        return LiveOddsSnapshot(
            locked = obj.optBoolean("locked", false),
            lockReason = obj.optString("lockReason").takeIf { it.isNotBlank() && it != "null" },
            teams = teams,
            firstBloodOpen = obj.optBoolean("firstBloodOpen", false),
            weaponClassOdds = wcOdds,
            updatedAt = obj.optLong("updatedAt", 0L)
        )
    }

    fun decodeSideBets(arr: JSONArray?): List<SideBetSummary> = buildList {
        if (arr == null) return@buildList
        for (i in 0 until arr.length()) {
            val b = arr.optJSONObject(i) ?: continue
            add(
                SideBetSummary(
                    betId = b.optString("betId"),
                    clientId = b.optString("clientId"),
                    displayName = b.optString("displayName", "Operador"),
                    market = b.optString("market", "first_blood"),
                    selection = b.optString("selection"),
                    selectionLabel = b.optString("selectionLabel"),
                    amount = b.optInt("amount", 0),
                    odds = b.optDouble("odds", 1.0),
                    status = b.optString("status", "open"),
                    payout = b.optInt("payout", 0)
                )
            )
        }
    }

    fun decodeSquadProfiles(arr: JSONArray?): List<SquadCustomProfile> = buildList {
        if (arr == null) return@buildList
        for (i in 0 until arr.length()) {
            val p = arr.optJSONObject(i) ?: continue
            val slotsArr = p.optJSONArray("slots")
            val slots = buildList {
                if (slotsArr != null) {
                    for (j in 0 until slotsArr.length()) {
                        val s = slotsArr.optJSONObject(j)
                        if (s == null) {
                            add(SquadSlotLoadout())
                        } else {
                            add(
                                SquadSlotLoadout(
                                    weaponId = s.optString("weaponId").takeIf { it.isNotBlank() && it != "null" },
                                    ammoType = s.optString("ammoType").takeIf { it.isNotBlank() && it != "null" }
                                )
                            )
                        }
                    }
                }
            }
            add(
                SquadCustomProfile(
                    index = p.optInt("index", i),
                    name = p.optString("name").takeIf { it.isNotBlank() && it != "null" },
                    colorHex = p.optString("color").takeIf { it.isNotBlank() && it != "null" },
                    accentHex = p.optString("accent").takeIf { it.isNotBlank() && it != "null" },
                    slots = slots
                )
            )
        }
    }

    fun decodeGenerationVault(arr: JSONArray?): List<GenerationSnapshotSummary> = buildList {
        if (arr == null) return@buildList
        for (i in 0 until arr.length()) {
            val s = arr.optJSONObject(i) ?: continue
            add(
                GenerationSnapshotSummary(
                    id = s.optString("id"),
                    label = s.optString("label", "Gen ${s.optInt("generation", 1)}"),
                    generation = s.optInt("generation", 1),
                    bestFitness = s.optDouble("bestFitness", 0.0),
                    avgFitness = s.optDouble("avgFitness", 0.0),
                    mutationRate = s.optDouble("mutationRate", 0.0),
                    savedAt = s.optString("savedAt"),
                    source = s.optString("source", "manual")
                )
            )
        }
    }

    fun decodeDuelConfig(obj: JSONObject): DuelConfig = DuelConfig(
        active = obj.optBoolean("active", false),
        snapshotAId = obj.optString("snapshotAId"),
        snapshotALabel = obj.optString("snapshotALabel"),
        snapshotBId = obj.optString("snapshotBId"),
        snapshotBLabel = obj.optString("snapshotBLabel")
    )

    fun decodeDuelResult(obj: JSONObject): DuelResultPayload {
        fun parseStats(s: JSONObject?): DuelTeamStats = DuelTeamStats(
            team = s?.optInt("team", 0) ?: 0,
            label = s?.optString("label", "Equipo") ?: "Equipo",
            kills = s?.optInt("kills", 0) ?: 0,
            damage = s?.optInt("damage", 0) ?: 0,
            survivors = s?.optInt("survivors", 0) ?: 0,
            fitnessAvg = s?.optDouble("fitnessAvg", 0.0) ?: 0.0
        )
        return DuelResultPayload(
            snapshotAId = obj.optString("snapshotAId"),
            snapshotALabel = obj.optString("snapshotALabel"),
            snapshotBId = obj.optString("snapshotBId"),
            snapshotBLabel = obj.optString("snapshotBLabel"),
            winnerSide = obj.optString("winnerSide", "draw"),
            durationMs = obj.optLong("durationMs", 0L),
            statsA = parseStats(obj.optJSONObject("statsA")),
            statsB = parseStats(obj.optJSONObject("statsB")),
            finishedAt = obj.optString("finishedAt")
        )
    }

    fun decodeProgression(obj: JSONObject): ProgressionSnapshot {
        val mArr = obj.optJSONArray("missions")
        val missions = buildList {
            if (mArr != null) {
                for (i in 0 until mArr.length()) {
                    val m = mArr.optJSONObject(i) ?: continue
                    add(
                        MissionProgress(
                            id = m.optString("id"),
                            title = m.optString("title"),
                            description = m.optString("description"),
                            progress = m.optInt("progress", 0),
                            target = m.optInt("target", 1),
                            rewardCredits = m.optInt("rewardCredits", 0),
                            status = m.optString("status", "active")
                        )
                    )
                }
            }
        }
        val aArr = obj.optJSONArray("achievements")
        val achievements = buildList {
            if (aArr != null) {
                for (i in 0 until aArr.length()) {
                    val a = aArr.optJSONObject(i) ?: continue
                    add(
                        AchievementState(
                            id = a.optString("id"),
                            title = a.optString("title"),
                            description = a.optString("description"),
                            progress = a.optInt("progress", 0),
                            target = a.optInt("target", 1),
                            rewardCredits = a.optInt("rewardCredits", 0),
                            unlocked = a.optBoolean("unlocked", false),
                            claimed = a.optBoolean("claimed", false)
                        )
                    )
                }
            }
        }
        return ProgressionSnapshot(
            dayKey = obj.optString("dayKey"),
            missions = missions,
            achievements = achievements
        )
    }

    fun decodeAiOverlay(obj: JSONObject): AiTelemetryOverlay {
        val heatArr = obj.optJSONArray("heat")
        val heat = buildList {
            if (heatArr != null) {
                for (i in 0 until heatArr.length()) add(heatArr.optInt(i, 0))
            }
        }
        val bbArr = obj.optJSONArray("blackboards")
        val bbs = buildList {
            if (bbArr != null) {
                for (i in 0 until bbArr.length()) {
                    val b = bbArr.optJSONObject(i) ?: continue
                    add(
                        AiBlackboardEntry(
                            team = b.optInt("team", i),
                            focusTargetId = b.optInt("focusTargetId", -1),
                            suppressorId = b.optInt("suppressorId", -1),
                            flankerId = b.optInt("flankerId", -1),
                            breacherId = b.optInt("breacherId", -1),
                            breachDoorId = b.optInt("breachDoorId", -1),
                            woundedAllyId = b.optInt("woundedAllyId", -1),
                            downedAllyId = b.optInt("downedAllyId", -1),
                            hasRecon = b.optBoolean("hasRecon", false),
                            contactCount = b.optInt("contactCount", 0)
                        )
                    )
                }
            }
        }
        return AiTelemetryOverlay(
            cols = obj.optInt("cols", 20),
            rows = obj.optInt("rows", 13),
            heat = heat,
            blackboards = bbs,
            updatedAt = obj.optLong("updatedAt", 0L)
        )
    }
}
