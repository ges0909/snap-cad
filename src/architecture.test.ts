import { describe, expect, it } from 'vitest';

// Import rules from AGENTS.md: core is pure, canvas and adapters build on core,
// only main.ts creates concrete adapters.
const sources = import.meta.glob<string>('./**/*.{ts,svelte}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

type Area = 'core' | 'canvas' | 'adapters' | 'ui' | 'main';
const allowedAreas: Record<Area, Area[]> = {
  core: ['core'],
  canvas: ['core', 'canvas'],
  adapters: ['core', 'adapters'],
  ui: ['core', 'canvas', 'ui', 'adapters'],
  main: ['core', 'canvas', 'adapters', 'ui'],
};
// Runtime packages each area may import. Dev-only test imports are handled
// separately: Vitest in test files and core/testHelpers.ts, Testing Library only
// in test files, so production code can never pull them into the bundle.
const allowedPackages: Record<Area, RegExp | null> = {
  core: /^rbush$/,
  canvas: null,
  adapters: null,
  ui: /^(svelte(\/.*)?|virtual:pwa-register(\/.*)?)$/,
  main: /^(svelte|virtual:pwa-register(\/.*)?)$/,
};
const testingLibraryPackages = /^@testing-library\/(svelte|user-event)$/;

function vitestAllowed(path: string): boolean {
  return path.endsWith('.test.ts') || path === 'core/testHelpers.ts';
}

// The UI reads preferences directly; files reach the UI only through FileStorageProvider.
const uiAdapterImports = new Set(['adapters/UserPreferences']);

function areaOf(path: string): Area | null {
  if (path === 'main.ts') return 'main';
  const top = path.split('/')[0];
  return top === 'core' ||
    top === 'canvas' ||
    top === 'adapters' ||
    top === 'ui'
    ? top
    : null;
}

function resolve(from: string, specifier: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  return parts.join('/').replace(/\.(ts|svelte|json)$/, '');
}

function importsOf(source: string): string[] {
  const pattern =
    /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm;
  return [...source.matchAll(pattern)].map((match) => match[1]!);
}

const files = Object.entries(sources).map(([path, source]) => ({
  path: path.replace(/^\.\//, ''),
  source,
}));

describe('architecture import rules', () => {
  it('finds the source tree', () => {
    expect(files.some((file) => file.path === 'ui/App.svelte')).toBe(true);
    expect(files.some((file) => file.path.startsWith('core/'))).toBe(true);
  });

  it('keeps every import inside the allowed areas', () => {
    const violations: string[] = [];
    for (const { path, source } of files) {
      const area = areaOf(path);
      if (!area) continue;
      for (const specifier of importsOf(source)) {
        // Tests may read docs as fixtures (e.g. the glossary).
        if (path.endsWith('.test.ts') && specifier.endsWith('?raw')) continue;
        if (!specifier.startsWith('.')) {
          const allowed =
            specifier === 'vitest'
              ? vitestAllowed(path)
              : testingLibraryPackages.test(specifier)
                ? path.endsWith('.test.ts')
                : (allowedPackages[area]?.test(specifier) ?? false);
          if (!allowed) violations.push(`${path} -> ${specifier}`);
          continue;
        }
        const target = resolve(path, specifier);
        const targetArea = areaOf(target);
        if (!targetArea || !allowedAreas[area].includes(targetArea))
          violations.push(`${path} -> ${specifier}`);
        else if (
          area === 'ui' &&
          targetArea === 'adapters' &&
          !uiAdapterImports.has(target)
        )
          violations.push(`${path} -> ${specifier}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps host globals out of core', () => {
    const offenders = files
      .filter(
        ({ path }) => path.startsWith('core/') && !path.endsWith('.test.ts'),
      )
      .filter(({ source }) =>
        /\b(window|navigator|localStorage|sessionStorage)\b/.test(
          source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''),
        ),
      )
      .map(({ path }) => path);
    expect(offenders).toEqual([]);
  });
});
