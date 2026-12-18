import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES } from './language';
import type { SupportedLanguage } from './types';

const storageKey = 'ninho_landing_language';

export const landingLanguages = SUPPORTED_LANGUAGES.filter((option) => option.available).map(
  (option) => ({ ...option, code: option.value.split('-')[0] })
);

export function detectLandingLanguage(): SupportedLanguage {
  try {
    const saved = localStorage.getItem(storageKey);
    const match = landingLanguages.find(({ value }) => value === saved);
    if (match) return match.value;
  } catch {
    // Browser preferences are still available when storage is blocked.
  }

  if (typeof navigator !== 'undefined') {
    for (const locale of [...(navigator.languages ?? []), navigator.language]) {
      const preferred = locale?.split('-')[0].toLowerCase();
      const match = landingLanguages.find(({ code }) => code === preferred);
      if (match) return match.value;
    }
  }
  return DEFAULT_LANGUAGE;
}

export function rememberLandingLanguage(language: SupportedLanguage) {
  try {
    localStorage.setItem(storageKey, language);
  } catch {
    // The language-specific URL works without persistence.
  }
}
