# GEMINI-002 — Evaluación técnica de migración de motor (respuesta a CHATGPT-002)

**Estado:** evaluación completada (solo lectura del repositorio + documentación oficial consultada).  
**Cambios de código o dependencias:** ninguno. No se modificó ningún archivo existente.  
**Leyenda de evidencia:**
- **[REPO]** Hecho verificado directamente en el código del repositorio.
- **[DOC]** Información respaldada por documentación oficial enlazada.
- **[EST]** Estimación de ingeniería / riesgo relativo (requiere validación práctica).
- **[PEND]** Dato que debe medirse en un dispositivo real (no se inventan FPS ni benchmarks).

---

## 1. Qué significa una mejora real para Juego

Para que una migración esté justificada frente al stack actual (**Web Three.js / Canvas 2D + Android Kotlin / Filament + Servidor TS puro** [REPO]), el motor nuevo debe ofrecer mejoras sustanciales y demostrables en **Android real** sin sacrificar la autonomía ni la independencia de la IA:

| Necesidad de producto | Capacidad nativa del motor | Requiere paquete / plugin / setup | Sistema propio a desarrollar o conservar |
|---|---|---|---|
| **Animaciones naturales y variadas** (caminar, agacharse, recargar, cobertura, retroceso, caídos) | Máquinas de estados, blend trees, root motion, skeleton blending | Paquetes de IK/rigging procedural (p. ej. Animation Rigging, Control Rig) y biblioteca de clips mocap/rigged (Mixamo/assets propios) | Mapeo de estados tácticos de `SoldierSnapshot` → parámetros de animación, transiciones de arma/escudo y heridas |
| **Iluminación, materiales PBR y sombras en Android** | Pipeline móvil PBR (URP / Mobile Renderer / Mobile Forward-Deferred), lightmaps, reflection probes, LOD | Perfiles de calidad por gama, horneado de luz por mapa, shaders custom de niebla/humo/lluvia | Reglas de visibilidad/niebla de guerra alineadas con la simulación (sin decidir IA desde píxeles) |
| **Física y destrucción persistente** | Solvers rígidos (Chaos / PhysX / Jolt), decals, sistemas de partículas y fractura | Assets pre-fracturados o destrucción modular por piezas para móvil (evitando simulación cinemática pesada) | **La destrucción lógica y navegabilidad siguen viviendo en la simulación** (`hp`, `destroyed`, `navGrid.rebuild`); la física visual del motor es solo reacción cosmética |
| **Cámaras: libre, seguimiento, POV y táctica elevada (Door Kickers)** | Cámaras en perspectiva/ortográfica, colisión de cámara y transiciones suaves | En Unity, Cinemachine; en UE5, SpringArm/PlayerCameraManager; en Godot, Phantom Camera o controlador propio | Lógica de recorte/transparencia de techos (`RoofZone`), selección de operador y cambio de vista sin alterar el frame de simulación |
| **Sonido espacial y efectos sincronizados** | Atenuación por distancia, paneo 3D, reverb por zonas y mezcla de buses | Plugins de oclusión/HRTF si se busca audio táctico avanzado (p. ej. FMOD/Wwise/Steam Audio/MetaSounds) | Disparo de eventos desde `frame.events` (disparos, impactos, brechas, granadas, bomba) respetando el orden temporal |
| **Escalabilidad futura sin afectar la IA** | Perfilado GPU/CPU, instancing, pooling, Asset Bundles/Addressables | Integración de red (WebSocket/HTTP cliente) y capa de deserialización | Adaptador de estado inmutable que consuma la única fuente de verdad de la simulación |

---

## 2. Comparación técnica de motores (con foco obligatorio en Android)

> **Baseline actual [REPO]:** Web (`src/components/Arena3DCanvas.tsx`, `ArenaCanvas.tsx`) y Android (`android-native/.../ArenaVulkan3DView.kt`, `ArenaTacticalCanvas.kt`) ya separan la presentación del núcleo TS. La limitación actual más visible no es la arquitectura de simulación, sino la falta de un pipeline estándar de personajes animados/IK, herramientas visuales de escenarios y paridad de cámaras/destrucción offline.

| Dimensión | Unreal Engine 5 | Unity 6 | Godot 4 (4.x) |
|---|---|---|---|
| **Renderizado en Android** | **[DOC]** Soporta *Mobile Forward*, *Mobile Deferred* y OpenGL ES 3.2 / Vulkan. *Lumen* y *Nanite* móvil apuntan a dispositivos **gama alta / flagship** con Vulkan SM5, no a gama media. [Lumen Mobile](https://dev.epicgames.com/documentation/en-us/unreal-engine/using-lumen-global-illumination-on-mobile-in-unreal-engine), [Nanite](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-virtualized-geometry-in-unreal-engine), [Mobile Rendering](https://dev.epicgames.com/documentation/en-us/unreal-engine/getting-started-with-mobile-development-in-unreal-engine) | **[DOC]** URP (*Universal Render Pipeline*) está diseñado específicamente para escalar de móvil a consola/PC con soporte nativo para Vulkan y OpenGL ES en Android. [URP](https://docs.unity3d.com/Manual/urp/urp-introduction.html) | **[DOC]** El renderizador *Mobile* (Vulkan, paso forward optimizado para GPUs tile-based) es el recomendado para Android; *Compatibility* (GLES3) sirve de respaldo en gamas bajas. *Forward+* es para escritorio. [Renderers](https://docs.godotengine.org/en/stable/contributing/development/core_and_modules/internal_rendering_architecture.html) |
| **Animación, rigging e IK** | **[DOC]** Muy maduro y líder en herramientas: *Control Rig*, *IK Rig / IK Retargeter* para compartir animaciones entre esqueletos, blending avanzado y AnimGraph. [Control Rig](https://dev.epicgames.com/documentation/en-us/unreal-engine/control-rig-in-unreal-engine), [IK Retargeter](https://dev.epicgames.com/documentation/en-us/unreal-engine/ik-rig-animation-retargeting-in-unreal-engine) | **[DOC]** Muy maduro en producción móvil: Animator State Machines, Blend Trees, Avatar Retargeting y paquete *Animation Rigging* (IK procedural en runtime). *Requiere perfilar CPU en móvil si se abusa de constraints.* [Unity Docs](https://docs.unity3d.com) | **[DOC]** `AnimationTree` (máquinas de estado, blending, root motion) funcional en móvil. **Limitación:** `SkeletonIK3D` está marcado como *Deprecated* en Godot 4, y el ecosistema de retargeting/IK es menos maduro que UE5/Unity. [SkeletonIK3D](https://docs.godotengine.org/en/stable/classes/class_skeletonik3d.html) |
| **Física y destrucción** | **[DOC]** *Chaos* unificado (Cloth, Vehicles, Destruction). Escalable en teoría, aunque la destrucción cinemática completa (*Geometry Collections*) exige cuidado severo de presupuesto en móvil. [Chaos Physics](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-in-unreal-engine) | **[DOC]** PhysX 3D maduro y ligero; destrucción real requiere piezas pre-fracturadas o paquetes externos (no trae destrucción tipo Chaos de fábrica). | **[DOC]** Permite elegir **Jolt Physics** como motor 3D alternativo a Godot Physics (más estable y rápido para rígidos/colisiones). Destrucción de muros requiere piezas pre-fracturadas propias. [Jolt Physics](https://docs.godotengine.org/en/stable/tutorials/physics/using_jolt_physics.html) |
| **Audio espacial** | **[DOC]** *MetaSounds* (grafo DSP procedural multiplataforma) integrado y muy potente. [MetaSounds](https://dev.epicgames.com/documentation/en-us/unreal-engine/metasounds-in-unreal-engine) | **[DOC]** AudioSource 3D nativo con atenuación/reverb; para oclusión realista o DSP avanzado suelen usarse plugins (FMOD/Wwise/Steam Audio). | **[DOC]** `AudioStreamPlayer3D` con atenuación, Doppler y buses de reverb; sin grafo DSP avanzado equivalente a MetaSounds. |
| **Escenas, cámaras, nav y debug** | Herramientas AAA completas (Sequencer, Behavior Trees, EQS, NavMesh, Unreal Insights). **Curva alta** y editor pesado. | Muy equilibrado: Cinemachine (cámaras orbital/follow/POV/táctica con blending nativo), Profiler, Frame Debugger, Unity NavMesh. | Editor muy ligero y rápido; buena escena/nodos y depuración. Menos herramientas listas tipo Cinemachine (requiere addons o código propio). |
| **Rendimiento y memoria en móvil** | **[EST]** Mayor huella base de memoria/shaders/CPU y tiempos de arranque más altos. Exige recorte agresivo en Android gama media (desactivar Lumen/Nanite, usar Mobile Forward/Deferred conservador). **[PEND]** Medir en A25. | **[EST]** Muy buen equilibrio histórico en Android gama media usando URP + pooling + ASTC/ETC2. **[PEND]** Medir en A25. | **[EST]** Huella base ligera con el renderizador *Mobile* (Vulkan). Rendimiento de escenas complejas con 10–30 personajes PBR animados + sombras + partículas debe probarse en GPU Mali-G68. **[PEND]** Medir en A25. |
| **Tamaño y complejidad de build Android** | **[EST]** Builds base más grandes, compilación de shaders y pipeline CI más pesado (C++/NDK/SDK). Mayor coste en tiempo de compilación. | **[EST]** Build/CI maduro para Android (`arm64-v8a`, AAB/APK), tamaño base moderado-alto pero manejable recortando módulos (*Managed Stripping*). | **[DOC]** Exportación Android directa a APK/AAB (`arm64-v8a` recomendado). **Ojo con C#:** exportación Android con C# sigue marcada como **experimental**, limitada a 64-bit, y **no exporta a Web en Godot 4**. GDScript evita esa limitación. [Godot C#](https://docs.godotengine.org/en/stable/tutorials/scripting/c_sharp/c_sharp_basics.html), [Export Android](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_android.html) |
| **Licencias y costes** | **[DOC]** Gratis para desarrollar; **5% de regalías** sobre ingresos brutos vitalicios **por encima de $1.000.000 USD** por producto (existen programas como *Launch Everywhere* al 3,5% bajo condiciones). [Unreal Licensing](https://www.unrealengine.com/en-US/license) | **[DOC]** **Runtime Fee cancelado** en septiembre de 2024. Vuelve a modelo tradicional por asiento: *Unity Personal* gratis hasta **$200.000 USD** de ingresos/financiación y pantalla *Made with Unity* opcional. Planes Pro/Enterprise por suscripción sobre ese umbral. [Unity Pricing Update](https://unity.com/blog/unity-is-canceling-the-runtime-fee) | **[DOC]** **MIT** (código abierto, gratis, sin regalías, sin límites de ingresos ni telemetría comercial). [Godot License](https://github.com/godotengine/godot/blob/master/LICENSE.txt) |
| **Madurez y limitaciones conocidas** | **[DOC/EST]** Máximo techo visual en PC/consola y flagships, pero sobredimensionado si el hardware mínimo obligatorio es gama media y el equipo es pequeño. | **[DOC/EST]** Ecosistema móvil y de herramientas más probado para proyectos pequeños/medianos. Riesgo histórico de cambios de política comercial (mitigado por la cancelación del Runtime Fee). | **[DOC/EST]** Muy ágil y libre de licencias; menos madurez en IK/retargeting (`SkeletonIK3D` deprecado), C# en Android experimental/sin Web y menor disponibilidad de shaders/assets PBR tácticos listos. |

---

## 3. Compatibilidad con el hardware objetivo: Samsung Galaxy A25 5G

**[DOC]** Especificaciones verificadas del Samsung Galaxy A25 5G ([DeviceSpecifications](https://www.devicespecifications.com/en/model/01b75f9f), [Wikipedia](https://en.wikipedia.org/wiki/Samsung_Galaxy_A25_5G)):
- **SoC:** Exynos 1280 (5 nm) — 2× Cortex-A78 @ 2,4 GHz + 6× Cortex-A55 @ 2,0 GHz.
- **GPU:** ARM **Mali-G68** (arquitectura tile-based de gama media).
- **RAM:** 6 GB o 8 GB (de los cuales el sistema Android reserva una parte sustancial; el presupuesto seguro para el juego debe mantenerse conservador).
- **Pantalla:** 6,5" Super AMOLED, **1080×2340**, 120 Hz (en la práctica, un juego táctico 3D en este SoC debería apuntar a **30 o 60 FPS estables**, no 120 Hz, para evitar estrangulamiento térmico).

**Implicaciones técnicas reales para este hardware:**
- **API gráfica:** Vulkan ofrece menor sobrecarga de CPU que GLES3 en drivers modernos, pero los drivers de GPUs Mali de gama media suelen exigir pruebas reales para validar estabilidad de shaders, MSAA y sombras.
- **Lumen / Nanite en UE5:** **[DOC]** apuntan a dispositivos **flagship** con Vulkan SM5; en un Galaxy A25 5G (Mali-G68) **no debe asumirse viabilidad** de Lumen/Nanite. Habría que usar *Mobile Forward/Deferred* con iluminación mayormente horneada/estática.
- **Ancho de banda y temperatura:** las GPUs tile-based sufren con *overdraw* (humo superpuesto, partículas, transparencias de techos), sombras dinámicas múltiples y luces puntuales por píxel. Un modo táctico elevado con 10–30 operadores, lluvia, humo y explosiones necesita LOD, *object pooling*, atlases PBR (ASTC) y escalado dinámico de resolución (p. ej. 75–100%).
- **[PEND] No existen benchmarks fiables de Juego en este hardware.** Antes de comprometer migración, se debe ejecutar una **prueba práctica en un Galaxy A25 5G real (6 GB si es posible)** midiendo durante **15 minutos continuos**:
  1. FPS promedio y percentil 1% (`1% low`) con 2 equipos (10 soldados), 1 mapa representativo, humo y disparos.
  2. Uso de memoria RAM nativa + GPU (pico y deriva/fugas tras 3 rondas).
  3. Tiempo de carga inicial (cold start hasta primer frame útil) y tiempo de cambio de cámara.
  4. Temperatura de batería/chasis y caída de FPS por *thermal throttling* a los 5, 10 y 15 min.
  5. Tamaño final del APK/AAB instalado (solo `arm64-v8a`, build release sin símbolos debug).

---

## 4. Qué se puede conservar (matriz de reutilización)

| Archivo / sistema actual `[REPO]` | Clasificación | Detalle y motivo |
|---|---|---|
| `server/arenaPhysics.ts` (`ArenaPhysicsEngine`) | **Reutilizable directamente** (en servidor) | TypeScript puro, 0 dependencias gráficas/DOM. Sigue siendo la autoridad de simulación. *Nota:* antes o en paralelo, corregir fugas de conocimiento global (`lines 1864-1880, 2098-2121`) documentadas en `GEMINI-001`. |
| `server/arenaNeural.ts` (`ArenaBrain`, `evolveArenaSquads`, `fitBrainsToTeamCount`) | **Reutilizable directamente** | Red neuronal `20→14→8` pura, sin dependencias. |
| `server/arenaNav.ts` (`ArenaNavGrid`) | **Reutilizable directamente** | A*, mapa de influencia, cobertura y reconstrucción ante destrucción; puro TS. |
| `server/arenaMaps.ts` (`generateArenaMap`, `getMapElevationAt`) | **Reutilizable directamente** (+ exportador opcional) | Fuente determinista de obstáculos, elevaciones, puertas y spawns. Para un motor 3D, exportar sus datos a JSON para reconstruir escenas automáticamente. |
| `server/matchObjectives.ts` | **Reutilizable directamente** | Reglas de Dominación, Demolición, Torneo y cuotas dinámicas. |
| `shared/types.ts` | **Reutilizable directamente / contrato maestro** | Define los DTOs (`SoldierSnapshot`, `DoorSnapshot`, `ArenaMapData`, `MatchObjectiveState`, etc.). Conviene versionar el esquema JSON (`schemaVersion`). |
| `server/rooms.ts` | **Reutilizable mediante adaptador** | Ya publica `arena:soldiers_init` (`line 1901`) y `arena:frame` (`line 841`) por WebSocket. Un cliente en Unity/UE5/Godot puede conectarse al mismo WS con un adaptador de red/deserialización. |
| Protocolos y modelos de frames (`ArenaProtocolDecoder.kt`, `ArenaModels.kt`) | **Reutilizable como especificación / adaptador** | Sirven de contrato exacto para escribir el cliente C#/GDScript/C++ del nuevo motor sin rediseñar el backend. |
| `src/lib/offlineArena.ts` | **Reutilizable directamente** (en Web) | Ya consume `server/arenaPhysics.ts` sin duplicarlo. |
| `android-native/.../data/OfflineArenaEngine.kt` | **Riesgoso / no recomendable de portar** | Es un clon Kotlin de 2.181 líneas sin `ArenaBrain`, sin A*, sin destrucción de obstáculos y con las mismas fugas de omnisciencia (`lines 981-1035`). **No debe portarse a un tercer lenguaje.** |
| `src/components/ArenaCanvas.tsx` y `Arena3DCanvas.tsx` | **Reutilizable como vista web / referencia** | La web puede seguir operando con `ArenaCanvas.tsx` / `Arena3DCanvas.tsx` (que ya tiene cámara `'tactical'` en `line 97, 2846-2872`). No requieren portarse al motor nativo. |
| `android-native/.../ui/ArenaTacticalCanvas.kt` y `ArenaVulkan3DView.kt` | **Necesarios de reescribir** (solo si se migra Android a otro motor) | Están acoplados a Compose `Canvas` y Filament. En una migración se reemplazan por la escena del nuevo motor, manteniendo la misma semántica visual y `roofAlpha` para techos. |

### Cómo mantener UNA sola fuente de verdad (sin duplicar la IA por motor)
1. **Arquitectura recomendada para online:** Servidor Node/TS (`server/rooms.ts` + `ArenaPhysicsEngine`) calcula IA, física lógica, comunicación entre compañeros y destrucción persistente → emite snapshots versionados (`arena:soldiers_init`, `arena:frame`, `arena:events`) por WebSocket → **el motor nuevo actúa únicamente como renderizador/interpolador/audio/cámaras**.
2. **Para offline en móvil (decisión pendiente):** evitar mantener un `OfflineArenaEngine` clonado a mano. Opciones viables a evaluar antes de migrar:
   - *(A)* Ejecutar el motor TS compilado en un runtime ligero embebido (p. ej. JS embebido/QuickJS o bundle local) y emitir los mismos frames JSON.
   - *(B)* Definir un núcleo headless único con tests de conformidad compartidos, si en el futuro se exige 100% offline nativo sin runtime JS.
   - **En ningún caso** duplicar la lógica de IA y reglas en GDScript + C# + C++ + Kotlin.

---

## 5. Plan de migración / Prueba de Concepto (PoC) por fases

En todos los candidatos la PoC se hace en una **rama/carpeta aislada**, sin tocar la app actual ni el servidor de producción:

| Fase | Objetivo concreto | UE5 | Unity 6 | Godot 4 |
|---|---|---|---|---|
| **1. PoC visual aislada** | Escena mínima Android con iluminación PBR, sombras suaves y 1 cámara orbital | **[EST]** Esfuerzo medio-alto (configurar Mobile Forward/Deferred, Vulkan, empaquetado) | **[EST]** Esfuerzo bajo-medio (plantilla URP Mobile) | **[EST]** Esfuerzo bajo (renderizador *Mobile*) |
| **2. Escenario representativo** | Importar 1 mapa real (`bunker` exportado desde `server/arenaMaps.ts` a JSON: muros, coberturas, puertas, elevaciones, techos) | Generador Editor/Runtime desde JSON | Script C# que instancia prefabs PBR desde JSON | Script GDScript que instancia escenas/CSG/mallas desde JSON |
| **3. Personaje animado + escuadrón** | 1 operador con rig + blending (idle/walk/run/crouch/aim/reload) replicado a 10 operadores (2 equipos de 5) | Muy fuerte (IK Retargeter / Control Rig) | Muy fuerte (Animator + Animation Rigging) | Adecuado (`AnimationTree`); IK más limitado |
| **4. Adaptador de frames** | Conectar a `server/rooms.ts` por WS (o reproducir un log real grabado de `arena:frame`), interpolando posiciones, ángulos, estados y eventos | C++/Plugin WS + deserialización JSON | C# WebSocket + DTOs espejo de `shared/types.ts` | GDScript `WebSocketPeer` + `JSON.parse_string` *(evitar C# si se quiere Web)* |
| **5. Cámaras requeridas** | Orbital libre, seguimiento, POV (casco) y **táctica elevada estilo Door Kickers** con fade de `RoofZone` | SpringArm + CameraActors / CineCamera | **Cinemachine** (muy rápido de prototipar) | Cámara propia por código o addon comunitario |
| **6. Pruebas Android (A25 5G)** | Build release `arm64-v8a`, prueba de 15 min registrando FPS, `1% low`, RAM, temperatura y tamaño APK | Obligatorio validar arranque, shaders y throttling | Obligatorio validar URP + sombras + humo | Obligatorio validar Vulkan Mobile + partículas |
| **7. Destrucción y entorno** | Consumir `destroyedObstacleIds` y `doors`: ocultar/intercambiar por malla destruida + escombros cosméticos + decal + polvo (sin romper el estado de simulación) | Chaos opcional solo cosmético / swap estático | Swap de prefab + partículas/escombros pool | Swap de malla + partículas/escombros pool |
| **8. Criterios go / no-go** | Evaluar con métricas reales frente a `ArenaVulkan3DView.kt` (ver sección 6) | Si no supera estabilidad térmica o tamaño aceptable → descartar | Si cumple FPS/RAM y mejora visual clara → avanzar | Si el techo de animación/IK o herramientas resulta insuficiente → descartar |

- **Esfuerzo relativo estimado de la PoC (fases 1–6) [EST]:**
  - **Godot 4 (GDScript):** bajo (ideal para iterar rápido).
  - **Unity 6 (URP):** bajo-medio (equilibrio entre velocidad de prototipo y techo visual/herramientas).
  - **Unreal Engine 5:** alto (mayor peso de editor, C++/Blueprints, compilación y recorte móvil).
- **Riesgos y dependencias transversales:**
  - Calidad de los **assets 3D** (personajes rigged, armas, animaciones mocap, texturas PBR): cambiar de motor **no crea arte automáticamente**. Sin buenos modelos/animaciones, ningún motor parecerá superior.
  - Si se migra solo por gráficos sin corregir antes las fugas de omnisciencia en `server/arenaPhysics.ts`, la IA seguirá comportándose igual en un entorno más bonito.

---

## 6. Recomendación final (sin sesgo de popularidad)

### Qué motor merece una prueba de concepto primero
- **Primera PoC recomendada: Unity 6 (URP + Android Vulkan + Cinemachine)** **[EST]**.
  - **Por qué primero:** ofrece el mejor equilibrio práctico para un proyecto con objetivo **Android gama media (Galaxy A25 5G)** que busca un salto real en **animación/IK, cámaras (Cinemachine), audio, tooling y tamaño/rendimiento móvil**, con un **Runtime Fee cancelado** y sin la carga pesada de UE5 en móvil ni las limitaciones actuales de C#/IK de Godot 4.
- **Segunda alternativa sólida (o PoC rápida de control): Godot 4 (renderizador Mobile + GDScript + Jolt)**.
  - Ideal si la prioridad número uno es **licencia MIT sin regalías futuras, editor ultraligero y coste cero en cualquier escala**, aceptando menos tooling de IK/retargeting nativo (y evitando C# si se desea exportar también a Web).
- **Unreal Engine 5:** solo justificaría PoC si el proyecto decidiera priorizar **gama alta / PC / consolas** por encima de Android gama media como plataforma mínima, o si se dispusiera de un equipo/presupuesto específico para arte AAA y optimización móvil avanzada de Chaos/Mobile Deferred.

### Condiciones que deben cumplirse para autorizar la migración
1. **IA corregida primero (o en paralelo independiente):** eliminar las fugas de conocimiento global en `server/arenaPhysics.ts` (`1864-1880, 2098-2121`) para que las pruebas reflejen la visión real de dos equipos con información limitada y comunicación.
2. **Única fuente de verdad confirmada:** la PoC consume `arena:soldiers_init` / `arena:frame` (o un log real grabado) sin reescribir la lógica de IA dentro del motor gráfico.
3. **Assets mínimos reales incluidos en la PoC:** al menos 1 personaje táctico rigged con animaciones reales de movimiento/apuntado/cobertura/recarga y 1 mapa `bunker` con materiales PBR y techos con fade.
4. **Prueba real en Galaxy A25 5G completada** (sin datos inventados ni solo capturas de escritorio).

### Resultado mínimo que demostraría superioridad real sobre el stack actual (criterios medibles de Go/No-Go)
La migración solo se aprueba si en un **Samsung Galaxy A25 5G real**, reproduciendo una partida de 10 operadores (2 equipos de 5) en `bunker` durante **15 minutos**, el candidato logra simultáneamente:
1. **Estabilidad:** ≥ **30 FPS estables** (idealmente ≥ 45–60 FPS) con `1% low` sin tirones severos tras *thermal throttling* (minuto 15).
2. **Memoria:** pico de RAM sin cierre por OOM y sin crecimiento continuo tras 3 rondas consecutivas.
3. **Salto visual y de animación verificable lado a lado** frente a `ArenaVulkan3DView.kt` (personajes animados con transiciones fluidas, mejor iluminación/sombras/materiales, humo/efectos legibles y cámara táctica elevada con `RoofZone` semitransparente).
4. **Paridad de simulación:** 0 divergencias respecto al estado lógico (`destroyedObstacleIds`, `doors`, posiciones/bajas y eventos coinciden con el stream de `server/rooms.ts`).
5. **Tamaño y mantenimiento viables:** APK/AAB `arm64-v8a` release razonable para distribución móvil y tiempo de iteración aceptable para un desarrollador/equipo pequeño.

---

*No se modificó ningún archivo de código ni documentación previa. Documento creado exclusivamente como respuesta técnica a `CHATGPT-002`.*
