import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  loadSettings,
  countEnabledCharacterClasses,
  toggleCharacterClass,
  parseNumericInput,
  clampNumericInput,
  shouldIgnoreKeyboardShortcut,
} from '../PasswordGenerator';
import {
  DEFAULT_PASSWORD_LENGTH,
  DEFAULT_PASSPHRASE_WORD_COUNT,
  DEFAULT_PASSPHRASE_SEPARATOR,
} from '../../core';

type LocalStorageMock = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
};

type TestGlobal = typeof globalThis & {
  window?: Window & typeof globalThis;
  localStorage?: Storage;
};

const testGlobal = globalThis as unknown as TestGlobal;
const originalWindow = 'window' in globalThis ? testGlobal.window : undefined;
const originalLocalStorage =
  'localStorage' in globalThis ? testGlobal.localStorage : undefined;

function mockLocalStorage(value: string | null): LocalStorageMock {
  return {
    getItem: vi.fn(() => value),
    setItem: vi.fn(),
    removeItem: vi.fn(),
    clear: vi.fn(),
  };
}

function installStorage(value: string | null) {
  testGlobal.window = {} as Window & typeof globalThis;
  testGlobal.localStorage = mockLocalStorage(value) as unknown as Storage;
}

describe('loadSettings', () => {
  beforeEach(() => {
    installStorage(null);
  });

  afterEach(() => {
    if (typeof originalWindow === 'undefined') {
      delete testGlobal.window;
    } else {
      testGlobal.window = originalWindow;
    }
    if (typeof originalLocalStorage === 'undefined') {
      delete testGlobal.localStorage;
    } else {
      testGlobal.localStorage = originalLocalStorage;
    }
  });

  it('returns defaults when window is undefined', () => {
    delete testGlobal.window;
    const settings = loadSettings();
    expect(settings.length).toBe(DEFAULT_PASSWORD_LENGTH);
    expect(settings.mode).toBe('password');
    expect(settings.include.lowercase).toBe(true);
  });

  it('returns defaults when storage is empty', () => {
    const settings = loadSettings();
    expect(settings.length).toBe(DEFAULT_PASSWORD_LENGTH);
    expect(settings.wordCount).toBe(DEFAULT_PASSPHRASE_WORD_COUNT);
    expect(settings.separator).toBe(DEFAULT_PASSPHRASE_SEPARATOR);
  });

  it('falls back to defaults for invalid JSON', () => {
    installStorage('{not-json');
    const settings = loadSettings();
    expect(settings.length).toBe(DEFAULT_PASSWORD_LENGTH);
    expect(settings.excludeAmbiguous).toBe(true);
  });

  it('clamps numeric values and validates types', () => {
    installStorage(
      JSON.stringify({
        length: 1000,
        wordCount: -5,
      })
    );
    const settings = loadSettings();
    expect(settings.length).toBe(128);
    expect(settings.wordCount).toBe(3);
  });

  it('rejects stringified booleans and preserves defaults', () => {
    installStorage(
      JSON.stringify({
        include: {
          lowercase: 'false',
        },
        excludeAmbiguous: 'false',
        requireEachClass: 'true',
        addDigit: 'false',
      })
    );
    const settings = loadSettings();
    expect(settings.include.lowercase).toBe(true);
    expect(settings.excludeAmbiguous).toBe(true);
    expect(settings.requireEachClass).toBe(true);
    expect(settings.addDigit).toBe(false);
  });

  it('falls back to default character classes when all stored classes are disabled', () => {
    installStorage(
      JSON.stringify({
        include: {
          lowercase: false,
          uppercase: false,
          digits: false,
          symbols: false,
        },
      })
    );
    const settings = loadSettings();
    expect(settings.include).toEqual({
      lowercase: true,
      uppercase: true,
      digits: true,
      symbols: false,
    });
  });

  it('accepts valid stored values', () => {
    installStorage(
      JSON.stringify({
        mode: 'passphrase',
        length: 16,
        include: {
          lowercase: false,
          uppercase: true,
          digits: false,
          symbols: true,
        },
        excludeAmbiguous: false,
        requireEachClass: false,
        wordCount: 6,
        separator: '_',
        capitalization: 'first',
        addDigit: true,
        addSymbol: true,
      })
    );
    const settings = loadSettings();
    expect(settings.mode).toBe('passphrase');
    expect(settings.length).toBe(16);
    expect(settings.include.lowercase).toBe(false);
    expect(settings.include.symbols).toBe(true);
    expect(settings.excludeAmbiguous).toBe(false);
    expect(settings.requireEachClass).toBe(false);
    expect(settings.wordCount).toBe(6);
    expect(settings.separator).toBe('_');
    expect(settings.capitalization).toBe('first');
    expect(settings.addDigit).toBe(true);
    expect(settings.addSymbol).toBe(true);
  });

  it('preserves empty separator and truncates multi-character stored separator', () => {
    installStorage(JSON.stringify({ separator: '' }));
    expect(loadSettings().separator).toBe('');

    installStorage(JSON.stringify({ separator: '--' }));
    expect(loadSettings().separator).toBe('-');
  });

  it('falls back to default separator when stored value is invalid', () => {
    installStorage(
      JSON.stringify({
        separator: 123,
      })
    );
    const settings = loadSettings();
    expect(settings.separator).toBe(DEFAULT_PASSPHRASE_SEPARATOR);
  });

  it('falls back to default capitalization when stored value is invalid', () => {
    installStorage(
      JSON.stringify({
        capitalization: 'uppercase',
      })
    );
    const settings = loadSettings();
    expect(settings.capitalization).toBe('none');
  });
});

describe('character class toggling', () => {
  it('counts enabled classes accurately', () => {
    expect(
      countEnabledCharacterClasses({
        lowercase: true,
        uppercase: false,
        digits: true,
        symbols: false,
      })
    ).toBe(2);
  });

  it('allows disabling a class when another class remains enabled', () => {
    const next = toggleCharacterClass(
      { lowercase: true, uppercase: true, digits: false, symbols: false },
      'lowercase',
      false
    );
    expect(next).toEqual({
      lowercase: false,
      uppercase: true,
      digits: false,
      symbols: false,
    });
  });

  it('prevents disabling the last enabled character class', () => {
    const initial = {
      lowercase: false,
      uppercase: false,
      digits: false,
      symbols: true,
    };
    const next = toggleCharacterClass(initial, 'symbols', false);
    expect(next).toBe(initial);
    expect(next.symbols).toBe(true);
  });
});

describe('numeric input helpers', () => {
  it('parses only in-range integers while typing', () => {
    expect(parseNumericInput('', 8, 128)).toBeNull();
    expect(parseNumericInput('2', 8, 128)).toBeNull();
    expect(parseNumericInput('129', 8, 128)).toBeNull();
    expect(parseNumericInput('12.5', 8, 128)).toBeNull();
    expect(parseNumericInput('abc', 8, 128)).toBeNull();
    expect(parseNumericInput('8', 8, 128)).toBe(8);
    expect(parseNumericInput('24', 8, 128)).toBe(24);
    expect(parseNumericInput('128', 8, 128)).toBe(128);
  });

  it('clamps out-of-range integers and falls back on empty/invalid blur values', () => {
    expect(clampNumericInput('5', 8, 128, 20)).toBe(8);
    expect(clampNumericInput('500', 8, 128, 20)).toBe(128);
    expect(clampNumericInput('32', 8, 128, 20)).toBe(32);
    expect(clampNumericInput('', 8, 128, 20)).toBe(20);
    expect(clampNumericInput('abc', 8, 128, 20)).toBe(20);
  });
});

describe('shouldIgnoreKeyboardShortcut', () => {
  it('ignores events with browser modifier keys or IME composition', () => {
    expect(shouldIgnoreKeyboardShortcut({ metaKey: true, target: { tagName: 'BODY' } })).toBe(true);
    expect(shouldIgnoreKeyboardShortcut({ ctrlKey: true, target: { tagName: 'BODY' } })).toBe(true);
    expect(shouldIgnoreKeyboardShortcut({ altKey: true, target: { tagName: 'BODY' } })).toBe(true);
    expect(shouldIgnoreKeyboardShortcut({ isComposing: true, target: { tagName: 'BODY' } })).toBe(
      true
    );
  });

  it('ignores events targeting form inputs and editable elements', () => {
    expect(shouldIgnoreKeyboardShortcut({ target: { tagName: 'INPUT' } })).toBe(true);
    expect(shouldIgnoreKeyboardShortcut({ target: { tagName: 'TEXTAREA' } })).toBe(true);
    expect(shouldIgnoreKeyboardShortcut({ target: { tagName: 'SELECT' } })).toBe(true);
    expect(
      shouldIgnoreKeyboardShortcut({ target: { tagName: 'DIV', isContentEditable: true } })
    ).toBe(true);
  });

  it('allows plain shortcuts on non-input targets', () => {
    expect(shouldIgnoreKeyboardShortcut({ target: { tagName: 'BODY' } })).toBe(false);
    expect(shouldIgnoreKeyboardShortcut({ target: { tagName: 'BUTTON' } })).toBe(false);
    expect(shouldIgnoreKeyboardShortcut({ target: null })).toBe(false);
  });
});
