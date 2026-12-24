export const SUPPORTED_LANGUAGES = ['uk', 'ru', 'ro'] as const;

export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number];

export const DEFAULT_LANGUAGE: LanguageCode = 'uk';

export const LANGUAGE_LOCALES: Record<LanguageCode, string> = {
  uk: 'uk-UA',
  ru: 'ru-RU',
  ro: 'ro-RO',
};

/** Each language is named in itself, so the switcher reads the same whatever the current language. */
export const LANGUAGE_OPTIONS: readonly { code: LanguageCode; label: string }[] = [
  { code: 'uk', label: 'Українська' },
  { code: 'ru', label: 'Русский' },
  { code: 'ro', label: 'Română' },
];

/**
 * What the apps speak: the panel's languages and English, which the panel itself does not offer.
 * Mirrors `SUPPORTED_LANGUAGES` of the backend (bookme-backend packages/shared/src/constants/language.ts).
 */
const APP_LANGUAGE_LABELS: ReadonlyMap<string, string> = new Map([
  ...LANGUAGE_OPTIONS.map(({ code, label }) => [code, label] as const),
  ['en', 'English'],
]);

/** The language of someone's app, named in itself; a code the panel does not know stays as stored. */
export function appLanguageLabel(code: string): string {
  return code ? (APP_LANGUAGE_LABELS.get(code) ?? code) : '—';
}

export function isSupportedLanguage(value: unknown): value is LanguageCode {
  return typeof value === 'string' && SUPPORTED_LANGUAGES.includes(value as LanguageCode);
}
