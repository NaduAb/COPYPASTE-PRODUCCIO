// Página genérica de producto: se arma con el ProductConfig.
// 1) Subir PDF → 2) Ajustar pliego → 3) Exportar.
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileDrop } from '../components/FileDrop';
import { FileSlots, SlotView } from '../components/FileSlots';
import { DesignPicker } from '../components/DesignPicker';
import { BackgroundRemover } from '../components/BackgroundRemover';
import { removeBackgroundFile } from '../lib/image/background';
import { isPdf } from '../lib/pdf/read';
import { Design, designFileFor, getDesign } from '../lib/designs/store';
import { formatWindow, polaroidWindow } from '../products/polaroids';
import { FramingPhoto, PhotoFraming } from '../components/PhotoFraming';
import type { PhotoAdjust } from '../lib/photoAdjust';
import { PreflightCard } from '../components/PreflightCard';
import { CostCard } from '../components/CostCard';
import { SettingsPanel } from '../components/SettingsPanel';
import { SheetPreview } from '../components/SheetPreview';
import { StatsBar } from '../components/StatsBar';
import { useFileAnalysis } from '../hooks/useFileAnalysis';
import { contourSvg } from '../lib/contour';
import { download, exportName, exportPdf } from '../lib/pdf/export';
import { JobSettings, buildPlan, defaultSettings, resolveSize, withFixedSettings } from '../lib/plan';
import { preflight } from '../lib/preflight';
import { SHEETS } from '../lib/sheets';
import { addToQueue, saveTemplate } from '../lib/templates';
import type { ProductConfig } from '../products/types';
import type { PageInfo } from '../lib/pageinfo';

const NO_PAGES: PageInfo[] = [];

interface Props {
  product: ProductConfig;
  initialSettings?: JobSettings;
  notify: (msg: string) => void;
  onManageDesigns?: () => void;
}

export function ProductPage({ product, initialSettings, notify, onManageDesigns }: Props) {
  const [rawSettings, setSettings] = useState<JobSettings>(() => initialSettings ?? defaultSettings(product));
  // Lo que el producto no deja cambiar (ej.: margen en Fotos) se usa siempre con su valor.
  const settings = useMemo(() => withFixedSettings(product, rawSettings), [product, rawSettings]);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const f = useFileAnalysis();

  // Archivos subidos (productos de una sola zona) y, si se quitó el fondo, el original para deshacer.
  const [rawFiles, setRawFiles] = useState<File[]>([]);
  const [bg, setBg] = useState<{ original: File; tol: number } | null>(null);
  const [bgBusy, setBgBusy] = useState(false);

  function loadFiles(files: File[]) {
    setBg(null);
    setRawFiles(files);
    f.load(files);
  }
  function clearFiles() {
    setBg(null);
    setRawFiles([]);
    f.clear();
  }
  async function applyBackground(tol: number) {
    const original = bg?.original ?? rawFiles[0];
    if (!original) return;
    setBgBusy(true);
    try {
      const out = await removeBackgroundFile(original, tol);
      setBg({ original, tol });
      setRawFiles([out]);
      setExported(false);
      f.load([out]);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo quitar el fondo.');
    } finally {
      setBgBusy(false);
    }
  }
  function undoBackground() {
    if (!bg) return;
    const original = bg.original;
    setBg(null);
    setRawFiles([original]);
    setExported(false);
    f.load([original]);
  }

  // Lugares de archivo (ej.: Frente / Dorso): qué archivo hay en cada uno.
  const slotDefs = product.fileSlots;
  const [slotFiles, setSlotFiles] = useState<File[][]>(() => (slotDefs ?? []).map(() => []));
  // Qué archivos (de la lista que se cargó) corresponden a cada lugar: desde first, count archivos.
  const [slotFileIdx, setSlotFileIdx] = useState<{ first: number; count: number }[]>([]);
  // Copia de slotFiles para leerla dentro de efectos sin depender del render.
  const slotFilesRef = useRef<File[][]>(slotFiles);

  const pages = f.file?.pages ?? NO_PAGES;
  // Páginas de cada lugar en el PDF combinado.
  const slotRanges = useMemo(() => {
    if (!slotDefs || !f.file) return undefined;
    const starts = f.file.fileStarts;
    const total = f.file.pages.length;
    return slotFileIdx.map((r) => (r.count ? { start: starts[r.first], end: starts[r.first + r.count] ?? total } : null));
  }, [slotDefs, slotFileIdx, f.file]);
  const slotPages = useMemo(() => slotRanges?.map((r) => (r ? r.start : null)), [slotRanges]);
  const size = resolveSize(product, settings);

  // Encuadre a mano de cada foto (polaroids). Se guarda por archivo y página, así no se pierde
  // si se suman o se quitan otras fotos.
  const [adjusts, setAdjusts] = useState<Record<string, PhotoAdjust>>({});
  const framingPhotos = useMemo(() => {
    const out: (FramingPhoto & { page: number })[] = [];
    if (!product.photoFraming || !f.file || !slotFileIdx[0]) return out;
    const { first, count } = slotFileIdx[0];
    const starts = f.file.fileStarts;
    for (let j = 0; j < count; j++) {
      const file = slotFiles[0]?.[j];
      if (!file) continue;
      const start = starts[first + j];
      const end = starts[first + j + 1] ?? f.file.pages.length;
      for (let p = start; p < end; p++) {
        const pg = f.file.pages[p];
        if (!pg) continue;
        out.push({
          page: p,
          key: `${file.name}|${file.size}|${p - start}`,
          label: end - start > 1 ? `${file.name} (pág. ${p - start + 1})` : file.name,
          thumb: f.thumbs[p],
          pageW: pg.w,
          pageH: pg.h,
          src: pg.trimBox ?? { x: 0, y: 0, w: pg.w, h: pg.h },
        });
      }
    }
    return out;
  }, [product.photoFraming, f.file, f.thumbs, slotFileIdx, slotFiles]);
  const adjustByPage = useMemo(() => {
    const r: Record<number, PhotoAdjust> = {};
    for (const p of framingPhotos) if (adjusts[p.key]) r[p.page] = adjusts[p.key];
    return r;
  }, [framingPhotos, adjusts]);

  const plan = useMemo(
    () => buildPlan(product, settings, pages, slotPages, slotRanges, adjustByPage),
    [product, settings, pages, slotPages, slotRanges, adjustByPage],
  );

  // Qué página cumple cada rol (Frente, Dorso…), para el control previo y las miniaturas.
  const roleOfPage = useMemo(() => {
    const r: Record<number, string> = {};
    plan.sheets.forEach((s) => s.placements[0] && r[s.placements[0].page] === undefined && (r[s.placements[0].page] = s.side));
    return slotDefs ? r : {};
  }, [plan, slotDefs]);

  const pf = useMemo(
    () =>
      f.file
        ? preflight({
            product,
            size,
            // Con «fondo de más» la demasía la arma la app: no se pide que el archivo la traiga.
            bleed: product.cutSafety ? 0 : settings.bleed,
            pages,
            rotatedPages: f.file.rotatedPages,
            images: f.images,
            color: f.color,
            usedPages: plan.usedPages,
            pageRoles: roleOfPage,
            unusedOk: !!slotDefs,
          })
        : null,
    [f.file, f.images, f.color, product, size, settings.bleed, pages, plan.usedPages, roleOfPage],
  );

  // Pliegos agrupados: frente y dorso del mismo pliego se ven juntos.
  const perGroup = Math.max(1, plan.sides.length);
  const groups = useMemo(() => {
    const g: (typeof plan.sheets)[] = [];
    for (let i = 0; i < plan.sheets.length; i += perGroup) g.push(plan.sheets.slice(i, i + perGroup));
    return g;
  }, [plan, perGroup]);

  useEffect(() => {
    if (sheetIdx >= groups.length) setSheetIdx(0);
  }, [groups.length, sheetIdx]);

  function loadSlots(next: File[][]) {
    slotFilesRef.current = next;
    setSlotFiles(next);
    const list: File[] = [];
    const idx = next.map((files) => {
      const first = list.length;
      list.push(...files);
      return { first, count: files.length };
    });
    setSlotFileIdx(idx);
    setExported(false);
    if (list.length) f.load(list);
    else f.clear();
  }

  function onSlotFiles(slot: number, files: File[]) {
    const next = [...slotFiles];
    if (slotDefs?.[slot]?.multiple) {
      // Lugar de varios archivos (ej.: fotos): se suman a los que ya había.
      next[slot] = [...next[slot], ...files];
    } else if (slot === 0 && files.length >= 2 && next.length >= 2) {
      // Dos archivos soltados en el primer lugar: el primero es el frente y el segundo el dorso.
      next[0] = [files[0]];
      next[1] = [files[1]];
    } else {
      next[slot] = [files[0]];
    }
    loadSlots(next);
  }

  // Diseño elegido: su marco se carga en el lugar interno del producto.
  const designSlot = slotDefs?.findIndex((s) => s.internal) ?? -1;
  const designId = settings.options.diseno ?? '';
  useEffect(() => {
    if (designSlot < 0) return;
    let cancelled = false;
    (async () => {
      const d = designId ? await getDesign(designId) : undefined;
      let file: File | null = null;
      if (d) {
        try {
          file = await designFileFor(d);
        } catch (e) {
          if (!cancelled) notify(e instanceof Error ? e.message : 'No se pudo cargar el diseño.');
          return;
        }
      }
      if (cancelled) return;
      // Si la ventana del diseño se ajustó después de elegirlo, se actualiza.
      const win = d ? formatWindow(designWindow(d)) : '';
      if (d && win !== settings.options.disenoVentana) {
        setSettings((s) => ({ ...s, options: { ...s.options, disenoVentana: win } }));
      }
      const current = slotFilesRef.current[designSlot]?.[0];
      if ((current?.name ?? null) === (file?.name ?? null)) return;
      const next = [...slotFilesRef.current];
      next[designSlot] = file ? [file] : [];
      loadSlots(next);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designId, designSlot]);

  // La ventana se guarda en la medida del producto (el diseño puede medir 70,1 en vez de 70).
  function designWindow(d: Design) {
    const sx = size.w / d.w;
    const sy = size.h / d.h;
    return { x: d.window.x * sx, y: d.window.y * sy, w: d.window.w * sx, h: d.window.h * sy };
  }

  function onSelectDesign(d: Design | null) {
    patch({ options: { ...settings.options, diseno: d?.id ?? '', disenoVentana: d ? formatWindow(designWindow(d)) : '' } });
  }

  const slotViews: SlotView[] = (slotDefs ?? [])
    .map((slot, i) => {
      const page = slotPages?.[i] ?? null;
      // Lugar vacío pero con contenido tomado de otro archivo (ej.: dorso = 2.ª página del frente).
      const implicit = page === null ? Object.entries(roleOfPage).find(([, role]) => role === slot.label) : undefined;
      const usedPage = page ?? (implicit ? Number(implicit[0]) : null);
      const files = slotFiles[i] ?? [];
      return {
        index: i,
        slot,
        fileName: files.length > 1 ? `${files.length} archivos` : files[0]?.name,
        thumb: usedPage !== null ? f.thumbs[usedPage] : undefined,
        fallback: implicit ? `Página ${Number(implicit[0]) + 1} del archivo del ${slotDefs![0].label.toLowerCase()}` : undefined,
        hidden: slot.hideWhen ? settings.options[slot.hideWhen.option] === slot.hideWhen.value : false,
      };
    })
    .filter((v) => !v.hidden && !v.slot.internal);

  const patch = (p: Partial<JobSettings>) => {
    setExported(false);
    setSettings((s) => ({ ...s, ...p }));
  };
  const group = groups[sheetIdx] ?? groups[0];
  const sheet = group?.[0];
  const hasFile = !!f.file && !f.loading;
  const step = !f.file ? 1 : exported ? 3 : 2;
  const fileName = (ext: string) => exportName(product.id, size.w, size.h, settings.sheet, plan.units, ext);

  async function onExport() {
    if (!f.file || !plan.ok) return;
    setExporting(true);
    try {
      const bytes = await exportPdf(await f.file.getBytes(), pages, plan);
      download(bytes, fileName('pdf'), 'application/pdf');
      setExported(true);
      notify('PDF generado.');
    } catch (e) {
      console.error(e);
      notify('No se pudo generar el PDF.');
    } finally {
      setExporting(false);
    }
  }

  function onContour() {
    if (!plan.ok || !plan.sheets[0]) return;
    download(contourSvg(plan.sheets[0]), `contorno_${fileName('svg')}`, 'image/svg+xml');
    notify('Contorno SVG descargado.');
  }

  async function onQueue() {
    if (!f.file || !plan.ok) return;
    setQueueing(true);
    try {
      const l = plan.layout;
      const pdf = await exportPdf(await f.file.getBytes(), pages, plan);
      const files = [{ name: fileName('pdf'), type: 'application/pdf', data: new Blob([pdf as BlobPart], { type: 'application/pdf' }) }];
      if (product.marks === 'registration' && plan.sheets[0]) {
        files.push({ name: `contorno_${fileName('svg')}`, type: 'image/svg+xml', data: new Blob([contourSvg(plan.sheets[0])], { type: 'image/svg+xml' }) });
      }
      const copies = plan.sheets[0]?.copies ?? 1;
      const printNote = l.roll
        ? `Rollo 61 cm · ${l.meters.toFixed(2).replace('.', ',')} m`
        : `${SHEETS[settings.sheet].label}${plan.sides.length > 1 ? ' · doble faz, borde largo' : ''}${copies > 1 ? ` · imprimir ${copies} copias` : ''}`;
      await addToQueue(
        {
          productId: product.id,
          productName: product.name,
          fileName: f.file.name,
          pdfName: fileName('pdf'),
          summary: l.roll
            ? `${size.label} · ${plan.units} u. · ${l.meters.toFixed(2).replace('.', ',')} m de rollo`
            : `${size.label} · ${plan.units} u. · ${l.sheets} pliego${l.sheets === 1 ? '' : 's'} ${SHEETS[settings.sheet].label}`,
          printNote,
        },
        files,
      );
      notify('Mandado a la cola con el PDF del pliego.');
    } catch (e) {
      console.error(e);
      notify('No se pudo guardar en la cola (¿falta espacio?).');
    } finally {
      setQueueing(false);
    }
  }

  function onSaveTemplate() {
    const name = window.prompt('Nombre de la plantilla', `${product.name} ${size.label} ${SHEETS[settings.sheet].label}`);
    if (!name) return;
    saveTemplate(name, product.id, settings);
    notify('Plantilla guardada.');
  }

  return (
    <>
      <h1 className="page-title">{product.name}</h1>
      <div className="title-bar" />
      <p className="page-desc">{product.description}</p>

      <ol className="steps" aria-label="Pasos">
        {['Subir PDF', 'Ajustar pliego', 'Exportar'].map((label, i) => (
          <li key={label} className={`step${i + 1 < step ? ' done' : ''}${i + 1 === step ? ' current' : ''}`} aria-current={i + 1 === step ? 'step' : undefined}>
            <b>{i + 1}</b>
            {label}
          </li>
        ))}
      </ol>

      <div className="grid">
        <div className="col">
          {slotDefs ? (
            <FileSlots
              slots={slotViews}
              loading={f.loading}
              progress={f.progress}
              error={f.error}
              onFiles={onSlotFiles}
              onClear={(i) => loadSlots(slotFiles.map((x, j) => (j === i ? [] : x)))}
            />
          ) : (
          <FileDrop
            multiple={product.multiFile}
            acceptImages={product.acceptImages}
            fileName={f.file?.name}
            pageCount={pages.length}
            thumbs={f.thumbs}
            loading={f.loading}
              progress={f.progress}
            error={f.error}
            onFiles={loadFiles}
            onClear={clearFiles}
          />
          )}
          {product.bgRemoval && !slotDefs && rawFiles.length === 1 && !isPdf(rawFiles[0]) && (
            <BackgroundRemover
              file={rawFiles[0]}
              appliedTol={bg?.tol ?? null}
              busy={bgBusy}
              onApply={(tol) => void applyBackground(tol)}
              onUndo={undoBackground}
            />
          )}
          {product.designs && (
            <DesignPicker
              productId={product.id}
              selectedId={designId}
              onSelect={onSelectDesign}
              onManage={() => onManageDesigns?.()}
            />
          )}
          {product.photoFraming && (
            <PhotoFraming
              photos={framingPhotos}
              window={polaroidWindow(size, settings.options, !!designId && (slotFiles[designSlot]?.length ?? 0) > 0)}
              adjusts={adjusts}
              onChange={(key, adj) => {
                setExported(false);
                setAdjusts((a) => {
                  const next = { ...a };
                  if (adj) next[key] = adj;
                  else delete next[key];
                  return next;
                });
              }}
            />
          )}
          <PreflightCard result={pf} bleedFix={settings.bleedFix} onBleedFix={product.fixedSettings?.includes('bleedFix') ? undefined : (bleedFix) => patch({ bleedFix, bleedFixBySide: {} })} />
          <SettingsPanel product={product} settings={settings} sides={plan.sides} onChange={patch} onReset={() => setSettings(defaultSettings(product))} />
        </div>

        <div className="col">
          <StatsBar plan={plan} />
          {plan.warnings.length > 0 && (
            <ul className="warning-list" role="status">
              {plan.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          <div className="preview">
            {plan.ok && sheet ? (
              <>
                <div className="preview-tools">
                  <div className="pills" role="group" aria-label="Pliego a mostrar">
                    {groups.length > 1 &&
                      groups.slice(0, 12).map((_, i) => (
                        <button key={i} className="pill btn-sm" aria-pressed={i === sheetIdx} onClick={() => setSheetIdx(i)}>
                          Pliego {i + 1}
                        </button>
                      ))}
                    {groups.length > 12 && <span className="hint">y {groups.length - 12} más</span>}
                  </div>
                  {sheet.copies > 1 && <span className="copies-note">Imprimir {sheet.copies} copias</span>}
                </div>
                {group.length > 1 ? (
                  <div className="sides">
                    {group.map((s) => (
                      <div className="side" key={s.side}>
                        <span className="side-title">{s.side}</span>
                        <SheetPreview sheet={s} pages={pages} thumbs={f.thumbs} bleed={settings.bleed} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="sheet-wrap">
                    <SheetPreview sheet={sheet} pages={pages} thumbs={f.thumbs} bleed={settings.bleed} />
                  </div>
                )}
                <span className="hint">
                  {Math.round(sheet.w)} × {Math.round(sheet.h)} mm
                  {!hasFile ? ' · subí un archivo para ver los diseños' : ''}
                  {group.length > 1 ? ' · el dorso se ve como sale de la impresora: espejado para doble faz por el borde largo' : ''}
                </span>
              </>
            ) : (
              <div className="no-fit" role="alert">
                <strong>No entra en este pliego</strong>
                {plan.layout.suggestion}
              </div>
            )}
          </div>

          <div className="footer">
            <div className="legend" aria-label="Referencias">
              {settings.bleed > 0 && (
                <span>
                  <i className="sw sw-bleed" /> Sangrado
                </span>
              )}
              {product.marks === 'registration' ? (
                <span>
                  <i className="sw sw-cut" /> Línea de corte
                </span>
              ) : (
                <span>
                  <i className="sw sw-trim" /> Corte final
                </span>
              )}
              {product.marks !== 'none' && (
                <span>
                  <i className="sw sw-marks" /> Marcas
                </span>
              )}
            </div>
            <div className="actions">
              <button className="btn btn-ghost" onClick={onSaveTemplate}>
                Guardar plantilla
              </button>
              <button className="btn btn-secondary" disabled={!hasFile || !plan.ok || queueing} onClick={onQueue}>
                {queueing ? 'Guardando…' : 'Mandar a cola'}
              </button>
              {product.marks === 'registration' && (
                <button className="btn btn-secondary" disabled={!plan.ok} onClick={onContour}>
                  Contorno para plotter
                </button>
              )}
              <button className="btn btn-primary" disabled={!hasFile || !plan.ok || exporting} onClick={onExport}>
                {exporting ? 'Generando…' : 'Generar PDF del pliego'}
              </button>
            </div>
          </div>
          <CostCard
            listo={plan.ok}
            trabajo={{
              productId: product.id,
              formato: settings.sheet,
              hojas: plan.layout.roll ? 0 : plan.layout.sheets,
              caras: Math.max(1, plan.sides.length),
              metros: plan.layout.roll ? plan.layout.meters : 0,
              unidades: plan.units,
            }}
          />
        </div>
      </div>
    </>
  );
}
