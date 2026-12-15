// T01: WebKitGTK reports navigator.language = "C" under LC_ALL=C.UTF-8. "C" is not a BCP 47 tag, so
// `new Intl.NumberFormat(navigator.language)` (run by uPlot at import) throws and the window stayed blank.
// This module must be the FIRST import of main.tsx. It replaces an invalid tag with the runtime's default ICU locale
// and records what it did, so the About page can show it. Created by AarushLohit.
export type LocaleFix = { original: string | null; language: string; replaced: boolean };

export function isValidLocale(tag: unknown): tag is string {
  if (typeof tag !== 'string' || tag.length === 0 || tag.length > 64) return false;
  try { Intl.getCanonicalLocales(tag); new Intl.NumberFormat(tag); return true; } catch { return false; }
}

export function sanitizeNavigatorLocale(nav: { language?: unknown; languages?: unknown }): LocaleFix {
  const original = typeof nav.language === 'string' ? nav.language : null;
  if (isValidLocale(nav.language)) return { original, language: nav.language, replaced: false };
  const listed = Array.isArray(nav.languages) ? nav.languages.filter(isValidLocale) : [];
  const language = listed[0] ?? new Intl.NumberFormat().resolvedOptions().locale;
  Object.defineProperty(nav, 'language', { value: language, configurable: true, enumerable: true });
  Object.defineProperty(nav, 'languages', { value: Object.freeze(listed.length ? listed : [language]), configurable: true, enumerable: true });
  return { original, language, replaced: true };
}

export const localeFix: LocaleFix | null = typeof navigator !== 'undefined' ? sanitizeNavigatorLocale(navigator) : null;
