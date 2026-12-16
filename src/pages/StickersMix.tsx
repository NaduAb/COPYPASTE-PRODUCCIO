// Stickers surtidos: muchos stickers distintos acomodados por su forma en la hoja, para cortar con AnyCut.
// AnyCut detecta los bordes desde la imagen y agrega sus propias marcas: acá solo se acomoda y se
// exporta la hoja en PNG transparente (con la medida real) y en PDF.
import { CostCard } from '../components/CostCard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import { Stepper } from '../components/Stepper';
import { download } from '../lib/pdf/export';
import { NestResult, NestShape } from '../lib/stickers/nest';
import {
  CELL_MM,
  OUT_PPI,
  OUT_PX_PER_MM,
  StickerSrc,
  artSize,
  loadStickers,
  pngWithDpi,
  removeBackground,
  renderSheet,
  stickerShape,
  stickerTile,
} from '../lib/stickers/sticker';
import { addToQueue } from '../lib/templates';
import { mmToPt } from '../lib/units';

interface Item {
  src: StickerSrc;
  qty: number;
  /** Lado mayor del dibujo, en mm. */
  side: number;
  /** Si se le quitó el fondo: la imagen original (para deshacer) y la sensibilidad usada. */
  original?: StickerSrc;
  bgTol?: number;
}

/** Sensibilidad inicial del borrador de fondo (0–100). */
const DEFAULT_BG_TOL = 25;

interface Settings {
  sheet: 'A4' | 'A3';
  margin: number;
  gap: number;
  border: number;
  rotate: boolean;
  transparent: boolean;
  /** Repartir parejo los stickers de la última hoja, aunque sobre lugar. */
  spread: boolean;
}

const SHEET_MM = { A4: { w: 210, h: 297 }, A3: { w: 297, h: 420 } };
const DEFAULT_SIDE = 50;
const BORDERS = [0, 1, 1.5, 2, 3];
const PREVIEW_PX_PER_MM = 3;
const thumbUrl = new WeakMap<ImageBitmap, string>();

function thumbOf(img: ImageBitmap) {
  let u = thumbUrl.get(img);
  if (!u) {
    const c = document.createElement('canvas');
    const k = 96 / Math.max(img.width, img.height);
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    u = c.toDataURL('image/png');
    thumbUrl.set(img, u);
  }
  return u;
}

const today = () => new Date().toISOString().slice(0, 10);
const pct = (n: number) => `${Math.round(n * 100)}%`;

export function StickersMix({ notify }: { notify: (msg: string) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [s, setS] = useState<Settings>({ sheet: 'A4', margin: 10, gap: 3, border: 0, rotate: true, transparent: true, spread: true });
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState<NestResult | null>(null);
  const [working, setWorking] = useState(false);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [previews, setPreviews] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const worker = useRef<Worker | null>(null);
  const job = useRef(0);
  const shapeCache = useRef(new Map<string, NestShape>());

  const sheet = SHEET_MM[s.sheet];
  const byId = useMemo(() => new Map(items.map((it) => [it.src.id, it])), [items]);

  useEffect(() => {
    const w = new Worker(new URL('../lib/stickers/nest.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    return () => w.terminate();
  }, []);

  async function addFiles(files: File[]) {
    if (!files.length) return;
    setLoading(true);
    const errs: string[] = [];
    const srcs = await loadStickers(files, (name, msg) => errs.push(`${name}: ${msg}`));
    setItems((prev) => [...prev, ...srcs.map((src) => ({ src, qty: 1, side: src.sideMm ?? DEFAULT_SIDE }))]);
    setErrors(errs);
    setLoading(false);
  }

  const patchItem = (id: string, p: Partial<Item>) => setItems((list) => list.map((it) => (it.src.id === id ? { ...it, ...p } : it)));

  /** Quita el fondo liso o cuadriculado (o lo vuelve a quitar con otra sensibilidad). Devuelve false si no pudo. */
  async function clearBackground(it: Item, tol: number, quiet = false): Promise<boolean> {
    const original = it.original ?? it.src;
    try {
      const src = await removeBackground(original, tol);
      setItems((list) => list.map((x) => (x.src.id === it.src.id ? { ...x, src, original, bgTol: tol } : x)));
      return true;
    } catch (e) {
      if (!quiet) notify(`${original.name}: ${e instanceof Error ? e.message : 'no se pudo quitar el fondo.'}`);
      return false;
    }
  }

  const undoBackground = (it: Item) =>
    setItems((list) => list.map((x) => (x.src.id === it.src.id && x.original ? { ...x, src: x.original, original: undefined, bgTol: undefined } : x)));

  async function clearAllBackgrounds() {
    const targets = items.filter((it) => !it.src.shaped && !it.original);
    let ok = 0;
    for (const it of targets) if (await clearBackground(it, DEFAULT_BG_TOL, true)) ok++;
    notify(ok === targets.length ? `Fondo quitado a ${ok} sticker${ok === 1 ? '' : 's'}.` : `Fondo quitado a ${ok} de ${targets.length}: el resto no tiene un fondo liso ni cuadriculado.`);
  }

  // Acomodar cada vez que cambia algo (con una pequeña espera para no recalcular a cada tecla).
  useEffect(() => {
    if (!items.length) {
      setResult(null);
      setPreviews([]);
      return;
    }
    const t = setTimeout(() => {
      const shapes = items.map((it) => {
        const key = `${it.src.id}|${it.side}|${s.border}`;
        let sh = shapeCache.current.get(key);
        if (!sh) {
          sh = stickerShape(it.src, it.side, s.border, 0);
          shapeCache.current.set(key, sh);
        }
        return { ...sh, qty: it.qty };
      });
      const id = ++job.current;
      setWorking(true);
      const w = worker.current!;
      w.onmessage = (e: MessageEvent<{ job: number; result?: NestResult; error?: string }>) => {
        if (e.data.job !== job.current) return;
        setWorking(false);
        if (e.data.result) setResult(e.data.result);
        else notify(`No se pudo acomodar: ${e.data.error}`);
      };
      w.postMessage({
        job: id,
        shapes,
        options: {
          sheetW: Math.floor(sheet.w / CELL_MM),
          sheetH: Math.floor(sheet.h / CELL_MM),
          margin: Math.ceil(s.margin / CELL_MM),
          gap: Math.ceil(s.gap / CELL_MM),
          rotations: s.rotate ? [0, 90, 180, 270] : [0],
          spread: s.spread,
        },
      });
    }, 250);
    return () => clearTimeout(t);
  }, [items, s.border, s.gap, s.margin, s.rotate, s.spread, sheet.w, sheet.h, notify]);

  // Vista previa de cada hoja.
  useEffect(() => {
    if (!result) return;
    const tiles = new Map<string, HTMLCanvasElement>();
    const tileOf = (id: string) => {
      let t = tiles.get(id);
      if (!t) {
        const it = byId.get(id)!;
        // En la vista previa el borde blanco se muestra gris claro, para ver por dónde se corta.
        t = stickerTile(it.src, it.side, s.border, PREVIEW_PX_PER_MM, '#dcdcdc');
        tiles.set(id, t);
      }
      return t;
    };
    const valid = result.placements.filter((p) => byId.has(p.id));
    const urls = Array.from({ length: result.sheets }, (_, i) =>
      renderSheet(sheet, valid.filter((p) => p.sheet === i), tileOf, PREVIEW_PX_PER_MM, '#fff').toDataURL('image/png'),
    );
    setPreviews(urls);
    setSheetIdx((i) => Math.min(i, Math.max(0, result.sheets - 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const placedCount = result?.placements.length ?? 0;
  const totalQty = items.reduce((n, it) => n + it.qty, 0);
  const tooBigNames = (result?.tooBig ?? []).map((id) => byId.get(id)?.src.name ?? id);
  const avgUsage = result && result.usage.length ? result.usage.reduce((a, b) => a + b, 0) / result.usage.length : 0;

  /** Las hojas en alta (300 ppp), como PNG con la medida real. */
  async function sheetPngs(): Promise<Blob[]> {
    if (!result) return [];
    const tiles = new Map<string, HTMLCanvasElement>();
    const tileOf = (id: string) => {
      let t = tiles.get(id);
      if (!t) {
        const it = byId.get(id)!;
        t = stickerTile(it.src, it.side, s.border, OUT_PX_PER_MM);
        tiles.set(id, t);
      }
      return t;
    };
    const out: Blob[] = [];
    for (let i = 0; i < result.sheets; i++) {
      const c = renderSheet(sheet, result.placements.filter((p) => p.sheet === i), tileOf, OUT_PX_PER_MM, s.transparent ? null : '#fff');
      const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo armar la imagen.'))), 'image/png'));
      out.push(await pngWithDpi(blob, OUT_PPI));
      c.width = c.height = 0; // libera memoria
    }
    return out;
  }

  async function sheetsPdf(pngs: Blob[]): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    for (const png of pngs) {
      const img = await doc.embedPng(new Uint8Array(await png.arrayBuffer()));
      const page = doc.addPage([mmToPt(sheet.w), mmToPt(sheet.h)]);
      page.drawImage(img, { x: 0, y: 0, width: mmToPt(sheet.w), height: mmToPt(sheet.h) });
    }
    return doc.save();
  }

  const baseName = () => `stickers-surtidos_${s.sheet}_${placedCount}u_${today()}`;
  const sheetName = (i: number, n: number) => `${baseName()}${n > 1 ? `_hoja${i + 1}de${n}` : ''}`;

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      console.error(e);
      notify(e instanceof Error ? e.message : 'Algo salió mal.');
    } finally {
      setBusy(null);
    }
  }

  const onPng = () =>
    run('png', async () => {
      const pngs = await sheetPngs();
      for (let i = 0; i < pngs.length; i++) download(new Uint8Array(await pngs[i].arrayBuffer()), `${sheetName(i, pngs.length)}.png`, 'image/png');
      notify(pngs.length > 1 ? `Se descargaron ${pngs.length} hojas en PNG.` : 'Hoja descargada en PNG.');
    });

  const onPdf = () =>
    run('pdf', async () => {
      download(await sheetsPdf(await sheetPngs()), `${baseName()}.pdf`, 'application/pdf');
    });

  const onQueue = () =>
    run('cola', async () => {
      const pngs = await sheetPngs();
      const pdf = await sheetsPdf(pngs);
      const n = pngs.length;
      await addToQueue(
        {
          productId: 'stickers-surtidos',
          productName: 'Stickers surtidos',
          fileName: `${items.length} diseño${items.length === 1 ? '' : 's'}`,
          pdfName: `${baseName()}.pdf`,
          summary: `${placedCount} stickers · ${n} hoja${n === 1 ? '' : 's'} ${s.sheet}`,
          printNote: 'Imprimir y cortar con AnyCut (PNG)',
        },
        [
          { name: `${baseName()}.pdf`, type: 'application/pdf', data: new Blob([pdf as BlobPart], { type: 'application/pdf' }) },
          ...pngs.map((b, i) => ({ name: `${sheetName(i, n)}.png`, type: 'image/png', data: b })),
        ],
      );
      notify('Mandado a la cola con el PDF y los PNG para AnyCut.');
    });

  const current = previews[sheetIdx];
  const canExport = !!result && placedCount > 0 && !working && !busy;

  return (
    <>
      <h1 className="page-title">Stickers surtidos</h1>
      <div className="title-bar" />
      <p className="page-desc">
        Muchos stickers distintos acomodados por su forma en la hoja, listos para AnyCut (detecta los bordes y agrega sus marcas).
      </p>

      <div className="grid">
        <div className="col">
          <section className="card" aria-labelledby="mix-files-h">
            <h2 id="mix-files-h">Stickers</h2>
            <div
              className={`dropzone${over ? ' over' : ''}`}
              onDragOver={(e) => (e.preventDefault(), setOver(true))}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                void addFiles(Array.from(e.dataTransfer.files));
              }}
            >
              <strong>{loading ? 'Leyendo…' : 'Arrastrá los stickers'}</strong>
              <span className="hint">PNG con fondo transparente (sigue la forma), PDF o JPG (rectángulo). Podés subir muchos juntos.</span>
              <button className="btn btn-ghost btn-sm" disabled={loading} onClick={() => input.current?.click()}>
                Elegir archivos
              </button>
              <input
                ref={input}
                type="file"
                hidden
                multiple
                accept="image/png,image/jpeg,image/webp,application/pdf,.pdf"
                onChange={(e) => (void addFiles(Array.from(e.target.files ?? [])), (e.target.value = ''))}
              />
            </div>
            {errors.length > 0 && (
              <ul className="warning-list" role="status" style={{ marginTop: 12 }}>
                {errors.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
            {items.length > 0 && (
              <>
                <ul className="mix-list">
                  {items.map((it) => {
                    const a = artSize(it.src, it.side);
                    return (
                      <li key={it.src.id} className="mix-item">
                        <img src={thumbOf(it.src.image)} alt="" />
                        <div className="mix-info">
                          <span className="mix-name" title={it.src.name}>
                            {it.src.name}
                          </span>
                          <span className="hint">
                            {a.w.toFixed(0)} × {a.h.toFixed(0)} mm{it.original ? ' · fondo quitado' : it.src.shaped ? '' : ' · rectángulo'}
                          </span>
                          <div className="mix-controls">
                            <Stepper label={`cantidad de ${it.src.name}`} min={0} max={500} value={it.qty} onChange={(qty) => patchItem(it.src.id, { qty: Math.round(qty) })} />
                            <Stepper label={`lado mayor de ${it.src.name}`} unit="mm" step={5} min={10} max={280} value={it.side} onChange={(side) => patchItem(it.src.id, { side })} />
                          </div>
                          {!it.src.shaped && !it.original && (
                            <button className="btn btn-ghost btn-sm mix-bg-btn" onClick={() => void clearBackground(it, DEFAULT_BG_TOL)}>
                              Quitar fondo
                            </button>
                          )}
                          {it.original && (
                            <div className="mix-bg">
                              <span className="label">Sensibilidad</span>
                              <Stepper
                                label={`sensibilidad del borrador de ${it.src.name}`}
                                step={5}
                                min={0}
                                max={100}
                                value={it.bgTol ?? DEFAULT_BG_TOL}
                                onChange={(v) => void clearBackground(it, v)}
                              />
                              <button className="btn btn-ghost btn-sm" onClick={() => undoBackground(it)}>
                                Deshacer
                              </button>
                            </div>
                          )}
                        </div>
                        <button
                          className="btn btn-ghost btn-sm"
                          aria-label={`Quitar ${it.src.name}`}
                          onClick={() => setItems((l) => l.filter((x) => x.src.id !== it.src.id))}
                        >
                          Quitar
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="actions" style={{ marginTop: 12 }}>
                  {items.some((it) => !it.src.shaped && !it.original) && (
                    <button className="btn btn-ghost btn-sm" onClick={() => void clearAllBackgrounds()}>
                      Quitar fondo a todos
                    </button>
                  )}
                  <button className="btn btn-ghost btn-sm" onClick={() => setItems((l) => l.map((x) => ({ ...x, side: l[0].side })))}>
                    Mismo tamaño que el primero
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setItems([])}>
                    Quitar todos
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="card" aria-labelledby="mix-set-h">
            <h2 id="mix-set-h">Ajustes</h2>
            <div className="settings-row">
              <span className="label">Hoja</span>
              <div className="pills" role="group" aria-label="Hoja">
                {(['A4', 'A3'] as const).map((k) => (
                  <button key={k} className="pill" aria-pressed={s.sheet === k} onClick={() => setS({ ...s, sheet: k })}>
                    {k}
                  </button>
                ))}
              </div>
            </div>
            <div className="settings-row">
              <span className="label">Margen de la hoja</span>
              <Stepper label="margen" unit="mm" step={1} max={40} value={s.margin} onChange={(margin) => setS({ ...s, margin })} />
            </div>
            <div className="settings-row">
              <span className="label">Separación</span>
              <Stepper label="separación" unit="mm" step={0.5} min={1} max={20} value={s.gap} onChange={(gap) => setS({ ...s, gap })} />
            </div>
            <div className="subsection">
              <span className="label">Borde blanco</span>
              <span className="hint">Alrededor de cada sticker con forma. AnyCut corta por el borde de afuera.</span>
              <div className="pills" role="group" aria-label="Borde blanco">
                {BORDERS.map((b) => (
                  <button key={b} className="pill" aria-pressed={s.border === b} onClick={() => setS({ ...s, border: b })}>
                    {b === 0 ? 'Sin borde' : `${String(b).replace('.', ',')} mm`}
                  </button>
                ))}
              </div>
            </div>
            <div className="settings-row">
              <span className="label">Girar para aprovechar</span>
              <label className="switch">
                <input type="checkbox" role="switch" checked={s.rotate} onChange={(e) => setS({ ...s, rotate: e.target.checked })} />
                {s.rotate ? 'Sí' : 'No'}
              </label>
            </div>
            <div className="settings-row">
              <span className="label">Repartir en la hoja</span>
              <label className="switch">
                <input type="checkbox" role="switch" checked={s.spread} onChange={(e) => setS({ ...s, spread: e.target.checked })} />
                {s.spread ? 'Sí' : 'No'}
              </label>
            </div>
            <div className="settings-row">
              <span className="label">Fondo transparente (PNG)</span>
              <label className="switch">
                <input type="checkbox" role="switch" checked={s.transparent} onChange={(e) => setS({ ...s, transparent: e.target.checked })} />
                {s.transparent ? 'Sí' : 'No'}
              </label>
            </div>
          </section>
        </div>

        <div className="col">
          <div className="stats" role="list" aria-label="Indicadores">
            <div className="stat" role="listitem">
              <div className="stat-label">Stickers</div>
              <div className="stat-value">{result ? placedCount : '—'}</div>
              <div className="stat-sub">{totalQty ? `de ${totalQty} pedidos` : 'subí archivos'}</div>
            </div>
            <div className="stat" role="listitem">
              <div className="stat-label">Hojas</div>
              <div className="stat-value">{result ? result.sheets : '—'}</div>
              <div className="stat-sub">{s.sheet}</div>
            </div>
            <div className="stat" role="listitem">
              <div className="stat-label">Aprovechamiento</div>
              <div className="stat-value">{result ? pct(avgUsage) : '—'}</div>
              <div className="stat-sub">del área útil</div>
            </div>
            <div className="stat" role="listitem">
              <div className="stat-label">Última hoja</div>
              <div className="stat-value">{result && result.usage.length ? pct(result.usage[result.usage.length - 1]) : '—'}</div>
              <div className="stat-sub">ocupada</div>
            </div>
          </div>

          {tooBigNames.length > 0 && (
            <ul className="warning-list" role="status" style={{ marginTop: 12 }}>
              {tooBigNames.map((n) => (
                <li key={n}>"{n}" no entra en la hoja con este margen: achicalo.</li>
              ))}
            </ul>
          )}

          <div className="preview" style={{ marginTop: 12 }}>
            {result && result.sheets > 1 && (
              <div className="preview-tools">
                <div className="pills" role="group" aria-label="Hoja a mostrar">
                  {previews.map((_, i) => (
                    <button key={i} className="pill btn-sm" aria-pressed={i === sheetIdx} onClick={() => setSheetIdx(i)}>
                      Hoja {i + 1}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {current ? (
              <div className="mix-sheet" style={{ aspectRatio: `${sheet.w} / ${sheet.h}` }}>
                <img src={current} alt={`Hoja ${sheetIdx + 1} con los stickers acomodados`} />
                <div
                  className="mix-margin"
                  aria-hidden="true"
                  style={{
                    left: `${(s.margin / sheet.w) * 100}%`,
                    right: `${(s.margin / sheet.w) * 100}%`,
                    top: `${(s.margin / sheet.h) * 100}%`,
                    bottom: `${(s.margin / sheet.h) * 100}%`,
                  }}
                />
                {working && <span className="mix-working">Acomodando…</span>}
              </div>
            ) : (
              <p className="empty">{working ? 'Acomodando…' : 'Subí los stickers para ver la hoja.'}</p>
            )}
            <span className="hint">
              La línea punteada es el margen: AnyCut pone sus marcas afuera de esa zona.{s.border > 0 ? ' El gris es el borde blanco.' : ''}
            </span>
          </div>

          <div className="footer">
            <div className="actions">
              <button className="btn btn-ghost" disabled={!canExport} onClick={onPdf}>
                {busy === 'pdf' ? 'Armando…' : 'PDF'}
              </button>
              <button className="btn btn-secondary" disabled={!canExport} onClick={onQueue}>
                {busy === 'cola' ? 'Mandando…' : 'Mandar a cola'}
              </button>
              <button className="btn btn-primary" disabled={!canExport} onClick={onPng}>
                {busy === 'png' ? 'Armando…' : 'Descargar PNG para AnyCut'}
              </button>
            </div>
          </div>
          <CostCard
            listo={!!result && placedCount > 0}
            trabajo={{ productId: 'stickers-mix', formato: s.sheet, hojas: result?.sheets ?? 0, caras: 1, metros: 0, unidades: placedCount }}
          />
        </div>
      </div>
    </>
  );
}
