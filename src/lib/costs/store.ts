// Configuración de costos: se guarda en este navegador y se sincroniza con la nube (tabla "ajustes").
import { useEffect, useState } from 'react';
import { enqueue } from '../cloud/outbox';
import { CostConfig, EMPTY_CONFIG } from './model';

const KEY = 'cp-costos';
const listeners = new Set<() => void>();

export function getCosts(): CostConfig {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && typeof v === 'object' ? { ...EMPTY_CONFIG, ...v } : EMPTY_CONFIG;
  } catch {
    return EMPTY_CONFIG;
  }
}

/** Guarda un cambio hecho acá y lo anota para subirlo. */
export function saveCosts(cfg: CostConfig) {
  setCostsLocal({ ...cfg, updatedAt: Date.now() });
  enqueue({ t: 'costs', id: 'costos' });
}

/** Reemplaza la copia local sin subirla (lo usa la sincronización con lo que vino de la nube). */
export function setCostsLocal(cfg: CostConfig) {
  localStorage.setItem(KEY, JSON.stringify(cfg));
  listeners.forEach((l) => l());
}

/** La configuración de costos, actualizada cuando cambia (acá o desde la nube). */
export function useCosts(): [CostConfig, (cfg: CostConfig) => void] {
  const [cfg, setCfg] = useState(getCosts);
  useEffect(() => {
    const fn = () => setCfg(getCosts());
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, []);
  return [cfg, saveCosts];
}
