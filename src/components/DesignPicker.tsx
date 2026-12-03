// Elegir un diseño de la biblioteca para el producto.
import { useEffect, useState } from 'react';
import { Design, listDesigns } from '../lib/designs/store';
import { useCloudVersion } from '../lib/cloud/useCloud';

interface Props {
  productId: string;
  selectedId: string;
  onSelect: (d: Design | null) => void;
  onManage: () => void;
}

export function DesignPicker({ productId, selectedId, onSelect, onManage }: Props) {
  const [items, setItems] = useState<Design[] | null>(null);
  const cloud = useCloudVersion();
  useEffect(() => {
    listDesigns(productId).then(setItems, () => setItems([]));
  }, [productId, cloud]);

  return (
    <section className="card" aria-labelledby="diseno-h">
      <h2 id="diseno-h">
        Diseño
        <button className="btn btn-ghost btn-sm" onClick={onManage}>
          Administrar
        </button>
      </h2>
      {items === null ? (
        <p className="hint">Cargando diseños…</p>
      ) : (
        <div className="design-picker" role="radiogroup" aria-label="Diseño">
          <button className="design-option" role="radio" aria-checked={!selectedId} onClick={() => onSelect(null)}>
            <span className="design-blank" aria-hidden="true" />
            <span>Marco blanco</span>
          </button>
          {items.map((d) => (
            <button key={d.id} className="design-option" role="radio" aria-checked={selectedId === d.id} onClick={() => onSelect(d)} title={d.name}>
              <img src={d.thumb} alt="" />
              <span>{d.name}</span>
            </button>
          ))}
          {items.length === 0 && (
            <p className="hint" style={{ margin: 0, alignSelf: 'center' }}>
              No hay diseños cargados. Importalos desde "Administrar".
            </p>
          )}
        </div>
      )}
      {selectedId && items && !items.some((d) => d.id === selectedId) && (
        <p className="hint" role="status">El diseño elegido ya no está en la biblioteca.</p>
      )}
    </section>
  );
}
