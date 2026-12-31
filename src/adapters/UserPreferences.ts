import { LOCALES, type Locale } from '../core/i18n';
import type { SnapFilter, SnapType } from '../core/assistant/SnapTypes';
import type { LayerStyleData } from '../core/storage/DocumentSchema';
import { LINE_STYLES } from '../core/storage/DocumentSchema';

// Application preferences and defaults for new drawings live in localStorage.
// Current drawing settings are stored separately in .scatto files.
/** The browser language when ScattoCAD has a dictionary for it, otherwise English. */
export function browserLocale(): Locale {
  if (typeof navigator === 'undefined') return 'en';
  const base = navigator.language.toLowerCase().split('-')[0];
  return LOCALES.find((locale) => locale === base) ?? 'en';
}

export type FontSizeSetting = 'compact' | 'standard' | 'large';

// Graphite-compatible AutoSave defaults (Graphite v13SE guide, 15-4):
// off by default, 15 minutes interval, allowed range 1 to 60 minutes.
export const AUTOSAVE_DEFAULT_INTERVAL_MINUTES = 15;
export const AUTOSAVE_MIN_INTERVAL_MINUTES = 1;
export const AUTOSAVE_MAX_INTERVAL_MINUTES = 60;

export interface UserPreferences {
  themeId?: string;
  language?: Locale;
  fontSize?: FontSizeSetting;
  layerSidebarWidth?: number;
  defaultLayerStyle?: LayerStyleData;
  gridEnabled?: boolean;
  snapEnabled?: boolean;
  showOrigin?: boolean;
  showPoints?: boolean;
  mouseScrollInvert?: boolean;
  gridSpacing?: number;
  gridColor?: string;
  gridSubdivisions?: number;
  nudgeDistance?: number;
  percentPoint?: number;
  snapFilter?: SnapFilter;
  baseAngles?: string;
  additionalAngles?: string;
  autoSaveEnabled?: boolean;
  autoSaveIntervalMinutes?: number;
}

const STORAGE_KEY = 'scattocad.preferences';

const SNAP_TYPES: readonly SnapType[] = [
  'intersection',
  'endpoint',
  'vertex',
  'midpoint',
  'center',
  'quadrant',
  'perpendicular',
  'tangent',
  'align',
  'on',
  'percent',
  'origin',
  'grid',
];

function parseSnapFilter(value: unknown): SnapFilter | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return undefined;
  const filter: SnapFilter = {};
  for (const [key, enabled] of Object.entries(
    value as Record<string, unknown>,
  )) {
    if (
      (SNAP_TYPES as readonly string[]).includes(key) &&
      typeof enabled === 'boolean'
    ) {
      filter[key as SnapType] = enabled;
    }
  }
  return filter;
}

function parseLayerStyle(value: unknown): LayerStyleData | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { color, lineWidth, lineStyle } = value as Record<string, unknown>;
  if (
    typeof color !== 'string' ||
    !/^#[0-9a-f]{6}$/i.test(color) ||
    typeof lineWidth !== 'number' ||
    !Number.isFinite(lineWidth) ||
    lineWidth <= 0 ||
    !(LINE_STYLES as readonly string[]).includes(String(lineStyle))
  )
    return;
  return {
    color,
    lineWidth,
    lineStyle: lineStyle as LayerStyleData['lineStyle'],
  };
}

export function loadUserPreferences(): UserPreferences {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const {
      themeId,
      language,
      fontSize,
      layerSidebarWidth,
      defaultLayerStyle,
      gridEnabled,
      snapEnabled,
      showOrigin,
      showPoints,
      mouseScrollInvert,
      gridSpacing,
      gridColor,
      gridSubdivisions,
      nudgeDistance,
      percentPoint,
      snapFilter,
      baseAngles,
      additionalAngles,
      autoSaveEnabled,
      autoSaveIntervalMinutes,
    } = data as Record<string, unknown>;
    const parsedFilter = parseSnapFilter(snapFilter);
    const parsedLayerStyle = parseLayerStyle(defaultLayerStyle);
    return {
      ...(typeof themeId === 'string' ? { themeId } : {}),
      ...(LOCALES.includes(language as Locale)
        ? { language: language as Locale }
        : {}),
      ...(fontSize === 'compact' ||
      fontSize === 'standard' ||
      fontSize === 'large'
        ? { fontSize }
        : {}),
      ...(typeof layerSidebarWidth === 'number' &&
      Number.isFinite(layerSidebarWidth) &&
      layerSidebarWidth >= 200 &&
      layerSidebarWidth <= 600
        ? { layerSidebarWidth }
        : {}),
      ...(parsedLayerStyle ? { defaultLayerStyle: parsedLayerStyle } : {}),
      ...(typeof gridEnabled === 'boolean' ? { gridEnabled } : {}),
      ...(typeof snapEnabled === 'boolean' ? { snapEnabled } : {}),
      ...(typeof showOrigin === 'boolean' ? { showOrigin } : {}),
      ...(typeof showPoints === 'boolean' ? { showPoints } : {}),
      ...(typeof mouseScrollInvert === 'boolean' ? { mouseScrollInvert } : {}),
      ...(typeof gridSpacing === 'number' &&
      Number.isFinite(gridSpacing) &&
      gridSpacing > 0
        ? { gridSpacing }
        : {}),
      ...(typeof gridColor === 'string' && /^#[0-9a-f]{6}$/i.test(gridColor)
        ? { gridColor }
        : {}),
      ...(typeof gridSubdivisions === 'number' &&
      Number.isInteger(gridSubdivisions) &&
      gridSubdivisions >= 1
        ? { gridSubdivisions }
        : {}),
      ...(typeof nudgeDistance === 'number' &&
      Number.isFinite(nudgeDistance) &&
      nudgeDistance > 0
        ? { nudgeDistance }
        : {}),
      ...(typeof percentPoint === 'number' &&
      Number.isFinite(percentPoint) &&
      percentPoint >= 1 &&
      percentPoint <= 99
        ? { percentPoint }
        : {}),
      ...(parsedFilter ? { snapFilter: parsedFilter } : {}),
      ...(typeof baseAngles === 'string' ? { baseAngles } : {}),
      ...(typeof additionalAngles === 'string' ? { additionalAngles } : {}),
      ...(typeof autoSaveEnabled === 'boolean' ? { autoSaveEnabled } : {}),
      ...(typeof autoSaveIntervalMinutes === 'number' &&
      Number.isInteger(autoSaveIntervalMinutes) &&
      autoSaveIntervalMinutes >= AUTOSAVE_MIN_INTERVAL_MINUTES &&
      autoSaveIntervalMinutes <= AUTOSAVE_MAX_INTERVAL_MINUTES
        ? { autoSaveIntervalMinutes }
        : {}),
    };
  } catch {
    return {};
  }
}

interface AutoSaveSettings {
  enabled: boolean;
  intervalMinutes: number;
}

/** AutoSave settings with Graphite-compatible defaults applied. */
export function autoSaveSettings(
  preferences: UserPreferences,
): AutoSaveSettings {
  return {
    enabled: preferences.autoSaveEnabled ?? false,
    intervalMinutes:
      preferences.autoSaveIntervalMinutes ?? AUTOSAVE_DEFAULT_INTERVAL_MINUTES,
  };
}

/** Clamps a raw interval input into the allowed 1..60 minute range. */
export function clampAutoSaveInterval(value: number): number {
  if (!Number.isFinite(value)) return AUTOSAVE_DEFAULT_INTERVAL_MINUTES;
  return Math.min(
    AUTOSAVE_MAX_INTERVAL_MINUTES,
    Math.max(AUTOSAVE_MIN_INTERVAL_MINUTES, Math.round(value)),
  );
}

export function saveUserPreferences(preferences: UserPreferences): boolean {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(preferences));
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') {
      console.warn(
        'UserPreferences: localStorage quota exceeded, preferences not saved',
      );
    }
    return false;
  }
}
