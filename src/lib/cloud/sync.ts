// Sincronización con Supabase.
// 1) Sube los cambios pendientes (outbox) en orden.
// 2) Baja lo que hay en la nube y actualiza la copia local: lo que se agregó, cambió o borró en otra compu.
// Si no hay internet, los cambios quedan pendientes y se suben en la próxima vuelta.
import { DESIGN_BUCKET, MAX_UPLOAD_BYTES, QUEUE_BUCKET, framePath, queueFilePath, supabase } from './client';
import { Op, done, enqueue, isPending, pending, setOutboxListener } from './outbox';
import { Design, deleteDesignLocal, getDesign, listDesigns, putDesignLocal } from '../designs/store';
import { QueueEntry, Template, listQueue, listTemplates, setQueueLocal, setTemplatesLocal } from '../templates';
import { mergeQueue } from './queueMerge';
import { getCosts, setCostsLocal } from '../costs/store';
import type { CostConfig } from '../costs/model';
import { StoredFile, deleteFiles, getFiles, putFiles } from '../fileStore';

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

// ---------- Tablas nuevas sin crear en Supabase ----------
// Si todavía no se corrió el SQL de la cola o de los ajustes, se sigue sincronizando lo demás y
// esos cambios quedan pendientes de subir hasta que existan.
class TableMissing extends Error {}
let queueMissing = false;
let costsMissing = false;
/** ¿Falta crear la tabla o la carpeta de la cola en Supabase? */
export const isQueueCloudMissing = () => queueMissing;
/** ¿Falta crear la tabla de ajustes (costos) en Supabase? */
export const isCostsCloudMissing = () => costsMissing;
const missingTable = (e: { message: string; code?: string } | null) =>
  !!e && (e.code === 'PGRST205' || e.code === '42P01' || /schema cache|does not exist|bucket not found/i.test(e.message));

function checkQueue(error: { message: string; code?: string } | null, what: string) {
  if (missingTable(error)) {
    queueMissing = true;
    throw new TableMissing(error!.message);
  }
  check(error, what);
}

async function pushCosts() {
  const cfg = getCosts();
  const res = await supabase!.from('ajustes').upsert({ id: 'costos', data: cfg, updated_at: cfg.updatedAt || Date.now() });
  if (missingTable(res.error)) {
    costsMissing = true;
    throw new TableMissing(res.error!.message);
  }
  check(res.error, 'Subir costos');
}

// ---------- Subida ----------

async function pushQueue(op: Op) {
  const sb = supabase!;
  if (op.del) {
    const ls = await sb.storage.from(QUEUE_BUCKET).list(op.id);
    checkQueue(ls.error, 'Ver archivos de la cola');
    const paths = (ls.data ?? []).map((f) => `${op.id}/${f.name}`);
    if (paths.length) checkQueue((await sb.storage.from(QUEUE_BUCKET).remove(paths)).error, 'Borrar archivos de la cola');
    checkQueue((await sb.from('cola').delete().eq('id', op.id)).error, 'Borrar trabajo');
    return;
  }
  const entry = listQueue().find((q) => q.id === op.id);
  if (!entry) return; // se borró mientras tanto: el borrado viene en otra operación
  let files = entry.files ?? [];
  if (!op.meta && files.some((f) => !f.cloud && !f.big)) {
    const stored = await getFiles(entry.id);
    files = await Promise.all(
      files.map(async (f, i) => {
        if (f.cloud || f.big) return f;
        const data = stored.find((x) => x.name === f.name);
        if (!data) return f; // no está en esta compu: no hay nada para subir
        if (data.data.size > MAX_UPLOAD_BYTES) return { ...f, big: true };
        const up = await sb.storage.from(QUEUE_BUCKET).upload(queueFilePath(entry.id, i), data.data, { upsert: true, contentType: data.type || undefined });
        checkQueue(up.error, 'Subir archivo de la cola');
        return { ...f, cloud: true };
      }),
    );
    // Se anota en la copia local que ya están en la nube (si el trabajo sigue ahí).
    setQueueLocal(listQueue().map((q) => (q.id === entry.id ? { ...q, files } : q)));
  }
  const data: QueueEntry = { ...(listQueue().find((q) => q.id === entry.id) ?? entry), files };
  checkQueue((await sb.from('cola').upsert({ id: data.id, data, updated_at: Date.now() })).error, 'Subir trabajo');
}

async function pushOp(op: Op) {
  const sb = supabase!;
  if (op.t === 'queue') return pushQueue(op);
  if (op.t === 'costs') return pushCosts();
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
    // Quedan pendientes hasta que exista la tabla.
    if ((op.t === 'queue' && queueMissing) || (op.t === 'costs' && costsMissing)) continue;
    try {
      await pushOp(op);
    } catch (e) {
      if (e instanceof TableMissing) continue;
      throw e;
    }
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
  if (await pullQueue()) changed = true;
  await pullCosts();
  if (changed) emitData();
}

/** Baja la configuración de costos si en la nube hay una más nueva. */
async function pullCosts() {
  const res = await supabase!.from('ajustes').select('id, data, updated_at').eq('id', 'costos');
  if (missingTable(res.error)) {
    costsMissing = true;
    return;
  }
  check(res.error, 'Bajar costos');
  costsMissing = false;
  if (isPending('costs', 'costos')) return; // hay cambios de acá sin subir
  const row = res.data?.[0] as { data: CostConfig; updated_at: number } | undefined;
  const local = getCosts();
  if (!row) {
    // La nube no tiene costos y acá sí (ej.: se cargaron antes de crear la tabla): se suben.
    if (local.updatedAt > 0) enqueue({ t: 'costs', id: 'costos' });
    return;
  }
  if (Number(row.updated_at) > (local.updatedAt || 0)) setCostsLocal({ ...row.data, updatedAt: Number(row.updated_at) });
}

/** Baja la cola. Devuelve true si cambió algo acá. */
async function pullQueue(): Promise<boolean> {
  const sb = supabase!;
  const res = await sb.from('cola').select('id, data');
  if (missingTable(res.error)) {
    queueMissing = true;
    return false;
  }
  check(res.error, 'Bajar cola');
  queueMissing = false;
  const remote = (res.data ?? []).map((r) => r.data as QueueEntry);
  const local = listQueue();
  const pendingIds = new Set(local.filter((q) => isPending('queue', q.id)).map((q) => q.id));
  for (const q of remote) if (isPending('queue', q.id)) pendingIds.add(q.id);
  const { next: kept, removed, expired } = mergeQueue(remote, local, pendingIds);
  // Los que quitaron desde otra compu: se borran sus archivos de acá.
  for (const id of removed) await deleteFiles(id).catch(() => undefined);
  // Los impresos de hace más de una semana se borran solos (de acá y de la nube).
  for (const id of expired) {
    await deleteFiles(id).catch(() => undefined);
    enqueue({ t: 'queue', id, del: true });
  }
  if (JSON.stringify(kept) === JSON.stringify(local)) return false;
  setQueueLocal(kept);
  return true;
}

/**
 * Archivo de un trabajo de la cola: el de esta compu o, si lo armó otra, el de la nube
 * (y queda guardado acá para la próxima). null si no está en ningún lado.
 */
export async function queueFile(entry: QueueEntry, index: number): Promise<StoredFile | null> {
  const info = entry.files?.[index];
  if (!info) return null;
  const stored = await getFiles(entry.id);
  const here = stored.find((f) => f.name === info.name);
  if (here) return here;
  if (!supabase || !info.cloud) return null;
  const dl = await supabase.storage.from(QUEUE_BUCKET).download(queueFilePath(entry.id, index));
  check(dl.error, 'Bajar archivo de la cola');
  const file: StoredFile = { name: info.name, type: dl.data!.type || (info.name.endsWith('.pdf') ? 'application/pdf' : 'image/svg+xml'), data: dl.data! };
  await putFiles(entry.id, [...stored, file]).catch(() => undefined); // si no hay lugar, igual se usa
  return file;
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
const QUEUE_MIGRATED_KEY = 'cp-nube-cola-migrado';
let started = false;

/** Arranca la sincronización al iniciar sesión. */
export function startSync() {
  if (!supabase || started) return;
  started = true;
  // La primera vez con la cola compartida, se suben los trabajos que ya estaban en la cola de esta compu
  // (antes de bajar nada, para que no se tomen como borrados en otra compu).
  if (!localStorage.getItem(QUEUE_MIGRATED_KEY)) {
    for (const q of listQueue()) enqueue({ t: 'queue', id: q.id });
    localStorage.setItem(QUEUE_MIGRATED_KEY, '1');
  }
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
