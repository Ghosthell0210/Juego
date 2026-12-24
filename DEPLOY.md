# Despliegue del Servidor y Compilación del APK Nativo (GitHub Actions)

## 1. Arquitectura real
- **Cliente Android 100% nativo (`android-native/`)**: Escrito en **Kotlin + Jetpack Compose + OkHttp + Canvas acelerado por hardware + AudioTrack** (sin WebView ni Capacitor).
- **Servidor autoritativo (`server.ts`)**: Node.js + Express + WebSocket (`/ws`) a 60 Hz.
- **Compilación**: Como el contenedor web no incluye Android SDK, el binario `.apk` real se compila automáticamente en **GitHub Actions** (`.github/workflows/android-native-apk.yml`).

## 2. Importante sobre la URL del backend de producción
El workflow usa esta prioridad para resolver `BuildConfig.DEFAULT_SERVER_URL`:
1. Input manual `server_url` al lanzar *Run workflow* (`workflow_dispatch`).
2. Secreto de repositorio `SERVER_URL` (*Settings → Secrets and variables → Actions → Secrets*).
3. Variable de repositorio `SERVER_URL` (*Variables*).
4. Respaldo preconfigurado: `https://ais-pre-tr5igytpn6fedlizrqkjhg-919118380785.us-east1.run.app`.

> **Aviso verificado**: Cuando se preparó este repositorio, la URL pública compartida anterior devolvió `404` en `/api/health`. Para que el APK conecte en producción desde cualquier teléfono, despliega el `Dockerfile` incluido en un servicio con HTTPS y WebSockets persistentes, y guarda esa URL pública en el secreto `SERVER_URL` de GitHub (o escríbela dentro del APK en **Ajustes de servidor**).

## 3. Desplegar el servidor Node/WebSocket con Docker
Cualquiera de estas opciones soporta HTTPS (`https://`) y WebSocket seguro (`wss://.../ws`) sobre el puerto `3000`:

### Google Cloud Run
```bash
gcloud run deploy evorace-server \
  --source . \
  --region us-east1 \
  --allow-unauthenticated \
  --port 3000 \
  --timeout 3600 \
  --min-instances 1 \
  --max-instances 1 \
  --set-env-vars "NODE_ENV=production"
```
> `--min-instances 1` y `--max-instances 1` mantienen el estado de las salas multijugador y la evolución neuronal en memoria sin reinicios ni saltos entre réplicas.

### Railway / Render / Fly.io / VPS
- Crea un servicio desde este repositorio usando el `Dockerfile` raíz.
- Configura las variables de entorno:
  - `NODE_ENV=production`
  - `PORT=3000` (o el que asigne la plataforma)
  - `ALLOWED_ORIGINS=` (opcional, solo si consumes la API desde otro dominio web; el APK nativo con OkHttp no necesita `Origin`).
- Verifica en navegador o terminal:
  ```bash
  curl https://TU-DOMINIO/api/health
  ```
  Debe responder `{"status":"ok","service":"EvoRace Bet","wsPath":"/ws",...}`.

## 4. Configurar secretos en GitHub Actions
En tu repositorio de GitHub → **Settings → Secrets and variables → Actions**:
- **Obligatorio para producción**:
  - `SERVER_URL`: URL HTTPS pública del servidor (ej. `https://evorace-server-xxxxx.a.run.app`). Sin barra final.
- **Opcionales (solo para generar APK `release` firmado además del `debug`)**:
  - `ANDROID_KEYSTORE_BASE64`: tu keystore `.jks` codificado en Base64 (`base64 -w0 release.jks`).
  - `ANDROID_KEYSTORE_PASSWORD`: contraseña del keystore.
  - `ANDROID_KEY_ALIAS`: alias de la clave.
  - `ANDROID_KEY_PASSWORD`: contraseña de la clave.

## 5. Descargar e instalar el APK
1. Sube los cambios a la rama `main` o ejecuta manualmente el workflow **Build Native Android APK** en la pestaña **Actions**.
2. Descarga el artefacto:
   - `evorace-native-debug-apk`: siempre se genera y es instalable directamente en Android.
   - `evorace-native-release-apk`: se genera automáticamente cuando configuras los secretos de firma.
3. En la app instalada, si deseas apuntar a otro servidor o a una IP local de pruebas (`http://192.168.1.10:3000`), abre el icono de **Servidor** en la barra superior, pulsa **Probar conexión**, verifica la latencia real y pulsa **Guardar y reconectar**.

## 6. Tráfico HTTP local vs HTTPS producción
- En producción usa siempre `https://` (`wss://` automático para `/ws`).
- El APK incluye configuración de red Android que permite tráfico `http://` únicamente para pruebas locales si lo escribes manualmente en **Ajustes de servidor** (`127.0.0.1`, `10.0.2.2`, redes locales).

## 7. Estado real de paridad Web vs. APK Nativo
- **Incluido en `android-native/`**: Conexión WebSocket en tiempo real como invitado, vista táctica 2D nativa con zoom/paneo y toque para enfocar, puertas CQB, escudos balísticos, linternas, humo, drones, desplegables, ataques aéreos, audio procedural básico, cambio de sala/mapa/clima, apuestas por escuadrón, bono diario, velocidades `1x/2x/4x`, diálogo de ganador y ajustes editables de servidor con prueba `/api/health`.
- **Pendiente de portar (solo en web `src/` por ahora)**: Vista 3D (`Arena3DCanvas`/Three.js y cámara POV de casco), inicio de sesión con Google/Firebase (`AuthModal`), historial de rondas (`HistoryModal`), registro de combate detallado (`CombatLog`), tabla de clasificación completa (`ArenaLeaderboard`), gráficas de evolución neuronal (`FitnessTrendChart`), informe y modo entrenamiento turbo (`TrainingReportModal` / `ModeSelectScreen` / velocidades `25x–100x`) y reproducción de los clips WAV/MP3 grabados en `public/audio/`.
- **Estado de compilación**: La generación del binario `.apk` **no** se ha ejecutado todavía en GitHub Actions ni en este entorno (sin Android SDK); tras corregir la caché del workflow para usar `bun.lock` en lugar de `npm`, el siguiente paso es subir a GitHub y verificar el primer run real de `Build Native Android APK`.

