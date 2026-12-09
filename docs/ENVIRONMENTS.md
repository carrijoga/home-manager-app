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
- **Autenticação**: Suporta autenticação baseada em cookies (`credentials: 'include'`) com renovação automática de tokens via `/api/auth/refresh` em respostas HTTP 401.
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

# Opcionais: VITE_APP_VERSION, VITE_GOOGLE_ENABLED, VITE_GOOGLE_CLIENT_ID,
# VITE_GOOGLE_REDIRECT_URI, VITE_TURNSTILE_SITE_KEY (ver src/services/api/config.ts e vite.config.ts)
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
