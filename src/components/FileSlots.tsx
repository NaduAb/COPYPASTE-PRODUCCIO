// Zona de archivos con lugares fijos (ej.: Frente y Dorso), cada uno acepta PDF o imagen.
import { useRef, useState } from 'react';
import type { FileSlot } from '../products/types';
import { TextMaker } from './TextMaker';
import { LoadProgress } from './LoadProgress';

export interface SlotView {
  /** Posición del lugar en la lista del producto (aunque otros estén ocultos). */
  index: number;
  slot: FileSlot;
  /** Nombre del archivo cargado en este lugar. */
  fileName?: string;
  /** Miniatura de la página que se usa para este lugar. */
  thumb?: string;
  /** Texto cuando el lugar está vacío pero igual tiene contenido (ej.: 2.ª página del frente). */
  fallback?: string;
}

interface Props {
  slots: SlotView[];
  loading: boolean;
  progress: { done: number; total: number } | null;
  error: string | null;
  onFiles: (slot: number, files: File[]) => void;
  onClear: (slot: number) => void;
}

function Slot({ index, view, loading, onFiles, onClear }: { index: number; view: SlotView; loading: boolean; onFiles: Props['onFiles']; onClear: Props['onClear'] }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const pick = (list: FileList | null) => list?.length && onFiles(index, Array.from(list));
  const id = `slot-${index}`;
  return (
    <div className="slot">
      <div className="slot-head">
        <span className="label" id={id} style={{ margin: 0 }}>{view.slot.label}</span>
        {view.fileName && (
          <button className="btn btn-ghost btn-sm" onClick={() => onClear(index)} aria-label={`Quitar ${view.slot.label}`}>
            Quitar
          </button>
        )}
      </div>
      <div
        className={`dropzone slot-zone${over ? ' over' : ''}${view.thumb ? ' filled' : ''}`}
        role="button"
        tabIndex={0}
        aria-labelledby={id}
        aria-describedby={`${id}-h`}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.current?.click())}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          pick(e.dataTransfer.files);
        }}
      >
        {view.thumb ? (
          <img src={view.thumb} alt={`${view.slot.label} cargado`} className="slot-thumb" />
        ) : (
          <strong>{loading ? 'Leyendo…' : `Arrastrá el ${view.slot.label.toLowerCase()}`}</strong>
        )}
        <span className="hint" id={`${id}-h`}>
          {view.fileName ?? view.fallback ?? view.slot.hint}
        </span>
        <input ref={input} type="file" hidden accept="application/pdf,.pdf,image/*" multiple={index === 0 || !!view.slot.multiple} onChange={(e) => (pick(e.target.files), (e.target.value = ''))} />
      </div>
      {view.slot.textMaker && (
        <details className="text-maker-wrap">
          <summary>Escribir un texto</summary>
          <TextMaker onCreate={(file) => onFiles(index, [file])} />
        </details>
      )}
    </div>
  );
}

export function FileSlots({ slots, loading, progress, error, onFiles, onClear }: Props) {
  return (
    <section className="card" aria-labelledby="archivo-h" aria-busy={loading}>
      <h2 id="archivo-h">Archivo</h2>
      <LoadProgress progress={progress} />
      <div className="slots">
        {slots.map((v) => (
          <Slot key={v.slot.label} index={v.index} view={v} loading={loading} onFiles={onFiles} onClear={onClear} />
        ))}
      </div>
      {error && (
        <p role="alert" className="check-detail" style={{ color: '#a00052', fontWeight: 800 }}>
          {error}
        </p>
      )}
    </section>
  );
}
