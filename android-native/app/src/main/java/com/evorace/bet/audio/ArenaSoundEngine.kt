package com.evorace.bet.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaPlayer
import android.media.SoundPool
import com.evorace.bet.data.weaponClassEs
import java.util.concurrent.Executors
import kotlin.math.exp
import kotlin.math.sin
import kotlin.random.Random

/**
 * Native Android audio engine powered by real recorded clips bundled under
 * assets/audio/ via SoundPool + looping rain ambient via MediaPlayer,
 * with a lightweight AudioTrack fallback if any asset fails to load.
 */
class ArenaSoundEngine(context: Context? = null) {
    private val appContext = context?.applicationContext
    private val sampleRate = 22050
    private val executor = Executors.newSingleThreadExecutor()
    private val audioAttrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_GAME)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

    private val soundPool: SoundPool? = appContext?.let {
        SoundPool.Builder()
            .setMaxStreams(10)
            .setAudioAttributes(audioAttrs)
            .build()
    }
    private val loadedIds = mutableMapOf<String, Int>()
    private val readyIds = mutableSetOf<Int>()
    private var rainPlayer: MediaPlayer? = null
    private var rainActive = false

    @Volatile
    var muted: Boolean = false
        set(value) {
            field = value
            updateRainState()
        }

    @Volatile
    var wetWeather: Boolean = false
        set(value) {
            if (field != value) {
                field = value
                updateRainState()
            }
        }

    @Volatile
    private var lastShotMs = 0L
    @Volatile
    private var lastExplosionMs = 0L
    @Volatile
    private var lastPingMs = 0L
    @Volatile
    private var lastBreachMs = 0L
    @Volatile
    private var lastUiMs = 0L

    init {
        soundPool?.setOnLoadCompleteListener { _, sampleId, status ->
            if (status == 0) {
                synchronized(readyIds) { readyIds.add(sampleId) }
            }
        }
        preloadAssets()
    }

    private fun preloadAssets() {
        val ctx = appContext ?: return
        val pool = soundPool ?: return
        val clips = listOf(
            "audio/weapons/assault_01.mp3",
            "audio/weapons/assault_02.mp3",
            "audio/weapons/assault_03.mp3",
            "audio/weapons/sniper_01.mp3",
            "audio/weapons/sniper_02.mp3",
            "audio/weapons/cqb_01.mp3",
            "audio/weapons/cqb_02.mp3",
            "audio/weapons/medic_01.mp3",
            "audio/weapons/drone_01.mp3",
            "audio/weapons/reload_01.mp3",
            "audio/combat/explosion_01.mp3",
            "audio/combat/armor_hit_01.mp3",
            "audio/combat/armor_hit_02.mp3",
            "audio/combat/grenade_throw.mp3",
            "audio/combat/smoke_hiss.mp3",
            "audio/combat/emp_shock.mp3",
            "audio/combat/melee_hit.mp3",
            "audio/combat/structure_destroy.mp3",
            "audio/combat/drone_deploy.mp3",
            "audio/ui/bet_confirm.mp3",
            "audio/ui/heal_chime.mp3",
            "audio/ui/kill_stinger.mp3",
            "audio/ui/round_start.mp3",
            "audio/ui/ui_click.wav",
            "audio/ui/victory_fanfare.mp3"
        )
        for (path in clips) {
            runCatching {
                ctx.assets.openFd(path).use { afd ->
                    loadedIds[path] = pool.load(afd, 1)
                }
            }
        }
    }

    private fun playAsset(path: String, volume: Float = 0.72f, rate: Float = 1.0f): Boolean {
        if (muted) return true
        val pool = soundPool ?: return false
        val id = loadedIds[path] ?: return false
        val isReady = synchronized(readyIds) { id in readyIds }
        if (!isReady) return false
        val clampedVol = volume.coerceIn(0.05f, 1.0f)
        val clampedRate = rate.coerceIn(0.7f, 1.4f)
        return pool.play(id, clampedVol, clampedVol, 1, 0, clampedRate) != 0
    }

    private fun pickAsset(vararg paths: String, volume: Float = 0.72f, rate: Float = 1.0f): Boolean {
        val chosen = paths[Random.nextInt(paths.size)]
        return playAsset(chosen, volume, rate)
    }

    private fun updateRainState() {
        val ctx = appContext ?: return
        val shouldPlay = wetWeather && !muted
        if (shouldPlay && !rainActive) {
            rainActive = true
            runCatching {
                val player = MediaPlayer()
                ctx.assets.openFd("audio/ambient/storm_rain_loop.wav").use { afd ->
                    player.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
                }
                player.setAudioAttributes(audioAttrs)
                player.isLooping = true
                player.setVolume(0.20f, 0.20f)
                player.prepare()
                player.start()
                rainPlayer = player
            }
        } else if (!shouldPlay && rainActive) {
            rainActive = false
            runCatching {
                rainPlayer?.stop()
                rainPlayer?.release()
            }
            rainPlayer = null
        }
    }

    fun playShot(role: String = "assault", weaponId: String = "") {
        if (muted) return
        val now = System.currentTimeMillis()
        if (now - lastShotMs < 70L) return
        lastShotMs = now
        val jitter = 0.94f + Random.nextFloat() * 0.12f
        val wLower = weaponId.lowercase()
        val wClass = if (wLower.isNotBlank()) weaponClassEs(wLower) else ""
        val played = when (wClass) {
            "launcher" -> playAsset("audio/combat/grenade_throw.mp3", volume = 0.85f, rate = 0.72f)
            "sniper" -> {
                val r = if (wLower == "barrett") 0.76f else jitter
                pickAsset("audio/weapons/sniper_01.mp3", "audio/weapons/sniper_02.mp3", volume = 0.84f, rate = r)
            }
            "dmr" -> pickAsset("audio/weapons/sniper_01.mp3", "audio/weapons/sniper_02.mp3", volume = 0.70f, rate = 1.12f * jitter)
            "shotgun" -> pickAsset("audio/weapons/cqb_01.mp3", "audio/weapons/cqb_02.mp3", volume = 0.76f, rate = 0.84f * jitter)
            "lmg" -> pickAsset("audio/weapons/assault_01.mp3", "audio/weapons/assault_03.mp3", volume = 0.66f, rate = 0.88f * jitter)
            "battle_rifle" -> pickAsset("audio/weapons/assault_02.mp3", "audio/weapons/sniper_02.mp3", volume = 0.68f, rate = 0.92f * jitter)
            "smg" -> pickAsset("audio/weapons/cqb_01.mp3", "audio/weapons/cqb_02.mp3", volume = 0.56f, rate = 1.18f * jitter)
            "pistol" -> {
                val r = if (wLower == "deagle") 0.85f else 1.24f
                playAsset("audio/weapons/medic_01.mp3", volume = if (wLower == "deagle") 0.70f else 0.52f, rate = r)
            }
            "carbine" -> pickAsset("audio/weapons/assault_01.mp3", "audio/weapons/assault_02.mp3", volume = 0.56f, rate = 1.06f * jitter)
            "rifle" -> pickAsset("audio/weapons/assault_01.mp3", "audio/weapons/assault_02.mp3", "audio/weapons/assault_03.mp3", volume = 0.58f, rate = jitter)
            else -> when (role) {
                "sniper" -> pickAsset("audio/weapons/sniper_01.mp3", "audio/weapons/sniper_02.mp3", volume = 0.78f, rate = jitter)
                "cqb" -> pickAsset("audio/weapons/cqb_01.mp3", "audio/weapons/cqb_02.mp3", volume = 0.62f, rate = jitter)
                "medic" -> playAsset("audio/weapons/medic_01.mp3", volume = 0.56f, rate = jitter)
                "drone" -> playAsset("audio/weapons/drone_01.mp3", volume = 0.48f, rate = jitter)
                else -> pickAsset("audio/weapons/assault_01.mp3", "audio/weapons/assault_02.mp3", "audio/weapons/assault_03.mp3", volume = 0.56f, rate = jitter)
            }
        }
        if (!played) {
            val isHeavy = wClass == "sniper" || wClass == "launcher" || wClass == "battle_rifle" || role == "sniper"
            playSynthTone(if (isHeavy) 0.11 else 0.055, if (isHeavy) 118.0 else 210.0, 0.28f)
        }
    }

    fun playExplosion(heavy: Boolean = false) {
        if (muted) return
        val now = System.currentTimeMillis()
        if (now - lastExplosionMs < 150L) return
        lastExplosionMs = now
        val rate = if (heavy) 0.84f + Random.nextFloat() * 0.08f else 0.94f + Random.nextFloat() * 0.12f
        val vol = if (heavy) 0.98f else 0.88f
        if (!playAsset("audio/combat/explosion_01.mp3", volume = vol, rate = rate)) {
            playSynthTone(if (heavy) 0.36 else 0.28, if (heavy) 58.0 else 70.0, 0.50f)
        }
    }

    fun playBreach() {
        if (muted) return
        val now = System.currentTimeMillis()
        if (now - lastBreachMs < 140L) return
        lastBreachMs = now
        if (!playAsset("audio/combat/structure_destroy.mp3", volume = 0.78f, rate = 1.0f)) {
            playSynthTone(0.18, 95.0, 0.36f)
        }
    }

    fun playShieldPing() {
        if (muted) return
        val now = System.currentTimeMillis()
        if (now - lastPingMs < 95L) return
        lastPingMs = now
        if (!pickAsset("audio/combat/armor_hit_01.mp3", "audio/combat/armor_hit_02.mp3", volume = 0.58f, rate = 1.08f)) {
            playSynthTone(0.06, 980.0, 0.20f)
        }
    }

    fun playGrenadeThrow() = playAsset("audio/combat/grenade_throw.mp3", volume = 0.55f)
    fun playSmoke() = playAsset("audio/combat/smoke_hiss.mp3", volume = 0.48f)
    fun playEmp() = playAsset("audio/combat/emp_shock.mp3", volume = 0.65f)
    fun playMelee() = playAsset("audio/combat/melee_hit.mp3", volume = 0.62f)
    fun playDroneDeploy() = playAsset("audio/combat/drone_deploy.mp3", volume = 0.62f)
    fun playReload() = playAsset("audio/weapons/reload_01.mp3", volume = 0.36f)
    fun playKill() = playAsset("audio/ui/kill_stinger.mp3", volume = 0.66f)
    fun playHeal() = playAsset("audio/ui/heal_chime.mp3", volume = 0.46f)
    fun playBetConfirm() = playAsset("audio/ui/bet_confirm.mp3", volume = 0.70f)
    fun playRoundStart() = playAsset("audio/ui/round_start.mp3", volume = 0.75f)
    fun playVictory() = playAsset("audio/ui/victory_fanfare.mp3", volume = 0.80f)

    fun playUiClick() {
        if (muted) return
        val now = System.currentTimeMillis()
        if (now - lastUiMs < 60L) return
        lastUiMs = now
        playAsset("audio/ui/ui_click.wav", volume = 0.40f)
    }

    private fun playSynthTone(durationSec: Double, baseFreq: Double, gain: Float) {
        executor.execute {
            if (muted) return@execute
            try {
                val count = (sampleRate * durationSec).toInt().coerceAtLeast(64)
                val samples = ShortArray(count)
                for (i in 0 until count) {
                    val t = i.toDouble() / sampleRate
                    val env = exp(-t * 16.0)
                    val tone = sin(2.0 * Math.PI * baseFreq * t) * 0.45
                    val noise = (Random.nextDouble() * 2.0 - 1.0) * 0.55
                    val mixed = ((tone + noise) * env * gain * Short.MAX_VALUE).toInt()
                    samples[i] = mixed.coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort()
                }
                val track = AudioTrack.Builder()
                    .setAudioAttributes(audioAttrs)
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sampleRate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setBufferSizeInBytes(samples.size * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build()
                track.write(samples, 0, samples.size)
                track.play()
                Thread.sleep((durationSec * 1000).toLong() + 30L)
                track.stop()
                track.release()
            } catch (_: Throwable) {
                // Audio cue skipped cleanly if audio device is busy
            }
        }
    }

    fun release() {
        rainActive = false
        runCatching {
            rainPlayer?.stop()
            rainPlayer?.release()
        }
        rainPlayer = null
        runCatching { soundPool?.release() }
        executor.shutdownNow()
    }
}
