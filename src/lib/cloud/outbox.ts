// Cambios pendientes de subir a la nube. Se guardan en localStorage para no perderlos
// si se corta internet o se cierra la pestaña: se suben en la próxima sincronización.

export interface Op {
  /** Qué tipo de dato: plantilla, diseño, trabajo de la cola o configuración de costos. */
  t: 'tpl' | 'design' | 'queue' | 'costs';
  id: string;
  /** Borrado (si no, es alta o modificación). */
  del?: boolean;
  /** Solo cambiaron datos (nombre, estado): no hace falta volver a subir los archivos. */
  meta?: boolean;
}

const KEY = 'cp-pendientes';
let onChange: (() => void) | null = null;

export function pending(): Op[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

const save = (ops: Op[]) => localStorage.setItem(KEY, JSON.stringify(ops));

/** Agrega un cambio pendiente. Si ya había uno del mismo dato, queda el último. */
export function enqueue(op: Op) {
  const list = pending();
  const prev = list.find((o) => o.t === op.t && o.id === op.id);
  // Un renombre no pisa una subida completa que todavía no salió.
  const merged = prev && !prev.del && !prev.meta && !op.del && op.meta ? prev : op;
  save([...list.filter((o) => o !== prev), merged]);
  onChange?.();
}

/** Saca un cambio ya subido (solo si no lo reemplazó otro mientras tanto). */
export function done(op: Op) {
  save(pending().filter((o) => !(o.t === op.t && o.id === op.id && !!o.del === !!op.del && !!o.meta === !!op.meta)));
}

export const isPending = (t: Op['t'], id: string) => pending().some((o) => o.t === t && o.id === id);

/** La sincronización se anota acá para enterarse de cada cambio nuevo. */
export function setOutboxListener(fn: (() => void) | null) {
  onChange = fn;
}
