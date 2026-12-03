import { useRef, useState } from 'react';
import { LoadProgress } from './LoadProgress';

interface Props {
  multiple: boolean;
  acceptImages: boolean;
  fileName?: string;
  pageCount?: number;
  thumbs: string[];
  loading: boolean;
  progress: { done: number; total: number } | null;
  error: string | null;
  onFiles: (files: File[]) => void;
  onClear: () => void;
}

export function FileDrop({ multiple, acceptImages, fileName, pageCount, thumbs, loading, progress, error, onFiles, onClear }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const accept = acceptImages ? 'application/pdf,.pdf,image/*' : 'application/pdf,.pdf';
  const pick = (list: FileList | null) => {
    if (!list?.length) return;
    onFiles(multiple ? Array.from(list) : [list[0]]);
  };
  return (
    <section className="card" aria-labelledby="archivo-h">
      <h2 id="archivo-h">Archivo</h2>
      <LoadProgress progress={progress} />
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
          pick(e.dataTransfer.files);
        }}
      >
        <strong>{loading ? 'Leyendo archivo…' : multiple ? 'Arrastrá los archivos acá' : 'Arrastrá el PDF acá'}</strong>
        <span className="hint">
          o hacé clic para elegir{acceptImages ? ' (PDF, JPG o PNG)' : ' (PDF)'}
          {multiple ? '. Podés subir varios.' : ''}
        </span>
        <input ref={input} type="file" hidden accept={accept} multiple={multiple} onChange={(e) => (pick(e.target.files), (e.target.value = ''))} />
      </div>
      {error && (
        <p role="alert" className="check-detail" style={{ color: '#a00052', fontWeight: 800 }}>
          {error}
        </p>
      )}
      {fileName && (
        <>
          <div className="file-info">
            <div style={{ minWidth: 0 }}>
              <div className="file-name" title={fileName}>{fileName}</div>
              <div className="hint">
                {pageCount} página{pageCount === 1 ? '' : 's'}
              </div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={onClear}>
              Quitar
            </button>
          </div>
          {thumbs.length > 0 && (
            <div className="thumbs">
              {thumbs.slice(0, 30).map((t, i) => (
                <img key={i} src={t} alt={`Página ${i + 1}`} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
