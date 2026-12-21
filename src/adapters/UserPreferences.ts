import type { Locale } from '../core/i18n';
import type { SnapFilter, SnapType } from '../core/assistant/SnapTypes';
import type { ThemeDefinition } from '../core/theme/ThemeDefinition';

// User-level preferences live in localStorage, strictly separate from
// .snap drawing files so project files stay portable and Git-friendly.
export type FontSizeSetting = 'compact' | 'standard' | 'large';

export interface UserPreferences {
  themeId?: string;
  customThemes?: ThemeDefinition[];
  language?: Locale;
  fontSize?: FontSizeSetting;
  gridEnabled?: boolean;
  snapEnabled?: boolean;
  gridSpacing?: number;
  percentPoint?: number;
  snapFilter?: SnapFilter;
  baseAngles?: string;
  additionalAngles?: string;
}

const STORAGE_KEY = 'snapcad.preferences';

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

// Must accept only definitions that resolveTheme() can merge without throwing,
// so corrupt localStorage can never crash theme resolution in the UI.
function isThemeDefinition(item: unknown): item is ThemeDefinition {
  if (!item || typeof item !== 'object') return false;
  const { id, name, tokens } = item as ThemeDefinition;
  if (typeof id !== 'string' || !id.trim()) return false;
  if (typeof name !== 'string' || !name.trim()) return false;
  if (tokens === undefined) return true;
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens))
    return false;
  return Object.values(tokens).every((value) => typeof value === 'string');
}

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

export function loadUserPreferences(): UserPreferences {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const {
      themeId,
      customThemes,
      language,
      fontSize,
      gridEnabled,
      snapEnabled,
      gridSpacing,
      percentPoint,
      snapFilter,
      baseAngles,
      additionalAngles,
    } = data as Record<string, unknown>;
    const parsedFilter = parseSnapFilter(snapFilter);
    return {
      ...(typeof themeId === 'string' ? { themeId } : {}),
      ...(Array.isArray(customThemes)
        ? { customThemes: customThemes.filter(isThemeDefinition) }
        : {}),
      ...(language === 'en' || language === 'de' ? { language } : {}),
      ...(fontSize === 'compact' ||
      fontSize === 'standard' ||
      fontSize === 'large'
        ? { fontSize }
        : {}),
      ...(typeof gridEnabled === 'boolean' ? { gridEnabled } : {}),
      ...(typeof snapEnabled === 'boolean' ? { snapEnabled } : {}),
      ...(typeof gridSpacing === 'number' &&
      Number.isFinite(gridSpacing) &&
      gridSpacing > 0
        ? { gridSpacing }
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
    };
  } catch {
    return {};
  }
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
