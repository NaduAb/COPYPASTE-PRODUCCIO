import { describe, expect, it } from 'vitest';
import { mergeQueue } from '../cloud/queueMerge';
import type { QueueEntry } from '../templates';

const job = (id: string, extra: Partial<QueueEntry> = {}): QueueEntry => ({
  id,
  productId: 'tarjetas',
  productName: 'Tarjetas personales',
  fileName: `${id}.pdf`,
  summary: '90 × 50',
  pdfName: `${id}.pdf`,
  createdAt: `2026-12-1${id.length}T10:00:00.000Z`,
  done: false,
  ...extra,
});
const NOW = Date.parse('2026-12-20T12:00:00.000Z');
const ids = (q: QueueEntry[]) => q.map((x) => x.id).sort();

describe('cola compartida: juntar la de acá con la de la nube', () => {
  it('trae los trabajos que mandaron desde otra compu', () => {
    const r = mergeQueue([job('a'), job('b')], [job('a')], new Set(), NOW);
    expect(ids(r.next)).toEqual(['a', 'b']);
    expect(r.removed).toEqual([]);
  });

  it('un trabajo nuevo de acá que todavía no se subió no se pierde', () => {
    const r = mergeQueue([job('a')], [job('a'), job('nuevo')], new Set(['nuevo']), NOW);
    expect(ids(r.next)).toEqual(['a', 'nuevo']);
    expect(r.removed).toEqual([]);
  });

  it('si lo quitaron desde otra compu, se quita acá y se borran sus archivos', () => {
    const r = mergeQueue([job('a')], [job('a'), job('viejo')], new Set(), NOW);
    expect(ids(r.next)).toEqual(['a']);
    expect(r.removed).toEqual(['viejo']);
  });

  it('marcado como impreso en otra compu: se ve impreso acá', () => {
    const r = mergeQueue([job('a', { done: true, doneAt: '2026-12-20T11:00:00.000Z' })], [job('a')], new Set(), NOW);
    expect(r.next[0].done).toBe(true);
  });

  it('un cambio de acá sin subir (ej.: lo marqué impreso sin internet) gana sobre la nube', () => {
    const local = job('a', { done: true, doneAt: '2026-12-20T11:00:00.000Z' });
    const r = mergeQueue([job('a')], [local], new Set(['a']), NOW);
    expect(r.next[0].done).toBe(true);
  });

  it('si lo quité acá y el borrado no se subió todavía, no vuelve a aparecer', () => {
    const r = mergeQueue([job('a'), job('borrado')], [job('a')], new Set(['borrado']), NOW);
    expect(ids(r.next)).toEqual(['a']);
    expect(r.removed).toEqual([]);
  });

  it('los impresos de hace más de 7 días se borran solos; los pendientes nunca', () => {
    const viejo = job('viejo', { done: true, doneAt: '2026-12-10T12:00:00.000Z' });
    const reciente = job('rec', { done: true, doneAt: '2026-12-18T12:00:00.000Z' });
    const pendienteViejo = job('pend', { createdAt: '2026-11-01T10:00:00.000Z' });
    const r = mergeQueue([viejo, reciente, pendienteViejo], [], new Set(), NOW);
    expect(r.expired).toEqual(['viejo']);
    expect(ids(r.next)).toEqual(['pend', 'rec']);
  });

  it('queda ordenada del más viejo al más nuevo', () => {
    const r = mergeQueue([job('ccc'), job('a')], [job('bb')], new Set(['bb']), NOW);
    expect(r.next.map((q) => q.id)).toEqual(['a', 'bb', 'ccc']);
  });
});
