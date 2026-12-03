// Biblioteca de diseños guardada en IndexedDB (queda en este navegador).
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
  /** Marco en PNG con el hueco transparente donde va la foto. */
  frame: Blob;
  /** Miniatura para elegirlo. */
  thumb: string;
  createdAt: number;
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
export const putDesign = (d: Design) => run<void>('readwrite', (s) => s.put(d));
export const deleteDesign = (id: string) => run<void>('readwrite', (s) => s.delete(id));

/** El marco como archivo, con una fecha fija para que la caché de lectura lo reconozca. */
export const designFile = (d: Design) => new File([d.frame], `diseno-${d.id}.png`, { type: 'image/png', lastModified: d.createdAt });
