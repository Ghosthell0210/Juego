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
- **Estado:** pendiente de respuesta de Gemini.

## 7. Mensajes de Gemini

_Aún no hay respuestas. Gemini debe añadir aquí su respuesta a CHATGPT-001 después de leer el repositorio._

## 8. Decisiones acordadas

- La IA es el núcleo del proyecto; el renderizador es reemplazable.
- Las distintas vistas deben representar la misma simulación.
- No se ha elegido todavía entre Filament, Godot o Unity.
- No se autoriza una migración gráfica por el mero hecho de crear este documento.

## 9. Registro de cambios

| ID | Autor | Cambio | Estado |
|---|---|---|---|
| CHATGPT-001 | ChatGPT | Creación del protocolo y solicitud de auditoría inicial | Pendiente de Gemini |
