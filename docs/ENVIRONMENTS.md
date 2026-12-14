# Guia de Ambientes e Configuração

Este documento descreve o sistema de múltiplos ambientes e modos de dados do **Ninho**, detalhando as variáveis de ambiente e comandos para execução.

---

## 🌐 Ambientes Suportados

O projeto suporta três ambientes principais resolvidos por `resolveEnvironment()` em `src/services/api/config.ts`:

| Ambiente | `VITE_ENVIRONMENT` | Descrição |
| :--- | :--- | :--- |
| **Desenvolvimento** | `development` | Ambiente local de desenvolvimento com hot reloading. |
| **Staging** | `staging` | Ambiente de homologação/testes integrados com backend pré-produção. |
| **Produção** | `production` | Ambiente final de produção otimizado para performance. |

**Precedência de detecção** (`src/services/api/config.ts` + `vite.config.ts`):
1. `VITE_ENVIRONMENT` (sempre vence quando definida — recomendada especialmente se staging e produção estiverem em **dois projetos separados na Vercel**).
2. `VERCEL_TARGET_ENV` / `VERCEL_ENV` (injetadas automaticamente pela Vercel no build e repassadas via `define` em `vite.config.ts`: `preview`/`staging` → `staging`, `production` → `production`).
3. `MODE` / `PROD` do Vite (`--mode staging` → `staging`; build de produção → `production`).
4. Padrão: `development`.

**Indicadores visuais no frontend** (`src/components/common/EnvironmentBadge.tsx`):
- Em **staging** e **desenvolvimento**, exibe badge na barra superior (`TopNavbar`), na tela de login (`Login`) e prefixo `[STAGING]` / `[DEV]` no título da aba (`App.tsx`). Em **produção**, esses indicadores ficam ocultos para não poluir a interface.
- Em **Configurações → Sobre** (`SobrePanel`) e na página de **Changelog** (`Changelog`, exibindo o ambiente reportado pela API em `GET /api/version/current`), o ambiente é sempre mostrado (inclusive `Produção`).

---

## 🔄 Modos de Dados (`VITE_DATA_MODE`)

A camada de serviço do Ninho opera em arquitetura **dual-mode**, alternável sem alteração de código:

### 1. Modo Mock (`mock`)
- **Funcionamento**: Todas as chamadas de serviços consultam o arquivo `src/mocks/data.ts` em memória.
- **Simulação de Latência**: Inclui delay intencional de 100ms para simular resposta assíncrona de rede.
- **Uso**: Ideal para desenvolvimento offline, prototipação de UI e testes visuais sem dependência do backend.

### 2. Modo API (`api`)
- **Funcionamento**: As requisições HTTP são enviadas para a API backend utilizando o cliente unificado `httpClient` (`src/services/api/httpClient.ts`).
- **Autenticação** (Fase 4, contrato em `../ninhoapp-api/Docs/SECURITY-REMEDIATION-PLAN-AUTH.md`): o access token fica **só em memória** (`src/services/api/authSession.ts`) e vai como `Authorization: Bearer`; o refresh token é um cookie HttpOnly (`REFRESH_TOKEN`, `Path=/api/auth`) que o JavaScript não lê. Ao carregar a página, a sessão é restaurada por `POST /api/auth/refresh` (sem corpo, `credentials: 'include'`, header `X-Ninho-CSRF: 1`); um 401 dispara um único refresh compartilhado e, se ele falhar, o evento de sessão expirada uma vez. Nada de token em `localStorage`/`sessionStorage` (as chaves antigas `ninho_access_token`/`ninho_refresh_token` são apagadas na inicialização).
- **Login com Google**: conduzido inteiramente pela API. O Web consulta `GET /api/auth/providers` para mostrar o botão e navega para `${VITE_API_URL}/api/auth/google?returnUrl=<caminho local>`; a habilitação é por ambiente na API (`Authentication:Google:Enabled`), não por variável `VITE_*`.
- **Cookies e origens**: a API precisa listar a origem do Web em `Cors:AllowedOrigins`. Em desenvolvimento, o proxy do Vite mantém tudo na mesma origem (e remove o atributo `Secure` dos cookies). Se Web e API estiverem em sites registráveis diferentes (ex.: previews `*.vercel.app`), o cookie de refresh exige `AuthCookies:SameSite=None` na API.
- **SignalR**: Conexões em tempo real (`/hubs/shopping-list`, `/hubs/dashboard`, `/hubs/notifications`) autenticadas via `getFreshAccessToken` (token em memória, renovado automaticamente quando falta, está a menos de 60 s de vencer ou após encerramento por expiração de autenticação no servidor — `CloseOnAuthenticationExpiration`). Logout, sessão expirada e troca de usuário encerram todas as conexões sem loop de reconexão.

---

## ⚙️ Variáveis de Ambiente

As variáveis de ambiente devem ser configuradas no arquivo `.env` (o repositório ainda não versiona um `.env.example`; use o bloco abaixo como modelo).

```env
# Modo de Dados: 'mock' ou 'api'
# Em desenvolvimento (vite dev) sem esta variável o padrão é 'mock'.
# Em builds de produção (vite build), sem esta variável o padrão falha de forma segura para 'api'.
# Quando VITE_ENVIRONMENT=production, o app falha fechado para 'api' mesmo se VITE_DATA_MODE=mock.
VITE_DATA_MODE=mock

# Ambiente da Aplicação: 'development', 'staging' ou 'production'
VITE_ENVIRONMENT=development

# URL Base da API Backend. Vazio (padrão) = URLs relativas, servidas pelo proxy do Vite
# em desenvolvimento (/api e /hubs → VITE_PROXY_TARGET, padrão https://localhost:7067)
VITE_API_URL=

# Alvo do proxy de desenvolvimento (opcional)
VITE_PROXY_TARGET=https://localhost:7067

# Opcionais: VITE_APP_VERSION, VITE_TURNSTILE_SITE_KEY (ver src/services/api/config.ts e vite.config.ts)
# VITE_GOOGLE_ENABLED / VITE_GOOGLE_CLIENT_ID / VITE_GOOGLE_REDIRECT_URI foram removidas (Fase 4):
# o Google é configurado só na API. Remova-as dos .env e do painel da Vercel.
```

Os hubs SignalR (`/hubs/shopping-list`, `/hubs/dashboard`, `/hubs/notifications`) são derivados de `src/services/api/endpoints.ts`; não há variável `VITE_SIGNALR_URL`.

---

## 🚀 Scripts de Execução por Ambiente

Execute a aplicação com as configurações de cada ambiente utilizando os scripts do `package.json`:

```bash
# Desenvolvimento Local (padrão: .env)
npm run dev

# Staging / Homologação (.env.staging)
npm run dev:staging
npm run build:staging

# Produção (.env.production)
npm run dev:production
npm run build:production
```

---

## 🛡️ Cabeçalhos de segurança e CSP (`vercel.json`)

> **Status (T-10):** `Content-Security-Policy` está em **modo enforce** no `vercel.json`, mas **ainda não foi validada com os fluxos reais**. A verificação feita até aqui foi local (build servido com o cabeçalho, sem login nem API autenticada). **Não promova para produção** antes de concluir a checklist abaixo em staging; se algo quebrar, veja "Como reverter".

Cabeçalhos aplicados a `/(.*)` em `vercel.json` (a configuração em `vercel.json` é verificada por `npm run test:headers` — isso valida o arquivo de configuração, não os cabeçalhos efetivamente servidos no ambiente implantado):
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy`: restringe câmera, microfone, pagamento, USB, serial, bluetooth, sensores, `display-capture` e `browsing-topics`; mantém `geolocation=(self)` (usado pelo widget de clima).
- `Strict-Transport-Security: max-age=31536000` (sem `preload` nem `includeSubDomains`).
- `X-XSS-Protection`: **removido** (obsoleto e contraproducente).
- `Content-Security-Policy`: política aplicada (enforce).

### Mapa de diretivas CSP

| Diretiva | Valor | Justificativa no código | Observações e pendências |
| :--- | :--- | :--- | :--- |
| `default-src` | `'self'` | Negação por padrão para origens externas | — |
| `script-src` | `'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com/beacon.min.js https://static.cloudflareinsights.com/beacon.min.js/` | Bundles Vite (`'self'`), script do Turnstile (`TurnstileWidget.tsx`) e beacon do Cloudflare Web Analytics (ver abaixo); sem `'unsafe-eval'` nem `'unsafe-inline'` | — |
| `style-src` | `'self' 'unsafe-inline' https://fonts.googleapis.com` | CSS do Tailwind, folhas do Google Fonts (`index.html`) e estilos inline de Radix UI / Framer Motion / Recharts / Sonner | Remover `'unsafe-inline'` exige nonce/hash ou refatoração de estilos inline |
| `font-src` | `'self' data: https://fonts.gstatic.com` | Fontes hospedadas no Google Fonts (`index.html`) e eventual fonte embutida | — |
| `img-src` | `'self' data: blob: https://images.unsplash.com https://*.carrijoga.com.br` | Assets locais, previews `URL.createObjectURL` (`avatarUtils.ts`, `settingsService.ts`), slides de Login/Register (Unsplash) e imagens servidas pela API | Confirmar origem real de fotos de perfil/anexos (ex.: R2/S3 quando T-16 entrar) |
| `media-src` | `'self' blob:` | Áudio WAV sintetizado em `Blob` (`URL.createObjectURL`) nos toasts sonoros (`use-toast-notifications.ts`) | — |
| `connect-src` | `'self' https://*.carrijoga.com.br wss://*.carrijoga.com.br https://challenges.cloudflare.com https://cloudflareinsights.com/cdn-cgi/rum` | API REST (`VITE_API_URL`), hubs SignalR (`wss://` na mesma origem da API), chamadas do Turnstile e envio de métricas do Web Analytics | **Confirmar o domínio real de `VITE_API_URL` na Vercel** (ex.: se staging/produção usar `*.up.railway.app` em vez de `*.carrijoga.com.br`, acrescentar `https://` e `wss://` exatos) |
| `frame-src` | `https://challenges.cloudflare.com` | Iframe do desafio Cloudflare Turnstile | — |
| `worker-src` | `'self'` | Service Worker PWA (`/sw.js`) | — |
| `manifest-src` | `'self'` | Manifesto PWA (`/manifest.json`) | — |
| `object-src` | `'none'` | Bloqueia plugins/embeds legados (`<object>`, `<embed>`) | — |
| `base-uri` | `'self'` | Impede sequestro de `<base href>` | — |
| `form-action` | `'self'` | Limita envios de `<form>` à própria origem (login com Google é navegação via `window.location.assign`, não `<form>`) | — |
| `frame-ancestors` | `'none'` | Impede incorporação em `<iframe>` (defesa contra clickjacking) | — |

### `upgrade-insecure-requests`

Incluída junto com o modo enforce (navegadores a ignoram em Report-Only). A política completa está somente em `vercel.json`, para não haver cópia divergente aqui.

### Zod sem compilação dinâmica (`jitless`)

O Zod 4 usa `new Function` para sondar o suporte a `eval` e compilar parsers de objetos; eram as únicas ocorrências no bundle. `src/lib/zodConfig.ts` define `config({ jitless: true })` e **precisa continuar sendo o primeiro import de `src/main.tsx`** (verificado por `npm run test:headers`): a opção é lida quando cada schema de objeto é criado. A validação passa a usar o caminho interpretado, com o mesmo resultado. Não adicione `'unsafe-eval'`.

### Cloudflare Web Analytics

O beacon não está no código: é injetado fora do repositório (injeção automática da Cloudflare). A URL injetada é versionada (`/beacon.min.js/v<hash>`); a fonte sem barra cobre a URL sem versão e a fonte com `/` final cobre qualquer versão. É mais restrito que o host inteiro da [FAQ da Cloudflare](https://developers.cloudflare.com/web-analytics/faq/#what-do-i-need-to-add-to-my-content-security-policy-csp). Para sites atrás do proxy da Cloudflare o envio vai para `/cdn-cgi/rum` na própria origem (`'self'`); o endpoint `https://cloudflareinsights.com/cdn-cgi/rum` cobre o caso sem proxy. Se o serviço for desativado no painel da Cloudflare, remova essas três fontes e as asserções correspondentes em `scripts/test-security-headers.ts`.

Erros de CORS/integridade (SRI) no beacon **não são causados pela CSP** (um bloqueio por CSP aparece como violação de `script-src`) nem pelo service worker (não intercepta cross-origin), e nenhuma mudança neste repositório os corrige. Verifique em um perfil sem extensões/bloqueadores e compare o `integrity` do `<script>` injetado com o arquivo recebido. Não remova o `integrity`.

### Checklist de validação em staging (obrigatória antes de produção)

Não há endpoint coletor (`report-uri`/`report-to`): só se enxergam violações dos navegadores em que você testar. Use staging com a API real (`VITE_DATA_MODE=api`); **modo mock não aprova nenhum fluxo**.

1. Confirme no Network que a resposta do documento traz `Content-Security-Policy` e que `VITE_API_URL` do ambiente está em `*.carrijoga.com.br` (HTTPS).
2. Abra o **DevTools → Console** com *Preserve log* e, opcionalmente, execute:
   ```js
   window.addEventListener('securitypolicyviolation', (e) => {
     console.table([{
       directive: e.violatedDirective,
       effective: e.effectiveDirective,
       blockedURI: e.blockedURI,
       sourceFile: e.sourceFile,
       disposition: e.disposition,
     }]);
   });
   ```
3. Percorra, em perfil sem extensões:
   - login convencional, logout e refresh de sessão (F5);
   - Google OAuth de ponta a ponta (ida e volta em `/auth/google/callback`);
   - Turnstile em `/login`, `/register` e `/recovery-password`, além de `/verify-email` e `/invite`;
   - dashboard (clima), SignalR conectado (`wss://`) em compras e notificações com duas sessões;
   - avatares, preview e upload de foto, anexos (abrir/baixar), importação e exportação de CSV;
   - gráficos, fontes, animações e som de toast;
   - Service Worker ativo, instalação da PWA, recarga offline e atualização a partir da versão anterior;
   - `beacon.min.js` com status 200 e `POST …/cdn-cgi/rum` sem bloqueio.
4. Confirme **zero** mensagens `Refused to …`/`Content Security Policy` e nenhuma violação de `eval`.

Em deploys de **preview** da Vercel, a Vercel Toolbar (`https://vercel.live`), se estiver ativa, será bloqueada. É esperado: não libere essa origem; desative a toolbar no projeto se o aviso atrapalhar.

### Como reverter

A ativação está em um commit próprio: `git revert <commit>` volta para Report-Only, mantendo o Zod `jitless` e as fontes do beacon. Em emergência, o *Instant Rollback* da Vercel restaura o deploy anterior. Depois de um rollback, recarregue a página (o Service Worker usa network-first na navegação, mas guarda o shell com os cabeçalhos antigos para uso offline).

## 📦 Service worker (`public/sw.js`)

Cache estritamente **same-origin** e apenas para **GETs estáticos** (app shell em `/` e assets estáticos sem query string em `/assets/`, `/icons/`, `/manifest.json`, scripts, estilos, imagens e fontes da própria origem). Requisições cross-origin, não-GET, `/api`, `/hubs`, `/negotiate`, rotas sensíveis (`/recovery-password`, `/reset-password`, `/verify-email`, `/invite`, `/auth`, `/signin-google`) e GETs não estáticos nunca são interceptados nem cacheados. Como nenhum dado autenticado ou específico de usuário entra no Cache Storage, não há necessidade de limpar o cache do SW no logout. Ao mudar a política, suba a versão (`ninho-vN`/`ninho-runtime-vN`, atualmente `v7`): o `activate` apaga automaticamente caches antigos (`v6` e anteriores). Verificado por `npm run test:sw`.
