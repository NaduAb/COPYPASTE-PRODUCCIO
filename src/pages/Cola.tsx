// Cola de impresión: cada trabajo guarda el PDF del pliego (y el contorno en stickers)
// para descargarlo o abrirlo e imprimir desde acá.
import { useState } from 'react';
import { getFiles } from '../lib/fileStore';
import { QueueEntry, listQueue, removeFromQueue, updateQueue } from '../lib/templates';

interface Props {
  notify: (msg: string) => void;
}

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function Cola({ notify }: Props) {
  const [items, setItems] = useState<QueueEntry[]>(listQueue);
  const [filter, setFilter] = useState<'pendientes' | 'impresos' | 'todos'>('pendientes');
  const refresh = () => setItems(listQueue());

  const toggleDone = (id: string) => {
    const next = items.map((x) => (x.id === id ? { ...x, done: !x.done } : x));
    updateQueue(next);
    setItems(next);
  };

  async function fileUrl(entryId: string, name: string): Promise<string | null> {
    const f = (await getFiles(entryId)).find((x) => x.name === name);
    if (!f) {
      notify('No se encontró el archivo en este navegador.');
      return null;
    }
    return URL.createObjectURL(f.data);
  }

  async function onDownload(entryId: string, name: string) {
    const url = await fileUrl(entryId, name);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function onOpen(entryId: string, name: string) {
    // Se abre la pestaña antes del await para que el navegador no la bloquee.
    const win = window.open('', '_blank');
    const url = await fileUrl(entryId, name);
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
        Cada trabajo guarda el PDF del pliego listo para imprimir. Los archivos quedan en este navegador.
      </p>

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
                  </td>
                  <td style={{ fontWeight: 700 }}>{q.printNote ?? '—'}</td>
                  <td>
                    {q.files?.length ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {q.files.map((f) => {
                          const isPdf = f.name.endsWith('.pdf');
                          return (
                            <div key={f.name} style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                              <button className={`btn btn-sm ${isPdf ? 'btn-primary' : 'btn-secondary'}`} onClick={() => onDownload(q.id, f.name)} title={f.name}>
                                {isPdf ? 'Descargar PDF' : 'Descargar contorno'}
                              </button>
                              {isPdf && (
                                <button className="btn btn-ghost btn-sm" onClick={() => onOpen(q.id, f.name)}>
                                  Abrir para imprimir
                                </button>
                              )}
                              <span className="hint">{kb(f.size)}</span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="hint">Sin archivo (trabajo anterior)</span>
                    )}
                  </td>
                  <td>
                    <button className="pill btn-sm" aria-pressed={q.done} onClick={() => toggleDone(q.id)}>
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
