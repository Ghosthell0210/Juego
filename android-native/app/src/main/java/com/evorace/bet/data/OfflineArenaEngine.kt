package com.evorace.bet.data

import android.content.Context
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/**
 * Lightweight native Kotlin offline arena simulator powering 2D Canvas and 3D Vulkan/GL views
 * without requiring network access. Uses isolated SharedPreferences credits (evorace_offline_prefs).
 */
class OfflineArenaEngine(context: Context) {
    private val prefs = context.getSharedPreferences("evorace_offline_prefs", Context.MODE_PRIVATE)

    private var credits: Int = prefs.getInt("credits", 1000).coerceAtLeast(0)
    private var generation: Int = prefs.getInt("generation", 1).coerceAtLeast(1)
    private var mapKey: String = prefs.getString("map_key", "bunker") ?: "bunker"
    private var weather: String = prefs.getString("weather", "dry") ?: "dry"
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

    private val mapW = 1600f
    private val mapH = 1000f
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
        val maxAmmo: Int = 30,
        var fireCd: Float = 0f,
        var firingTimer: Float = 0f,
        var reloadTimer: Float = 0f,
        var healTimer: Float = 0f,
        var juggernautTimer: Float = 0f,
        var kills: Int = 0,
        var streak: Int = 0,
        var lastStreak: String? = null,
        var damageDealt: Int = 0,
        var vx: Float = 0f,
        var vy: Float = 0f
    )

    private class SimProj(
        val id: Int,
        val ownerId: Int,
        val team: Int,
        var x: Float,
        var y: Float,
        val vx: Float,
        val vy: Float,
        val damage: Int,
        var life: Float,
        val kind: String = "bullet",
        val grenadeType: String? = null
    )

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
    private val events = mutableListOf<ArenaEventSnap>()
    private val rng = Random(System.currentTimeMillis())

    companion object {
        private val TIER_1 = listOf("recon_drone", "claymore_mine", "smoke_mortar", "supply_drop")
        private val TIER_2 = listOf("hunter_drone", "trophy_system", "kamikaze_drone", "field_medic", "sentry_turret", "emp_jammer")
        private val TIER_3 = listOf("airstrike", "napalm_mortar", "drone_swarm", "juggernaut", "reinforcement")
        private val ROLE_PATTERN = arrayOf("assault", "sniper", "medic", "cqb", "assault")
        private val WEAPON_PATTERN = arrayOf("mk18", "awm", "mp5", "m870", "ak103")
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
        prefs.edit().putString("map_key", key).apply()
        resetRound(keepLobby = phase == "LOBBY")
    }

    fun toggleWeather() {
        weather = if (weather == "dry") "wet" else "dry"
        prefs.edit().putString("weather", weather).apply()
    }

    fun placeBet(teamIdx: Int, amount: Int): String? {
        if (phase != "LOBBY") return "Solo puedes apostar en el lobby offline."
        if (teamIdx !in 0..2 || amount <= 0) return "Apuesta inválida."
        betTeam?.let { credits += betAmount }
        val clamped = min(credits, amount)
        if (clamped <= 0) return "Sin créditos offline suficientes."
        credits -= clamped
        betTeam = teamIdx
        betAmount = clamped
        prefs.edit().putInt("credits", credits).apply()
        return null
    }

    fun cancelBet() {
        if (phase == "LOBBY" && betTeam != null) {
            credits += betAmount
            betTeam = null
            betAmount = 0
            prefs.edit().putInt("credits", credits).apply()
        }
    }

    fun claimBonus(): String {
        return if (credits < 200) {
            credits = 1000
            prefs.edit().putInt("credits", credits).apply()
            "Créditos offline recargados a 1000 cr."
        } else {
            "Recarga offline disponible al bajar de 200 cr."
        }
    }

    fun resetRound(keepLobby: Boolean = false) {
        seed = 1000 + rng.nextInt(8999)
        currentMap = buildMap(mapKey, seed)
        soldiers.clear()
        projs.clear()
        drones.clear()
        deployables.clear()
        smokes.clear()
        strikes.clear()
        fireZones.clear()
        events.clear()
        reinforcedTeams.clear()
        elapsedSec = 0f
        zoneRadius = 960f
        lastFinish = null
        phase = if (keepLobby) "LOBBY" else "RACING"

        val spawnCenters = arrayOf(
            240f to 240f,
            1360f to 240f,
            800f to 800f
        )
        for (team in 0..2) {
            val (cx, cy) = spawnCenters[team]
            for (slot in 0 until 5) {
                val id = team * 5 + slot
                val ang = slot * (2f * PI.toFloat() / 5f)
                val sx = (cx + cos(ang) * 48f).coerceIn(80f, mapW - 80f)
                val sy = (cy + sin(ang) * 48f).coerceIn(80f, mapH - 80f)
                val role = ROLE_PATTERN[slot]
                val maxHp = if (role == "cqb") 120 else 100
                soldiers.add(
                    SimSoldier(
                        id = id,
                        team = team,
                        role = role,
                        weaponId = WEAPON_PATTERN[slot],
                        x = sx,
                        y = sy,
                        angle = atan2(mapH * 0.5f - sy, mapW * 0.5f - sx),
                        hp = maxHp,
                        maxHp = maxHp,
                        armor = if (role == "cqb") 75 else 50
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
        if (elapsedSec > 18f) {
            zoneRadius = max(130f, zoneRadius - dt * 11f)
        }

        // Update soldiers
        for (s in soldiers) {
            if (!s.alive) continue
            s.fireCd = max(0f, s.fireCd - dt)
            s.firingTimer = max(0f, s.firingTimer - dt)
            s.healTimer = max(0f, s.healTimer - dt)
            s.juggernautTimer = max(0f, s.juggernautTimer - dt)

            // Storm ring damage
            val dCenter = hypot(s.x - mapW * 0.5f, s.y - mapH * 0.5f)
            if (dCenter > zoneRadius) {
                s.hp -= (if (rng.nextFloat() < dt * 2.5f) 3 else 0)
                if (s.hp <= 0) {
                    s.alive = false
                    pushEvent("kill", s.x, s.y, s.team, 24f, -1, s.id)
                    continue
                }
            }

            if (s.reloadTimer > 0f) {
                s.reloadTimer -= dt
                if (s.reloadTimer <= 0f) s.ammo = s.maxAmmo
            }

            val enemy = findNearestEnemy(s.x, s.y, s.team)
            if (enemy != null) {
                val dx = enemy.x - s.x
                val dy = enemy.y - s.y
                val dist = hypot(dx, dy).coerceAtLeast(1f)
                s.angle = atan2(dy, dx)

                val desiredDist = if (s.role == "sniper") 420f else if (s.role == "cqb") 110f else 220f
                var moveX = 0f
                var moveY = 0f
                if (dist > desiredDist + 25f) {
                    moveX = dx / dist
                    moveY = dy / dist
                } else if (dist < desiredDist - 25f) {
                    moveX = -dx / dist
                    moveY = -dy / dist
                }
                // Pull inward from zone edge
                if (dCenter > zoneRadius - 70f) {
                    moveX += (mapW * 0.5f - s.x) / dCenter.coerceAtLeast(1f)
                    moveY += (mapH * 0.5f - s.y) / dCenter.coerceAtLeast(1f)
                }
                // Slight strafe
                moveX += -dy / dist * 0.35f * sin(elapsedSec * 2.1f + s.id)
                moveY += dx / dist * 0.35f * sin(elapsedSec * 2.1f + s.id)
                val mLen = hypot(moveX, moveY).coerceAtLeast(1f)
                val spd = if (s.juggernautTimer > 0f) 66f else 92f
                s.vx = (moveX / mLen) * spd
                s.vy = (moveY / mLen) * spd
                s.x = (s.x + s.vx * dt).coerceIn(55f, mapW - 55f)
                s.y = (s.y + s.vy * dt).coerceIn(55f, mapH - 55f)

                if (s.reloadTimer <= 0f && s.fireCd <= 0f && dist < 680f) {
                    if (s.ammo <= 0) {
                        s.reloadTimer = 1.4f
                        pushEvent("reload", s.x, s.y, s.team, 12f, s.id, -1)
                    } else {
                        s.ammo -= 1
                        s.firingTimer = 0.14f
                        s.fireCd = when (s.role) {
                            "sniper" -> 0.95f
                            "cqb" -> 0.42f
                            else -> 0.24f
                        }
                        val spread = (rng.nextFloat() - 0.5f) * 0.14f
                        val ang = s.angle + spread
                        val bSpd = 680f
                        projs.add(
                            SimProj(
                                id = nextProjId++,
                                ownerId = s.id,
                                team = s.team,
                                x = s.x + cos(ang) * 18f,
                                y = s.y + sin(ang) * 18f,
                                vx = cos(ang) * bSpd,
                                vy = sin(ang) * bSpd,
                                damage = if (s.role == "sniper") 28 else 11,
                                life = 1.25f
                            )
                        )
                    }
                }
            }
        }

        stepProjectiles(dt)
        stepDrones(dt)
        stepDeployables(dt)
        stepStrikes(dt)
        stepFireZones(dt)
        smokes.forEach { it.ttl -= dt }
        smokes.removeAll { it.ttl <= 0f }

        // Check winner
        val aliveTeams = soldiers.filter { it.alive }.map { it.team }.distinct()
        if (aliveTeams.size <= 1) {
            val winnerTeam = aliveTeams.firstOrNull() ?: 0
            finishRound(winnerTeam)
        }
    }

    private fun stepProjectiles(dt: Float) {
        val it = projs.iterator()
        while (it.hasNext()) {
            val p = it.next()
            p.x += p.vx * dt
            p.y += p.vy * dt
            p.life -= dt
            if (p.life <= 0f || p.x < 0f || p.x > mapW || p.y < 0f || p.y > mapH) {
                it.remove()
                continue
            }
            // Hit check
            val victim = soldiers.firstOrNull { s ->
                s.alive && s.team != p.team && hypot(s.x - p.x, s.y - p.y) < 19f
            }
            if (victim != null) {
                val dmg = if (victim.juggernautTimer > 0f) max(1, (p.damage * 0.6f).toInt()) else p.damage
                applyDamage(p.ownerId, victim, dmg, p.x, p.y)
                it.remove()
            }
        }
    }

    private fun applyDamage(attackerId: Int, victim: SimSoldier, amount: Int, x: Float, y: Float) {
        if (!victim.alive) return
        val attacker = soldiers.find { it.id == attackerId }
        victim.hp -= amount
        attacker?.damageDealt = (attacker?.damageDealt ?: 0) + amount
        if (victim.hp <= 0) {
            victim.hp = 0
            victim.alive = false
            pushEvent("kill", x, y, attacker?.team ?: victim.team, 28f, attackerId, victim.id)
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
                        p.kind == "grenade" && p.team != dp.team && hypot(p.x - dp.x, p.y - dp.y) < 165f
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
        pushEvent("explosion", x, y, team, radius, ownerId)
        soldiers.filter { it.alive && it.team != team && hypot(it.x - x, it.y - y) <= radius }.forEach { s ->
            val dmg = if (s.juggernautTimer > 0f) max(1, (baseDmg * 0.6f).toInt()) else baseDmg
            applyDamage(ownerId, s, dmg, s.x, s.y)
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
                credits += (betAmount * 2.5f).toInt()
            }
            betTeam = null
            betAmount = 0
        }
        prefs.edit().putInt("credits", credits).putInt("generation", generation).apply()
        val winnerName = DEFAULT_SQUADS.getOrNull(winnerTeam)?.name ?: "Escuadrón ${winnerTeam + 1}"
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
        val pools = mutableListOf(0, 0, 0)
        betTeam?.let { if (it in 0..2) pools[it] += betAmount }
        return RoomUiState(
            roomCode = "OFFLINE",
            isGlobal = false,
            arenaSubMode = "rookie",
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
            squadsMeta = DEFAULT_SQUADS,
            arenaMap = currentMap,
            lastFinish = lastFinish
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
                suppression = 0,
                bleedRate = 0f,
                alive = s.alive,
                firing = s.firingTimer > 0f,
                meleeing = false,
                healing = s.healTimer > 0f,
                inCover = false,
                aiming = s.firingTimer > 0f,
                crouching = false,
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
                aiState = if (s.juggernautTimer > 0f) "push" else "engage",
                tacticalAction = "none",
                opticKind = "holo",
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
            events = drained,
            zoneRadius = zoneRadius,
            elapsedMs = (elapsedSec * 1000L).toLong(),
            generation = generation
        )
    }

    private fun buildMap(key: String, mapSeed: Int): ArenaMapInfo {
        val obstacles = listOf(
            ArenaObstacle(1, 520f, 320f, 160f, 34f, "wall", "concrete", 64f),
            ArenaObstacle(2, 920f, 320f, 160f, 34f, "wall", "concrete", 64f),
            ArenaObstacle(3, 520f, 646f, 160f, 34f, "wall", "concrete", 64f),
            ArenaObstacle(4, 920f, 646f, 160f, 34f, "wall", "concrete", 64f),
            ArenaObstacle(5, 750f, 450f, 100f, 100f, "pillar", "steel", 72f),
            ArenaObstacle(6, 360f, 460f, 64f, 80f, "crate", "wood", 40f),
            ArenaObstacle(7, 1176f, 460f, 64f, 80f, "crate", "wood", 40f)
        )
        return ArenaMapInfo(
            key = key,
            name = mapNameEs(key),
            seed = mapSeed,
            width = mapW,
            height = mapH,
            obstacles = obstacles,
            elevationZones = emptyList(),
            roofZones = emptyList(),
            doors = emptyList()
        )
    }
}
