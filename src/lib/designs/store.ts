// Biblioteca de diseños. Copia local en IndexedDB; si hay nube, se sincroniza con Supabase.
// Los marcos pesan, así que en otra compu se bajan recién cuando se usa el diseño.
import { DESIGN_BUCKET, framePath, supabase } from '../cloud/client';
import { enqueue } from '../cloud/outbox';
import { DESIGN_STORE, openDb } from '../fileStore';
import type { Rect } from '../units';

export interface Design {
  id: string;
  name: string;
  /** Producto al que pertenece (ej.: 'polaroids'). */
  productId: string;
  /** Medida del diseño en mm. */
  w: number;
  h: number;
  /** Ventana de la foto, en mm desde la esquina superior izquierda. */
  window: Rect;
  /** Marco en PNG con el hueco transparente donde va la foto. Falta si todavía no se bajó de la nube. */
  frame?: Blob;
  /** Miniatura para elegirlo. */
  thumb: string;
  createdAt: number;
  /** Última modificación (ms), para saber si cambió en la nube. */
  updatedAt?: number;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(DESIGN_STORE, mode).objectStore(DESIGN_STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  }).finally(() => db.close());
}

export async function listDesigns(productId?: string): Promise<Design[]> {
  const all = await run<Design[]>('readonly', (s) => s.getAll());
  return all.filter((d) => !productId || d.productId === productId).sort((a, b) => a.createdAt - b.createdAt);
}
export const getDesign = (id: string) => run<Design | undefined>('readonly', (s) => s.get(id));

// Solo la copia local (las usa la sincronización).
export const putDesignLocal = (d: Design) => run<void>('readwrite', (s) => s.put(d));
export const deleteDesignLocal = (id: string) => run<void>('readwrite', (s) => s.delete(id));

/** Guarda un diseño nuevo o modificado y lo deja para subir. */
export async function putDesign(d: Design, opts: { onlyMeta?: boolean } = {}) {
  await putDesignLocal({ ...d, updatedAt: Date.now() });
  enqueue({ t: 'design', id: d.id, meta: opts.onlyMeta || undefined });
}

export async function deleteDesign(id: string) {
  await deleteDesignLocal(id);
  enqueue({ t: 'design', id, del: true });
}

/** El marco del diseño; si solo está en la nube, lo baja y lo guarda para la próxima. */
export async function designFrame(d: Design): Promise<Blob> {
  if (d.frame) return d.frame;
  if (!supabase) throw new Error('El marco de este diseño no está en esta compu.');
  const { data, error } = await supabase.storage.from(DESIGN_BUCKET).download(framePath(d.id));
  if (error || !data) throw new Error('No se pudo bajar el marco del diseño. Revisá la conexión.');
  const frame = data.type === 'image/png' ? data : new Blob([data], { type: 'image/png' });
  const current = await getDesign(d.id);
  if (current) await putDesignLocal({ ...current, frame });
  return frame;
}

/** El marco como archivo, con una fecha fija para que la caché de lectura lo reconozca. */
export const designFile = (d: Design, frame: Blob) =>
  new File([frame], `diseno-${d.id}.png`, { type: 'image/png', lastModified: d.createdAt });
