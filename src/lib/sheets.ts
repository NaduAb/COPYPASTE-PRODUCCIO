export type SheetId = 'A4' | 'A3' | 'ROLL610';

export interface SheetSpec {
  id: SheetId;
  label: string;
  w: number; // mm
  /** Alto en mm. null = rollo (largo variable). */
  h: number | null;
}

export const SHEETS: Record<SheetId, SheetSpec> = {
  A4: { id: 'A4', label: 'A4', w: 210, h: 297 },
  A3: { id: 'A3', label: 'A3', w: 297, h: 420 },
  ROLL610: { id: 'ROLL610', label: 'Rollo 61 cm', w: 610, h: null },
};

export const isRoll = (s: SheetSpec) => s.h === null;
