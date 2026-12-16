// Cómo se juntan la cola de esta compu y la de la nube (función pura, para poder probarla).
import { QueueEntry, isExpired } from '../templates';

export interface QueueMerge {
  /** Cola que queda en esta compu. */
  next: QueueEntry[];
  /** Trabajos que borraron desde otra compu: hay que borrar sus archivos de acá. */
  removed: string[];
  /** Impresos de hace más de una semana: se borran de acá y de la nube. */
  expired: string[];
}

/**
 * Manda la nube, salvo los trabajos con cambios sin subir (`pendingIds`), que quedan como están acá.
 * Un trabajo que está acá, no está en la nube y no tiene nada pendiente, lo borraron desde otra compu.
 * Uno que está en la nube, no está acá y tiene algo pendiente, se borró acá: no vuelve a aparecer.
 */
export function mergeQueue(remote: QueueEntry[], local: QueueEntry[], pendingIds: Set<string>, now = Date.now()): QueueMerge {
  const remoteIds = new Set(remote.map((q) => q.id));
  const localById = new Map(local.map((q) => [q.id, q]));
  const all: QueueEntry[] = [];
  for (const r of remote) {
    if (!pendingIds.has(r.id)) all.push(r);
    else if (localById.has(r.id)) all.push(localById.get(r.id)!); // cambio de acá sin subir
    // pendiente y ya no está acá: lo borraron acá y el borrado todavía no se subió
  }
  const removed: string[] = [];
  for (const l of local) {
    if (remoteIds.has(l.id)) continue;
    if (pendingIds.has(l.id)) all.push(l);
    else removed.push(l.id);
  }
  const expired = all.filter((q) => isExpired(q, now)).map((q) => q.id);
  const next = all.filter((q) => !expired.includes(q.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { next, removed, expired };
}
