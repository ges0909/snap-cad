import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveThemeById } from '../core/theme/ThemeDefinition';
import {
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
  it('round-trips theme, custom themes and language', () => {
    stubLocalStorage();
    saveUserPreferences({
      themeId: 'nord',
      language: 'de',
      customThemes: [{ id: 'solar', name: 'Solar' }],
    });
    expect(loadUserPreferences()).toEqual({
      themeId: 'nord',
      language: 'de',
      customThemes: [{ id: 'solar', name: 'Solar' }],
    });
  });

  it('returns empty preferences when nothing is stored or JSON is invalid', () => {
    stubLocalStorage();
    expect(loadUserPreferences()).toEqual({});
    store.set('snapcad.preferences', '{invalid');
    expect(loadUserPreferences()).toEqual({});
  });

  it('drops invalid values and filters invalid custom themes', () => {
    stubLocalStorage();
    store.set(
      'snapcad.preferences',
      JSON.stringify({
        themeId: 42,
        language: 'fr',
        customThemes: [{ id: 'ok', name: 'Ok' }, { id: 7 }, null],
      }),
    );
    expect(loadUserPreferences()).toEqual({
      customThemes: [{ id: 'ok', name: 'Ok' }],
    });
  });

  it('round-trips grid, snap and angle settings', () => {
    stubLocalStorage();
    const preferences: UserPreferences = {
      gridEnabled: false,
      snapEnabled: false,
      gridSpacing: 5,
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
        percentPoint: 200,
        fontSize: 'huge',
        snapFilter: { endpoint: 'no', bogus: true, grid: false },
        baseAngles: 42,
        additionalAngles: null,
      }),
    );
    expect(loadUserPreferences()).toEqual({ snapFilter: { grid: false } });
  });

  it('drops custom themes whose tokens would crash theme resolution', () => {
    stubLocalStorage();
    store.set(
      'snapcad.preferences',
      JSON.stringify({
        customThemes: [
          { id: 'ok', name: 'Ok', tokens: { accent: '#ffffff' } },
          { id: 'tokensString', name: 'Bad', tokens: 'not-an-object' },
          { id: 'tokensArray', name: 'Bad', tokens: ['#ffffff'] },
          { id: 'tokensNull', name: 'Bad', tokens: null },
          { id: 'tokenValueNumber', name: 'Bad', tokens: { accent: 42 } },
          { id: 'tokenValueNull', name: 'Bad', tokens: { accent: null } },
          { id: '   ', name: 'Blank id' },
          { id: 'blankName', name: '' },
        ],
      }),
    );
    expect(loadUserPreferences()).toEqual({
      customThemes: [{ id: 'ok', name: 'Ok', tokens: { accent: '#ffffff' } }],
    });
  });

  it('loads only custom themes that resolve without throwing', () => {
    stubLocalStorage();
    store.set(
      'snapcad.preferences',
      JSON.stringify({
        customThemes: [
          { id: 'ok', name: 'Ok', tokens: { accent: '#ffffff' } },
          { id: 'broken', name: 'Broken', tokens: { accent: 42 } },
        ],
      }),
    );
    const { customThemes = [] } = loadUserPreferences();
    expect(customThemes).toHaveLength(1);
    for (const theme of customThemes) {
      expect(() => resolveThemeById(theme.id, customThemes)).not.toThrow();
    }
  });
});
