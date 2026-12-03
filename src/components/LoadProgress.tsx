// Barra de progreso de lectura de archivos.
interface Props {
  progress: { done: number; total: number } | null;
}

export function LoadProgress({ progress }: Props) {
  if (!progress) return null;
  const { done, total } = progress;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="load-progress" role="status">
      <span>
        Leyendo {total > 1 ? `${done} de ${total} archivos` : 'el archivo'}…
      </span>
      <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Lectura de archivos">
        <i style={{ width: `${Math.max(pct, 4)}%` }} />
      </div>
    </div>
  );
}
