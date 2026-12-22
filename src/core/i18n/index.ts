import en from './locales/en.json';
import de from './locales/de.json';
import it from './locales/it.json';

export const LOCALES = ['en', 'de', 'it'] as const;
export type Locale = (typeof LOCALES)[number];
type Dictionary = typeof en;

type NestedKeyOf<T> = {
  [K in keyof T & string]: T[K] extends Record<string, unknown>
    ? `${K}.${NestedKeyOf<T[K]>}`
    : K;
}[keyof T & string];

export type TranslationKey = NestedKeyOf<Dictionary>;

const dictionaries: Record<Locale, Dictionary> = { en, de, it };

let currentLocale: Locale = detectInitialLocale();

function detectInitialLocale(): Locale {
  if (typeof navigator === 'undefined') return 'en';
  const base = navigator.language.toLowerCase().split('-')[0];
  return LOCALES.find((locale) => locale === base) ?? 'en';
}

export function setLocale(locale: Locale): void {
  if (dictionaries[locale]) {
    currentLocale = locale;
  }
}

export function getLocale(): Locale {
  return currentLocale;
}

export function t(key: TranslationKey): string {
  const parts = key.split('.');
  let value: unknown = dictionaries[currentLocale];

  for (const part of parts) {
    if (value && typeof value === 'object' && part in value) {
      value = (value as Record<string, unknown>)[part];
    } else {
      return key;
    }
  }

  return typeof value === 'string' ? value : key;
}
