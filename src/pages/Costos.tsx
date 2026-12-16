// Panel de costos: para mirar de un vistazo cuánto cuesta cada cosa y cotizar rápido.
// Los datos se cargan en Configuración → Papeles y costos; acá solo se leen.
import { useMemo, useState } from 'react';
import { NumField } from '../components/NumField';
import {
  CostConfig,
  Formato,
  Material,
  costoTerminacion,
  costoUnitario,
  cotizar,
  diasDesde,
  materialesPara,
  tintaPorCara,
  tintaPorMetro,
} from '../lib/costs/model';
import { useCosts } from '../lib/costs/store';
import { COST_PRODUCTS } from './PapelesCostos';

interface Props {
  onEditar: () => void;
}

const VIEJO_DIAS = 30;
const AREA_A4 = 0.21 * 0.297;
const pesos = (n: number | null, dec = 0) =>
  n === null ? '—' : `$${n.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
const FORMATOS: { id: Formato; label: string }[] = [
  { id: 'A4', label: 'A4' },
  { id: 'A3', label: 'A3' },
  { id: 'ROLL610', label: 'Rollo' },
];

/** Medidas típicas en el rollo de 24": largo que gasta y superficie impresa (m²). */
const MEDIDAS_ROLLO = [
  { label: '1 metro', largo: 1, area: (ancho: number) => ancho / 1000 },
  { label: 'A1', largo: 0.841, area: () => 0.594 * 0.841 },
  { label: 'A2', largo: 0.42, area: () => 0.42 * 0.594 },
];

function Barra({ v, max }: { v: number; max: number }) {
  return (
    <span className="cost-bar" aria-hidden="true">
      <span style={{ width: `${max > 0 ? Math.max(2, (v / max) * 100) : 0}%` }} />
    </span>
  );
}

/** Lo que falta o conviene revisar, en palabras. */
function pendientes(cfg: CostConfig): string[] {
  const r: string[] = [];
  if (!(cfg.tintaA4 > 0)) r.push('Cargá el costo de tinta por hoja A4.');
  if (!(cfg.valorHora > 0)) r.push('Cargá el valor de tu hora: sin eso la mano de obra no se cuenta.');
  for (const m of cfg.materiales) {
    if (costoUnitario(m) === null) r.push(`${m.nombre}: falta ${m.cantidad > 0 ? 'el precio' : m.tipo === 'rollo' ? 'cuántos metros trae' : 'cuántas hojas trae'}.`);
  }
  const viejos = cfg.materiales.filter((m) => {
    const d = diasDesde(m.fecha);
    return d === null || d > VIEJO_DIAS;
  });
  if (viejos.length) r.push(`Revisá ${viejos.length === 1 ? 'el precio' : `${viejos.length} precios`} sin fecha o de hace más de ${VIEJO_DIAS} días: ${viejos.map((m) => m.nombre).join(', ')}.`);
  const sinGanancia = COST_PRODUCTS.filter((p) => cfg.productos[p.id]?.ganancia === undefined);
  if (sinGanancia.length) r.push(`Sin ganancia cargada: ${sinGanancia.map((p) => p.name).join(', ')}.`);
  return r;
}

export function Costos({ onEditar }: Props) {
  const [cfg] = useCosts();
  const [fmtHojas, setFmtHojas] = useState<'A4' | 'A3'>('A4');
  const [termHojas, setTermHojas] = useState('');

  if (!cfg.materiales.length) {
    return (
      <>
        <h1 className="page-title">Costos</h1>
        <div className="title-bar" />
        <p className="empty">
          Todavía no hay costos cargados.{' '}
          <button className="btn btn-primary btn-sm" onClick={onEditar}>
            Cargarlos en Papeles y costos
          </button>
        </p>
      </>
    );
  }

  const viejos = cfg.materiales.filter((m) => {
    const d = diasDesde(m.fecha);
    return d === null || d > VIEJO_DIAS;
  }).length;

  // Hojas impresas
  const term = cfg.terminaciones.find((t) => t.id === termHojas);
  const extra = term ? costoTerminacion(term, fmtHojas, cfg) ?? 0 : 0;
  const hojas = materialesPara(cfg, fmtHojas)
    .map((m) => {
      const papel = costoUnitario(m);
      const tinta = tintaPorCara(cfg, fmtHojas);
      return { m, papel, una: papel === null ? null : papel + tinta + extra, dos: papel === null ? null : papel + 2 * tinta + extra };
    })
    .sort((a, b) => (a.una ?? Infinity) - (b.una ?? Infinity));
  const maxHoja = Math.max(0, ...hojas.map((h) => h.dos ?? 0));

  // Rollos
  const rollos = materialesPara(cfg, 'ROLL610');
  const filaRollo = (m: Material) => {
    const pm = costoUnitario(m);
    const ancho = m.anchoMm ?? 610;
    return {
      m,
      pm,
      medidas: MEDIDAS_ROLLO.map((x) => (pm === null ? null : pm * x.largo + cfg.tintaA4 * (x.area(ancho) / AREA_A4))),
    };
  };
  const filasRollo = rollos.map(filaRollo).sort((a, b) => (a.pm ?? Infinity) - (b.pm ?? Infinity));
  const maxRollo = Math.max(0, ...filasRollo.map((f) => f.medidas[0] ?? 0));

  // Por producto: un pliego (o un metro) con lo que tiene elegido, sin los minutos fijos por trabajo.
  const productos = COST_PRODUCTS.map((p) => {
    const pc = cfg.productos[p.id] ?? {};
    const f = (['A4', 'A3', 'ROLL610'] as Formato[]).find((x) => pc.material?.[x] && materialesPara(cfg, x).some((m) => m.id === pc.material![x]));
    if (!f) return { p, pc, f: undefined };
    const sinFijo: CostConfig = { ...cfg, productos: { ...cfg.productos, [p.id]: { ...pc, minPorTrabajo: 0 } } };
    const roll = f === 'ROLL610';
    const q = cotizar(sinFijo, { productId: p.id, formato: f, hojas: roll ? 0 : 1, caras: 1, metros: roll ? 1 : 0, unidades: 0 });
    const mat = cfg.materiales.find((m) => m.id === pc.material![f]);
    return { p, pc, f, q, mat, precio: pc.ganancia !== undefined && q.costo > 0 ? q.costo * (1 + pc.ganancia / 100) : null };
  });

  const faltan = pendientes(cfg);

  return (
    <>
      <h1 className="page-title">Costos</h1>
      <div className="title-bar" />
      <p className="page-desc">
        Cuánto te cuesta cada cosa, de un vistazo. Para cambiar un precio:{' '}
        <button className="btn btn-ghost btn-sm" onClick={onEditar}>
          Papeles y costos
        </button>
      </p>

      <div className="stats" role="list" aria-label="Datos generales" style={{ marginBottom: 16 }}>
        <div className="stat" role="listitem">
          <div className="stat-label">Tinta por cara</div>
          <div className="stat-value">{pesos(cfg.tintaA4, 2)}</div>
          <div className="stat-sub">
            A4 · A3 {pesos(tintaPorCara(cfg, 'A3'), 2)} · rollo {pesos(tintaPorMetro(cfg), 2)}/m
          </div>
        </div>
        <div className="stat" role="listitem">
          <div className="stat-label">Tu hora</div>
          <div className="stat-value">{cfg.valorHora > 0 ? pesos(cfg.valorHora) : '—'}</div>
          <div className="stat-sub">{cfg.valorHora > 0 ? `${pesos(cfg.valorHora / 60, 2)} por minuto` : 'sin cargar'}</div>
        </div>
        <div className="stat" role="listitem">
          <div className="stat-label">Desperdicio</div>
          <div className="stat-value">{cfg.desperdicio} %</div>
          <div className="stat-sub">se suma a papel y tinta</div>
        </div>
        <div className="stat" role="listitem">
          <div className="stat-label">Precios a revisar</div>
          <div className="stat-value" style={viejos ? { color: '#a14b00' } : undefined}>
            {viejos}
          </div>
          <div className="stat-sub">sin fecha o de más de {VIEJO_DIAS} días</div>
        </div>
      </div>

      {faltan.length > 0 && (
        <ul className="warning-list" role="status" style={{ marginBottom: 16 }}>
          {faltan.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}

      <Cotizador />

      <section className="card" aria-labelledby="ch-h" style={{ marginBottom: 16 }}>
        <h2 id="ch-h">
          Cuánto te cuesta cada hoja impresa
          <div className="pills" role="group" aria-label="Formato de hoja">
            {(['A4', 'A3'] as const).map((f) => (
              <button key={f} className="pill btn-sm" aria-pressed={fmtHojas === f} onClick={() => setFmtHojas(f)}>
                {f}
              </button>
            ))}
          </div>
        </h2>
        {cfg.terminaciones.length > 0 && (
          <div className="settings-row" style={{ marginBottom: 6 }}>
            <label className="label" htmlFor="ch-term">
              Sumar terminación
            </label>
            <select id="ch-term" className="cost-select" value={termHojas} onChange={(e) => setTermHojas(e.target.value)}>
              <option value="">Ninguna</option>
              {cfg.terminaciones.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>
          </div>
        )}
        {hojas.length === 0 ? (
          <p className="empty">No hay papeles {fmtHojas} cargados.</p>
        ) : (
          <table className="table cost-table">
            <thead>
              <tr>
                <th>Papel</th>
                <th>Papel solo</th>
                <th>Impresa 1 cara</th>
                <th>Impresa 2 caras</th>
                <th style={{ width: '28%' }}>
                  <span className="sr-only">Comparación</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {hojas.map(({ m, papel, una, dos }) => (
                <tr key={m.id}>
                  <td style={{ fontWeight: 800 }}>{m.nombre}</td>
                  <td>{papel === null ? <span className="cost-old">falta dato</span> : pesos(papel, 2)}</td>
                  <td style={{ fontWeight: 800 }}>{pesos(una, 2)}</td>
                  <td style={{ fontWeight: 800 }}>{pesos(dos, 2)}</td>
                  <td>{una !== null && <Barra v={una} max={maxHoja} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="hint" style={{ marginBottom: 0 }}>
          Papel + tinta{term ? ` + ${term.nombre}` : ''}, sin desperdicio ni mano de obra. La barra compara la hoja de 1 cara.
        </p>
      </section>

      {filasRollo.length > 0 && (
        <section className="card" aria-labelledby="cr-h" style={{ marginBottom: 16 }}>
          <h2 id="cr-h">Rollos del plotter</h2>
          <table className="table cost-table">
            <thead>
              <tr>
                <th>Rollo</th>
                <th>Material por metro</th>
                {MEDIDAS_ROLLO.map((x) => (
                  <th key={x.label}>{x.label} impreso</th>
                ))}
                <th style={{ width: '22%' }}>
                  <span className="sr-only">Comparación</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filasRollo.map(({ m, pm, medidas }) => (
                <tr key={m.id}>
                  <td style={{ fontWeight: 800 }}>{m.nombre}</td>
                  <td>{pm === null ? <span className="cost-old">falta dato</span> : pesos(pm, 2)}</td>
                  {medidas.map((v, i) => (
                    <td key={i} style={{ fontWeight: 800 }}>
                      {pesos(v)}
                    </td>
                  ))}
                  <td>{medidas[0] !== null && <Barra v={medidas[0]} max={maxRollo} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint" style={{ marginBottom: 0 }}>
            Material por el largo que gasta + tinta por la superficie impresa a color lleno. A2 va apaisado (gasta 42 cm de rollo).
          </p>
        </section>
      )}

      <section className="card" aria-labelledby="cp-h">
        <h2 id="cp-h">Por producto</h2>
        <table className="table cost-table">
          <thead>
            <tr>
              <th>Producto</th>
              <th>Material</th>
              <th>Costo por pliego</th>
              <th>Ganancia</th>
              <th>Precio por pliego</th>
            </tr>
          </thead>
          <tbody>
            {productos.map((r) => (
              <tr key={r.p.id}>
                <td style={{ fontWeight: 800 }}>{r.p.name}</td>
                {r.f ? (
                  <>
                    <td>
                      {r.mat?.nombre} <span className="hint">{r.f === 'ROLL610' ? '(por metro)' : r.f}</span>
                    </td>
                    <td style={{ fontWeight: 800 }}>{pesos(r.q!.costo, 2)}</td>
                    <td>{r.pc.ganancia !== undefined ? `${r.pc.ganancia} %` : <span className="cost-old">falta</span>}</td>
                    <td style={{ fontWeight: 900 }}>{pesos(r.precio ?? null)}</td>
                  </>
                ) : (
                  <td colSpan={4} className="hint">
                    Todavía no elegiste el material (se elige en el producto, en "Costo y precio").
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint" style={{ marginBottom: 0 }}>
          Un pliego de 1 cara con el material y las terminaciones elegidas, más los minutos por pliego. No incluye los minutos fijos por trabajo.
        </p>
      </section>
    </>
  );
}

/** Cotizador rápido: sin subir archivos, para responder "¿cuánto me sale?". */
function Cotizador() {
  const [cfg, save] = useCosts();
  const [productId, setProductId] = useState(COST_PRODUCTS[0].id);
  const pc = cfg.productos[productId] ?? {};
  const [formato, setFormato] = useState<Formato>('A4');
  const [cantidad, setCantidad] = useState<number | undefined>(1);
  const [caras, setCaras] = useState(1);
  const [unidades, setUnidades] = useState<number | undefined>(undefined);
  const roll = formato === 'ROLL610';

  const mats = materialesPara(cfg, formato);
  const matId = pc.material?.[formato];
  const termIds = pc.terminaciones ?? [];
  // Lo que se elige queda guardado para el producto (igual que en "Costo y precio" de cada producto).
  const setProd = (patch: typeof pc) => save({ ...cfg, productos: { ...cfg.productos, [productId]: { ...pc, ...patch } } });
  const setMaterial = (id: string | undefined) => setProd({ material: { ...pc.material, [formato]: id } });
  const setTerms = (ids: string[]) => setProd({ terminaciones: ids });

  const q = useMemo(() => {
    const c: CostConfig = roll ? { ...cfg, productos: { ...cfg.productos, [productId]: { ...pc, terminaciones: [] } } } : cfg;
    const n = cantidad ?? 0;
    return cotizar(c, { productId, formato, hojas: roll ? 0 : n, caras: roll ? 1 : caras, metros: roll ? n : 0, unidades: unidades ?? 0 });
  }, [cfg, productId, pc, formato, roll, cantidad, caras, unidades]);

  const cambiarProducto = (id: string) => {
    setProductId(id);
  };

  return (
    <section className="card" aria-labelledby="cq-h" style={{ marginBottom: 16 }}>
      <h2 id="cq-h">Cotizador rápido</h2>
      <div className="cost-quick">
        <div className="cost-quick-form">
          <div className="settings-row">
            <label className="label" htmlFor="cq-prod">
              Producto
            </label>
            <select id="cq-prod" className="cost-select" value={productId} onChange={(e) => cambiarProducto(e.target.value)}>
              {COST_PRODUCTS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="settings-row">
            <span className="label">Formato</span>
            <div className="pills" role="group" aria-label="Formato">
              {FORMATOS.map((f) => (
                <button
                  key={f.id}
                  className="pill btn-sm"
                  aria-pressed={formato === f.id}
                  onClick={() => {
                    setFormato(f.id);
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <label className="label" htmlFor="cq-mat">
              {roll ? 'Rollo' : 'Papel'}
            </label>
            <select id="cq-mat" className="cost-select" value={matId ?? ''} onChange={(e) => setMaterial(e.target.value || undefined)}>
              <option value="">{mats.length ? 'Elegí…' : 'No hay cargados'}</option>
              {mats.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="settings-row">
            <span className="label">{roll ? 'Metros' : 'Hojas'}</span>
            <NumField label={roll ? 'metros de rollo' : 'cantidad de hojas'} value={cantidad} suffix={roll ? 'm' : 'hojas'} onChange={setCantidad} />
          </div>
          {!roll && (
            <div className="settings-row">
              <span className="label">Caras</span>
              <div className="pills" role="group" aria-label="Caras impresas">
                {[1, 2].map((n) => (
                  <button key={n} className="pill btn-sm" aria-pressed={caras === n} onClick={() => setCaras(n)}>
                    {n === 1 ? 'Simple faz' : 'Doble faz'}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="settings-row">
            <span className="label">Unidades (opcional)</span>
            <NumField label="unidades para el cliente" value={unidades} suffix="u." onChange={setUnidades} />
          </div>
          {!roll && cfg.terminaciones.length > 0 && (
            <div className="subsection">
              <span className="label">Terminaciones</span>
              <div className="cost-checks">
                {cfg.terminaciones.map((t) => {
                  const on = termIds.includes(t.id);
                  return (
                    <label key={t.id}>
                      <input type="checkbox" checked={on} onChange={() => setTerms(on ? termIds.filter((x) => x !== t.id) : [...termIds, t.id])} />
                      {t.nombre}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="cost-quick-result" aria-live="polite">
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
          <div className="cost-totals" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div>
              <div className="stat-label">Te cuesta</div>
              <div className="cost-big">{pesos(q.costo)}</div>
            </div>
            <div>
              <div className="stat-label">Precio sugerido</div>
              <div className="cost-big cost-price">{pesos(q.precio)}</div>
              <div className="stat-sub">
                {q.precio === null ? (q.faltan.includes('elegí el material') ? 'elegí el material' : 'falta la ganancia') : `+${pc.ganancia} %${q.porUnidad !== null ? ` · ${pesos(q.porUnidad, 2)} c/u` : ''}`}
              </div>
            </div>
          </div>
          {q.faltan.length > 0 && (
            <ul className="warning-list" style={{ marginTop: 10 }}>
              {q.faltan.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          )}
          <p className="hint" style={{ marginBottom: 0 }}>
            Usa la ganancia, los minutos y el desperdicio cargados para {COST_PRODUCTS.find((p) => p.id === productId)?.name}.
          </p>
        </div>
      </div>
    </section>
  );
}
