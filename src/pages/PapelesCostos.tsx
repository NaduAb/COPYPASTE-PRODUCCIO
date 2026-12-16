// Papeles y costos: lo que cuesta cada material, la tinta, las terminaciones, la hora de trabajo
// y la ganancia de cada producto. Con esto, cada producto muestra su costo y el precio sugerido.
import { useRef, useState } from 'react';
import { NumField } from '../components/NumField';
import { PRODUCTS } from '../products';
import { supabase } from '../lib/cloud/client';
import { isCostsCloudMissing } from '../lib/cloud/sync';
import {
  CostConfig,
  Material,
  ProductoCostos,
  EMPTY_CONFIG,
  Terminacion,
  actualizarPrecios,
  costoTerminacion,
  costoUnitario,
  diasDesde,
  importarCostos,
  tintaPorCara,
  tintaPorMetro,
} from '../lib/costs/model';
import { useCosts } from '../lib/costs/store';
import { download } from '../lib/pdf/export';

interface Props {
  notify: (msg: string) => void;
}

/** Productos que se cotizan (los de la lista + stickers surtidos). */
export const COST_PRODUCTS = [...PRODUCTS.map((p) => ({ id: p.id, name: p.name })), { id: 'stickers-mix', name: 'Stickers surtidos' }];

/** Precios con más de estos días se marcan para revisar. */
const VIEJO_DIAS = 30;

const uid = () => Math.random().toString(36).slice(2, 10);
const hoy = () => new Date().toISOString().slice(0, 10);
const pesos = (n: number | null, dec = 0) =>
  n === null ? '—' : `$${n.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;

function TextField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() && draft !== value) onChange(draft.trim());
    setDraft(null);
  };
  return (
    <input
      className="text-field"
      type="text"
      aria-label={label}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}

export function PapelesCostos({ notify }: Props) {
  const [cfg, save] = useCosts();
  const fileInput = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<CostConfig>) => save({ ...cfg, ...patch });

  const setMaterial = (id: string, patch: Partial<Material>, precioCambio = false) =>
    set({ materiales: cfg.materiales.map((m) => (m.id === id ? { ...m, ...patch, ...(precioCambio ? { fecha: hoy() } : {}) } : m)) });
  const setTerm = (id: string, patch: Partial<Terminacion>) => set({ terminaciones: cfg.terminaciones.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
  const setProd = (id: string, patch: Partial<ProductoCostos>) => set({ productos: { ...cfg.productos, [id]: { ...cfg.productos[id], ...patch } } });

  async function onImport(file: File) {
    try {
      const data = JSON.parse(await file.text());
      if (data?.tipo === 'copypaste-costos' && data.config) {
        // Una copia exportada desde acá: reemplaza todo.
        if (!window.confirm('Esta copia reemplaza todos los costos cargados. ¿Seguimos?')) return;
        save({ ...EMPTY_CONFIG, ...data.config });
        return notify('Copia de costos cargada.');
      }
      const { config, resumen } = importarCostos(cfg, data);
      save(config);
      notify(`Costos importados. ${resumen.join(' ')}`);
    } catch (e) {
      notify(e instanceof Error ? `No se pudo importar: ${e.message}` : 'No se pudo importar el archivo.');
    }
  }

  function onExport() {
    download(new TextEncoder().encode(JSON.stringify({ tipo: 'copypaste-costos', version: 1, config: cfg }, null, 2)), `costos_${hoy()}.json`, 'application/json');
  }

  function onInflacion() {
    const t = window.prompt('¿Cuánto subieron los precios? (en %). Se actualizan todos los materiales, la tinta y las terminaciones con precio fijo.', '10');
    if (t === null) return;
    const pct = parseFloat(t.replace(',', '.'));
    if (Number.isNaN(pct) || pct <= -100) return notify('Escribí un porcentaje, por ejemplo 10.');
    save(actualizarPrecios(cfg, pct, hoy()));
    notify(`Precios actualizados ${pct > 0 ? '+' : ''}${String(pct).replace('.', ',')} %.`);
  }

  const hojas = cfg.materiales.filter((m) => m.tipo === 'hoja');
  const rollos = cfg.materiales.filter((m) => m.tipo === 'rollo');
  const viejos = cfg.materiales.filter((m) => {
    const d = diasDesde(m.fecha);
    return d === null || d > VIEJO_DIAS;
  }).length;

  const fechaCell = (m: Material) => {
    const d = diasDesde(m.fecha);
    const old = d === null || d > VIEJO_DIAS;
    return (
      <td className={old ? 'cost-old' : 'hint'} title={old ? 'Revisá este precio' : undefined}>
        {m.fecha ? new Date(m.fecha + 'T12:00:00').toLocaleDateString('es-AR', { dateStyle: 'short' }) : 'sin fecha'}
        {old && ' ⚠'}
      </td>
    );
  };

  const materialRows = (list: Material[], rollo: boolean) =>
    list.map((m) => (
      <tr key={m.id}>
        <td>
          <TextField label="nombre del material" value={m.nombre} onChange={(nombre) => setMaterial(m.id, { nombre })} />
          {m.proveedor && <div className="hint">{m.proveedor}</div>}
        </td>
        <td>
          {rollo ? (
            <NumField label={`ancho de ${m.nombre}`} value={m.anchoMm} suffix="mm" onChange={(anchoMm) => setMaterial(m.id, { anchoMm })} />
          ) : (
            <div className="pills" role="group" aria-label={`formato de ${m.nombre}`}>
              {(['A4', 'A3'] as const).map((f) => (
                <button key={f} className="pill btn-sm" aria-pressed={m.formato === f} onClick={() => setMaterial(m.id, { formato: f })}>
                  {f}
                </button>
              ))}
            </div>
          )}
        </td>
        <td>
          <NumField label={`${rollo ? 'metros' : 'hojas'} de ${m.nombre}`} value={m.cantidad || undefined} suffix={rollo ? 'm' : 'hojas'} onChange={(v) => setMaterial(m.id, { cantidad: v ?? 0 })} />
        </td>
        <td>
          <NumField label={`precio de ${m.nombre}`} value={m.precio || undefined} suffix="$" onChange={(v) => setMaterial(m.id, { precio: v ?? 0 }, true)} />
        </td>
        <td style={{ fontWeight: 800 }}>
          {costoUnitario(m) === null ? <span className="cost-old">falta dato</span> : `${pesos(costoUnitario(m), 2)} / ${rollo ? 'm' : 'hoja'}`}
        </td>
        {fechaCell(m)}
        <td>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => window.confirm(`¿Borrar "${m.nombre}"?`) && set({ materiales: cfg.materiales.filter((x) => x.id !== m.id) })}
          >
            Quitar
          </button>
        </td>
      </tr>
    ));

  const addMaterial = (tipo: 'hoja' | 'rollo') =>
    set({
      materiales: [
        ...cfg.materiales,
        { id: `${tipo}-${uid()}`, nombre: tipo === 'hoja' ? 'Papel nuevo' : 'Rollo nuevo', tipo, formato: tipo === 'hoja' ? 'A4' : undefined, anchoMm: tipo === 'rollo' ? 610 : undefined, cantidad: 0, precio: 0, fecha: hoy() },
      ],
    });

  return (
    <>
      <h1 className="page-title">Papeles y costos</h1>
      <div className="title-bar" />
      <p className="page-desc">
        Lo que te cuesta cada cosa. Con estos datos, cada producto te muestra el costo del trabajo y el precio sugerido.
        {supabase ? ' Se guarda en la nube: es lo mismo en todas las compus.' : ''}
      </p>
      {supabase && isCostsCloudMissing() && (
        <ul className="warning-list" role="status" style={{ marginBottom: 16 }}>
          <li>Falta crear la tabla de ajustes en Supabase: corré de nuevo supabase/schema.sql. Mientras tanto, los costos quedan solo en esta compu.</li>
        </ul>
      )}

      <div className="actions" style={{ marginBottom: 16 }}>
        <button className="btn btn-primary" onClick={() => fileInput.current?.click()}>
          Importar archivo de costos
        </button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && void onImport(e.target.files[0]).then(() => (e.target.value = ''))} />
        <button className="btn btn-secondary" onClick={onInflacion} disabled={!cfg.materiales.length}>
          Actualizar precios por inflación
        </button>
        <button className="btn btn-ghost" onClick={onExport}>
          Exportar copia
        </button>
        {viejos > 0 && <span className="cost-old" style={{ alignSelf: 'center' }}>⚠ {viejos} precio{viejos === 1 ? '' : 's'} sin fecha o de hace más de {VIEJO_DIAS} días</span>}
      </div>

      <section className="card" aria-labelledby="gen-h" style={{ marginBottom: 16 }}>
        <h2 id="gen-h">Generales</h2>
        <div className="cost-general">
          <label>
            <span className="label">Tinta por hoja A4 (una cara)</span>
            <NumField label="tinta por hoja A4" value={cfg.tintaA4 || undefined} suffix="$" onChange={(v) => set({ tintaA4: v ?? 0 })} />
            <span className="hint">
              A3: {pesos(tintaPorCara(cfg, 'A3'), 2)} · rollo 61 cm: {pesos(tintaPorMetro(cfg), 2)} por metro (por superficie)
            </span>
          </label>
          <label>
            <span className="label">Valor de tu hora de trabajo</span>
            <NumField label="valor de la hora" value={cfg.valorHora || undefined} suffix="$ / h" onChange={(v) => set({ valorHora: v ?? 0 })} />
            <span className="hint">Para la mano de obra. Vacío = no se cuenta.</span>
          </label>
          <label>
            <span className="label">Desperdicio</span>
            <NumField label="desperdicio" value={cfg.desperdicio} suffix="%" onChange={(v) => set({ desperdicio: v ?? 0 })} />
            <span className="hint">Hojas que se pierden en pruebas y errores.</span>
          </label>
          <div>
            <span className="label" id="red-l">Redondear el precio a</span>
            <div className="pills" role="group" aria-labelledby="red-l">
              {[10, 50, 100, 500].map((r) => (
                <button key={r} className="pill btn-sm" aria-pressed={cfg.redondeo === r} onClick={() => set({ redondeo: r })}>
                  ${r}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="card" aria-labelledby="prod-h" style={{ marginBottom: 16 }}>
        <h2 id="prod-h">Ganancia y tiempos por producto</h2>
        <p className="hint" style={{ marginTop: 0 }}>
          Ganancia sobre el costo: 100 % es cobrar el doble de lo que te cuesta. Los minutos son de mano de obra: por cada pliego (imprimir, cortar) y fijos por
          trabajo (preparar el archivo, atender).
        </p>
        <table className="table cost-table">
          <thead>
            <tr>
              <th>Producto</th>
              <th>Ganancia</th>
              <th>Minutos por pliego</th>
              <th>Minutos por trabajo</th>
            </tr>
          </thead>
          <tbody>
            {COST_PRODUCTS.map((p) => {
              const c = cfg.productos[p.id] ?? {};
              return (
                <tr key={p.id}>
                  <td style={{ fontWeight: 800 }}>{p.name}</td>
                  <td>
                    <NumField label={`ganancia de ${p.name}`} value={c.ganancia} suffix="%" onChange={(ganancia) => setProd(p.id, { ganancia })} />
                  </td>
                  <td>
                    <NumField label={`minutos por pliego de ${p.name}`} value={c.minPorPliego} suffix="min" onChange={(minPorPliego) => setProd(p.id, { minPorPliego })} />
                  </td>
                  <td>
                    <NumField label={`minutos por trabajo de ${p.name}`} value={c.minPorTrabajo} suffix="min" onChange={(minPorTrabajo) => setProd(p.id, { minPorTrabajo })} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="card" aria-labelledby="hojas-h" style={{ marginBottom: 16 }}>
        <h2 id="hojas-h">
          Papeles en hoja
          <button className="btn btn-secondary btn-sm" onClick={() => addMaterial('hoja')}>
            Agregar papel
          </button>
        </h2>
        {hojas.length === 0 ? (
          <p className="empty">Todavía no hay papeles. Importá tu archivo de costos o agregalos a mano.</p>
        ) : (
          <table className="table cost-table">
            <thead>
              <tr>
                <th>Papel</th>
                <th>Formato</th>
                <th>Trae</th>
                <th>Precio</th>
                <th>Costo</th>
                <th>Fecha</th>
                <th><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>{materialRows(hojas, false)}</tbody>
          </table>
        )}
      </section>

      <section className="card" aria-labelledby="rollos-h" style={{ marginBottom: 16 }}>
        <h2 id="rollos-h">
          Rollos
          <button className="btn btn-secondary btn-sm" onClick={() => addMaterial('rollo')}>
            Agregar rollo
          </button>
        </h2>
        {rollos.length === 0 ? (
          <p className="empty">Todavía no hay rollos.</p>
        ) : (
          <table className="table cost-table">
            <thead>
              <tr>
                <th>Rollo</th>
                <th>Ancho</th>
                <th>Trae</th>
                <th>Precio</th>
                <th>Costo</th>
                <th>Fecha</th>
                <th><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>{materialRows(rollos, true)}</tbody>
          </table>
        )}
      </section>

      <section className="card" aria-labelledby="term-h">
        <h2 id="term-h">
          Terminaciones
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => set({ terminaciones: [...cfg.terminaciones, { id: `term-${uid()}`, nombre: 'Terminación nueva', modo: 'fijo' }] })}
          >
            Agregar terminación
          </button>
        </h2>
        <p className="hint" style={{ marginTop: 0 }}>
          Se suman por pliego. Pueden salir de un rollo (ej.: laminado: usa el largo del pliego por cada cara) o tener un precio fijo por pliego.
        </p>
        {cfg.terminaciones.length === 0 ? (
          <p className="empty">Todavía no hay terminaciones.</p>
        ) : (
          <table className="table cost-table">
            <thead>
              <tr>
                <th>Terminación</th>
                <th>Cómo se calcula</th>
                <th>Por pliego A4</th>
                <th>Por pliego A3</th>
                <th><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {cfg.terminaciones.map((t) => (
                <tr key={t.id}>
                  <td>
                    <TextField label="nombre de la terminación" value={t.nombre} onChange={(nombre) => setTerm(t.id, { nombre })} />
                  </td>
                  <td>
                    <div className="pills" role="group" aria-label={`cálculo de ${t.nombre}`}>
                      <button className="pill btn-sm" aria-pressed={t.modo === 'rollo'} onClick={() => setTerm(t.id, { modo: 'rollo' })}>
                        De un rollo
                      </button>
                      <button className="pill btn-sm" aria-pressed={t.modo === 'fijo'} onClick={() => setTerm(t.id, { modo: 'fijo' })}>
                        Precio fijo
                      </button>
                    </div>
                    {t.modo === 'rollo' && (
                      <div className="cost-term-roll">
                        <select aria-label={`rollo de ${t.nombre}`} value={t.materialId ?? ''} onChange={(e) => setTerm(t.id, { materialId: e.target.value || undefined })}>
                          <option value="">Elegí el rollo…</option>
                          {rollos.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.nombre}
                            </option>
                          ))}
                        </select>
                        <NumField label={`caras de ${t.nombre}`} value={t.veces ?? 1} suffix="cara(s)" onChange={(v) => setTerm(t.id, { veces: Math.max(1, Math.round(v ?? 1)) })} />
                      </div>
                    )}
                  </td>
                  {t.modo === 'fijo' ? (
                    <>
                      <td>
                        <NumField label={`${t.nombre} A4`} value={t.precioA4} suffix="$" onChange={(precioA4) => setTerm(t.id, { precioA4 })} />
                      </td>
                      <td>
                        <NumField label={`${t.nombre} A3`} value={t.precioA3} suffix="$" onChange={(precioA3) => setTerm(t.id, { precioA3 })} />
                      </td>
                    </>
                  ) : (
                    <>
                      <td style={{ fontWeight: 800 }}>{pesos(costoTerminacion(t, 'A4', cfg), 2)}</td>
                      <td style={{ fontWeight: 800 }}>{pesos(costoTerminacion(t, 'A3', cfg), 2)}</td>
                    </>
                  )}
                  <td>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => window.confirm(`¿Borrar "${t.nombre}"?`) && set({ terminaciones: cfg.terminaciones.filter((x) => x.id !== t.id) })}
                    >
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
