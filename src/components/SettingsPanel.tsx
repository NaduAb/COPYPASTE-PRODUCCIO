import { useState } from 'react';
import { BleedFix, JobSettings, bleedFixFor, customLabel, resolveSize } from '../lib/plan';
import type { Shape, SizeOption } from '../products/types';
import { SHEETS } from '../lib/sheets';
import type { ProductConfig } from '../products/types';
import { Stepper } from './Stepper';

interface Props {
  product: ProductConfig;
  settings: JobSettings;
  onChange: (patch: Partial<JobSettings>) => void;
  onReset: () => void;
  /** Caras del trabajo (ej.: Frente, Dorso). Con más de una se elige demasía y marcas por cara. */
  sides: string[];
}

const BLEED_FIXES: [BleedFix, string][] = [
  ['none', 'No agregar'],
  ['mirror', 'Espejar bordes'],
  ['scale', 'Escalar'],
];

/** Demasía que se usa si el usuario la pide con el sangrado en 0. */
const DEFAULT_BLEED_WHEN_ADDED = 2;

export function SettingsPanel({ product, settings, onChange, onReset, sides }: Props) {
  const multi = sides.length > 1;
  const hidden = (k: 'bleed' | 'bleedFix' | 'gap' | 'margin') => !!product.fixedSettings?.includes(k);
  // Si se pide demasía con el sangrado en 0, se sube a 2 mm para que haya lugar.
  const withBleed = (patch: Partial<JobSettings>, fix: BleedFix): Partial<JobSettings> =>
    fix !== 'none' && settings.bleed === 0 ? { ...patch, bleed: DEFAULT_BLEED_WHEN_ADDED } : patch;
  const setFix = (side: string | null, fix: BleedFix) =>
    onChange(
      withBleed(side ? { bleedFixBySide: { ...settings.bleedFixBySide, [side]: fix } } : { bleedFix: fix, bleedFixBySide: {} }, fix),
    );
  const marksSide = settings.marksSide ?? sides[0];
  return (
    <section className="card" aria-labelledby="ajustes-h">
      <h2 id="ajustes-h">
        Ajustes
        <button className="btn btn-ghost btn-sm" onClick={onReset}>
          Restablecer
        </button>
      </h2>

      <span className="label" id="medida-l">Medida final</span>
      <div className="pills" role="group" aria-labelledby="medida-l">
        {product.sizes.map((s, i) => (
          <button key={s.label} className="pill" aria-pressed={settings.sizeIndex === i} onClick={() => onChange({ sizeIndex: i })}>
            {s.label}
          </button>
        ))}
        {product.customSize && (
          <button
            className="pill"
            aria-pressed={settings.sizeIndex === -1}
            // Arranca con la medida que estaba elegida, para ajustarla desde ahí.
            onClick={() => {
              const start = settings.customSize ?? { ...resolveSize(product, settings) };
              // Si el producto no ofrece esa forma (ej.: tarjetas, sólo rectángulo), se usa la primera que sí.
              const ok = !product.customShapes || product.customShapes.includes(start.shape ?? 'rect');
              onChange({ sizeIndex: -1, customSize: withLabel(ok ? start : { ...start, shape: product.customShapes![0], radius: undefined }) });
            }}
          >
            Personalizada
          </button>
        )}
      </div>
      {settings.sizeIndex === -1 && settings.customSize && (
        <CustomSize value={settings.customSize} shapes={product.customShapes} onChange={(customSize) => onChange({ customSize })} />
      )}

      {product.sheets.length > 1 && (
        <>
          <span className="label" id="pliego-l">Pliego / material</span>
          <div className="pills" role="group" aria-labelledby="pliego-l">
            {product.sheets.map((id) => (
              <button key={id} className="pill" aria-pressed={settings.sheet === id} onClick={() => onChange({ sheet: id })}>
                {SHEETS[id].label}
              </button>
            ))}
          </div>
        </>
      )}

      {SHEETS[settings.sheet].h !== null && (
        <>
          <span className="label" id="orient-l">Orientación del pliego</span>
          <div className="pills" role="group" aria-labelledby="orient-l">
            <button className="pill" aria-pressed={!settings.landscape} onClick={() => onChange({ landscape: false })}>
              Vertical
            </button>
            <button className="pill" aria-pressed={!!settings.landscape} onClick={() => onChange({ landscape: true })}>
              Horizontal
            </button>
          </div>
        </>
      )}

      {product.options?.map((o) => (
        <div key={o.id}>
          <span className="label" id={`opt-${o.id}`}>{o.label}</span>
          <div className="pills" role="group" aria-labelledby={`opt-${o.id}`}>
            {o.choices.map((c) => (
              <button
                key={c.value}
                className="pill"
                aria-pressed={settings.options[o.id] === c.value}
                onClick={() => onChange({ options: { ...settings.options, [o.id]: c.value } })}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ))}

      <div style={{ marginTop: 14 }}>
        {product.cutSafety && (
          <div className="subsection">
            <span className="label">Fondo de más para el corte</span>
            <span className="hint">Extiende el fondo del diseño por fuera de la línea de corte, por si el corte no es exacto.</span>
            <div className="pills" role="group" aria-label="Fondo de más para el corte">
              {product.cutSafety.map((mm) => (
                <button
                  key={mm}
                  className="pill btn-sm"
                  aria-pressed={settings.bleed === mm && (mm === 0 || settings.bleedFix === 'mirror')}
                  onClick={() => onChange({ bleed: mm, bleedFix: mm ? 'mirror' : 'none', bleedFixBySide: {} })}
                >
                  {mm ? `${mm} mm` : 'No'}
                </button>
              ))}
            </div>
          </div>
        )}
        {product.outerSafety && (
          <div className="subsection">
            <span className="label">Fondo de más en el borde exterior</span>
            <span className="hint">Extiende el diseño hacia afuera de la grilla en la cara sin marcas de corte, por si no cae justo sobre la otra. No cambia la cantidad.</span>
            <div className="pills" role="group" aria-label="Fondo de más en el borde exterior">
              {product.outerSafety.map((mm) => (
                <button key={mm} className="pill btn-sm" aria-pressed={(settings.outerBleed ?? 0) === mm} onClick={() => onChange({ outerBleed: mm })}>
                  {mm ? `${mm} mm` : 'No'}
                </button>
              ))}
            </div>
          </div>
        )}
        {!hidden('bleed') && !product.cutSafety && (
        <div className="settings-row">
          <span className="label">Sangrado</span>
          <Stepper label="sangrado" unit="mm" step={0.5} max={10} value={settings.bleed} onChange={(bleed) => onChange({ bleed })} />
        </div>
        )}
        {!hidden('bleedFix') && !product.cutSafety && (
        <div className="subsection">
          <span className="label">Demasía {multi ? 'por cara' : ''}</span>
          <span className="hint">Se agrega solo a los archivos que no la traen.</span>
          {(multi ? sides : [null]).map((side) => {
            const current = side ? bleedFixFor(settings, side) : settings.bleedFix;
            const gid = `dem-${side ?? 'todo'}`;
            return (
              <div key={gid} className="side-row">
                {side && <span className="side-name" id={gid}>{side}</span>}
                <div className="pills" role="group" aria-label={`Demasía${side ? ` del ${side.toLowerCase()}` : ''}`}>
                  {BLEED_FIXES.map(([v, l]) => (
                    <button key={v} className="pill btn-sm" aria-pressed={current === v} onClick={() => setFix(side, v)}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        )}
        {!hidden('gap') && (
        <div className="settings-row">
          <span className="label">Separación</span>
          <Stepper label="separación" unit="mm" step={0.5} max={50} value={settings.gap} onChange={(gap) => onChange({ gap })} />
        </div>
        )}
        {!hidden('margin') && (
        <div className="settings-row">
          <span className="label">Margen</span>
          <Stepper label="margen" unit="mm" step={0.5} max={60} value={settings.margin} onChange={(margin) => onChange({ margin })} />
        </div>
        )}
        <div className="settings-row">
          <span className="label">{product.qtyLabel}</span>
          <Stepper label={product.qtyLabel.toLowerCase()} min={1} max={10000} value={settings.qty} onChange={(qty) => onChange({ qty: Math.max(1, Math.round(qty)) })} />
        </div>
        {product.marks !== 'none' && (
          <div className="settings-row">
            <span className="label">{product.marks === 'crop' ? 'Marcas de corte' : 'Marcas de registro'}</span>
            <label className="switch">
              <span className="sr-only">Marcas</span>
              <input type="checkbox" role="switch" checked={settings.marksOn} onChange={(e) => onChange({ marksOn: e.target.checked })} />
              {settings.marksOn ? 'Sí' : 'No'}
            </label>
          </div>
        )}
        {product.marks === 'crop' && settings.marksOn && (
          <div className="settings-row">
            <span className="label">Marcas entre piezas</span>
            <label className="switch">
              <span className="sr-only">Marcas en los vértices entre piezas</span>
              <input
                type="checkbox"
                role="switch"
                checked={settings.innerMarks !== false}
                onChange={(e) => onChange({ innerMarks: e.target.checked })}
              />
              {settings.innerMarks !== false ? 'Sí' : 'No'}
            </label>
          </div>
        )}
        {product.marks !== 'none' && multi && settings.marksOn && (
          <div className="subsection">
            <span className="label" id="marcas-cara">Marcas en</span>
            <div className="pills" role="group" aria-labelledby="marcas-cara">
              {[...sides, 'ambas'].map((s) => (
                <button key={s} className="pill btn-sm" aria-pressed={marksSide === s} onClick={() => onChange({ marksSide: s })}>
                  {s === 'ambas' ? 'Ambas caras' : s}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

const withLabel = (c: SizeOption): SizeOption => ({ ...c, label: customLabel(c) });

const SHAPES: [Shape, string][] = [
  ['circle', 'Círculo'],
  ['round', 'Redondeado'],
  ['rect', 'Rectángulo'],
];

/** Medida escrita a mano: forma y medidas (el círculo, por su diámetro). */
function CustomSize({ value, shapes, onChange }: { value: SizeOption; shapes?: Shape[]; onChange: (v: SizeOption) => void }) {
  const offered = SHAPES.filter(([id]) => !shapes || shapes.includes(id));
  const shape = value.shape ?? 'rect';
  const set = (p: Partial<SizeOption>) => onChange(withLabel({ ...value, ...p }));
  // Proporción bloqueada (ancho / alto) tomada al activar el candado; null = libre.
  const [ratio, setRatio] = useState<number | null>(null);
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const lim = (n: number) => Math.min(400, Math.max(5, n));
  const setW = (w: number) => {
    if (!ratio) return set({ w });
    const h = lim(r1(w / ratio));
    set({ w: h === r1(w / ratio) ? w : lim(r1(h * ratio)), h });
  };
  const setH = (h: number) => {
    if (!ratio) return set({ h });
    const w = lim(r1(h * ratio));
    set({ w, h: w === r1(h * ratio) ? h : lim(r1(w / ratio)) });
  };
  return (
    <div className="subsection">
      {offered.length > 1 && (
      <div className="pills" role="group" aria-label="Forma">
        {offered.map(([id, label]) => (
          <button
            key={id}
            className="pill"
            aria-pressed={shape === id}
            onClick={() =>
              set(
                id === 'circle'
                  ? { shape: id, w: Math.max(value.w, value.h), h: Math.max(value.w, value.h) }
                  : { shape: id, radius: id === 'round' ? (value.radius ?? 6) : undefined },
              )
            }
          >
            {label}
          </button>
        ))}
      </div>
      )}
      {shape === 'circle' ? (
        <div className="settings-row">
          <span className="label">Diámetro</span>
          <Stepper label="diámetro" unit="mm" step={1} min={5} max={280} value={value.w} onChange={(d) => set({ w: d, h: d })} />
        </div>
      ) : (
        <>
          <div className="settings-row">
            <span className="label">Ancho</span>
            <Stepper label="ancho" unit="mm" step={1} min={5} max={400} value={value.w} onChange={setW} />
          </div>
          <div className="settings-row">
            <span className="label">Alto</span>
            <Stepper label="alto" unit="mm" step={1} min={5} max={400} value={value.h} onChange={setH} />
          </div>
          <div className="settings-row">
            <button
              type="button"
              className="pill"
              aria-pressed={ratio !== null}
              title={ratio ? 'Liberar: ancho y alto se cambian por separado' : 'Al cambiar el ancho, el alto acompaña (y al revés)'}
              onClick={() => setRatio(ratio ? null : value.w / value.h)}
            >
              {ratio ? '🔒 Proporción bloqueada' : '🔓 Bloquear proporción'}
            </button>
          </div>
          {shape === 'round' && (
            <div className="settings-row">
              <span className="label">Radio de las esquinas</span>
              <Stepper
                label="radio de las esquinas"
                unit="mm"
                step={0.5}
                min={0.5}
                max={Math.min(value.w, value.h) / 2}
                value={value.radius ?? 6}
                onChange={(radius) => set({ radius })}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
