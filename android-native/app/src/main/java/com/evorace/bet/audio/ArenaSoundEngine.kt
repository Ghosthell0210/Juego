package com.evorace.bet.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import java.util.concurrent.Executors
import kotlin.math.exp
import kotlin.math.sin
import kotlin.random.Random

/**
 * Lightweight native Android procedural audio cues via AudioTrack (no WebView / zero external deps).
 */
class ArenaSoundEngine {
    private val sampleRate = 22050
    private val executor = Executors.newSingleThreadExecutor()
    private val audioAttrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_GAME)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

    @Volatile
    var muted: Boolean = false

    @Volatile
    private var lastShotMs: Long = 0L

    @Volatile
    private var lastEventMs: Long = 0L

    fun playShot(isHeavy: Boolean) {
        if (muted) return
        val now = System.currentTimeMillis()
        if (now - lastShotMs < 75L) return
        lastShotMs = now
        val durationMs = if (isHeavy) 120 else 70
        playBurst(durationMs, noiseGain = if (isHeavy) 0.42f else 0.25f, toneHz = if (isHeavy) 125.0 else 190.0)
    }

    fun playBreach() {
        if (muted) return
        val now = System.currentTimeMillis()
        if (now - lastEventMs < 130L) return
        lastEventMs = now
        playBurst(180, noiseGain = 0.52f, toneHz = 95.0)
    }

    fun playShieldPing() {
        if (muted) return
        val now = System.currentTimeMillis()
        if (now - lastEventMs < 70L) return
        lastEventMs = now
        playBurst(90, noiseGain = 0.14f, toneHz = 1650.0)
    }

    fun playExplosion() {
        if (muted) return
        val now = System.currentTimeMillis()
        if (now - lastEventMs < 140L) return
        lastEventMs = now
        playBurst(320, noiseGain = 0.62f, toneHz = 68.0)
    }

    private fun playBurst(durationMs: Int, noiseGain: Float, toneHz: Double) {
        executor.execute {
            try {
                val count = (sampleRate * durationMs) / 1000
                val pcm = ShortArray(count)
                for (i in 0 until count) {
                    val t = i.toDouble() / sampleRate
                    val env = exp(-t * (1000.0 / durationMs) * 4.2)
                    val noise = (Random.nextDouble() * 2.0 - 1.0) * noiseGain
                    val tone = sin(2.0 * Math.PI * toneHz * t) * 0.35
                    val sample = ((noise + tone) * env).coerceIn(-1.0, 1.0)
                    pcm[i] = (sample * Short.MAX_VALUE).toInt().toShort()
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
                    .setBufferSizeInBytes(pcm.size * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build()
                track.write(pcm, 0, pcm.size)
                track.play()
                Thread.sleep(durationMs.toLong() + 40L)
                track.stop()
                track.release()
            } catch (_: Throwable) {
                // Ignore audio output errors on headless/muted devices
            }
        }
    }

    fun release() {
        executor.shutdownNow()
    }
}
