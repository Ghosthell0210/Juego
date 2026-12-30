package com.evorace.bet.ui

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Choreographer
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.Surface
import android.view.SurfaceView
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import com.evorace.bet.data.ArenaLiveFrame
import com.evorace.bet.data.ArenaMapInfo
import com.evorace.bet.data.GraphicsQuality
import com.evorace.bet.data.ServerConfigStore
import com.evorace.bet.data.SquadMeta
import com.google.android.filament.Box as FilamentBox
import com.google.android.filament.Camera
import com.google.android.filament.ColorGrading
import com.google.android.filament.Engine
import com.google.android.filament.EntityManager
import com.google.android.filament.Filament
import com.google.android.filament.IndirectLight
import com.google.android.filament.LightManager
import com.google.android.filament.Material
import com.google.android.filament.MaterialInstance
import com.google.android.filament.RenderableManager
import com.google.android.filament.Renderer
import com.google.android.filament.Scene
import com.google.android.filament.Skybox
import com.google.android.filament.SwapChain
import com.google.android.filament.Texture
import com.google.android.filament.TextureSampler
import com.google.android.filament.View
import com.google.android.filament.Viewport
import com.google.android.filament.android.UiHelper
import com.google.android.filament.filamat.MaterialBuilder
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.sin
import kotlin.random.Random

enum class ArenaViewMode {
    VIEW_2D,
    VIEW_3D,
    VIEW_TACTICAL,
    VIEW_POV
}

private const val WORLD_SCALE = 0.05f
private const val MAX_SOLDIERS = 30
private const val MAX_PROJECTILES = 72
private const val MAX_SMOKE = 16
private const val MAX_DRONES = 18
private const val MAX_DEPLOYABLES = 18
private const val MAX_EXPLOSIONS = 20
private const val MAX_ZONE_SEGMENTS = 24
private const val MAX_DYNAMIC_LIGHTS = 12
private const val MAX_AIRSTRIKES = 6
private const val MAX_FIRE_ZONES = 12
private const val MAX_PARTICLES = 160
private const val MAX_RAIN = 96
private const val MAX_DECALS = 56

@Composable
fun ArenaVulkan3DView(
    arenaMap: ArenaMapInfo?,
    liveFrame: ArenaLiveFrame,
    squadsMeta: List<SquadMeta>,
    focusedSoldierId: Int,
    weather: String,
    viewMode: ArenaViewMode,
    quality: GraphicsQuality,
    configStore: ServerConfigStore? = null,
    onBackendResolved: (String) -> Unit,
    onFirstFrameRendered: () -> Unit = {},
    onRenderError: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val latestOnBackend by rememberUpdatedState(onBackendResolved)
    val latestOnFirstFrame by rememberUpdatedState(onFirstFrameRendered)
    val latestOnError by rememberUpdatedState(onRenderError)

    val controller = remember {
        ArenaVulkanController(
            context = context,
            configStore = configStore,
            onBackendResolved = { latestOnBackend(it) },
            onFirstFrameRendered = { latestOnFirstFrame() },
            onRenderError = { latestOnError(it) }
        )
    }

    LaunchedEffect(arenaMap, liveFrame, squadsMeta, focusedSoldierId, weather, viewMode, quality) {
        controller.updateState(
            arenaMap = arenaMap,
            liveFrame = liveFrame,
            squadsMeta = squadsMeta,
            focusedSoldierId = focusedSoldierId,
            weather = weather,
            viewMode = viewMode,
            quality = quality
        )
    }

    DisposableEffect(controller) {
        controller.startLoop()
        onDispose {
            controller.destroy()
        }
    }

    Box(modifier = modifier.fillMaxSize()) {
        AndroidView(
            factory = { ctx -> controller.createSurfaceView(ctx) },
            modifier = Modifier.fillMaxSize()
        )
    }
}

private class PooledMeshEntity(
    val entity: Int,
    val matInstance: MaterialInstance
)

private class SoldierRig(
    val leftLeg: PooledMeshEntity,
    val rightLeg: PooledMeshEntity,
    val torso: PooledMeshEntity,
    val vest: PooledMeshEntity,
    val backpack: PooledMeshEntity,
    val helmet: PooledMeshEntity,
    val nvgVisor: PooledMeshEntity,
    val weaponBody: PooledMeshEntity,
    val weaponBarrel: PooledMeshEntity,
    val weaponOptic: PooledMeshEntity,
    val shieldFrame: PooledMeshEntity,
    val shieldGlass: PooledMeshEntity,
    val focusRing: PooledMeshEntity,
    val muzzleStar: PooledMeshEntity,
    val flashCone: PooledMeshEntity,
    val hpBg: PooledMeshEntity,
    val hpFill: PooledMeshEntity,
    var stridePhase: Float = 0f,
    var recoil: Float = 0f,
    var crouchBlend: Float = 0f,
    var leanBlend: Float = 0f,
    var smoothSpeed: Float = 0f,
    var lastTeam: Int = -1,
    var lastHpBucket: Int = -1,
    var lastFocusMode: Int = -1,
    var lastFlashWet: Int = -1
)

private class DroneRig(
    val chassis: PooledMeshEntity,
    val led: PooledMeshEntity,
    val rotors: List<PooledMeshEntity>,
    var lastTeam: Int = -1
)

private class DeployableRig(
    val base: PooledMeshEntity,
    val head: PooledMeshEntity,
    val barrel: PooledMeshEntity,
    var lastTeam: Int = -1
)

private class SmokeBillow(
    val puffs: List<PooledMeshEntity>
)

private class ObstacleEntry(
    val id: Int,
    val parts: List<PartPlacement>,
    var visible: Boolean = true
)

private class PartPlacement(
    val mesh: PooledMeshEntity,
    val cx: Float,
    val cy: Float,
    val cz: Float,
    val sx: Float,
    val sy: Float,
    val sz: Float
)

private class DoorEntry(
    val id: Int,
    val mesh: PooledMeshEntity,
    val hingeX: Float,
    val hingeZ: Float,
    val lengthM: Float,
    val baseAngle: Float,
    val swingDir: Int
)

private class TransientPulse(
    var active: Boolean = false,
    var x: Float = 0f,
    var y: Float = 0f,
    var z: Float = 0f,
    var radius: Float = 1f,
    var life: Float = 0f,
    var maxLife: Float = 0.50f,
    var r: Float = 1f,
    var g: Float = 0.45f,
    var b: Float = 0.12f
)

private class ParticleState(
    var active: Boolean = false,
    var x: Float = 0f,
    var y: Float = 0f,
    var z: Float = 0f,
    var vx: Float = 0f,
    var vy: Float = 0f,
    var vz: Float = 0f,
    var size: Float = 0.12f,
    var life: Float = 0f,
    var maxLife: Float = 0.5f,
    var gravity: Float = 9.5f,
    var r: Float = 1f,
    var g: Float = 0.7f,
    var b: Float = 0.2f,
    var spin: Float = 0f
)

private class RainDrop(
    var ox: Float = 0f,
    var oy: Float = 0f,
    var oz: Float = 0f,
    var speed: Float = 20f
)

private class DecalState(
    var active: Boolean = false,
    var x: Float = 0f,
    var z: Float = 0f,
    var size: Float = 2.0f,
    var yaw: Float = 0f,
    var alpha: Float = 0.78f
)

private class ArenaVulkanController(
    private val context: Context,
    private val configStore: ServerConfigStore?,
    private val onBackendResolved: (String) -> Unit,
    private val onFirstFrameRendered: () -> Unit,
    private val onRenderError: (String) -> Unit
) : Choreographer.FrameCallback {

    private var engine: Engine? = null
    private var renderer: Renderer? = null
    private var scene: Scene? = null
    private var view: View? = null
    private var camera: Camera? = null
    private var cameraEntity: Int = 0
    private var sunEntity: Int = 0
    private var rimEntity: Int = 0
    private var indirectLight: IndirectLight? = null
    private var skybox: Skybox? = null
    private var colorGrading: ColorGrading? = null
    private var swapChain: SwapChain? = null
    private var uiHelper: UiHelper? = null
    private var surfaceView: SurfaceView? = null

    private var meshes: ArenaMeshes3D? = null
    private var textures: ArenaPbrTextures? = null
    private lateinit var repeatSampler: TextureSampler
    private lateinit var clampSampler: TextureSampler

    private var litPbrMat: Material? = null
    private var litTransMat: Material? = null
    private var unlitTexMat: Material? = null
    private var unlitSolidMat: Material? = null

    private val staticEntities = mutableListOf<PooledMeshEntity>()
    private var floorEntity: PooledMeshEntity? = null
    private val obstacleEntries = mutableListOf<ObstacleEntry>()
    private val roofEntities = mutableListOf<PooledMeshEntity>()
    private val doorEntries = mutableListOf<DoorEntry>()

    private val soldierRigs = mutableListOf<SoldierRig>()
    private val projectilePool = mutableListOf<PooledMeshEntity>()
    private val smokePool = mutableListOf<SmokeBillow>()
    private val dronePool = mutableListOf<DroneRig>()
    private val deployablePool = mutableListOf<DeployableRig>()
    private val explosionPool = mutableListOf<PooledMeshEntity>()
    private val shockwavePool = mutableListOf<PooledMeshEntity>()
    private val fireballCorePool = mutableListOf<PooledMeshEntity>()
    private val airstrikePool = mutableListOf<PooledMeshEntity>()
    private val fireZonePool = mutableListOf<PooledMeshEntity>()
    private val zonePool = mutableListOf<PooledMeshEntity>()
    private val particlePool = mutableListOf<PooledMeshEntity>()
    private val rainPool = mutableListOf<PooledMeshEntity>()
    private val decalPool = mutableListOf<PooledMeshEntity>()
    private val dynamicLightEntities = mutableListOf<Int>()

    private val pulses = Array(MAX_EXPLOSIONS) { TransientPulse() }
    private val shockwaves = Array(MAX_EXPLOSIONS) { TransientPulse() }
    private val fireCores = Array(MAX_EXPLOSIONS) { TransientPulse() }
    private val particles = Array(MAX_PARTICLES) { ParticleState() }
    private val rainDrops = Array(MAX_RAIN) {
        RainDrop(
            ox = (Random.nextFloat() - 0.5f) * 44f,
            oy = Random.nextFloat() * 18f,
            oz = (Random.nextFloat() - 0.5f) * 44f,
            speed = 19f + Random.nextFloat() * 10f
        )
    }
    private val decals = Array(MAX_DECALS) { DecalState() }
    private var nextDecalSlot = 0

    private var initialized = false
    private var initScheduled = false
    private var firstFrameCommitted = false
    private var destroyed = false
    private var running = false
    private var pendingSurface: Surface? = null
    private var activeBackendTag: String? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var lastFrameNs = 0L
    private var elapsedAnimSec = 0f
    private var lastBuiltMapSignature = ""
    private var lastWeatherApplied = ""
    private var lastQualityApplied: GraphicsQuality? = null
    private var lastEventSeq = -1
    private var lastGeneration = -1
    private var lastRoofAlpha = -1f
    private var viewWidth = 1
    private var viewHeight = 1
    private var camShake = 0f
    private val hiddenEntities = HashSet<Int>(512)
    private val doorSnapMap = HashMap<Int, com.evorace.bet.data.DoorSnap>(32)
    private val teamColorMap = HashMap<Int, androidx.compose.ui.graphics.Color>(8)
    private val rotorOffsets = arrayOf(
        -0.36f to -0.32f,
        0.36f to -0.32f,
        -0.36f to 0.32f,
        0.36f to 0.32f
    )

    // Volatile snapshot state pushed from Compose
    @Volatile private var arenaMap: ArenaMapInfo? = null
    @Volatile private var liveFrame: ArenaLiveFrame = ArenaLiveFrame()
    @Volatile private var squadsMeta: List<SquadMeta> = emptyList()
    @Volatile private var focusedSoldierId: Int = 0
    @Volatile private var weather: String = "dry"
    @Volatile private var viewMode: ArenaViewMode = ArenaViewMode.VIEW_3D
    @Volatile private var tacticalPanX: Float = 0f
    @Volatile private var tacticalPanZ: Float = 0f
    @Volatile private var tacticalDistance: Float = 52f
    @Volatile private var quality: GraphicsQuality = GraphicsQuality.HIGH

    // Orbit camera state
    @Volatile private var orbitYaw = -0.78f
    @Volatile private var orbitPitch = 0.84f
    @Volatile private var orbitDistance = 40f
    @Volatile private var lastTouchX = 0f
    @Volatile private var lastTouchY = 0f
    @Volatile private var lastTapTimeMs = 0L

    private val tempMat = FloatArray(16)
    private val choreographer = Choreographer.getInstance()

    fun updateState(
        arenaMap: ArenaMapInfo?,
        liveFrame: ArenaLiveFrame,
        squadsMeta: List<SquadMeta>,
        focusedSoldierId: Int,
        weather: String,
        viewMode: ArenaViewMode,
        quality: GraphicsQuality
    ) {
        this.arenaMap = arenaMap
        this.liveFrame = liveFrame
        this.squadsMeta = squadsMeta
        this.focusedSoldierId = focusedSoldierId
        this.weather = weather
        val modeChanged = this.viewMode != viewMode
        this.viewMode = viewMode
        this.quality = quality
        if (modeChanged && initialized) {
            updateProjection()
        }
    }

    fun createSurfaceView(ctx: Context): SurfaceView {
        val sv = SurfaceView(ctx)
        surfaceView = sv

        val scaleDetector = ScaleGestureDetector(
            ctx,
            object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
                override fun onScale(detector: ScaleGestureDetector): Boolean {
                    val factor = detector.scaleFactor.coerceIn(0.85f, 1.18f)
                    if (viewMode == ArenaViewMode.VIEW_TACTICAL) {
                        tacticalDistance = (tacticalDistance / factor).coerceIn(26f, 92f)
                    } else {
                        orbitDistance = (orbitDistance / factor).coerceIn(8f, 88f)
                    }
                    return true
                }
            }
        )

        sv.setOnTouchListener { _, ev ->
            scaleDetector.onTouchEvent(ev)
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    val now = System.currentTimeMillis()
                    if (now - lastTapTimeMs < 280L) {
                        if (viewMode == ArenaViewMode.VIEW_TACTICAL) {
                            tacticalPanX = 0f
                            tacticalPanZ = 0f
                            tacticalDistance = 52f
                        } else {
                            orbitYaw = -0.78f
                            orbitPitch = 0.84f
                            orbitDistance = 40f
                        }
                    }
                    lastTapTimeMs = now
                    lastTouchX = ev.x
                    lastTouchY = ev.y
                }
                MotionEvent.ACTION_MOVE -> {
                    if (!scaleDetector.isInProgress && ev.pointerCount == 1) {
                        val dx = ev.x - lastTouchX
                        val dy = ev.y - lastTouchY
                        if (viewMode == ArenaViewMode.VIEW_3D) {
                            orbitYaw += dx * 0.0065f
                            orbitPitch = (orbitPitch + dy * 0.0055f).coerceIn(0.26f, 1.48f)
                        } else if (viewMode == ArenaViewMode.VIEW_TACTICAL) {
                            val panScale = tacticalDistance * 0.0014f
                            val maxPanX = ((arenaMap?.width ?: 1600f) * WORLD_SCALE) * 0.45f
                            val maxPanZ = ((arenaMap?.height ?: 1000f) * WORLD_SCALE) * 0.45f
                            tacticalPanX = (tacticalPanX - dx * panScale).coerceIn(-maxPanX, maxPanX)
                            tacticalPanZ = (tacticalPanZ - dy * panScale).coerceIn(-maxPanZ, maxPanZ)
                        }
                    }
                    lastTouchX = ev.x
                    lastTouchY = ev.y
                }
            }
            true
        }

        uiHelper = UiHelper(UiHelper.ContextErrorPolicy.DONT_CHECK).apply {
            renderCallback = object : UiHelper.RendererCallback {
                override fun onNativeWindowChanged(surface: Surface) {
                    pendingSurface = surface
                    val eng = engine ?: return
                    if (!surface.isValid) return
                    try {
                        swapChain?.let { eng.destroySwapChain(it) }
                        swapChain = eng.createSwapChain(surface)
                    } catch (err: Throwable) {
                        Log.w("EvoRace3D", "createSwapChain failed", err)
                        failGracefully(err.localizedMessage ?: "Error al crear superficie 3D")
                    }
                }

                override fun onDetachedFromSurface() {
                    pendingSurface = null
                    val eng = engine ?: return
                    swapChain?.let {
                        runCatching { eng.destroySwapChain(it) }
                        swapChain = null
                    }
                }

                override fun onResized(width: Int, height: Int) {
                    viewWidth = max(1, width)
                    viewHeight = max(1, height)
                    view?.viewport = Viewport(0, 0, viewWidth, viewHeight)
                    updateProjection()
                }
            }
            attachTo(sv)
        }
        scheduleInitialization()
        return sv
    }

    private fun scheduleInitialization() {
        if (initScheduled || initialized || destroyed) return
        initScheduled = true

        // Detect if a previous launch died natively (SIGABRT) while initializing 3D
        val store = configStore
        if (store != null) {
            val prevPending = store.getPending3dInit()
            if (!prevPending.isNullOrBlank()) {
                Log.w("EvoRace3D", "Previous launch crashed during 3D init ($prevPending); blocking backend")
                store.mark3dBackendBlocked(prevPending)
                store.setPending3dInit(null)
            }
            val vulkanBlocked = store.is3dBackendBlocked("vulkan")
            val glBlocked = store.is3dBackendBlocked("gl")
            if (vulkanBlocked && glBlocked) {
                failGracefully("Motor 3D inestable en este dispositivo")
                return
            }
        }

        // Use prewarmed PBR atlas immediately when available; otherwise build in parallel off UI thread
        val useHighRes = quality != GraphicsQuality.MEDIUM
        val cached = ArenaPbrTextures.getCachedAtlas(useHighRes)
        if (cached != null) {
            mainHandler.post {
                if (!destroyed) ensureInitializedWithAtlas(cached)
            }
            return
        }
        val worker = Thread(
            {
                val rawResult = runCatching { ArenaPbrTextures.getOrBuildAtlas(highRes = useHighRes) }
                mainHandler.post {
                    if (destroyed) return@post
                    rawResult.onSuccess { raw ->
                        ensureInitializedWithAtlas(raw)
                    }.onFailure { err ->
                        Log.w("EvoRace3D", "PBR atlas generation failed", err)
                        failGracefully(err.localizedMessage ?: "Error al generar texturas PBR")
                    }
                }
            },
            "evorace-pbr-gen"
        )
        worker.isDaemon = true
        worker.start()
    }

    private fun failGracefully(message: String) {
        if (destroyed) return
        running = false
        choreographer.removeFrameCallback(this)
        configStore?.setPending3dInit(null)
        onRenderError(message)
    }

    private fun ensureInitializedWithAtlas(rawAtlas: RawPbrAtlas) {
        if (initialized || destroyed) return
        val store = configStore
        val vulkanBlocked = store?.is3dBackendBlocked("vulkan") == true
        val glBlocked = store?.is3dBackendBlocked("gl") == true
        try {
            Filament.init()
            if (!::repeatSampler.isInitialized) {
                repeatSampler = TextureSampler(
                    TextureSampler.MinFilter.LINEAR_MIPMAP_LINEAR,
                    TextureSampler.MagFilter.LINEAR,
                    TextureSampler.WrapMode.REPEAT
                ).apply { anisotropy = 4f }
            }
            if (!::clampSampler.isInitialized) {
                clampSampler = TextureSampler(
                    TextureSampler.MinFilter.LINEAR_MIPMAP_LINEAR,
                    TextureSampler.MagFilter.LINEAR,
                    TextureSampler.WrapMode.CLAMP_TO_EDGE
                )
            }
            var eng: Engine? = null
            if (!vulkanBlocked) {
                store?.setPending3dInit("vulkan")
                try {
                    eng = Engine.Builder()
                        .backend(Engine.Backend.VULKAN)
                        .build()
                    activeBackendTag = "vulkan"
                } catch (vkErr: Throwable) {
                    Log.w("EvoRace3D", "Vulkan init failed, trying OpenGL", vkErr)
                    store?.mark3dBackendBlocked("vulkan")
                }
            }
            if (eng == null && !glBlocked) {
                activeBackendTag = "gl"
                store?.setPending3dInit("gl")
                eng = Engine.Builder()
                    .backend(Engine.Backend.OPENGL)
                    .build()
            }
            if (eng == null) {
                store?.setPending3dInit(null)
                failGracefully("No se pudo iniciar Vulkan ni OpenGL")
                return
            }
            engine = eng
            val backendLabel = when (eng.backend) {
                Engine.Backend.VULKAN -> "VULKAN"
                Engine.Backend.OPENGL -> "GL"
                else -> eng.backend.name
            }
            onBackendResolved(backendLabel)

            renderer = eng.createRenderer().apply {
                clearOptions = Renderer.ClearOptions().apply {
                    clear = true
                    clearColor = doubleArrayOf(0.032, 0.044, 0.062, 1.0)
                }
            }
            scene = eng.createScene()
            view = eng.createView().apply {
                this.scene = this@ArenaVulkanController.scene
                isShadowingEnabled = true
                antiAliasing = View.AntiAliasing.FXAA
                viewport = Viewport(0, 0, viewWidth, viewHeight)
                fogOptions = fogOptions.apply {
                    enabled = true
                    distance = 36f
                    maximumOpacity = 0.62f
                    density = 0.014f
                    color = floatArrayOf(0.048f, 0.062f, 0.085f)
                }
            }

            // Gritty cinematic ACES Color Grading
            runCatching {
                colorGrading = ColorGrading.Builder()
                    .toneMapping(ColorGrading.ToneMapping.ACES)
                    .contrast(1.13f)
                    .saturation(0.86f)
                    .whiteBalance(-0.06f, 0.02f)
                    .build(eng)
                view?.colorGrading = colorGrading
            }

            cameraEntity = EntityManager.get().create()
            camera = eng.createCamera(cameraEntity)
            view?.camera = camera
            updateProjection()

            skybox = Skybox.Builder()
                .color(0.036f, 0.048f, 0.068f, 1.0f)
                .build(eng)
            scene?.skybox = skybox

            // Cold overcast military hemisphere IBL irradiance
            indirectLight = IndirectLight.Builder()
                .intensity(32_000f)
                .irradiance(
                    3,
                    floatArrayOf(
                        0.48f, 0.54f, 0.62f,
                        0.02f, 0.14f, 0.22f,
                        0.05f, 0.06f, 0.08f,
                        -0.04f, -0.02f, -0.01f,
                        0.00f, 0.00f, 0.00f,
                        0.00f, 0.04f, 0.07f,
                        0.06f, 0.06f, 0.07f,
                        0.00f, 0.00f, 0.00f,
                        0.03f, 0.04f, 0.05f
                    )
                )
                .build(eng)
            scene?.indirectLight = indirectLight

            // Primary tactical overcast directional sun with CSM shadows matching current quality
            sunEntity = EntityManager.get().create()
            val initialMapSize = when (quality) {
                GraphicsQuality.MEDIUM -> 1024
                GraphicsQuality.HIGH -> 2048
                GraphicsQuality.ULTRA -> 4096
            }
            val initialCascades = if (quality == GraphicsQuality.ULTRA) 3 else 2
            val sunShadow = LightManager.ShadowOptions().apply {
                mapSize = initialMapSize
                shadowCascades = initialCascades
                screenSpaceContactShadows = (quality == GraphicsQuality.ULTRA)
                constantBias = 0.0025f
                normalBias = 1.4f
                shadowFar = 78f
            }
            LightManager.Builder(LightManager.Type.DIRECTIONAL)
                .color(0.96f, 0.95f, 0.92f)
                .intensity(110_000f)
                .direction(-0.46f, -1.0f, -0.32f)
                .castShadows(true)
                .shadowOptions(sunShadow)
                .build(eng, sunEntity)
            scene?.addEntity(sunEntity)

            // Secondary cool steel-blue rim fill light (carves silhouettes & bevels)
            rimEntity = EntityManager.get().create()
            LightManager.Builder(LightManager.Type.DIRECTIONAL)
                .color(0.45f, 0.62f, 0.85f)
                .intensity(24_000f)
                .direction(0.55f, -0.45f, 0.58f)
                .castShadows(false)
                .build(eng, rimEntity)
            scene?.addEntity(rimEntity)

            textures = ArenaPbrTextures.upload(eng, rawAtlas)
            meshes = ArenaMeshes3D.build(eng)
            buildMaterials(eng)
            buildDynamicPools(eng)
            applyQualityProfile(quality, force = true, rebuildSun = false)

            val surf = pendingSurface
            if (surf != null && surf.isValid && swapChain == null) {
                swapChain = eng.createSwapChain(surf)
            }

            initialized = true
        } catch (err: Throwable) {
            Log.w("EvoRace3D", "Filament initialization failed", err)
            activeBackendTag?.let { store?.mark3dBackendBlocked(it) }
            store?.setPending3dInit(null)
            failGracefully(err.localizedMessage ?: "No se pudo iniciar Vulkan/Filament")
        }
    }

    private fun buildMaterials(eng: Engine) {
        MaterialBuilder.init()
        try {
            // Note: In Filament, material.normal MUST be assigned BEFORE prepareMaterial(material)
            val litPbrCode = """
                void material(inout MaterialInputs material) {
                    vec2 uv = getUV0() * materialParams.uUvScale;
                    vec3 nSample = texture(materialParams_normalMap, uv).xyz * 2.0 - 1.0;
                    nSample.xy *= materialParams.uNormalStrength;
                    material.normal = normalize(nSample);
                    prepareMaterial(material);

                    vec4 albedo = texture(materialParams_albedoMap, uv) * materialParams.uTint;
                    vec4 orm = texture(materialParams_ormMap, uv);
                    float ao = orm.r;
                    float rough = clamp(orm.g + materialParams.uRoughnessBias, 0.05, 1.0);
                    float metal = clamp(orm.b + materialParams.uMetallicBias, 0.0, 1.0);

                    // Real wet-weather puddle specular reflection on asphalt floor
                    float puddle = orm.a * materialParams.uWetness;
                    if (puddle > 0.05) {
                        albedo.rgb *= mix(1.0, 0.58, puddle);
                        rough = mix(rough, 0.06, puddle);
                        metal = mix(metal, 0.25, puddle);
                    }

                    material.baseColor = vec4(albedo.rgb, 1.0);
                    material.roughness = rough;
                    material.metallic = metal;
                    material.ambientOcclusion = ao;
                    material.emissive = materialParams.uEmissive;
                }
            """.trimIndent()

            val litTransCode = """
                void material(inout MaterialInputs material) {
                    prepareMaterial(material);
                    material.baseColor = materialParams.uTint;
                    material.roughness = materialParams.uRoughness;
                    material.metallic = materialParams.uMetallic;
                }
            """.trimIndent()

            val unlitTexCode = """
                void material(inout MaterialInputs material) {
                    prepareMaterial(material);
                    vec4 tex = texture(materialParams_mainTex, getUV0());
                    material.baseColor = vec4(tex.rgb * materialParams.uTint.rgb, tex.a * materialParams.uTint.a);
                }
            """.trimIndent()

            val unlitSolidCode = """
                void material(inout MaterialInputs material) {
                    prepareMaterial(material);
                    material.baseColor = materialParams.uTint;
                }
            """.trimIndent()

            val targetApi = if (eng.backend == Engine.Backend.VULKAN) {
                MaterialBuilder.TargetApi.VULKAN
            } else {
                MaterialBuilder.TargetApi.OPENGL
            }

            val pbrPkg = MaterialBuilder()
                .name("EvoTacticalPBR")
                .platform(MaterialBuilder.Platform.MOBILE)
                .targetApi(targetApi)
                .shading(MaterialBuilder.Shading.LIT)
                .blending(MaterialBuilder.BlendingMode.OPAQUE)
                .require(MaterialBuilder.VertexAttribute.UV0)
                .samplerParameter(MaterialBuilder.SamplerType.SAMPLER_2D, MaterialBuilder.SamplerFormat.FLOAT, MaterialBuilder.ParameterPrecision.DEFAULT, "albedoMap")
                .samplerParameter(MaterialBuilder.SamplerType.SAMPLER_2D, MaterialBuilder.SamplerFormat.FLOAT, MaterialBuilder.ParameterPrecision.DEFAULT, "normalMap")
                .samplerParameter(MaterialBuilder.SamplerType.SAMPLER_2D, MaterialBuilder.SamplerFormat.FLOAT, MaterialBuilder.ParameterPrecision.DEFAULT, "ormMap")
                .uniformParameter(MaterialBuilder.UniformType.FLOAT4, "uTint")
                .uniformParameter(MaterialBuilder.UniformType.FLOAT4, "uEmissive")
                .uniformParameter(MaterialBuilder.UniformType.FLOAT2, "uUvScale")
                .uniformParameter(MaterialBuilder.UniformType.FLOAT, "uNormalStrength")
                .uniformParameter(MaterialBuilder.UniformType.FLOAT, "uRoughnessBias")
                .uniformParameter(MaterialBuilder.UniformType.FLOAT, "uMetallicBias")
                .uniformParameter(MaterialBuilder.UniformType.FLOAT, "uWetness")
                .material(litPbrCode)
                .optimization(MaterialBuilder.Optimization.NONE)
                .build()
            if (pbrPkg.isValid) {
                val buf = pbrPkg.buffer
                buf.rewind()
                litPbrMat = Material.Builder().payload(buf, buf.remaining()).build(eng)
            }

            val transPkg = MaterialBuilder()
                .name("EvoTacticalGlass")
                .platform(MaterialBuilder.Platform.MOBILE)
                .targetApi(targetApi)
                .shading(MaterialBuilder.Shading.LIT)
                .blending(MaterialBuilder.BlendingMode.TRANSPARENT)
                .doubleSided(true)
                .uniformParameter(MaterialBuilder.UniformType.FLOAT4, "uTint")
                .uniformParameter(MaterialBuilder.UniformType.FLOAT, "uRoughness")
                .uniformParameter(MaterialBuilder.UniformType.FLOAT, "uMetallic")
                .material(litTransCode)
                .optimization(MaterialBuilder.Optimization.NONE)
                .build()
            if (transPkg.isValid) {
                val buf = transPkg.buffer
                buf.rewind()
                litTransMat = Material.Builder().payload(buf, buf.remaining()).build(eng)
            }

            val unlitTexPkg = MaterialBuilder()
                .name("EvoUnlitTextured")
                .platform(MaterialBuilder.Platform.MOBILE)
                .targetApi(targetApi)
                .shading(MaterialBuilder.Shading.UNLIT)
                .blending(MaterialBuilder.BlendingMode.TRANSPARENT)
                .doubleSided(true)
                .require(MaterialBuilder.VertexAttribute.UV0)
                .samplerParameter(MaterialBuilder.SamplerType.SAMPLER_2D, MaterialBuilder.SamplerFormat.FLOAT, MaterialBuilder.ParameterPrecision.DEFAULT, "mainTex")
                .uniformParameter(MaterialBuilder.UniformType.FLOAT4, "uTint")
                .material(unlitTexCode)
                .optimization(MaterialBuilder.Optimization.NONE)
                .build()
            if (unlitTexPkg.isValid) {
                val buf = unlitTexPkg.buffer
                buf.rewind()
                unlitTexMat = Material.Builder().payload(buf, buf.remaining()).build(eng)
            }

            val unlitSolidPkg = MaterialBuilder()
                .name("EvoUnlitSolid")
                .platform(MaterialBuilder.Platform.MOBILE)
                .targetApi(targetApi)
                .shading(MaterialBuilder.Shading.UNLIT)
                .blending(MaterialBuilder.BlendingMode.TRANSPARENT)
                .doubleSided(true)
                .uniformParameter(MaterialBuilder.UniformType.FLOAT4, "uTint")
                .material(unlitSolidCode)
                .optimization(MaterialBuilder.Optimization.NONE)
                .build()
            if (unlitSolidPkg.isValid) {
                val buf = unlitSolidPkg.buffer
                buf.rewind()
                unlitSolidMat = Material.Builder().payload(buf, buf.remaining()).build(eng)
            }

            if (litPbrMat == null || litTransMat == null || unlitTexMat == null || unlitSolidMat == null) {
                throw IllegalStateException("No se pudieron compilar los shaders PBR de Filament")
            }
        } finally {
            MaterialBuilder.shutdown()
        }
    }

    private fun applyQualityProfile(q: GraphicsQuality, force: Boolean = false, rebuildSun: Boolean = true) {
        if (!force && q == lastQualityApplied) return
        lastQualityApplied = q
        val eng = engine ?: return
        val v = view ?: return

        // Shadow resolution & cascades
        if (rebuildSun && sunEntity != 0) {
            val lm = eng.lightManager
            val li = lm.getInstance(sunEntity)
            runCatching {
                val mapSz = when (q) {
                    GraphicsQuality.MEDIUM -> 1024
                    GraphicsQuality.HIGH -> 2048
                    GraphicsQuality.ULTRA -> 4096
                }
                val cascades = if (q == GraphicsQuality.ULTRA) 3 else 2
                val so = LightManager.ShadowOptions().apply {
                    mapSize = mapSz
                    shadowCascades = cascades
                    screenSpaceContactShadows = (q == GraphicsQuality.ULTRA)
                    constantBias = 0.0025f
                    normalBias = 1.4f
                    shadowFar = 78f
                }
                // Recreate sun light with updated shadow profile cleanly
                scene?.remove(sunEntity)
                eng.destroyEntity(sunEntity)
                EntityManager.get().destroy(sunEntity)
                sunEntity = EntityManager.get().create()
                LightManager.Builder(LightManager.Type.DIRECTIONAL)
                    .color(0.96f, 0.95f, 0.92f)
                    .intensity(if (weather == "wet") 85_000f else 112_000f)
                    .direction(-0.46f, -1.0f, -0.32f)
                    .castShadows(true)
                    .shadowOptions(so)
                    .build(eng, sunEntity)
                scene?.addEntity(sunEntity)
            }.onFailure {
                // Keep previous light if driver rejects requested shadow map size
                if (li == 0) {
                    // no-op
                }
            }
        }

        // SSAO (anchors operators, crates, walls to the ground)
        runCatching {
            v.ambientOcclusionOptions = v.ambientOcclusionOptions.apply {
                enabled = (q != GraphicsQuality.MEDIUM)
                quality = when (q) {
                    GraphicsQuality.ULTRA -> View.QualityLevel.HIGH
                    GraphicsQuality.HIGH -> View.QualityLevel.LOW
                    GraphicsQuality.MEDIUM -> View.QualityLevel.LOW
                }
                resolution = 0.5f
                radius = 0.45f
                intensity = if (q == GraphicsQuality.ULTRA) 1.25f else 0.95f
            }
        }

        // MSAA on Ultra + FXAA on all tiers
        runCatching {
            v.multiSampleAntiAliasingOptions = v.multiSampleAntiAliasingOptions.apply {
                enabled = (q == GraphicsQuality.ULTRA)
                sampleCount = if (q == GraphicsQuality.ULTRA) 4 else 1
            }
        }

        // HDR Bloom
        runCatching {
            v.bloomOptions = v.bloomOptions.apply {
                enabled = true
                strength = when (q) {
                    GraphicsQuality.MEDIUM -> 0.14f
                    GraphicsQuality.HIGH -> 0.20f
                    GraphicsQuality.ULTRA -> 0.26f
                }
                resolution = when (q) {
                    GraphicsQuality.MEDIUM -> 256
                    GraphicsQuality.HIGH -> 320
                    GraphicsQuality.ULTRA -> 448
                }
            }
        }

        // Dynamic Resolution to hold 60 FPS under heavy gunfights
        runCatching {
            v.dynamicResolutionOptions = v.dynamicResolutionOptions.apply {
                enabled = true
                minScale = when (q) {
                    GraphicsQuality.MEDIUM -> 0.60f
                    GraphicsQuality.HIGH -> 0.72f
                    GraphicsQuality.ULTRA -> 0.85f
                }
                maxScale = 1.0f
                quality = when (q) {
                    GraphicsQuality.ULTRA -> View.QualityLevel.HIGH
                    GraphicsQuality.HIGH -> View.QualityLevel.MEDIUM
                    GraphicsQuality.MEDIUM -> View.QualityLevel.LOW
                }
            }
        }
    }

    private fun buildDynamicPools(eng: Engine) {
        val sc = scene ?: return
        val m = meshes ?: return
        val tx = textures ?: return

        // 15 full articulated tactical soldier rigs
        repeat(MAX_SOLDIERS) {
            val legL = createPbrEntity(eng, sc, m.cylinder, tx.kevlar, castShadow = true)
            val legR = createPbrEntity(eng, sc, m.cylinder, tx.kevlar, castShadow = true)
            val torso = createPbrEntity(eng, sc, m.bevelBox, tx.kevlar, castShadow = true)
            val vest = createPbrEntity(eng, sc, m.bevelBox, tx.kevlar, castShadow = true)
            val pack = createPbrEntity(eng, sc, m.bevelBox, tx.kevlar, castShadow = true)
            val helmet = createPbrEntity(eng, sc, m.sphere, tx.steel, castShadow = true)
            val nvg = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = false)
            val wBody = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = true)
            val wBarrel = createPbrEntity(eng, sc, m.cylinder, tx.steel, castShadow = true)
            val wOptic = createPbrEntity(eng, sc, m.cube, tx.steel, castShadow = false)
            val shieldFrame = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = true)
            val shieldGlass = createTransEntity(eng, sc, m.cube, castShadow = false)
            val focusRing = createUnlitSolidEntity(eng, sc, m.ring)
            val muzzleStar = createUnlitTexEntity(eng, sc, m.quadXY, tx.muzzleStar)
            val flashCone = createUnlitSolidEntity(eng, sc, m.cone)
            val hpBg = createUnlitSolidEntity(eng, sc, m.cube)
            val hpFill = createUnlitSolidEntity(eng, sc, m.cube)

            setPbrParams(legL.matInstance, 0.16f, 0.18f, 0.20f, 1f, 2f, 0.9f, 0.05f, 0f, 0f)
            setPbrParams(legR.matInstance, 0.16f, 0.18f, 0.20f, 1f, 2f, 0.9f, 0.05f, 0f, 0f)
            setPbrParams(vest.matInstance, 0.13f, 0.15f, 0.17f, 1.5f, 1.5f, 1.0f, 0.08f, 0f, 0f)
            setPbrParams(pack.matInstance, 0.18f, 0.19f, 0.16f, 1f, 1f, 0.8f, 0.1f, -0.04f, 0f)
            setPbrParams(wBody.matInstance, 0.20f, 0.22f, 0.25f, 1f, 1f, 0.7f, -0.18f, 0.12f, 0f)
            setPbrParams(wBarrel.matInstance, 0.14f, 0.16f, 0.19f, 1f, 1f, 0.5f, -0.24f, 0.20f, 0f)
            setPbrParams(wOptic.matInstance, 0.10f, 0.12f, 0.14f, 1f, 1f, 0.4f, -0.28f, 0.25f, 0f)
            setPbrParams(shieldFrame.matInstance, 0.20f, 0.24f, 0.29f, 1.5f, 1.5f, 1.1f, -0.12f, 0.16f, 0f)
            setTransParams(shieldGlass.matInstance, 0.30f, 0.72f, 0.88f, 0.34f, 0.10f, 0.12f)
            setUnlitTexTint(muzzleStar.matInstance, 1f, 0.90f, 0.62f, 0.96f)
            setUnlitSolidTint(flashCone.matInstance, 1f, 0.95f, 0.72f, 0.09f)
            setUnlitSolidTint(hpBg.matInstance, 0.03f, 0.04f, 0.06f, 0.84f)

            val rig = SoldierRig(
                leftLeg = legL, rightLeg = legR, torso = torso, vest = vest, backpack = pack,
                helmet = helmet, nvgVisor = nvg, weaponBody = wBody, weaponBarrel = wBarrel,
                weaponOptic = wOptic, shieldFrame = shieldFrame, shieldGlass = shieldGlass,
                focusRing = focusRing, muzzleStar = muzzleStar, flashCone = flashCone,
                hpBg = hpBg, hpFill = hpFill
            )
            hideRig(eng, rig)
            soldierRigs.add(rig)
        }

        // Quadcopter drones (metallic chassis + LED + 4 spinning rotor discs)
        repeat(MAX_DRONES) {
            val chassis = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = true)
            val led = createUnlitSolidEntity(eng, sc, m.sphere)
            val rotors = List(4) { createUnlitSolidEntity(eng, sc, m.cylinder) }
            rotors.forEach { setUnlitSolidTint(it.matInstance, 0.65f, 0.75f, 0.86f, 0.34f) }
            val dr = DroneRig(chassis, led, rotors)
            hideDrone(eng, dr)
            dronePool.add(dr)
        }

        // Tactical turrets / deployables (steel tripod + swiveling housing + barrel)
        repeat(MAX_DEPLOYABLES) {
            val base = createPbrEntity(eng, sc, m.cylinder, tx.steel, castShadow = true)
            val head = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = true)
            val barrel = createPbrEntity(eng, sc, m.cylinder, tx.steel, castShadow = true)
            setPbrParams(base.matInstance, 0.25f, 0.28f, 0.32f, 1.5f, 1.5f, 0.9f, 0.0f, 0.1f, 0f)
            setPbrParams(barrel.matInstance, 0.16f, 0.18f, 0.22f, 1f, 1f, 0.6f, -0.22f, 0.2f, 0f)
            val dr = DeployableRig(base, head, barrel)
            hideDeployable(eng, dr)
            deployablePool.add(dr)
        }

        // Layered volumetric-style smoke billows (3 soft overlapping puffs per cloud)
        repeat(MAX_SMOKE) {
            val puffs = List(3) {
                val p = createTransEntity(eng, sc, m.sphere, castShadow = false)
                setTransParams(p.matInstance, 0.56f, 0.60f, 0.64f, if (it == 0) 0.42f else 0.28f, 0.96f, 0f)
                hide(eng, p.entity)
                p
            }
            smokePool.add(SmokeBillow(puffs))
        }

        repeat(MAX_PROJECTILES) {
            val e = createUnlitSolidEntity(eng, sc, m.cylinder)
            hide(eng, e.entity)
            projectilePool.add(e)
        }
        repeat(MAX_EXPLOSIONS) {
            val e = createUnlitSolidEntity(eng, sc, m.sphere)
            hide(eng, e.entity)
            explosionPool.add(e)

            val sw = createUnlitSolidEntity(eng, sc, m.ring)
            hide(eng, sw.entity)
            shockwavePool.add(sw)

            val fc = createUnlitSolidEntity(eng, sc, m.sphere)
            hide(eng, fc.entity)
            fireballCorePool.add(fc)
        }
        repeat(MAX_AIRSTRIKES) {
            val e = createUnlitSolidEntity(eng, sc, m.cube)
            hide(eng, e.entity)
            airstrikePool.add(e)
        }
        repeat(MAX_FIRE_ZONES) {
            val e = createUnlitSolidEntity(eng, sc, m.cylinder)
            hide(eng, e.entity)
            fireZonePool.add(e)
        }
        repeat(MAX_ZONE_SEGMENTS) {
            val e = createUnlitSolidEntity(eng, sc, m.cube)
            setUnlitSolidTint(e.matInstance, 0.96f, 0.24f, 0.34f, 0.34f)
            hide(eng, e.entity)
            zonePool.add(e)
        }
        repeat(MAX_PARTICLES) {
            val e = createUnlitSolidEntity(eng, sc, m.cube)
            hide(eng, e.entity)
            particlePool.add(e)
        }
        repeat(MAX_RAIN) {
            val e = createUnlitSolidEntity(eng, sc, m.cube)
            setUnlitSolidTint(e.matInstance, 0.68f, 0.80f, 0.96f, 0.28f)
            hide(eng, e.entity)
            rainPool.add(e)
        }
        repeat(MAX_DECALS) {
            val e = createUnlitTexEntity(eng, sc, m.quadXZ, tx.scorchDecal)
            setUnlitTexTint(e.matInstance, 1f, 1f, 1f, 0.76f)
            hide(eng, e.entity)
            decalPool.add(e)
        }

        // Dynamic point lights illuminating normal-mapped concrete walls & wet puddles
        repeat(MAX_DYNAMIC_LIGHTS) {
            val le = EntityManager.get().create()
            LightManager.Builder(LightManager.Type.POINT)
                .color(1.0f, 0.62f, 0.22f)
                .intensity(0f)
                .falloff(14f)
                .position(0f, -100f, 0f)
                .castShadows(false)
                .build(eng, le)
            sc.addEntity(le)
            dynamicLightEntities.add(le)
        }
    }

    private fun rebuildMapGeometry(map: ArenaMapInfo) {
        val eng = engine ?: return
        val sc = scene ?: return
        val m = meshes ?: return
        val tx = textures ?: return
        val sig = "${map.key}:${map.seed}:${map.obstacles.size}:${map.doors.size}:${map.roofZones.size}"
        if (sig == lastBuiltMapSignature) return
        lastBuiltMapSignature = sig

        clearEntityList(eng, sc, staticEntities)
        floorEntity = null
        obstacleEntries.forEach { oe -> oe.parts.forEach { destroyEntity(eng, sc, it.mesh) } }
        obstacleEntries.clear()
        clearEntityList(eng, sc, roofEntities)
        doorEntries.forEach { destroyEntity(eng, sc, it.mesh) }
        doorEntries.clear()
        clearDecals()

        val mapW = map.width.coerceAtLeast(200f)
        val mapH = map.height.coerceAtLeast(200f)
        val wM = mapW * WORLD_SCALE
        val hM = mapH * WORLD_SCALE

        // High-detail asphalt/concrete tactical floor with wet puddle mask
        val floor = createPbrEntity(eng, sc, m.cube, tx.asphalt, castShadow = false, receiveShadow = true)
        val wetness = if (weather == "wet") 1.0f else 0.0f
        setPbrParams(floor.matInstance, 0.96f, 0.96f, 0.98f, wM * 0.14f, hM * 0.14f, 1.15f, 0.0f, 0.0f, wetness)
        setTransform(eng, floor.entity, 0f, -0.25f, 0f, wM + 8f, 0.5f, hM + 8f, 0f)
        floorEntity = floor
        staticEntities.add(floor)

        // Beveled outer perimeter bunker walls + dark steel top coping
        val borderH = 1.9f
        val borderT = 0.85f
        val borders = arrayOf(
            floatArrayOf(0f, borderH * 0.5f, -hM * 0.5f - borderT * 0.5f, wM + borderT * 2f, borderH, borderT),
            floatArrayOf(0f, borderH * 0.5f, hM * 0.5f + borderT * 0.5f, wM + borderT * 2f, borderH, borderT),
            floatArrayOf(-wM * 0.5f - borderT * 0.5f, borderH * 0.5f, 0f, borderT, borderH, hM),
            floatArrayOf(wM * 0.5f + borderT * 0.5f, borderH * 0.5f, 0f, borderT, borderH, hM)
        )
        borders.forEach { b ->
            val wall = createPbrEntity(eng, sc, m.bevelBox, tx.concrete, castShadow = true)
            setPbrParams(wall.matInstance, 0.72f, 0.74f, 0.76f, max(1f, b[3] * 0.25f), 1.0f, 1.15f, 0.04f, 0f, 0f)
            setTransform(eng, wall.entity, b[0], b[1], b[2], b[3], b[4], b[5], 0f)
            staticEntities.add(wall)

            val cap = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = true)
            setPbrParams(cap.matInstance, 0.56f, 0.59f, 0.63f, max(1f, b[3] * 0.2f), 0.5f, 0.9f, -0.05f, 0.1f, 0f)
            setTransform(eng, cap.entity, b[0], borderH + 0.08f, b[2], b[3] + 0.12f, 0.18f, b[5] + 0.12f, 0f)
            staticEntities.add(cap)
        }

        // Raised concrete elevation pads (lifted slightly to prevent floor Z-fighting)
        map.elevationZones.forEach { ez ->
            val elevH = max(0.32f, ez.elevation * WORLD_SCALE * 0.95f)
            val cx = (ez.x + ez.w * 0.5f - mapW * 0.5f) * WORLD_SCALE
            val cz = (ez.y + ez.h * 0.5f - mapH * 0.5f) * WORLD_SCALE
            val sw = ez.w * WORLD_SCALE
            val sd = ez.h * WORLD_SCALE
            val e = createPbrEntity(eng, sc, m.bevelBox, tx.concrete, castShadow = true)
            setPbrParams(e.matInstance, 0.66f, 0.68f, 0.71f, max(1f, sw * 0.22f), max(1f, sd * 0.22f), 1.0f, 0.0f, 0.0f, 0f)
            setTransform(eng, e.entity, cx, elevH * 0.5f + 0.01f, cz, sw, elevH, sd, 0f)
            staticEntities.add(e)
        }

        // Architectural multi-part obstacles with non-coplanar offsets to eliminate close-up Z-fighting
        map.obstacles.forEach { ob ->
            val cx = (ob.x + ob.w * 0.5f - mapW * 0.5f) * WORLD_SCALE
            val cz = (ob.y + ob.h * 0.5f - mapH * 0.5f) * WORLD_SCALE
            val sx = max(0.24f, ob.w * WORLD_SCALE)
            val sz = max(0.24f, ob.h * WORLD_SCALE)
            val parts = mutableListOf<PartPlacement>()

            when (ob.kind) {
                "wall" -> {
                    val h = 3.25f
                    val body = createPbrEntity(eng, sc, m.bevelBox, tx.concrete, castShadow = true)
                    setPbrParams(body.matInstance, 0.88f, 0.89f, 0.90f, max(1f, max(sx, sz) * 0.28f), 1.2f, 1.25f, 0.02f, 0f, 0f)
                    parts.add(PartPlacement(body, cx, h * 0.5f, cz, sx, h, sz))

                    val plinth = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = false)
                    setPbrParams(plinth.matInstance, 0.44f, 0.46f, 0.49f, max(1f, max(sx, sz) * 0.35f), 0.35f, 0.8f, 0.05f, 0.05f, 0f)
                    parts.add(PartPlacement(plinth, cx, 0.15f, cz, sx + 0.09f, 0.28f, sz + 0.09f))

                    val coping = createPbrEntity(eng, sc, m.bevelBox, tx.concrete, castShadow = true)
                    setPbrParams(coping.matInstance, 0.58f, 0.60f, 0.63f, max(1f, max(sx, sz) * 0.28f), 0.4f, 1.0f, 0.05f, 0f, 0f)
                    parts.add(PartPlacement(coping, cx, h + 0.08f, cz, sx + 0.14f, 0.18f, sz + 0.14f))
                }
                "pillar" -> {
                    val h = 3.65f
                    val shaft = createPbrEntity(eng, sc, m.bevelBox, tx.concrete, castShadow = true)
                    setPbrParams(shaft.matInstance, 0.82f, 0.84f, 0.86f, 1.2f, 1.6f, 1.2f, 0.0f, 0f, 0f)
                    parts.add(PartPlacement(shaft, cx, h * 0.5f, cz, sx, h, sz))

                    val collar = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = true)
                    setPbrParams(collar.matInstance, 0.68f, 0.72f, 0.77f, 1.0f, 0.6f, 1.1f, -0.06f, 0.15f, 0f)
                    parts.add(PartPlacement(collar, cx, 0.23f, cz, sx + 0.18f, 0.44f, sz + 0.18f))

                    val cap = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = true)
                    setPbrParams(cap.matInstance, 0.68f, 0.72f, 0.77f, 1.0f, 0.5f, 1.1f, -0.06f, 0.15f, 0f)
                    parts.add(PartPlacement(cap, cx, h + 0.04f, cz, sx + 0.16f, 0.28f, sz + 0.16f))
                }
                "crate" -> {
                    val h = 1.20f
                    val box = createPbrEntity(eng, sc, m.bevelBox, tx.woodCrate, castShadow = true)
                    setPbrParams(box.matInstance, 0.96f, 0.92f, 0.86f, 1.0f, 1.0f, 1.2f, 0.04f, 0f, 0f)
                    parts.add(PartPlacement(box, cx, h * 0.5f + 0.01f, cz, sx, h, sz))
                }
                "barrier", "cover" -> {
                    val isSandbag = ob.material == "sandbag"
                    val base = createPbrEntity(eng, sc, m.bevelBox, if (isSandbag) tx.woodCrate else tx.concrete, castShadow = true)
                    if (isSandbag) {
                        setPbrParams(base.matInstance, 0.72f, 0.64f, 0.46f, max(1f, max(sx, sz) * 0.4f), 0.7f, 1.3f, 0.08f, -0.05f, 0f)
                    } else {
                        setPbrParams(base.matInstance, 0.78f, 0.79f, 0.80f, max(1f, max(sx, sz) * 0.4f), 0.7f, 1.2f, 0.04f, 0f, 0f)
                    }
                    parts.add(PartPlacement(base, cx, 0.33f, cz, sx, 0.64f, sz))

                    val top = createPbrEntity(eng, sc, m.bevelBox, if (isSandbag) tx.woodCrate else tx.concrete, castShadow = true)
                    if (isSandbag) {
                        setPbrParams(top.matInstance, 0.80f, 0.72f, 0.52f, max(1f, max(sx, sz) * 0.4f), 0.5f, 1.1f, 0.08f, -0.05f, 0f)
                    } else {
                        setPbrParams(top.matInstance, 0.84f, 0.76f, 0.56f, max(1f, max(sx, sz) * 0.4f), 0.5f, 1.0f, 0.06f, 0f, 0f)
                    }
                    parts.add(PartPlacement(top, cx, 0.87f, cz, sx * 0.72f, 0.46f, sz * 0.72f))
                }
                "barrel" -> {
                    val drum = createPbrEntity(eng, sc, m.cylinder, tx.steel, castShadow = true)
                    setPbrParams(drum.matInstance, 0.82f, 0.18f, 0.14f, 1f, 1f, 0.9f, -0.04f, 0.10f, 0f)
                    parts.add(PartPlacement(drum, cx, 0.66f, cz, sx, 1.30f, sz))

                    val rim = createPbrEntity(eng, sc, m.cylinder, tx.steel, castShadow = false)
                    setPbrParams(rim.matInstance, 0.95f, 0.68f, 0.12f, 1f, 0.4f, 0.8f, -0.08f, 0.15f, 0f)
                    parts.add(PartPlacement(rim, cx, 1.33f, cz, sx * 1.04f, 0.08f, sz * 1.04f))
                }
                "glass" -> {
                    val h = 2.15f
                    val pane = createTransEntity(eng, sc, m.cube, castShadow = false)
                    setTransParams(pane.matInstance, 0.36f, 0.68f, 0.86f, 0.30f, 0.08f, 0.14f)
                    parts.add(PartPlacement(pane, cx, h * 0.5f + 0.01f, cz, sx, h, sz))

                    val botRail = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = true)
                    setPbrParams(botRail.matInstance, 0.52f, 0.56f, 0.62f, 1f, 0.5f, 0.9f, -0.05f, 0.15f, 0f)
                    parts.add(PartPlacement(botRail, cx, 0.13f, cz, sx + 0.06f, 0.24f, sz + 0.06f))

                    val topRail = createPbrEntity(eng, sc, m.bevelBox, tx.steel, castShadow = true)
                    setPbrParams(topRail.matInstance, 0.52f, 0.56f, 0.62f, 1f, 0.5f, 0.9f, -0.05f, 0.15f, 0f)
                    parts.add(PartPlacement(topRail, cx, h + 0.02f, cz, sx + 0.06f, 0.16f, sz + 0.06f))
                }
                else -> {
                    val h = 1.05f
                    val e = createPbrEntity(eng, sc, m.bevelBox, tx.concrete, castShadow = true)
                    setPbrParams(e.matInstance, 0.76f, 0.78f, 0.82f, 1.0f, 1.0f, 1.1f, 0.0f, 0f, 0f)
                    parts.add(PartPlacement(e, cx, h * 0.5f + 0.01f, cz, sx, h, sz))
                }
            }
            parts.forEach { p -> setTransform(eng, p.mesh.entity, p.cx, p.cy, p.cz, p.sx, p.sy, p.sz, 0f) }
            obstacleEntries.add(ObstacleEntry(ob.id, parts, visible = true))
        }
        lastRoofAlpha = -1f

        // CQB interior roof overhangs
        map.roofZones.forEach { rz ->
            val cx = (rz.x + rz.w * 0.5f - mapW * 0.5f) * WORLD_SCALE
            val cz = (rz.y + rz.h * 0.5f - mapH * 0.5f) * WORLD_SCALE
            val e = createTransEntity(eng, sc, m.cube, castShadow = false)
            setTransParams(e.matInstance, 0.12f, 0.16f, 0.22f, 0.10f, 0.85f, 0.25f)
            setTransform(eng, e.entity, cx, 3.72f, cz, rz.w * WORLD_SCALE, 0.16f, rz.h * WORLD_SCALE, 0f)
            roofEntities.add(e)
        }

        // Reinforced CQB hinged doors with riveted steel or slatted wood PBR textures
        map.doors.forEach { def ->
            val tex = if (def.material == "metal") tx.steel else tx.woodCrate
            val e = createPbrEntity(eng, sc, m.bevelBox, tex, castShadow = true)
            if (def.material == "metal") {
                setPbrParams(e.matInstance, 0.78f, 0.82f, 0.88f, 1.0f, 1.4f, 1.25f, -0.06f, 0.12f, 0f)
            } else {
                setPbrParams(e.matInstance, 0.94f, 0.86f, 0.74f, 0.8f, 1.2f, 1.2f, 0.02f, 0f, 0f)
            }
            doorEntries.add(
                DoorEntry(
                    id = def.id,
                    mesh = e,
                    hingeX = (def.x - mapW * 0.5f) * WORLD_SCALE,
                    hingeZ = (def.y - mapH * 0.5f) * WORLD_SCALE,
                    lengthM = max(0.8f, def.length * WORLD_SCALE),
                    baseAngle = def.baseAngle,
                    swingDir = def.swingDir
                )
            )
        }
    }

    private fun applyWeatherMood(mode: String) {
        if (mode == lastWeatherApplied) return
        lastWeatherApplied = mode
        val r = renderer ?: return
        val v = view ?: return
        val eng = engine ?: return

        val wet = mode == "wet"
        floorEntity?.let {
            it.matInstance.setParameter("uWetness", if (wet) 1.0f else 0.0f)
        }
        if (sunEntity != 0) {
            runCatching {
                val li = eng.lightManager.getInstance(sunEntity)
                eng.lightManager.setIntensity(li, if (wet) 85_000f else 112_000f)
            }
        }
        if (wet) {
            r.clearOptions = Renderer.ClearOptions().apply {
                clear = true
                clearColor = doubleArrayOf(0.024, 0.036, 0.056, 1.0)
            }
            v.fogOptions = v.fogOptions.apply {
                enabled = true
                distance = 26f
                density = 0.024f
                maximumOpacity = 0.74f
                color = floatArrayOf(0.035f, 0.050f, 0.075f)
            }
        } else {
            r.clearOptions = Renderer.ClearOptions().apply {
                clear = true
                clearColor = doubleArrayOf(0.036, 0.048, 0.068, 1.0)
            }
            v.fogOptions = v.fogOptions.apply {
                enabled = true
                distance = 40f
                density = 0.013f
                maximumOpacity = 0.56f
                color = floatArrayOf(0.048f, 0.062f, 0.085f)
            }
        }
    }

    fun startLoop() {
        if (running || destroyed) return
        running = true
        lastFrameNs = 0L
        choreographer.postFrameCallback(this)
    }

    override fun doFrame(frameTimeNanos: Long) {
        if (!running || destroyed) return
        choreographer.postFrameCallback(this)

        val dt = if (lastFrameNs == 0L) 0.016f else ((frameTimeNanos - lastFrameNs) / 1_000_000_000f).coerceIn(0.001f, 0.08f)
        lastFrameNs = frameTimeNanos
        elapsedAnimSec += dt

        val eng = engine ?: return
        val r = renderer ?: return
        val sc = swapChain ?: return
        val v = view ?: return
        if (!initialized) return

        try {
            val map = arenaMap
            val frame = liveFrame
            if (map != null) {
                rebuildMapGeometry(map)
            }
            applyQualityProfile(quality)
            applyWeatherMood(weather)
            val targetOp = frame.soldiers.find { it.id == focusedSoldierId && it.alive }
            updateSceneEntities(eng, map, frame, targetOp, dt)
            updateCamera(map, frame, targetOp, dt)

            if (r.beginFrame(sc, frameTimeNanos)) {
                r.render(v)
                r.endFrame()
                if (!firstFrameCommitted) {
                    firstFrameCommitted = true
                    configStore?.setPending3dInit(null)
                    mainHandler.post { if (!destroyed) onFirstFrameRendered() }
                }
            }
        } catch (err: Throwable) {
            Log.w("EvoRace3D", "Frame render failed", err)
            activeBackendTag?.let { configStore?.mark3dBackendBlocked(it) }
            failGracefully(err.localizedMessage ?: "Error en renderizado 3D")
        }
    }

    private fun updateSceneEntities(
        eng: Engine,
        map: ArenaMapInfo?,
        frame: ArenaLiveFrame,
        targetOp: com.evorace.bet.data.SoldierSnap?,
        dt: Float
    ) {
        val mapW = (map?.width ?: 1600f).coerceAtLeast(200f)
        val mapH = (map?.height ?: 1000f).coerceAtLeast(200f)
        val lm = eng.lightManager
        val q = quality

        // Clear persistent scorch decals when a fresh round starts
        if (frame.generation != lastGeneration || (frame.elapsedMs < 800L && lastEventSeq > 2)) {
            lastGeneration = frame.generation
            clearDecals()
        }

        // Toggle destroyed obstacles only when visibility changes (eliminates static JNI uploads/frame)
        val destroyedIds = frame.destroyedObstacleIds
        for (oe in obstacleEntries) {
            val shouldBeVisible = oe.id !in destroyedIds
            if (shouldBeVisible != oe.visible) {
                oe.visible = shouldBeVisible
                if (shouldBeVisible) {
                    oe.parts.forEach { p -> setTransform(eng, p.mesh.entity, p.cx, p.cy, p.cz, p.sx, p.sy, p.sz, 0f) }
                } else {
                    oe.parts.forEach { hide(eng, it.mesh.entity) }
                }
            }
        }

        // Roof overhang opacity higher in Helmet POV (upload only on mode change)
        val roofAlpha = when (viewMode) {
            ArenaViewMode.VIEW_POV -> 0.58f
            ArenaViewMode.VIEW_TACTICAL -> 0.04f
            else -> 0.10f
        }
        if (roofAlpha != lastRoofAlpha) {
            lastRoofAlpha = roofAlpha
            for (re in roofEntities) {
                setTransParams(re.matInstance, 0.12f, 0.16f, 0.22f, roofAlpha, 0.85f, 0.25f)
            }
        }

        // Hinged doors (reuse map to avoid per-frame allocations)
        doorSnapMap.clear()
        for (snap in frame.doors) {
            doorSnapMap[snap.id] = snap
        }
        for (de in doorEntries) {
            val snap = doorSnapMap[de.id]
            val openAng = snap?.openAngle ?: 0f
            val state = snap?.state ?: "closed"
            val ang = de.baseAngle + openAng * de.swingDir
            val len = if (state == "breached") de.lengthM * 0.34f else de.lengthM
            val cx = de.hingeX + cos(ang) * (len * 0.5f)
            val cz = de.hingeZ + sin(ang) * (len * 0.5f)
            val h = if (state == "breached") 0.85f else 2.58f
            setTransform(eng, de.mesh.entity, cx, h * 0.5f + 0.01f, cz, len, h, 0.19f, -ang)
        }

        // Ingest combat events -> pulses, particles, decals & POV blast camera shake
        val maxParticlesActive = when (q) {
            GraphicsQuality.MEDIUM -> 42
            GraphicsQuality.HIGH -> 72
            GraphicsQuality.ULTRA -> MAX_PARTICLES
        }
        val maxDecalsActive = when (q) {
            GraphicsQuality.MEDIUM -> 22
            GraphicsQuality.HIGH -> 40
            GraphicsQuality.ULTRA -> MAX_DECALS
        }
        for (ev in frame.events) {
            if (ev.seq <= lastEventSeq) continue
            lastEventSeq = ev.seq
            val wx = (ev.x - mapW * 0.5f) * WORLD_SCALE
            val wz = (ev.y - mapH * 0.5f) * WORLD_SCALE
            when (ev.kind) {
                "explosion" -> {
                    val radM = max(2.2f, ev.radius * WORLD_SCALE * 1.10f)
                    spawnFireCore(ev.x, ev.y, 1.35f, radM * 0.78f, 0.24f, 1.0f, 0.97f, 0.82f)
                    spawnPulse(ev.x, ev.y, 1.25f, radM, 0.62f, 1.0f, 0.44f, 0.10f)
                    spawnShockwave(ev.x, ev.y, 0.16f, radM * 1.48f, 0.52f, 1.0f, 0.72f, 0.24f)
                    spawnBurst(wx, 1.05f, wz, 28, 10.5f, 1.0f, 0.64f, 0.18f, 0.18f, 0.62f, maxParticlesActive)
                    spawnBurst(wx, 0.70f, wz, 16, 6.8f, 0.24f, 0.25f, 0.27f, 0.30f, 1.15f, maxParticlesActive)
                    spawnDecal(wx, wz, radM * 1.65f, maxDecalsActive)
                    triggerBlastShake(wx, wz, mapW, mapH, frame, 0.68f)
                }
                "flash" -> {
                    spawnFireCore(ev.x, ev.y, 1.45f, 3.2f, 0.22f, 1.0f, 1.0f, 0.96f)
                    spawnPulse(ev.x, ev.y, 1.4f, 5.2f, 0.38f, 1.0f, 0.96f, 0.78f)
                    spawnShockwave(ev.x, ev.y, 0.18f, 6.4f, 0.32f, 1.0f, 0.98f, 0.78f)
                    spawnBurst(wx, 1.2f, wz, 14, 6.5f, 1.0f, 0.98f, 0.84f, 0.12f, 0.38f, maxParticlesActive)
                    triggerBlastShake(wx, wz, mapW, mapH, frame, 0.32f)
                }
                "door_breach" -> {
                    spawnPulse(ev.x, ev.y, 1.2f, 2.3f, 0.40f, 0.96f, 0.62f, 0.14f)
                    spawnShockwave(ev.x, ev.y, 0.16f, 3.0f, 0.38f, 0.98f, 0.74f, 0.30f)
                    spawnBurst(wx, 1.1f, wz, 14, 5.8f, 0.52f, 0.38f, 0.24f, 0.18f, 0.68f, maxParticlesActive)
                    spawnDecal(wx, wz, 1.8f, maxDecalsActive)
                }
                "shield_block" -> {
                    spawnPulse(ev.x, ev.y, 1.15f, 0.85f, 0.20f, 0.30f, 0.88f, 1.0f)
                    spawnBurst(wx, 1.15f, wz, 6, 4.8f, 0.95f, 0.85f, 0.42f, 0.08f, 0.28f, maxParticlesActive)
                }
                "destroy" -> {
                    spawnBurst(wx, 0.85f, wz, 16, 6.2f, 0.38f, 0.36f, 0.34f, 0.24f, 0.90f, maxParticlesActive)
                    spawnDecal(wx, wz, 2.3f, maxDecalsActive)
                }
                "claymore_trip" -> {
                    spawnFireCore(ev.x, ev.y, 1.1f, 2.6f, 0.22f, 1.0f, 0.95f, 0.78f)
                    spawnPulse(ev.x, ev.y, 1.0f, 3.6f, 0.50f, 1.0f, 0.30f, 0.12f)
                    spawnShockwave(ev.x, ev.y, 0.16f, 5.2f, 0.44f, 1.0f, 0.48f, 0.18f)
                    spawnBurst(wx, 0.9f, wz, 20, 8.8f, 1.0f, 0.52f, 0.16f, 0.16f, 0.56f, maxParticlesActive)
                    spawnDecal(wx, wz, 2.7f, maxDecalsActive)
                    triggerBlastShake(wx, wz, mapW, mapH, frame, 0.52f)
                }
                "trophy_intercept" -> {
                    spawnPulse(ev.x, ev.y, 1.4f, 1.8f, 0.30f, 0.18f, 0.88f, 1.0f)
                    spawnShockwave(ev.x, ev.y, 0.25f, 2.6f, 0.28f, 0.20f, 0.92f, 1.0f)
                    spawnBurst(wx, 1.4f, wz, 10, 5.6f, 0.35f, 0.92f, 1.0f, 0.08f, 0.32f, maxParticlesActive)
                }
                "streak_napalm" -> {
                    spawnPulse(ev.x, ev.y, 1.1f, 3.6f, 0.55f, 0.98f, 0.52f, 0.12f)
                }
                "streak_juggernaut" -> {
                    spawnPulse(ev.x, ev.y, 1.0f, 2.6f, 0.52f, 0.98f, 0.78f, 0.18f)
                }
                "streak_medic", "streak_reinforce" -> {
                    spawnPulse(ev.x, ev.y, 1.0f, 2.8f, 0.48f, 0.20f, 0.88f, 0.60f)
                }
            }
        }
        if (frame.events.isNotEmpty() && frame.events.maxOf { it.seq } < lastEventSeq) {
            lastEventSeq = 0
        }

        // Dynamic lights budget scaled by quality tier
        val maxLights = when (q) {
            GraphicsQuality.MEDIUM -> 4
            GraphicsQuality.HIGH -> 8
            GraphicsQuality.ULTRA -> MAX_DYNAMIC_LIGHTS
        }
        var lightIdx = 0

        // Articulated animated soldiers (reuse teamColorMap & upload material colors only when changed)
        teamColorMap.clear()
        for (meta in squadsMeta) {
            teamColorMap[meta.index] = parseSquadColor(meta.colorHex, squadColorForTeam(meta.index))
        }
        val wetFlag = if (weather == "wet") 1 else 0
        for (i in 0 until MAX_SOLDIERS) {
            val rig = soldierRigs[i]
            val s = frame.soldiers.getOrNull(i)
            if (s == null || !s.alive) {
                hideRig(eng, rig)
                continue
            }
            val tc = teamColorMap[s.team] ?: squadColorForTeam(s.team)
            val sx = (s.x - mapW * 0.5f) * WORLD_SCALE
            val sz = (s.y - mapH * 0.5f) * WORLD_SCALE
            val sy = s.z * WORLD_SCALE
            val yaw = -s.angle
            val dirX = cos(s.angle)
            val dirZ = sin(s.angle)
            val rightX = -dirZ
            val rightZ = dirX

            val rawSpeedM = hypot(s.vx.toDouble(), s.vy.toDouble()).toFloat() * WORLD_SCALE
            rig.smoothSpeed += (rawSpeedM - rig.smoothSpeed) * min(1f, dt * 11f)
            val speedM = rig.smoothSpeed
            if (!s.downed && speedM > 0.2f) {
                rig.stridePhase += dt * (speedM * 3.1f + 2.5f)
            }
            if (s.firing) rig.recoil = 1f else rig.recoil = max(0f, rig.recoil - dt * 8.5f)

            val downed = s.downed
            val targetCrouch = if (s.crouching) 1f else 0f
            rig.crouchBlend += (targetCrouch - rig.crouchBlend) * min(1f, dt * 10f)
            val standScale = if (downed) 0.42f else (1.0f - rig.crouchBlend * 0.22f)
            val legH = 0.72f * standScale
            val torsoH = 0.68f * standScale
            val strideWeight = if (!downed) ((speedM - 0.12f) / 0.9f).coerceIn(0f, 1f) else 0f
            val stride = sin(rig.stridePhase) * strideWeight
            val bob = kotlin.math.abs(cos(rig.stridePhase)) * 0.05f * strideWeight

            // Desaturated realistic tactical BDU uniform (upload only when squad/team changes)
            if (rig.lastTeam != s.team) {
                rig.lastTeam = s.team
                setPbrParams(rig.torso.matInstance, 0.22f + tc.red * 0.34f, 0.24f + tc.green * 0.34f, 0.26f + tc.blue * 0.34f, 1.4f, 1.4f, 1.0f, 0.06f, 0f, 0f)
                setPbrParams(rig.helmet.matInstance, 0.18f + tc.red * 0.55f, 0.20f + tc.green * 0.55f, 0.22f + tc.blue * 0.55f, 1.0f, 1.0f, 0.7f, -0.04f, 0.08f, 0f)
                setPbrParams(
                    rig.nvgVisor.matInstance,
                    tc.red, tc.green, tc.blue, 1f, 1f, 0.4f, -0.35f, 0.35f, 0f,
                    er = tc.red * 0.55f, eg = tc.green * 0.55f, eb = tc.blue * 0.55f
                )
            }

            if (downed) {
                // Prone fallen posture
                setTransformFull(eng, rig.torso.entity, sx, sy + 0.22f, sz, 0.52f, 0.62f, 0.36f, yaw, 0f, 1.38f)
                setTransformFull(eng, rig.leftLeg.entity, sx - dirX * 0.48f - rightX * 0.14f, sy + 0.14f, sz - dirZ * 0.48f - rightZ * 0.14f, 0.20f, 0.62f, 0.20f, yaw, 0f, 1.50f)
                setTransformFull(eng, rig.rightLeg.entity, sx - dirX * 0.48f + rightX * 0.14f, sy + 0.14f, sz - dirZ * 0.48f + rightZ * 0.14f, 0.20f, 0.62f, 0.20f, yaw, 0f, 1.44f)
                setTransform(eng, rig.vest.entity, sx + dirX * 0.05f, sy + 0.24f, sz + dirZ * 0.05f, 0.54f, 0.24f, 0.46f, yaw)
                setTransform(eng, rig.helmet.entity, sx + dirX * 0.46f, sy + 0.22f, sz + dirZ * 0.46f, 0.42f, 0.38f, 0.40f, yaw)
                hide(eng, rig.backpack.entity)
                hide(eng, rig.nvgVisor.entity)
                hide(eng, rig.weaponBody.entity)
                hide(eng, rig.weaponBarrel.entity)
                hide(eng, rig.weaponOptic.entity)
                hide(eng, rig.shieldFrame.entity)
                hide(eng, rig.shieldGlass.entity)
                hide(eng, rig.muzzleStar.entity)
                hide(eng, rig.flashCone.entity)
            } else {
                val baseY = sy + bob
                val hipOffset = 0.17f
                val legSwing = stride * 0.46f
                setTransformFull(
                    eng, rig.leftLeg.entity,
                    sx - rightX * hipOffset + dirX * stride * 0.12f, baseY + legH * 0.5f, sz - rightZ * hipOffset + dirZ * stride * 0.12f,
                    0.22f, legH, 0.22f, yaw, 0f, legSwing
                )
                setTransformFull(
                    eng, rig.rightLeg.entity,
                    sx + rightX * hipOffset - dirX * stride * 0.12f, baseY + legH * 0.5f, sz + rightZ * hipOffset - dirZ * stride * 0.12f,
                    0.22f, legH, 0.22f, yaw, 0f, -legSwing
                )

                val torsoY = baseY + legH + torsoH * 0.46f
                val targetLean = rig.crouchBlend * 0.18f + strideWeight * 0.09f + (if (s.aiming) 0.05f else 0f)
                rig.leanBlend += (targetLean - rig.leanBlend) * min(1f, dt * 10f)
                val torsoLean = rig.leanBlend
                setTransformFull(eng, rig.torso.entity, sx, torsoY, sz, 0.56f, torsoH, 0.42f, yaw, 0f, torsoLean)
                setTransformFull(eng, rig.vest.entity, sx, torsoY + 0.04f, sz, 0.62f, torsoH * 0.78f, 0.48f, yaw, 0f, torsoLean)
                setTransformFull(
                    eng, rig.backpack.entity,
                    sx - dirX * 0.30f, torsoY + 0.03f, sz - dirZ * 0.30f,
                    0.24f, torsoH * 0.72f, 0.36f, yaw, 0f, torsoLean
                )

                val headY = baseY + legH + torsoH + 0.22f * standScale
                setTransform(eng, rig.helmet.entity, sx + dirX * torsoLean * 0.4f, headY, sz + dirZ * torsoLean * 0.4f, 0.42f, 0.38f, 0.40f, yaw)
                setTransform(
                    eng, rig.nvgVisor.entity,
                    sx + dirX * (0.20f + torsoLean * 0.4f), headY + 0.02f, sz + dirZ * (0.20f + torsoLean * 0.4f),
                    0.12f, 0.09f, 0.26f, yaw
                )

                // Weapon class differentiated silhouettes (all 28 weapons across 10 categories)
                val (bodyLen, barrelLen, bodyThick) = when (com.evorace.bet.data.weaponClassEs(s.weaponId)) {
                    "sniper" -> Triple(0.92f, 0.84f, 0.12f)
                    "dmr" -> Triple(0.80f, 0.64f, 0.13f)
                    "battle_rifle" -> Triple(0.76f, 0.56f, 0.14f)
                    "lmg" -> Triple(0.82f, 0.58f, 0.19f)
                    "shotgun" -> Triple(0.68f, 0.48f, 0.16f)
                    "launcher" -> Triple(0.62f, 0.40f, 0.25f)
                    "carbine" -> Triple(0.58f, 0.38f, 0.13f)
                    "smg" -> Triple(0.48f, 0.28f, 0.13f)
                    "pistol" -> Triple(0.32f, 0.16f, 0.09f)
                    else -> Triple(0.68f, 0.46f, 0.13f)
                }
                val recoilKick = rig.recoil * 0.12f
                val shoulderX = sx + rightX * 0.20f + dirX * (0.36f - recoilKick)
                val shoulderZ = sz + rightZ * 0.20f + dirZ * (0.36f - recoilKick)
                val gunY = torsoY + 0.12f * standScale
                setTransform(eng, rig.weaponBody.entity, shoulderX, gunY, shoulderZ, bodyLen, bodyThick * 1.15f, bodyThick, yaw)
                setTransformFull(
                    eng, rig.weaponBarrel.entity,
                    shoulderX + dirX * (bodyLen * 0.5f + barrelLen * 0.42f), gunY + 0.02f, shoulderZ + dirZ * (bodyLen * 0.5f + barrelLen * 0.42f),
                    0.06f, barrelLen, 0.06f, yaw, 0f, (PI * 0.5).toFloat()
                )
                val opticLen = if (s.opticKind.lowercase() == "scope") 0.34f else 0.16f
                setTransform(
                    eng, rig.weaponOptic.entity,
                    shoulderX - dirX * 0.04f, gunY + 0.12f, shoulderZ - dirZ * 0.04f,
                    opticLen, 0.09f, 0.09f, yaw
                )

                // Ballistic riot shield (glass clearly offset forward to prevent Z-fighting with armored frame)
                if (s.hasShield && s.shieldHp > 0) {
                    setTransform(
                        eng, rig.shieldFrame.entity,
                        sx + dirX * 0.60f, baseY + 0.92f * standScale, sz + dirZ * 0.60f,
                        0.09f, 1.48f * standScale, 0.94f, yaw
                    )
                    setTransform(
                        eng, rig.shieldGlass.entity,
                        sx + dirX * 0.68f, baseY + 1.24f * standScale, sz + dirZ * 0.68f,
                        0.035f, 0.30f * standScale, 0.62f, yaw
                    )
                } else {
                    hide(eng, rig.shieldFrame.entity)
                    hide(eng, rig.shieldGlass.entity)
                }

                // Muzzle flash star + real dynamic point light illuminating nearby concrete walls
                if (s.firing) {
                    val fx = shoulderX + dirX * (bodyLen * 0.5f + barrelLen * 0.92f)
                    val fz = shoulderZ + dirZ * (bodyLen * 0.5f + barrelLen * 0.92f)
                    val starScale = 0.72f + Random.nextFloat() * 0.36f
                    setTransform(eng, rig.muzzleStar.entity, fx, gunY + 0.02f, fz, starScale, starScale, 1f, -orbitYaw)
                    if (lightIdx < maxLights) {
                        val li = lm.getInstance(dynamicLightEntities[lightIdx++])
                        lm.setPosition(li, fx, gunY + 0.25f, fz)
                        lm.setColor(li, 1.0f, 0.76f, 0.38f)
                        lm.setIntensity(li, 32_000f)
                    }
                } else {
                    hide(eng, rig.muzzleStar.entity)
                }

                // Volumetric tactical flashlight beam cone (tip at muzzle, widening forward)
                if (s.lightOn && viewMode != ArenaViewMode.VIEW_POV) {
                    val beamLen = if (wetFlag == 1) 6.2f else 5.2f
                    if (rig.lastFlashWet != wetFlag) {
                        rig.lastFlashWet = wetFlag
                        setUnlitSolidTint(rig.flashCone.matInstance, 1f, 0.94f, 0.76f, if (wetFlag == 1) 0.13f else 0.08f)
                    }
                    setTransformFull(
                        eng, rig.flashCone.entity,
                        shoulderX + dirX * (0.45f + beamLen * 0.5f), gunY - 0.04f, shoulderZ + dirZ * (0.45f + beamLen * 0.5f),
                        1.45f, beamLen, 1.45f, yaw, 0f, (PI * 0.5).toFloat()
                    )
                } else {
                    hide(eng, rig.flashCone.entity)
                }
            }

            // Crisp hollow focus / healing ring (upload tint only on mode change)
            if (s.id == focusedSoldierId) {
                if (rig.lastFocusMode != 1) {
                    rig.lastFocusMode = 1
                    setUnlitSolidTint(rig.focusRing.matInstance, 0.92f, 0.96f, 1.0f, 0.85f)
                }
                setTransform(eng, rig.focusRing.entity, sx, sy + 0.055f, sz, 1.55f, 1f, 1.55f, 0f)
            } else if (s.juggernaut) {
                if (rig.lastFocusMode != 3) {
                    rig.lastFocusMode = 3
                    setUnlitSolidTint(rig.focusRing.matInstance, 0.98f, 0.76f, 0.16f, 0.86f)
                }
                setTransform(eng, rig.focusRing.entity, sx, sy + 0.06f, sz, 1.62f, 1f, 1.62f, 0f)
            } else if (s.healing) {
                if (rig.lastFocusMode != 2) {
                    rig.lastFocusMode = 2
                    setUnlitSolidTint(rig.focusRing.matInstance, 0.20f, 0.88f, 0.60f, 0.72f)
                }
                setTransform(eng, rig.focusRing.entity, sx, sy + 0.055f, sz, 1.45f, 1f, 1.45f, 0f)
            } else {
                hide(eng, rig.focusRing.entity)
            }

            // Overhead HP bar in 3D view (fill offset forward toward camera to prevent Z-fighting)
            if (viewMode != ArenaViewMode.VIEW_POV) {
                val ratio = (s.hp.toFloat() / s.maxHp.coerceAtLeast(1)).coerceIn(0.05f, 1f)
                val barW = 1.05f
                val barY = sy + (if (downed) 0.92f else 2.25f * standScale)
                val offX = sin(orbitYaw) * 0.045f
                val offZ = cos(orbitYaw) * 0.045f
                setTransform(eng, rig.hpBg.entity, sx, barY, sz, barW, 0.11f, 0.05f, -orbitYaw)
                val hpBucket = if (ratio > 0.55f) 2 else if (ratio > 0.28f) 1 else 0
                if (rig.lastHpBucket != hpBucket) {
                    rig.lastHpBucket = hpBucket
                    val hr = if (hpBucket == 2) 0.22f else 0.96f
                    val hg = if (hpBucket == 2) 0.86f else if (hpBucket == 1) 0.62f else 0.24f
                    val hb = if (hpBucket == 2) 0.60f else if (hpBucket == 1) 0.08f else 0.34f
                    setUnlitSolidTint(rig.hpFill.matInstance, hr, hg, hb, 0.92f)
                }
                setTransform(eng, rig.hpFill.entity, sx + offX, barY, sz + offZ, barW * ratio, 0.09f, 0.035f, -orbitYaw)
            } else {
                hide(eng, rig.hpBg.entity)
                hide(eng, rig.hpFill.entity)
            }
        }

        // Projectiles & glowing cylindrical tracers
        for (i in 0 until MAX_PROJECTILES) {
            val e = projectilePool[i]
            val p = frame.projectiles.getOrNull(i)
            if (p == null) {
                hide(eng, e.entity)
                continue
            }
            val px = (p.x - mapW * 0.5f) * WORLD_SCALE
            val pz = (p.y - mapH * 0.5f) * WORLD_SCALE
            val py = max(0.28f, p.z * WORLD_SCALE + 1.08f)
            if (p.kind == "grenade") {
                val (gr, gg, gb) = when (p.grenadeType) {
                    "smoke" -> Triple(0.84f, 0.88f, 0.92f)
                    "flash", "flashbang" -> Triple(1.0f, 0.96f, 0.52f)
                    "emp" -> Triple(0.22f, 0.88f, 1.0f)
                    else -> Triple(0.98f, 0.24f, 0.26f)
                }
                val spinYaw = elapsedAnimSec * 8.5f + p.id
                val spinPitch = elapsedAnimSec * 11.2f + p.id * 0.7f
                setUnlitSolidTint(e.matInstance, gr, gg, gb, 0.98f)
                setTransformFull(eng, e.entity, px, py, pz, 0.30f, 0.36f, 0.30f, spinYaw, spinPitch, 0f)
            } else if (p.kind == "rocket") {
                val ang = atan2(p.vy.toDouble(), p.vx.toDouble()).toFloat()
                setUnlitSolidTint(e.matInstance, 1.0f, 0.58f, 0.12f, 0.99f)
                setTransformFull(eng, e.entity, px, py, pz, 0.16f, 1.15f, 0.16f, -ang, 0f, (PI * 0.5).toFloat())
            } else {
                val ang = atan2(p.vy.toDouble(), p.vx.toDouble()).toFloat()
                if (p.ricocheted) setUnlitSolidTint(e.matInstance, 1.0f, 0.92f, 0.30f, 0.98f)
                else if (p.penetrated) setUnlitSolidTint(e.matInstance, 1.0f, 0.54f, 0.16f, 0.96f)
                else setUnlitSolidTint(e.matInstance, 1.0f, 0.88f, 0.56f, 0.92f)
                val len = if (p.kind == "pellet") 0.55f else 1.45f
                setTransformFull(eng, e.entity, px, py, pz, 0.06f, len, 0.06f, -ang, 0f, (PI * 0.5).toFloat())
            }
        }

        // Volumetric-style 3-puff smoke billows with smooth spawn/dissipation scaling by remaining TTL
        for (i in 0 until MAX_SMOKE) {
            val sb = smokePool[i]
            val sm = frame.smokeClouds.getOrNull(i)
            if (sm == null) {
                sb.puffs.forEach { hide(eng, it.entity) }
                continue
            }
            val ttlFactor = (sm.ttl / 1.4f).coerceIn(0.18f, 1.0f)
            val r = max(0.35f, sm.radius * WORLD_SCALE * 1.1f * ttlFactor)
            val sx = (sm.x - mapW * 0.5f) * WORLD_SCALE
            val sz = (sm.y - mapH * 0.5f) * WORLD_SCALE
            val drift = sin(elapsedAnimSec * 0.65f + i) * 0.32f
            setTransform(eng, sb.puffs[0].entity, sx + drift, 1.15f + 0.25f * ttlFactor, sz, r * 1.95f, r * 1.15f, r * 1.95f, 0f)
            setTransform(eng, sb.puffs[1].entity, sx - r * 0.48f, 1.55f + 0.35f * ttlFactor, sz + r * 0.32f - drift, r * 1.45f, r * 1.25f, r * 1.45f, 0f)
            setTransform(eng, sb.puffs[2].entity, sx + r * 0.44f, 1.35f + 0.28f * ttlFactor, sz - r * 0.36f, r * 1.35f, r * 1.10f, r * 1.35f, 0f)
        }

        // Quadcopter drones with 4 spinning rotors + pulsing team LED
        for (i in 0 until MAX_DRONES) {
            val rig = dronePool[i]
            val dr = frame.drones.getOrNull(i)
            if (dr == null) {
                hideDrone(eng, rig)
                continue
            }
            val tc = teamColorMap[dr.team] ?: squadColorForTeam(dr.team)
            val dx = (dr.x - mapW * 0.5f) * WORLD_SCALE
            val dz = (dr.y - mapH * 0.5f) * WORLD_SCALE
            val dy = 3.25f + sin(elapsedAnimSec * 4.2f + i) * 0.14f
            val yaw = -dr.angle
            val droneKey = dr.team * 10 + when (dr.kind) { "kamikaze" -> 2; "swarm" -> 3; "hunter" -> 1; else -> 0 }
            if (rig.lastTeam != droneKey) {
                rig.lastTeam = droneKey
                val (lr, lg, lb) = when (dr.kind) {
                    "kamikaze" -> Triple(0.96f, 0.24f, 0.24f)
                    "swarm" -> Triple(0.24f, 0.74f, 0.98f)
                    "hunter" -> Triple(0.96f, 0.28f, 0.44f)
                    else -> Triple(tc.red, tc.green, tc.blue)
                }
                setPbrParams(
                    rig.chassis.matInstance, 0.24f, 0.27f, 0.31f, 1f, 1f, 0.9f, -0.14f, 0.15f, 0f,
                    er = lr * 0.24f, eg = lg * 0.24f, eb = lb * 0.24f
                )
                setUnlitSolidTint(rig.led.matInstance, lr, lg, lb, 0.95f)
            }
            val drScale = if (dr.kind == "swarm") 0.78f else 1f
            setTransform(eng, rig.chassis.entity, dx, dy, dz, 0.58f * drScale, 0.20f * drScale, 0.42f * drScale, yaw)
            setTransform(eng, rig.led.entity, dx, dy - 0.12f, dz, 0.18f * drScale, 0.12f, 0.18f * drScale, 0f)
            val c = cos(dr.angle); val sAng = sin(dr.angle)
            rotorOffsets.forEachIndexed { rIdx, (ox, oz) ->
                val rx = dx + ox * drScale * c - oz * drScale * sAng
                val rz = dz + ox * drScale * sAng + oz * drScale * c
                setTransform(eng, rig.rotors[rIdx].entity, rx, dy + 0.12f, rz, 0.42f * drScale, 0.03f, 0.42f * drScale, elapsedAnimSec * 22f + rIdx)
            }
        }

        // Deployables (turret, supply, jammer, trophy, claymore, field medic)
        for (i in 0 until MAX_DEPLOYABLES) {
            val rig = deployablePool[i]
            val dp = frame.deployables.getOrNull(i)
            if (dp == null) {
                hideDeployable(eng, rig)
                continue
            }
            val tc = teamColorMap[dp.team] ?: squadColorForTeam(dp.team)
            val px = (dp.x - mapW * 0.5f) * WORLD_SCALE
            val pz = (dp.y - mapH * 0.5f) * WORLD_SCALE
            val yaw = -dp.angle
            val depKey = dp.team * 10 + when (dp.kind) {
                "trophy_system" -> 3
                "claymore_mine" -> 4
                "field_medic" -> 5
                "supply_drop" -> 1
                "emp_jammer" -> 2
                else -> 0
            }
            if (rig.lastTeam != depKey) {
                rig.lastTeam = depKey
                val (hr, hg, hb) = when (dp.kind) {
                    "trophy_system" -> Triple(0.14f, 0.82f, 0.94f)
                    "claymore_mine" -> Triple(0.94f, 0.24f, 0.24f)
                    "field_medic" -> Triple(0.18f, 0.86f, 0.58f)
                    "emp_jammer" -> Triple(0.84f, 0.46f, 0.96f)
                    "supply_drop" -> Triple(0.28f, 0.62f, 0.28f)
                    else -> Triple(0.24f + tc.red * 0.45f, 0.26f + tc.green * 0.45f, 0.28f + tc.blue * 0.45f)
                }
                setPbrParams(rig.head.matInstance, hr, hg, hb, 1f, 1f, 0.9f, -0.1f, 0.15f, 0f)
            }
            if (dp.kind == "claymore_mine") {
                setTransform(eng, rig.base.entity, px, 0.18f, pz, 0.22f, 0.34f, 0.58f, yaw)
                hide(eng, rig.head.entity)
                hide(eng, rig.barrel.entity)
            } else {
                setTransform(eng, rig.base.entity, px, 0.31f, pz, 0.68f, 0.60f, 0.68f, 0f)
                setTransform(eng, rig.head.entity, px, 0.82f, pz, 0.62f, 0.44f, 0.52f, yaw)
                val bx = px + cos(dp.angle) * 0.52f
                val bz = pz + sin(dp.angle) * 0.52f
                if (dp.kind == "sentry_turret") {
                    setTransformFull(eng, rig.barrel.entity, bx, 0.84f, bz, 0.09f, 0.68f, 0.09f, yaw, 0f, (PI * 0.5).toFloat())
                } else {
                    hide(eng, rig.barrel.entity)
                }
            }
        }

        // Airstrike & mortar indicator lanes (HE, smoke, napalm)
        for (i in 0 until MAX_AIRSTRIKES) {
            val e = airstrikePool[i]
            val a = frame.airstrikes.getOrNull(i)
            if (a == null) {
                hide(eng, e.entity)
                continue
            }
            val mx = ((a.startX + a.endX) * 0.5f - mapW * 0.5f) * WORLD_SCALE
            val mz = ((a.startY + a.endY) * 0.5f - mapH * 0.5f) * WORLD_SCALE
            val len = hypot((a.endX - a.startX).toDouble(), (a.endY - a.startY).toDouble()).toFloat() * WORLD_SCALE
            val ang = atan2((a.endY - a.startY).toDouble(), (a.endX - a.startX).toDouble()).toFloat()
            val pulse = 0.72f + 0.28f * sin(elapsedAnimSec * 12f)
            val isStriking = a.phase == "striking" || a.phase == "strike"
            when (a.kind) {
                "smoke" -> setUnlitSolidTint(e.matInstance, 0.82f, 0.86f, 0.92f, (if (isStriking) 0.42f else 0.22f) * pulse)
                "napalm" -> setUnlitSolidTint(e.matInstance, 0.98f, 0.48f, 0.12f, (if (isStriking) 0.48f else 0.26f) * pulse)
                else -> if (isStriking) setUnlitSolidTint(e.matInstance, 0.98f, 0.22f, 0.22f, 0.48f * pulse)
                else setUnlitSolidTint(e.matInstance, 0.98f, 0.62f, 0.14f, 0.24f * pulse)
            }
            setTransform(eng, e.entity, mx, 0.08f + i * 0.006f, mz, max(2f, len), 0.06f, max(1.2f, a.radius * 2f * WORLD_SCALE), -ang)
        }

        // Napalm fire zones (staggered Y to avoid Z-fighting)
        for (i in 0 until MAX_FIRE_ZONES) {
            val e = fireZonePool[i]
            val fz = frame.fireZones.getOrNull(i)
            if (fz == null) {
                hide(eng, e.entity)
                continue
            }
            val fx = (fz.x - mapW * 0.5f) * WORLD_SCALE
            val fz3 = (fz.y - mapH * 0.5f) * WORLD_SCALE
            val flick = 0.88f + 0.12f * sin(elapsedAnimSec * 14f + fz.id)
            val rad = max(0.8f, fz.radius * WORLD_SCALE) * flick
            setUnlitSolidTint(e.matInstance, 0.98f, if (flick > 0.94f) 0.72f else 0.40f, 0.10f, 0.50f)
            setTransform(eng, e.entity, fx, 0.09f + (i % 6) * 0.008f, fz3, rad, 0.08f, rad, 0f)
        }

        // Multi-layered explosion fireballs, plasma cores, shockwave rings + dynamic point lights
        for (i in 0 until MAX_EXPLOSIONS) {
            val pulse = pulses[i]
            val e = explosionPool[i]
            if (!pulse.active) {
                hide(eng, e.entity)
            } else {
                pulse.life += dt
                if (pulse.life >= pulse.maxLife) {
                    pulse.active = false
                    hide(eng, e.entity)
                } else {
                    val t = pulse.life / pulse.maxLife
                    val scale = pulse.radius * (0.35f + t * 1.28f)
                    val alpha = (1f - t) * (1f - t) * 0.92f
                    val px = (pulse.x - mapW * 0.5f) * WORLD_SCALE
                    val pz = (pulse.y - mapH * 0.5f) * WORLD_SCALE
                    setUnlitSolidTint(e.matInstance, pulse.r, pulse.g, pulse.b, alpha)
                    setTransform(eng, e.entity, px, pulse.z, pz, scale, scale, scale, 0f)

                    if (lightIdx < maxLights) {
                        val li = lm.getInstance(dynamicLightEntities[lightIdx++])
                        lm.setPosition(li, px, pulse.z + 1.2f, pz)
                        lm.setColor(li, pulse.r, pulse.g, pulse.b)
                        lm.setIntensity(li, (1f - t) * 260_000f)
                    }
                }
            }

            val sw = shockwaves[i]
            val swEnt = shockwavePool[i]
            if (!sw.active) {
                hide(eng, swEnt.entity)
            } else {
                sw.life += dt
                if (sw.life >= sw.maxLife) {
                    sw.active = false
                    hide(eng, swEnt.entity)
                } else {
                    val t = sw.life / sw.maxLife
                    val rad = sw.radius * (0.28f + t * 1.45f)
                    val alpha = (1f - t) * 0.85f
                    val sx3 = (sw.x - mapW * 0.5f) * WORLD_SCALE
                    val sz3 = (sw.y - mapH * 0.5f) * WORLD_SCALE
                    setUnlitSolidTint(swEnt.matInstance, sw.r, sw.g, sw.b, alpha)
                    setTransform(eng, swEnt.entity, sx3, sw.z + (i % 5) * 0.008f, sz3, rad, 1f, rad, 0f)
                }
            }

            val fc = fireCores[i]
            val fcEnt = fireballCorePool[i]
            if (!fc.active) {
                hide(eng, fcEnt.entity)
            } else {
                fc.life += dt
                if (fc.life >= fc.maxLife) {
                    fc.active = false
                    hide(eng, fcEnt.entity)
                } else {
                    val t = fc.life / fc.maxLife
                    val scale = fc.radius * (0.45f + t * 1.1f)
                    val alpha = (1f - t) * 0.98f
                    val fx3 = (fc.x - mapW * 0.5f) * WORLD_SCALE
                    val fz3 = (fc.y - mapH * 0.5f) * WORLD_SCALE
                    setUnlitSolidTint(fcEnt.matInstance, fc.r, fc.g, fc.b, alpha)
                    setTransform(eng, fcEnt.entity, fx3, fc.z, fz3, scale, scale, scale, 0f)
                }
            }
        }

        while (lightIdx < MAX_DYNAMIC_LIGHTS) {
            val li = lm.getInstance(dynamicLightEntities[lightIdx++])
            lm.setIntensity(li, 0f)
            lm.setPosition(li, 0f, -100f, 0f)
        }

        // Sparks & debris particle simulation with gravity + ground bounce
        for (i in 0 until MAX_PARTICLES) {
            val pt = particles[i]
            val e = particlePool[i]
            if (!pt.active) {
                hide(eng, e.entity)
                continue
            }
            pt.life += dt
            if (pt.life >= pt.maxLife) {
                pt.active = false
                hide(eng, e.entity)
                continue
            }
            pt.vy -= pt.gravity * dt
            pt.x += pt.vx * dt
            pt.y += pt.vy * dt
            pt.z += pt.vz * dt
            if (pt.y < 0.08f) {
                pt.y = 0.08f
                pt.vy *= -0.35f
                pt.vx *= 0.65f
                pt.vz *= 0.65f
            }
            val fade = 1f - (pt.life / pt.maxLife)
            setUnlitSolidTint(e.matInstance, pt.r, pt.g, pt.b, fade)
            setTransformFull(eng, e.entity, pt.x, pt.y, pt.z, pt.size * fade, pt.size * fade, pt.size * fade, pt.spin * pt.life, pt.spin * pt.life, 0f)
        }

        // Persistent scorch decals on floor (staggered Y per slot to stop overlapping blast Z-fighting)
        for (i in 0 until MAX_DECALS) {
            val dc = decals[i]
            val e = decalPool[i]
            if (!dc.active) {
                hide(eng, e.entity)
                continue
            }
            setTransform(eng, e.entity, dc.x, 0.028f + (i % 24) * 0.004f, dc.z, dc.size, 1f, dc.size, dc.yaw)
        }

        // 3D diagonal rain streaks in wet weather
        val activeRain = if (weather == "wet") {
            when (q) {
                GraphicsQuality.MEDIUM -> 32
                GraphicsQuality.HIGH -> 64
                GraphicsQuality.ULTRA -> MAX_RAIN
            }
        } else 0
        val rcx = ((targetOp?.x ?: mapW * 0.5f) - mapW * 0.5f) * WORLD_SCALE * 0.35f
        val rcz = ((targetOp?.y ?: mapH * 0.5f) - mapH * 0.5f) * WORLD_SCALE * 0.35f
        for (i in 0 until MAX_RAIN) {
            val e = rainPool[i]
            if (i >= activeRain) {
                hide(eng, e.entity)
                continue
            }
            val d = rainDrops[i]
            d.oy -= d.speed * dt
            d.ox += 3.2f * dt
            if (d.oy < 0.2f) {
                d.oy = 16f + Random.nextFloat() * 4f
                d.ox = (Random.nextFloat() - 0.5f) * 42f
                d.oz = (Random.nextFloat() - 0.5f) * 42f
            }
            setTransformFull(eng, e.entity, rcx + d.ox, d.oy, rcz + d.oz, 0.03f, 1.4f, 0.03f, 0f, 0f, -0.14f)
        }

        // Shrinking zone ring segments (slight radial alternation eliminates seam Z-fighting)
        val zr = max(1.5f, frame.zoneRadius * WORLD_SCALE)
        val segLen = (2f * PI.toFloat() * zr) / MAX_ZONE_SEGMENTS
        for (i in 0 until MAX_ZONE_SEGMENTS) {
            val ang = (i.toFloat() / MAX_ZONE_SEGMENTS) * (2f * PI.toFloat())
            val segR = zr + (i % 2) * 0.02f
            val cx = cos(ang) * segR
            val cz = sin(ang) * segR
            setTransform(eng, zonePool[i].entity, cx, 1.92f, cz, 0.16f, 3.8f, segLen, -ang)
        }
    }

    private fun spawnPulse(x: Float, y: Float, z: Float, radius: Float, maxLife: Float, r: Float, g: Float, b: Float) {
        val slot = pulses.firstOrNull { !it.active } ?: pulses[0]
        slot.active = true
        slot.x = x; slot.y = y; slot.z = z
        slot.radius = radius; slot.life = 0f; slot.maxLife = maxLife
        slot.r = r; slot.g = g; slot.b = b
    }

    private fun spawnShockwave(x: Float, y: Float, z: Float, radius: Float, maxLife: Float, r: Float, g: Float, b: Float) {
        val slot = shockwaves.firstOrNull { !it.active } ?: shockwaves[0]
        slot.active = true
        slot.x = x; slot.y = y; slot.z = z
        slot.radius = radius; slot.life = 0f; slot.maxLife = maxLife
        slot.r = r; slot.g = g; slot.b = b
    }

    private fun spawnFireCore(x: Float, y: Float, z: Float, radius: Float, maxLife: Float, r: Float, g: Float, b: Float) {
        val slot = fireCores.firstOrNull { !it.active } ?: fireCores[0]
        slot.active = true
        slot.x = x; slot.y = y; slot.z = z
        slot.radius = radius; slot.life = 0f; slot.maxLife = maxLife
        slot.r = r; slot.g = g; slot.b = b
    }

    private fun spawnBurst(
        x: Float, y: Float, z: Float,
        count: Int, speed: Float,
        r: Float, g: Float, b: Float,
        size: Float, maxLife: Float, cap: Int
    ) {
        var spawned = 0
        for (i in 0 until cap) {
            val p = particles[i]
            if (p.active) continue
            val ang = Random.nextFloat() * (2f * PI.toFloat())
            val spd = speed * (0.4f + Random.nextFloat() * 0.7f)
            p.active = true
            p.x = x; p.y = y; p.z = z
            p.vx = cos(ang) * spd
            p.vz = sin(ang) * spd
            p.vy = speed * (0.45f + Random.nextFloat() * 0.65f)
            p.size = size * (0.7f + Random.nextFloat() * 0.6f)
            p.life = 0f
            p.maxLife = maxLife * (0.7f + Random.nextFloat() * 0.55f)
            p.gravity = 12f
            p.r = r; p.g = g; p.b = b
            p.spin = 4f + Random.nextFloat() * 6f
            spawned++
            if (spawned >= count) return
        }
    }

    private fun spawnDecal(x: Float, z: Float, size: Float, cap: Int) {
        val idx = nextDecalSlot % cap.coerceAtLeast(1)
        nextDecalSlot = (idx + 1) % MAX_DECALS
        val d = decals[idx]
        d.active = true
        d.x = x
        d.z = z
        d.size = size
        d.yaw = Random.nextFloat() * (2f * PI.toFloat())
        d.alpha = 0.76f
    }

    private fun clearDecals() {
        for (d in decals) d.active = false
        nextDecalSlot = 0
    }

    private fun triggerBlastShake(wx: Float, wz: Float, mapW: Float, mapH: Float, frame: ArenaLiveFrame, power: Float) {
        if (viewMode != ArenaViewMode.VIEW_POV) return
        val op = frame.soldiers.find { it.id == focusedSoldierId && it.alive } ?: return
        val ox = (op.x - mapW * 0.5f) * WORLD_SCALE
        val oz = (op.y - mapH * 0.5f) * WORLD_SCALE
        val dist = hypot((wx - ox).toDouble(), (wz - oz).toDouble()).toFloat()
        if (dist < 18f) {
            val falloff = (1f - dist / 18f)
            camShake = max(camShake, power * falloff)
        }
    }

    private fun updateCamera(
        map: ArenaMapInfo?,
        frame: ArenaLiveFrame,
        targetOp: com.evorace.bet.data.SoldierSnap?,
        dt: Float
    ) {
        val cam = camera ?: return
        val mapW = (map?.width ?: 1600f).coerceAtLeast(200f)
        val mapH = (map?.height ?: 1000f).coerceAtLeast(200f)

        if (camShake > 0f) {
            camShake = max(0f, camShake - dt * 1.9f)
        }
        val jx = if (camShake > 0f) (Random.nextFloat() - 0.5f) * camShake * 0.65f else 0f
        val jy = if (camShake > 0f) (Random.nextFloat() - 0.5f) * camShake * 0.45f else 0f

        if (viewMode == ArenaViewMode.VIEW_POV) {
            val op = targetOp ?: frame.soldiers.firstOrNull { it.alive }
            if (op != null) {
                val eyeX = (op.x - mapW * 0.5f) * WORLD_SCALE + jx
                val eyeZ = (op.y - mapH * 0.5f) * WORLD_SCALE
                val eyeY = op.z * WORLD_SCALE + (if (op.crouching) 1.24f else 1.66f) + jy
                val fx = cos(op.angle)
                val fz = sin(op.angle)
                cam.lookAt(
                    eyeX.toDouble(), eyeY.toDouble(), eyeZ.toDouble(),
                    (eyeX + fx * 12f).toDouble(), (eyeY - 0.10f).toDouble(), (eyeZ + fz * 12f).toDouble(),
                    0.0, 1.0, 0.0
                )
                return
            }
        }

        if (viewMode == ArenaViewMode.VIEW_TACTICAL) {
            val pitch = 1.08f // ~62° elevated angled Door Kickers overview
            val horiz = cos(pitch) * tacticalDistance
            val tx = tacticalPanX + jx * 0.35f
            val tz = tacticalPanZ
            val eyeX = tx
            val eyeZ = tz + horiz
            val eyeY = max(14f, sin(pitch) * tacticalDistance) + jy * 0.35f
            cam.lookAt(
                eyeX.toDouble(), eyeY.toDouble(), eyeZ.toDouble(),
                tx.toDouble(), 0.4, tz.toDouble(),
                0.0, 1.0, 0.0
            )
            return
        }

        val tx = ((targetOp?.x ?: mapW * 0.5f) - mapW * 0.5f) * WORLD_SCALE * 0.35f
        val tz = ((targetOp?.y ?: mapH * 0.5f) - mapH * 0.5f) * WORLD_SCALE * 0.35f
        val horiz = cos(orbitPitch) * orbitDistance
        val eyeX = tx + sin(orbitYaw) * horiz
        val eyeZ = tz + cos(orbitYaw) * horiz
        val eyeY = max(4.2f, sin(orbitPitch) * orbitDistance)
        cam.lookAt(
            eyeX.toDouble(), eyeY.toDouble(), eyeZ.toDouble(),
            tx.toDouble(), 0.5, tz.toDouble(),
            0.0, 1.0, 0.0
        )
    }

    private fun updateProjection() {
        val cam = camera ?: return
        val aspect = viewWidth.toDouble() / max(1, viewHeight).toDouble()
        val fov = when (viewMode) {
            ArenaViewMode.VIEW_POV -> 74.0
            ArenaViewMode.VIEW_TACTICAL -> 42.0
            else -> 48.0
        }
        // Tighter near/far range significantly improves depth-buffer precision against close-up Z-fighting
        val near = if (viewMode == ArenaViewMode.VIEW_POV) 0.25 else 0.75
        cam.setProjection(fov, aspect, near, 160.0, Camera.Fov.VERTICAL)
    }

    private fun createPbrEntity(
        eng: Engine,
        sc: Scene,
        geom: MeshGeometry,
        texSet: PbrTextureSet,
        castShadow: Boolean,
        receiveShadow: Boolean = true
    ): PooledMeshEntity {
        val mat = litPbrMat ?: error("litPbrMat not initialized")
        val inst = mat.createInstance()
        inst.setParameter("albedoMap", texSet.albedo, repeatSampler)
        inst.setParameter("normalMap", texSet.normal, repeatSampler)
        inst.setParameter("ormMap", texSet.orm, repeatSampler)
        return buildRenderable(eng, sc, geom, inst, castShadow, receiveShadow)
    }

    private fun createTransEntity(
        eng: Engine,
        sc: Scene,
        geom: MeshGeometry,
        castShadow: Boolean
    ): PooledMeshEntity {
        val mat = litTransMat ?: error("litTransMat not initialized")
        val inst = mat.createInstance()
        return buildRenderable(eng, sc, geom, inst, castShadow, receiveShadow = true)
    }

    private fun createUnlitTexEntity(
        eng: Engine,
        sc: Scene,
        geom: MeshGeometry,
        tex: Texture
    ): PooledMeshEntity {
        val mat = unlitTexMat ?: error("unlitTexMat not initialized")
        val inst = mat.createInstance()
        inst.setParameter("mainTex", tex, clampSampler)
        return buildRenderable(eng, sc, geom, inst, castShadow = false, receiveShadow = false)
    }

    private fun createUnlitSolidEntity(
        eng: Engine,
        sc: Scene,
        geom: MeshGeometry
    ): PooledMeshEntity {
        val mat = unlitSolidMat ?: error("unlitSolidMat not initialized")
        val inst = mat.createInstance()
        return buildRenderable(eng, sc, geom, inst, castShadow = false, receiveShadow = false)
    }

    private fun buildRenderable(
        eng: Engine,
        sc: Scene,
        geom: MeshGeometry,
        inst: MaterialInstance,
        castShadow: Boolean,
        receiveShadow: Boolean
    ): PooledMeshEntity {
        val entity = EntityManager.get().create()
        RenderableManager.Builder(1)
            .boundingBox(FilamentBox(0f, 0f, 0f, 0.5f, 0.5f, 0.5f))
            .geometry(0, RenderableManager.PrimitiveType.TRIANGLES, geom.vb, geom.ib)
            .material(0, inst)
            .culling(true)
            .castShadows(castShadow)
            .receiveShadows(receiveShadow)
            .build(eng, entity)
        sc.addEntity(entity)
        return PooledMeshEntity(entity, inst)
    }

    private fun setPbrParams(
        inst: MaterialInstance,
        r: Float, g: Float, b: Float,
        uvX: Float, uvY: Float,
        normalStrength: Float,
        roughnessBias: Float,
        metallicBias: Float,
        wetness: Float,
        er: Float = 0f, eg: Float = 0f, eb: Float = 0f
    ) {
        inst.setParameter("uTint", r, g, b, 1.0f)
        inst.setParameter("uEmissive", er, eg, eb, 1.0f)
        inst.setParameter("uUvScale", uvX, uvY)
        inst.setParameter("uNormalStrength", normalStrength)
        inst.setParameter("uRoughnessBias", roughnessBias)
        inst.setParameter("uMetallicBias", metallicBias)
        inst.setParameter("uWetness", wetness)
    }

    private fun setTransParams(
        inst: MaterialInstance,
        r: Float, g: Float, b: Float, a: Float,
        roughness: Float, metallic: Float
    ) {
        inst.setParameter("uTint", r * a, g * a, b * a, a)
        inst.setParameter("uRoughness", roughness)
        inst.setParameter("uMetallic", metallic)
    }

    private fun setUnlitTexTint(inst: MaterialInstance, r: Float, g: Float, b: Float, a: Float) {
        inst.setParameter("uTint", r, g, b, a)
    }

    private fun setUnlitSolidTint(inst: MaterialInstance, r: Float, g: Float, b: Float, a: Float) {
        inst.setParameter("uTint", r * a, g * a, b * a, a)
    }

    private fun setTransform(
        eng: Engine, entity: Int,
        tx: Float, ty: Float, tz: Float,
        sx: Float, sy: Float, sz: Float,
        yawRad: Float
    ) {
        hiddenEntities.remove(entity)
        val c = cos(yawRad)
        val s = sin(yawRad)
        val m = tempMat
        m[0] = c * sx;  m[4] = 0f; m[8] = s * sz;  m[12] = tx
        m[1] = 0f;      m[5] = sy; m[9] = 0f;      m[13] = ty
        m[2] = -s * sx; m[6] = 0f; m[10] = c * sz; m[14] = tz
        m[3] = 0f;      m[7] = 0f; m[11] = 0f;     m[15] = 1f
        val tm = eng.transformManager
        if (!tm.hasComponent(entity)) tm.create(entity)
        tm.setTransform(tm.getInstance(entity), m)
    }

    private fun setTransformFull(
        eng: Engine, entity: Int,
        tx: Float, ty: Float, tz: Float,
        sx: Float, sy: Float, sz: Float,
        yawRad: Float, pitchRad: Float, rollRad: Float
    ) {
        hiddenEntities.remove(entity)
        val cy = cos(yawRad); val syR = sin(yawRad)
        val cp = cos(pitchRad); val sp = sin(pitchRad)
        val cr = cos(rollRad); val sr = sin(rollRad)
        // R = Ry(yaw) * Rx(pitch) * Rz(roll) * S
        val r00 = cy * cr + syR * sp * sr
        val r01 = -cy * sr + syR * sp * cr
        val r02 = syR * cp
        val r10 = cp * sr
        val r11 = cp * cr
        val r12 = -sp
        val r20 = -syR * cr + cy * sp * sr
        val r21 = syR * sr + cy * sp * cr
        val r22 = cy * cp
        val m = tempMat
        m[0] = r00 * sx; m[4] = r01 * sy; m[8] = r02 * sz;  m[12] = tx
        m[1] = r10 * sx; m[5] = r11 * sy; m[9] = r12 * sz;  m[13] = ty
        m[2] = r20 * sx; m[6] = r21 * sy; m[10] = r22 * sz; m[14] = tz
        m[3] = 0f;       m[7] = 0f;       m[11] = 0f;       m[15] = 1f
        val tm = eng.transformManager
        if (!tm.hasComponent(entity)) tm.create(entity)
        tm.setTransform(tm.getInstance(entity), m)
    }

    private fun hide(eng: Engine, entity: Int) {
        if (!hiddenEntities.add(entity)) return
        val m = tempMat
        m[0] = 0.001f; m[4] = 0f;     m[8] = 0f;      m[12] = 0f
        m[1] = 0f;     m[5] = 0.001f; m[9] = 0f;      m[13] = -150f
        m[2] = 0f;     m[6] = 0f;     m[10] = 0.001f; m[14] = 0f
        m[3] = 0f;     m[7] = 0f;     m[11] = 0f;     m[15] = 1f
        val tm = eng.transformManager
        if (!tm.hasComponent(entity)) tm.create(entity)
        tm.setTransform(tm.getInstance(entity), m)
    }

    private fun hideRig(eng: Engine, rig: SoldierRig) {
        hide(eng, rig.leftLeg.entity)
        hide(eng, rig.rightLeg.entity)
        hide(eng, rig.torso.entity)
        hide(eng, rig.vest.entity)
        hide(eng, rig.backpack.entity)
        hide(eng, rig.helmet.entity)
        hide(eng, rig.nvgVisor.entity)
        hide(eng, rig.weaponBody.entity)
        hide(eng, rig.weaponBarrel.entity)
        hide(eng, rig.weaponOptic.entity)
        hide(eng, rig.shieldFrame.entity)
        hide(eng, rig.shieldGlass.entity)
        hide(eng, rig.focusRing.entity)
        hide(eng, rig.muzzleStar.entity)
        hide(eng, rig.flashCone.entity)
        hide(eng, rig.hpBg.entity)
        hide(eng, rig.hpFill.entity)
    }

    private fun hideDrone(eng: Engine, rig: DroneRig) {
        hide(eng, rig.chassis.entity)
        hide(eng, rig.led.entity)
        rig.rotors.forEach { hide(eng, it.entity) }
    }

    private fun hideDeployable(eng: Engine, rig: DeployableRig) {
        hide(eng, rig.base.entity)
        hide(eng, rig.head.entity)
        hide(eng, rig.barrel.entity)
    }

    private fun clearEntityList(eng: Engine, sc: Scene, list: MutableList<PooledMeshEntity>) {
        list.forEach { destroyEntity(eng, sc, it) }
        list.clear()
    }

    private fun destroyEntity(eng: Engine, sc: Scene, entry: PooledMeshEntity) {
        hiddenEntities.remove(entry.entity)
        sc.remove(entry.entity)
        eng.destroyEntity(entry.entity)
        eng.destroyMaterialInstance(entry.matInstance)
        EntityManager.get().destroy(entry.entity)
    }

    fun destroy() {
        if (destroyed) return
        destroyed = true
        running = false
        pendingSurface = null
        hiddenEntities.clear()
        doorSnapMap.clear()
        teamColorMap.clear()
        mainHandler.removeCallbacksAndMessages(null)
        choreographer.removeFrameCallback(this)
        uiHelper?.detach()
        uiHelper = null
        configStore?.setPending3dInit(null)

        val eng = engine ?: return
        val sc = scene
        if (sc != null) {
            clearEntityList(eng, sc, staticEntities)
            obstacleEntries.forEach { oe -> oe.parts.forEach { destroyEntity(eng, sc, it.mesh) } }
            obstacleEntries.clear()
            clearEntityList(eng, sc, roofEntities)
            doorEntries.forEach { destroyEntity(eng, sc, it.mesh) }
            doorEntries.clear()
            soldierRigs.forEach { r ->
                listOf(
                    r.leftLeg, r.rightLeg, r.torso, r.vest, r.backpack, r.helmet, r.nvgVisor,
                    r.weaponBody, r.weaponBarrel, r.weaponOptic, r.shieldFrame, r.shieldGlass,
                    r.focusRing, r.muzzleStar, r.flashCone, r.hpBg, r.hpFill
                ).forEach { destroyEntity(eng, sc, it) }
            }
            soldierRigs.clear()
            dronePool.forEach { d ->
                destroyEntity(eng, sc, d.chassis)
                destroyEntity(eng, sc, d.led)
                d.rotors.forEach { destroyEntity(eng, sc, it) }
            }
            dronePool.clear()
            deployablePool.forEach { d ->
                destroyEntity(eng, sc, d.base)
                destroyEntity(eng, sc, d.head)
                destroyEntity(eng, sc, d.barrel)
            }
            deployablePool.clear()
            smokePool.forEach { sb -> sb.puffs.forEach { destroyEntity(eng, sc, it) } }
            smokePool.clear()
            clearEntityList(eng, sc, projectilePool)
            clearEntityList(eng, sc, explosionPool)
            clearEntityList(eng, sc, shockwavePool)
            clearEntityList(eng, sc, fireballCorePool)
            clearEntityList(eng, sc, airstrikePool)
            clearEntityList(eng, sc, fireZonePool)
            clearEntityList(eng, sc, zonePool)
            clearEntityList(eng, sc, particlePool)
            clearEntityList(eng, sc, rainPool)
            clearEntityList(eng, sc, decalPool)
            dynamicLightEntities.forEach { le ->
                sc.remove(le)
                eng.destroyEntity(le)
                EntityManager.get().destroy(le)
            }
            dynamicLightEntities.clear()
            if (sunEntity != 0) {
                sc.remove(sunEntity)
                eng.destroyEntity(sunEntity)
                EntityManager.get().destroy(sunEntity)
                sunEntity = 0
            }
            if (rimEntity != 0) {
                sc.remove(rimEntity)
                eng.destroyEntity(rimEntity)
                EntityManager.get().destroy(rimEntity)
                rimEntity = 0
            }
        }

        meshes?.destroy(eng); meshes = null
        textures?.destroy(eng); textures = null
        litPbrMat?.let { eng.destroyMaterial(it) }; litPbrMat = null
        litTransMat?.let { eng.destroyMaterial(it) }; litTransMat = null
        unlitTexMat?.let { eng.destroyMaterial(it) }; unlitTexMat = null
        unlitSolidMat?.let { eng.destroyMaterial(it) }; unlitSolidMat = null
        colorGrading?.let { eng.destroyColorGrading(it) }; colorGrading = null
        indirectLight?.let { eng.destroyIndirectLight(it) }; indirectLight = null
        skybox?.let { eng.destroySkybox(it) }; skybox = null
        swapChain?.let { eng.destroySwapChain(it) }; swapChain = null
        view?.let { eng.destroyView(it) }; view = null
        scene?.let { eng.destroyScene(it) }; scene = null
        renderer?.let { eng.destroyRenderer(it) }; renderer = null
        if (cameraEntity != 0) {
            eng.destroyCameraComponent(cameraEntity)
            EntityManager.get().destroy(cameraEntity)
            cameraEntity = 0
        }
        eng.destroy()
        engine = null
    }
}
