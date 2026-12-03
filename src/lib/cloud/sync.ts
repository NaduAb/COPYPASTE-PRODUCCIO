// Sincronización con Supabase.
// 1) Sube los cambios pendientes (outbox) en orden.
// 2) Baja lo que hay en la nube y actualiza la copia local: lo que se agregó, cambió o borró en otra compu.
// Si no hay internet, los cambios quedan pendientes y se suben en la próxima vuelta.
import { DESIGN_BUCKET, framePath, supabase } from './client';
import { Op, done, enqueue, isPending, pending, setOutboxListener } from './outbox';
import { Design, deleteDesignLocal, getDesign, listDesigns, putDesignLocal } from '../designs/store';
import { Template, listTemplates, setTemplatesLocal } from '../templates';

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'offline' | 'error';
export interface SyncState {
  status: SyncStatus;
  /** Cambios que faltan subir. */
  pending: number;
  message?: string;
  lastSync?: number;
}

let state: SyncState = { status: supabase ? 'idle' : 'off', pending: pending().length };
const listeners = new Set<(s: SyncState) => void>();
const dataListeners = new Set<() => void>();

function setState(patch: Partial<SyncState>) {
  state = { ...state, pending: pending().length, ...patch };
  for (const l of listeners) l(state);
}

export const getSyncState = () => state;
export function subscribeSync(fn: (s: SyncState) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
/** Avisa cuando la sincronización cambió datos locales (para refrescar las pantallas). */
export function onCloudData(fn: () => void) {
  dataListeners.add(fn);
  return () => void dataListeners.delete(fn);
}
const emitData = () => dataListeners.forEach((l) => l());

class Offline extends Error {}

/** Convierte un error de Supabase en excepción; distingue "sin conexión" del resto. */
function check(error: { message: string } | null, what: string) {
  if (!error) return;
  if (!navigator.onLine || /fetch|network|Failed to fetch/i.test(error.message)) throw new Offline(error.message);
  throw new Error(`${what}: ${error.message}`);
}

// ---------- Subida ----------

async function pushOp(op: Op) {
  const sb = supabase!;
  if (op.t === 'tpl') {
    if (op.del) {
      check((await sb.from('plantillas').delete().eq('id', op.id)).error, 'Borrar plantilla');
    } else {
      const t = listTemplates().find((x) => x.id === op.id);
      if (t) check((await sb.from('plantillas').upsert({ id: t.id, data: t, updated_at: Date.now() })).error, 'Subir plantilla');
    }
    return;
  }
  if (op.del) {
    check((await sb.storage.from(DESIGN_BUCKET).remove([framePath(op.id)])).error, 'Borrar marco');
    check((await sb.from('disenos').delete().eq('id', op.id)).error, 'Borrar diseño');
    return;
  }
  const d = await getDesign(op.id);
  if (!d) return; // se borró mientras tanto: el borrado viene en otra operación
  if (!op.meta && d.frame) {
    const up = await sb.storage.from(DESIGN_BUCKET).upload(framePath(d.id), d.frame, { upsert: true, contentType: 'image/png' });
    check(up.error, 'Subir marco');
  }
  const row = {
    id: d.id,
    product_id: d.productId,
    name: d.name,
    w: d.w,
    h: d.h,
    // "recortar" va dentro de la ventana para no tener que cambiar la tabla.
    ventana: { ...d.window, recortar: !!d.punch },
    thumb: d.thumb,
    created_at: d.createdAt,
    updated_at: d.updatedAt ?? Date.now(),
  };
  check((await sb.from('disenos').upsert(row)).error, 'Subir diseño');
}

async function flush() {
  for (const op of pending()) {
    await pushOp(op);
    done(op);
    setState({});
  }
}

// ---------- Bajada ----------

interface DesignRow {
  id: string;
  product_id: string;
  name: string;
  w: number;
  h: number;
  ventana: Design['window'] & { recortar?: boolean };
  thumb: string;
  created_at: number;
  updated_at: number;
}

async function pull() {
  const sb = supabase!;
  let changed = false;

  // Plantillas: manda la nube, salvo las que tienen cambios sin subir.
  const tpl = await sb.from('plantillas').select('id, data');
  check(tpl.error, 'Bajar plantillas');
  const remote = (tpl.data ?? []).map((r) => r.data as Template);
  const localPending = listTemplates().filter((t) => isPending('tpl', t.id));
  const ids = new Set(localPending.map((t) => t.id));
  const merged = [...localPending, ...remote.filter((t) => !ids.has(t.id) && !isPending('tpl', t.id))].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  if (JSON.stringify(merged) !== JSON.stringify(listTemplates())) {
    setTemplatesLocal(merged);
    changed = true;
  }

  // Diseños: se baja la ficha y la miniatura; el marco recién cuando se usa.
  const ds = await sb.from('disenos').select('id, product_id, name, w, h, ventana, thumb, created_at, updated_at');
  check(ds.error, 'Bajar diseños');
  const rows = (ds.data ?? []) as DesignRow[];
  const seen = new Set<string>();
  for (const r of rows) {
    seen.add(r.id);
    if (isPending('design', r.id)) continue;
    const local = await getDesign(r.id);
    if (local && local.updatedAt === Number(r.updated_at)) continue;
    await putDesignLocal({
      id: r.id,
      productId: r.product_id,
      name: r.name,
      w: r.w,
      h: r.h,
      window: { x: r.ventana.x, y: r.ventana.y, w: r.ventana.w, h: r.ventana.h },
      punch: r.ventana.recortar || undefined,
      thumb: r.thumb,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
      frame: local?.frame, // el marco no cambia: si ya estaba bajado, se conserva
    });
    changed = true;
  }
  for (const d of await listDesigns()) {
    if (!seen.has(d.id) && !isPending('design', d.id)) {
      await deleteDesignLocal(d.id); // lo borraron desde otra compu
      changed = true;
    }
  }
  if (changed) emitData();
}

// ---------- Orquestación ----------

let running: Promise<void> | null = null;
let again = false;
let wantPull = false;

/** Pide una sincronización. Si ya hay una en curso, se encadena otra al terminar. */
export function requestSync(opts: { pull?: boolean } = {}): Promise<void> {
  if (!supabase) return Promise.resolve();
  wantPull ||= !!opts.pull;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    setState({ status: 'syncing', message: undefined });
    try {
      do {
        again = false;
        await flush();
        if (wantPull) {
          wantPull = false;
          await pull();
        }
      } while (again);
      setState({ status: 'idle', lastSync: Date.now() });
    } catch (e) {
      console.error(e);
      if (e instanceof Offline) setState({ status: 'offline' });
      else setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      running = null;
    }
  })();
  return running;
}

const MIGRATED_KEY = 'cp-nube-migrado';
let started = false;

/** Arranca la sincronización al iniciar sesión. */
export function startSync() {
  if (!supabase || started) return;
  started = true;
  // La primera vez en esta compu, sube lo que ya estaba guardado acá desde antes de tener nube.
  if (!localStorage.getItem(MIGRATED_KEY)) {
    void (async () => {
      for (const t of listTemplates()) enqueue({ t: 'tpl', id: t.id });
      for (const d of await listDesigns()) if (d.frame) enqueue({ t: 'design', id: d.id });
      localStorage.setItem(MIGRATED_KEY, '1');
      void requestSync({ pull: true });
    })();
  } else {
    void requestSync({ pull: true });
  }
  // Cada cambio nuevo se sube al toque.
  setOutboxListener(() => {
    setState({});
    void requestSync();
  });
  window.addEventListener('online', onOnline);
  window.addEventListener('focus', onFocus);
}

const onOnline = () => void requestSync({ pull: true });
// Al volver a la pestaña, se fija si hubo cambios en otra compu (como mucho cada 30 s).
let lastFocus = 0;
function onFocus() {
  if (Date.now() - lastFocus < 30_000) return;
  lastFocus = Date.now();
  void requestSync({ pull: true });
}

export function stopSync() {
  started = false;
  setOutboxListener(null);
  window.removeEventListener('online', onOnline);
  window.removeEventListener('focus', onFocus);
}
