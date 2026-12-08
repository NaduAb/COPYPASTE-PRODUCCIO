// Encuadre a mano de cada foto dentro de su ventana (polaroids): mover, acercar y girar.
// La foto siempre llena la ventana: si un movimiento dejaría un hueco, se frena en el borde.
import { PointerEvent as RPointerEvent, WheelEvent as RWheelEvent, useEffect, useId, useRef, useState } from 'react';
import { NO_ADJUST, PhotoAdjust, adjustMatrix, clampAdjust, isIdentity } from '../lib/photoAdjust';
import type { Rect } from '../lib/units';

export interface FramingPhoto {
  /** Clave estable de la foto (archivo + página), para guardar su encuadre. */
  key: string;
  label: string;
  thumb?: string;
  /** Tamaño de la página (mm) y zona de la foto dentro de ella. */
  pageW: number;
  pageH: number;
  src: Rect;
}

interface Props {
  photos: FramingPhoto[];
  /** Ventana de la foto en la polaroid (mm). */
  window: Rect;
  adjusts: Record<string, PhotoAdjust>;
  onChange: (key: string, adj: PhotoAdjust | null) => void;
}

const MAX_ZOOM = 4;

/** Foto encuadrada en la ventana; con `pad`, se ve atenuado lo que queda afuera. */
function Framed({ photo, W, H, adj, pad = 0 }: { photo: FramingPhoto; W: number; H: number; adj: PhotoAdjust; pad?: number }) {
  const id = useId();
  const m = adjustMatrix(photo.src, { x: 0, y: 0, w: W, h: H }, 0, adj, { x: adj.dx * W, y: adj.dy * H });
  const img = photo.thumb ? (
    <image href={photo.thumb} x={0} y={0} width={photo.pageW} height={photo.pageH} preserveAspectRatio="none" transform={`matrix(${m.join(' ')})`} />
  ) : null;
  return (
    <svg viewBox={`${-pad} ${-pad} ${W + 2 * pad} ${H + 2 * pad}`} width="100%" height="100%" aria-hidden="true">
      <defs>
        <clipPath id={`c${id}`}>
          <rect x={0} y={0} width={W} height={H} />
        </clipPath>
      </defs>
      {pad > 0 && <g opacity={0.3}>{img}</g>}
      <rect x={0} y={0} width={W} height={H} fill="#ddd" />
      <g clipPath={`url(#c${id})`}>{img}</g>
      {pad > 0 && <rect x={0} y={0} width={W} height={H} fill="none" stroke="#e6007e" strokeWidth={0.5} />}
    </svg>
  );
}

export function PhotoFraming({ photos, window: win, adjusts, onChange }: Props) {
  const [open, setOpen] = useState<number | null>(null);
  if (!photos.length) return null;
  const adjusted = photos.filter((p) => adjusts[p.key]).length;
  return (
    <section className="card" aria-labelledby="encuadre-h">
      <h2 id="encuadre-h">Encuadre de las fotos</h2>
      <p className="hint" style={{ marginTop: 0 }}>
        Tocá una foto para moverla, acercarla o girarla dentro de la polaroid.
        {adjusted > 0 && ` ${adjusted} ajustada${adjusted === 1 ? '' : 's'} a mano.`}
      </p>
      <div className="framing-grid">
        {photos.map((p, i) => (
          <button
            key={p.key}
            type="button"
            className={`framing-tile${adjusts[p.key] ? ' adjusted' : ''}`}
            style={{ aspectRatio: `${win.w} / ${win.h}` }}
            title={p.label}
            aria-label={`Encuadrar ${p.label}`}
            onClick={() => setOpen(i)}
          >
            <Framed photo={p} W={win.w} H={win.h} adj={adjusts[p.key] ?? NO_ADJUST} />
          </button>
        ))}
      </div>
      {open !== null && photos[open] && (
        <FramingEditor
          photos={photos}
          index={open}
          window={win}
          adjusts={adjusts}
          onChange={onChange}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

interface EditorProps {
  photos: FramingPhoto[];
  index: number;
  window: Rect;
  adjusts: Record<string, PhotoAdjust>;
  onChange: (key: string, adj: PhotoAdjust | null) => void;
  onIndex: (i: number) => void;
  onClose: () => void;
}

function FramingEditor({ photos, index, window: win, adjusts, onChange, onIndex, onClose }: EditorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; start: PhotoAdjust } | null>(null);
  const photo = photos[index];
  const { w: W, h: H } = win;
  const pad = Math.max(W, H) * 0.3;
  const adj = adjusts[photo.key] ?? NO_ADJUST;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function set(next: PhotoAdjust) {
    const c = clampAdjust(photo.src.w, photo.src.h, W, H, { ...next, zoom: Math.min(MAX_ZOOM, next.zoom) }, adj);
    const r = { rot: c.rot, zoom: Math.round(c.zoom * 1000) / 1000, dx: Math.round(c.dx * 1e4) / 1e4, dy: Math.round(c.dy * 1e4) / 1e4 };
    onChange(photo.key, isIdentity(r) ? null : r);
  }

  const mmPerPx = () => (W + 2 * pad) / (stage.current?.clientWidth || 1);

  function onDown(e: RPointerEvent) {
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, start: adj };
  }
  function onMove(e: RPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const k = mmPerPx();
    set({ ...d.start, dx: d.start.dx + ((e.clientX - d.x) * k) / W, dy: d.start.dy + ((e.clientY - d.y) * k) / H });
  }
  function onWheel(e: RWheelEvent) {
    set({ ...adj, zoom: adj.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08) });
  }

  // El giro se muestra como cuartos de vuelta + un ajuste fino de ±45°.
  const quarter = Math.round(adj.rot / 90);
  const fine = Math.round((adj.rot - quarter * 90) * 10) / 10;
  const norm = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

  return (
    <dialog ref={dialog} className="window-editor framing-editor" onClose={onClose} aria-labelledby="fe-title">
      <h2 id="fe-title">
        Encuadrar foto {index + 1} de {photos.length}
      </h2>
      <p className="hint" style={{ marginTop: 0 }}>
        Arrastrá la foto para moverla; con la rueda del mouse o la barra se acerca. Si no se mueve hacia algún lado, acercala un poco: con 100 % la foto justo llena ese lado. Lo que queda afuera del recuadro se corta.
      </p>
      <div className="we-body">
        <div
          className="fe-stage"
          ref={stage}
          style={{ aspectRatio: `${W + 2 * pad} / ${H + 2 * pad}` }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={() => (drag.current = null)}
          onWheel={onWheel}
        >
          <Framed photo={photo} W={W} H={H} adj={adj} pad={pad} />
        </div>
        <div className="we-side">
          <label className="field">
            <span>Acercar ({Math.round(adj.zoom * 100)} %)</span>
            <input
              type="range"
              min={1}
              max={MAX_ZOOM}
              step={0.01}
              value={adj.zoom}
              onChange={(e) => set({ ...adj, zoom: Number(e.target.value) })}
            />
          </label>
          <div className="field">
            <span>Girar</span>
            <div className="actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => set({ ...adj, rot: norm(adj.rot + 90) })}>
                ↺ 90°
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => set({ ...adj, rot: norm(adj.rot - 90) })}>
                ↻ 90°
              </button>
            </div>
          </div>
          <label className="field">
            <span>Enderezar ({fine.toString().replace('.', ',')}°)</span>
            <input
              type="range"
              min={-45}
              max={45}
              step={0.5}
              value={fine}
              onChange={(e) => set({ ...adj, rot: norm(quarter * 90 + Number(e.target.value)) })}
            />
          </label>
          <div className="actions">
            <button type="button" className="btn btn-ghost btn-sm" disabled={!adjusts[photo.key]} onClick={() => onChange(photo.key, null)}>
              Restablecer
            </button>
          </div>
          <div className="actions">
            <button type="button" className="btn btn-ghost" disabled={index === 0} onClick={() => onIndex(index - 1)}>
              ← Anterior
            </button>
            <button type="button" className="btn btn-ghost" disabled={index === photos.length - 1} onClick={() => onIndex(index + 1)}>
              Siguiente →
            </button>
            <button type="button" className="btn btn-primary" onClick={() => dialog.current?.close()}>
              Listo
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
