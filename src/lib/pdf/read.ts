// Lectura de archivos con pdf-lib: junta PDFs e imágenes en un solo PDF
// y lee el tamaño de cada página (CropBox/MediaBox y TrimBox).
import { PDFDocument } from 'pdf-lib';
import type { PageInfo } from '../pageinfo';
import { ptToMm } from '../units';

/** Resolución supuesta para las imágenes sueltas (JPG/PNG) al convertirlas en página. */
export const IMAGE_ASSUMED_PPI = 300;

export interface LoadedFile {
  name: string;
  /** El PDF combinado (fotos + PDFs). Se arma recién cuando se pide (al exportar). */
  getBytes: () => Promise<Uint8Array>;
  pages: PageInfo[];
  /** Páginas con /Rotate interno (todavía no se respeta al imponer). */
  rotatedPages: number[];
  /** Primera página de cada archivo subido, en el PDF combinado. */
  fileStarts: number[];
}

export const isPdf = (f: File) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');

/** Convierte cualquier imagen que el navegador sepa leer a JPEG (para webp, gif, etc.). */
async function toJpeg(file: File): Promise<Uint8Array> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0);
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo convertir la imagen'))), 'image/jpeg', 0.95));
  return new Uint8Array(await blob.arrayBuffer());
}

/** Junta uno o varios archivos (PDF o imágenes) en un único PDF. */
export async function filesToPdf(files: File[]): Promise<{ name: string; bytes: Uint8Array; fileStarts: number[] }> {
  if (files.length === 1 && isPdf(files[0])) {
    return { name: files[0].name, bytes: new Uint8Array(await files[0].arrayBuffer()), fileStarts: [0] };
  }
  const fileStarts: number[] = [];
  const out = await PDFDocument.create();
  const k = 72 / IMAGE_ASSUMED_PPI; // puntos por píxel
  for (const file of files) {
    fileStarts.push(out.getPageCount());
    const data = new Uint8Array(await file.arrayBuffer());
    if (isPdf(file)) {
      const src = await PDFDocument.load(data, { ignoreEncryption: true });
      const copied = await out.copyPages(src, src.getPageIndices());
      copied.forEach((p) => out.addPage(p));
      continue;
    }
    const type = file.type.toLowerCase();
    const img =
      type === 'image/png'
        ? await out.embedPng(data)
        : type === 'image/jpeg' || type === 'image/jpg'
          ? await out.embedJpg(data)
          : await out.embedJpg(await toJpeg(file));
    const page = out.addPage([img.width * k, img.height * k]);
    page.drawImage(img, { x: 0, y: 0, width: img.width * k, height: img.height * k });
  }
  const name = files.length === 1 ? files[0].name : files.map((f) => f.name).join(' + ');
  return { name, bytes: await out.save(), fileStarts };
}

export async function readPages(bytes: Uint8Array): Promise<{ pages: PageInfo[]; rotatedPages: number[] }> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const rotatedPages: number[] = [];
  const pages = doc.getPages().map((p, index) => {
    const crop = p.getCropBox();
    const trim = p.getTrimBox();
    if (p.getRotation().angle % 360 !== 0) rotatedPages.push(index);
    const info: PageInfo = {
      index,
      w: ptToMm(crop.width),
      h: ptToMm(crop.height),
      boxPt: { left: crop.x, bottom: crop.y, right: crop.x + crop.width, top: crop.y + crop.height },
    };
    const differs =
      Math.abs(trim.x - crop.x) > 0.5 ||
      Math.abs(trim.y - crop.y) > 0.5 ||
      Math.abs(trim.width - crop.width) > 0.5 ||
      Math.abs(trim.height - crop.height) > 0.5;
    if (differs) {
      info.trimBox = {
        x: ptToMm(trim.x - crop.x),
        y: ptToMm(crop.y + crop.height - (trim.y + trim.height)),
        w: ptToMm(trim.width),
        h: ptToMm(trim.height),
      };
    }
    return info;
  });
  return { pages, rotatedPages };
}

