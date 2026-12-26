package com.evorace.bet.ui

import com.google.android.filament.Engine
import com.google.android.filament.Texture
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Deterministic procedural PBR texture atlas for gritty realistic military visuals.
 * Each material set supplies:
 *  - albedo (SRGB8_A8, mipmapped)
 *  - normal (RGBA8 linear tangent-space, derived via Sobel gradient from height field)
 *  - orm (RGBA8 linear packed: R = AO, G = Roughness, B = Metallic, A = Wet Puddle / Cavity Mask)
 * Zero network calls, zero missing assets, consistent across all procedural arena maps.
 */
data class PbrTextureSet(
    val albedo: Texture,
    val normal: Texture,
    val orm: Texture
)

data class RawTextureData(
    val size: Int,
    val rgba: ByteArray,
    val srgb: Boolean
)

data class RawPbrTextureSet(
    val albedo: RawTextureData,
    val normal: RawTextureData,
    val orm: RawTextureData
)

data class RawPbrAtlas(
    val asphalt: RawPbrTextureSet,
    val concrete: RawPbrTextureSet,
    val steel: RawPbrTextureSet,
    val woodCrate: RawPbrTextureSet,
    val kevlar: RawPbrTextureSet,
    val scorchDecal: RawTextureData,
    val muzzleStar: RawTextureData
)

class ArenaPbrTextures(
    val asphalt: PbrTextureSet,
    val concrete: PbrTextureSet,
    val steel: PbrTextureSet,
    val woodCrate: PbrTextureSet,
    val kevlar: PbrTextureSet,
    val scorchDecal: Texture,
    val muzzleStar: Texture
) {
    fun destroy(eng: Engine) {
        listOf(asphalt, concrete, steel, woodCrate, kevlar).forEach { set ->
            eng.destroyTexture(set.albedo)
            eng.destroyTexture(set.normal)
            eng.destroyTexture(set.orm)
        }
        eng.destroyTexture(scorchDecal)
        eng.destroyTexture(muzzleStar)
    }

    companion object {
        @Volatile
        private var cachedLowRes: RawPbrAtlas? = null

        @Volatile
        private var cachedHighRes: RawPbrAtlas? = null

        private val prewarmLowRunning = AtomicBoolean(false)
        private val prewarmHighRunning = AtomicBoolean(false)
        private val buildLockLow = Any()
        private val buildLockHigh = Any()

        fun getCachedAtlas(highRes: Boolean): RawPbrAtlas? =
            if (highRes) cachedHighRes else cachedLowRes

        fun prewarmAsync(highRes: Boolean) {
            if (getCachedAtlas(highRes) != null) return
            val flag = if (highRes) prewarmHighRunning else prewarmLowRunning
            if (!flag.compareAndSet(false, true)) return
            val worker = Thread(
                {
                    try {
                        getOrBuildAtlas(highRes)
                    } finally {
                        flag.set(false)
                    }
                },
                if (highRes) "evorace-pbr-prewarm-hi" else "evorace-pbr-prewarm-lo"
            )
            worker.isDaemon = true
            worker.priority = Thread.NORM_PRIORITY - 1
            worker.start()
        }

        fun getOrBuildAtlas(highRes: Boolean): RawPbrAtlas {
            getCachedAtlas(highRes)?.let { return it }
            val lock = if (highRes) buildLockHigh else buildLockLow
            synchronized(lock) {
                getCachedAtlas(highRes)?.let { return it }
                val built = generateRawAtlas(highRes)
                if (highRes) cachedHighRes = built else cachedLowRes = built
                return built
            }
        }

        fun generateRawAtlas(highRes: Boolean): RawPbrAtlas {
            val res = if (highRes) 512 else 256
            val kevlarRes = if (highRes) 256 else 128
            val pool = Executors.newFixedThreadPool(4)
            return try {
                val fAsphalt = pool.submit(Callable { generateAsphaltRaw(res) })
                val fConcrete = pool.submit(Callable { generateConcreteRaw(res) })
                val fSteel = pool.submit(Callable { generateSteelPlateRaw(res) })
                val fWood = pool.submit(Callable { generateWoodCrateRaw(res) })
                val fKevlar = pool.submit(Callable { generateKevlarRaw(kevlarRes) })
                val fScorch = pool.submit(Callable { generateScorchDecalRaw(256) })
                val fMuzzle = pool.submit(Callable { generateMuzzleStarRaw(128) })
                RawPbrAtlas(
                    asphalt = fAsphalt.get(),
                    concrete = fConcrete.get(),
                    steel = fSteel.get(),
                    woodCrate = fWood.get(),
                    kevlar = fKevlar.get(),
                    scorchDecal = fScorch.get(),
                    muzzleStar = fMuzzle.get()
                )
            } finally {
                pool.shutdown()
            }
        }

        fun upload(eng: Engine, raw: RawPbrAtlas): ArenaPbrTextures = ArenaPbrTextures(
            asphalt = uploadSet(eng, raw.asphalt),
            concrete = uploadSet(eng, raw.concrete),
            steel = uploadSet(eng, raw.steel),
            woodCrate = uploadSet(eng, raw.woodCrate),
            kevlar = uploadSet(eng, raw.kevlar),
            scorchDecal = uploadTexture(eng, raw.scorchDecal.size, raw.scorchDecal.rgba, raw.scorchDecal.srgb),
            muzzleStar = uploadTexture(eng, raw.muzzleStar.size, raw.muzzleStar.rgba, raw.muzzleStar.srgb)
        )

        private fun uploadSet(eng: Engine, set: RawPbrTextureSet): PbrTextureSet = PbrTextureSet(
            albedo = uploadTexture(eng, set.albedo.size, set.albedo.rgba, set.albedo.srgb),
            normal = uploadTexture(eng, set.normal.size, set.normal.rgba, set.normal.srgb),
            orm = uploadTexture(eng, set.orm.size, set.orm.rgba, set.orm.srgb)
        )

        fun build(eng: Engine, highRes: Boolean): ArenaPbrTextures =
            upload(eng, getOrBuildAtlas(highRes))

        private fun generateAsphaltRaw(size: Int): RawPbrTextureSet {
            val n = size * size
            val height = FloatArray(n)
            val albedo = ByteArray(n * 4)
            val orm = ByteArray(n * 4)

            val tileSize = size / 2
            for (y in 0 until size) {
                for (x in 0 until size) {
                    val u = x.toFloat() / size
                    val v = y.toFloat() / size
                    val i = y * size + x

                    val macro = fbmTile(u, v, 4, 4, 17)
                    val grit = fbmTile(u, v, 24, 3, 91)
                    val speckle = hashTile(x, y, size, 131)

                    // Expansion slab seams (2x2 concrete/asphalt apron grid)
                    val dxEdge = min(x % tileSize, tileSize - (x % tileSize))
                    val dyEdge = min(y % tileSize, tileSize - (y % tileSize))
                    val seam = smoothstep(0f, 3.8f, min(dxEdge, dyEdge).toFloat())
                    val seamWear = 1f - smoothstep(0f, 11f, min(dxEdge, dyEdge).toFloat())

                    // Oil stains / puddle mask (used in wet mode for crisp specular pools)
                    val puddleNoise = fbmTile(u + 0.19f, v + 0.37f, 3, 4, 211)
                    val puddleMask = smoothstep(0.56f, 0.72f, puddleNoise) * seam

                    val h = (0.48f + (macro - 0.5f) * 0.24f + (grit - 0.5f) * 0.26f + (speckle - 0.5f) * 0.10f) *
                        (0.32f + 0.68f * seam)
                    height[i] = h

                    // Crushed tactical slate/charcoal concrete-asphalt palette
                    var base = 0.16f + (macro - 0.5f) * 0.08f + (grit - 0.5f) * 0.07f + (speckle - 0.5f) * 0.04f
                    base *= (0.48f + 0.52f * seam)
                    base *= (1f - seamWear * 0.16f)

                    // Subtle weathered tactical lane marker along center
                    val onStripe = abs(v - 0.5f) < 0.018f && (u % 0.25f) < 0.15f
                    val stripeAlpha = if (onStripe) 0.42f * (0.65f + 0.35f * grit) else 0f

                    val r = lerp(base * 0.96f, 0.56f, stripeAlpha)
                    val g = lerp(base * 0.99f, 0.47f, stripeAlpha)
                    val b = lerp(base * 1.07f, 0.24f, stripeAlpha)

                    albedo[i * 4] = toByte(r)
                    albedo[i * 4 + 1] = toByte(g)
                    albedo[i * 4 + 2] = toByte(b)
                    albedo[i * 4 + 3] = 255.toByte()

                    val ao = clamp01(0.55f + 0.45f * seam - seamWear * 0.18f + (grit - 0.5f) * 0.15f)
                    val rough = clamp01(0.76f + (macro - 0.5f) * 0.18f + (speckle - 0.5f) * 0.08f - stripeAlpha * 0.08f)
                    val metal = 0.06f
                    orm[i * 4] = toByte(ao)
                    orm[i * 4 + 1] = toByte(rough)
                    orm[i * 4 + 2] = toByte(metal)
                    orm[i * 4 + 3] = toByte(puddleMask)
                }
            }
            val normal = heightToNormal(height, size, 3.6f)
            return RawPbrTextureSet(
                albedo = RawTextureData(size, albedo, srgb = true),
                normal = RawTextureData(size, normal, srgb = false),
                orm = RawTextureData(size, orm, srgb = false)
            )
        }

        private fun generateConcreteRaw(size: Int): RawPbrTextureSet {
            val n = size * size
            val height = FloatArray(n)
            val albedo = ByteArray(n * 4)
            val orm = ByteArray(n * 4)

            val panelW = size / 2
            val panelH = size / 2
            for (y in 0 until size) {
                for (x in 0 until size) {
                    val u = x.toFloat() / size
                    val v = y.toFloat() / size
                    val i = y * size + x

                    val large = fbmTile(u, v, 4, 4, 43)
                    val fine = fbmTile(u, v, 18, 3, 79)
                    val streak = fbmTile(u * 4f, v * 0.5f, 4, 3, 157)
                    val pit = hashTile(x, y, size, 239)

                    // Formwork panel seams
                    val dx = min(x % panelW, panelW - (x % panelW))
                    val dy = min(y % panelH, panelH - (y % panelH))
                    val seam = smoothstep(0f, 3.0f, min(dx, dy).toFloat())

                    // Vertical grime & rain drip from top edge
                    val topGrime = (1f - smoothstep(0.0f, 0.36f, v)) * (0.35f + 0.65f * streak)
                    val bottomMoss = (1f - smoothstep(0.0f, 0.25f, 1f - v)) * (0.3f + 0.7f * large)

                    // Tie-rod holes in architectural poured concrete
                    val lx = (x % panelW).toFloat() / panelW
                    val ly = (y % panelH).toFloat() / panelH
                    val dHole = min(
                        min(hypot(lx - 0.16f, ly - 0.22f), hypot(lx - 0.84f, ly - 0.22f)),
                        min(hypot(lx - 0.16f, ly - 0.78f), hypot(lx - 0.84f, ly - 0.78f))
                    )
                    val hole = smoothstep(0.015f, 0.032f, dHole)

                    val h = (0.55f + (large - 0.5f) * 0.25f + (fine - 0.5f) * 0.22f + (pit - 0.5f) * 0.08f) *
                        (0.30f + 0.70f * seam) * (0.25f + 0.75f * hole)
                    height[i] = h

                    var base = 0.37f + (large - 0.5f) * 0.14f + (fine - 0.5f) * 0.08f
                    base *= (0.48f + 0.52f * seam) * (0.42f + 0.58f * hole)
                    base *= (1f - topGrime * 0.30f) * (1f - bottomMoss * 0.24f)

                    val r = base * (0.98f - bottomMoss * 0.06f)
                    val g = base * (1.00f + bottomMoss * 0.02f)
                    val b = base * (1.04f - topGrime * 0.05f)

                    albedo[i * 4] = toByte(r)
                    albedo[i * 4 + 1] = toByte(g)
                    albedo[i * 4 + 2] = toByte(b)
                    albedo[i * 4 + 3] = 255.toByte()

                    val ao = clamp01(0.42f + 0.58f * seam * hole - topGrime * 0.16f - bottomMoss * 0.14f)
                    val rough = clamp01(0.84f + (fine - 0.5f) * 0.14f - topGrime * 0.12f)
                    orm[i * 4] = toByte(ao)
                    orm[i * 4 + 1] = toByte(rough)
                    orm[i * 4 + 2] = toByte(0.05f)
                    orm[i * 4 + 3] = 255.toByte()
                }
            }
            val normal = heightToNormal(height, size, 4.2f)
            return RawPbrTextureSet(
                albedo = RawTextureData(size, albedo, srgb = true),
                normal = RawTextureData(size, normal, srgb = false),
                orm = RawTextureData(size, orm, srgb = false)
            )
        }

        private fun generateSteelPlateRaw(size: Int): RawPbrTextureSet {
            val n = size * size
            val height = FloatArray(n)
            val albedo = ByteArray(n * 4)
            val orm = ByteArray(n * 4)

            val half = size / 2
            for (y in 0 until size) {
                for (x in 0 until size) {
                    val u = x.toFloat() / size
                    val v = y.toFloat() / size
                    val i = y * size + x

                    val brushed = fbmTile(u * 6f, v * 0.8f, 6, 3, 307)
                    val wear = fbmTile(u, v, 8, 4, 419)
                    val dx = min(x % half, half - (x % half))
                    val dy = min(y % half, half - (y % half))
                    val seam = smoothstep(0f, 3.0f, min(dx, dy).toFloat())

                    // Rivets around plate perimeter
                    val px = (x % half).toFloat() / half
                    val py = (y % half).toFloat() / half
                    val rivetPositions = arrayOf(
                        0.08f to 0.08f, 0.92f to 0.08f, 0.08f to 0.92f, 0.92f to 0.92f,
                        0.50f to 0.08f, 0.50f to 0.92f, 0.08f to 0.50f, 0.92f to 0.50f
                    )
                    var rivet = 0f
                    for ((rx, ry) in rivetPositions) {
                        val d = hypot(px - rx, py - ry)
                        if (d < 0.032f) {
                            rivet = max(rivet, sqrt(max(0f, 1f - (d / 0.032f) * (d / 0.032f))))
                        }
                    }

                    // Diagonal hazard scuffs along bottom edge
                    val edgeChip = smoothstep(0.60f, 0.82f, wear) * (1f - seam * 0.65f)
                    height[i] = (0.50f + (brushed - 0.5f) * 0.14f) * (0.35f + 0.65f * seam) + rivet * 0.45f

                    val base = (0.32f + (brushed - 0.5f) * 0.08f + edgeChip * 0.16f + rivet * 0.12f) *
                        (0.45f + 0.55f * seam)
                    val rust = smoothstep(0.66f, 0.86f, wear) * 0.35f * (1f - rivet)
                    val r = lerp(base * 0.94f, 0.42f, rust)
                    val g = lerp(base * 0.99f, 0.24f, rust)
                    val b = lerp(base * 1.08f, 0.14f, rust)

                    albedo[i * 4] = toByte(r)
                    albedo[i * 4 + 1] = toByte(g)
                    albedo[i * 4 + 2] = toByte(b)
                    albedo[i * 4 + 3] = 255.toByte()

                    val ao = clamp01(0.48f + 0.52f * seam + rivet * 0.10f)
                    val rough = clamp01(0.38f + (1f - brushed) * 0.16f + rust * 0.52f - edgeChip * 0.18f)
                    val metal = clamp01(0.86f - rust * 0.72f)
                    orm[i * 4] = toByte(ao)
                    orm[i * 4 + 1] = toByte(rough)
                    orm[i * 4 + 2] = toByte(metal)
                    orm[i * 4 + 3] = 255.toByte()
                }
            }
            val normal = heightToNormal(height, size, 4.5f)
            return RawPbrTextureSet(
                albedo = RawTextureData(size, albedo, srgb = true),
                normal = RawTextureData(size, normal, srgb = false),
                orm = RawTextureData(size, orm, srgb = false)
            )
        }

        private fun generateWoodCrateRaw(size: Int): RawPbrTextureSet {
            val n = size * size
            val height = FloatArray(n)
            val albedo = ByteArray(n * 4)
            val orm = ByteArray(n * 4)

            val slats = 6
            val slatH = size / slats
            for (y in 0 until size) {
                for (x in 0 until size) {
                    val u = x.toFloat() / size
                    val v = y.toFloat() / size
                    val i = y * size + x

                    val slatIdx = y / slatH
                    val slatTint = 0.85f + 0.25f * hashInt(slatIdx * 37 + 11)
                    val grain = fbmTile(u * 2f, v * 12f + slatTint, 4, 3, 503)
                    val fineGrain = sin((v * 90f + grain * 5f) * PI.toFloat()) * 0.5f + 0.5f

                    val dySlat = min(y % slatH, slatH - (y % slatH))
                    val slatGap = smoothstep(0f, 3.2f, dySlat.toFloat())

                    // Reinforced outer crate frame border + diagonal brace
                    val bx = min(u, 1f - u)
                    val by = min(v, 1f - v)
                    val frame = if (bx < 0.09f || by < 0.09f) 1f else 0f
                    val diagDist = abs(u - v)
                    val brace = if (diagDist < 0.065f) 1f else 0f
                    val trim = max(frame, brace)

                    // Corner steel brackets
                    val isCorner = (bx < 0.14f && by < 0.14f)

                    height[i] = (0.45f + fineGrain * 0.16f + grain * 0.12f) * (0.25f + 0.75f * slatGap) +
                        trim * 0.28f + if (isCorner) 0.12f else 0f

                    var r = (0.36f + grain * 0.12f) * slatTint * (0.45f + 0.55f * slatGap)
                    var g = (0.25f + grain * 0.08f) * slatTint * (0.45f + 0.55f * slatGap)
                    var b = (0.14f + grain * 0.05f) * slatTint * (0.45f + 0.55f * slatGap)
                    if (trim > 0f) {
                        r *= 0.86f; g *= 0.84f; b *= 0.82f
                    }
                    var rough = clamp01(0.84f + (1f - grain) * 0.12f)
                    var metal = 0.02f
                    if (isCorner) {
                        r = 0.24f; g = 0.26f; b = 0.29f
                        rough = 0.42f
                        metal = 0.85f
                    }

                    albedo[i * 4] = toByte(r)
                    albedo[i * 4 + 1] = toByte(g)
                    albedo[i * 4 + 2] = toByte(b)
                    albedo[i * 4 + 3] = 255.toByte()

                    val ao = clamp01(0.45f + 0.55f * slatGap - (if (trim > 0f && !isCorner) 0.06f else 0f))
                    orm[i * 4] = toByte(ao)
                    orm[i * 4 + 1] = toByte(rough)
                    orm[i * 4 + 2] = toByte(metal)
                    orm[i * 4 + 3] = 255.toByte()
                }
            }
            val normal = heightToNormal(height, size, 4.0f)
            return RawPbrTextureSet(
                albedo = RawTextureData(size, albedo, srgb = true),
                normal = RawTextureData(size, normal, srgb = false),
                orm = RawTextureData(size, orm, srgb = false)
            )
        }

        private fun generateKevlarRaw(size: Int): RawPbrTextureSet {
            val n = size * size
            val height = FloatArray(n)
            val albedo = ByteArray(n * 4)
            val orm = ByteArray(n * 4)

            val cell = max(4, size / 32)
            for (y in 0 until size) {
                for (x in 0 until size) {
                    val u = x.toFloat() / size
                    val v = y.toFloat() / size
                    val i = y * size + x

                    // Tactical ripstop diamond/weave pattern
                    val gx = (x % cell).toFloat() / cell
                    val gy = (y % cell).toFloat() / cell
                    val cx = (x / cell) % 2
                    val cy = (y / cell) % 2
                    val weave = if ((cx + cy) % 2 == 0) {
                        sin(gx * PI.toFloat()) * 0.7f + sin(gy * PI.toFloat()) * 0.3f
                    } else {
                        sin(gy * PI.toFloat()) * 0.7f + sin(gx * PI.toFloat()) * 0.3f
                    }
                    val rip = if (x % (cell * 4) == 0 || y % (cell * 4) == 0) 0.2f else 0f
                    val blotch = fbmTile(u, v, 5, 3, 613)

                    height[i] = 0.38f + weave * 0.38f + rip + (blotch - 0.5f) * 0.14f
                    val vBase = 0.76f + weave * 0.18f + (blotch - 0.5f) * 0.16f + rip * 0.08f
                    albedo[i * 4] = toByte(vBase)
                    albedo[i * 4 + 1] = toByte(vBase)
                    albedo[i * 4 + 2] = toByte(vBase)
                    albedo[i * 4 + 3] = 255.toByte()

                    val ao = clamp01(0.62f + weave * 0.35f)
                    val rough = clamp01(0.74f + (1f - weave) * 0.22f)
                    orm[i * 4] = toByte(ao)
                    orm[i * 4 + 1] = toByte(rough)
                    orm[i * 4 + 2] = toByte(0.08f)
                    orm[i * 4 + 3] = 255.toByte()
                }
            }
            val normal = heightToNormal(height, size, 3.2f)
            return RawPbrTextureSet(
                albedo = RawTextureData(size, albedo, srgb = true),
                normal = RawTextureData(size, normal, srgb = false),
                orm = RawTextureData(size, orm, srgb = false)
            )
        }

        private fun generateScorchDecalRaw(size: Int): RawTextureData {
            val data = ByteArray(size * size * 4)
            for (y in 0 until size) {
                for (x in 0 until size) {
                    val nx = (x.toFloat() / size) * 2f - 1f
                    val ny = (y.toFloat() / size) * 2f - 1f
                    val dist = hypot(nx, ny)
                    val noise = fbmTile(x.toFloat() / size, y.toFloat() / size, 6, 4, 709)
                    val edge = 1f - smoothstep(0.28f, 0.94f, dist + (noise - 0.5f) * 0.42f)
                    val innerRing = smoothstep(0.18f, 0.52f, dist) * (1f - smoothstep(0.52f, 0.85f, dist))
                    val alpha = clamp01(edge * (0.72f + 0.28f * innerRing))

                    val i = (y * size + x) * 4
                    // Pre-multiplied dark soot with warm ember edge dust
                    val r = lerp(0.02f, 0.14f, innerRing) * alpha
                    val g = lerp(0.02f, 0.08f, innerRing) * alpha
                    val b = lerp(0.025f, 0.04f, innerRing) * alpha
                    data[i] = toByte(r)
                    data[i + 1] = toByte(g)
                    data[i + 2] = toByte(b)
                    data[i + 3] = toByte(alpha)
                }
            }
            return RawTextureData(size, data, srgb = true)
        }

        private fun generateMuzzleStarRaw(size: Int): RawTextureData {
            val data = ByteArray(size * size * 4)
            for (y in 0 until size) {
                for (x in 0 until size) {
                    val nx = (x.toFloat() / size) * 2f - 1f
                    val ny = (y.toFloat() / size) * 2f - 1f
                    val dist = hypot(nx, ny)
                    val ang = kotlin.math.atan2(ny.toDouble(), nx.toDouble()).toFloat()
                    val spikes = max(0f, cos(ang * 4f)).let { it * it }
                    val core = (1f - smoothstep(0.05f, 0.45f, dist))
                    val rays = (1f - smoothstep(0.15f, 0.96f, dist)) * (0.35f + 0.65f * spikes)
                    val a = clamp01(max(core, rays * 0.9f))

                    val i = (y * size + x) * 4
                    val r = lerp(1.0f, 1.0f, core) * a
                    val g = lerp(0.62f, 0.98f, core) * a
                    val b = lerp(0.15f, 0.78f, core) * a
                    data[i] = toByte(r)
                    data[i + 1] = toByte(g)
                    data[i + 2] = toByte(b)
                    data[i + 3] = toByte(a)
                }
            }
            return RawTextureData(size, data, srgb = true)
        }

        private fun heightToNormal(height: FloatArray, size: Int, strength: Float): ByteArray {
            val out = ByteArray(size * size * 4)
            fun h(x: Int, y: Int): Float {
                val wx = ((x % size) + size) % size
                val wy = ((y % size) + size) % size
                return height[wy * size + wx]
            }
            for (y in 0 until size) {
                for (x in 0 until size) {
                    // Sobel 3x3 tangent-space normal derivation
                    val tl = h(x - 1, y - 1)
                    val tc = h(x, y - 1)
                    val tr = h(x + 1, y - 1)
                    val ml = h(x - 1, y)
                    val mr = h(x + 1, y)
                    val bl = h(x - 1, y + 1)
                    val bc = h(x, y + 1)
                    val br = h(x + 1, y + 1)

                    val dx = (tr + 2f * mr + br - tl - 2f * ml - bl) * strength
                    val dy = (bl + 2f * bc + br - tl - 2f * tc - tr) * strength
                    val nz = 1f
                    val invLen = 1f / sqrt(dx * dx + dy * dy + nz * nz)
                    val nx = -dx * invLen
                    val ny = -dy * invLen
                    val nnz = nz * invLen

                    val i = (y * size + x) * 4
                    out[i] = toByte(nx * 0.5f + 0.5f)
                    out[i + 1] = toByte(ny * 0.5f + 0.5f)
                    out[i + 2] = toByte(nnz * 0.5f + 0.5f)
                    out[i + 3] = 255.toByte()
                }
            }
            return out
        }

        private fun uploadTexture(eng: Engine, size: Int, rgba: ByteArray, srgb: Boolean): Texture {
            val levels = 1 + (31 - Integer.numberOfLeadingZeros(size))
            val tex = Texture.Builder()
                .width(size)
                .height(size)
                .levels(levels)
                .sampler(Texture.Sampler.SAMPLER_2D)
                .format(if (srgb) Texture.InternalFormat.SRGB8_A8 else Texture.InternalFormat.RGBA8)
                .usage(Texture.Usage.DEFAULT or Texture.Usage.GEN_MIPMAPPABLE)
                .build(eng)
            val buf = ByteBuffer.allocateDirect(rgba.size).order(ByteOrder.nativeOrder())
            buf.put(rgba)
            buf.rewind()
            val pbd = Texture.PixelBufferDescriptor(buf, Texture.Format.RGBA, Texture.Type.UBYTE)
            tex.setImage(eng, 0, pbd)
            tex.generateMipmaps(eng)
            return tex
        }

        private fun fbmTile(u: Float, v: Float, baseFreq: Int, octaves: Int, seed: Int): Float {
            var sum = 0f
            var amp = 0.5f
            var norm = 0f
            var freq = baseFreq
            for (o in 0 until octaves) {
                sum += amp * valueNoiseTile(u * freq, v * freq, freq, seed + o * 53)
                norm += amp
                amp *= 0.5f
                freq *= 2
            }
            return if (norm > 0f) sum / norm else 0f
        }

        private fun valueNoiseTile(x: Float, y: Float, period: Int, seed: Int): Float {
            val x0 = floor(x).toInt()
            val y0 = floor(y).toInt()
            val fx = x - x0
            val fy = y - y0
            val sx = fx * fx * (3f - 2f * fx)
            val sy = fy * fy * (3f - 2f * fy)

            val n00 = hashTile(x0, y0, period, seed)
            val n10 = hashTile(x0 + 1, y0, period, seed)
            val n01 = hashTile(x0, y0 + 1, period, seed)
            val n11 = hashTile(x0 + 1, y0 + 1, period, seed)
            return lerp(lerp(n00, n10, sx), lerp(n01, n11, sx), sy)
        }

        private fun hashTile(x: Int, y: Int, period: Int, seed: Int): Float {
            val wx = ((x % period) + period) % period
            val wy = ((y % period) + period) % period
            return hashInt(wx * 73856093 xor wy * 19349663 xor seed * 83492791)
        }

        private fun hashInt(v: Int): Float {
            var n = v
            n = (n shl 13) xor n
            val t = n * (n * n * 15731 + 789221) + 1376312589
            return ((t and 0x7FFFFFFF).toFloat() / 2147483647.0f)
        }

        private fun smoothstep(e0: Float, e1: Float, x: Float): Float {
            val t = clamp01((x - e0) / (e1 - e0).coerceAtLeast(1e-5f))
            return t * t * (3f - 2f * t)
        }

        private fun lerp(a: Float, b: Float, t: Float): Float = a + (b - a) * t
        private fun clamp01(v: Float): Float = min(1f, max(0f, v))
        private fun toByte(v: Float): Byte = (clamp01(v) * 255f).toInt().coerceIn(0, 255).toByte()
    }
}
