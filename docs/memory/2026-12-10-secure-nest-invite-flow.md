# Decision: aceitar convites individuais pelo corpo e manter o token na aba

**Status:** Active | **Date:** 2026-12-10 | **Commit:** `3d3d1d8` (fluxo), `56b5024` (contrato)

## Problem

O fluxo anterior reenviava o segredo do convite pela URL da API e durante a navegação de login/cadastro. A interface também não distinguia convites individuais por e-mail dos códigos genéricos nem refletia as permissões de Owner, Admin e Member.

## Decision

Ao receber `/invite?token=`, a página move o token para `sessionStorage` e substitui a URL. Login e cadastro retornam a `/invite` sem recolocar o segredo na URL. O aceite usa `POST /api/nests/invites/accept` com o token no corpo JSON. A interface classifica falhas pelo código da API: descarta convites definitivamente inválidos, preserva o token para destinatário incorreto, limite de tentativas ou falha transitória, e limpa o estado pendente no logout e na expiração da sessão. Códigos genéricos seguem o fluxo separado de `JoinByCode`.

A gestão de convites e do código de entrada aparece apenas para Owner/Admin; a remoção de membros, apenas para Owner. A API continua sendo a autoridade das permissões.

## Consequences

O token ainda chega inicialmente no link do e-mail e pode constar no histórico ou em logs da primeira requisição antes da substituição da URL. `sessionStorage` é acessível a JavaScript da mesma origem: a proteção contra XSS e os headers de segurança continuam pendentes. A conta deve ter o mesmo endereço do convite, mas essa comparação não comprova que o endereço foi verificado. Nenhum usuário antigo foi marcado como verificado. O código genérico permanece uma credencial de seis caracteres, com limite de tentativas e regeneração pelo Owner/Admin.

## Related Files

- `src/lib/pendingInvite.ts`
- `src/pages/InviteAccept.tsx`
- `src/components/modals/NestManagerModal.tsx`
- `src/services/nestService.ts`
- `docs/api.json`

## Tags

`#security`, `#invites`, `#auth`, `#nests`
