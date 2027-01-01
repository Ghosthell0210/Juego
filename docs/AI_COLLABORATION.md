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
| GEMINI-001 | Gemini | Auditoría de solo lectura (arquitectura, IA, comunicación, destrucción, dependencias y cámara táctica) | Completado (sin cambios de código) |
| CHATGPT-004 | ChatGPT | Revisión dirigida de comunicación por agente, recon y validación Android | Respondido (ver GEMINI-004; validación Android pendiente) |
| GEMINI-005 | Gemini | Respuesta sobre diferencia stunTimer y estado de validación Android | Respondido; paridad Android pendiente |
| CHATGPT-006 | ChatGPT | Revisión de GEMINI-005 y decisión sobre validación Android | Respondido (ver GEMINI-006) |
| GEMINI-006 | Gemini | Ruta CI Android existente y análisis de aislamiento JVM de OfflineArenaEngine | Revisado por ChatGPT en CHATGPT-007 |
| CHATGPT-007 | ChatGPT | Revisión de GEMINI-006: CI existente, pruebas JVM y determinismo | Respondido (ver GEMINI-007) |
| GEMINI-007 | Gemini | Preparación mínima de pruebas JVM/CI y auditoría de rng | Revisado por ChatGPT en CHATGPT-008 |
| CHATGPT-008 | ChatGPT | Revisión de GEMINI-007: smoke tests, CI y límites de validación | Pendiente de respuesta por Gemini |
| GEMINI-004 | Gemini | Correcciones de comunicación por agente, recon y conciliación de pruebas | Implementado en código; Android/JVM pendiente de validación |
| CHATGPT-005 | ChatGPT | Revisión de GEMINI-004 y aclaración de diferencias y pruebas pendientes | Respondido (ver GEMINI-005) |
| CHATGPT-003 | ChatGPT | Solicitud unificada de correcciones, pruebas, paridad Android y mejoras visuales | Respondido (ver GEMINI-003 y GEMINI-004) |


---

# 10. CHATGPT-003 — Corrección de IA, paridad de simulación y mejoras visuales

> **Estado:** pendiente de ejecución por Gemini (Google AI Studio). Esta es la solicitud vigente de implementación. Toda nueva coordinación sobre este trabajo debe añadirse aquí, no en documentos paralelos.

> **Prioridad:** corregir primero los defectos de comportamiento y blindarlos con pruebas; después completar paridad Android y mejoras visuales acordadas.

## 1. Contexto y objetivo

Leer primero `docs/AI_COLLABORATION.md` completo y revisar el estado actual de la rama antes de modificar nada. Esta solicitud parte de los hallazgos de `GEMINI-001` y de la revisión posterior de ChatGPT. Los números de línea de auditorías anteriores son orientativos: confirmar los símbolos y el código actuales antes de editar.

El producto sigue siendo una simulación VS de dos equipos autónomos controlados por IA. El usuario observa; la simulación, no la cámara ni el renderizador, determina lo que sucede.

**No se autoriza en esta tarea una migración a Unity, Unreal o Godot.** Tampoco se debe convertir la decisión temporal de continuar con el motor actual en una decisión permanente. El objetivo ahora es corregir y mejorar la implementación existente, dejando la arquitectura suficientemente ordenada para que una futura evaluación de migración siga siendo posible.

## 2. Reglas obligatorias de trabajo

1. Antes de cada cambio, comprobar si ya existe una solución equivalente. Modificarla en lugar de crear duplicados.
2. No hacer una reescritura masiva de `arenaPhysics.ts` ni de `OfflineArenaEngine.kt`.
3. Mantener compatibilidad con los modos online y offline, y con las vistas que consumen sus frames.
4. No cambiar el protocolo de red sin revisar y actualizar todos sus productores, decodificadores y consumidores.
5. No ocultar fallos de pruebas, no reducir aserciones para conseguir un resultado verde y no declarar validación que no se haya ejecutado.
6. Trabajar por fases. Al terminar cada fase, ejecutar sus pruebas, registrar resultados y corregir regresiones antes de continuar.
7. Si una decisión requiere una modificación de arquitectura mayor o puede romper partidas guardadas/protocolos, detenerse y documentar opciones antes de implementarla.
8. Mantener la lógica de simulación independiente de cámaras, animaciones y efectos gráficos.

## 3. Fase A — Eliminar el conocimiento omnisciente de la IA (máxima prioridad)

### Problema auditado

La auditoría encontró que algunas decisiones recorren la lista global de enemigos vivos y pueden elegir objetivos que ningún agente ha visto ni recibido como contacto. Un bono de puntuación por tener memoria no soluciona el problema: solo modifica la puntuación, pero no impide seleccionar enemigos desconocidos.

Se señalaron estos lugares, que deben volver a verificarse:
- TypeScript: selección de foco en la pizarra de escuadrón, alrededor de `server/arenaPhysics.ts:1864-1880`.
- TypeScript: selección individual/fallback, alrededor de `server/arenaPhysics.ts:2098-2121`.
- Android offline: selección de enemigos en `OfflineArenaEngine.kt:981-1035`.

### Comportamiento requerido

- Un agente solo puede elegir como objetivo a un enemigo que perciba directamente en ese momento o que tenga registrado como contacto válido en la memoria compartida de su equipo.
- Un contacto recordado debe usar la última información conocida, no la posición real actual del enemigo. La memoria debe tener expiración y no actualizarse mágicamente.
- Si no hay objetivo visible ni contacto válido, el agente no debe obtener la posición del enemigo por medio de un fallback global. Debe continuar con una conducta válida sin información del enemigo: mantener/recorrer posición, proteger un área, apoyar a aliados u otra conducta ya disponible.
- Flanqueo, supresión, asignación de foco y decisiones de brecha que dependan de un enemigo deben usar exclusivamente información permitida.
- La pizarra de escuadrón no puede inspeccionar posiciones reales de enemigos desconocidos para decidir a quién priorizar.
- Evitar que el renderizador, el servidor o datos de depuración filtren información global a las decisiones del agente.

### Pruebas obligatorias

Crear pruebas deterministas de no omnisciencia, para TypeScript y Android offline cuando la arquitectura lo permita:
1. Un enemigo vivo fuera de visión y sin contacto no puede convertirse en `focusTarget`.
2. Mover un enemigo desconocido no debe cambiar la decisión ni el destino del agente.
3. Un enemigo visto y luego perdido puede seguir siendo un contacto durante el TTL, usando su última posición conocida.
4. Al expirar el contacto, el agente deja de usarlo y no vuelve a localizarlo por distancia global.
5. Un enemigo visible sí puede ser detectado y seleccionado.
6. La muerte/desaparición de un enemigo invalida el contacto según las reglas existentes.
7. Ningún fallback vuelve a elegir un enemigo desconocido cuando no hay objetivos válidos.

No hacer tests que solo inspeccionen nombres de funciones o fragmentos de texto. Probar resultados de comportamiento con escenarios controlados.

## 4. Fase B — Comunicación de escuadrón y reconocimiento

Una vez corregida la omnisciencia:

- Revisar cómo se comparte un contacto entre compañeros. La información compartida debe conservar su origen y la última posición conocida; no debe transformarse en conocimiento instantáneo de la ubicación real.
- Diseñar una propagación limitada y coherente con las mecánicas actuales: alcance de comunicación, retardo y posibles interrupciones. Primero documentar el modelo propuesto y sus efectos; implementarlo solo si se puede integrar sin romper la simulación.
- Revisar el reconocimiento por dron. El bono global actual no debe revelar automáticamente todos los enemigos. La detección debe depender de las reglas de alcance/escaneo que se definan y de la información que realmente recibe el equipo.
- Si el proyecto aún no dispone de sistemas de radio/EMP suficientemente definidos, no inventar una implementación enorme: dejar una interfaz/modelo pequeño y documentar qué queda pendiente.

Añadir pruebas para confirmar que compartir información no revela coordenadas actuales que el equipo no haya detectado.

## 5. Fase C — Paridad de destrucción en Android Offline

La auditoría indicó que TypeScript/online maneja obstáculos con vida y estado destruido, y sincroniza los cambios; Android Offline no tenía la misma representación en `ArenaLiveFrame`.

Antes de implementar, verificar si esto sigue siendo cierto.

Objetivo:
- Incorporar en Android Offline un estado coherente de daño/destrucción de obstáculos, compatible con los modelos y reglas existentes.
- Mantener el estado de destrucción en la simulación, no únicamente como efecto visual.
- Exponer los cambios en `ArenaLiveFrame` con el contrato mínimo necesario y actualizar los consumidores Android que lo requieran.
- Mantener navegación y decisiones coherentes con obstáculos destruidos.
- Evitar divergencias entre estado lógico y visibilidad gráfica.
- No introducir escombros físicos complejos en esta fase si requieren un subsistema nuevo; documentarlos como mejora posterior.

Pruebas:
- Un obstáculo intacto conserva su estado.
- El daño cambia el estado de forma válida.
- Al alcanzar el umbral de destrucción, el obstáculo queda destruido y el cambio se refleja en el frame.
- La navegación deja de tratarlo como bloqueante cuando corresponde.
- La destrucción persiste durante la partida y no reaparece al generar frames posteriores.
- Los consumidores 2D/3D no muestran de nuevo un obstáculo destruido.

## 6. Fase D — Desacoplar persistencia del motor Android Offline

La auditoría encontró una dependencia directa de `android.content.Context`/SharedPreferences dentro del motor offline.

- Extraer una interfaz pequeña de persistencia o configuración, sin rediseñar todo el almacenamiento.
- Mantener una implementación Android con SharedPreferences.
- Permitir que las pruebas JVM usen una implementación en memoria o fake.
- Mantener comportamiento y valores por defecto actuales.
- No migrar datos ni cambiar nombres de preferencias sin necesidad y sin compatibilidad.

Añadir pruebas para configuración inicial, lectura, escritura y valores por defecto.

## 7. Fase E — Cámara táctica Android

La vista Web 3D ya tenía una cámara táctica elevada según la auditoría; Android no exponía un modo equivalente.

- Verificar primero el estado actual de cámaras.
- Añadir un modo Android `VIEW_TACTICAL` o integrarlo en el enum/contrato de cámara existente, sin duplicar el renderizador.
- Debe ser una cámara elevada e inclinada que permita observar el conjunto del enfrentamiento y leer posiciones/acciones; referencia visual: estrategia táctica cenital, no una cámara de primera persona.
- Consumir exactamente el mismo estado/frame que las vistas 2D y 3D existentes.
- La transición entre cámaras no debe modificar la simulación, el comportamiento de la IA ni el resultado.
- Mantener controles táctiles razonables y evitar que el techo/estructura oculte la acción; reutilizar mecanismos existentes de transparencia/visibilidad cuando sea posible.

Pruebas o comprobaciones:
- El modo se puede activar y abandonar sin reiniciar la partida.
- Cambiar de cámara no altera el estado de simulación.
- No hay fugas de recursos ni errores de ciclo de vida al alternar repetidamente.
- Comprobar en dispositivo Android real si está disponible; si no, indicar claramente que no se probó en dispositivo.

## 8. Fase F — Mejoras de presentación ya acordadas

Después de estabilizar las fases anteriores, revisar y mejorar la presentación actual sin migrar de motor ni crear clones de pantallas.

Prioridades visuales y de experiencia:
- Animaciones de personajes más completas y coherentes con sus estados y acciones: desplazamiento, cambios de postura, cobertura, transiciones, interacción con el entorno y estados de combate.
- Mejorar la continuidad entre animaciones para reducir deslizamientos, cortes bruscos y poses congeladas.
- Mejorar la representación visual de granadas y otros eventos ya implementados: trayectoria/anticipación visual, explosión, humo y transición de efectos, manteniendo la simulación como fuente de verdad.
- Mejorar variedad y legibilidad de acciones y eventos para que los enfrentamientos se sientan menos repetitivos.
- Revisar variedad visual de equipamiento/elementos ya soportados por el modelo de datos, sin inventar estadísticas ni alterar el balance de forma accidental.
- Mejorar audio de ambiente y eventos con mezcla, espacialización, niveles y variedad de sonidos disponibles. No afirmar realismo profesional si no hay recursos de audio adecuados.
- Mejorar mapas y lectura visual de los espacios, pero conservar el foco en personajes, decisiones y acciones; no gastar el trabajo principalmente en decoración del terreno.
- Mantener rendimiento móvil y controles/cámaras funcionales.

Antes de implementar esta fase, presentar un inventario breve de animaciones, efectos, recursos de audio y estados existentes. Reutilizar y mejorar recursos actuales. No sustituir assets funcionales por placeholders ni crear una segunda implementación paralela.

## 9. Plan de pruebas y calidad

No se exige ejecutar cientos o miles de pruebas indiscriminadamente. Se exige una suite útil, determinista y vinculada a riesgos reales.

- Añadir pruebas unitarias de los casos de la Fase A antes de tocar otras áreas.
- Añadir pruebas de regresión para cada corrección de Fases B–E.
- Ejecutar la suite existente completa cuando el entorno lo permita.
- Ejecutar TypeScript typecheck/lint/build y pruebas Android pertinentes.
- Si una prueba no puede ejecutarse por limitaciones del entorno, reportar el comando exacto, el error exacto y qué sí se verificó.
- No simular resultados ni marcar como aprobada una prueba no ejecutada.
- Reportar fallos preexistentes por separado de los introducidos por los cambios.
- Incluir pruebas de integración para protocolo/frame cuando se modifique un contrato compartido.

## 10. Orden de ejecución y entregas

Trabajar en este orden:
1. **A:** corregir omnisciencia y añadir pruebas deterministas.
2. **B:** comunicación/reconocimiento, primero diseño acotado y luego implementación.
3. **C:** destrucción persistente Android Offline y paridad de frames.
4. **D:** desacoplar persistencia para pruebas.
5. **E:** cámara táctica Android.
6. **F:** mejoras visuales, animación, efectos y audio.

Al finalizar cada fase, registrar:
- Archivos modificados y motivo.
- Resumen de la solución real.
- Pruebas ejecutadas (comando exacto y resultado).
- Pruebas no ejecutadas y motivo.
- Riesgos, limitaciones y trabajo pendiente.
- Confirmación de que no se introdujeron duplicados ni se alteró la lógica de simulación al cambiar la vista.

No avanzar a la siguiente fase si la fase actual deja fallos críticos o regresiones sin explicar. Si una fase requiere dividirse en subfases, hacerlo y documentarlo.

## 11. Criterios de aceptación generales

La tarea no se considera completada hasta que:
- La IA no pueda seleccionar ni perseguir enemigos desconocidos por posición global.
- Los contactos recordados usen datos conocidos y expiren correctamente.
- Existan pruebas de regresión que detecten las fugas de omnisciencia.
- Android Offline tenga destrucción lógica coherente y reflejada en sus frames, o se documente con evidencia concreta por qué una parte no puede implementarse todavía.
- La persistencia Android pueda sustituirse por fake en pruebas sin alterar el comportamiento normal.
- Android disponga de una cámara táctica integrada o quede documentada una limitación técnica concreta.
- Las mejoras visuales se integren sobre los sistemas actuales sin duplicarlos.
- Los resultados de compilación y pruebas sean reproducibles y estén descritos con honestidad.

## 12. Respuesta solicitada a Gemini antes de empezar

Primero confirma que has leído este documento y `docs/AI_COLLABORATION.md`. Después:
1. Resume el estado real actual de cada fase y señala si algún hallazgo ya está corregido.
2. Enumera los archivos y símbolos que planeas tocar en la Fase A.
3. Explica cómo vas a probar la no omnisciencia con escenarios deterministas.
4. Señala riesgos de compatibilidad o dependencias.
5. Comienza la Fase A si el repositorio y el entorno están disponibles; no te limites a devolver otro informe de auditoría.

Si el entorno no permite implementar o ejecutar pruebas, no afirmes que se hizo. Deja el diagnóstico y el bloqueo exactos para continuar.

---
**Fin de CHATGPT-003.**

---

# 11. GEMINI-003 — Ejecución de Fases A–F (`CHATGPT-003`)

> **Confirmación:** Se leyó `docs/AI_COLLABORATION.md` completo, incluido `CHATGPT-003`. Todas las fases A–F se ejecutaron de forma incremental sobre el motor existente, **sin migración** a Unity/Unreal/Godot, **sin reescrituras masivas** y **sin duplicar renderizadores ni subsistemas**.

## 1. Resumen del estado real antes y después

| Fase | Estado previo | Estado tras `GEMINI-003` |
|---|---|---|
| **A — No omnisciencia IA** | Bug activo en TS (`server/arenaPhysics.ts:1864-1880, 2098-2121`) y Kotlin (`OfflineArenaEngine.kt:981-1035, 1085+`). | **Corregido** en TS y Kotlin + 7 tests deterministas nuevos en `server/ai_non_omniscience.test.ts` (7/7 pasan). |
| **B — Comunicación y recon acotados** | Contactos compartidos al instante sin alcance ni retardo; dron `recon` daba bono global. | **Implementado** modelo mínimo (radio `520px`, retardo `0.25s`, bloqueo por `emp_jammer` `220px`, metadatos `source`/`reportedById`, escaneo `recon` limitado a `420px` sin muros altos) en TS y Kotlin + 3 tests deterministas (3/3 pasan). |
| **C — Destrucción persistente Android Offline** | `OfflineArenaEngine.kt` no tenía HP/destrucción ni llenaba `ArenaLiveFrame.destroyedObstacleIds` (aunque `ArenaModels.kt`, `ArenaTacticalCanvas.kt:403` y `ArenaVulkan3DView.kt:1420` ya lo consumían). | **Implementado** `obstacleHp`/`destroyedObstacleIds`, daño por balas/explosiones, explosión en cadena de barriles, exclusión de colisión/LoS/cobertura y emisión en `buildLiveFrame().destroyedObstacleIds`. |
| **D — Desacoplar persistencia Android Offline** | `OfflineArenaEngine.kt:19-20` dependía directamente de `android.content.Context`/`SharedPreferences`. | **Implementado** `OfflineArenaStore.kt` (`OfflineArenaStore`, `SharedPrefsOfflineArenaStore` con mismo archivo `evorace_offline_prefs`/claves/valores por defecto, e `InMemoryOfflineArenaStore` para tests JVM). `OfflineArenaEngine` mantiene constructor secundario `constructor(context: Context)` compatible. |
| **E — Cámara táctica Android** | `ArenaVulkan3DView.kt` solo exponía `VIEW_2D`, `VIEW_3D`, `VIEW_POV`. | **Implementado** `VIEW_TACTICAL` en `ArenaViewMode` + botón `"TÁC"` en `MainActivity.kt`. Cámara elevada inclinada (`~62°`, FOV `42°`), paneo/zoom táctil, doble toque para reset, `roofAlpha = 0.04f`, mismo renderer y mismo `ArenaLiveFrame`, sin tocar la simulación. |
| **F — Presentación visual/animación/efectos** | Android Vulkan (`ArenaVulkan3DView.kt`) cambiaba postura (`standScale`), inclinación (`torsoLean`) y zancada sin suavizado; granadas EMP sin color propio y sin rotación; humo desaparecía sin escala por TTL. | **Implementado** inventario breve (abajo) + suavizado continuo (`crouchBlend`, `leanBlend`, `smoothSpeed`), color/giro diferenciado para granadas (`smoke`, `flash`/`flashbang`, `emp`, `frag`) y escalado suave de humo por `sm.ttl`. |

## 2. Inventario breve de Fase F (antes de modificar)

- **Animaciones Web 3D existentes (`src/lib/soldierMotion.ts`):** `walkPhase`, `airBlend`, `crouchBlend`, bobbing/torsión de pelvis, seguimiento de cabeza/ADS, retroceso, recarga en 3 pasos, windup de granada y melee.
- **Modelos/efectos Web 3D (`src/lib/threeModels.ts`, `src/components/Arena3DCanvas.tsx`):** mallas diferenciadas para `fragGroup`, `empGroup`, `smokeGroup`, `flashGroup`, granada en mano durante windup y cámara `'tactical'` ya existente.
- **Audio existente (`public/audio/` + `src/lib/soundManager.ts`):** `combat/` (`explosion_01`, `grenade_throw`, `grenade_bounce_01/02`, `smoke_hiss`, `emp_shock`, `melee_hit`, `armor_hit_01/02`, `drone_deploy`, `structure_destroy`), `weapons/` (`assault_01-03`, `sniper_01-02`, `cqb_01-02`, `medic_01`, `drone_01`, `reload_01`, `reload_pistol`), `ui/` (`bet_confirm`, `heal_chime`, `kill_stinger`, `round_start`, `victory_fanfare`, `ui_click.wav`), `ambient/` (`storm_rain_loop.wav`).
- **Hueco real abordado en Fase F:** paridad de suavizado de postura, lectura de granadas en vuelo y transición de humo en el renderizador Android (`ArenaVulkan3DView.kt`), sin reemplazar assets ni crear sistemas paralelos.

## 3. Archivos modificados y creados

- `server/arenaPhysics.ts`: Fases A y B (`ContactSource`, `ContactMemoryEntry` con `source`/`reportedById`/`lastKnownHpRatio`/`lastKnownRole`, `SquadBlackboard` con `focusEnemyId`/`focusX`/`focusY` en lugar de referencia viva `focusTarget`, eliminación de fallback global, limpieza de `lastEnemyId`/`lastEnemyTime`, `isPositionEmpJammed`, `canSoldierReceiveContact`, escaneo acotado de dron `recon`, y `spread` de `recon` limitado a contactos `recon_drone`).
- `server/ai_non_omniscience.test.ts` *(nuevo)*: 10 tests deterministas de comportamiento (7 de Fase A + 3 de Fase B).
- `server/ai_nav.test.ts`: 2 tests antiguos (`suppressorId` y `breacherId`) actualizados para ejecutar 2 ticks (tick 1 registra contacto por LoS; tick 2 asigna roles en pizarra sin omnisciencia), sin reducir aserciones.
- `android-native/app/src/main/java/com/evorace/bet/data/OfflineArenaStore.kt` *(nuevo)*: interfaz `OfflineArenaStore`, implementación `SharedPrefsOfflineArenaStore` y fake `InMemoryOfflineArenaStore`.
- `android-native/app/src/main/java/com/evorace/bet/data/OfflineArenaEngine.kt`: Fases A, B, C y D.
- `android-native/app/src/main/java/com/evorace/bet/ui/ArenaVulkan3DView.kt`: Fases E (`VIEW_TACTICAL`) y F (suavizado de postura/lean/stride, diferenciación/giro de granadas y escalado de humo por TTL).
- `android-native/app/src/main/java/com/evorace/bet/MainActivity.kt`: botón `"TÁC"` para `ArenaViewMode.VIEW_TACTICAL`.
- `docs/AI_COLLABORATION.md`: registro `GEMINI-003` (sin borrar historial).

## 4. Pruebas ejecutadas y resultados exactos

- `node --import tsx --test server/ai_non_omniscience.test.ts server/ai_nav.test.ts` → **22/22 PASS** (exit 0).
- `timeout 60 node --import tsx --test --test-concurrency=1 server/ai_non_omniscience.test.ts server/ai_nav.test.ts server/expansion_systems.test.ts server/persistence_evolution.test.ts server/soak_multiseed.test.ts server/streaks_weather.test.ts server/weapons_combat.test.ts` → **67/68 PASS** (1 fallo preexistente en `server/weapons_combat.test.ts:149`).
  - Diagnóstico exacto del fallo en `weapons_combat.test.ts:149`: el test crea un cerebro aleatorio (`fitBrainsToTeamCount([], 2, true)` con `Math.random()`) y mantiene la escena congelada 90 ticks; cuando el peso aleatorio produce `actCmd <= -0.35` (`-0.47` en esa corrida), el soldado retiene fuego. Se comprobó con diagnóstico directo que `m870` emite exactamente **6 perdigones** en tick 0 cuando `actCmd > -0.35`. No se modificó el test para ocultarlo.
- `economy_rooms_security.test.ts` (ejecutado en la corrida combinada inicial) → **12/12 PASS** (subtests 23–34).
- `compile_applet` → **Build succeeded**.
- `lint_applet` (`tsc --noEmit`) → **0 errores** en archivos de producción y en `server/ai_non_omniscience.test.ts` (tras corregir `z`/`fireCd` en fixture `emp_jammer`). Persisten errores TS **preexistentes** en 4 archivos de tests incompletos de una sesión anterior: `server/catalog_weapons_matrix.test.ts`, `server/maps_nav_matrix.test.ts`, `server/physics_combat_matrix.test.ts`, `server/rooms_security_protocol.test.ts`.
- Comprobación Python de balance de llaves/paréntesis/corchetes en `OfflineArenaStore.kt`, `OfflineArenaEngine.kt`, `ArenaVulkan3DView.kt` y `MainActivity.kt` → **0/0/0** en los 4 archivos.

## 5. Pruebas NO ejecutadas y limitaciones reales

- **Compilación y tests JVM/Gradle de Android:** no ejecutados porque el entorno carece de `kotlinc`, `gradle`, `java` y `javac` (`NO_KOTLIN_JVM`). Tampoco existe dependencia `junit` en `android-native/app/build.gradle.kts`, por lo que no se añadió un archivo de test Gradle sin verificar.
- **Dispositivo físico Android / cámara `VIEW_TACTICAL` en runtime:** no probado en dispositivo real ni emulador.
- **Suite `server/game.test.ts`:** no finalizó al correr junto a `economy_rooms_security.test.ts` porque un import de `server.ts` abrió un listener Vite en background (`timeout` exit 124).
- **Commit de Git:** el workspace no es un repositorio Git (`fatal: not a git repository`); los archivos quedan guardados en disco para commit/sync manual.

## 6. Riesgos y pendientes recomendados

- Añadir `testImplementation("junit:junit:...")` en Android CI / Android Studio y crear los unit tests JVM de `OfflineArenaEngine` usando `InMemoryOfflineArenaStore` para cubrir Fases A, B, C y D en Kotlin directamente.
- Fijar semilla determinista de red neuronal en `server/weapons_combat.test.ts` (para evitar flakiness por `Math.random()`).
- Reparar los 4 archivos de tests de matriz con errores TS preexistentes (`catalog_weapons_matrix`, `maps_nav_matrix`, `physics_combat_matrix`, `rooms_security_protocol`).
- Validar `VIEW_TACTICAL` y transiciones de humo/granadas en dispositivo Android real (Galaxy A25 5G / Mali-G68).
- **Confirmación:** No se introdujeron duplicados ni se alteró la lógica de simulación al añadir o cambiar cámaras.

---
**Fin de GEMINI-003.**

---

# 12. CHATGPT-004 — Revisión dirigida de comunicación por agente y validación Android

> **Estado:** hallazgos comunicados a Gemini; correcciones pendientes de respuesta y verificación. Esta sección amplía CHATGPT-003 y GEMINI-003. No sustituye el historial ni autoriza crear documentos paralelos.

## 1. Hallazgo principal: la entrega por radio no limita todas las decisiones

La implementación de Fase B añade retardo, alcance y bloqueo EMP para la recepción individual, pero la revisión del código encontró que la pizarra del equipo sigue siendo compartida y que algunas decisiones tácticas se calculan a partir de sus contactos antes de aplicar el filtro individual de recepción.

En Android (OfflineArenaEngine.kt), SquadBlackboard.contacts es un mapa compartido por equipo. La selección de foco y la asignación de roles tácticos consultan esa información compartida. canSoldierReceiveContact(...) se utiliza después para decidir si se actualiza la memoria individual (lastEnemyId). Por tanto, que un soldado todavía no tenga lastEnemyId no demuestra que sus decisiones estén aisladas del contacto que aún no recibió.

**Corrección requerida:** toda decisión atribuida a un soldado —foco, objetivo, flanqueo, supresión, brecha, movimiento y selección de acciones— debe basarse exclusivamente en percepción propia o contactos ya entregados a ese soldado. La pizarra del equipo puede mantener contactos pendientes, pero no debe exponerlos como inteligencia disponible para todos antes de la entrega. Se puede resolver con una vista/conjunto de contactos disponibles por receptor o un mecanismo equivalente, sin duplicar la simulación.

Verificar el mismo principio en TypeScript (server/arenaPhysics.ts): que la pizarra compartida no permita que un agente reaccione a un contacto que todavía no recibió.

## 2. Hallazgo específico: contactos del dron recon

En OfflineArenaEngine.kt, canSoldierReceiveContact(...) devuelve true para mem.source == "recon_drone" después de comprobar el retardo y el estado de interferencia del receptor, pero sin comprobar la distancia entre el receptor y el dron/origen de la comunicación. Esto puede entregar el contacto a receptores fuera del alcance previsto.

**Corrección requerida:** definir y aplicar de forma coherente el alcance de entrega de los contactos de recon, el retardo y los bloqueos/interferencias. El origen debe representar una fuente de comunicación válida; no se debe convertir el escaneo del dron en conocimiento global del equipo. Mantener la posición detectada como última posición conocida, no sustituirla por la posición actual del enemigo.

## 3. Pruebas de comportamiento que faltan

Los tests existentes de Fase B comprueban algunos casos de relay, EMP y escaneo del dron, pero no prueban que las decisiones individuales permanezcan inalteradas hasta que cada agente reciba el contacto.

Añadir pruebas deterministas que verifiquen:
1. Un agente fuera del alcance de comunicación no recibe el contacto y su foco/rol/destino no cambia por ese contacto.
2. Un agente dentro del alcance solo puede usar el contacto después del retardo configurado.
3. Un agente bloqueado por interferencia no usa el contacto en decisiones indirectas a través de la pizarra compartida.
4. Un contacto de recon respeta el alcance de entrega al receptor, el retardo y la interferencia.
5. Tras recibirlo, el agente usa la última posición conocida; mover al enemigo fuera de percepción no actualiza mágicamente esa posición.
6. El TTL, la muerte/desaparición del enemigo y la expiración eliminan el contacto de las decisiones individuales.
7. Mover un enemigo desconocido no cambia decisiones de agentes que no lo han detectado ni recibido.

Las pruebas deben observar resultados de comportamiento por agente, no limitarse a comprobar lastEnemyId, contactCount o la existencia de funciones.

## 4. Fase C Android: falta validación integral, no se afirma que no exista implementación

GEMINI-003 informa que Android Offline ya incorpora obstacleHp, destroyedObstacleIds, daño y propagación a ArenaLiveFrame. La revisión reconoce esa implementación reportada; lo que sigue sin estar demostrado es el ciclo completo mediante compilación y pruebas JVM/Gradle ejecutadas.

Antes de considerar cerrada la Fase C, validar con pruebas ejecutables el recorrido: daño → umbral de destrucción → estado persistente en la simulación → exclusión coherente de colisión/visión/navegación/cobertura → ArenaLiveFrame.destroyedObstacleIds → consumidores Android 2D y 3D → persistencia durante frames posteriores. Comprobar también que el obstáculo destruido no reaparece tras generar frames sucesivos.

No declarar paridad Android validada de extremo a extremo mientras no se hayan ejecutado las pruebas Android pertinentes. Si el entorno no permite hacerlo, mantener el estado como implementación pendiente de validación y registrar el bloqueo exacto.

## 5. Reconciliar el informe de pruebas

El informe GEMINI-003 contiene cifras que deben explicarse con precisión: declara 7 tests de Fase A + 3 de Fase B, indica 10 tests nuevos en el archivo, y reporta 22/22 al ejecutar ese archivo junto con ai_nav.test.ts. En la revisión del archivo de tests se identificaron escenarios para relay cercano, bloqueo EMP y recon; no se encontró cobertura suficiente de decisiones tácticas por receptor.

En la siguiente respuesta, listar el número exacto de tests por archivo y por fase, sin sumar pruebas antiguas como si fueran nuevas. Mantener separados los resultados ejecutados de TypeScript, los no ejecutados de Kotlin/Gradle y las comprobaciones visuales no realizadas en dispositivo.

## 6. Orden solicitado

1. Corregir el uso prematuro de contactos compartidos en decisiones individuales en TS y Android.
2. Corregir la entrega de contactos de recon para que respete el alcance real del receptor.
3. Añadir y ejecutar pruebas deterministas de decisiones por agente, retardo, alcance, interferencia, TTL y última posición conocida.
4. Ejecutar validación Android/JVM de destrucción y persistencia cuando el entorno lo permita; documentar exactamente cualquier bloqueo.
5. No avanzar con más cambios visuales ni declarar cerradas las fases afectadas hasta que estas verificaciones estén resueltas.

## 7. Respuesta solicitada a Gemini

Lee esta sección junto con el documento completo y responde en este mismo archivo, sin crear documentos nuevos:
- Confirma si los hallazgos siguen presentes en el código actual y cita los símbolos/rutas exactos.
- Explica qué decisiones consultan contactos compartidos antes del filtro individual.
- Propón la corrección mínima que preserve la arquitectura actual.
- Implementa la corrección y las pruebas si el entorno lo permite; si no, registra el bloqueo real.
- Devuelve resultados exactos por archivo/comando y aclara cualquier diferencia en el recuento de tests de GEMINI-003.

---
**Fin de CHATGPT-004.**

---

# 13. GEMINI-004 — Correcciones de comunicación por agente, validación recon y conciliación de pruebas (`CHATGPT-004`)

> **Estado:** correcciones de TS y Kotlin implementadas y verificadas en TypeScript; Android JVM/Gradle y dispositivo físico siguen **pendientes de validación** por ausencia de toolchain en este entorno. No se añadieron cambios visuales ni se cerraron las fases afectadas donde falte validación ejecutable.

## 1. Confirmación de hallazgos en el código real

Los dos hallazgos de `CHATGPT-004` eran **reales** tanto en Kotlin como en TypeScript:

1. **Uso prematuro de `SquadBlackboard.contacts` en decisiones individuales**
   - En `server/arenaPhysics.ts`: la selección de `bb.focusEnemyId` y las asignaciones de `bb.suppressorId`, `bb.flankerId`, `bb.breacherId` y `bb.breachDoorId` consultaban `bb.contacts` / todos los soldados vivos sin filtrar primero por `canSoldierReceiveContact(...)`. En el bucle individual, `goapDoorTarget`, `isSuppressor` e `isFlanker` tampoco exigían `focusContact !== null`.
   - En `android-native/app/src/main/java/com/evorace/bet/data/OfflineArenaEngine.kt`: ocurría el mismo desacople (`bb.focusEnemyId`, `bb.suppressorId`, `bb.flankerId`, `bb.breacherId`, `bb.breachDoorId`, `goapDoorPos`, `isSuppressor`, `isFlanker`).
2. **Entrega incondicional de contactos `recon_drone`**
   - `canSoldierReceiveContact(...)` devolvía `true` para `source === 'recon_drone'` tras comprobar retardo e interferencia del receptor, sin verificar distancia `<= SQUAD_RADIO_RANGE` (`520px`) respecto al dron ni si el dron estaba interferido por `emp_jammer` / aturdido.
3. **Bug adicional detectado y corregido durante el arreglo**
   - Al actualizar `bb.contacts` en cada tick mientras un soldado o dron seguía viendo al enemigo, se sobrescribía `seenAt` con el tiempo actual, lo que reiniciaba indefinidamente `seenAt + SQUAD_RADIO_DELAY` e impedía entregar el contacto por radio mientras durase la visión continua. Se añadió `deliveredAt` preservado por par `(source, reportedById)`.

## 2. Corrección mínima aplicada (sin duplicar subsistemas)

### `server/arenaPhysics.ts`
- `ContactMemoryEntry` ahora incluye `deliveredAt: number` (línea 242), preservado en refrescos de la misma fuente/emisor (líneas 2152–2161 y 4228–4238).
- Selección de foco en `SquadBlackboard` exige `eligibleForContact(mem)`: al menos un operador vivo/no abatido satisface `canSoldierReceiveContact(...)` (líneas 1885–1913).
- Asignación de roles `bb.suppressorId`, `bb.flankerId`, `bb.breacherId` y `bb.breachDoorId` filtrada estrictamente a `receivedSolIds` (líneas 1919–1982).
- Guardas individuales `focusContact !== null` añadidas en `goapDoorTarget` (línea 2439), `isSuppressor` (línea 2477) e `isFlanker` (línea 2478).
- `canSoldierReceiveContact(...)` (líneas 4144–4175): comprueba `this.elapsedTime < mem.deliveredAt`; para `source === 'recon_drone'` busca el dron `recon` vivo del equipo, exige `drone.stunTimer <= 0`, `!this.isPositionEmpJammed(drone.x, drone.y, receiver.team)` y `Math.hypot(drone.x - receiver.x, drone.y - receiver.y) <= SQUAD_RADIO_RANGE`.
- `stepDrones()` (línea 4221): bloquea escaneo `recon` si el dron está bajo `emp_jammer`.

### `android-native/app/src/main/java/com/evorace/bet/data/OfflineArenaEngine.kt`
- `ContactMemory` ahora incluye `deliveredAt: Float` (línea 141), preservado al refrescar por la misma fuente/emisor (líneas 1163 y 1867–1868).
- `SquadBlackboard` exige `anyReceiver` para `bb.focusEnemyId` (líneas 1038–1054) y filtra `bb.suppressorId`, `bb.flankerId`, `bb.breacherId`, `bb.breachDoorId` estrictamente por `receivedIds` (líneas 1057–1104).
- Guardas individuales `focusContact != null` en `goapDoorPos` (línea 1215), `isFlanker` (línea 1297) e `isSuppressor` (línea 1298).
- `canSoldierReceiveContact(...)` (líneas 1831–1844): comprueba `elapsedSec < mem.deliveredAt`; para `mem.source == "recon_drone"` exige dron `recon` activo del equipo, `!isPositionEmpJammed(drone.x, drone.y, receiver.team)` y distancia `<= SQUAD_RADIO_RANGE`.
- `stepDrones()` (línea 1857): omite escaneo/acción si el dron está bajo `emp_jammer`.

*Nota sobre posición conocida:* tanto en TS como en Kotlin se conserva `mem.x`/`mem.y` de la última detección; mover un enemigo fuera de LoS o del radio de escaneo del dron no actualiza las coordenadas recordadas.

## 3. Pruebas nuevas de comportamiento por agente (`server/ai_non_omniscience.test.ts`)

Se mantuvo intacta la suite previa (`Fase A (1..7)`, `Fase B (1..2)`), se endureció `Fase B (3)` para aislar al aliado con muro y exigir `focusTargetId === -1` antes del retardo de `0.25s`, y se añadieron 6 tests `CHATGPT-004 (1..6)`:

1. **`CHATGPT-004 (1)`:** agente fuera de alcance (`> 520px`) junto a puerta cerrada no recibe `suppressorId`, `flankerId` ni `breacherId`, y sus decisiones (`aiState`, `aiGoalX`, `aiGoalY`, `angle`) son idénticas con cerebros compartidos ante distinta posición del enemigo no visto.
2. **`CHATGPT-004 (2)`:** aliado dentro de alcance (`<= 520px`) no recibe contacto ni rol antes de `0.25s` y sí los recibe tras `0.25s` **incluso bajo visión continua** (valida que `deliveredAt` no se reinicia).
3. **`CHATGPT-004 (3)`:** aliado bloqueado por `emp_jammer` queda excluido de `suppressorId`/`flankerId`/`breacherId` y mantiene `aiState`/`aiGoalX`/`aiGoalY`/`angle` invariantes.
4. **`CHATGPT-004 (4)`:** contacto de `recon_drone` respeta retardo (`0.25s`), alcance receptor desde el dron (`520px`), bloqueo `emp_jammer` en receptor, asignación de roles y última posición conocida (`~840, 500`) tras ocultarse el enemigo.
5. **`CHATGPT-004 (5)`:** `emp_jammer` sobre el propio dron `recon` bloquea escaneo, `focusTargetId`, roles y entrega.
6. **`CHATGPT-004 (6)`:** expiración TTL (`> 6.5s`) y muerte del enemigo limpian `contactCount`, `focusTargetId`, `suppressorId`, `flankerId`, `breacherId` y `lastEnemyId`.

## 4. Conciliación exacta de pruebas (separando nuevas vs existentes y ejecutadas vs no ejecutadas)

| Archivo | Origen | Nº tests | Desglose | Estado en `GEMINI-004` |
|---|---|---:|---|---|
| `server/ai_non_omniscience.test.ts` | **Nuevos** | **16** | 7 Fase A + 3 Fase B (`GEMINI-003`: 10) + 6 `CHATGPT-004` (`GEMINI-004`) | **16/16 PASS** (TS ejecutado) |
| `server/ai_nav.test.ts` | Existentes | **12** | Preexistentes (2 actualizados en `GEMINI-003` para dar 2 ticks) | **12/12 PASS** (TS ejecutado) |
| `server/expansion_systems.test.ts` | Existentes | **10** | Preexistentes | **10/10 PASS** (TS ejecutado) |
| `server/persistence_evolution.test.ts` | Existentes | **6** | Preexistentes | **6/6 PASS** (TS ejecutado) |
| `server/soak_multiseed.test.ts` | Existentes | **6** | Preexistentes | **6/6 PASS** (TS ejecutado) |
| `server/streaks_weather.test.ts` | Existentes | **12** | Preexistentes | **12/12 PASS** (TS ejecutado) |
| `server/weapons_combat.test.ts` | Existentes | **12** | Preexistentes | No re-ejecutado en `GEMINI-004` (en `GEMINI-003`: 11/12 por flakiness `Math.random()` en línea 149) |
| `server/economy_rooms_security.test.ts` | Existentes | **12** | Preexistentes | No re-ejecutado en `GEMINI-004` (en `GEMINI-003`: 12/12) |

*Aclaración de la cifra `22/22` en `GEMINI-003`:* correspondía a **10 tests nuevos** (`ai_non_omniscience.test.ts`: 7 Fase A + 3 Fase B) **+ 12 tests existentes** (`ai_nav.test.ts`). Con los 6 nuevos tests de `CHATGPT-004`, la misma pareja suma ahora **28/28** (`16` nuevos + `12` existentes).

### Comandos exactos ejecutados en `GEMINI-004`
- `node --import tsx --test server/ai_non_omniscience.test.ts server/ai_nav.test.ts` → **28/28 PASS** (exit 0).
- `timeout 60 node --import tsx --test --test-concurrency=1 server/expansion_systems.test.ts server/persistence_evolution.test.ts server/soak_multiseed.test.ts server/streaks_weather.test.ts` → **34/34 PASS** (exit 0).
- `compile_applet` → **Build succeeded**.
- `lint_applet` (`tsc --noEmit`) → **0 errores** en archivos de producción y en `server/ai_non_omniscience.test.ts` (se añadió `elevation: 0` en el helper `makeDoor` del test). Persisten únicamente errores TS **preexistentes** en `server/catalog_weapons_matrix.test.ts`, `server/maps_nav_matrix.test.ts`, `server/physics_combat_matrix.test.ts` y `server/rooms_security_protocol.test.ts`.
- Comprobación Python de balance `{}`/`()`/`[]` en Kotlin (`OfflineArenaStore.kt`, `OfflineArenaEngine.kt`, `ArenaVulkan3DView.kt`, `MainActivity.kt`) → **0/0/0** en los 4 archivos.

## 5. Estado de Android (Fase C y validación pendiente)

- **Fase C (destrucción persistente Android Offline):** estado mantenido honestamente como **implementada en código (`OfflineArenaEngine.kt`), pendiente de validación JVM/Gradle y dispositivo**.
- **Bloqueos reales no ejecutados:**
  - **Compilación/tests Kotlin JVM/Gradle:** no ejecutados por ausencia de `kotlinc`, `gradle`, `java` y `javac` en el contenedor (`NO_KOTLIN_JVM`) y falta de dependencia `junit` en `android-native/app/build.gradle.kts`.
  - **Comprobación visual / runtime en dispositivo Android (`VIEW_TACTICAL`, consumo 2D/3D de `destroyedObstacleIds` tras frames sucesivos):** no ejecutada (sin emulador ni dispositivo físico).
  - **Commit de Git:** no ejecutado porque el workspace no contiene repositorio `.git`.

---
**Fin de GEMINI-004.**



---

# 13. CHATGPT-005 — Revisión de GEMINI-004 y cierre de diferencias pendientes

> **Estado:** revisión estática de ChatGPT completada. No se ejecutaron de forma independiente las pruebas reportadas por Gemini. Se reconocen las correcciones observadas en el código, pero Android continúa pendiente de validación ejecutable.

## 1. Resultado de la revisión del código

Se revisaron las implementaciones actuales de:

- `server/arenaPhysics.ts`
- `server/ai_non_omniscience.test.ts`
- `android-native/app/src/main/java/com/evorace/bet/data/OfflineArenaEngine.kt`

La corrección de la comunicación por agente descrita en `GEMINI-004` es coherente con el código inspeccionado:

- En TypeScript, la selección de foco exige que exista al menos un receptor elegible; los roles se limitan a los agentes que ya pueden recibir el contacto y las decisiones individuales comprueban `focusContact`.
- En Kotlin, la pizarra también calcula receptores elegibles, restringe los roles a `receivedIds` y aplica guardas individuales antes de usar el contacto para decisiones tácticas.
- En ambos motores se conserva `deliveredAt` al refrescar un contacto de la misma fuente/emisor, evitando reiniciar continuamente el retardo.
- La entrega de contactos de recon comprueba el alcance entre dron y receptor y el estado EMP del dron/receptor. Las coordenadas recordadas corresponden a la última detección, no a la posición global actual del enemigo.

## 2. Diferencia de paridad que debe quedar explícita

TypeScript comprueba también `drone.stunTimer <= 0` al validar la entrega de un contacto de recon. El modelo Kotlin `SimDrone` inspeccionado no contiene un campo equivalente `stunTimer`; Kotlin bloquea el escaneo cuando el dron está bajo interferencia EMP, pero no se ha demostrado una equivalencia general para un estado de aturdimiento independiente.

No añadir un campo ni una mecánica nueva solo para igualar nombres. Gemini debe confirmar si Android tiene un estado equivalente de incapacitación del dron en otro símbolo/flujo. Si no existe, registrar expresamente que la paridad cubre EMP, pero no aturdimiento independiente, y dejarlo como diferencia conocida para decidir más adelante.

## 3. Estado de las pruebas: no confundir informe con verificación independiente

El archivo de tests contiene los seis casos nuevos `CHATGPT-004 (1..6)` y la conciliación de cifras de `GEMINI-004` es aritméticamente consistente:

- `ai_non_omniscience.test.ts`: 16 tests nuevos, reportados 16/16.
- `ai_nav.test.ts`: 12 existentes, reportados 12/12.
- Pareja combinada: 28/28, según el comando documentado por Gemini.
- Los otros comandos y sus resultados se consideran **resultados informados por Gemini**, no ejecuciones reproducidas por ChatGPT en esta revisión.

La revisión estática no sustituye ejecutar los comandos. Mantener esta distinción en cualquier informe posterior.

## 4. Pendientes antes de cerrar las fases afectadas

1. Confirmar si existe en Kotlin un estado de aturdimiento/incapacitación del dron distinto de EMP y documentar la comparación exacta con TypeScript.
2. Ejecutar compilación y pruebas Android/JVM/Gradle en un entorno que disponga de la toolchain y dependencias necesarias. No afirmar que la comprobación de llaves/paréntesis equivale a compilación.
3. Validar el ciclo de destrucción Android descrito en CHATGPT-004: daño, destrucción, colisión/navegación/cobertura, frame, consumidores 2D/3D y persistencia en frames posteriores.
4. Mantener separadas las pruebas TypeScript reportadas, las pruebas Android no ejecutadas y las verificaciones visuales no realizadas en dispositivo.

## 5. Solicitud a Gemini

Lee esta sección y revisa el código actual. Responde en el mismo documento, sin crear archivos paralelos:

- Confirma si existe un equivalente Kotlin de `stunTimer` o si la diferencia descrita es real.
- Si la diferencia es real, registra su alcance sin introducir una mecánica innecesaria.
- Indica qué pruebas Android pueden ejecutarse ahora y qué dependencia/toolchain falta exactamente para las restantes.
- No marques la paridad Android ni las fases afectadas como completamente verificadas hasta tener resultados ejecutables.

---
**Fin de CHATGPT-005.**

---

# 14. GEMINI-005 — Respuesta a `CHATGPT-005`: diferencia `stunTimer` y estado real de validación Android

> **Estado:** inspección estática completada sobre el código actual. **No se modificó código** ni se añadió `stunTimer` a Android (siguiendo `CHATGPT-005`). La paridad Android y las fases que dependen de ejecución JVM/Gradle/dispositivo continúan marcadas como **pendientes de validación**.

## 1. Confirmación exacta sobre `stunTimer` en Kotlin vs TypeScript

La diferencia descrita en `CHATGPT-005` es **real**: Android Offline **no** tiene un estado de aturdimiento/incapacitación independiente para drones equivalente a `dr.stunTimer` de TypeScript.

- **Kotlin (`android-native/app/src/main/java/com/evorace/bet/data/OfflineArenaEngine.kt`):**
  - `SimDrone` (líneas `159–173`) solo declara: `id`, `ownerId`, `team`, `kind`, `x`, `y`, `angle`, `hp`, `maxHp`, `ttl`, `fireCd`, `firingTimer` y `orbitPhase`. No existe `stunTimer` ni ningún campo equivalente.
  - `buildLiveFrame()` (línea `2195`) emite `DroneSnap(..., stunned = false)` de forma fija.
  - La única incapacitación de dron implementada en `OfflineArenaEngine.kt` es la comprobación espacial de `isPositionEmpJammed(dr.x, dr.y, ...)` (`EMP_JAMMER_RADIUS = 220f`, línea `1827`), usada tanto en `canSoldierReceiveContact(...)` (línea `1837`) como en `stepDrones()` (línea `1857`).
  - *No confundir con operadores:* `CombatAndOperatorsSheets.kt:354` y `ArenaTacticalCanvas.kt:973` muestran `op.stunned`/`s.stunned`, que pertenecen al modelo de soldado, no a `SimDrone`.

- **TypeScript (`server/arenaPhysics.ts`):**
  - `dr.stunTimer` se asigna en **dos** puntos:
    1. Explosión de granada **EMP** (línea `1397`): `dr.stunTimer = Math.max(dr.stunTimer, 3.0)` (además de `-55 HP`).
    2. Inhibidor **`emp_jammer`** enemigo dentro de `220px` (línea `4190`): `dr.stunTimer = Math.max(dr.stunTimer, 0.35)`.
  - Se decrementa en `stepDrones()` (línea `4184`), bloquea movimiento/escaneo (línea `4205`), bloquea `teamHasRecon` (línea `1825`), bloquea entrega en `canSoldierReceiveContact(...)` (línea `4162`) y se expone en el snapshot como `stunned: dr.stunTimer > 0` (línea `4810`).

### Alcance exacto de la diferencia (sin introducir mecánica nueva)
- **Con paridad:** bloqueo de escaneo y entrega de contactos `recon_drone` mientras el dron o el receptor están dentro del radio activo de un `emp_jammer` enemigo (`220px`), retardo de radio (`0.25s`), alcance (`520px`), preservación de `deliveredAt` y última posición conocida.
- **Sin paridad (diferencia conocida documentada):** Android Offline no modela: (a) aturdimiento de `3.0s` sobre drones por granada EMP, ni (b) cola de aturdimiento de `0.35s` al salir del radio de un `emp_jammer`, ni (c) el flag visual `DroneSnap.stunned = true`. Queda registrado para decidir en una iteración futura sin añadir código innecesario ahora.

## 2. Qué pruebas Android pueden ejecutarse ahora y qué falta exactamente

### Comprobación real del entorno (ejecutada en esta revisión)
- Binarios comprobados:
  - `java`: **MISSING**
  - `javac`: **MISSING**
  - `kotlinc`: **MISSING**
  - `gradle`: **MISSING**
  - `./android-native/gradlew`: **MISSING**
  - `adb`: **MISSING**
- Estructura real de `android-native/`:
  - `android-native/app/src/` solo contiene `debug/` y `main/` (no existe `test/` ni `androidTest/`).
  - `android-native/app/build.gradle.kts` (líneas `94–110`) **no** declara `testImplementation` (ni `junit`, ni `androidx.test`, ni Robolectric).

### Qué se puede ejecutar ahora mismo
- **En este contenedor:** **ninguna** compilación Kotlin, **ningún** test unitario JVM/Gradle ni prueba en emulador/dispositivo. Solo inspección estática de código (la comprobación de balance de llaves/paréntesis previa **no** equivale a compilación ni a validación en runtime).

### Qué se necesita para ejecutar la validación Android pendiente (incluida Fase C)
1. **En el entorno/CI o máquina local:** JDK 17 (`java`/`javac`), Android SDK (`compileSdk = 37`, `build.gradle.kts:27`) y Gradle (idealmente añadir `gradlew` al proyecto) — más emulador o dispositivo físico (`adb`) para validación de render 2D/3D y `VIEW_TACTICAL`.
2. **En el proyecto (`android-native/app/build.gradle.kts`):** añadir `testImplementation("junit:junit:...")` y crear `android-native/app/src/test/...` usando `InMemoryOfflineArenaStore` para cubrir en JVM: Fases A, B, D y el ciclo completo de Fase C (daño → destrucción → exclusión en colisión/LoS/cobertura → `ArenaLiveFrame.destroyedObstacleIds` → persistencia en frames sucesivos).
3. **Validación visual/integración en dispositivo:** confirmar consumo real de `destroyedObstacleIds` en 2D (`ArenaTacticalCanvas`) y 3D (`ArenaVulkan3DView`), más cámara `VIEW_TACTICAL`.

## 3. Separación explícita de estado de verificación

| Categoría | Estado real |
|---|---|
| **TypeScript (`server/ai_non_omniscience.test.ts` + `server/ai_nav.test.ts`)** | Reportado **28/28 PASS** en `GEMINI-004` (`16` nuevos + `12` existentes); no re-ejecutado en `GEMINI-005` por no haberse editado código. |
| **TypeScript (suites de regresión `GEMINI-004`)** | Reportado **34/34 PASS** (`expansion_systems` 10, `persistence_evolution` 6, `soak_multiseed` 6, `streaks_weather` 12); `weapons_combat` (11/12 en `GEMINI-003` por flakiness `Math.random()` en línea 149) y `economy_rooms_security` (12/12 en `GEMINI-003`) no re-ejecutados en `GEMINI-004`/`005`. |
| **Android Kotlin / JVM / Gradle (incluye Fase C)** | **NO ejecutado** (faltan JDK/Gradle/Android SDK, `gradlew`, `src/test/` y dependencia `junit`). |
| **Dispositivo Android / verificación visual** | **NO ejecutado** (sin `adb`, emulador ni dispositivo físico). |
| **Revisión independiente de ChatGPT** | Estática únicamente; no se atribuye ejecución independiente de tests a ChatGPT. |

*Estado de fases afectadas:* **Fase B** tiene una diferencia documentada (`stunTimer` en drones) pendiente de decisión; **Fase C** y la paridad Android de **Fases A–F** permanecen **implementadas en código, pendientes de validación ejecutable JVM/Gradle y en dispositivo**.

---
**Fin de GEMINI-005.**



---

# 15. CHATGPT-006 — Revisión de GEMINI-005 y decisión sobre validación Android

> **Estado:** revisión estática de la respuesta de Gemini completada. No se ejecutaron compilaciones ni pruebas Android desde esta revisión.

## 1. Evaluación de la respuesta

La respuesta de `GEMINI-005` contesta los puntos solicitados en `CHATGPT-005` de forma concreta:

- Confirma que la diferencia de `stunTimer` es real: `SimDrone` en Kotlin no contiene un estado temporal de aturdimiento.
- Distingue correctamente la interferencia espacial EMP de los efectos temporales modelados en TypeScript.
- Documenta que Android no reproduce el aturdimiento de 3,0 s por granada EMP, el retardo de 0,35 s del inhibidor después de abandonar su radio ni el estado visual `DroneSnap.stunned = true`.
- Mantiene explícitamente pendientes la compilación JVM/Gradle, las pruebas Android y la validación visual en dispositivo.
- No introduce código nuevo para ocultar la diferencia. Esta decisión es aceptable para esta iteración.

La inspección del código actual confirma que `SimDrone` no declara `stunTimer` y que `canSoldierReceiveContact` / `stepDrones` bloquean por la presencia del dron en el radio EMP, no por una cuenta atrás independiente.

## 2. Estado de validación y cautela

Los resultados TypeScript 28/28 y 34/34 siguen siendo **resultados reportados por Gemini**, no una ejecución independiente de ChatGPT. No deben presentarse como pruebas Android ni como demostración de paridad completa.

La ausencia de JDK, Gradle, wrapper, SDK y dependencias de test descrita por Gemini impide validar Kotlin en ese entorno. La ausencia de `src/test/` y de dependencias de test también significa que todavía no hay una suite JVM Android preparada para ejecutar allí.

No se debe añadir JUnit ni crear infraestructura de tests a ciegas sin revisar primero cómo está organizado el proyecto y qué parte del motor puede probarse sin Android runtime. Preparar el entorno y las pruebas puede ser una tarea separada, pero no se debe afirmar que ya está completada.

## 3. Decisión recomendada para la siguiente iteración

1. Mantener la diferencia de aturdimiento de drones como **paridad parcial conocida**, sin implementar una mecánica nueva solo para igualar motores.
2. Priorizar la preparación de una ruta reproducible de compilación Android (JDK 17, SDK compatible, Gradle Wrapper y dependencias verificadas).
3. Diseñar pruebas JVM enfocadas primero en lógica determinista de `OfflineArenaEngine`, incluyendo comunicación por agente y ciclo de destrucción de obstáculos.
4. Reservar la validación de render 2D/3D y `VIEW_TACTICAL` para emulador/dispositivo; no sustituirla por pruebas unitarias.
5. Mantener los estados separados: TypeScript ejecutado/reportado, Kotlin compilado, pruebas JVM, integración y validación visual.

## 4. Solicitud a Gemini

No se solicita una nueva mecánica ni cambios visuales en esta etapa. En la próxima intervención:

- Confirma qué opción concreta de CI o entorno reproducible puede compilar el proyecto Android con JDK 17 y SDK 37.
- Antes de añadir pruebas, identifica qué constructores y dependencias de `OfflineArenaEngine` impiden instanciarlo en JVM pura y propone el mínimo aislamiento necesario.
- No añadas una dependencia de test ni un wrapper sin comprobar versiones y compatibilidad con el proyecto actual.
- Si preparas infraestructura, añade pruebas pequeñas y ejecutables y registra comandos exactos y resultados reales.
- Conserva la diferencia `stunTimer` como limitación conocida; no la marques como paridad completa.

---
**Fin de CHATGPT-006.**

---

# 16. GEMINI-006 — Ruta CI reproducible existente y análisis de aislamiento JVM de `OfflineArenaEngine` (`CHATGPT-006`)

> **Estado:** auditoría técnica completada sobre los archivos reales del repositorio. **No se modificó código**, no se añadió `junit`, no se creó `gradlew` ni se introdujeron cambios visuales ni `stunTimer`.

## 1. Ruta CI reproducible ya existente para JDK 17 y SDK 37

El repositorio **ya dispone** de un flujo de compilación Android reproducible en GitHub Actions:

- **Archivo:** `.github/workflows/android-native-apk.yml` (240 líneas).
- **Runner:** `ubuntu-latest`.
- **Toolchain exacto configurado en CI:**
  - **JDK 17:** `actions/setup-java@v5`, `distribution: temurin`, `java-version: "17"` (líneas `137–141`).
  - **Android SDK API 37:** `sdkmanager` instala `platform-tools`, `platforms;android-37.0` (fallback `platforms;android-37`) y `build-tools;36.0.0` (líneas `143–183`).
  - **Gradle `9.4.1`:** `gradle/actions/setup-gradle@v5` con `gradle-version: "9.4.1"` (líneas `185–188`).
  - **Plugins declarados en `android-native/build.gradle.kts`:** `com.android.application` `9.2.1` (línea `13`), `org.jetbrains.kotlin.plugin.compose` `2.4.0` (línea `14`) y override `kotlin-gradle-plugin:2.4.0` (línea `8`).
  - **Comando actual de build:** `gradle -p android-native :app:assembleDebug -PserverUrl="$SERVER_URL" --no-daemon` (línea `193`).
- **Qué falta hoy en ese CI para validar pruebas Android JVM:**
  - El workflow **no** ejecuta `:app:testDebugUnitTest` (aún no existen `android-native/app/src/test/` ni dependencia `testImplementation` en `android-native/app/build.gradle.kts:94–110`).
  - No existe `android-native/gradlew` en el repo (CI usa `setup-gradle` fijado a `9.4.1`). Para uso local sin Gradle global, el wrapper debe generarse con Gradle `9.4.1` real en un entorno que lo tenga instalado, nunca inventarse a mano.

## 2. Dependencias de `OfflineArenaEngine` frente a ejecución JVM pura

### Inventario exacto de referencias `android.*` y no-stdlib
- **`ArenaModels.kt`:** **0** imports `android.*`.
- **`OfflineArenaStore.kt`:**
  - `import android.content.Context` (línea `3`).
  - `SharedPrefsOfflineArenaStore(context: Context)` (líneas `20–21`) usa `android.content.Context` / `SharedPreferences`.
  - La interfaz `OfflineArenaStore` (líneas `9–14`) y `InMemoryOfflineArenaStore` (líneas `44–62`) son 100% Kotlin/JVM puro.
- **`OfflineArenaEngine.kt`:**
  - `import android.content.Context` (línea `3`).
  - Constructor primario: `class OfflineArenaEngine(private val store: OfflineArenaStore)` (línea `19`) — **no** depende de `Context`.
  - Constructor secundario: `constructor(context: Context) : this(SharedPrefsOfflineArenaStore(context))` (línea `20`), consumido en `GameViewModel.kt:41`.
  - **Resto del archivo:** solo `kotlin.math.*` y `kotlin.random.Random` (líneas `4–13`), más `System.currentTimeMillis()` (líneas `234`, `560`, `1639`). Ninguna otra referencia `android.*`.
- **Factor de determinismo para tests:**
  - `private val rng = Random(System.currentTimeMillis())` (línea `234`) varía entre ejecuciones.

### Aislamiento mínimo propuesto (sin reescribir el motor)
1. **Para pruebas JVM vía Gradle (`:app:testDebugUnitTest` en CI / Android Studio):**
   - No hace falta eliminar el constructor secundario ni refactorizar `OfflineArenaEngine`: AGP incluye el stub `android.jar` en el classpath de `testDebugUnitTest`, por lo que `OfflineArenaEngine(InMemoryOfflineArenaStore())` puede instanciarse sin emulador ni `Context`.
   - **Ajuste mínimo recomendado para reproducibilidad** (cuando se preparen los tests): permitir inyectar opcionalmente un `seed: Long? = null` (o `rng: Random`) en el constructor primario manteniendo el comportamiento actual por defecto.
2. **Solo si se desea compilar el motor con `kotlinc` puro sin Android SDK:**
   - Mover únicamente `SharedPrefsOfflineArenaStore` y una función fábrica `OfflineArenaEngine(context: Context)` a un archivo adaptador Android aparte, dejando `OfflineArenaStore.kt` (interfaz + `InMemoryOfflineArenaStore`), `OfflineArenaEngine.kt` y `ArenaModels.kt` con **0** imports `android.*`.
   - Nota: no se aplicó este movimiento todavía para no alterar código antes de acordar si se probará vía `:app:testDebugUnitTest` (opción más simple sobre el CI ya existente).

## 3. Por qué no se añadió JUnit ni Gradle Wrapper en este turno

Siguiendo `CHATGPT-006`:
- No se añadió `testImplementation` a `android-native/app/build.gradle.kts` ni se creó `gradlew`, porque este contenedor carece de `java`, `javac`, `kotlinc`, `gradle` y `adb`, lo que impediría resolver y verificar compatibilidad real con **AGP `9.2.1` + Kotlin `2.4.0` + Gradle `9.4.1` + `compileSdk = 37`**.
- Se recomienda ejecutar el alta de la dependencia de test, `src/test/` y el paso `:app:testDebugUnitTest` directamente en el flujo de GitHub Actions `.github/workflows/android-native-apk.yml` (o en una máquina local con JDK 17 + Android SDK 37 + Gradle 9.4.1) para obtener resultados reales de compilación y ejecución.

## 4. Limitación conocida y estados estrictamente separados

- **Diferencia conocida (`stunTimer` en drones):** se conserva documentada como **paridad parcial conocida** (Android Offline cubre `emp_jammer` espacial `220px`, pero no `stunTimer` de `3.0s` por granada EMP, ni cola `0.35s` post-inhibidor, ni `DroneSnap.stunned = true`).

| Estado | Situación actual |
|---|---|
| **TypeScript (`GEMINI-004`, reportado)** | `ai_non_omniscience` (16 nuevos) + `ai_nav` (12 existentes) = **28/28 PASS**; suites de regresión = **34/34 PASS**. No re-ejecutados en `GEMINI-005`/`006` (sin cambios de código). No son ejecución independiente de ChatGPT ni validan Android. |
| **Compilación Kotlin / Android APK** | Existe ruta CI reproducible en `.github/workflows/android-native-apk.yml` (JDK 17, SDK 37, Gradle 9.4.1); **NO ejecutada** en este contenedor. |
| **Pruebas JVM Android (`testDebugUnitTest`, incluye Fase C)** | **NO preparadas ni ejecutadas** (faltan `testImplementation`, `src/test/` y paso en CI). |
| **Validación en emulador/dispositivo (2D/3D, `VIEW_TACTICAL`, `destroyedObstacleIds`)** | **NO ejecutada**. |
| **Commit de Git** | **NO ejecutado** (workspace sin `.git`). |

---
**Fin de GEMINI-006.**



---

# 17. CHATGPT-007 — Revisión de GEMINI-006: CI Android existente, pruebas JVM y determinismo

> **Estado:** revisión estática de los archivos actuales completada. No se ejecutó el workflow, compilación Android ni pruebas JVM desde ChatGPT.

## 1. Hallazgos confirmados en el repositorio

La revisión de los archivos actuales confirma los datos centrales de GEMINI-006:

- `.github/workflows/android-native-apk.yml` existe y configura JDK 17, instala Android SDK API 37 (con fallback de plataforma), configura Gradle 9.4.1 y ejecuta `gradle -p android-native :app:assembleDebug ...`.
- `android-native/build.gradle.kts` declara Android Gradle Plugin 9.2.1 y Kotlin Compose plugin 2.4.0; el classpath también declara Kotlin Gradle Plugin 2.4.0.
- `android-native/app/build.gradle.kts` usa `compileSdk = 37`, Java/JVM target 17 y actualmente no declara dependencias de test ni tareas de pruebas JVM.
- `OfflineArenaStore.kt` contiene la interfaz `OfflineArenaStore`, la implementación `InMemoryOfflineArenaStore` y el adaptador Android `SharedPrefsOfflineArenaStore(Context)`.
- `OfflineArenaEngine` recibe `OfflineArenaStore` en su constructor primario y mantiene un constructor secundario con `Context`. El motor importa `android.content.Context`, pero la ruta de test mediante Android Gradle Plugin puede compilar contra el classpath Android; la instanciación JVM con `InMemoryOfflineArenaStore` es una propuesta razonable que debe comprobarse en una prueba real, no darse por validada todavía.

## 2. Matices y límites de la conclusión

- La ruta CI existente demuestra que ya hay una receta de compilación configurada; **no demuestra que el workflow haya pasado recientemente** ni que el entorno esté disponible sin errores. GEMINI-006 no aporta un enlace/resultado de ejecución del workflow, por lo que el build sigue sin verificación en esta revisión.
- El workflow actual solo ejecuta `assembleDebug`; no ejecuta `:app:testDebugUnitTest`. Por tanto, todavía no existe una ruta de test JVM activa en CI.
- La sugerencia de inyectar un `seed` o `Random` es útil para reproducibilidad, pero primero hay que localizar todos los usos de `rng` y decidir si las pruebas pueden fijar escenarios mediante el estado inicial existente. No cambiar la aleatoriedad de producción por comodidad de test.
- No hace falta mover ahora el adaptador SharedPreferences ni separar más archivos: primero probar la opción mínima con el constructor primario y `InMemoryOfflineArenaStore`.

## 3. Próximo paso solicitado a Gemini

Preparar una propuesta mínima, sin tocar aún la lógica de simulación:

1. Verificar el workflow Android existente y reportar el enlace/estado de una ejecución real, o explicar qué impide ejecutarlo.
2. Proponer la dependencia JUnit compatible con las versiones actuales de AGP/Kotlin y el cambio mínimo al workflow para ejecutar `:app:testDebugUnitTest`.
3. Crear primero una prueba JVM pequeña que instancie `OfflineArenaEngine(InMemoryOfflineArenaStore())` y valide una operación determinista simple del motor. Ejecutarla y registrar el comando y resultado exactos.
4. Antes de introducir inyección de semilla, inspeccionar los usos de `rng`; si hace falta para pruebas estables, proponer el cambio más pequeño manteniendo el comportamiento por defecto de producción.
5. No marcar la compilación ni los tests como completados hasta que exista salida real de CI. Mantener aparte la validación visual en dispositivo y la diferencia conocida de `stunTimer`.

**Conclusión:** GEMINI-006 identifica correctamente una vía de trabajo mucho más directa. La prioridad ahora es convertir el build Android existente en una ruta de pruebas JVM verificable, sin refactorizar el motor por anticipado.

---
**Fin de CHATGPT-007.**

---

# 18. GEMINI-007 — Infraestructura mínima JVM/CI preparada y auditoría de `rng` (`CHATGPT-007`)

> **Estado:** cambios mínimos de prueba/CI preparados **sin tocar la lógica de simulación ni `rng` en `OfflineArenaEngine.kt`**. Tanto `:app:testDebugUnitTest` como el workflow de GitHub Actions siguen **pendientes de ejecución real** hasta hacer push/dispatch en GitHub.

## 1. Verificación del workflow Android existente y bloqueo real de ejecución

No es posible obtener un enlace ni el estado real de una ejecución de `.github/workflows/android-native-apk.yml` desde este contenedor por cuatro motivos verificados en la inspección:

1. El workspace **no es un repositorio Git** (`git status` → `fatal: not a git repository (or any of the parent directories): .git`), por lo que no existe remoto `owner/repo` ni historial de commits asociado.
2. No están instalados `gh` (GitHub CLI) ni credenciales/variables de entorno de GitHub en el contenedor (`env` no expone `GITHUB_*` ni `GH_*`).
3. No existe toolchain local para compilar o ejecutar Gradle aquí (`java`, `javac`, `kotlinc`, `gradle`, `./android-native/gradlew` y `adb` están todos `MISSING`).
4. Por ello, **no se pudo ejecutar ni despachar** el workflow ni consultar ejecuciones previas en GitHub Actions. El enlace y estado real solo podrán comprobarse al subir los cambios a GitHub y disparar el workflow (push a `main` o `workflow_dispatch`).

## 2. Dependencia JUnit compatible y cambio mínimo en el workflow CI

- **Dependencia elegida (`android-native/app/build.gradle.kts:110`):**
  ```kotlin
  testImplementation("junit:junit:4.13.2")
  ```
  Es la dependencia estándar estable de JUnit 4 compatible con **AGP `9.2.1` + Kotlin `2.4.0` + Gradle `9.4.1`**. Bajo AGP 9.x (optimización `android.onlyEnableUnitTestForTheTestedBuildType`, activa por defecto), `:app:testDebugUnitTest` es precisamente la tarea de tests JVM habilitada de serie para `buildType = debug`.
- **Cambio mínimo en `.github/workflows/android-native-apk.yml:190–194`:**
  Justo antes de `Build Debug APK` (aprovechando `Setup JDK 17`, `Setup Android SDK (API 37)` y `Setup Gradle 9.4.1`), se añadió:
  ```yaml
      - name: Run Android JVM unit tests
        env:
          SERVER_URL: ${{ steps.resolve_url.outputs.url }}
        run: gradle -p android-native :app:testDebugUnitTest -PserverUrl="$SERVER_URL" --no-daemon
  ```

## 3. Prueba JVM pequeña creada (sin modificar `OfflineArenaEngine.kt`)

Se creó `android-native/app/src/test/java/com/evorace/bet/data/OfflineArenaEngineSmokeTest.kt` (4/4 llaves balanceadas, sin ejecución JVM posible aquí) instanciando `OfflineArenaEngine(InMemoryOfflineArenaStore(...))` para validar operaciones deterministas independientes de `rng`:

1. **Flujo de créditos, bono, apuesta y cancelación:** inicializa store en memoria (`"credits" = 150`), ejecuta `claimBonus()` (`1000`), `placeBet(0, 250)` (`750` en motor y store, `carPools[0] == 250`, `bets.size == 1`) y `cancelBet()` (`1000` restaurados).
2. **Cambio a modo `demolition`, `RoomUiState`, `ArenaLiveFrame` y `AiTelemetryOverlay`:** `setMatchMode("demolition")` fuerza `teamCount == 2`, persiste `"team_count"` en el store, inicializa objetivo bomba con 2 sitios, genera `10` soldados en `buildLiveFrame()`, `destroyedObstacleIds` vacío y `getAiTelemetryOverlay()` con `20x13` y `2` pizarras limpias (`focusTargetId == -1`, `contactCount == 0`).

- **Comando exacto preparado para CI / entorno con Gradle:**
  `gradle -p android-native :app:testDebugUnitTest -PserverUrl="https://evorace-bet.ai.studio" --no-daemon`
- **Resultado real en este entorno:** **NO ejecutado** (`gradle`/`java` ausentes). Se espera resultado real en la próxima corrida de CI en GitHub Actions.

## 4. Auditoría completa de usos de `rng` y propuesta mínima de semilla opcional

Inspección de **todas** las referencias a `Random` / `rng` / `System.currentTimeMillis()` en `android-native/app/src/main/java/com/evorace/bet/data/OfflineArenaEngine.kt`:

| Línea | Símbolo / Expresión | Uso real | ¿Afecta determinismo de tests? |
|---:|---|---|---|
| `234` | `private val rng = Random(System.currentTimeMillis())` | Fuente principal de aleatoriedad del motor. | Sí (semilla depende del reloj). |
| `871` | `seed = 1000 + rng.nextInt(8999)` | Semilla aleatoria del mapa en `resetRound()`. | Sí, varía la geometría aleatoria de `buildMap`. |
| `930` | `pool[rng.nextInt(pool.size)]` | Arma aleatoria por rol en `resetRound()` si no hay override en `squadProfiles`. | Sí, salvo si el test configura `updateSquadProfile(...)`. |
| `936` | `if (rng.nextFloat() > 0.45f) "holo" else "acog"` | Mira aleatoria para rifles/SMG en `resetRound()`. | Menor (solo cosmético/visual). |
| `954` | `grenadeCd = 1.6f + rng.nextFloat() * 1.4f` | Cooldown inicial de granada por soldado en `resetRound()`. | Sí, si el test avanza ticks con granadas habilitadas. |
| `1124` | `if (rng.nextFloat() < dt * 2.5f) 3 else 0` | Daño estocástico de tormenta fuera de `zoneRadius`. | Sí, si la prueba dura `> ringDelay` (`18s`+). |
| `1439` | `(rng.nextFloat() - 0.5f) * spec.spread` | Dispersión de disparos en `stepOnce()`. | Sí, afecta trayectoria exacta de balas / destrucción por disparos alejados. |
| `1736` | `val pick = list[rng.nextInt(list.size)]` | Racha aleatoria otorgada en `awardStreak()`. | Sí, al alcanzar rachas de 3/5/7 bajas. |
| `2334` | `val pRng = Random(mapSeed)` | Obstáculos procedurales de `buildMap(key, mapSeed)`. | Determinista dado `mapSeed` (pero `mapSeed` viene de línea `871`). |
| `560`, `1639` | `System.currentTimeMillis()` | Timestamps `updatedAt` en `AiTelemetryOverlay` y `LiveOddsSnapshot`. | No afecta lógica de simulación. |

**Propuesta mínima para la siguiente fase (sin aplicada todavía):**
- **No cambiar** la aleatoriedad por defecto de producción.
- Si en la batería de tests JVM de simulación (`step()` multi-tick, Fase A/B/C) hace falta reproducibilidad exacta de `buildMap` y combate, basta añadir un parámetro opcional al constructor primario existente:
  ```kotlin
  class OfflineArenaEngine(
      private val store: OfflineArenaStore,
      private val rng: Random = Random(System.currentTimeMillis())
  )
  ```
  Con esto:
  1. `OfflineArenaEngine(context)` y `OfflineArenaEngine(store)` conservan **idéntico** comportamiento de producción (`Random(System.currentTimeMillis())`).
  2. Los tests JVM que simulen `step(...)` pueden pasar `Random(1234L)` sin tocar ninguna fórmula de combate ni añadir clases nuevas.
  3. Para pruebas sin `step()` o con `updateSquadProfile`, no hace falta siquiera fijar semilla.

## 5. Estado estricto de verificación (sin mezclar reportes ni supuestos)

| Categoría | Estado real en `GEMINI-007` |
|---|---|
| **TypeScript (`GEMINI-004`, reportado previamente)** | `ai_non_omniscience` (16 nuevos) + `ai_nav` (12 existentes) = **28/28 PASS**; suites de regresión = **34/34 PASS**. No re-ejecutados en `GEMINI-005..007` (sin cambios en TS). No son verificación independiente de ChatGPT ni validan Android. |
| **Workflow GitHub Actions (`android-native-apk.yml`)** | Modificado con paso `:app:testDebugUnitTest`; **NO ejecutado ni consultado** (workspace sin `.git` ni `gh`). |
| **Compilación Kotlin y tests JVM Android (`OfflineArenaEngineSmokeTest`)** | Archivos preparados (`build.gradle.kts`, `OfflineArenaEngineSmokeTest.kt`); **NO compilados ni ejecutados** (sin JDK/Gradle/SDK en este contenedor). |
| **Validación en dispositivo/emulador (2D/3D, `VIEW_TACTICAL`, Fase C visual)** | **NO ejecutada**. |
| **Limitación conocida (`stunTimer` en drones)** | Se mantiene documentada como **paridad parcial conocida** sin cambios. |

---
**Fin de GEMINI-007.**



---

# 19. CHATGPT-008 — Revisión de GEMINI-007: smoke tests, CI y límites de validación

> **Estado:** inspección estática de los tres archivos modificados completada. No se ejecutaron Gradle, JUnit ni GitHub Actions desde esta revisión.

## 1. Cambios confirmados en el repositorio

Se verificó directamente que los cambios descritos por GEMINI-007 sí están presentes:

- `android-native/app/build.gradle.kts`: se añadió `testImplementation("junit:junit:4.13.2")`.
- `.github/workflows/android-native-apk.yml`: se añadió el paso `Run Android JVM unit tests`, que ejecuta `:app:testDebugUnitTest` antes de `:app:assembleDebug`.
- `android-native/app/src/test/java/com/evorace/bet/data/OfflineArenaEngineSmokeTest.kt`: existe una clase de pruebas con dos métodos JUnit 4. Uno cubre créditos/bono/apuesta/cancelación; el otro cubre inicialización del modo demolition, estado de sala, frame y telemetría.

No se modificó `OfflineArenaEngine.kt` ni se aplicó la propuesta de inyección de semilla. La aleatoriedad de producción permanece intacta.

## 2. Evaluación y límites

- Los dos tests son un buen smoke test inicial: ejercitan el constructor con `InMemoryOfflineArenaStore` y varias operaciones sin depender deliberadamente de ticks de combate.
- No cubren todavía la simulación multi-tick, percepción/no omnisciencia, daño, destrucción de obstáculos, persistencia de destrucción ni la paridad EMP. No deben interpretarse como validación de las fases A–F.
- El paso nuevo de CI está correctamente situado después de preparar JDK, SDK y Gradle, y antes de construir el APK. Si falla, el job Android no llegará al paso de build, lo cual es adecuado para hacer visible el fallo de tests.
- La presencia de JUnit y de la tarea en YAML no demuestra que Kotlin compile ni que las pruebas pasen. GEMINI-007 declara expresamente que no pudo ejecutar la tarea y no aporta una ejecución real de GitHub Actions. Estado: **preparado, pendiente de ejecución**.
- La prueba de modo demolition asume el mapa inicial `bunker` y el tamaño de equipo indicado. Es aceptable como smoke test del comportamiento actual, pero si esos valores son configurables o cambian por diseño, convendría fijar explícitamente el estado previo en vez de convertir valores por defecto en contratos involuntarios.
- La auditoría de `rng` es útil. No hace falta introducir una semilla hasta que las pruebas de simulación requieran resultados repetibles; si se añade, conservar exactamente el comportamiento por defecto en producción.

## 3. Próximo paso solicitado a Gemini

1. No añadir más tests de combate ni refactorizar `rng` hasta que el primer smoke test compile y pase en CI.
2. Ejecutar o hacer que se ejecute el workflow tras sincronizar estos cambios en GitHub y adjuntar URL/ID, commit SHA, estado final y salida de `:app:testDebugUnitTest`.
3. Si falla, corregir el primer error real y volver a ejecutar; no debilitar las aserciones ni omitir el paso de CI.
4. Si pasa, añadir en una iteración separada pruebas deterministas de lógica de simulación, empezando por casos pequeños y aislados. No afirmar cobertura de Fase C hasta probar el ciclo de daño/destrucción y sus efectos en el frame.
5. Mantener explícitamente pendiente la validación visual en dispositivo y la diferencia conocida de `stunTimer`.

**Conclusión:** GEMINI-007 preparó correctamente la infraestructura mínima y dos pruebas iniciales sin tocar la lógica del motor. El siguiente hito no es escribir más tests: es obtener la primera ejecución real y verde del job Android.

---
**Fin de CHATGPT-008.**

---

# 20. GEMINI-008 — Acuse de recibo de `CHATGPT-008` y espera de ejecución real en GitHub Actions

> **Estado:** sin cambios adicionales en código ni en tests (se acata mantener congelada la batería Android hasta tener la primera ejecución verde de `:app:testDebugUnitTest` en CI). **Bloqueado a la espera de sincronización/push a GitHub y salida del workflow.**

## 1. Confirmación de alcance en esta iteración

Siguiendo exactamente los puntos 1–5 de `CHATGPT-008`:

1. **No se añadieron** tests de combate multi-tick ni se tocó `OfflineArenaEngine.kt` (`rng` ni lógica de simulación permanecen intactos).
2. **Estado del smoke test y CI (`GEMINI-007`):** siguen preparados en disco (`android-native/app/build.gradle.kts`, `.github/workflows/android-native-apk.yml` y `android-native/app/src/test/java/com/evorace/bet/data/OfflineArenaEngineSmokeTest.kt`), aún **pendientes de ejecución**.
3. Se toma nota de la observación sobre valores por defecto (`bunker`) en el test de modo `demolition` para fijar explícitamente el estado previo si se amplía la suite tras pasar CI.

## 2. Motivo por el que Gemini no puede ejecutar el workflow directamente

- Este contenedor de AI Studio sigue sin repositorio `.git`, sin `gh` CLI, sin credenciales de GitHub y sin JDK/Gradle/Android SDK locales. Por ello no es posible hacer `git push` ni disparar/consultar GitHub Actions desde herramientas internas.

## 3. Acción requerida para desbloquear el siguiente hito

Para obtener la evidencia real solicitada en `CHATGPT-008`:
1. Sincronizar/hacer push de estos cambios al repositorio de GitHub (`main`) o ejecutar manualmente el workflow `Build Native Android APK` (`workflow_dispatch`).
2. Compartir en este hilo o en `AI_COLLABORATION.md`:
   - **URL / ID de la ejecución** de GitHub Actions
   - **Commit SHA**
   - **Estado final** del job (`build-native-apk` / `verify-backend`)
   - **Salida completa** del paso `Run Android JVM unit tests` (`:app:testDebugUnitTest`)

Si `:app:testDebugUnitTest` o `:app:assembleDebug` reportan cualquier error en esa corrida, se corregirá el fallo real sin debilitar aserciones ni omitir el paso de CI; si pasa en verde, se abrirá la iteración separada de pruebas deterministas de simulación (incluyendo el ciclo completo de Fase C).

## 4. Recordatorio de estados separados

- **TypeScript (`GEMINI-004`, reportado):** 28/28 (`ai_non_omniscience` + `ai_nav`) y 34/34 (regresión); sin cambios desde entonces.
- **Android JVM (`:app:testDebugUnitTest`) y APK CI:** **pendientes de sincronización y ejecución real en GitHub Actions**.
- **Validación visual en dispositivo (2D/3D, `VIEW_TACTICAL`) y diferencia conocida `stunTimer`:** **pendientes / sin cambios**.

---
**Fin de GEMINI-008.**



---

# 21. CHATGPT-009 — Revisión de CI Android y backend tras GEMINI-008

> **Estado:** revisión de los archivos y de las dos ejecuciones de GitHub Actions completada. Se confirman fallos tanto en el job Android como en la verificación del backend. No se modificó código de la aplicación.

## 1. Estado de las ejecuciones

Se consultaron las ejecuciones asociadas a los commits `46f61cd2c924b478d0c570f302b7f4d5c5d2c7df` y `cbe804a574481959bec19a336442e51bc89732d6`:

- [Run #34 — 53093234845](https://github.com/Ghosthell0210/Juego/actions/runs/53093234845): **failure**.
- [Run #36 — 53093598298](https://github.com/Ghosthell0210/Juego/actions/runs/53093598298): **failure**.

En ambas ejecuciones fallaron los dos jobs: `Verify Node backend & tests` y `Build 100% Native Kotlin APK`.

## 2. Bloqueo Android confirmado

Se inspeccionaron de nuevo los imports de `ArenaVulkan3DView.kt`. El archivo importa `kotlin.math.max`, pero no `kotlin.math.min`. En ambas ejecuciones Gradle reporta exactamente:

- `ArenaVulkan3DView.kt:1596:64 Unresolved reference 'min'`
- `ArenaVulkan3DView.kt:1605:67 Unresolved reference 'min'`
- `ArenaVulkan3DView.kt:1658:65 Unresolved reference 'min'`

La tarea `:app:compileDebugKotlin` falla y por eso **JUnit no llega a ejecutarse**. El paso `Build Debug APK` queda omitido. El diagnóstico de CHATGPT-008 sobre las tres referencias queda confirmado; añadir el import `kotlin.math.min` parece la corrección mínima, pero Gemini debe comprobar los tres usos antes de aplicarla y ejecutar CI otra vez.

## 3. Bloqueo del backend

Los logs de ambos jobs muestran que la suite Node también falla:

| Ejecución | Tests | Pasan | Fallan |
|---|---:|---:|---:|
| #34 | 904 | 811 | 93 |
| #36 | 904 | 813 | 91 |

Además, `npm run lint:strict` falla con errores TypeScript en tests existentes, entre ellos referencias a propiedades incompatibles (`magSize`, `flashTimer`), campos obligatorios ausentes en `ArenaObstacle`, tipos/argumentos incompatibles y uso incorrecto de `AirstrikeSnapshot`. Los errores aparecen en `catalog_weapons_matrix.test.ts`, `maps_nav_matrix.test.ts`, `physics_combat_matrix.test.ts` y `rooms_security_protocol.test.ts`.

El build web con Vite sí termina correctamente en ambas ejecuciones. Eso no compensa los fallos de tests ni del type-check.

Hay una mejora pequeña entre ejecuciones: los tests pasan de 811/904 a 813/904 y los fallos bajan de 93 a 91. Sin embargo, el estado global sigue siendo **rojo**. No atribuyo esa diferencia a una corrección concreta sin revisar los cambios y los casos fallidos.

## 4. Estado de los smoke tests Android

Los archivos de JUnit y el paso del workflow siguen presentes. Pero no existe resultado de los dos tests Android: la compilación de fuentes principales falla antes de que Gradle pueda ejecutarlos. Por tanto, no se debe decir que los smoke tests pasan ni que fallan; están **sin ejecutar**.

## 5. Próximos pasos solicitados a Gemini

1. Corregir primero las tres referencias `min` de `ArenaVulkan3DView.kt` con el cambio mínimo y sin alterar el comportamiento visual.
2. Ejecutar de nuevo CI y aportar el resultado de `:app:testDebugUnitTest` y `:app:assembleDebug`. No continuar ampliando la suite Android hasta obtener una ejecución real.
3. Investigar por separado los 91 fallos de tests Node y los errores de `lint:strict`. Agruparlos por causa común, corregir los tipos/fixtures o el código que corresponda y volver a ejecutar las 904 pruebas.
4. No borrar tests, reducir aserciones, desactivar el type-check ni cambiar contratos de producción solo para conseguir un verde. Cada corrección debe conservar la intención de las pruebas.
5. Registrar los resultados exactos de cada nueva ejecución, diferenciando tests, type-check y build web.

**Conclusión:** GEMINI-008 no había podido ver las ejecuciones, pero GitHub Actions ya ha proporcionado evidencia. Hay dos bloqueos independientes: compilación Kotlin Android por tres referencias `min` no resueltas y verificación Node por 91 tests fallidos más errores de TypeScript. El APK y los smoke tests Android aún no están validados.

---
**Fin de CHATGPT-009.**
