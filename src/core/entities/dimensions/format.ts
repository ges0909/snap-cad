import type { DrawingSettings } from '../../storage/DocumentSchema';

export interface DimensionNumberFormat {
  leadingZeros: boolean;
  trailingZeros: boolean;
}

/**
 * Number format for dimension and tolerance texts (Graphite Ch. 5/12,
 * Leading/Trailing 0's). Missing settings in older files default to true,
 * which preserves the previous rendering (toFixed always shows both).
 */
export function dimensionNumberFormat(document: {
  drawingSettings?: DrawingSettings;
}): DimensionNumberFormat {
  return {
    leadingZeros: document.drawingSettings?.dimensionLeadingZeros ?? true,
    trailingZeros: document.drawingSettings?.dimensionTrailingZeros ?? true,
  };
}

/**
 * Formats a measurement with the given precision and zero options:
 * trailing zeros off strips padding zeros after the decimal point
 * ("3.000" -> "3", "3.500" -> "3.5"), leading zeros off drops the zero
 * before the decimal point for values below 1 ("0.5" -> ".5", "-0.5" ->
 * "-.5"). A value that rounds to zero never keeps a stray minus sign.
 */
export function formatDimensionNumber(
  value: number,
  precision: number,
  format: DimensionNumberFormat,
): string {
  let text = value.toFixed(precision);
  if (!format.trailingZeros && text.includes('.')) {
    text = text.replace(/0+$/, '').replace(/\.$/, '');
  }
  if (!format.leadingZeros) {
    text = text.replace(/^(-?)0\./, '$1.');
  }
  if (text === '-0') text = '0';
  return text;
}
