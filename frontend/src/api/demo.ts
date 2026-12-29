// Demo pública (VITE_DEMO_MODE=true). El servidor gratuito se apaga cuando nadie lo usa:
// antes de pedir datos se espera a que responda, sin mostrar un error.

const RETRY_MS = 3000;
const NOTICE_MS = 1200; // si responde antes, no vale la pena avisar
const REUSE_MS = 10 * 60_000; // se apaga a los 15 minutos sin visitas

let waking = false;
let lastSeen = -Infinity;
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setWaking(value: boolean) {
  waking = value;
  listeners.forEach((notify) => notify());
}

// Para useSyncExternalStore.
export const isWaking = () => waking;
export function onWakingChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

async function waitForServer(healthUrl: string) {
  const notice = setTimeout(() => setWaking(true), NOTICE_MS);
  for (;;) {
    try {
      if ((await fetch(healthUrl, { signal: AbortSignal.timeout(20_000) })).ok) break;
    } catch {
      /* sigue arrancando */
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
  clearTimeout(notice);
  lastSeen = Date.now();
  setWaking(false);
}

function serverReady(healthUrl: string): Promise<void> {
  if (Date.now() - lastSeen < REUSE_MS) return Promise.resolve();
  pending ??= waitForServer(healthUrl).finally(() => (pending = null));
  return pending;
}

let memoryId = "";

// Cada pestaña tiene su propia copia de los datos: este identificador es la llave.
function visitorId(): string {
  try {
    const id = sessionStorage.getItem("demo-visitor") ?? crypto.randomUUID();
    sessionStorage.setItem("demo-visitor", id);
    return id;
  } catch {
    return (memoryId ||= crypto.randomUUID()); // almacenamiento no disponible
  }
}

export async function demoFetch(base: string, path: string, init: RequestInit): Promise<Response> {
  const send = () =>
    fetch(base + path, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), "X-Demo-Visitor": visitorId() },
    });
  await serverReady(`${base}/health`);
  try {
    return await send();
  } catch (err) {
    lastSeen = -Infinity; // la próxima petición vuelve a esperar al servidor
    if (init.method) throw err; // un cambio pudo alcanzar a guardarse: no se repite
    await serverReady(`${base}/health`);
    return send();
  }
}
