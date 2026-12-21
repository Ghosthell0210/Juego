/**
 * Resuelve la URL base HTTP y WebSocket del servidor de simulación.
 * En navegador web estándar usa el mismo origen (`window.location`).
 * En un paquete Capacitor / Android WebView apunta a `VITE_SERVER_URL` si está definida.
 */
function normalizeServerBase(): string | null {
  const envUrl =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_SERVER_URL === 'string'
      ? import.meta.env.VITE_SERVER_URL.trim()
      : '';
  if (!envUrl) return null;
  return envUrl.replace(/\/+$/, '');
}

export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = normalizeServerBase();
  if (base) {
    return `${base}${normalizedPath}`;
  }
  return normalizedPath;
}

export function getWsUrl(): string {
  const base = normalizeServerBase();
  if (base) {
    const wsBase = base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    return `${wsBase}/ws`;
  }
  if (typeof window !== 'undefined') {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws`;
  }
  return 'ws://localhost:3000/ws';
}
