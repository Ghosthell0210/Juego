# Registro de Recursos de Audio y Licencias — EvoRace Bet

Este archivo documenta **cada recurso de audio grabado e incorporado** en `public/audio/`, su origen verificado, autoría, licencia comercialmente compatible, asignación dentro del motor de simulación (`src/lib/soundManager.ts`) y métricas técnicas posteriores a su normalización.

> **Política de licencias:** Todos los archivos incluidos cuentan con licencia verificada **CC0 1.0 Universal** (Dominio Público) o **CC-BY 3.0 Unported** (uso libre y comercial permitido con atribución). Se descartaron recursos con cláusula *NonCommercial (NC)* (p. ej. `Remington.wav` de `Deases/GunLib`), muestras con saturación/clipping severo o efectos ajenos al contexto balístico/táctico.

---

## Resumen Técnico de Integración

- **Total de recursos:** 29 archivos (`~593 KB` comprimidos en total)
- **Formato estándar:**
  - Efectos de armas, combate e interfaz: `MP3 128 kbps · 44100 Hz · Mono` (compatible con Chrome, Firefox, Safari/WKWebView y Android WebView), con recorte de silencio inicial (`≤ 7 ms`) y normalización segura sin clipping (`0` muestras saturadas).
  - Clic táctil de baja latencia (`ui/ui_click.wav`): `WAV PCM 16-bit · 44100 Hz · Mono` (`1.1 KB`, disparo instantáneo sin padding de códec).
  - Ambiente climático continuo (`ambient/storm_rain_loop.wav`): `WAV PCM 16-bit · 22050 Hz · Mono` (`7.0 s` con crossfade `acrossfade/qsin` de `0.6 s`, salto de costura `< 0.001`).
- **Estrategia de reproducción:** Precarga asíncrona mediante Web Audio `decodeAudioData` en `SoundManager`, variación orgánica de tono (`playbackRate`), atenuación espacial y respaldo procedural automático si un buffer aún no termina de decodificar o falla la red.

---

## Inventario de Archivos y Atribución

### 1. Armas y Recargas (`public/audio/weapons/`)

| Archivo en Proyecto | Uso en Simulación | Archivo / Segmento Origen | Autor | Fuente Verificada | Licencia | Duración / Formato |
|---|---|---|---|---|---|---|
| `weapons/assault_01.mp3` | Disparo rifle de asalto (`assault`, variante 1) | `sks.wav` (`0.347s–1.107s`) | Vincent Sevedge | [OpenGameArt · Gunshot Sounds](https://opengameart.org/content/gunshot-sounds) | **CC-BY 3.0** | `810 ms · 44.1 kHz` |
| `weapons/assault_02.mp3` | Disparo rifle de asalto (`assault`, variante 2) | `sks.wav` (`7.705s–8.465s`) | Vincent Sevedge | [OpenGameArt · Gunshot Sounds](https://opengameart.org/content/gunshot-sounds) | **CC-BY 3.0** | `810 ms · 44.1 kHz` |
| `weapons/assault_03.mp3` | Disparo rifle de asalto (`assault`, variante 3) | `AK47 Shot` (`ak47_shot.ogg`) | LeMudCrab (vía Freesound / GunLib) | [GitHub · Deases/GunLib](https://github.com/Deases/GunLib) | **CC0 1.0** | `392 ms · 44.1 kHz` |
| `weapons/sniper_01.mp3` | Disparo francotirador (`sniper`, variante 1) | `mosin.wav` (`0.439s–1.339s`) | Vincent Sevedge | [OpenGameArt · Gunshot Sounds](https://opengameart.org/content/gunshot-sounds) | **CC-BY 3.0** | `940 ms · 44.1 kHz` |
| `weapons/sniper_02.mp3` | Disparo francotirador (`sniper`, variante 2) | `mosin.wav` (`3.563s–4.463s`) | Vincent Sevedge | [OpenGameArt · Gunshot Sounds](https://opengameart.org/content/gunshot-sounds) | **CC-BY 3.0** | `940 ms · 44.1 kHz` |
| `weapons/cqb_01.mp3` | Disparo escopeta CQB (`cqb`, variante 1) | `shotty.wav` (`0.112s–0.692s`) | Vincent Sevedge | [OpenGameArt · Gunshot Sounds](https://opengameart.org/content/gunshot-sounds) | **CC-BY 3.0** | `627 ms · 44.1 kHz` |
| `weapons/cqb_02.mp3` | Disparo corto CQB (`cqb`, variante 2) | `Desert Eagle Gunshot` (`deagle_shot.ogg`) | elliotlp (vía Freesound / GunLib) | [GitHub · Deases/GunLib](https://github.com/Deases/GunLib) | **CC0 1.0** | `575 ms · 44.1 kHz` |
| `weapons/medic_01.mp3` | Disparo PDW/arma secundaria (`medic`) | `deagle_silenced.ogg` (`0.005s–0.445s`) | Deases / Freesound contributors | [GitHub · Deases/GunLib](https://github.com/Deases/GunLib) | **CC0 1.0** | `470 ms · 44.1 kHz` |
| `weapons/drone_01.mp3` | Ráfaga torreta de dron autónomo (`drone`) | `mp5_shot.ogg` (`0.008s–0.238s`) | Deases / Freesound contributors | [GitHub · Deases/GunLib](https://github.com/Deases/GunLib) | **CC0 1.0** | `261 ms · 44.1 kHz` |
| `weapons/reload_01.mp3` | Recarga de rifle (operador enfocado) | `assaultrifle_reload.wav` (`0.145s–1.505s`) | SpringySpringo | [OpenGameArt · Gun Reload Sounds](https://opengameart.org/content/gun-reload-sounds) | **CC0 1.0** | `1410 ms · 44.1 kHz` |
| `weapons/reload_pistol.mp3` | Recarga secundaria / CQB & Médico | `pistol_reload.wav` (`0.068s–1.548s`) | SpringySpringo | [OpenGameArt · Gun Reload Sounds](https://opengameart.org/content/gun-reload-sounds) | **CC0 1.0** | `1515 ms · 44.1 kHz` |

---

### 2. Combate, Explosivos e Impactos (`public/audio/combat/`)

| Archivo en Proyecto | Uso en Simulación | Archivo / Segmento Origen | Autor | Fuente Verificada | Licencia | Duración / Formato |
|---|---|---|---|---|---|---|
| `combat/explosion_01.mp3` | Detonación (granada, barril, ataque aéreo) | `oga_explosion1.ogg` (`0.015s–1.865s`) | EZduzziteh | [OpenGameArt · Explosions](https://opengameart.org/content/explosions-4) | **CC0 1.0** | `1881 ms · 44.1 kHz` |
| `combat/grenade_throw.mp3` | Lanzamiento de granada | `grenade sound effect.mp3` (`0.060s–0.500s`) | MultiMax2121 (vía Freesound / GunLib) | [GitHub · Deases/GunLib](https://github.com/Deases/GunLib) | **CC0 1.0** | `468 ms · 44.1 kHz` |
| `combat/grenade_bounce_01.mp3` | Rebote metálico de granada (variante 1) | `impact_metal_light_000.ogg` | Kenney (`kenney.nl`) | [Kenney Impact Sounds (CC0)](https://kenney.nl/assets/impact-sounds) | **CC0 1.0** | `235 ms · 44.1 kHz` |
| `combat/grenade_bounce_02.mp3` | Rebote metálico de granada (variante 2) | `impact_metal_light_001.ogg` | Kenney (`kenney.nl`) | [Kenney Impact Sounds (CC0)](https://kenney.nl/assets/impact-sounds) | **CC0 1.0** | `209 ms · 44.1 kHz` |
| `combat/armor_hit_01.mp3` | Impacto en blindaje/chaleco (variante 1) | `impact_plate_medium_000.ogg` | Kenney (`kenney.nl`) | [Kenney Impact Sounds (CC0)](https://kenney.nl/assets/impact-sounds) | **CC0 1.0** | `418 ms · 44.1 kHz` |
| `combat/armor_hit_02.mp3` | Impacto en blindaje/chaleco (variante 2) | `impact_plate_medium_001.ogg` | Kenney (`kenney.nl`) | [Kenney Impact Sounds (CC0)](https://kenney.nl/assets/impact-sounds) | **CC0 1.0** | `470 ms · 44.1 kHz` |
| `combat/melee_hit.mp3` | Golpe cuerpo a cuerpo | `impact_punch_heavy_000.ogg` | Kenney (`kenney.nl`) | [Kenney Impact Sounds (CC0)](https://kenney.nl/assets/impact-sounds) | **CC0 1.0** | `418 ms · 44.1 kHz` |
| `combat/structure_destroy.mp3` | Destrucción de cobertura/estructura | `impact_mining_000.ogg` | Kenney (`kenney.nl`) | [Kenney Impact Sounds (CC0)](https://kenney.nl/assets/impact-sounds) | **CC0 1.0** | `601 ms · 44.1 kHz` |
| `combat/smoke_hiss.mp3` | Despliegue de granada de humo | `Gas Grenade.wav` (`0.001s–1.751s`) | Themiwa100 (vía Freesound / GunLib) | [GitHub · Deases/GunLib](https://github.com/Deases/GunLib) | **CC0 1.0** | `1776 ms · 44.1 kHz` |
| `combat/emp_shock.mp3` | Descarga electromagnética (PEM) | `phaser_down_1.ogg` (`0.113s–0.463s`) | Kenney (`kenney.nl`) | [Kenney Digital Audio (CC0)](https://kenney.nl/assets/digital-audio) | **CC0 1.0** | `392 ms · 44.1 kHz` |
| `combat/drone_deploy.mp3` | Despliegue de dron táctico | `high_up.ogg` (`0.144s–0.524s`) | Kenney (`kenney.nl`) | [Kenney Digital Audio (CC0)](https://kenney.nl/assets/digital-audio) | **CC0 1.0** | `418 ms · 44.1 kHz` |

---

### 3. Ambiente Climático (`public/audio/ambient/`)

| Archivo en Proyecto | Uso en Simulación | Archivo / Segmento Origen | Autor | Fuente Verificada | Licencia | Duración / Formato |
|---|---|---|---|---|---|---|
| `ambient/storm_rain_loop.wav` | Lluvia continua en clima húmedo (`weather === 'wet'`) | `amb_rain_loop_1.ogg` (`4.0s–11.6s` crossfade continuo) | Kresiek The Furry | [OpenGameArt · amb_rain_loop_1](https://opengameart.org/content/amb-rain-loop-1) | **CC0 1.0** | `7000 ms · 22.05 kHz WAV` |

---

### 4. Interfaz y Eventos de Arena (`public/audio/ui/`)

| Archivo en Proyecto | Uso en Simulación | Archivo / Segmento Origen | Autor | Fuente Verificada | Licencia | Duración / Formato |
|---|---|---|---|---|---|---|
| `ui/ui_click.wav` | Clic táctil de botones y controles | `click_002.wav` | Kenney (`kenney.nl`) | [Kenney Interface Sounds 1.0 (CC0)](https://kenney.nl/assets/interface-sounds) | **CC0 1.0** | `12 ms · 44.1 kHz WAV` |
| `ui/bet_confirm.mp3` | Confirmación de apuesta | `select_005.wav` (`0.013s–0.213s`) | Kenney (`kenney.nl`) | [Kenney Interface Sounds 1.0 (CC0)](https://kenney.nl/assets/interface-sounds) | **CC0 1.0** | `235 ms · 44.1 kHz` |
| `ui/round_start.mp3` | Inicio de ronda en la arena | `confirmation_002.wav` | Kenney (`kenney.nl`) | [Kenney Interface Sounds 1.0 (CC0)](https://kenney.nl/assets/interface-sounds) | **CC0 1.0** | `549 ms · 44.1 kHz` |
| `ui/heal_chime.mp3` | Activación de curación táctica | `confirmation_003.wav` | Kenney (`kenney.nl`) | [Kenney Interface Sounds 1.0 (CC0)](https://kenney.nl/assets/interface-sounds) | **CC0 1.0** | `340 ms · 44.1 kHz` |
| `ui/kill_stinger.mp3` | Baja confirmada en combate | `bong_001.wav` | Kenney (`kenney.nl`) | [Kenney Interface Sounds 1.0 (CC0)](https://kenney.nl/assets/interface-sounds) | **CC0 1.0** | `157 ms · 44.1 kHz` |
| `ui/victory_fanfare.mp3` | Fin de ronda / victoria | `power_up_4.ogg` (`0.133s–0.493s`) | Kenney (`kenney.nl`) | [Kenney Digital Audio (CC0)](https://kenney.nl/assets/digital-audio) | **CC0 1.0** | `392 ms · 44.1 kHz` |

---

## Nota de Atribución (CC-BY 3.0)
> Handgun/Rifle/Shotgun recordings (`assault_01`, `assault_02`, `sniper_01`, `sniper_02`, `cqb_01`) derived from *"Gunshot Sounds"* by **Vincent Sevedge** (Copyright © 2009), licensed under [Creative Commons Attribution 3.0 Unported (CC-BY 3.0)](http://creativecommons.org/licenses/by/3.0/). Segments were trimmed into single-shot clips and peak-normalized for web playback.
