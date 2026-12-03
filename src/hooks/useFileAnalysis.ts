// Carga los archivos: primero lo necesario para la vista previa (rápido, con caché por archivo)
// y después, en segundo plano, el análisis de resolución y color para el control previo.
import { useCallback, useRef, useState } from 'react';
import type { PageInfo } from '../lib/pageinfo';
import type { ColorReport } from '../lib/pdf/color';
import { LoadedFile, filesToPdf } from '../lib/pdf/read';
import type { ImageUse } from '../lib/pdf/render';
import { getSource } from '../lib/pdf/sources';

export interface FileState {
  file: LoadedFile | null;
  thumbs: string[];
  images: ImageUse[][] | null;
  color: ColorReport | null;
  loading: boolean;
  /** Progreso de la lectura: archivos listos de un total. */
  progress: { done: number; total: number } | null;
  error: string | null;
}

const EMPTY: FileState = { file: null, thumbs: [], images: null, color: null, loading: false, progress: null, error: null };

/** Cuántos archivos se leen a la vez. */
const PARALLEL = 3;

export function useFileAnalysis() {
  const [state, setState] = useState<FileState>(EMPTY);
  // Cada carga tiene un número: si llega una más nueva, los resultados viejos se descartan.
  const current = useRef(0);

  const load = useCallback(async (files: File[]) => {
    if (!files.length) return;
    const token = ++current.current;
    const alive = () => token === current.current;
    // Mientras carga, se sigue mostrando lo anterior (no se vacía la vista previa).
    setState((s) => ({ ...s, loading: true, error: null, progress: { done: 0, total: files.length } }));
    try {
      const entries = files.map(getSource);
      // Vista previa: de a PARALLEL archivos, informando el progreso.
      const basics = new Array(entries.length);
      let done = 0;
      let next = 0;
      const worker = async () => {
        while (next < entries.length) {
          const i = next++;
          basics[i] = await entries[i].basic;
          done++;
          if (alive()) setState((s) => ({ ...s, progress: { done, total: entries.length } }));
        }
      };
      await Promise.all(Array.from({ length: Math.min(PARALLEL, entries.length) }, worker));
      if (!alive()) return;

      // Se juntan las páginas de todos los archivos en una sola lista.
      const pages: PageInfo[] = [];
      const thumbs: string[] = [];
      const rotatedPages: number[] = [];
      const fileStarts: number[] = [];
      for (const b of basics) {
        const offset = pages.length;
        fileStarts.push(offset);
        b.pages.forEach((p: PageInfo) => pages.push({ ...p, index: offset + p.index }));
        thumbs.push(...b.thumbs);
        rotatedPages.push(...b.rotatedPages.map((r: number) => offset + r));
      }
      let bytes: Promise<Uint8Array> | null = null;
      const file: LoadedFile = {
        name: files.length === 1 ? files[0].name : files.map((f) => f.name).join(' + '),
        pages,
        rotatedPages,
        fileStarts,
        getBytes: () => (bytes ??= filesToPdf(files).then((r) => r.bytes)),
      };
      setState((s) => ({ ...s, file, thumbs, images: null, color: null, loading: false, progress: null }));

      // Control previo (más lento): resolución y color.
      const deeps = await Promise.all(entries.map((e) => e.deep));
      if (!alive()) return;
      const images: ImageUse[][] = [];
      const color: ColorReport = { rgbImages: 0, cmykImages: 0, rgbVectors: false };
      deeps.forEach((d, i) => {
        const n = basics[i].pages.length;
        for (let k = 0; k < n; k++) images.push(d.images[k] ?? []);
        color.rgbImages += d.color.rgbImages;
        color.cmykImages += d.color.cmykImages;
        color.rgbVectors ||= d.color.rgbVectors;
      });
      setState((s) => ({ ...s, images, color }));
    } catch (e) {
      console.error(e);
      if (alive()) {
        const msg = e instanceof Error && e.message.startsWith('No se pudo') ? e.message : 'No se pudo leer el archivo. ¿Es un PDF o una imagen válida?';
        setState({ ...EMPTY, error: msg });
      }
    }
  }, []);

  const clear = useCallback(() => {
    current.current++;
    setState(EMPTY);
  }, []);

  return { ...state, load, clear };
}
