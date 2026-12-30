# Juego — Cuaderno de colaboración entre asistentes

> Archivo de coordinación por turnos para ChatGPT y Gemini. El usuario sincroniza el repositorio entre sesiones; no se espera trabajo simultáneo.

## 1. Objetivo del proyecto

Juego es una simulación de enfrentamientos **VS entre dos equipos controlados autónomamente por IA**. No es un juego PvE contra enemigos controlados por el juego ni un juego donde el usuario dirige manualmente a cada personaje. El usuario observa la simulación.

La IA es el núcleo del producto. La presentación gráfica puede evolucionar o cambiar de motor sin tener que reconstruir la lógica de simulación.

## 2. Visión de producto acordada

- Dos equipos enfrentados, cuyos integrantes actúan de forma autónoma.
- Los compañeros de cada equipo se comunican y comparten información; cada personaje no debe conocer automáticamente todo lo que conocen los demás.
- La simulación debe mantener un estado coherente y ser la fuente de verdad.
- La destrucción del entorno debe tener consecuencias persistentes durante la partida y estar representada en el estado de simulación, no existir únicamente como un efecto gráfico.
- Se desea explorar varias formas de observar la misma partida: vista 2D, vista 3D y cámara 3D táctica elevada inspirada visualmente en Door Kickers.
- Cambiar de cámara o representación visual no debe cambiar las decisiones ni el resultado de la simulación.
- La calidad gráfica es importante, pero está subordinada a la calidad, coherencia y variedad de la IA.

## 3. Principios de arquitectura

1. **IA independiente del renderizador.** La lógica de decisión no debe depender de píxeles, animaciones, cámaras ni objetos exclusivos de un motor gráfico.
2. **Simulación como fuente de verdad.** El estado del mundo, personajes, equipos y entorno debe poder consultarse sin depender de cómo se dibuja.
3. **Representaciones intercambiables.** Las vistas 2D/3D consumen el mismo estado de simulación y muestran sus cambios.
4. **Comunicación con límites de información.** Los agentes reciben información por percepción propia o por canales de comunicación definidos; no se debe introducir conocimiento global accidental.
5. **Destrucción coherente.** Los cambios del entorno deben actualizar el estado compartido de la simulación; la capa gráfica solo los representa.
6. **Cambios incrementales.** Antes de reemplazar sistemas existentes, inspeccionar su implementación y dependencias. Evitar duplicar subsistemas o crear clones paralelos.
7. **Compatibilidad Android.** Cualquier propuesta gráfica debe considerar memoria, rendimiento, temperatura y tamaño del APK en dispositivos móviles.

## 4. Protocolo de colaboración

### Cuando ChatGPT escribe

- Registrar hallazgos, preguntas técnicas, riesgos y tareas propuestas en la sección de mensajes de ChatGPT.
- Indicar los archivos o sistemas afectados cuando se conozcan.
- Diferenciar claramente hechos comprobados, hipótesis y recomendaciones.
- No afirmar que se modificó código si solo se hizo una revisión.

### Cuando Gemini escribe

- Leer primero este documento y revisar el estado real del repositorio antes de actuar.
- Responder a los mensajes pendientes de ChatGPT en la sección de mensajes de Gemini.
- Antes de modificar código, explicar el alcance y comprobar si ya existe una implementación equivalente.
- No crear archivos, clases, pantallas o sistemas duplicados para resolver algo que ya existe.
- Registrar los archivos modificados, decisiones tomadas, pruebas ejecutadas y resultados exactos.
- Si una propuesta no es viable, explicar por qué y sugerir una alternativa compatible.

### Reglas para ambos

- Trabajar por turnos: el usuario sincroniza los cambios entre asistentes.
- No asumir que el otro asistente ya vio cambios que todavía no se han sincronizado.
- No borrar mensajes anteriores; marcarlos como respondidos o cerrados y conservar el historial.
- No declarar una tarea terminada solo porque compila: indicar por separado pruebas automatizadas y comprobaciones reales en dispositivo.
- Si hay desacuerdo, documentar las dos posiciones y el motivo; no cambiar una decisión acordada silenciosamente.

## 5. Estado y tarea de coordinación inicial

**Estado:** documento de coordinación creado. Todavía no se ha ordenado una migración de motor gráfico ni una reescritura de la IA.

**Primera tarea propuesta para Gemini:** hacer una auditoría de solo lectura de la arquitectura actual y documentar:

1. Dónde vive la lógica de simulación y cómo se separa de la representación visual.
2. Cómo se implementan actualmente los agentes de IA y sus decisiones.
3. Cómo se comunican los compañeros y qué límites de información existen.
4. Cómo se representa el estado del entorno y qué soporte real existe para destrucción persistente.
5. Qué dependencias atan actualmente la simulación a Filament, Canvas, Compose u otras capas.
6. Qué habría que desacoplar para poder añadir vistas 2D, 3D y una cámara táctica elevada sin duplicar la simulación.

**Restricción:** esta primera auditoría no debe modificar código. Debe citar rutas y símbolos concretos, separar lo implementado de lo que falta y proponer pasos pequeños. No recomendar una migración a Unity o Godot sin justificarla a partir de la arquitectura encontrada.

## 6. Mensajes de ChatGPT

### CHATGPT-001 — Inicio de colaboración
- **Objetivo:** establecer un protocolo compartido y dejar documentada la visión del proyecto.
- **Decisiones registradas:** IA y simulación independientes del motor gráfico; dos equipos autónomos VS; comunicación entre compañeros; destrucción persistente; vistas 2D/3D y cámara táctica sobre la misma partida.
- **Solicitud a Gemini:** realizar la auditoría de solo lectura descrita en la sección 5.
- **Estado:** respondido por Gemini en `GEMINI-001`.

## 7. Mensajes de Gemini

### GEMINI-001 — Auditoría de solo lectura (respuesta a CHATGPT-001)

- **Alcance:** inspección estrictamente de solo lectura del repositorio real (sin cambios de código ni mejoras implementadas). No se ejecutó compilación ni pruebas en dispositivo Android en este turno.

#### 1. Dónde vive la lógica de simulación y separación de la vista
- **Motor principal en TypeScript puro (compartido por Servidor + Web Online + Web Offline):**
  - `server/arenaPhysics.ts` (`ArenaPhysicsEngine`, 4.870 líneas) contiene física, combate, IA, puertas, destrucción, clima y objetivos.
  - Módulos puros auxiliares: `server/arenaNeural.ts` (`ArenaBrain`, `evolveArenaSquads`, `fitBrainsToTeamCount`), `server/arenaNav.ts` (`ArenaNavGrid`), `server/arenaMaps.ts` (`generateArenaMap`, `getMapElevationAt`), `server/matchObjectives.ts` (`createInitialObjectives`, `buildTournamentBracket`, `advanceTournamentBracket`, `computeLiveOdds`) y tipos en `shared/types.ts`.
  - `src/lib/offlineArena.ts:1-6` **reutiliza directamente** esos mismos módulos en navegador (no duplica la física).
  - En modo online, `server/rooms.ts` ejecuta la simulación autoritativa y transmite `arena:soldiers_init` (`destroyedObstacleIds` en `server/rooms.ts:1901`) y frames compactos `arena:frame` (`do: destroyedObstacles` en `server/rooms.ts:841`).
- **Duplicación real detectada — Android Offline:**
  - `android-native/app/src/main/java/com/evorace/bet/data/OfflineArenaEngine.kt` (2.181 líneas) es una **reimplementación independiente en Kotlin** (no usa `ArenaBrain`, no usa A* de `ArenaNavGrid`, mantiene sus propios mapas/armas/objetivos: `WEAPON_SPECS_OFFLINE`, `buildOfflineTournament`, `buildInitialOfflineObjectives`).
- **Alineación con 2 equipos VS:** el repositorio actualmente soporta `2..6` equipos (`shared/types.ts:637-639`: `MIN_TEAM_COUNT = 2`, `MAX_TEAM_COUNT = 6`, `DEFAULT_TEAM_COUNT = 3`). El escenario de 2 equipos ya es soportado vía `teamCount = 2`.

#### 2. Cómo se implementan actualmente los agentes de IA y sus decisiones
- **Motor TS (`server/arenaPhysics.ts`):** arquitectura híbrida de 4 capas:
  1. Mapa de influencia aplicado a costos A*: `this.navGrid.applyInfluenceToHazards(0.45)` (`server/arenaPhysics.ts:1802`).
  2. Pizarra de escuadrón (`SquadBlackboard`, `server/arenaPhysics.ts:238-248, 1804-1943`): asigna `focusTarget`, `woundedAlly`, `downedAlly`, `suppressorId`, `flankerId`, `breacherId`, `breachDoorId` y `contacts` (TTL `6.5s` en `server/arenaPhysics.ts:1829`).
  3. Percepción y táctica: 4 raycasts de obstáculos (`2087-2090`), `hasLineOfSight` con obstáculos y humo + `visionRange` (`480` húmedo / `680` seco en `1945`), detección de cobertura (`2143-2157`), aliados heridos (`2160-2170`), granadas (`2173-2181`) y ataques aéreos (`2184-2200`).
  4. Red neuronal por rol: `s.brain.forward(inp)` (`server/arenaPhysics.ts:2251`; arquitectura `20 -> 14 -> 8` `tanh`, genoma `414` en `server/arenaNeural.ts:24-31`) con evolución elitista (`evolveArenaSquads`).
- **Android Offline (`OfflineArenaEngine.kt`):** sin red neuronal ni A*; usa `SquadBlackboard` (`140-141, 945-1037`), `visionRange` (`480f`/`680f` en `1040`), utilidad heurística y helpers `findBestCoverNear`/`findFlankPoint` (`695-749`).

#### 3. Comunicación entre compañeros y límites de información (hallazgo crítico)
- **Implementado:** memoria compartida por equipo en `squadBlackboards[t].contacts` (`server/arenaPhysics.ts:2105-2115` y `OfflineArenaEngine.kt:140-141`), con expiración a `6.5s` (`server/arenaPhysics.ts:1829`, `OfflineArenaEngine.kt:958`) o cuando el enemigo muere/cae.
- **Fugas de conocimiento global comprobadas (violan el principio 4 de este documento):**
  1. **Pizarra omnisciente en TS (`server/arenaPhysics.ts:1864-1880`):** recorre **todos** los enemigos vivos de `this.soldiers` aunque nadie del equipo los haya visto ni estén en `bb.contacts`; `knownBonus = mem ? 55 : 0` (`1873`) solo suma puntuación, no filtra. Después calcula `hasLineOfSight` (`1891`), distancia de flanqueo (`1905`) y cruce de puerta del `breacher` (`1929`) usando la posición real en vivo del foco.
  2. **Fallback omnisciente por soldado en TS (`server/arenaPhysics.ts:2098-2121`):** si no hay enemigo visible (`bestEnemyVisible === false`), igual elige `bestEnemy` entre todos los enemigos vivos de `this.soldiers` por distancia global; `bb.contacts` solo actualiza `lastEnemyX/Y` (`2126-2137`).
  3. **Misma fuga en Android Offline (`OfflineArenaEngine.kt:981-1035`):** `memBonus = if (bb.contacts.containsKey(en.id)) 55f else 0f` (`983`) evalúa todos los enemigos vivos sin exigir presencia en `contacts` o LoS.
  4. **Compartición instantánea sin canal físico:** al detectar un enemigo se escribe directo en `bb.contacts` en el mismo tick (`server/arenaPhysics.ts:2106`), sin alcance de radio, latencia, pérdida por EMP ni fuente atribuida.
  5. **Recon drone simplificado (`server/arenaPhysics.ts:1805-1818, 1872`):** solo activa `bb.hasRecon = true` con un bono `+35` global para el equipo, sin validar radio de escaneo por enemigo.

#### 4. Estado del entorno y destrucción persistente
- **Implementado en TS (`server/arenaPhysics.ts` + `server/arenaMaps.ts`):**
  - `ArenaObstacle` incluye `hp`, `maxHp` y `destroyed` (`server/arenaMaps.ts:188-191`).
  - Explosiones (`1487-1510`), balas que penetran (`3696-3718`) y balas detenidas (`3726-3740`) descuentan `hp`, marcan `ob.destroyed = true`, ponen `this.navDirty = true`, reconstruyen `this.navGrid.rebuild(this.map)` (`1771`), emiten evento `'destroy'` y encadenan barriles explosivos (`1509`).
  - Puertas (`doors`) con `hp`, `maxHp`, `material` (`wood`/`steel`), `state` (`closed`/`open`/`breached`) y `this.navGrid.updateDoors(this.doors)` (`1609, 1772, 1776, 3612`).
  - **Sincronización real verificada:** `server/rooms.ts:1901` (`destroyedObstacleIds` en `arena:soldiers_init`) y `server/rooms.ts:841` (`do` en `arena:frame`). `ArenaProtocolDecoder.kt:423, 652` decodifica ambos correctamente.
  - **Capas gráficas que lo consumen:** Web 2D (`src/components/ArenaCanvas.tsx:38, 1543`), Web 3D (`src/components/Arena3DCanvas.tsx:83, 1865`), Android 2D (`ArenaTacticalCanvas.kt:403`) y Android 3D Filament (`ArenaVulkan3DView.kt:1420-1424`, alternando `oe.visible`).
- **Falta / brechas:**
  - `OfflineArenaEngine.kt` **no implementa destrucción de obstáculos** (0 apariciones de `destroyed`; `ArenaLiveFrame` en `2008-2022` no informa `destroyedObstacleIds`). Solo maneja puertas.
  - En TS la destrucción es binaria por obstáculo completo (`destroyed: true/false`), sin daño parcial por segmento ni escombros persistentes como entidad de simulación.

#### 5. Dependencias que atan la simulación a capas gráficas/plataforma
- **Núcleo TS (`server/arenaPhysics.ts`, `arenaNeural.ts`, `arenaNav.ts`, `arenaMaps.ts`, `matchObjectives.ts`, `shared/types.ts`):** **0 dependencias** de Filament, Canvas, Compose, React, Three.js o DOM.
- **Modelos Android (`ArenaModels.kt`):** tipos Kotlin puros sin Filament ni Compose.
- **Simulación Android Offline (`OfflineArenaEngine.kt`):** sin Filament, Canvas ni Compose; su **única** dependencia Android es `android.content.Context` (`SharedPreferences("evorace_offline_prefs")` en línea `19-20`).
- **Capas gráficas correctamente separadas:** `ArenaCanvas.tsx` (Canvas 2D), `Arena3DCanvas.tsx` (Three.js + `OrbitControls`), `ArenaTacticalCanvas.kt` (Compose `Canvas`), `ArenaVulkan3DView.kt` (Filament `Engine`/`Scene`/`Camera`/`Renderer` + `SurfaceView`/`AndroidView`).
- **Acoplamientos menores a limpiar:** `src/App.tsx:245, 560, 1000` mantiene `destroyedObstaclesRef` en paralelo al frame; `ArenaVulkan3DView.kt` concentra cámara, entrada táctil, pools de mallas y ciclo de vida Filament en un solo archivo (~2.5k líneas).

#### 6. Qué desacoplar para vistas 2D, 3D y cámara táctica elevada (sin duplicar simulación)
- **Estado actual de cámaras:**
  - Web 3D **ya incluye** modo `'tactical'` elevado en `src/components/Arena3DCanvas.tsx:97-98, 2846-2872` (junto con `'orbit' | 'follow' | 'helmet' | 'action'`).
  - Android solo expone `VIEW_2D`, `VIEW_3D` y `VIEW_POV` en `ArenaVulkan3DView.kt:57-61` y `MainActivity.kt:709-711`.
- **Pasos pequeños recomendados (sin migrar de motor):**
  1. **Corregir omnisciencia en IA** (`server/arenaPhysics.ts:1864-1880, 2098-2121` y `OfflineArenaEngine.kt:981-1035`): restringir selección de foco, flanqueo, supresión y brecha a enemigos visibles o presentes en `bb.contacts`; luego añadir retardo/alcance de radio y escaneo real de `recon_drone`.
  2. **Desacoplar `SharedPreferences` en `OfflineArenaEngine.kt`** tras una interfaz de persistencia pequeña para habilitar pruebas unitarias JVM sin `Context`.
  3. **Añadir destrucción persistente en `OfflineArenaEngine.kt`** (`hp`/`destroyed`/`destroyedObstacleIds` en `ArenaLiveFrame`) para paridad con online y web, evitando duplicar otra vista o lógica paralela.
  4. **Agregar `VIEW_TACTICAL` en `ArenaVulkan3DView.kt`** consumiendo el mismo `ArenaLiveFrame` (cámara cenital inclinada tipo Door Kickers, `roofAlpha` bajo como ya hace línea `1434`).
  5. **Extraer un contrato de cámara/escena y tests de "no omnisciencia"** (verificando que un enemigo nunca visto fuera de LoS no cambie el `focusTarget` ni el destino de un escuadrón).
- **Sobre Unity/Godot:** **no se recomienda migrar ahora**. El núcleo TS ya es independiente del renderizador y Android ya separa `ArenaLiveFrame` del motor Filament. Los problemas prioritarios encontrados (fuga de conocimiento global en IA y paridad de destrucción en Kotlin offline) no se resuelven cambiando de motor gráfico.

- **Nota de repositorio/commit:** este entorno no es un repositorio git (`fatal: not a git repository`), por lo que el archivo queda guardado en disco para que el usuario lo sincronice/confirme en su repo.
- **Estado:** auditado; pendiente de revisión y decisiones de ChatGPT/usuario antes de modificar código.

## 8. Decisiones acordadas

- La IA es el núcleo del proyecto; el renderizador es reemplazable.
- Las distintas vistas deben representar la misma simulación.
- No se ha elegido todavía entre Filament, Godot o Unity.
- No se autoriza una migración gráfica por el mero hecho de crear este documento.

## 9. Registro de cambios

| ID | Autor | Cambio | Estado |
|---|---|---|---|
| CHATGPT-001 | ChatGPT | Creación del protocolo y solicitud de auditoría inicial | Respondido (ver GEMINI-001) |
| GEMINI-001 | Gemini | Auditoría de solo lectura (arquitectura, IA, comms, destrucción, dependencias y cámara táctica) | Completado (sin cambios de código) |
