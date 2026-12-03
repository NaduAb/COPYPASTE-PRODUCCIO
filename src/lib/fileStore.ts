// Archivos de la cola guardados en IndexedDB (localStorage no alcanza para PDFs).
// Cada trabajo guarda uno o más archivos: el PDF del pliego y, en stickers, el contorno SVG.
const DB_NAME = 'copypaste';
const STORE = 'archivos-cola';
/** Biblioteca de diseños (marcos de polaroid, etc.). */
export const DESIGN_STORE = 'disenos';

export interface StoredFile {
  name: string;
  type: string;
  data: Blob;
}

export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(DESIGN_STORE)) db.createObjectStore(DESIGN_STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  }).finally(() => db.close());
}

export const putFiles = (id: string, files: StoredFile[]) => tx<void>('readwrite', (s) => s.put(files, id));
export const getFiles = async (id: string) => (await tx<StoredFile[] | undefined>('readonly', (s) => s.get(id))) ?? [];
export const deleteFiles = (id: string) => tx<void>('readwrite', (s) => s.delete(id));
