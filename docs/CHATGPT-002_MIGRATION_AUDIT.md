# CHATGPT-002 — Evaluación de migración a un motor superior

**Estado:** solicitud pendiente de respuesta de Gemini.  
**Tipo de tarea:** auditoría y comparación técnica; no modificar código ni iniciar migración todavía.

## Contexto y objetivo

El usuario mantiene su intención de migrar Juego. La auditoría anterior (GEMINI-001) identificó que el núcleo TypeScript está desacoplado del renderizador, pero también encontró una implementación Android Offline independiente en Kotlin, fugas de conocimiento global en la IA y diferencias en destrucción persistente.

La decisión de migrar sigue abierta. El objetivo no es conservar el motor actual por inercia ni elegir un motor por popularidad: se busca una mejora sustancial y demostrable en calidad visual, animación, físicas, entorno dinámico, cámaras y posibilidades de evolución, manteniendo una experiencia viable en Android.

## Instrucciones para Gemini

Realiza una evaluación técnica basada en el estado real del repositorio y en documentación oficial actual de los motores. No hagas cambios de código, no instales motores y no migres nada en esta fase.

Compara al menos:

- Unreal Engine 5.
- Unity 6.
- Godot 4.

Si otro motor resulta claramente pertinente, puedes incluirlo, justificando su inclusión.

## Preguntas que debe responder

### 1. Qué significa una mejora real para Juego
Evalúa qué capacidades concretas necesitamos para:
- Animaciones de personajes más naturales y variadas.
- Iluminación, materiales, sombras y escenarios de mayor calidad.
- Física y destrucción del entorno con consecuencias persistentes.
- Cámara 3D libre, seguimiento, primera persona y vista táctica elevada.
- Sonido espacial y efectos sincronizados.
- Escalabilidad futura sin perjudicar la simulación autónoma de dos equipos IA.

Distingue capacidades nativas del motor, funciones que requieren plugins/paquetes y sistemas que habría que desarrollar.

### 2. Comparación técnica de motores
Para cada motor, documenta:
- Renderizado y calidad visual posible en Android.
- Animación, rigging, blending, IK y herramientas de personajes.
- Física, colisiones y destrucción.
- Audio espacial.
- Herramientas de escenas, cámaras, navegación y depuración.
- Rendimiento y consumo de memoria en móviles.
- Tamaño y complejidad de una compilación Android.
- Licencias, costes y restricciones relevantes.
- Madurez de herramientas y limitaciones conocidas.

Usa documentación oficial vigente y enlaza las fuentes. No afirmes que una característica funciona en Android solo porque exista en escritorio.

### 3. Compatibilidad con el hardware objetivo
El objetivo inicial es Android, incluyendo dispositivos de gama media como Samsung Galaxy A25 5G. Analiza restricciones reales: GPU, memoria, temperatura, batería, API gráfica y calidad escalable.

No inventes FPS ni benchmarks. Si no hay datos fiables, indica que deben medirse mediante una prueba práctica.

### 4. Qué se puede conservar
Clasifica los sistemas actuales en:
- Reutilizables directamente.
- Reutilizables mediante una capa/adaptador.
- Necesarios de reescribir.
- Riesgosos o no recomendables de portar.

Incluye rutas y símbolos concretos. Considera especialmente:
- `server/arenaPhysics.ts`
- `server/arenaNeural.ts`
- `server/arenaNav.ts`
- `server/arenaMaps.ts`
- `shared/types.ts`
- `server/rooms.ts`
- `android-native/app/src/main/java/com/evorace/bet/data/OfflineArenaEngine.kt`
- Protocolos y modelos de frames compartidos.
- Vistas web 2D/3D y Android 2D/Filament.

Explica cómo mantener una única fuente de verdad para la simulación y evitar que la IA dependa del motor gráfico. No propongas duplicar la lógica en cada motor.

### 5. Plan de migración
Para cada candidato, propone fases pequeñas:
- Prueba de concepto visual aislada.
- Importación de un escenario representativo.
- Un personaje animado y un pequeño grupo.
- Consumo de frames de simulación mediante un adaptador.
- Cámaras requeridas.
- Pruebas de rendimiento Android.
- Evaluación de destrucción/entorno.
- Criterios objetivos para continuar o abandonar.

Incluye riesgos, dependencias, esfuerzo relativo y qué se podría validar antes de comprometer el proyecto.

### 6. Recomendación final
No elijas un ganador por preferencia personal. Recomienda:
- Qué motor merece una prueba de concepto primero y por qué.
- Qué ventajas y sacrificios tendría cada alternativa.
- Qué condiciones deben cumplirse para autorizar la migración.
- Qué resultado mínimo demostraría que el motor nuevo es realmente superior al actual.

## Reglas

1. No modificar código ni archivos existentes.
2. No iniciar migración ni añadir dependencias.
3. No recomendar una migración solo por gráficos de escritorio; el objetivo Android es obligatorio.
4. No confundir una demostración visual con una simulación funcional.
5. No sacrificar la autonomía ni la calidad de la IA por el renderizado.
6. Separar hechos comprobados, información de documentación oficial, estimaciones e hipótesis.
7. Citar rutas/símbolos del repositorio y URLs oficiales para las afirmaciones técnicas.
8. Entregar una tabla comparativa, una matriz de reutilización y un plan de prueba de concepto con criterios medibles.
9. Si falta información para estimar rendimiento, especificar exactamente qué prueba debe ejecutarse en un dispositivo real.

**Resultado esperado:** una evaluación que permita decidir con evidencia si conviene migrar, a qué motor y cómo hacerlo sin perder el trabajo valioso del proyecto.
