import { useEffect, useRef, useState } from 'react';
import { useCloudVersion } from '../lib/cloud/useCloud';
import { download } from '../lib/pdf/export';
import { SHEETS } from '../lib/sheets';
import { resolveSize } from '../lib/plan';
import { Template, deleteTemplate, exportTemplatesJson, importTemplatesJson, listTemplates } from '../lib/templates';
import { getProduct } from '../products';

interface Props {
  onUse: (t: Template) => void;
  notify: (msg: string) => void;
}

export function Plantillas({ onUse, notify }: Props) {
  const [items, setItems] = useState<Template[]>(listTemplates);
  // Si la nube trajo cambios de otra compu, se vuelve a leer.
  const cloud = useCloudVersion();
  useEffect(() => setItems(listTemplates()), [cloud]);
  const input = useRef<HTMLInputElement>(null);

  async function onImport(file: File | undefined) {
    if (!file) return;
    try {
      const n = importTemplatesJson(await file.text());
      setItems(listTemplates());
      notify(`${n} plantilla${n === 1 ? '' : 's'} importada${n === 1 ? '' : 's'}.`);
    } catch {
      notify('El archivo no es un JSON de plantillas válido.');
    }
  }

  return (
    <>
      <h1 className="page-title">Plantillas guardadas</h1>
      <div className="title-bar" />
      <p className="page-desc">Producto, medida, pliego y ajustes listos para reusar.</p>
      <div className="actions" style={{ marginBottom: 16 }}>
        <button className="btn btn-secondary" disabled={!items.length} onClick={() => download(exportTemplatesJson(), 'plantillas-copypaste.json', 'application/json')}>
          Exportar JSON
        </button>
        <button className="btn btn-ghost" onClick={() => input.current?.click()}>
          Importar JSON
        </button>
        <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => (onImport(e.target.files?.[0]), (e.target.value = ''))} />
      </div>
      <section className="card">
        {items.length === 0 ? (
          <p className="empty">Todavía no guardaste plantillas. Usá "Guardar plantilla" en cualquier producto.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Producto</th>
                <th>Medida</th>
                <th>Pliego</th>
                <th>Sangrado / sep. / margen</th>
                <th><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {items.map((t) => {
                const p = getProduct(t.productId);
                const s = t.settings;
                return (
                  <tr key={t.id}>
                    <td style={{ fontWeight: 800 }}>{t.name}</td>
                    <td>{p?.name ?? t.productId}</td>
                    <td>{p ? resolveSize(p, s).label : '—'}</td>
                    <td>{SHEETS[s.sheet]?.label ?? s.sheet}</td>
                    <td>
                      {s.bleed} / {s.gap} / {s.margin} mm
                    </td>
                    <td style={{ display: 'flex', gap: 8 }}>
                      <button className="btn btn-primary btn-sm" disabled={!p} onClick={() => onUse(t)}>
                        Usar
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => (deleteTemplate(t.id), setItems(listTemplates()))}>
                        Borrar
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
