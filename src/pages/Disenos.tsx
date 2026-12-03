// Biblioteca de diseños: se importan desde PDF (una página por diseño) o imágenes PNG/JPG.
import { useEffect, useRef, useState } from 'react';
import { ImportProgress, importDesigns, makeThumb } from '../lib/designs/importDesigns';
import { WindowEditor } from '../components/WindowEditor';
import { POLAROID_FRAMES } from '../products/polaroids';
import type { Rect } from '../lib/units';
import { Design, deleteDesign, designFrame, listDesigns, putDesign } from '../lib/designs/store';
import { PRODUCTS } from '../products';
import { useCloudVersion } from '../lib/cloud/useCloud';

interface Props {
  notify: (msg: string) => void;
}

const DESIGN_PRODUCTS = PRODUCTS.filter((p) => p.designs);

export function Disenos({ notify }: Props) {
  const [productId, setProductId] = useState(DESIGN_PRODUCTS[0]?.id ?? '');
  const [items, setItems] = useState<Design[]>([]);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [failed, setFailed] = useState<{ name: string; reason: string }[]>([]);
  const [notes, setNotes] = useState<{ id: string; name: string; note: string }[]>([]);
  const [editing, setEditing] = useState<Design | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const product = DESIGN_PRODUCTS.find((p) => p.id === productId);

  const refresh = () => listDesigns(productId).then(setItems);
  const cloud = useCloudVersion();
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, cloud]);

  async function onImport(list: FileList | null) {
    if (!list?.length || !product) return;
    setFailed([]);
    setNotes([]);
    const size = product.sizes[0];
    // Lugar de la foto de siempre del producto, para imágenes en las que no se encuentra.
    const pf = POLAROID_FRAMES[size.label];
    const defaultWindow = pf ? { x: pf.side, y: pf.top, w: size.w - 2 * pf.side, h: size.h - pf.top - pf.bottom } : undefined;
    try {
      const r = await importDesigns(Array.from(list), product.id, size, setProgress, defaultWindow);
      for (const d of r.designs) await putDesign(d);
      setFailed(r.failed);
      setNotes(r.notes);
      await refresh();
      notify(`${r.designs.length} diseño${r.designs.length === 1 ? '' : 's'} importado${r.designs.length === 1 ? '' : 's'}.`);
    } catch (e) {
      console.error(e);
      notify('No se pudieron importar los diseños.');
    } finally {
      setProgress(null);
    }
  }

  async function onRename(d: Design) {
    const name = window.prompt('Nombre del diseño', d.name);
    if (!name || name === d.name) return;
    await putDesign({ ...d, name }, { onlyMeta: true });
    await refresh();
  }

  async function onSaveWindow(d: Design, window: Rect, punch: boolean) {
    try {
      const thumb = await makeThumb(await designFrame(d), window, d.w, d.h, punch);
      await putDesign({ ...d, window, punch: punch || undefined, thumb }, { onlyMeta: true });
      setNotes((n) => n.filter((x) => x.id !== d.id));
      await refresh();
      notify('Lugar de la foto guardado.');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo guardar.');
    }
  }

  async function onDelete(d: Design) {
    if (!window.confirm(`¿Borrar el diseño "${d.name}"?`)) return;
    await deleteDesign(d.id);
    await refresh();
  }

  async function onDeleteAll() {
    if (!window.confirm(`¿Borrar los ${items.length} diseños de ${product?.name}? No se puede deshacer.`)) return;
    for (const d of items) await deleteDesign(d.id);
    await refresh();
  }

  const busy = progress !== null;
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <>
      <h1 className="page-title">Diseños</h1>
      <div className="title-bar" />
      <p className="page-desc">
        Marcos para elegir en cada producto. Importá un PDF (cada página es un diseño con una foto de muestra) o una imagen
        PNG/JPG, con el lugar de la foto transparente o con una foto de muestra. La app detecta sola dónde va la foto; si no
        queda bien, corregilo con "Ajustar foto".
      </p>

      <div className="preview-tools" style={{ marginBottom: 16 }}>
        <div className="pills" role="group" aria-label="Producto">
          {DESIGN_PRODUCTS.map((p) => (
            <button key={p.id} className="pill" aria-pressed={p.id === productId} onClick={() => setProductId(p.id)}>
              {p.name} · {p.sizes[0].label}
            </button>
          ))}
        </div>
        <div className="actions">
          <button className="btn btn-ghost" disabled={busy || !items.length} onClick={onDeleteAll}>
            Borrar todos
          </button>
          <button className="btn btn-primary" disabled={busy} onClick={() => input.current?.click()}>
            Importar diseños
          </button>
          <input
            ref={input}
            type="file"
            hidden
            multiple
            accept="application/pdf,.pdf,image/png,image/jpeg"
            onChange={(e) => (onImport(e.target.files), (e.target.value = ''))}
          />
        </div>
      </div>

      {progress && (
        <section className="card" style={{ marginBottom: 16 }}>
          <div className="load-progress" role="status">
            <span>
              Importando {Math.min(progress.done + 1, progress.total)} de {progress.total}
              {progress.name ? `: ${progress.name}` : ''}…
            </span>
            <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-label="Importación de diseños">
              <i style={{ width: `${Math.max(pct, 3)}%` }} />
            </div>
            <span className="hint">Tarda unos segundos por diseño. Podés dejarlo trabajando.</span>
          </div>
        </section>
      )}

      {failed.length > 0 && (
        <ul className="warning-list" role="status" style={{ marginBottom: 16 }}>
          {failed.map((f) => (
            <li key={f.name}>
              {f.name}: {f.reason}
            </li>
          ))}
        </ul>
      )}

      {notes.length > 0 && (
        <ul className="design-notes" role="status">
          {notes.map((n) => {
            const d = items.find((x) => x.id === n.id);
            return (
              <li key={n.id}>
                <span>
                  {n.name}: {n.note}
                </span>
                {d && (
                  <button className="btn btn-ghost btn-sm" onClick={() => setEditing(d)}>
                    Ajustar foto
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <section className="card">
        {items.length === 0 ? (
          <p className="empty">Todavía no hay diseños de {product?.name}. Usá "Importar diseños".</p>
        ) : (
          <>
            <p className="hint" style={{ marginTop: 0 }}>
              {items.length} diseño{items.length === 1 ? '' : 's'}. El rectángulo gris es donde va la foto.
            </p>
            <div className="design-grid">
              {items.map((d) => (
                <figure key={d.id} className="design-card">
                  <img src={d.thumb} alt={`Diseño ${d.name}`} />
                  <figcaption>
                    <span className="design-name" title={d.name}>{d.name}</span>
                    <span className="hint">
                      Foto {d.window.w.toFixed(0)} × {d.window.h.toFixed(0)} mm
                    </span>
                    <span className="design-actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => setEditing(d)}>
                        Ajustar foto
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => onRename(d)}>
                        Renombrar
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => onDelete(d)} aria-label={`Borrar ${d.name}`}>
                        Borrar
                      </button>
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </>
        )}
      </section>

      {editing && (
        <WindowEditor
          key={editing.id}
          design={editing}
          onSave={(w, p) => void onSaveWindow(editing, w, p)}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
