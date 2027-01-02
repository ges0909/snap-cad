// Strictly typed theme definition shared by UI (CSS variables) and canvas renderers.
// Theme definitions may omit any token; omitted tokens fall back to the dark preset.

interface ThemeTokens {
  // UI chrome
  bgPrimary: string;
  bgSecondary: string;
  bgElevated: string;
  surface: string;
  surfaceHover: string;
  surfaceActive: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
  accentContrast: string;
  accentText: string;
  inputBg: string;
  overlayBg: string;
  shadow: string;
  warning: string;
  danger: string;
  success: string;
  backdrop: string;
  // Canvas
  canvasBackground: string;
  gridMinor: string;
  crosshair: string;
  snap: string;
  snapIntersection: string;
  guide: string;
  contextGuide: string;
  tangentGuide: string;
  selection: string;
  preview: string;
  gripActive: string;
  defaultLayer: string;
  dimensionText: string;
  dimensionTextBg: string;
}

type ThemeTokenInput = Partial<ThemeTokens>;

export interface ThemeDefinition {
  id: string;
  name: string;
  tokens?: ThemeTokenInput;
}

export interface ResolvedTheme {
  id: string;
  name: string;
  tokens: ThemeTokens;
}

const darkTokens: ThemeTokens = {
  bgPrimary: '#0b0e13',
  bgSecondary: '#11151c',
  bgElevated: '#171d25',
  surface: '#191f28',
  surfaceHover: '#27313b',
  surfaceActive: '#19322f',
  border: '#202630',
  borderStrong: '#35404d',
  textPrimary: '#e6eaf0',
  textMuted: '#7f8a9a',
  accent: '#7de3c0',
  accentContrast: '#081014',
  accentText: '#a4f3d9',
  inputBg: '#0c1114',
  overlayBg: 'rgba(17, 23, 28, .96)',
  shadow: 'rgba(0, 0, 0, .5)',
  warning: '#f0ad4e',
  danger: '#e5484d',
  success: '#3fa34d',
  backdrop: 'rgba(5, 7, 10, .6)',
  canvasBackground: '#10141a',
  gridMinor: '#46586a',
  crosshair: '#7de3c0',
  snap: '#7de3c0',
  snapIntersection: '#ffd37a',
  guide: '#66d9bd',
  contextGuide: '#ffbd66',
  tangentGuide: '#d38aff',
  selection: '#0EA5E9',
  preview: '#7de3c0',
  gripActive: '#ffd37a',
  defaultLayer: '#e2e8f0',
  dimensionText: '#a4f3d9',
  dimensionTextBg: '#10141a',
};

const lightTokens: ThemeTokens = {
  bgPrimary: '#f2f4f7',
  bgSecondary: '#e6eaf0',
  bgElevated: '#ffffff',
  surface: '#eef1f5',
  surfaceHover: '#e2e8f0',
  surfaceActive: '#d7e9e2',
  border: '#d3dae2',
  borderStrong: '#b9c2cd',
  textPrimary: '#1c2733',
  textMuted: '#5a6878',
  accent: '#0e7a5f',
  accentContrast: '#ffffff',
  accentText: '#0b5c48',
  inputBg: '#ffffff',
  overlayBg: 'rgba(255, 255, 255, .96)',
  shadow: 'rgba(15, 23, 42, .18)',
  warning: '#b45309',
  danger: '#b91c1c',
  success: '#15803d',
  backdrop: 'rgba(15, 23, 42, .35)',
  canvasBackground: '#f2f4f7',
  gridMinor: '#cbd3dd',
  crosshair: '#0e7a5f',
  snap: '#0e7a5f',
  snapIntersection: '#b45309',
  guide: '#0e7a5f',
  contextGuide: '#b45309',
  tangentGuide: '#7e3af2',
  selection: '#0284c7',
  preview: '#0e7a5f',
  gripActive: '#b45309',
  defaultLayer: '#263241',
  dimensionText: '#263f5b',
  dimensionTextBg: '#f2f4f7',
};

const monokaiTokens: ThemeTokens = {
  bgPrimary: '#272822',
  bgSecondary: '#1e1f1a',
  bgElevated: '#30312a',
  surface: '#3e3d32',
  surfaceHover: '#49483e',
  surfaceActive: '#414339',
  border: '#3e3d32',
  borderStrong: '#75715e',
  textPrimary: '#f8f8f2',
  textMuted: '#90908a',
  accent: '#a6e22e',
  accentContrast: '#272822',
  accentText: '#e6db74',
  inputBg: '#1e1f1a',
  overlayBg: 'rgba(30, 31, 26, .96)',
  shadow: 'rgba(0, 0, 0, .5)',
  warning: '#e6db74',
  danger: '#f92672',
  success: '#a6e22e',
  backdrop: 'rgba(0, 0, 0, .5)',
  canvasBackground: '#272822',
  gridMinor: '#3e3d32',
  crosshair: '#66d9ef',
  snap: '#66d9ef',
  snapIntersection: '#fd971f',
  guide: '#a6e22e',
  contextGuide: '#fd971f',
  tangentGuide: '#ae81ff',
  selection: '#f92672',
  preview: '#a6e22e',
  gripActive: '#fd971f',
  defaultLayer: '#f8f8f2',
  dimensionText: '#e6db74',
  dimensionTextBg: '#272822',
};

const nordTokens: ThemeTokens = {
  bgPrimary: '#2e3440',
  bgSecondary: '#272c35',
  bgElevated: '#3b4252',
  surface: '#3b4252',
  surfaceHover: '#434c5e',
  surfaceActive: '#434c5e',
  border: '#3b4252',
  borderStrong: '#4c566a',
  textPrimary: '#eceff4',
  textMuted: 'rgba(216, 222, 233, .65)',
  accent: '#88c0d0',
  accentContrast: '#2e3440',
  accentText: '#8fbcbb',
  inputBg: '#272c35',
  overlayBg: 'rgba(39, 44, 53, .96)',
  shadow: 'rgba(0, 0, 0, .4)',
  warning: '#ebcb8b',
  danger: '#bf616a',
  success: '#a3be8c',
  backdrop: 'rgba(0, 0, 0, .45)',
  canvasBackground: '#2e3440',
  gridMinor: '#3b4252',
  crosshair: '#88c0d0',
  snap: '#88c0d0',
  snapIntersection: '#ebcb8b',
  guide: '#a3be8c',
  contextGuide: '#d08770',
  tangentGuide: '#b48ead',
  selection: '#81a1c1',
  preview: '#a3be8c',
  gripActive: '#ebcb8b',
  defaultLayer: '#eceff4',
  dimensionText: '#ebcb8b',
  dimensionTextBg: '#2e3440',
};

const atomicLightTokens: ThemeTokens = {
  bgPrimary: '#f4ede5',
  bgSecondary: '#efe4d8',
  bgElevated: '#f4ede5',
  surface: '#efe4d8',
  surfaceHover: 'rgba(63, 59, 55, .06)',
  surfaceActive: 'rgba(0, 84, 150, .12)',
  border: 'rgba(110, 100, 89, .25)',
  borderStrong: 'rgba(110, 100, 89, .5)',
  textPrimary: '#3f3b37',
  textMuted: '#6e6459',
  accent: '#005496',
  accentContrast: '#f4ede5',
  accentText: '#005d57',
  inputBg: '#f4ede5',
  overlayBg: 'rgba(244, 237, 229, .96)',
  shadow: 'rgba(63, 59, 55, .18)',
  warning: '#744900',
  danger: '#b3261e',
  success: '#3d5b00',
  backdrop: 'rgba(63, 59, 55, .3)',
  canvasBackground: '#f4ede5',
  gridMinor: 'rgba(110, 100, 89, .22)',
  crosshair: '#005d57',
  snap: '#005d57',
  snapIntersection: '#744900',
  guide: '#3d5b00',
  contextGuide: '#744900',
  tangentGuide: '#8b00ac',
  selection: '#005496',
  preview: '#3d5b00',
  gripActive: '#744900',
  defaultLayer: '#3f3b37',
  dimensionText: '#744900',
  dimensionTextBg: '#f4ede5',
};

const atomicDarkTokens: ThemeTokens = {
  bgPrimary: '#0e1417',
  bgSecondary: '#141b1e',
  bgElevated: '#141b1e',
  surface: '#141b1e',
  surfaceHover: 'rgba(169, 181, 187, .08)',
  surfaceActive: 'rgba(90, 159, 250, .16)',
  border: 'rgba(119, 134, 141, .25)',
  borderStrong: 'rgba(119, 134, 141, .5)',
  textPrimary: '#a9b5bb',
  textMuted: '#77868d',
  accent: '#5a9ffa',
  accentContrast: '#0e1417',
  accentText: '#95b4ed',
  inputBg: '#0e1417',
  overlayBg: 'rgba(14, 20, 23, .96)',
  shadow: 'rgba(0, 0, 0, .5)',
  warning: '#d88e20',
  danger: '#e5484d',
  success: '#79ad20',
  backdrop: 'rgba(0, 0, 0, .5)',
  canvasBackground: '#0e1417',
  gridMinor: 'rgba(119, 134, 141, .25)',
  crosshair: '#23b0a5',
  snap: '#23b0a5',
  snapIntersection: '#d88e20',
  guide: '#79ad20',
  contextGuide: '#d88e20',
  tangentGuide: '#d576fa',
  selection: '#5a9ffa',
  preview: '#79ad20',
  gripActive: '#d88e20',
  defaultLayer: '#a9b5bb',
  dimensionText: '#eaa559',
  dimensionTextBg: '#0e1417',
};

export const BUILT_IN_THEMES: readonly ResolvedTheme[] = [
  { id: 'light', name: 'Light', tokens: lightTokens },
  { id: 'dark', name: 'Dark', tokens: darkTokens },
  { id: 'monokai', name: 'Monokai', tokens: monokaiTokens },
  { id: 'nord', name: 'Nord', tokens: nordTokens },
  { id: 'atomicLight', name: 'Atomic Light', tokens: atomicLightTokens },
  { id: 'atomicDark', name: 'Atomic Dark', tokens: atomicDarkTokens },
];

export const DEFAULT_THEME_ID = 'light';

export function getBuiltInTheme(id: string): ResolvedTheme | undefined {
  return BUILT_IN_THEMES.find((theme) => theme.id === id);
}

// Merges a (possibly partial) definition over the base preset; unknown keys are ignored.
export function resolveTheme(
  definition: ThemeDefinition,
  base: ThemeTokens = darkTokens,
): ResolvedTheme {
  if (!definition || typeof definition.id !== 'string' || !definition.id.trim())
    throw new Error('Theme id is required');
  if (typeof definition.name !== 'string' || !definition.name.trim())
    throw new Error('Theme name is required');
  const input = definition.tokens ?? {};
  if (typeof input !== 'object' || Array.isArray(input))
    throw new Error('Theme tokens must be an object');
  const tokens = { ...base };
  for (const [key, value] of Object.entries(input)) {
    if (!(key in base)) continue;
    if (typeof value !== 'string')
      throw new Error(`Theme token "${key}" must be a string`);
    tokens[key as keyof ThemeTokens] = value;
  }
  return { id: definition.id, name: definition.name, tokens };
}
