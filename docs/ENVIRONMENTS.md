# Guia de Ambientes e Configuração

Este documento descreve o sistema de múltiplos ambientes e modos de dados do **Ninho**, detalhando as variáveis de ambiente e comandos para execução.

---

## 🌐 Ambientes Suportados

O projeto suporta três ambientes principais definidos pela variável `VITE_ENVIRONMENT`:

| Ambiente | `VITE_ENVIRONMENT` | Descrição |
| :--- | :--- | :--- |
| **Desenvolvimento** | `development` | Ambiente local de desenvolvimento com hot reloading. |
| **Staging** | `staging` | Ambiente de homologação/testes integrados com backend pré-produção. |
| **Produção** | `production` | Ambiente final de produção otimizado para performance. |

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
- **SignalR**: Conexão WebSocket em tempo real para sincronização da lista de compras (`useSignalR`).

---

## ⚙️ Variáveis de Ambiente

As variáveis de ambiente devem ser configuradas no arquivo `.env` (o repositório ainda não versiona um `.env.example`; use o bloco abaixo como modelo).

```env
# Modo de Dados: 'mock' ou 'api'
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

## 🛡️ Cabeçalhos de segurança (`vercel.json`)

Aplicados a todas as rotas: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (só `geolocation=(self)` liberado, usado pelo clima), `Strict-Transport-Security: max-age=31536000` (sem `preload`, sem `includeSubDomains`) e `Content-Security-Policy-Report-Only` (T-10, preparação). `X-XSS-Protection` foi removido (obsoleto).

A CSP está só em **Report-Only** (violações aparecem no console do navegador; não há `report-uri`/`report-to` configurado). Origens incluídas e o que falta confirmar antes de torná-la obrigatória:

| Diretiva | Origens | A confirmar |
| :--- | :--- | :--- |
| `script-src`, `frame-src` | `'self'`, `https://challenges.cloudflare.com` (Turnstile) | — |
| `style-src` / `font-src` | `'self'`, `'unsafe-inline'` (estilos inline de Radix/framer-motion), `fonts.googleapis.com` / `fonts.gstatic.com` | remover `'unsafe-inline'` exige nonce/hash |
| `connect-src` | `'self'`, `https://*.carrijoga.com.br`, `wss://*.carrijoga.com.br`, Turnstile | **domínio real da API e valor de `VITE_API_URL` na Vercel** (não estão no repositório); hubs SignalR usam `wss://` da mesma origem da API |
| `img-src` | `'self'`, `data:`, `blob:`, `images.unsplash.com` (slides do login), `https://*.carrijoga.com.br` | **origem das fotos de perfil** (`profilePictureUrl` vem da API; pode ser um storage externo) |
| `form-action`, `base-uri` | `'self'` | o login com Google é navegação (`location.assign`), não formulário |

## 📦 Service worker (`public/sw.js`)

Navegações são network-first e o HTML só é guardado como app shell sob `/`, a partir de navegações **sem query** e fora de `/recovery-password`, `/reset-password`, `/verify-email`, `/invite` e `/auth/` — URLs com tokens nunca viram chave do Cache Storage. Requisições da própria origem com query também não são cacheadas. Ao mudar essa política, suba a versão (`ninho-vN`/`ninho-runtime-vN`): o `activate` apaga todo cache de versão anterior (os de `v5` podiam conter `?token=`). Verificado por `npm run test:sw`.
