import type { DrawingSettings } from '../../storage/DocumentSchema';

export interface DimensionNumberFormat {
  leadingZeros: boolean;
  trailingZeros: boolean;
  /** Fraction denominator for fractional display; null means decimal. */
  fractionDenominator: number | null;
}

/**
 * Number format for dimension and tolerance texts (Graphite Ch. 5/12,
 * Leading/Trailing 0's and Fractional Display). Missing settings in older
 * files default to true/decimal, which preserves the previous rendering
 * (toFixed always shows both zeros and decimals).
 */
export function dimensionNumberFormat(document: {
  drawingSettings?: DrawingSettings;
}): DimensionNumberFormat {
  return {
    leadingZeros: document.drawingSettings?.dimensionLeadingZeros ?? true,
    trailingZeros: document.drawingSettings?.dimensionTrailingZeros ?? true,
    fractionDenominator:
      document.drawingSettings?.dimensionFractionDenominator ?? null,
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

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * Formats a measurement as a fraction rounded to the nearest 1/denominator
 * (Graphite Ch. 12-21, Fractional Display), reduced by the greatest common
 * divisor: 1.5 at 16 -> "1 1/2", 0.75 -> "3/4", 2 -> "2". A value that rounds
 * to zero never keeps a stray minus sign.
 */
export function formatDimensionFraction(
  value: number,
  denominator: number,
): string {
  const scaled = Math.round(Math.abs(value) * denominator);
  const sign = value < 0 && scaled > 0 ? '-' : '';
  const whole = Math.floor(scaled / denominator);
  const remainder = scaled % denominator;
  if (remainder === 0) return `${sign}${whole}`;
  const divisor = gcd(remainder, denominator);
  const numerator = remainder / divisor;
  const reduced = denominator / divisor;
  return whole > 0
    ? `${sign}${whole} ${numerator}/${reduced}`
    : `${sign}${numerator}/${reduced}`;
}

/** Formats a measurement with the document's number format: fractional
 *  display when a denominator is set, decimal with the zero options otherwise. */
export function formatDimensionValue(
  value: number,
  precision: number,
  format: DimensionNumberFormat,
): string {
  return format.fractionDenominator !== null
    ? formatDimensionFraction(value, format.fractionDenominator)
    : formatDimensionNumber(value, precision, format);
}
