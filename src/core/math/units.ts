import type { UnitSystem } from '../storage/DocumentSchema';

const DOCUMENT_UNITS: Record<UnitSystem, number> = {
  mm: 1,
  cm: 10,
  m: 1000,
  inch: 25.4,
};

/** Millimeters per unit, for document units and input suffixes. */
export const MM_PER_UNIT: Record<string, number> = {
  ...DOCUMENT_UNITS,
  in: 25.4,
  '"': 25.4,
  "'": 304.8,
  "''": 25.4,
};
