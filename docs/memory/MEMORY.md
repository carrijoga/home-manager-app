# Memory Index

Decisões, known issues, pendências e padrões do frontend que precisam persistir entre sessões. Atualize este índice ao adicionar ou alterar arquivos de memória.

**Quando registrar:** os gatilhos estão em `AGENTS.md` → §15. Durante trabalho paralelo, só o agente orquestrador escreve aqui. Use `TEMPLATE_decision.md` para decisões (nome `YYYY-MM-DD-slug-curto.md`).

## Decision Records (ADRs)

- [ADR 0001 — Ícones 3D animados em camadas](../adr/0001-icones-3d-animados-em-camadas.md)
- Specs e planos históricos de design ficam em `docs/superpowers/specs/` e `docs/superpowers/plans/` (sidebar, transaction sheet, tasks redesign — 2026-06-10). São histórico: não apague; decisões permanentes novas vão para `docs/adr/`.

## Known Issues & Gotchas

- **Scroll lock de overlays** — `Sheet`/`Dialog` (Radix) e overlays próprios precisam liberar o scroll do conteúdo interno; overlays não-Radix devem usar `useEscapeScrollLock`. Ver `src/components/AGENTS.md` e `docs/PENDING-overlay-scroll-category-picker.md`.
- **Tokens em `localStorage`** — `tokenStorage` (`src/services/api/httpClient.ts`) guarda access/refresh token em `localStorage`; qualquer XSS os expõe. Não adicione novas superfícies de HTML não sanitizado. Auditoria de 2026-12-09: o backend lê o refresh **só do cookie**, então o refresh token em `localStorage` não tem função (tarefa T-09).
- **Sem CSP/Referrer-Policy/Permissions-Policy/HSTS** (`vercel.json`) — auditoria de 2026-12-09, tarefa T-10.
- **Login Google da UI incompatível com o backend** — `loginWithGoogle` faz `POST /api/auth/google/callback {code}`; a API só tem `GET`. Ver S-08 em `../../../ninhoapp-api/Docs/SECURITY-AUDIT-2026-12-09.md`; decisão do proprietário pendente.
- **Auditoria de segurança fase 1** (2026-12-09) — relatório completo e plano T-01…T-19 em `../../ninhoapp-api/Docs/SECURITY-AUDIT-2026-12-09.md` (itens de frontend: S-09, S-10, S-19). Sem correções aplicadas.

## Pending / Deferred Work

- **Overlay scroll do `CategoryPicker`** — validação por toque em dispositivo real e no escopo Shopping. Detalhes em `docs/PENDING-overlay-scroll-category-picker.md`.
- **Módulos chamam services diretamente** (2026-12-08) — `src/components/modules/` importa `@services` sem passar por hook/página. A documentação antiga proibia; o código faz. Falta decisão do proprietário: aceitar o padrão ou migrar para hooks. Até lá, siga o padrão vigente do módulo que estiver editando.
- **`.env.example` inexistente** (2026-12-08) — README e `docs/ENVIRONMENTS.md` apontavam para ele; os docs foram ajustados, mas versionar um `.env.example` continua recomendado.

## Patterns & Conventions

*Padrões emergentes não cobertos pelos `AGENTS.md`.*
