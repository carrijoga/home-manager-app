# Decision — Independent language for the public landing page

**Status** Active · 2026-12-18

## Problem

The app preference could override the visitor’s browser languages on the public page.

## Decision

Explicit language paths take precedence. At the neutral paths, use the last language
selected in the landing menu, then the first supported browser language, then pt-BR.
Only the menu saves a preference, under `ninho_landing_language`.

## Why Not the Alternative

Changing the global language for a public link would also change a returning user’s
interface and could affect other people using the same browser.

## Consequences

A shared link opens in the specified language without replacing the recipient’s
choice. The app, including login and registration, continues to use its own settings.

## Related Files

- `src/i18n/landingLanguage.ts`
- `src/pages/Landing.tsx`
- `src/App.tsx`

## Tags

`#routing`, `#i18n`
