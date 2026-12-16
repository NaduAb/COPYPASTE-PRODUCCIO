// Mejorar imagen: agranda imágenes chicas con IA (Real-ESRGAN) para que se impriman bien.
// La IA corre en este dispositivo: las fotos de los clientes no se suben a ningún lado.
import { useEffect, useRef, useState } from 'react';
import { download } from '../lib/pdf/export';
import { jpgWithDpi, pngWithDpi } from '../lib/upscale/dpi';
import { maxOutputPixels, printSizeCm } from '../lib/upscale/tiles';
import { limpiarViejos, mejorarEnNube, nubeDisponible, usoDelMes, type EtapaNube } from '../lib/upscale/nube';
import { MAX_MP_NUBE, type Intensidad } from '../server/mejorar';
import type { Backend, ModelId, UpscaleMessage, UpscaleRequest } from '../lib/upscale/upscale.worker';

interface Props {
  notify: (msg: string) => void;
}

interface Item {
  id: number;
  file: File;
  url: string;
  w: number;
  h: number;
  estado: 'espera' | 'procesando' | 'listo' | 'error';
  progreso?: { etapa: 'modelo' | 'procesando' | EtapaNube; done: number; total: number };
  resultado?: { url: string; blob: Blob; w: number; h: number; scale: 2 | 4; model: ModelId | 'topaz'; segundos: number };
  error?: string;
}

const DPI = 300;
const isMobile = () => (navigator as any).userAgentData?.mobile ?? /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const cm = (px: number) => printSizeCm(px, DPI).toFixed(1).replace('.', ',');
const medida = (w: number, h: number) => `${cm(w)} × ${cm(h)} cm`;
const baseName = (n: string) => n.replace(/\.[^.]+$/, '');
let nextId = 1;

function toBlob(c: HTMLCanvasElement, type: string, q?: number) {
  return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo guardar la imagen.'))), type, q));
}

export function Mejorar({ notify }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [scale, setScale] = useState<2 | 4>(4);
  const [model, setModel] = useState<ModelId>('foto');
  const [motor, setMotor] = useState<'local' | 'nube'>('local');
  const [intensidad, setIntensidad] = useState<Intensidad>('medium');
  const [uso, setUso] = useState<number | null>(null);
  const [backend, setBackend] = useState<Backend | null>(null);
  const [running, setRunning] = useState(false);
  const [bajando, setBajando] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const worker = useRef<Worker | null>(null);
  const jobs = useRef(new Map<number, (m: UpscaleMessage) => void>());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    const w = new Worker(new URL('../lib/upscale/upscale.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<UpscaleMessage>) => jobs.current.get(e.data.job)?.(e.data);
    worker.current = w;
    return () => {
      w.terminate();
      for (const it of itemsRef.current) {
        URL.revokeObjectURL(it.url);
        if (it.resultado) URL.revokeObjectURL(it.resultado.url);
      }
    };
  }, []);

  // Nube: uso del mes y limpieza de lo de días anteriores.
  useEffect(() => {
    if (!nubeDisponible()) return;
    void usoDelMes().then(setUso);
    void limpiarViejos().catch(() => {});
  }, []);

  const patch = (id: number, p: Partial<Item>) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...p } : it)));

  async function addFiles(files: File[]) {
    const nuevos: Item[] = [];
    for (const file of files) {
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
        notify(`"${file.name}" no es JPG, PNG ni WEBP.`);
        continue;
      }
      try {
        const bmp = await createImageBitmap(file);
        nuevos.push({ id: nextId++, file, url: URL.createObjectURL(file), w: bmp.width, h: bmp.height, estado: 'espera' });
        bmp.close();
      } catch {
        notify(`No se pudo abrir "${file.name}".`);
      }
    }
    if (!nuevos.length) return;
    setItems((l) => [...l, ...nuevos]);
    setSel((s) => s ?? nuevos[0].id);
  }

  function quitar(id: number) {
    const it = items.find((x) => x.id === id);
    if (it) {
      URL.revokeObjectURL(it.url);
      if (it.resultado) URL.revokeObjectURL(it.resultado.url);
    }
    setItems((l) => l.filter((x) => x.id !== id));
    if (sel === id) setSel(items.find((x) => x.id !== id)?.id ?? null);
  }

  const demasiado = (it: Item) => it.w * scale * it.h * scale > (motor === 'nube' ? MAX_MP_NUBE * 1e6 : maxOutputPixels(isMobile()));

  async function procesar(it: Item) {
    if (demasiado(it)) {
      patch(it.id, { estado: 'error', error: scale === 4 ? 'Muy grande para x4: probá con x2.' : 'Muy grande para agrandarla acá.' });
      return;
    }
    if (motor === 'nube') return procesarNube(it);
    patch(it.id, { estado: 'procesando', progreso: { etapa: 'modelo', done: 0, total: 1 }, error: undefined });
    try {
      const bmp = await createImageBitmap(it.file);
      const c = document.createElement('canvas');
      c.width = it.w;
      c.height = it.h;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(bmp, 0, 0);
      bmp.close();
      const src = g.getImageData(0, 0, it.w, it.h);
      const job = it.id;
      const msg = await new Promise<Extract<UpscaleMessage, { result: ArrayBuffer }>>((resolve, reject) => {
        jobs.current.set(job, (m) => {
          if ('error' in m) reject(new Error(m.error));
          else if ('result' in m) resolve(m);
          else {
            if (m.backend) setBackend(m.backend);
            patch(it.id, { progreso: { etapa: m.stage, done: m.done, total: m.total } });
          }
        });
        const req: UpscaleRequest = { job, rgba: src.data.buffer, w: it.w, h: it.h, scale, model };
        worker.current!.postMessage(req, [src.data.buffer]);
      }).finally(() => jobs.current.delete(job));

      setBackend(msg.backend);
      const out = new ImageData(new Uint8ClampedArray(msg.result), msg.w, msg.h);
      const oc = document.createElement('canvas');
      oc.width = msg.w;
      oc.height = msg.h;
      oc.getContext('2d')!.putImageData(out, 0, 0);
      const blob = await toBlob(oc, 'image/png');
      patch(it.id, {
        estado: 'listo',
        progreso: undefined,
        resultado: { url: URL.createObjectURL(blob), blob, w: msg.w, h: msg.h, scale, model, segundos: msg.ms / 1000 },
      });
      if (it.resultado) URL.revokeObjectURL(it.resultado.url);
    } catch (e) {
      patch(it.id, { estado: 'error', progreso: undefined, error: e instanceof Error ? e.message : 'No se pudo mejorar.' });
    }
  }

  /** Con Topaz en la nube: sube, espera y baja el resultado. */
  async function procesarNube(it: Item) {
    const t0 = performance.now();
    patch(it.id, { estado: 'procesando', progreso: { etapa: 'subiendo', done: 0, total: 0 }, error: undefined });
    try {
      const r = await mejorarEnNube(it.file, it.w, it.h, scale, intensidad, (etapa) => patch(it.id, { progreso: { etapa, done: 0, total: 0 } }));
      const bmp = await createImageBitmap(r.blob);
      const w = bmp.width, h = bmp.height;
      bmp.close();
      setUso(r.usadas);
      if (r.avisos.length) console.info('Topaz:', r.avisos);
      patch(it.id, {
        estado: 'listo',
        progreso: undefined,
        resultado: { url: URL.createObjectURL(r.blob), blob: r.blob, w, h, scale, model: 'topaz', segundos: (performance.now() - t0) / 1000 },
      });
      if (it.resultado) URL.revokeObjectURL(it.resultado.url);
    } catch (e) {
      patch(it.id, { estado: 'error', progreso: undefined, error: e instanceof Error ? e.message : 'No se pudo mejorar en la nube.' });
    }
  }

  async function procesarTodas(soloId?: number) {
    setRunning(true);
    try {
      for (const it of itemsRef.current) {
        if (soloId !== undefined ? it.id !== soloId : it.estado === 'listo') continue;
        setSel(it.id);
        await procesar(it);
      }
    } finally {
      setRunning(false);
    }
  }

  async function descargar(it: Item, tipo: 'png' | 'jpg') {
    const r = it.resultado!;
    const name = `${baseName(it.file.name)}_x${r.scale}.${tipo}`;
    if (tipo === 'png' && r.blob.type === 'image/png') return download(pngWithDpi(new Uint8Array(await r.blob.arrayBuffer()), DPI), name, 'image/png');
    const bmp = await createImageBitmap(r.blob);
    const c = document.createElement('canvas');
    c.width = r.w;
    c.height = r.h;
    const g = c.getContext('2d')!;
    if (tipo === 'png') {
      // El resultado vino en otro formato (Topaz puede devolver JPG): se pasa a PNG.
      g.drawImage(bmp, 0, 0);
      bmp.close();
      const png = await toBlob(c, 'image/png');
      return download(pngWithDpi(new Uint8Array(await png.arrayBuffer()), DPI), name, 'image/png');
    }
    // JPG: sin transparencia, sobre blanco.
    g.fillStyle = '#fff';
    g.fillRect(0, 0, r.w, r.h);
    g.drawImage(bmp, 0, 0);
    bmp.close();
    const blob = await toBlob(c, 'image/jpeg', 0.95);
    download(jpgWithDpi(new Uint8Array(await blob.arrayBuffer()), DPI), name, 'image/jpeg');
  }

  const actual = items.find((x) => x.id === sel) ?? null;
  const pendientes = items.filter((x) => x.estado !== 'listo').length;
  const listas = items.filter((x) => x.resultado);

  /** Baja todas las mejoradas en PNG, una tras otra (el navegador puede pedir permiso para varias descargas). */
  async function descargarTodas() {
    setBajando(true);
    try {
      for (const it of listas) {
        await descargar(it, 'png');
        await new Promise((r) => setTimeout(r, 400));
      }
      notify(`${listas.length} imágenes descargadas.`);
    } finally {
      setBajando(false);
    }
  }

  return (
    <>
      <h1 className="page-title">Mejorar imagen</h1>
      <div className="title-bar" />
      <p className="page-desc">
        Agranda imágenes chicas con IA para que se impriman nítidas: gratis en esta compu, o con Topaz en la nube para fotos que lo necesiten.
      </p>

      <div className="grid">
        <div className="col">
          <section className="card" aria-labelledby="up-files-h">
            <h2 id="up-files-h">Imágenes</h2>
            <div
              className={`dropzone${over ? ' over' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => input.current?.click()}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.current?.click())}
              onDragOver={(e) => (e.preventDefault(), setOver(true))}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                void addFiles(Array.from(e.dataTransfer.files));
              }}
            >
              <strong>Arrastrá las imágenes acá</strong>
              <span className="hint">o hacé clic para elegir (JPG, PNG o WEBP). Podés subir varias.</span>
              <input
                ref={input}
                type="file"
                hidden
                multiple
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => (void addFiles(Array.from(e.target.files ?? [])), (e.target.value = ''))}
              />
            </div>
            {items.length > 0 && (
              <ul className="up-list">
                {items.map((it) => {
                  const ya = printSizeCm(Math.min(it.w, it.h)) >= 20;
                  return (
                    <li key={it.id} className={it.id === sel ? 'sel' : ''}>
                      <button className="up-thumb" onClick={() => setSel(it.id)} aria-label={`Ver ${it.file.name}`} aria-pressed={it.id === sel}>
                        <img src={it.resultado?.url ?? it.url} alt="" />
                      </button>
                      <div className="up-info">
                        <div className="file-name" title={it.file.name}>
                          {it.file.name}
                        </div>
                        <div className="hint">
                          {it.w} × {it.h} px · hoy se imprime bien hasta <strong>{medida(it.w, it.h)}</strong>
                        </div>
                        {it.resultado ? (
                          <div className="up-ok">
                            Mejorada {it.resultado.model === 'topaz' ? 'con Topaz' : `x${it.resultado.scale}`}: {it.resultado.w} × {it.resultado.h} px · hasta <strong>{medida(it.resultado.w, it.resultado.h)}</strong>
                          </div>
                        ) : (
                          <div className="hint">
                            Con x{scale}: hasta {medida(it.w * scale, it.h * scale)}
                            {ya ? ' · ya es grande: quizás no haga falta' : ''}
                          </div>
                        )}
                        {it.estado === 'procesando' && it.progreso && it.progreso.total === 0 && (
                          <div className="up-progress up-progress-nube" role="status">
                            <span />
                            <em>
                              {it.progreso.etapa === 'subiendo'
                                ? 'Subiendo la imagen…'
                                : it.progreso.etapa === 'bajando'
                                  ? 'Bajando el resultado…'
                                  : 'Topaz la está mejorando… (puede tardar hasta un minuto)'}
                            </em>
                          </div>
                        )}
                        {it.estado === 'procesando' && it.progreso && it.progreso.total > 0 && (
                          <div className="up-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((it.progreso.done / it.progreso.total) * 100)}>
                            <span style={{ width: `${(it.progreso.done / it.progreso.total) * 100}%` }} />
                            <em>{it.progreso.etapa === 'modelo' ? 'Preparando la IA…' : `Mejorando… ${Math.round((it.progreso.done / it.progreso.total) * 100)} %`}</em>
                          </div>
                        )}
                        {it.estado === 'error' && <div className="up-err">{it.error}</div>}
                        {demasiado(it) && it.estado !== 'listo' && <div className="up-err">Muy grande para x{scale}{scale === 4 ? ': probá con x2' : ''}.</div>}
                      </div>
                      <div className="up-actions">
                        {it.resultado && (
                          <>
                            <button className="btn btn-primary btn-sm" aria-label={`Descargar ${it.file.name} en PNG`} onClick={() => void descargar(it, 'png')}>
                              ⬇ PNG
                            </button>
                            <button className="btn btn-secondary btn-sm" aria-label={`Descargar ${it.file.name} en JPG`} onClick={() => void descargar(it, 'jpg')}>
                              ⬇ JPG
                            </button>
                          </>
                        )}
                        <button className="btn btn-ghost btn-sm" disabled={it.estado === 'procesando'} onClick={() => quitar(it.id)}>
                          Quitar
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="up-set-h">
            <h2 id="up-set-h">Ajustes</h2>
            {nubeDisponible() && (
              <div className="subsection" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
                <span className="label">Dónde se mejora</span>
                <div className="pills" role="group" aria-label="Dónde se mejora">
                  <button className="pill" aria-pressed={motor === 'local'} onClick={() => setMotor('local')}>
                    En esta compu · gratis
                  </button>
                  <button className="pill" aria-pressed={motor === 'nube'} onClick={() => setMotor('nube')}>
                    Topaz en la nube · máxima calidad
                  </button>
                </div>
                <span className="hint">
                  {motor === 'local'
                    ? 'Real-ESRGAN, en este dispositivo: la imagen no sale de acá. Ideal para logos, dibujos y stickers.'
                    : `Topaz Wonder 3.5 por Vercel: reconstruye detalle (caras, piel, texturas). Se paga por imagen (≈ US$ 0,08; el valor exacto lo cobra Vercel). La imagen pasa por Vercel y Topaz.${uso !== null ? ` Este mes: ${uso} mejora${uso === 1 ? '' : 's'}.` : ''}`}
                </span>
              </div>
            )}
            <div className="settings-row">
              <span className="label">Agrandar</span>
              <div className="pills" role="group" aria-label="Cuánto agrandar">
                {([2, 4] as const).map((s) => (
                  <button key={s} className="pill" aria-pressed={scale === s} onClick={() => setScale(s)}>
                    x{s}
                  </button>
                ))}
              </div>
            </div>
            {motor === 'nube' ? (
              <div className="subsection">
                <span className="label">Cuánto mejorar</span>
                <div className="pills" role="group" aria-label="Cuánto mejorar">
                  {(
                    [
                      ['low', 'Suave'],
                      ['medium', 'Media'],
                      ['high', 'Fuerte'],
                    ] as const
                  ).map(([v, l]) => (
                    <button key={v} className="pill" aria-pressed={intensidad === v} onClick={() => setIntensidad(v)}>
                      {l}
                    </button>
                  ))}
                </div>
                <span className="hint">
                  {intensidad === 'low'
                    ? 'Para imágenes que ya están bastante bien: casi no inventa.'
                    : intensidad === 'medium'
                      ? 'Equilibrado: el punto de partida recomendado.'
                      : 'Para fotos muy chicas, viejas o borrosas: reconstruye más, pero puede cambiar detalles. Revisala con zoom.'}
                </span>
              </div>
            ) : (
            <div className="subsection">
              <span className="label">Tipo de imagen</span>
              <div className="pills" role="group" aria-label="Tipo de imagen">
                <button className="pill" aria-pressed={model === 'foto'} onClick={() => setModel('foto')}>
                  Foto
                </button>
                <button className="pill" aria-pressed={model === 'dibujo'} onClick={() => setModel('dibujo')}>
                  Dibujo / logo / sticker
                </button>
              </div>
              <span className="hint">
                {model === 'foto'
                  ? 'Para personas, paisajes y fotos de celular: cuida la piel y las texturas.'
                  : 'Para colores planos y bordes nítidos: logos, personajes, stickers.'}
              </span>
            </div>
            )}
            <div className="actions" style={{ marginTop: 14 }}>
              {actual && (
                <button className="btn btn-secondary" disabled={running} onClick={() => void procesarTodas(actual.id)}>
                  {actual.estado === 'listo' ? 'Mejorar de nuevo esta' : 'Mejorar esta'}
                </button>
              )}
              <button className="btn btn-primary" disabled={running || !pendientes} onClick={() => void procesarTodas()}>
                {running ? 'Mejorando…' : pendientes > 1 ? `Mejorar todas (${pendientes})` : 'Mejorar'}
              </button>
            </div>
            {backend && motor === 'local' && (
              <p className="hint" style={{ marginBottom: 0 }}>
                {backend === 'webgpu' ? 'Usando la placa de video.' : 'Usando el procesador (esta compu no tiene placa de video compatible): puede tardar más.'}
              </p>
            )}
          </section>
        </div>

        <div className="col">
          {actual ? <Comparador item={actual} /> : <div className="preview"><p className="empty">Subí una imagen para empezar.</p></div>}
          {actual && (
            <div className="footer">
              <span className="hint">
                {actual.resultado
                  ? `Lista para imprimir hasta ${medida(actual.resultado.w, actual.resultado.h)} a 300 dpi.`
                  : 'Mejorala para poder descargarla.'}
              </span>
              <div className="actions">
                {listas.length > 1 && (
                  <button className="btn btn-ghost" disabled={bajando} onClick={() => void descargarTodas()}>
                    Descargar todas ({listas.length})
                  </button>
                )}
                <button className="btn btn-secondary" disabled={!actual.resultado} onClick={() => void descargar(actual, 'jpg')}>
                  Descargar JPG
                </button>
                <button className="btn btn-primary" disabled={!actual.resultado} onClick={() => void descargar(actual, 'png')}>
                  Descargar PNG
                </button>
              </div>
            </div>
          )}
          <p className="hint">
            La IA reconstruye bordes y nitidez, pero no hace milagros: en imágenes muy chicas o muy borrosas inventa detalle (las caras pueden quedar raras). Mirala con zoom antes de imprimir.
          </p>
        </div>
      </div>
    </>
  );
}

/** Antes / después con una línea que se arrastra, y zoom. */
function Comparador({ item }: { item: Item }) {
  const [pos, setPos] = useState(50);
  const [zoom, setZoom] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Al cambiar el zoom, se mira el centro de la imagen.
  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    s.scrollLeft = (s.scrollWidth - s.clientWidth) / 2;
    s.scrollTop = (s.scrollHeight - s.clientHeight) / 2;
  }, [zoom, item.id]);
  const after = item.resultado?.url;
  const dragging = useRef(false);

  const moveTo = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r) setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };

  return (
    <div className="preview">
      <div className="preview-tools">
        <div className="pills" role="group" aria-label="Zoom">
          {[1, 2, 4].map((z) => (
            <button key={z} className="pill btn-sm" aria-pressed={zoom === z} onClick={() => setZoom(z)}>
              {z === 1 ? 'Entera' : `Zoom ${z}×`}
            </button>
          ))}
        </div>
        {after && <span className="hint">Izquierda: original · derecha: mejorada</span>}
      </div>
      <div className="up-scroll" ref={scroller}>
        <div
          ref={box}
          className="up-compare"
          style={{ aspectRatio: `${item.w} / ${item.h}`, width: `${zoom * 100}%` }}
          onPointerDown={(e) => {
            if (!after) return;
            dragging.current = true;
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            moveTo(e.clientX);
          }}
          onPointerMove={(e) => dragging.current && moveTo(e.clientX)}
          onPointerUp={() => (dragging.current = false)}
        >
          <img src={item.url} alt={`Original: ${item.file.name}`} draggable={false} />
          {after && (
            <>
              <img src={after} alt="Mejorada" draggable={false} style={{ clipPath: `inset(0 0 0 ${pos}%)` }} />
              <div className="up-line" style={{ left: `${pos}%` }} aria-hidden="true" />
            </>
          )}
        </div>
      </div>
      {after && (
        <input
          className="up-range"
          type="range"
          min={0}
          max={100}
          value={pos}
          aria-label="Línea entre original y mejorada"
          onChange={(e) => setPos(Number(e.target.value))}
        />
      )}
      {item.resultado && (
        <span className="hint">
          {item.resultado.w} × {item.resultado.h} px · {item.resultado.model === 'topaz' ? 'Topaz' : item.resultado.model === 'foto' ? 'Foto' : 'Dibujo'} · tardó {item.resultado.segundos.toFixed(1).replace('.', ',')} s
        </span>
      )}
    </div>
  );
}
