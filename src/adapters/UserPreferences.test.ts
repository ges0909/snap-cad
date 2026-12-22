import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  browserLocale,
  loadUserPreferences,
  saveUserPreferences,
  type UserPreferences,
} from './UserPreferences';

const store = new Map<string, string>();

afterEach(() => {
  store.clear();
  vi.unstubAllGlobals();
});

function stubLocalStorage() {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
    clear: () => store.clear(),
  });
}

describe('UserPreferences', () => {
  it('round-trips theme and language', () => {
    stubLocalStorage();
    saveUserPreferences({
      themeId: 'nord',
      language: 'de',
    });
    expect(loadUserPreferences()).toEqual({
      themeId: 'nord',
      language: 'de',
    });
  });

  it('keeps a boolean showOrigin and drops other types', () => {
    stubLocalStorage();
    saveUserPreferences({ showOrigin: false });
    expect(loadUserPreferences()).toEqual({ showOrigin: false });
    store.set('snapcad.preferences', JSON.stringify({ showOrigin: 'no' }));
    expect(loadUserPreferences()).toEqual({});
  });

  it('returns empty preferences when nothing is stored or JSON is invalid', () => {
    stubLocalStorage();
    expect(loadUserPreferences()).toEqual({});
    store.set('snapcad.preferences', '{invalid');
    expect(loadUserPreferences()).toEqual({});
  });

  it('drops invalid theme and language values', () => {
    stubLocalStorage();
    store.set(
      'snapcad.preferences',
      JSON.stringify({ themeId: 42, language: 'fr' }),
    );
    expect(loadUserPreferences()).toEqual({});
  });

  it('round-trips grid, snap and angle settings', () => {
    stubLocalStorage();
    const preferences: UserPreferences = {
      gridEnabled: false,
      snapEnabled: false,
      gridSpacing: 5,
      nudgeDistance: 0.5,
      percentPoint: 25,
      fontSize: 'large',
      snapFilter: { endpoint: false, grid: false },
      baseAngles: '0;90;180',
      additionalAngles: '45',
    };
    saveUserPreferences(preferences);
    expect(loadUserPreferences()).toEqual(preferences);
  });

  it('drops invalid grid, snap and angle values', () => {
    stubLocalStorage();
    store.set(
      'snapcad.preferences',
      JSON.stringify({
        gridEnabled: 'yes',
        snapEnabled: 1,
        gridSpacing: -5,
        nudgeDistance: 0,
        percentPoint: 200,
        fontSize: 'huge',
        snapFilter: { endpoint: 'no', bogus: true, grid: false },
        baseAngles: 42,
        additionalAngles: null,
      }),
    );
    expect(loadUserPreferences()).toEqual({ snapFilter: { grid: false } });
  });

  it('round-trips the layer sidebar width and drops invalid values', () => {
    stubLocalStorage();
    saveUserPreferences({ layerSidebarWidth: 360 });
    expect(loadUserPreferences()).toEqual({ layerSidebarWidth: 360 });
    store.set('snapcad.preferences', JSON.stringify({ layerSidebarWidth: -1 }));
    expect(loadUserPreferences()).toEqual({});
  });

  it('round-trips default layer styles and drops invalid values', () => {
    stubLocalStorage();
    const preferences: UserPreferences = {
      defaultLayerStyle: {
        color: '#123456',
        lineWidth: 0.8,
        lineStyle: 'dashed',
      },
    };
    saveUserPreferences(preferences);
    expect(loadUserPreferences()).toEqual(preferences);

    store.set(
      'snapcad.preferences',
      JSON.stringify({
        defaultLayerStyle: {
          color: 'red',
          lineWidth: -1,
          lineStyle: 'bogus',
        },
      }),
    );
    expect(loadUserPreferences()).toEqual({});
  });
});

describe('browserLocale', () => {
  it('uses the browser language when a dictionary exists, otherwise English', () => {
    for (const [language, expected] of [
      ['de-DE', 'de'],
      ['en-US', 'en'],
      ['fr', 'en'],
    ] as const) {
      vi.stubGlobal('navigator', { language });
      expect(browserLocale()).toBe(expected);
    }
  });
});
