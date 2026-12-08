import { useState, useEffect, useCallback, useRef } from 'react';
import {
  generatePassword,
  generatePassphrase,
  type PasswordOptions,
  type PassphraseOptions,
  PASSWORD_LENGTH_MIN,
  PASSWORD_LENGTH_MAX,
  PASSPHRASE_WORD_COUNT_MIN,
  PASSPHRASE_WORD_COUNT_MAX,
  DEFAULT_PASSWORD_LENGTH,
  DEFAULT_PASSPHRASE_WORD_COUNT,
  DEFAULT_PASSPHRASE_SEPARATOR,
} from '../core';

type Mode = 'password' | 'passphrase';

export interface StoredSettings {
  mode: Mode;
  length: number;
  include: {
    lowercase: boolean;
    uppercase: boolean;
    digits: boolean;
    symbols: boolean;
  };
  excludeAmbiguous: boolean;
  requireEachClass: boolean;
  // Passphrase settings
  wordCount: number;
  separator: string;
  capitalization: 'none' | 'first' | 'random';
  addDigit: boolean;
  addSymbol: boolean;
}

const STORAGE_KEY = 'password-generator-settings';

const defaultSettings: StoredSettings = {
  mode: 'password',
  length: DEFAULT_PASSWORD_LENGTH,
  include: {
    lowercase: true,
    uppercase: true,
    digits: true,
    symbols: false,
  },
  excludeAmbiguous: true,
  requireEachClass: true,
  wordCount: DEFAULT_PASSPHRASE_WORD_COUNT,
  separator: DEFAULT_PASSPHRASE_SEPARATOR,
  capitalization: 'none',
  addDigit: false,
  addSymbol: false,
};

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function parseStoredLength(value: unknown): number {
  if (Number.isInteger(value)) {
    return Math.max(PASSWORD_LENGTH_MIN, Math.min(PASSWORD_LENGTH_MAX, value as number));
  }
  return defaultSettings.length;
}

function parseStoredWordCount(value: unknown): number {
  if (Number.isInteger(value)) {
    return Math.max(
      PASSPHRASE_WORD_COUNT_MIN,
      Math.min(PASSPHRASE_WORD_COUNT_MAX, value as number)
    );
  }
  return defaultSettings.wordCount;
}

function parseStoredBoolean(value: unknown, fallback: boolean): boolean {
  return isBoolean(value) ? value : fallback;
}

function parseStoredSeparator(value: unknown): string {
  return isString(value) ? value.slice(0, 1) : defaultSettings.separator;
}

export function countEnabledCharacterClasses(
  include: StoredSettings['include']
): number {
  return [
    include.lowercase,
    include.uppercase,
    include.digits,
    include.symbols,
  ].filter(Boolean).length;
}

export function toggleCharacterClass(
  include: StoredSettings['include'],
  key: keyof StoredSettings['include'],
  nextValue: boolean
): StoredSettings['include'] {
  if (!nextValue && include[key] && countEnabledCharacterClasses(include) <= 1) {
    return include;
  }
  return { ...include, [key]: nextValue };
}

export function parseNumericInput(
  raw: string,
  min: number,
  max: number
): number | null {
  const trimmed = raw.trim();
  if (trimmed === '' || !/^-?\d+$/.test(trimmed)) {
    return null;
  }
  const value = Number.parseInt(trimmed, 10);
  if (value < min || value > max) {
    return null;
  }
  return value;
}

export function clampNumericInput(
  raw: string,
  min: number,
  max: number,
  fallback: number
): number {
  const trimmed = raw.trim();
  if (trimmed === '' || !/^-?\d+$/.test(trimmed)) {
    return fallback;
  }
  const value = Number.parseInt(trimmed, 10);
  return Math.max(min, Math.min(max, value));
}

export interface ShortcutKeyEventLike {
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  target: {
    tagName?: string;
    isContentEditable?: boolean;
  } | null;
}

export function shouldIgnoreKeyboardShortcut(e: ShortcutKeyEventLike): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) {
    return true;
  }
  const tagName = e.target?.tagName?.toUpperCase();
  return (
    tagName === 'INPUT' ||
    tagName === 'TEXTAREA' ||
    tagName === 'SELECT' ||
    Boolean(e.target?.isContentEditable)
  );
}

export function loadSettings(): StoredSettings {
  if (typeof window === 'undefined') return defaultSettings;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      const parsedInclude = {
        lowercase: parseStoredBoolean(
          parsed.include?.lowercase,
          defaultSettings.include.lowercase
        ),
        uppercase: parseStoredBoolean(
          parsed.include?.uppercase,
          defaultSettings.include.uppercase
        ),
        digits: parseStoredBoolean(
          parsed.include?.digits,
          defaultSettings.include.digits
        ),
        symbols: parseStoredBoolean(
          parsed.include?.symbols,
          defaultSettings.include.symbols
        ),
      };
      // SPEC §6.4: At least one character class must be enabled in password mode
      const include =
        countEnabledCharacterClasses(parsedInclude) > 0
          ? parsedInclude
          : { ...defaultSettings.include };

      return {
        mode: parsed.mode === 'passphrase' ? 'passphrase' : 'password',
        length: parseStoredLength(parsed.length),
        include,
        excludeAmbiguous: parseStoredBoolean(
          parsed.excludeAmbiguous,
          defaultSettings.excludeAmbiguous
        ),
        requireEachClass: parseStoredBoolean(
          parsed.requireEachClass,
          defaultSettings.requireEachClass
        ),
        wordCount: parseStoredWordCount(parsed.wordCount),
        separator: parseStoredSeparator(parsed.separator),
        capitalization: ['none', 'first', 'random'].includes(parsed.capitalization)
          ? parsed.capitalization
          : defaultSettings.capitalization,
        addDigit: parseStoredBoolean(parsed.addDigit, defaultSettings.addDigit),
        addSymbol: parseStoredBoolean(parsed.addSymbol, defaultSettings.addSymbol),
      };
    }
  } catch (e) {
    // Ignore parse errors
  }
  return defaultSettings;
}

function saveSettings(settings: StoredSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (e) {
    // Ignore storage errors
  }
}

function clearSettings(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {
    // Ignore storage errors
  }
}

export default function PasswordGenerator() {
  // Start with SSR-safe defaults, then hydrate saved localStorage settings on
  // mount so client hydration always matches static Astro HTML.
  const [settings, setSettings] = useState<StoredSettings>(defaultSettings);
  const [hasHydrated, setHasHydrated] = useState(false);
  const [password, setPassword] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [lengthInput, setLengthInput] = useState<string>(String(defaultSettings.length));
  const [wordCountInput, setWordCountInput] = useState<string>(
    String(defaultSettings.wordCount)
  );
  const lengthInputRef = useRef<HTMLInputElement>(null);
  const wordCountInputRef = useRef<HTMLInputElement>(null);
  const outputRef = useRef<HTMLInputElement>(null);
  const copyAnnouncementRef = useRef<HTMLDivElement>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextSaveRef = useRef(true);

  const clearCopyTimeout = useCallback(() => {
    if (copyTimeoutRef.current !== null) {
      clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = null;
    }
  }, []);

  const scheduleCopyReset = useCallback(() => {
    clearCopyTimeout();
    setCopied(true);
    copyTimeoutRef.current = setTimeout(() => {
      setCopied(false);
      copyTimeoutRef.current = null;
    }, 2000);
  }, [clearCopyTimeout]);

  useEffect(() => clearCopyTimeout, [clearCopyTimeout]);

  // Hydrate persisted settings after mount
  useEffect(() => {
    const stored = loadSettings();
    skipNextSaveRef.current = true;
    setSettings(stored);
    setHasHydrated(true);
  }, []);

  useEffect(() => {
    setLengthInput(String(settings.length));
  }, [settings.length]);

  useEffect(() => {
    setWordCountInput(String(settings.wordCount));
  }, [settings.wordCount]);

  const generate = useCallback(() => {
    try {
      if (settings.mode === 'passphrase') {
        const options: PassphraseOptions = {
          wordCount: settings.wordCount,
          separator: settings.separator,
          capitalization: settings.capitalization,
          addDigit: settings.addDigit,
          addSymbol: settings.addSymbol,
        };
        const newPassphrase = generatePassphrase(options);
        setPassword(newPassphrase);
      } else {
        const options: PasswordOptions = {
          length: settings.length,
          include: settings.include,
          excludeAmbiguous: settings.excludeAmbiguous,
          requireEachClass: settings.requireEachClass,
        };
        const newPassword = generatePassword(options);
        setPassword(newPassword);
      }
      clearCopyTimeout();
      setCopied(false);
    } catch (error) {
      // Should not happen with valid settings, but handle gracefully
      console.error('Generation error:', error);
    }
  }, [
    settings.mode,
    settings.length,
    settings.include,
    settings.excludeAmbiguous,
    settings.requireEachClass,
    settings.wordCount,
    settings.separator,
    settings.capitalization,
    settings.addDigit,
    settings.addSymbol,
    clearCopyTimeout,
  ]);

  // Save settings to localStorage when the user changes them
  useEffect(() => {
    if (!hasHydrated) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    saveSettings(settings);
  }, [hasHydrated, settings]);

  // Regenerate after hydration and whenever settings change
  useEffect(() => {
    if (!hasHydrated) return;
    generate();
  }, [hasHydrated, generate]);

  const handleCopy = useCallback(async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      scheduleCopyReset();
    } catch (err) {
      // Fallback for older browsers
      const textArea = document.createElement('textarea');
      textArea.value = password;
      textArea.style.position = 'fixed';
      textArea.style.opacity = '0';
      document.body.appendChild(textArea);
      textArea.select();
      try {
        if (document.execCommand('copy')) {
          scheduleCopyReset();
        }
      } catch (fallbackErr) {
        // Ignore
      }
      document.body.removeChild(textArea);
    }
  }, [password, scheduleCopyReset]);

  const updateSetting = useCallback(
    <K extends keyof StoredSettings>(key: K, value: StoredSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const updateInclude = useCallback(
    (key: keyof StoredSettings['include'], value: boolean) => {
      setSettings((prev) => ({
        ...prev,
        include: toggleCharacterClass(prev.include, key, value),
      }));
    },
    []
  );

  const handleResetSettings = useCallback(() => {
    clearSettings();
    skipNextSaveRef.current = true;
    setSettings({
      ...defaultSettings,
      include: { ...defaultSettings.include },
    });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        shouldIgnoreKeyboardShortcut({
          metaKey: e.metaKey,
          ctrlKey: e.ctrlKey,
          altKey: e.altKey,
          isComposing: e.isComposing,
          target: e.target as HTMLElement | null,
        })
      ) {
        return;
      }

      switch (e.key.toLowerCase()) {
        case 'g':
          e.preventDefault();
          generate();
          break;
        case 'c':
          e.preventDefault();
          handleCopy();
          break;
        case 'l':
          e.preventDefault();
          // Focus length input in password mode, word count input in passphrase mode
          if (settings.mode === 'password') {
            lengthInputRef.current?.focus();
          } else {
            wordCountInputRef.current?.focus();
          }
          break;
        case 's':
          e.preventDefault();
          // Toggle symbols in password mode, toggle addSymbol in passphrase mode
          if (settings.mode === 'password') {
            updateInclude('symbols', !settings.include.symbols);
          } else {
            updateSetting('addSymbol', !settings.addSymbol);
          }
          break;
        case 'm':
          e.preventDefault();
          updateSetting('mode', settings.mode === 'password' ? 'passphrase' : 'password');
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    generate,
    handleCopy,
    settings.include.symbols,
    settings.mode,
    settings.addSymbol,
    updateInclude,
    updateSetting,
  ]);

  const isPassphrase = settings.mode === 'passphrase';
  const itemLabel = isPassphrase ? 'passphrase' : 'password';
  const itemLabelTitle = isPassphrase ? 'Passphrase' : 'Password';
  const enabledClassCount = countEnabledCharacterClasses(settings.include);

  const characterClassOptions: Array<{
    key: keyof StoredSettings['include'];
    label: string;
    example: string;
  }> = [
    { key: 'lowercase', label: 'Lowercase letters', example: 'a, b, c, d...' },
    { key: 'uppercase', label: 'Uppercase letters', example: 'A, B, C, D...' },
    { key: 'digits', label: 'Numbers', example: '0, 1, 2, 3...' },
    { key: 'symbols', label: 'Special characters', example: '!, @, #, $...' },
  ];

  return (
    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg p-6 sm:p-8 space-y-6">
      {/* Password Output Section */}
      <div className="space-y-4">
        <label
          htmlFor="password-output"
          className="block text-sm font-medium text-gray-700 dark:text-gray-300"
        >
          Your new {itemLabel}
        </label>
        <div className="relative">
          <input
            id="password-output"
            ref={outputRef}
            type="text"
            readOnly
            value={password}
            aria-label={`Generated ${itemLabel}`}
            className="w-full px-4 py-3 sm:py-4 text-lg sm:text-xl font-mono text-center bg-gray-50 dark:bg-gray-900 border-2 border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent select-all text-gray-900 dark:text-gray-100 transition-colors"
          />
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={handleCopy}
            className={`flex-1 px-4 py-2.5 sm:py-3 rounded-lg font-medium text-sm sm:text-base transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 ${
              copied
                ? 'bg-green-600 hover:bg-green-700 text-white focus:ring-green-500'
                : 'bg-blue-600 hover:bg-blue-700 text-white focus:ring-blue-500'
            }`}
            aria-label={`Copy ${itemLabel} to clipboard`}
          >
            {copied ? (
              <span className="flex items-center justify-center gap-2">
                <svg
                  aria-hidden="true"
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 13l4 4L19 7"
                  />
                </svg>
                Copied!
              </span>
            ) : (
              <span className="flex items-center justify-center gap-2">
                <svg
                  aria-hidden="true"
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                  />
                </svg>
                Copy {itemLabelTitle}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={generate}
            className="flex-1 px-4 py-2.5 sm:py-3 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-900 dark:text-gray-100 rounded-lg font-medium text-sm sm:text-base transition-colors focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2"
            aria-label={`Generate new ${itemLabel}`}
          >
            <span className="flex items-center justify-center gap-2">
              <svg
                aria-hidden="true"
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              New {itemLabelTitle}
            </span>
          </button>
        </div>
        <div
          ref={copyAnnouncementRef}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="sr-only"
        >
          {copied ? `${itemLabelTitle} copied to clipboard` : ''}
        </div>
      </div>

      <div className="border-t border-gray-200 dark:border-gray-700 pt-6 space-y-6">
        {/* Mode Toggle */}
        <div className="space-y-2">
          <span
            id="mode-label"
            className="block text-sm font-semibold text-gray-900 dark:text-gray-100"
          >
            Mode
          </span>
          <div
            role="group"
            aria-labelledby="mode-label"
            className="relative inline-flex rounded-lg bg-gray-100 dark:bg-gray-800 p-1 border border-gray-200 dark:border-gray-700"
          >
            <button
              type="button"
              aria-pressed={settings.mode === 'password'}
              onClick={() => updateSetting('mode', 'password')}
              className={`relative px-4 py-1.5 text-sm font-medium rounded-md transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-white dark:focus:ring-offset-gray-800 ${
                settings.mode === 'password'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
              }`}
            >
              Password
            </button>
            <button
              type="button"
              aria-pressed={settings.mode === 'passphrase'}
              onClick={() => updateSetting('mode', 'passphrase')}
              className={`relative px-4 py-1.5 text-sm font-medium rounded-md transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-white dark:focus:ring-offset-gray-800 ${
                settings.mode === 'passphrase'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
              }`}
            >
              Passphrase
            </button>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {settings.mode === 'password'
              ? 'Generate a random password with customizable character types'
              : 'Generate a memorable passphrase from random words'}
          </p>
        </div>

        {settings.mode === 'password' ? (
          <>
            {/* Password Length */}
            <div className="space-y-3">
              <label
                htmlFor="length-slider"
                className="block text-sm font-semibold text-gray-900 dark:text-gray-100"
              >
                Password Length
              </label>
              <div className="flex gap-4 items-center">
                <input
                  id="length-slider"
                  type="range"
                  min={PASSWORD_LENGTH_MIN}
                  max={PASSWORD_LENGTH_MAX}
                  value={settings.length}
                  onChange={(e) =>
                    updateSetting('length', Number.parseInt(e.target.value, 10))
                  }
                  className="flex-1 h-2 bg-gray-200 dark:bg-gray-700 rounded-lg appearance-none cursor-pointer accent-blue-600 dark:accent-blue-500"
                  aria-label="Password length"
                />
                <input
                  ref={lengthInputRef}
                  type="number"
                  min={PASSWORD_LENGTH_MIN}
                  max={PASSWORD_LENGTH_MAX}
                  value={lengthInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setLengthInput(raw);
                    const parsed = parseNumericInput(
                      raw,
                      PASSWORD_LENGTH_MIN,
                      PASSWORD_LENGTH_MAX
                    );
                    if (parsed !== null) {
                      updateSetting('length', parsed);
                    }
                  }}
                  onBlur={() => {
                    const clamped = clampNumericInput(
                      lengthInput,
                      PASSWORD_LENGTH_MIN,
                      PASSWORD_LENGTH_MAX,
                      settings.length
                    );
                    setLengthInput(String(clamped));
                    if (clamped !== settings.length) {
                      updateSetting('length', clamped);
                    }
                  }}
                  className="w-20 px-3 py-1.5 text-center border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  aria-label="Password length (number input)"
                />
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Longer passwords are more secure. We recommend at least 16 characters.
              </p>
            </div>

            {/* Character Types */}
            <div className="space-y-3">
              <fieldset className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 space-y-3">
                <legend className="px-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
                  Include These Types of Characters
                </legend>
                <p className="text-xs text-gray-500 dark:text-gray-400 -mt-2">
                  Select which types of characters you want in your password
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  {characterClassOptions.map(({ key, label, example }) => {
                    const isLastEnabled =
                      settings.include[key] && enabledClassCount <= 1;
                    return (
                      <label
                        key={key}
                        title={
                          isLastEnabled
                            ? 'At least one character type must remain selected'
                            : undefined
                        }
                        className={`flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700 transition-colors ${
                          isLastEnabled
                            ? 'opacity-60 cursor-not-allowed'
                            : 'hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={settings.include[key]}
                          disabled={isLastEnabled}
                          onChange={(e) => updateInclude(key, e.target.checked)}
                          className={`w-5 h-5 text-blue-600 dark:text-blue-500 border-gray-300 dark:border-gray-600 rounded focus:ring-2 focus:ring-blue-500 ${
                            isLastEnabled ? 'cursor-not-allowed' : 'cursor-pointer'
                          }`}
                        />
                        <div className="flex-1">
                          <span className="text-sm font-medium text-gray-900 dark:text-gray-100 block">
                            {label}
                          </span>
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            {example}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>

            {/* Exclude Ambiguous */}
            <label className="flex items-start gap-3 p-4 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={settings.excludeAmbiguous}
                onChange={(e) => updateSetting('excludeAmbiguous', e.target.checked)}
                className="mt-0.5 w-5 h-5 text-blue-600 dark:text-blue-500 border-gray-300 dark:border-gray-600 rounded focus:ring-2 focus:ring-blue-500 cursor-pointer"
              />
              <div className="flex-1">
                <span className="text-sm font-medium text-gray-900 dark:text-gray-100 block">
                  Exclude confusing characters
                </span>
                <span className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Removes characters that look similar (like I, l, 1, O, 0) to avoid confusion when typing
                </span>
              </div>
            </label>
          </>
        ) : (
          <>
            {/* Passphrase Word Count */}
            <div className="space-y-3">
              <label
                htmlFor="word-count-slider"
                className="block text-sm font-semibold text-gray-900 dark:text-gray-100"
              >
                Number of Words
              </label>
              <div className="flex gap-4 items-center">
                <input
                  id="word-count-slider"
                  type="range"
                  min={PASSPHRASE_WORD_COUNT_MIN}
                  max={PASSPHRASE_WORD_COUNT_MAX}
                  value={settings.wordCount}
                  onChange={(e) =>
                    updateSetting('wordCount', Number.parseInt(e.target.value, 10))
                  }
                  className="flex-1 h-2 bg-gray-200 dark:bg-gray-700 rounded-lg appearance-none cursor-pointer accent-blue-600 dark:accent-blue-500"
                  aria-label="Word count"
                />
                <input
                  ref={wordCountInputRef}
                  type="number"
                  min={PASSPHRASE_WORD_COUNT_MIN}
                  max={PASSPHRASE_WORD_COUNT_MAX}
                  value={wordCountInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setWordCountInput(raw);
                    const parsed = parseNumericInput(
                      raw,
                      PASSPHRASE_WORD_COUNT_MIN,
                      PASSPHRASE_WORD_COUNT_MAX
                    );
                    if (parsed !== null) {
                      updateSetting('wordCount', parsed);
                    }
                  }}
                  onBlur={() => {
                    const clamped = clampNumericInput(
                      wordCountInput,
                      PASSPHRASE_WORD_COUNT_MIN,
                      PASSPHRASE_WORD_COUNT_MAX,
                      settings.wordCount
                    );
                    setWordCountInput(String(clamped));
                    if (clamped !== settings.wordCount) {
                      updateSetting('wordCount', clamped);
                    }
                  }}
                  className="w-20 px-3 py-1.5 text-center border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  aria-label="Word count (number input)"
                />
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                More words make your passphrase more secure. We recommend at least 4 words.
              </p>
            </div>

            {/* Separator */}
            <div className="space-y-3">
              <label
                htmlFor="separator-input"
                className="block text-sm font-semibold text-gray-900 dark:text-gray-100"
              >
                Word Separator
              </label>
              <input
                id="separator-input"
                type="text"
                maxLength={1}
                value={settings.separator}
                onChange={(e) => updateSetting('separator', e.target.value.slice(0, 1))}
                className="w-20 px-3 py-1.5 text-center border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent font-mono"
                aria-label="Word separator"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Character used to separate words (e.g., "-", "_", " " or none)
              </p>
            </div>

            {/* Capitalization */}
            <fieldset className="space-y-3">
              <legend className="block text-sm font-semibold text-gray-900 dark:text-gray-100">
                Capitalization
              </legend>
              <div className="space-y-2">
                <label className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="capitalization"
                    value="none"
                    checked={settings.capitalization === 'none'}
                    onChange={() => updateSetting('capitalization', 'none')}
                    className="w-4 h-4 text-blue-600 dark:text-blue-500 border-gray-300 dark:border-gray-600 focus:ring-2 focus:ring-blue-500 cursor-pointer"
                  />
                  <span className="text-sm text-gray-900 dark:text-gray-100">
                    All lowercase (default)
                  </span>
                </label>
                <label className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="capitalization"
                    value="first"
                    checked={settings.capitalization === 'first'}
                    onChange={() => updateSetting('capitalization', 'first')}
                    className="w-4 h-4 text-blue-600 dark:text-blue-500 border-gray-300 dark:border-gray-600 focus:ring-2 focus:ring-blue-500 cursor-pointer"
                  />
                  <span className="text-sm text-gray-900 dark:text-gray-100">
                    First letter of each word
                  </span>
                </label>
                <label className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="capitalization"
                    value="random"
                    checked={settings.capitalization === 'random'}
                    onChange={() => updateSetting('capitalization', 'random')}
                    className="w-4 h-4 text-blue-600 dark:text-blue-500 border-gray-300 dark:border-gray-600 focus:ring-2 focus:ring-blue-500 cursor-pointer"
                  />
                  <span className="text-sm text-gray-900 dark:text-gray-100">
                    Randomly capitalize one word
                  </span>
                </label>
              </div>
            </fieldset>

            {/* Add Digit/Symbol */}
            <div className="space-y-3">
              <label className="flex items-start gap-3 p-4 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={settings.addDigit}
                  onChange={(e) => updateSetting('addDigit', e.target.checked)}
                  className="mt-0.5 w-5 h-5 text-blue-600 dark:text-blue-500 border-gray-300 dark:border-gray-600 rounded focus:ring-2 focus:ring-blue-500 cursor-pointer"
                />
                <div className="flex-1">
                  <span className="text-sm font-medium text-gray-900 dark:text-gray-100 block">
                    Add numbers at the end
                  </span>
                  <span className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Appends two random digits to the end of your passphrase
                  </span>
                </div>
              </label>
              <label className="flex items-start gap-3 p-4 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={settings.addSymbol}
                  onChange={(e) => updateSetting('addSymbol', e.target.checked)}
                  className="mt-0.5 w-5 h-5 text-blue-600 dark:text-blue-500 border-gray-300 dark:border-gray-600 rounded focus:ring-2 focus:ring-blue-500 cursor-pointer"
                />
                <div className="flex-1">
                  <span className="text-sm font-medium text-gray-900 dark:text-gray-100 block">
                    Add special character at the end
                  </span>
                  <span className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Appends one random special character to the end of your passphrase
                  </span>
                </div>
              </label>
            </div>
          </>
        )}

        {/* Advanced Options */}
        <details
          className="group"
          open={showAdvanced}
          onToggle={(e) => setShowAdvanced((e.target as HTMLDetailsElement).open)}
        >
          <summary className="cursor-pointer list-none p-4 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                Advanced Options
              </span>
              <svg
                aria-hidden="true"
                className={`w-5 h-5 text-gray-500 dark:text-gray-400 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </div>
          </summary>
          <div className="mt-3 p-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 space-y-4">
            {!isPassphrase && (
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.requireEachClass}
                  onChange={(e) =>
                    updateSetting('requireEachClass', e.target.checked)
                  }
                  className="mt-0.5 w-5 h-5 text-blue-600 dark:text-blue-500 border-gray-300 dark:border-gray-600 rounded focus:ring-2 focus:ring-blue-500 cursor-pointer"
                />
                <div className="flex-1">
                  <span className="text-sm font-medium text-gray-900 dark:text-gray-100 block">
                    Guarantee each type is included
                  </span>
                  <span className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Ensures your password has at least one character from each selected type above
                  </span>
                </div>
              </label>
            )}
            <div
              className={
                !isPassphrase
                  ? 'pt-3 border-t border-gray-200 dark:border-gray-700'
                  : undefined
              }
            >
              <button
                type="button"
                onClick={handleResetSettings}
                className="w-full px-4 py-2 text-sm font-medium text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 border border-red-300 dark:border-red-700 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
                aria-label="Reset all settings to defaults"
              >
                <span className="flex items-center justify-center gap-2">
                  <svg
                    aria-hidden="true"
                    className="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                    />
                  </svg>
                  Reset Settings
                </span>
              </button>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 text-center">
                This will clear all saved preferences and restore default settings
              </p>
            </div>
          </div>
        </details>
      </div>

      {/* Keyboard Shortcuts Hint */}
      <div className="pt-4 border-t border-gray-200 dark:border-gray-700">
        <p className="text-xs text-center text-gray-500 dark:text-gray-400">
          <span className="font-medium">Keyboard shortcuts:</span>{' '}
          <kbd className="px-1.5 py-0.5 bg-gray-100 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded text-xs font-mono">
            G
          </kbd>
          enerate,{' '}
          <kbd className="px-1.5 py-0.5 bg-gray-100 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded text-xs font-mono">
            C
          </kbd>
          opy,{' '}
          <kbd className="px-1.5 py-0.5 bg-gray-100 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded text-xs font-mono">
            L
          </kbd>
          {settings.mode === 'password' ? 'ength' : 'ength/words'},{' '}
          <kbd className="px-1.5 py-0.5 bg-gray-100 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded text-xs font-mono">
            S
          </kbd>
          {settings.mode === 'password' ? 'ymbols' : 'ymbol (passphrase)'},{' '}
          <kbd className="px-1.5 py-0.5 bg-gray-100 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded text-xs font-mono">
            M
          </kbd>
          ode
        </p>
      </div>
    </div>
  );
}
