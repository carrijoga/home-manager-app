# Decision: CSP em enforce antes da validação em staging

**Status:** Parcial — ativada no código; fluxos reais não validados | **Date:** 2026-12-14 | **Commit:** este commit (`feat(security)`)

## Problem

A release de segurança precisa sair com a CSP aplicada, e a política só existia em Report-Only.

## Decision

`vercel.json` passa a enviar `Content-Security-Policy` com `upgrade-insecure-requests`, em commit próprio para permitir `git revert`. A promoção para produção depende da checklist de staging em `docs/ENVIRONMENTS.md`.

## Why Not the Alternative

Manter Report-Only em staging não exercita o bloqueio real e, sem coletor, depende do mesmo teste manual no console.

## Consequences

Uma origem não mapeada quebra a funcionalidade em vez de só gerar aviso. Verificado apenas localmente (Edge headless, build servido com os cabeçalhos do `vercel.json`): páginas públicas, Turnstile com chave de teste, Service Worker, beacon com SRI e controles negativos. Login, Google OAuth, API autenticada, SignalR conectado e uploads/anexos seguem pendentes. Deploys de preview podem registrar bloqueio da Vercel Toolbar (`vercel.live`), que não deve ser liberada.

## Related Files

- `vercel.json`
- `scripts/test-security-headers.ts`
- `docs/ENVIRONMENTS.md`

## Tags

`#security`, `#csp`
