# docs/AGENTS.md

Convenções da pasta de documentação. Complementa o `AGENTS.md` da raiz (§15 define papéis dos documentos e quando atualizá-los); em conflito, a raiz prevalece.

## Files

| File | Purpose |
|---|---|
| `api.json` | OpenAPI spec exported from the backend — contract for endpoints and shapes. `src/schemas/` must mirror it |
| `ARCHITECTURE.md` | Human-oriented architecture overview (subordinate to the root `AGENTS.md`) |
| `DESIGN.md` | UI/UX design rationale (the *why*); concrete component rules live in `src/components/AGENTS.md` |
| `ENVIRONMENTS.md` | Environment variables, multi-env scripts (`dev:staging`, `build:production`…), data modes (`mock`/`api`) |
| `DEPLOY.md` | Deployment guides (Vercel, Netlify, Docker, PWA) |
| `ROADMAP.md` | Feature checklist, migration status, milestones |
| `WEATHER_ICONS.md` | Weather icon mapping reference |
| `PENDING-overlay-scroll-category-picker.md` | Open investigation record (scroll inside overlays) — keep until resolved |
| `adr/` | Numbered architecture decision records (`NNNN-slug.md`) |
| `memory/` | `MEMORY.md` index + decision records (`TEMPLATE_decision.md`) — operational memory |
| `superpowers/` | Specs and plans (`/docs/superpowers` is gitignored, but some files are tracked — do not delete) |
| `design-system.html`, `icons/`, `images/` | Design system preview and assets |

## api.json

1. Check it for the exact path, method, request body and response shape before working on a feature.
2. If it conflicts with what the live API returns, trust the live API and update `api.json` to match (record the discrepancy if relevant).
3. Keep `src/schemas/` in sync.

Do not hand-edit `api.json` except to correct a discrepancy with the live backend; it is regenerated from `../ninhoapp-api`.

## Rules

- Docs describe the current state of the code; update them in the same commit as the change (root §15).
- Do not delete decision history — mark it `Superseded`/`descartado`.
- `DESIGN.md` is hand-written; update it when a significant design decision is made.
- Do not create empty documents or placeholder structures.
