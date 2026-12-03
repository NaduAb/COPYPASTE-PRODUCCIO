// Biblioteca de diseños: se importan desde PDF (una página por diseño) o PNG con hueco transparente.
import { useEffect, useRef, useState } from 'react';
import { ImportProgress, importDesigns } from '../lib/designs/importDesigns';
import { Design, deleteDesign, listDesigns, putDesign } from '../lib/designs/store';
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
    const size = product.sizes[0];
    try {
      const r = await importDesigns(Array.from(list), product.id, size, setProgress);
      for (const d of r.designs) await putDesign(d);
      setFailed(r.failed);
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
        Marcos para elegir en cada producto. Importá un PDF (cada página es un diseño con una foto de muestra) o PNG con el
        lugar de la foto transparente. La app detecta sola dónde va la foto y respeta los adornos que van encima.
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
            accept="application/pdf,.pdf,image/png"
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
    </>
  );
}
