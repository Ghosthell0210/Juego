# CHATGPT-003 — Corrección de IA, paridad de simulación y mejoras visuales

> **Tipo:** solicitud de implementación para Gemini (Google AI Studio).  
> **Estado:** pendiente de ejecución.  
> **Alcance:** mejorar el motor y las vistas actuales. **No migrar de motor** ni iniciar una reescritura general.  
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