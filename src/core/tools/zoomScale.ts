export type ZoomScaleLocale = 'de' | 'en';

/** Parses a positive percentage with the locale's decimal and thousands separators. */
export function parseZoomPercentage(
  value: string,
  locale: ZoomScaleLocale,
): number | null {
  const raw = value.trim().replace(/\s+/g, '').replace(/%$/, '');
  if (!raw) return null;

  let normalized = raw;
  if (locale === 'de') {
    normalized = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(raw)
      ? raw.replace(/\./g, '').replace(',', '.')
      : raw.replace(',', '.');
  } else {
    normalized = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw)
      ? raw.replace(/,/g, '')
      : raw.replace(',', '.');
  }

  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const percent = Number(normalized);
  return Number.isFinite(percent) && percent > 0 ? percent : null;
}
