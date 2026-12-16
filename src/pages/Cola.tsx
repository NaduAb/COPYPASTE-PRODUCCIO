// Cola de impresión: cada trabajo guarda el PDF del pliego (y el contorno en stickers)
// para descargarlo o abrirlo e imprimir desde acá. Con la nube, la cola es la misma en todas las compus:
// los archivos se bajan recién cuando se usan.
import { useEffect, useState } from 'react';
import { supabase } from '../lib/cloud/client';
import { isPending } from '../lib/cloud/outbox';
import { isQueueCloudMissing, queueFile, requestSync } from '../lib/cloud/sync';
import { useCloudVersion, useSyncState } from '../lib/cloud/useCloud';
import { DONE_KEEP_DAYS, QueueEntry, listQueue, removeFromQueue, setQueueDone } from '../lib/templates';

interface Props {
  notify: (msg: string) => void;
}

/** Cada cuánto se fija si llegaron trabajos de otra compu, con la cola abierta. */
const POLL_MS = 20_000;

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function Cola({ notify }: Props) {
  const [items, setItems] = useState<QueueEntry[]>(listQueue);
  const [filter, setFilter] = useState<'pendientes' | 'impresos' | 'todos'>('pendientes');
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = () => setItems(listQueue());
  const cloudVersion = useCloudVersion();
  const sync = useSyncState();

  // Se vuelve a leer cuando la nube trajo cambios o terminó de subir algo.
  useEffect(refresh, [cloudVersion, sync.pending, sync.status]);
  // Con la cola abierta, se fija seguido si mandaron trabajos desde otra compu.
  useEffect(() => {
    if (!supabase) return;
    void requestSync({ pull: true });
    const t = setInterval(() => document.visibilityState === 'visible' && void requestSync({ pull: true }), POLL_MS);
    return () => clearInterval(t);
  }, []);

  const toggleDone = (q: QueueEntry) => {
    setQueueDone(q.id, !q.done);
    refresh();
  };

  async function fileUrl(q: QueueEntry, index: number): Promise<string | null> {
    const info = q.files?.[index];
    try {
      const f = await queueFile(q, index);
      if (f) return URL.createObjectURL(f.data);
    } catch (e) {
      notify(e instanceof Error ? `No se pudo bajar el archivo: ${e.message}` : 'No se pudo bajar el archivo.');
      return null;
    }
    notify(
      info?.big
        ? 'Este archivo pesa más de 50 MB y quedó solo en la compu que armó el trabajo.'
        : supabase
          ? 'El archivo todavía no llegó a la nube: la compu que armó el trabajo lo sube cuando tiene internet.'
          : 'No se encontró el archivo en este navegador.',
    );
    return null;
  }

  async function onDownload(q: QueueEntry, index: number) {
    const name = q.files![index].name;
    setBusy(`${q.id}:${index}`);
    const url = await fileUrl(q, index);
    setBusy(null);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function onOpen(q: QueueEntry, index: number) {
    // Se abre la pestaña antes del await para que el navegador no la bloquee.
    const win = window.open('', '_blank');
    setBusy(`${q.id}:${index}`);
    const url = await fileUrl(q, index);
    setBusy(null);
    if (!url) return win?.close();
    if (win) win.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function onRemove(q: QueueEntry) {
    if (!window.confirm(`¿Quitar "${q.productName} · ${q.summary}" de la cola? Se borra también el PDF guardado.`)) return;
    await removeFromQueue(q.id);
    refresh();
  }

  async function onClearDone() {
    const done = items.filter((q) => q.done);
    if (!done.length || !window.confirm(`¿Borrar ${done.length} trabajo${done.length === 1 ? '' : 's'} impreso${done.length === 1 ? '' : 's'} y sus archivos?`)) return;
    for (const q of done) await removeFromQueue(q.id);
    refresh();
    notify('Impresos borrados.');
  }

  const shown = items.filter((q) => (filter === 'todos' ? true : filter === 'impresos' ? q.done : !q.done));
  const pending = items.filter((q) => !q.done).length;

  return (
    <>
      <h1 className="page-title">Cola de impresión</h1>
      <div className="title-bar" />
      <p className="page-desc">
        {supabase
          ? `Cada trabajo guarda el PDF del pliego listo para imprimir. La cola es la misma en todas las compus. Los impresos se borran solos a los ${DONE_KEEP_DAYS} días.`
          : 'Cada trabajo guarda el PDF del pliego listo para imprimir. Los archivos quedan en este navegador.'}
      </p>
      {supabase && isQueueCloudMissing() && (
        <ul className="warning-list" role="status" style={{ marginBottom: 16 }}>
          <li>
            Falta crear la cola en Supabase: corré de nuevo el archivo supabase/schema.sql en el SQL Editor. Mientras tanto, la cola queda
            solo en esta compu y se sube cuando esté lista.
          </li>
        </ul>
      )}

      <div className="preview-tools" style={{ marginBottom: 16 }}>
        <div className="pills" role="group" aria-label="Filtrar trabajos">
          {(
            [
              ['pendientes', `Pendientes (${pending})`],
              ['impresos', `Impresos (${items.length - pending})`],
              ['todos', 'Todos'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} className="pill" aria-pressed={filter === v} onClick={() => setFilter(v)}>
              {l}
            </button>
          ))}
        </div>
        <button className="btn btn-ghost" disabled={items.length === pending} onClick={onClearDone}>
          Borrar impresos
        </button>
      </div>

      <section className="card">
        {shown.length === 0 ? (
          <p className="empty">
            {items.length === 0 ? 'La cola está vacía. Usá "Mandar a cola" en cualquier producto.' : 'No hay trabajos en este filtro.'}
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Trabajo</th>
                <th>Para imprimir</th>
                <th>Archivos</th>
                <th>Estado</th>
                <th><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((q) => (
                <tr key={q.id}>
                  <td>
                    <div style={{ fontWeight: 800 }}>{q.productName}</div>
                    <div>{q.summary}</div>
                    <div className="hint">
                      {q.fileName} · {new Date(q.createdAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}
                    </div>
                    {supabase && isPending('queue', q.id) && <div className="hint">Subiendo a la nube…</div>}
                  </td>
                  <td style={{ fontWeight: 700 }}>{q.printNote ?? '—'}</td>
                  <td>
                    {q.files?.length ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {q.files.map((f, i) => {
                          const isPdf = f.name.endsWith('.pdf');
                          const loading = busy === `${q.id}:${i}`;
                          return (
                            <div key={f.name} style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                              <button
                                className={`btn btn-sm ${isPdf ? 'btn-primary' : 'btn-secondary'}`}
                                disabled={loading}
                                onClick={() => onDownload(q, i)}
                                title={f.name}
                              >
                                {loading ? 'Bajando…' : isPdf ? 'Descargar PDF' : 'Descargar contorno'}
                              </button>
                              {isPdf && (
                                <button className="btn btn-ghost btn-sm" disabled={loading} onClick={() => onOpen(q, i)}>
                                  Abrir para imprimir
                                </button>
                              )}
                              <span className="hint">
                                {kb(f.size)}
                                {f.big ? ' · solo en la compu que lo armó' : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="hint">Sin archivo (trabajo anterior)</span>
                    )}
                  </td>
                  <td>
                    <button className="pill btn-sm" aria-pressed={q.done} onClick={() => toggleDone(q)}>
                      {q.done ? 'Impreso' : 'Pendiente'}
                    </button>
                  </td>
                  <td>
                    <button className="btn btn-ghost btn-sm" onClick={() => onRemove(q)}>
                      Quitar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
