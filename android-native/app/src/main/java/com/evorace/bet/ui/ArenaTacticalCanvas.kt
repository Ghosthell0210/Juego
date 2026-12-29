package com.evorace.bet.ui

import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evorace.bet.data.ArenaDoorDef
import com.evorace.bet.data.ArenaLiveFrame
import com.evorace.bet.data.ArenaMapInfo
import com.evorace.bet.data.ArenaObstacle
import com.evorace.bet.data.SoldierSnap
import com.evorace.bet.data.SquadMeta
import com.evorace.bet.data.AiTelemetryOverlay
import com.evorace.bet.data.MatchObjectiveState
import com.evorace.bet.data.roleShortEs
import com.evorace.bet.data.weaponClassEs
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

private data class CanvasExplosionFx(
    val x: Float,
    val y: Float,
    val maxRadius: Float,
    val isFlash: Boolean,
    var age: Float = 0f,
    val maxAge: Float = if (isFlash) 0.42f else 0.72f,
    val seed: Int = Random.nextInt()
)

private data class CanvasSparkFx(
    var x: Float,
    var y: Float,
    var vx: Float,
    var vy: Float,
    val color: Color,
    val size: Float,
    var age: Float = 0f,
    val maxAge: Float
)

private data class CanvasScorchFx(
    val x: Float,
    val y: Float,
    val radius: Float
)

@Composable
fun ArenaTacticalCanvas(
    arenaMap: ArenaMapInfo?,
    liveFrame: ArenaLiveFrame,
    squadsMeta: List<SquadMeta>,
    focusedSoldierId: Int,
    weather: String,
    onSelectSoldier: (Int) -> Unit,
    modifier: Modifier = Modifier,
    objectives: MatchObjectiveState? = null,
    aiOverlay: AiTelemetryOverlay? = null,
    showAiOverlay: Boolean = false
) {
    var zoom by remember { mutableFloatStateOf(1f) }
    var panX by remember { mutableFloatStateOf(0f) }
    var panY by remember { mutableFloatStateOf(0f) }
    var canvasSize by remember { mutableStateOf(IntSize.Zero) }
    val latestSoldiers by rememberUpdatedState(liveFrame.soldiers)
    val latestOnSelectSoldier by rememberUpdatedState(onSelectSoldier)

    val mapW = (arenaMap?.width ?: 1600f).coerceAtLeast(100f)
    val mapH = (arenaMap?.height ?: 1000f).coerceAtLeast(100f)

    val roofDash = remember { PathEffect.dashPathEffect(floatArrayOf(12f, 8f), 0f) }
    val zoneDash = remember { PathEffect.dashPathEffect(floatArrayOf(18f, 12f), 0f) }
    val labelPaint = remember {
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.parseColor("#E5EDF7")
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            textSize = 20f
        }
    }
    val roofLabelPaint = remember {
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.parseColor("#64748B")
            textAlign = Paint.Align.LEFT
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.NORMAL)
            textSize = 18f
        }
    }

    val explosionFxList = remember { mutableStateListOf<CanvasExplosionFx>() }
    val sparkFxList = remember { mutableStateListOf<CanvasSparkFx>() }
    val scorchList = remember { mutableStateListOf<CanvasScorchFx>() }
    val fxTracker = remember { object { var lastSeq = -1; var lastGen = -1 } }
    var animTickNs by remember { mutableLongStateOf(0L) }

    LaunchedEffect(liveFrame.generation) {
        if (fxTracker.lastGen != liveFrame.generation) {
            fxTracker.lastGen = liveFrame.generation
            fxTracker.lastSeq = -1
            explosionFxList.clear()
            sparkFxList.clear()
            scorchList.clear()
        }
    }

    LaunchedEffect(liveFrame.events) {
        val maxSeq = liveFrame.events.maxOfOrNull { it.seq } ?: -1
        if (maxSeq in 0 until fxTracker.lastSeq) {
            fxTracker.lastSeq = -1
            explosionFxList.clear()
            sparkFxList.clear()
            scorchList.clear()
        }
        for (ev in liveFrame.events) {
            if (ev.seq <= fxTracker.lastSeq) continue
            fxTracker.lastSeq = ev.seq
            if (ev.kind == "explosion" || ev.kind == "claymore_trip" || ev.kind == "flash") {
                val isFlash = ev.kind == "flash"
                val rad = ev.radius.coerceAtLeast(if (isFlash) 55f else 62f)
                explosionFxList.add(CanvasExplosionFx(ev.x, ev.y, rad, isFlash))
                if (explosionFxList.size > 20) explosionFxList.removeAt(0)
                if (!isFlash) {
                    scorchList.add(CanvasScorchFx(ev.x, ev.y, rad * 0.62f))
                    if (scorchList.size > 28) scorchList.removeAt(0)
                }
                val burstCount = if (isFlash) 10 else 22
                repeat(burstCount) { idx ->
                    val ang = Random.nextFloat() * (2f * PI.toFloat())
                    val spd = (if (isFlash) 120f else 170f) * (0.4f + Random.nextFloat() * 0.9f)
                    val isSmoke = !isFlash && idx >= burstCount - 7
                    sparkFxList.add(
                        CanvasSparkFx(
                            x = ev.x,
                            y = ev.y,
                            vx = cos(ang) * spd * (if (isSmoke) 0.45f else 1f),
                            vy = sin(ang) * spd * (if (isSmoke) 0.45f else 1f),
                            color = when {
                                isFlash -> Color(0xFFFEF9C3)
                                isSmoke -> Color(0xFF334155)
                                idx % 3 == 0 -> Color(0xFFFFFBEB)
                                idx % 2 == 0 -> Color(0xFFFBBF24)
                                else -> Color(0xFFEA580C)
                            },
                            size = if (isSmoke) 8f + Random.nextFloat() * 7f else 2.6f + Random.nextFloat() * 3.2f,
                            maxAge = if (isSmoke) 0.85f else 0.46f + Random.nextFloat() * 0.25f
                        )
                    )
                }
                while (sparkFxList.size > 160) sparkFxList.removeAt(0)
            }
        }
    }

    LaunchedEffect(explosionFxList.isNotEmpty() || sparkFxList.isNotEmpty()) {
        if (explosionFxList.isEmpty() && sparkFxList.isEmpty()) return@LaunchedEffect
        var lastNs = 0L
        while (explosionFxList.isNotEmpty() || sparkFxList.isNotEmpty()) {
            withFrameNanos { ns ->
                val dt = if (lastNs == 0L) 0.016f else ((ns - lastNs) / 1_000_000_000f).coerceIn(0.001f, 0.05f)
                lastNs = ns
                for (i in explosionFxList.lastIndex downTo 0) {
                    val fx = explosionFxList[i]
                    fx.age += dt
                    if (fx.age >= fx.maxAge) explosionFxList.removeAt(i)
                }
                for (i in sparkFxList.lastIndex downTo 0) {
                    val sp = sparkFxList[i]
                    sp.age += dt
                    if (sp.age >= sp.maxAge) {
                        sparkFxList.removeAt(i)
                    } else {
                        sp.x += sp.vx * dt
                        sp.y += sp.vy * dt
                        sp.vx *= (1f - dt * 3.2f).coerceAtLeast(0.4f)
                        sp.vy *= (1f - dt * 3.2f).coerceAtLeast(0.4f)
                    }
                }
                animTickNs = ns
            }
        }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(TacticalVoid)
            .onSizeChanged { canvasSize = it }
            .pointerInput(mapW, mapH) {
                detectTransformGestures { _, pan, gestureZoom, _ ->
                    val nextZoom = (zoom * gestureZoom).coerceIn(0.85f, 4.5f)
                    zoom = nextZoom
                    val maxPanX = size.width * 0.65f * nextZoom
                    val maxPanY = size.height * 0.65f * nextZoom
                    panX = (panX + pan.x).coerceIn(-maxPanX, maxPanX)
                    panY = (panY + pan.y).coerceIn(-maxPanY, maxPanY)
                }
            }
            .pointerInput(mapW, mapH) {
                detectTapGestures(
                    onDoubleTap = {
                        zoom = 1f
                        panX = 0f
                        panY = 0f
                    },
                    onTap = { tap ->
                        if (canvasSize.width <= 1 || canvasSize.height <= 1) return@detectTapGestures
                        val w = canvasSize.width.toFloat()
                        val h = canvasSize.height.toFloat()
                        val baseScale = min(w / mapW, h / mapH) * 0.96f
                        val scale = (baseScale * zoom).coerceAtLeast(0.01f)
                        val wx = mapW / 2f + (tap.x - w / 2f - panX) / scale
                        val wy = mapH / 2f + (tap.y - h / 2f - panY) / scale

                        var bestId: Int? = null
                        var bestDist = 42f / zoom.coerceAtLeast(1f) + 22f
                        for (s in latestSoldiers) {
                            if (!s.alive) continue
                            val d = hypot((s.x - wx).toDouble(), (s.y - wy).toDouble()).toFloat()
                            if (d < bestDist) {
                                bestDist = d
                                bestId = s.id
                            }
                        }
                        bestId?.let(latestOnSelectSoldier)
                    }
                )
            }
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            if (size.width <= 1f || size.height <= 1f) return@Canvas

            val baseScale = min(size.width / mapW, size.height / mapH) * 0.96f
            val scale = (baseScale * zoom).coerceAtLeast(0.01f)
            val originX = size.width / 2f + panX - (mapW / 2f) * scale
            val originY = size.height / 2f + panY - (mapH / 2f) * scale

            fun sx(wx: Float): Float = originX + wx * scale
            fun sy(wy: Float): Float = originY + wy * scale

            // Floor backdrop
            val floorColor = if (weather == "wet") Color(0xFF0C1421) else Color(0xFF101725)
            drawRect(
                color = floorColor,
                topLeft = Offset(originX, originY),
                size = Size(mapW * scale, mapH * scale)
            )

            // Tactical grid lines
            val gridStep = 100f
            val gridColor = if (weather == "wet") Color(0xFF162438) else Color(0xFF1A2436)
            var gx = gridStep
            while (gx < mapW) {
                val x = sx(gx)
                drawLine(gridColor, Offset(x, originY), Offset(x, originY + mapH * scale), strokeWidth = 1f)
                gx += gridStep
            }
            var gy = gridStep
            while (gy < mapH) {
                val y = sy(gy)
                drawLine(gridColor, Offset(originX, y), Offset(originX + mapW * scale, y), strokeWidth = 1f)
                gy += gridStep
            }

            // Optional AI influence heatmap overlay (quantized 20x13)
            if (showAiOverlay && aiOverlay != null && aiOverlay.heat.isNotEmpty() && aiOverlay.cols > 0 && aiOverlay.rows > 0) {
                val cellW = mapW / aiOverlay.cols.toFloat()
                val cellH = mapH / aiOverlay.rows.toFloat()
                for (r in 0 until aiOverlay.rows) {
                    for (c in 0 until aiOverlay.cols) {
                        val idx = r * aiOverlay.cols + c
                        val v = aiOverlay.heat.getOrElse(idx) { 0 }
                        if (v < 8) continue
                        val alpha = (v / 100f * 0.44f).coerceIn(0.05f, 0.44f)
                        val heatColor = when {
                            v >= 70 -> Color(0xFFF43F5E).copy(alpha = alpha)
                            v >= 35 -> Color(0xFFF59E0B).copy(alpha = alpha)
                            else -> Color(0xFF06B6D4).copy(alpha = alpha)
                        }
                        drawRect(
                            color = heatColor,
                            topLeft = Offset(sx(c * cellW), sy(r * cellH)),
                            size = Size(cellW * scale, cellH * scale)
                        )
                    }
                }
            }

            // Elevation zones
            arenaMap?.elevationZones?.forEach { ez ->
                val fill = when {
                    ez.elevation >= 1.5f -> Color(0xFF1D2940)
                    ez.elevation > 0.2f -> Color(0xFF162033)
                    else -> Color(0xFF0B111C)
                }
                drawRect(
                    color = fill,
                    topLeft = Offset(sx(ez.x), sy(ez.y)),
                    size = Size(ez.w * scale, ez.h * scale)
                )
                drawRect(
                    color = Color(0xFF283750),
                    topLeft = Offset(sx(ez.x), sy(ez.y)),
                    size = Size(ez.w * scale, ez.h * scale),
                    style = Stroke(width = 1.2f)
                )
            }

            // Subtle dashed interior roof zones (CQB rooms)
            arenaMap?.roofZones?.forEach { rz ->
                val rx = sx(rz.x)
                val ry = sy(rz.y)
                val rw = rz.w * scale
                val rh = rz.h * scale
                drawRect(
                    color = Color(0x160EA5E9),
                    topLeft = Offset(rx, ry),
                    size = Size(rw, rh)
                )
                drawRect(
                    color = Color(0x66475569),
                    topLeft = Offset(rx, ry),
                    size = Size(rw, rh),
                    style = Stroke(width = 1.4f, pathEffect = roofDash)
                )
                if (scale >= 0.45f) {
                    roofLabelPaint.textSize = (11f * (scale / baseScale).coerceIn(0.85f, 1.5f)) * 1.4f
                    drawIntoCanvas { canvas ->
                        canvas.nativeCanvas.drawText("INT", rx + 6f, ry + roofLabelPaint.textSize + 2f, roofLabelPaint)
                    }
                }
            }

            // Arena border
            drawRect(
                color = TacticalBorder,
                topLeft = Offset(originX, originY),
                size = Size(mapW * scale, mapH * scale),
                style = Stroke(width = 2.5f)
            )

            // Persistent blast scorch craters on floor
            @Suppress("UNUSED_VARIABLE")
            val frameTick = animTickNs
            scorchList.forEach { scFx ->
                val cr = (scFx.radius * scale).coerceAtLeast(6f)
                drawCircle(
                    color = Color(0x66090D16),
                    radius = cr,
                    center = Offset(sx(scFx.x), sy(scFx.y))
                )
                drawCircle(
                    color = Color(0x44334155),
                    radius = cr * 1.15f,
                    center = Offset(sx(scFx.x), sy(scFx.y)),
                    style = Stroke(width = 1.6f)
                )
            }

            // Obstacles (skip destroyed ones)
            val destroyed = liveFrame.destroyedObstacleIds
            arenaMap?.obstacles?.forEach { ob ->
                if (ob.id in destroyed) return@forEach
                drawObstacle(ob, ::sx, ::sy, scale)
            }

            // Hinged CQB doors
            val doorMap = liveFrame.doors.associateBy { it.id }
            arenaMap?.doors?.forEach { def ->
                val snap = doorMap[def.id]
                val openAngle = snap?.openAngle ?: def.openAngle
                val state = snap?.state ?: def.state
                drawDoor(def, openAngle, state, ::sx, ::sy, scale)
            }

            // Shrinking zone ring
            val centerX = sx(mapW / 2f)
            val centerY = sy(mapH / 2f)
            val zonePx = liveFrame.zoneRadius * scale
            if (zonePx > 2f) {
                drawCircle(
                    color = Color(0x88F43F5E),
                    radius = zonePx,
                    center = Offset(centerX, centerY),
                    style = Stroke(width = 2.2f, pathEffect = zoneDash)
                )
            }

            // Domination capture zones & Demolition bomb sites/beacon
            val objState = objectives ?: liveFrame.objectives
            val squadColorLookup = squadsMeta.associate { it.index to parseSquadColor(it.colorHex, squadColorForTeam(it.index)) }
            if (objState != null) {
                objState.zones.forEach { z ->
                    val zx = sx(z.x)
                    val zy = sy(z.y)
                    val zr = (z.radius * scale).coerceAtLeast(10f)
                    val ownerColor = when {
                        z.ownerTeam >= 0 -> squadColorLookup[z.ownerTeam] ?: squadColorForTeam(z.ownerTeam)
                        z.capturingTeam >= 0 -> squadColorLookup[z.capturingTeam] ?: squadColorForTeam(z.capturingTeam)
                        else -> Color(0xFF64748B)
                    }
                    drawCircle(color = ownerColor.copy(alpha = 0.14f), radius = zr, center = Offset(zx, zy))
                    drawCircle(
                        color = if (z.contested) Color(0xFFF59E0B) else ownerColor.copy(alpha = 0.75f),
                        radius = zr,
                        center = Offset(zx, zy),
                        style = Stroke(
                            width = if (z.contested) 2.6f else 1.8f,
                            pathEffect = if (z.contested) zoneDash else null
                        )
                    )
                    if (z.progress > 1f) {
                        val sweep = (z.progress / 100f).coerceIn(0f, 1f) * 360f
                        drawArc(
                            color = ownerColor,
                            startAngle = -90f,
                            sweepAngle = sweep,
                            useCenter = false,
                            topLeft = Offset(zx - zr * 0.88f, zy - zr * 0.88f),
                            size = Size(zr * 1.76f, zr * 1.76f),
                            style = Stroke(width = 3.2f, cap = StrokeCap.Round)
                        )
                    }
                    drawIntoCanvas { canvas ->
                        labelPaint.textSize = (18f * (scale / baseScale).coerceIn(0.8f, 1.4f))
                        canvas.nativeCanvas.drawText(z.label, zx, zy + labelPaint.textSize * 0.35f, labelPaint)
                    }
                }
                objState.bomb?.let { b ->
                    b.sites.forEach { site ->
                        val bx = sx(site.x)
                        val by = sy(site.y)
                        val br = (site.radius * scale).coerceAtLeast(10f)
                        drawCircle(color = Color(0x1EF59E0B), radius = br, center = Offset(bx, by))
                        drawCircle(
                            color = Color(0xAAF59E0B),
                            radius = br,
                            center = Offset(bx, by),
                            style = Stroke(width = 1.8f, pathEffect = roofDash)
                        )
                        drawIntoCanvas { canvas ->
                            labelPaint.textSize = (16f * (scale / baseScale).coerceIn(0.8f, 1.3f))
                            canvas.nativeCanvas.drawText("SITE ${site.label}", bx, by + labelPaint.textSize * 0.35f, labelPaint)
                        }
                    }
                    val px = sx(b.x)
                    val py = sy(b.y)
                    val beaconColor = when (b.phase) {
                        "planted" -> Color(0xFFF43F5E)
                        "defused" -> Color(0xFF10B981)
                        else -> Color(0xFFF59E0B)
                    }
                    drawCircle(color = beaconColor, radius = (8f * scale).coerceIn(5f, 12f), center = Offset(px, py))
                    if (b.phase == "planted") {
                        val timerFrac = (b.timer / b.maxTimer.coerceAtLeast(1f)).coerceIn(0f, 1f)
                        val rr = (22f * scale).coerceIn(14f, 34f)
                        drawArc(
                            color = Color(0xFFF43F5E),
                            startAngle = -90f,
                            sweepAngle = timerFrac * 360f,
                            useCenter = false,
                            topLeft = Offset(px - rr, py - rr),
                            size = Size(rr * 2f, rr * 2f),
                            style = Stroke(width = 3f)
                        )
                        if (b.defuseProgress > 0.01f) {
                            val dr = rr + 5f
                            drawArc(
                                color = Color(0xFF22D3EE),
                                startAngle = -90f,
                                sweepAngle = b.defuseProgress.coerceIn(0f, 1f) * 360f,
                                useCenter = false,
                                topLeft = Offset(px - dr, py - dr),
                                size = Size(dr * 2f, dr * 2f),
                                style = Stroke(width = 3f)
                            )
                        }
                    }
                }
            }

            // Airstrike & mortar lanes (HE, Humo, Napalm)
            liveFrame.airstrikes.forEach { a ->
                val isStriking = a.phase == "striking" || a.phase == "strike"
                val color = when (a.kind) {
                    "smoke" -> if (isStriking) Color(0x88CBD5E1) else Color(0x44CBD5E1)
                    "napalm" -> if (isStriking) Color(0x99F97316) else Color(0x55FB923C)
                    else -> if (isStriking) Color(0x99F43F5E) else Color(0x55F59E0B)
                }
                drawLine(
                    color = color,
                    start = Offset(sx(a.startX), sy(a.startY)),
                    end = Offset(sx(a.endX), sy(a.endY)),
                    strokeWidth = (a.radius * 2f * scale).coerceAtLeast(6f),
                    cap = StrokeCap.Round
                )
            }

            // Napalm fire zones
            liveFrame.fireZones.forEach { fz ->
                val r = (fz.radius * scale).coerceAtLeast(6f)
                val cx = sx(fz.x)
                val cy = sy(fz.y)
                drawCircle(color = Color(0x66F97316), radius = r, center = Offset(cx, cy))
                drawCircle(color = Color(0x77FDE047), radius = r * 0.56f, center = Offset(cx, cy))
            }

            // Deployables (turrets, supply, jammer, trophy, claymore, field medic)
            liveFrame.deployables.forEach { d ->
                val cx = sx(d.x)
                val cy = sy(d.y)
                val c = squadColorForTeam(d.team)
                val r = (7f * scale).coerceIn(3.5f, 10f)
                when (d.kind) {
                    "trophy_system" -> {
                        drawCircle(color = Color(0x4422D3EE), radius = (120f * scale).coerceAtLeast(r * 2f), center = Offset(cx, cy), style = Stroke(width = 1.4f))
                        drawCircle(color = Color(0xFF22D3EE), radius = r, center = Offset(cx, cy))
                    }
                    "claymore_mine" -> {
                        val laserLen = (78f * scale).coerceAtLeast(16f)
                        val spread = 0.42f
                        val cone = Path().apply {
                            moveTo(cx, cy)
                            lineTo(cx + cos(d.angle - spread) * laserLen, cy + sin(d.angle - spread) * laserLen)
                            lineTo(cx + cos(d.angle + spread) * laserLen, cy + sin(d.angle + spread) * laserLen)
                            close()
                        }
                        drawPath(path = cone, color = Color(0x28EF4444))
                        drawRect(color = Color(0xFFEF4444), topLeft = Offset(cx - r * 0.8f, cy - r * 0.8f), size = Size(r * 1.6f, r * 1.6f))
                    }
                    "field_medic" -> {
                        drawCircle(color = Color(0x3334D399), radius = (85f * scale).coerceAtLeast(r * 2f), center = Offset(cx, cy), style = Stroke(width = 1.6f))
                        drawCircle(color = Color(0xFF065F46), radius = r * 1.15f, center = Offset(cx, cy))
                        drawLine(Color(0xFFA7F3D0), Offset(cx - r * 0.6f, cy), Offset(cx + r * 0.6f, cy), strokeWidth = 2.4f)
                        drawLine(Color(0xFFA7F3D0), Offset(cx, cy - r * 0.6f), Offset(cx, cy + r * 0.6f), strokeWidth = 2.4f)
                    }
                    else -> {
                        drawRect(
                            color = if (d.active) c else Color(0xFF475569),
                            topLeft = Offset(cx - r, cy - r),
                            size = Size(r * 2f, r * 2f)
                        )
                        drawRect(
                            color = TacticalVoid,
                            topLeft = Offset(cx - r, cy - r),
                            size = Size(r * 2f, r * 2f),
                            style = Stroke(width = 1.2f)
                        )
                    }
                }
            }

            // Flashlight cones under live operators
            liveFrame.soldiers.forEach { s ->
                if (!s.alive || s.downed || !s.lightOn) return@forEach
                val cx = sx(s.x)
                val cy = sy(s.y)
                val len = 145f * scale
                val spread = 0.28f
                val path = Path().apply {
                    moveTo(cx, cy)
                    lineTo(cx + cos(s.angle - spread) * len, cy + sin(s.angle - spread) * len)
                    lineTo(cx + cos(s.angle + spread) * len, cy + sin(s.angle + spread) * len)
                    close()
                }
                drawPath(path = path, color = Color(0x28FEF08A))
            }

            // Smoke clouds
            liveFrame.smokeClouds.forEach { sm ->
                val r = (sm.radius * scale).coerceAtLeast(4f)
                drawCircle(
                    color = Color(0x9994A3B8),
                    radius = r,
                    center = Offset(sx(sm.x), sy(sm.y))
                )
                drawCircle(
                    color = Color(0x44CBD5E1),
                    radius = r * 0.72f,
                    center = Offset(sx(sm.x), sy(sm.y))
                )
            }

            // Operators (fallen first, then living)
            val deadSoldiers = liveFrame.soldiers.filter { !it.alive }
            deadSoldiers.forEach { s ->
                val cx = sx(s.x)
                val cy = sy(s.y)
                val r = (6f * scale).coerceIn(2.5f, 8f)
                drawLine(Color(0x88475569), Offset(cx - r, cy - r), Offset(cx + r, cy + r), strokeWidth = 1.8f)
                drawLine(Color(0x88475569), Offset(cx - r, cy + r), Offset(cx + r, cy - r), strokeWidth = 1.8f)
            }

            val squadColors = squadsMeta.associate { it.index to parseSquadColor(it.colorHex, squadColorForTeam(it.index)) }
            liveFrame.soldiers.forEach { s ->
                if (!s.alive) return@forEach
                val teamColor = squadColors[s.team] ?: squadColorForTeam(s.team)
                if (s.juggernaut) {
                    drawCircle(
                        color = Color(0xCCFBBF24),
                        radius = (14f * scale).coerceIn(8f, 18f),
                        center = Offset(sx(s.x), sy(s.y)),
                        style = Stroke(width = 2.6f)
                    )
                }
                drawSoldier(
                    s = s,
                    teamColor = teamColor,
                    isFocused = s.id == focusedSoldierId,
                    sx = ::sx,
                    sy = ::sy,
                    scale = scale,
                    labelPaint = labelPaint
                )
            }

            // Optional squad blackboard target vectors
            if (showAiOverlay && aiOverlay != null) {
                val soldierById = liveFrame.soldiers.associateBy { it.id }
                aiOverlay.blackboards.forEach { bb ->
                    val target = soldierById[bb.focusTargetId] ?: return@forEach
                    if (!target.alive) return@forEach
                    val tc = squadColors[bb.team] ?: squadColorForTeam(bb.team)
                    val tx = sx(target.x)
                    val ty = sy(target.y)
                    val sup = soldierById[bb.suppressorId]
                    if (sup != null && sup.alive) {
                        drawLine(tc.copy(alpha = 0.55f), Offset(sx(sup.x), sy(sup.y)), Offset(tx, ty), strokeWidth = 1.6f, pathEffect = roofDash)
                    }
                    val flk = soldierById[bb.flankerId]
                    if (flk != null && flk.alive) {
                        drawLine(Color(0xFFFDE047).copy(alpha = 0.55f), Offset(sx(flk.x), sy(flk.y)), Offset(tx, ty), strokeWidth = 1.6f, pathEffect = zoneDash)
                    }
                }
            }

            // Drones (recon, hunter, kamikaze, swarm)
            liveFrame.drones.forEach { dr ->
                val cx = sx(dr.x)
                val cy = sy(dr.y)
                val baseR = if (dr.kind == "swarm") 5.2f else 7f
                val r = (baseR * scale).coerceIn(2.6f, 9f)
                val c = when (dr.kind) {
                    "kamikaze" -> Color(0xFFEF4444)
                    "swarm" -> Color(0xFF38BDF8)
                    "hunter" -> Color(0xFFFB7185)
                    else -> squadColors[dr.team] ?: squadColorForTeam(dr.team)
                }
                drawCircle(color = TacticalBg, radius = r, center = Offset(cx, cy))
                drawCircle(color = c, radius = r, center = Offset(cx, cy), style = Stroke(width = 1.8f))
                if (dr.firing || dr.kind == "kamikaze") {
                    drawCircle(
                        color = if (dr.kind == "kamikaze") Color(0xFFEF4444) else Color(0xFFFDE047),
                        radius = r * 0.45f,
                        center = Offset(cx, cy)
                    )
                }
            }

            // Projectiles & tracers
            liveFrame.projectiles.forEach { p ->
                val px = sx(p.x)
                val py = sy(p.y)
                if (p.kind == "grenade") {
                    val gColor = when (p.grenadeType) {
                        "smoke" -> Color(0xFFCBD5E1)
                        "flash" -> Color(0xFFFEF08A)
                        else -> Color(0xFFFB7185)
                    }
                    drawCircle(color = Color(0xFF0F172A), radius = (5.8f * scale).coerceIn(3f, 8f), center = Offset(px, py))
                    drawCircle(color = gColor, radius = (4.2f * scale).coerceIn(2.2f, 6f), center = Offset(px, py))
                } else if (p.kind == "rocket") {
                    val speed = hypot(p.vx.toDouble(), p.vy.toDouble()).toFloat().coerceAtLeast(1f)
                    val tailLen = (22f * scale).coerceIn(8f, 26f)
                    val dx = (p.vx / speed) * tailLen
                    val dy = (p.vy / speed) * tailLen
                    drawLine(
                        color = Color(0xFFF97316),
                        start = Offset(px - dx, py - dy),
                        end = Offset(px, py),
                        strokeWidth = (4.4f * scale).coerceIn(2.5f, 6f),
                        cap = StrokeCap.Round
                    )
                    drawCircle(color = Color(0xFFFEF08A), radius = (3.4f * scale).coerceIn(2f, 5f), center = Offset(px, py))
                } else {
                    val speed = hypot(p.vx.toDouble(), p.vy.toDouble()).toFloat().coerceAtLeast(1f)
                    val tailLen = (18f * scale).coerceIn(5f, 22f)
                    val dx = (p.vx / speed) * tailLen
                    val dy = (p.vy / speed) * tailLen
                    val bulletColor = when {
                        p.ricocheted -> Color(0xFFFDE047)
                        p.penetrated -> Color(0xFFFB923C)
                        else -> squadColors[p.team] ?: Color(0xFFE2E8F0)
                    }
                    drawLine(
                        color = bulletColor,
                        start = Offset(px - dx, py - dy),
                        end = Offset(px, py),
                        strokeWidth = if (p.kind == "pellet") 1.5f else 2.4f,
                        cap = StrokeCap.Round
                    )
                }
            }

            // Smooth animated multi-layered blast VFX + flying embers/smoke
            explosionFxList.forEach { fx ->
                val p = (fx.age / fx.maxAge).coerceIn(0f, 1f)
                val ease = 1f - (1f - p) * (1f - p)
                val ex = sx(fx.x)
                val ey = sy(fx.y)
                val rad = max(12f, fx.maxRadius * scale * (0.28f + ease * 0.92f))
                val inv = (1f - p).coerceIn(0f, 1f)

                if (fx.isFlash) {
                    drawCircle(
                        brush = Brush.radialGradient(
                            colors = listOf(Color.White.copy(alpha = inv * 0.9f), Color(0xFFFEF08A).copy(alpha = inv * 0.45f), Color.Transparent),
                            center = Offset(ex, ey),
                            radius = rad * 1.1f
                        ),
                        radius = rad * 1.1f,
                        center = Offset(ex, ey)
                    )
                } else {
                    // Radial fireball plume
                    drawCircle(
                        brush = Brush.radialGradient(
                            0.0f to Color(0xFFFFFBEB).copy(alpha = inv * 0.92f),
                            0.35f to Color(0xFFFBBF24).copy(alpha = inv * 0.78f),
                            0.72f to Color(0xFFEA580C).copy(alpha = inv * 0.48f),
                            1.0f to Color.Transparent,
                            center = Offset(ex, ey),
                            radius = rad
                        ),
                        radius = rad,
                        center = Offset(ex, ey)
                    )
                    // Blinding plasma core flash in opening phase
                    if (p < 0.32f) {
                        val flashAlpha = (1f - p / 0.32f) * 0.95f
                        drawCircle(color = Color.White.copy(alpha = flashAlpha), radius = rad * 0.42f, center = Offset(ex, ey))
                    }
                    // Jagged 12-point thermal corona
                    val pts = 12
                    val corona = Path()
                    val rot = (fx.seed and 63) * 0.1f + p * 0.8f
                    for (k in 0 until pts * 2) {
                        val a = rot + k * (PI.toFloat() / pts)
                        val rSpike = if (k % 2 == 0) rad * (0.85f + 0.15f * sin(fx.seed + k.toFloat())) else rad * 0.46f
                        val vx = ex + cos(a) * rSpike
                        val vy = ey + sin(a) * rSpike
                        if (k == 0) corona.moveTo(vx, vy) else corona.lineTo(vx, vy)
                    }
                    corona.close()
                    drawPath(path = corona, color = Color(0xFFFDBA74).copy(alpha = inv * inv * 0.55f))

                    // Concentric dual shockwave rings
                    drawCircle(
                        color = Color(0xFFF97316).copy(alpha = inv * 0.88f),
                        radius = rad * (0.88f + p * 0.36f),
                        center = Offset(ex, ey),
                        style = Stroke(width = (3.4f * inv + 1f))
                    )
                    drawCircle(
                        color = Color(0xFFFEF08A).copy(alpha = inv * 0.72f),
                        radius = rad * (0.58f + p * 0.32f),
                        center = Offset(ex, ey),
                        style = Stroke(width = (2.0f * inv + 0.8f))
                    )
                }
            }

            sparkFxList.forEach { sp ->
                val fade = (1f - sp.age / sp.maxAge).coerceIn(0f, 1f)
                drawCircle(
                    color = sp.color.copy(alpha = fade * 0.88f),
                    radius = (sp.size * scale * 0.75f).coerceIn(1.5f, 11f),
                    center = Offset(sx(sp.x), sy(sp.y))
                )
            }

            // Instant event pulses (non-explosion events)
            liveFrame.events.forEach { ev ->
                val ex = sx(ev.x)
                val ey = sy(ev.y)
                when (ev.kind) {
                    "door_breach" -> {
                        val r = (36f * scale).coerceAtLeast(10f)
                        drawCircle(color = Color(0xAAF59E0B), radius = r, center = Offset(ex, ey), style = Stroke(width = 3f))
                    }
                    "shield_block", "trophy_intercept" -> {
                        val r = (24f * scale).coerceAtLeast(7f)
                        drawCircle(color = Color(0xCC22D3EE), radius = r, center = Offset(ex, ey), style = Stroke(width = 2.4f))
                    }
                    "hit_marker" -> {
                        val r = (10f * scale).coerceAtLeast(4f)
                        drawLine(Color(0xFFF43F5E), Offset(ex - r, ey - r), Offset(ex + r, ey + r), strokeWidth = 1.6f)
                        drawLine(Color(0xFFF43F5E), Offset(ex - r, ey + r), Offset(ex + r, ey - r), strokeWidth = 1.6f)
                    }
                }
            }
        }

        // Minimal zoom indicator badge when zoomed in
        if (zoom > 1.08f) {
            Surface(
                color = Color(0xCC0B0F19),
                shape = RoundedCornerShape(6.dp),
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(10.dp)
            ) {
                Text(
                    text = String.format("%.1fx · Doble toque", zoom),
                    color = TacticalMuted,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Medium,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                )
            }
        }
    }
}

private fun DrawScope.drawObstacle(
    ob: ArenaObstacle,
    sx: (Float) -> Float,
    sy: (Float) -> Float,
    scale: Float
) {
    val x = sx(ob.x)
    val y = sy(ob.y)
    val w = (ob.w * scale).coerceAtLeast(1f)
    val h = (ob.h * scale).coerceAtLeast(1f)
    if (ob.kind == "barrel") {
        val r = (min(w, h) * 0.5f).coerceAtLeast(3f)
        val cx = x + w * 0.5f
        val cy = y + h * 0.5f
        drawCircle(color = Color(0xFFB91C1C), radius = r, center = Offset(cx, cy))
        drawCircle(color = Color(0xFFF59E0B), radius = r * 0.56f, center = Offset(cx, cy), style = Stroke(width = 1.4f))
        return
    }
    val fill = when (ob.kind) {
        "wall" -> Color(0xFF1F2A3E)
        "pillar" -> Color(0xFF28354D)
        "crate" -> Color(0xFF423222)
        "barrier", "cover" -> if (ob.material == "sandbag") Color(0xFF4B4333) else Color(0xFF334155)
        "glass" -> Color(0x5538BDF8)
        else -> Color(0xFF243044)
    }
    val border = when (ob.kind) {
        "wall" -> Color(0xFF334461)
        "crate" -> Color(0xFF785838)
        "barrier", "cover" -> if (ob.material == "sandbag") Color(0xFF8C7B5C) else Color(0xFF64748B)
        "glass" -> Color(0xFF7DD3FC)
        else -> Color(0xFF475569)
    }
    drawRect(color = fill, topLeft = Offset(x, y), size = Size(w, h))
    drawRect(color = border, topLeft = Offset(x, y), size = Size(w, h), style = Stroke(width = 1.4f))
}

private fun DrawScope.drawDoor(
    def: ArenaDoorDef,
    openAngle: Float,
    state: String,
    sx: (Float) -> Float,
    sy: (Float) -> Float,
    scale: Float
) {
    val hx = sx(def.x)
    val hy = sy(def.y)
    val len = (def.length * scale).coerceAtLeast(4f)
    if (state == "breached") {
        // Broken wood/metal splinters at hinge
        val angle = def.baseAngle + openAngle * def.swingDir
        drawLine(
            color = Color(0x9992400E),
            start = Offset(hx, hy),
            end = Offset(hx + cos(angle) * len * 0.38f, hy + sin(angle) * len * 0.38f),
            strokeWidth = (3.5f * scale).coerceIn(2f, 5f),
            cap = StrokeCap.Round
        )
        return
    }
    val angle = def.baseAngle + openAngle * def.swingDir
    val ex = hx + cos(angle) * len
    val ey = hy + sin(angle) * len
    val color = when (state) {
        "open" -> Color(0xFF34D399)
        "ajar" -> Color(0xFFF59E0B)
        else -> if (def.material == "metal") Color(0xFF94A3B8) else Color(0xFFD97706)
    }
    drawLine(
        color = color,
        start = Offset(hx, hy),
        end = Offset(ex, ey),
        strokeWidth = (4.8f * scale).coerceIn(2.6f, 7f),
        cap = StrokeCap.Round
    )
    drawCircle(color = Color(0xFFE2E8F0), radius = (2.6f * scale).coerceIn(1.6f, 4f), center = Offset(hx, hy))
}

private fun DrawScope.drawSoldier(
    s: SoldierSnap,
    teamColor: Color,
    isFocused: Boolean,
    sx: (Float) -> Float,
    sy: (Float) -> Float,
    scale: Float,
    labelPaint: Paint
) {
    val cx = sx(s.x)
    val cy = sy(s.y)
    val r = (12f * scale).coerceIn(5.5f, 18f)

    // Focused ring
    if (isFocused) {
        drawCircle(
            color = Color(0xFFF8FAFC),
            radius = r + 5f,
            center = Offset(cx, cy),
            style = Stroke(width = 2.2f)
        )
    }

    // Status halo
    if (s.downed) {
        drawCircle(color = Color(0x88F43F5E), radius = r + 3.5f, center = Offset(cx, cy), style = Stroke(width = 2f))
    } else if (s.healing) {
        drawCircle(color = Color(0xAA34D399), radius = r + 3.5f, center = Offset(cx, cy), style = Stroke(width = 2f))
    } else if (s.flashed || s.stunned) {
        drawCircle(color = Color(0xCCFEF08A), radius = r + 3.5f, center = Offset(cx, cy), style = Stroke(width = 2f))
    }

    // Weapon barrel silhouette differentiated by class
    val dirX = cos(s.angle)
    val dirY = sin(s.angle)
    val wClass = weaponClassEs(s.weaponId)
    val barrelLen = when (wClass) {
        "sniper" -> r * 2.35f
        "dmr", "battle_rifle" -> r * 1.95f
        "lmg" -> r * 1.90f
        "shotgun", "rifle" -> r * 1.65f
        "carbine" -> r * 1.45f
        "launcher" -> r * 1.40f
        "smg" -> r * 1.25f
        "pistol" -> r * 1.05f
        else -> r * 1.60f
    }
    val barrelStroke = when (wClass) {
        "launcher" -> 4.6f
        "lmg", "shotgun" -> 3.4f
        "pistol" -> 1.9f
        else -> 2.4f
    }
    val weaponColor = when {
        s.firing -> Color(0xFFFDE047)
        wClass == "launcher" -> Color(0xFF94A3B8)
        wClass == "lmg" -> Color(0xFFD6D3D1)
        else -> Color(0xFFCBD5E1)
    }
    drawLine(
        color = weaponColor,
        start = Offset(cx + dirX * r * 0.35f, cy + dirY * r * 0.35f),
        end = Offset(cx + dirX * barrelLen, cy + dirY * barrelLen),
        strokeWidth = if (s.firing) barrelStroke + 1.0f else barrelStroke,
        cap = StrokeCap.Round
    )

    // Muzzle flash
    if (s.firing) {
        drawCircle(
            color = if (wClass == "launcher") Color(0xFFF97316) else Color(0xEEFDE047),
            radius = ((if (wClass == "launcher") 6.2f else 4.5f) * scale).coerceIn(2.5f, 8.5f),
            center = Offset(cx + dirX * (barrelLen + 2f), cy + dirY * (barrelLen + 2f))
        )
    }

    // Ballistic shield frontal arc
    if (s.hasShield && s.shieldHp > 0) {
        val shieldRadius = r + 4.2f
        val startDeg = Math.toDegrees(s.angle.toDouble()).toFloat() - 52f
        drawArc(
            color = Color(0xFF67E8F9),
            startAngle = startDeg,
            sweepAngle = 104f,
            useCenter = false,
            topLeft = Offset(cx - shieldRadius, cy - shieldRadius),
            size = Size(shieldRadius * 2f, shieldRadius * 2f),
            style = Stroke(width = 3.2f, cap = StrokeCap.Round)
        )
    }

    // Body circle
    drawCircle(
        color = if (s.downed) teamColor.copy(alpha = 0.45f) else teamColor,
        radius = r,
        center = Offset(cx, cy)
    )
    drawCircle(
        color = if (s.inCover) TacticalEmerald else TacticalVoid,
        radius = r,
        center = Offset(cx, cy),
        style = Stroke(width = if (s.inCover) 2.2f else 1.5f)
    )

    // Role abbreviation label when legible
    if (r >= 8f) {
        labelPaint.textSize = (r * 0.92f).coerceIn(9f, 16f)
        drawIntoCanvas { canvas ->
            canvas.nativeCanvas.drawText(
                roleShortEs(s.role),
                cx,
                cy + labelPaint.textSize * 0.36f,
                labelPaint
            )
        }
    }

    // Compact overhead HP bar
    val barW = (r * 2.2f).coerceAtLeast(12f)
    val barH = 3.2f
    val hpRatio = (s.hp.toFloat() / s.maxHp.coerceAtLeast(1)).coerceIn(0f, 1f)
    val bx = cx - barW / 2f
    val by = cy - r - 7f
    drawRoundRect(
        color = Color(0xCC070A12),
        topLeft = Offset(bx, by),
        size = Size(barW, barH),
        cornerRadius = CornerRadius(1.5f, 1.5f)
    )
    drawRoundRect(
        color = when {
            hpRatio > 0.55f -> TacticalEmerald
            hpRatio > 0.28f -> TacticalAmber
            else -> TacticalRose
        },
        topLeft = Offset(bx, by),
        size = Size(barW * hpRatio, barH),
        cornerRadius = CornerRadius(1.5f, 1.5f)
    )
}
