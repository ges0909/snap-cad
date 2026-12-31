import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTOSAVE_DEFAULT_INTERVAL_MINUTES,
  AUTOSAVE_MAX_INTERVAL_MINUTES,
  AUTOSAVE_MIN_INTERVAL_MINUTES,
  autoSaveSettings,
  browserLocale,
  clampAutoSaveInterval,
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

  it('keeps boolean view preferences and drops other types', () => {
    stubLocalStorage();
    saveUserPreferences({ showOrigin: false, mouseScrollInvert: true });
    expect(loadUserPreferences()).toEqual({
      showOrigin: false,
      mouseScrollInvert: true,
    });
    store.set(
      'scattocad.preferences',
      JSON.stringify({ showOrigin: 'no', mouseScrollInvert: 'yes' }),
    );
    expect(loadUserPreferences()).toEqual({});
  });

  it('returns empty preferences when nothing is stored or JSON is invalid', () => {
    stubLocalStorage();
    expect(loadUserPreferences()).toEqual({});
    store.set('scattocad.preferences', '{invalid');
    expect(loadUserPreferences()).toEqual({});
  });

  it('drops invalid theme and language values', () => {
    stubLocalStorage();
    store.set(
      'scattocad.preferences',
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
      gridColor: '#123456',
      gridSubdivisions: 4,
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
      'scattocad.preferences',
      JSON.stringify({
        gridEnabled: 'yes',
        snapEnabled: 1,
        gridSpacing: -5,
        gridSubdivisions: 0,
        nudgeDistance: 0,
        percentPoint: 200,
        fontSize: 'huge',
        snapFilter: { endpoint: 'no', bogus: true, grid: false },
        baseAngles: 42,
        additionalAngles: null,
      }),
    );
    expect(loadUserPreferences()).toEqual({ snapFilter: { grid: false } });
    for (const gridSubdivisions of [1.5, '4', null]) {
      store.set('scattocad.preferences', JSON.stringify({ gridSubdivisions }));
      expect(loadUserPreferences()).toEqual({});
    }
    for (const gridColor of ['red', '#fff', 42, null]) {
      store.set('scattocad.preferences', JSON.stringify({ gridColor }));
      expect(loadUserPreferences()).toEqual({});
    }
  });

  it('round-trips the layer sidebar width and drops invalid values', () => {
    stubLocalStorage();
    saveUserPreferences({ layerSidebarWidth: 360 });
    expect(loadUserPreferences()).toEqual({ layerSidebarWidth: 360 });
    store.set(
      'scattocad.preferences',
      JSON.stringify({ layerSidebarWidth: -1 }),
    );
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
      'scattocad.preferences',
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

  it('round-trips AutoSave settings and drops invalid values', () => {
    stubLocalStorage();
    saveUserPreferences({ autoSaveEnabled: true, autoSaveIntervalMinutes: 5 });
    expect(loadUserPreferences()).toEqual({
      autoSaveEnabled: true,
      autoSaveIntervalMinutes: 5,
    });
    store.set(
      'scattocad.preferences',
      JSON.stringify({
        autoSaveEnabled: 'yes',
        autoSaveIntervalMinutes: 0,
      }),
    );
    expect(loadUserPreferences()).toEqual({});
    for (const interval of [0, -1, 61, 2.5, '15', null]) {
      store.set(
        'scattocad.preferences',
        JSON.stringify({ autoSaveIntervalMinutes: interval }),
      );
      expect(loadUserPreferences()).toEqual({});
    }
    for (const interval of [1, 15, 60]) {
      store.set(
        'scattocad.preferences',
        JSON.stringify({ autoSaveIntervalMinutes: interval }),
      );
      expect(loadUserPreferences()).toEqual({
        autoSaveIntervalMinutes: interval,
      });
    }
  });

  it('applies Graphite-compatible AutoSave defaults', () => {
    expect(AUTOSAVE_DEFAULT_INTERVAL_MINUTES).toBe(15);
    expect(AUTOSAVE_MIN_INTERVAL_MINUTES).toBe(1);
    expect(AUTOSAVE_MAX_INTERVAL_MINUTES).toBe(60);
    expect(autoSaveSettings({})).toEqual({
      enabled: false,
      intervalMinutes: 15,
    });
    expect(
      autoSaveSettings({ autoSaveEnabled: true, autoSaveIntervalMinutes: 30 }),
    ).toEqual({ enabled: true, intervalMinutes: 30 });
    expect(autoSaveSettings({ autoSaveEnabled: false })).toEqual({
      enabled: false,
      intervalMinutes: 15,
    });
  });

  it('clamps the AutoSave interval into 1..60 minutes', () => {
    expect(clampAutoSaveInterval(0)).toBe(1);
    expect(clampAutoSaveInterval(-5)).toBe(1);
    expect(clampAutoSaveInterval(61)).toBe(60);
    expect(clampAutoSaveInterval(1000)).toBe(60);
    expect(clampAutoSaveInterval(15)).toBe(15);
    expect(clampAutoSaveInterval(7.6)).toBe(8);
    expect(clampAutoSaveInterval(Number.NaN)).toBe(15);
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
