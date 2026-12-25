// Strictly typed theme definition shared by UI (CSS variables) and canvas renderers.
// Theme definitions may omit any token; omitted tokens fall back to the dark preset.

export interface ThemeTokens {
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

export type ThemeTokenInput = Partial<ThemeTokens>;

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

const draculaTokens: ThemeTokens = {
  bgPrimary: '#282a36',
  bgSecondary: '#21222c',
  bgElevated: '#30313f',
  surface: '#44475a',
  surfaceHover: '#4d5064',
  surfaceActive: '#383a48',
  border: '#44475a',
  borderStrong: '#6272a4',
  textPrimary: '#f8f8f2',
  textMuted: '#6272a4',
  accent: '#bd93f9',
  accentContrast: '#282a36',
  accentText: '#8be9fd',
  inputBg: '#21222c',
  overlayBg: 'rgba(33, 34, 44, .96)',
  shadow: 'rgba(0, 0, 0, .5)',
  canvasBackground: '#282a36',
  gridMinor: '#343646',
  crosshair: '#8be9fd',
  snap: '#8be9fd',
  snapIntersection: '#ffb86c',
  guide: '#50fa7b',
  contextGuide: '#ffb86c',
  tangentGuide: '#bd93f9',
  selection: '#ff79c6',
  preview: '#50fa7b',
  gripActive: '#ffb86c',
  defaultLayer: '#f8f8f2',
  dimensionText: '#f1fa8c',
  dimensionTextBg: '#282a36',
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

const oneDarkTokens: ThemeTokens = {
  bgPrimary: '#282c34',
  bgSecondary: '#21252b',
  bgElevated: '#2c323c',
  surface: '#3e4451',
  surfaceHover: '#454c5a',
  surfaceActive: '#4b5263',
  border: '#3e4451',
  borderStrong: '#5c6370',
  textPrimary: '#abb2bf',
  textMuted: 'rgba(171, 178, 191, .55)',
  accent: '#61afef',
  accentContrast: '#282c34',
  accentText: '#56b6c2',
  inputBg: '#21252b',
  overlayBg: 'rgba(33, 37, 43, .96)',
  shadow: 'rgba(0, 0, 0, .5)',
  canvasBackground: '#282c34',
  gridMinor: '#3e4451',
  crosshair: '#56b6c2',
  snap: '#56b6c2',
  snapIntersection: '#e5c07b',
  guide: '#98c379',
  contextGuide: '#d19a66',
  tangentGuide: '#c678dd',
  selection: '#61afef',
  preview: '#98c379',
  gripActive: '#e5c07b',
  defaultLayer: '#d7dae0',
  dimensionText: '#e5c07b',
  dimensionTextBg: '#282c34',
};

const githubLightTokens: ThemeTokens = {
  bgPrimary: '#ffffff',
  bgSecondary: '#f6f8fa',
  bgElevated: '#ffffff',
  surface: '#eaeef2',
  surfaceHover: '#eaeef2',
  surfaceActive: '#d1d9e0',
  border: '#d1d9e0',
  borderStrong: '#afb8c1',
  textPrimary: '#1f2328',
  textMuted: '#59636e',
  accent: '#0969da',
  accentContrast: '#ffffff',
  accentText: '#0969da',
  inputBg: '#ffffff',
  overlayBg: 'rgba(255, 255, 255, .96)',
  shadow: 'rgba(31, 35, 40, .15)',
  canvasBackground: '#ffffff',
  gridMinor: '#eaeef2',
  crosshair: '#0969da',
  snap: '#0969da',
  snapIntersection: '#9a6700',
  guide: '#1a7f37',
  contextGuide: '#9a6700',
  tangentGuide: '#8250df',
  selection: '#0969da',
  preview: '#1a7f37',
  gripActive: '#9a6700',
  defaultLayer: '#1f2328',
  dimensionText: '#1f2328',
  dimensionTextBg: '#ffffff',
};

const solarizedLightTokens: ThemeTokens = {
  bgPrimary: '#fdf6e3',
  bgSecondary: '#eee8d5',
  bgElevated: '#fdf6e3',
  surface: '#eee8d5',
  surfaceHover: '#eee8d5',
  surfaceActive: '#e3dcc9',
  border: '#eee8d5',
  borderStrong: '#93a1a1',
  textPrimary: '#586e75',
  textMuted: '#93a1a1',
  accent: '#268bd2',
  accentContrast: '#fdf6e3',
  accentText: '#268bd2',
  inputBg: '#eee8d5',
  overlayBg: 'rgba(253, 246, 227, .96)',
  shadow: 'rgba(101, 123, 131, .25)',
  canvasBackground: '#fdf6e3',
  gridMinor: '#eee8d5',
  crosshair: '#268bd2',
  snap: '#268bd2',
  snapIntersection: '#cb4b16',
  guide: '#859900',
  contextGuide: '#cb4b16',
  tangentGuide: '#6c71c4',
  selection: '#268bd2',
  preview: '#859900',
  gripActive: '#cb4b16',
  defaultLayer: '#586e75',
  dimensionText: '#586e75',
  dimensionTextBg: '#fdf6e3',
};

const oneLightTokens: ThemeTokens = {
  bgPrimary: '#fafafa',
  bgSecondary: '#f0f0f0',
  bgElevated: '#ffffff',
  surface: '#e5e5e6',
  surfaceHover: '#e5e5e6',
  surfaceActive: '#d4d4d8',
  border: '#d4d4d8',
  borderStrong: '#a0a1a7',
  textPrimary: '#383a42',
  textMuted: '#a0a1a7',
  accent: '#0184bc',
  accentContrast: '#ffffff',
  accentText: '#0184bc',
  inputBg: '#f0f0f0',
  overlayBg: 'rgba(255, 255, 255, .96)',
  shadow: 'rgba(56, 58, 66, .15)',
  canvasBackground: '#fafafa',
  gridMinor: '#e5e5e6',
  crosshair: '#0184bc',
  snap: '#0184bc',
  snapIntersection: '#986801',
  guide: '#50a14f',
  contextGuide: '#986801',
  tangentGuide: '#a626a4',
  selection: '#0184bc',
  preview: '#50a14f',
  gripActive: '#986801',
  defaultLayer: '#383a42',
  dimensionText: '#383a42',
  dimensionTextBg: '#fafafa',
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
  { id: 'light', name: 'SnapCAD Light', tokens: lightTokens },
  { id: 'dark', name: 'SnapCAD Dark', tokens: darkTokens },
  { id: 'monokai', name: 'Monokai', tokens: monokaiTokens },
  { id: 'dracula', name: 'Dracula', tokens: draculaTokens },
  { id: 'nord', name: 'Nord', tokens: nordTokens },
  { id: 'oneDark', name: 'One Dark', tokens: oneDarkTokens },
  { id: 'githubLight', name: 'GitHub Light', tokens: githubLightTokens },
  {
    id: 'solarizedLight',
    name: 'Solarized Light',
    tokens: solarizedLightTokens,
  },
  { id: 'oneLight', name: 'One Light', tokens: oneLightTokens },
  { id: 'atomicLight', name: 'Atomic Light', tokens: atomicLightTokens },
  { id: 'atomicDark', name: 'Atomic Dark', tokens: atomicDarkTokens },
];

export const DEFAULT_THEME_ID = 'dark';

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
