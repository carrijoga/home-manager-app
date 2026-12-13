# Decision: Zod em modo jitless para a CSP

**Status:** Active | **Date:** 2026-12-12 | **Commit:** este commit (`fix(security)`)

## Problem

Em staging, a CSP em Report-Only reportava `script-src eval`. A origem era o Zod 4, que usa `new Function` para sondar o suporte a `eval` (reportado mesmo com a exceção capturada) e para compilar parsers de objetos.

## Decision

`src/lib/zodConfig.ts` define `config({ jitless: true })` e é o primeiro import de `src/main.tsx`.

## Why Not the Alternative

`'unsafe-eval'` na CSP anularia parte relevante da proteção contra XSS.

## Consequences

A ordem dos imports é obrigatória (verificada por `npm run test:headers`): a opção é lida quando cada schema de objeto é criado. A validação usa o caminho interpretado, potencialmente mais lento (não medido). Entradas que não passam por `main.tsx` (Storybook, scripts) continuam com o JIT.

## Related Files

- `src/lib/zodConfig.ts`
- `src/main.tsx`
- `scripts/test-security-headers.ts`

## Tags

`#security`, `#csp`, `#zod`
