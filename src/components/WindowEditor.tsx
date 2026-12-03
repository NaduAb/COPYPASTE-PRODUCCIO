// Ajuste a mano del lugar de la foto en un diseño: se arrastra el rectángulo o sus esquinas,
// o se escriben las medidas en mm.
import { PointerEvent as RPointerEvent, useEffect, useRef, useState } from 'react';
import { Design, designFrame } from '../lib/designs/store';
import type { Rect } from '../lib/units';

interface Props {
  design: Design;
  onSave: (window: Rect, punch: boolean) => void;
  onClose: () => void;
}

/** Medida mínima del lugar de la foto (mm). */
const MIN_MM = 5;
type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

const round1 = (v: number) => Math.round(v * 10) / 10;

export function WindowEditor({ design, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [win, setWin] = useState<Rect>(design.window);
  const [punch, setPunch] = useState(!!design.punch);
  const drag = useRef<{ handle: Handle; x: number; y: number; start: Rect } | null>(null);
  const { w: W, h: H } = design;

  useEffect(() => {
    dialog.current?.showModal();
    let u: string | null = null;
    designFrame(design).then(
      (b) => setUrl((u = URL.createObjectURL(b))),
      (e) => setError(e instanceof Error ? e.message : 'No se pudo cargar el diseño.'),
    );
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [design]);

  /** Ajusta el rectángulo para que quede dentro del diseño y no sea demasiado chico. */
  function clamp(r: Rect): Rect {
    const w = Math.min(W, Math.max(MIN_MM, r.w));
    const h = Math.min(H, Math.max(MIN_MM, r.h));
    return { x: Math.min(W - w, Math.max(0, r.x)), y: Math.min(H - h, Math.max(0, r.y)), w, h };
  }

  function mmPerPx() {
    const el = box.current!;
    return W / el.clientWidth;
  }

  function onDown(handle: Handle) {
    return (e: RPointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      drag.current = { handle, x: e.clientX, y: e.clientY, start: win };
    };
  }

  function onMove(e: RPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const k = mmPerPx();
    const dx = (e.clientX - d.x) * k;
    const dy = (e.clientY - d.y) * k;
    const s = d.start;
    let { x, y, w, h } = s;
    if (d.handle === 'move') {
      x += dx;
      y += dy;
    } else {
      if (d.handle.includes('w')) {
        x = Math.min(s.x + s.w - MIN_MM, Math.max(0, s.x + dx));
        w = s.x + s.w - x;
      }
      if (d.handle.includes('e')) w = Math.min(W - s.x, s.w + dx);
      if (d.handle.includes('n')) {
        y = Math.min(s.y + s.h - MIN_MM, Math.max(0, s.y + dy));
        h = s.y + s.h - y;
      }
      if (d.handle.includes('s')) h = Math.min(H - s.y, s.h + dy);
    }
    setWin(clamp({ x: round1(x), y: round1(y), w: round1(w), h: round1(h) }));
  }

  const onUp = () => (drag.current = null);

  const pct = (v: number, total: number) => `${(v / total) * 100}%`;
  const rectStyle = { left: pct(win.x, W), top: pct(win.y, H), width: pct(win.w, W), height: pct(win.h, H) };
  const handles: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

  const field = (key: keyof Rect, label: string) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        step={0.1}
        min={0}
        value={win[key]}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) setWin(clamp({ ...win, [key]: v }));
        }}
      />
    </label>
  );

  return (
    <dialog ref={dialog} className="window-editor" onClose={onClose} aria-labelledby="we-title">
      <h2 id="we-title">Ajustar foto · {design.name}</h2>
      <p className="hint" style={{ marginTop: 0 }}>
        Arrastrá el rectángulo o sus bordes hasta el lugar de la foto. El gris es la foto del cliente.
      </p>
      <div className="we-body">
        <div className="we-stage" ref={box} style={{ aspectRatio: `${W} / ${H}` }} onPointerMove={onMove} onPointerUp={onUp}>
          {error && <p className="login-error">{error}</p>}
          {!punch && <div className="we-photo" style={rectStyle} />}
          {url && <img src={url} alt="" draggable={false} />}
          {punch && <div className="we-photo" style={rectStyle} />}
          <div className="we-rect" style={rectStyle} onPointerDown={onDown('move')}>
            {handles.map((h) => (
              <span key={h} className={`we-handle we-${h}`} onPointerDown={onDown(h)} />
            ))}
          </div>
        </div>
        <div className="we-side">
          <div className="we-fields">
            {field('x', 'Izquierda (mm)')}
            {field('y', 'Arriba (mm)')}
            {field('w', 'Ancho (mm)')}
            {field('h', 'Alto (mm)')}
          </div>
          <label className="switch">
            <input type="checkbox" checked={punch} onChange={(e) => setPunch(e.target.checked)} />
            <span>
              <strong>Tapar lo que hay en ese lugar</strong>
              <br />
              <span className="hint">Prendelo si el diseño trae una foto de muestra o fondo ahí. Apagado, la foto va debajo del marco.</span>
            </span>
          </label>
          <div className="actions">
            <button className="btn btn-ghost" onClick={() => dialog.current?.close()}>
              Cancelar
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                onSave(win, punch);
                dialog.current?.close();
              }}
            >
              Guardar
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
