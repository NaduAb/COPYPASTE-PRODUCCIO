// Plantillas guardadas (producto + ajustes) y cola de impresión, en localStorage.
// Las dos además se sincronizan con la nube (ver cloud/sync.ts).
import type { JobSettings } from './plan';
import { StoredFile, deleteFiles, putFiles } from './fileStore';
import { enqueue } from './cloud/outbox';

export interface Template {
  id: string;
  name: string;
  productId: string;
  settings: JobSettings;
  createdAt: string;
}

export interface QueueEntry {
  id: string;
  productId: string;
  productName: string;
  fileName: string;
  summary: string;
  pdfName: string;
  createdAt: string;
  done: boolean;
  /**
   * Archivos (nombre y tamaño, para mostrar). Están en IndexedDB de la compu que armó el trabajo;
   * `cloud`: ya se subió a la nube (las otras compus lo bajan al usarlo). `big`: no se sube, pesa demasiado.
   */
  files?: { name: string; size: number; cloud?: boolean; big?: boolean }[];
  /** Cuándo se marcó como impreso (los impresos se borran solos de la nube a los 7 días). */
  doneAt?: string;
  /** Notas para imprimir: copias, pliego, etc. */
  printNote?: string;
}

const TPL_KEY = 'cp-plantillas';
const QUEUE_KEY = 'cp-cola';

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function read<T>(key: string): T[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
const write = (key: string, v: unknown) => localStorage.setItem(key, JSON.stringify(v));

export const listTemplates = () => read<Template>(TPL_KEY);

export function saveTemplate(name: string, productId: string, settings: JobSettings): Template {
  const t: Template = { id: uid(), name, productId, settings, createdAt: new Date().toISOString() };
  write(TPL_KEY, [t, ...listTemplates()]);
  enqueue({ t: 'tpl', id: t.id });
  return t;
}

export function deleteTemplate(id: string) {
  write(TPL_KEY, listTemplates().filter((t) => t.id !== id));
  enqueue({ t: 'tpl', id, del: true });
}

/** Reemplaza la copia local (lo usa la sincronización con lo que vino de la nube). */
export const setTemplatesLocal = (list: Template[]) => write(TPL_KEY, list);

export const exportTemplatesJson = () => JSON.stringify({ tipo: 'copypaste-plantillas', version: 1, plantillas: listTemplates() }, null, 2);

/** Importa plantillas desde JSON. Devuelve cuántas se agregaron. */
export function importTemplatesJson(text: string): number {
  const data = JSON.parse(text);
  const incoming: Template[] = Array.isArray(data) ? data : data?.plantillas;
  if (!Array.isArray(incoming)) throw new Error('El archivo no tiene plantillas.');
  const valid = incoming.filter((t) => t && typeof t.name === 'string' && typeof t.productId === 'string' && t.settings);
  const current = listTemplates();
  const ids = new Set(current.map((t) => t.id));
  const added = valid.map((t) => (ids.has(t.id) ? { ...t, id: uid() } : t));
  write(TPL_KEY, [...added, ...current]);
  for (const t of added) enqueue({ t: 'tpl', id: t.id });
  return added.length;
}

// Cola: el resumen va en localStorage y los archivos (PDF del pliego, contorno) en IndexedDB.
// Cada cambio se anota para subirlo a la nube.
export const listQueue = () => read<QueueEntry>(QUEUE_KEY);

/** Reemplaza la copia local (lo usa la sincronización con lo que vino de la nube). */
export const setQueueLocal = (list: QueueEntry[]) => write(QUEUE_KEY, list);

export async function addToQueue(e: Omit<QueueEntry, 'id' | 'createdAt' | 'done' | 'files'>, files: StoredFile[]) {
  const id = uid();
  // Primero el archivo: si no se puede guardar (sin espacio), no queda un trabajo vacío en la cola.
  await putFiles(id, files);
  const entry: QueueEntry = {
    ...e,
    id,
    createdAt: new Date().toISOString(),
    done: false,
    files: files.map((f) => ({ name: f.name, size: f.data.size })),
  };
  write(QUEUE_KEY, [...listQueue(), entry]);
  enqueue({ t: 'queue', id });
}

/** Marca un trabajo como impreso (o pendiente otra vez). */
export function setQueueDone(id: string, done: boolean) {
  write(
    QUEUE_KEY,
    listQueue().map((q) => (q.id === id ? { ...q, done, doneAt: done ? new Date().toISOString() : undefined } : q)),
  );
  enqueue({ t: 'queue', id, meta: true });
}

export async function removeFromQueue(id: string) {
  await deleteFiles(id).catch(() => undefined);
  write(QUEUE_KEY, listQueue().filter((q) => q.id !== id));
  enqueue({ t: 'queue', id, del: true });
}

/** Días que un trabajo impreso queda en la cola antes de borrarse solo. */
export const DONE_KEEP_DAYS = 7;
export const isExpired = (q: QueueEntry, now = Date.now()) =>
  q.done && !!q.doneAt && now - Date.parse(q.doneAt) > DONE_KEEP_DAYS * 24 * 60 * 60 * 1000;
