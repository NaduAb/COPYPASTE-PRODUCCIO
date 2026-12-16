// Costo del trabajo que se está armando y precio sugerido, con los datos de "Papeles y costos".
import { useState } from 'react';
import { Formato, cotizar, materialesPara, Trabajo } from '../lib/costs/model';
import { useCosts } from '../lib/costs/store';
import { NumField } from './NumField';

interface Props {
  trabajo: Trabajo;
  /** false si todavía no hay nada para cotizar (no entra, no hay archivo…). */
  listo: boolean;
}

const pesos = (n: number, dec = 0) => `$${n.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;

export function CostCard({ trabajo, listo }: Props) {
  const [cfg, save] = useCosts();
  const [cobrar, setCobrar] = useState<number | undefined>(undefined);
  const id = trabajo.productId;
  const p = cfg.productos[id] ?? {};
  const f: Formato = trabajo.formato;
  const materiales = materialesPara(cfg, f);
  const roll = f === 'ROLL610';

  const setProd = (patch: typeof p) => save({ ...cfg, productos: { ...cfg.productos, [id]: { ...p, ...patch } } });

  if (!cfg.materiales.length) {
    return (
      <section className="card cost-card" aria-labelledby="cost-h">
        <h2 id="cost-h">Costo y precio</h2>
        <p className="hint" style={{ margin: 0 }}>
          Todavía no cargaste los costos: importalos o cargalos en <strong>Papeles y costos</strong> (menú de la izquierda).
        </p>
      </section>
    );
  }

  const q = cotizar(cfg, trabajo);
  const margen = cobrar !== undefined && q.costo > 0 ? ((cobrar - q.costo) / q.costo) * 100 : null;
  const unidad = (v: number) => (trabajo.unidades > 0 ? ` · ${pesos(v / trabajo.unidades, 2)} c/u` : '');

  return (
    <section className="card cost-card" aria-labelledby="cost-h">
      <h2 id="cost-h">
        Costo y precio
      </h2>

      <div className="settings-row">
        <label className="label" htmlFor="cost-mat">
          {roll ? 'Material' : 'Papel'}
        </label>
        <select id="cost-mat" value={p.material?.[f] ?? ''} onChange={(e) => setProd({ material: { ...p.material, [f]: e.target.value || undefined } })}>
          <option value="">{materiales.length ? 'Elegí…' : roll ? 'No hay rollos cargados' : `No hay papeles ${f} cargados`}</option>
          {materiales.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nombre}
            </option>
          ))}
        </select>
      </div>

      {!roll && cfg.terminaciones.length > 0 && (
        <div className="subsection">
          <span className="label">Terminaciones</span>
          <div className="cost-checks">
            {cfg.terminaciones.map((t) => {
              const on = p.terminaciones?.includes(t.id) ?? false;
              return (
                <label key={t.id}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => setProd({ terminaciones: on ? p.terminaciones!.filter((x) => x !== t.id) : [...(p.terminaciones ?? []), t.id] })}
                  />
                  {t.nombre}
                </label>
              );
            })}
          </div>
        </div>
      )}

      {!listo ? (
        <p className="hint">Armá el trabajo para ver el costo.</p>
      ) : (
        <>
          {q.lineas.length > 0 && (
            <table className="cost-lines">
              <tbody>
                {q.lineas.map((l) => (
                  <tr key={l.concepto}>
                    <td>
                      {l.concepto} <span className="det">{l.detalle}</span>
                    </td>
                    <td>{pesos(l.monto, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="cost-totals">
            <div>
              <div className="stat-label">Te cuesta</div>
              <div className="cost-big">{pesos(q.costo)}</div>
              <div className="stat-sub">{trabajo.unidades > 0 ? `${pesos(q.costo / trabajo.unidades, 2)} c/u` : ''}</div>
            </div>
            <div>
              <div className="stat-label">Precio sugerido</div>
              <div className="cost-big">{q.precio === null ? '—' : pesos(q.precio)}</div>
              <div className="stat-sub">
                {q.precio === null ? (q.faltan.includes('elegí el material') ? 'elegí el material' : 'falta la ganancia') : `+${p.ganancia} %${unidad(q.precio)}`}
              </div>
            </div>
            <div>
              <div className="stat-label">Si cobrás</div>
              <NumField label="precio que vas a cobrar" value={cobrar} suffix="$" onChange={setCobrar} />
              <div className="stat-sub" style={margen !== null && margen < 0 ? { color: '#b00020' } : undefined}>
                {margen === null ? 'probá otro precio' : `${margen < 0 ? 'perdés' : 'ganás'} ${pesos(Math.abs(cobrar! - q.costo))} (${Math.round(margen)} %)`}
              </div>
            </div>
          </div>

          <div className="settings-row" style={{ marginTop: 10 }}>
            <span className="label">Ganancia de este producto</span>
            <NumField label="ganancia de este producto" value={p.ganancia} suffix="%" onChange={(ganancia) => setProd({ ganancia })} />
          </div>

          {q.faltan.length > 0 && (
            <ul className="warning-list" role="status" style={{ marginTop: 10 }}>
              {q.faltan.map((x) => (
                <li key={x}>Para que la cuenta sea completa: {x}.</li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
