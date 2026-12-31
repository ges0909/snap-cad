import type { UnitSystem } from '../storage/DocumentSchema';

const DOCUMENT_UNITS: Record<UnitSystem, number> = {
  mm: 1,
  cm: 10,
  m: 1000,
  inch: 25.4,
};

/** Millimeters per unit, for document units and input suffixes. */
export const MM_PER_UNIT = {
  ...DOCUMENT_UNITS,
  in: 25.4,
  '"': 25.4,
  "'": 304.8,
  "''": 25.4,
} as const;

/** Safe access to MM_PER_UNIT for dynamic string keys (e.g. parsed unit suffixes). */
export function mmPerUnit(unit: string): number {
  const value: number | undefined = (MM_PER_UNIT as Record<string, number>)[
    unit
  ];
  if (value === undefined) throw new Error(`Unknown unit: ${unit}`);
  return value;
}
