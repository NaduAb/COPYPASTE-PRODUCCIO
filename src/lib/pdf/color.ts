// Detección básica de color RGB con pdf-lib (fase 1: solo avisa, no convierte).
// Mira el espacio de color de las imágenes y si el contenido usa operadores rg/RG.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream } from 'pdf-lib';

export interface ColorReport {
  rgbImages: number;
  cmykImages: number;
  rgbVectors: boolean;
}

function csKind(doc: PDFDocument, cs: unknown): 'rgb' | 'cmyk' | 'gray' | 'other' {
  const v = cs instanceof PDFRef ? doc.context.lookup(cs) : cs;
  if (v instanceof PDFName) {
    const n = v.asString();
    if (n === '/DeviceRGB' || n === '/CalRGB') return 'rgb';
    if (n === '/DeviceCMYK') return 'cmyk';
    if (n === '/DeviceGray' || n === '/CalGray') return 'gray';
    return 'other';
  }
  if (v instanceof PDFArray && v.size() > 0) {
    const head = v.get(0);
    const name = head instanceof PDFName ? head.asString() : '';
    if (name === '/ICCBased') {
      const stream = doc.context.lookup(v.get(1));
      const nComp = stream instanceof PDFStream ? stream.dict.lookup(PDFName.of('N')) : undefined;
      const N = nComp instanceof PDFNumber ? nComp.asNumber() : 0;
      return N === 3 ? 'rgb' : N === 4 ? 'cmyk' : N === 1 ? 'gray' : 'other';
    }
    if (name === '/Indexed') return csKind(doc, v.get(1));
    if (name === '/CalRGB') return 'rgb';
  }
  return 'other';
}

function streamText(stream: unknown): string {
  try {
    if (stream instanceof PDFRawStream) {
      const bytes = decodePDFRawStream(stream).decode();
      let s = '';
      // Solo nos interesan los operadores: alcanza con leer como latin1.
      for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return s;
    }
  } catch {
    // Filtro no soportado: se ignora.
  }
  return '';
}

const RGB_OP = /(^|\s)[-\d.]+\s+[-\d.]+\s+[-\d.]+\s+(rg|RG)(\s|$)/m;

export async function analyzeColor(bytes: Uint8Array): Promise<ColorReport> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const report: ColorReport = { rgbImages: 0, cmykImages: 0, rgbVectors: false };
  const seen = new Set<unknown>();

  const visitResources = (res: unknown, depth: number) => {
    const dict = res instanceof PDFRef ? doc.context.lookup(res) : res;
    if (!(dict instanceof PDFDict) || depth > 6) return;
    const xobjs = dict.lookup(PDFName.of('XObject'));
    if (!(xobjs instanceof PDFDict)) return;
    for (const [, ref] of xobjs.entries()) {
      if (seen.has(ref)) continue;
      seen.add(ref);
      const obj = doc.context.lookup(ref);
      if (!(obj instanceof PDFStream)) continue;
      const subtype = obj.dict.lookup(PDFName.of('Subtype'));
      if (subtype === PDFName.of('Image')) {
        const kind = csKind(doc, obj.dict.get(PDFName.of('ColorSpace')));
        if (kind === 'rgb') report.rgbImages++;
        else if (kind === 'cmyk') report.cmykImages++;
      } else if (subtype === PDFName.of('Form')) {
        if (RGB_OP.test(streamText(obj))) report.rgbVectors = true;
        visitResources(obj.dict.get(PDFName.of('Resources')), depth + 1);
      }
    }
  };

  for (const page of doc.getPages()) {
    visitResources(page.node.Resources(), 0);
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
    if (streams.some((s) => RGB_OP.test(streamText(s)))) report.rgbVectors = true;
  }
  return report;
}
