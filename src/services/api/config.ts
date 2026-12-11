/**
 * Configuração de ambiente da aplicação.
 * Para fazer requisições HTTP, use `httpClient` de `./httpClient`.
 * Para os endpoints da API, use `ENDPOINTS` de `./endpoints`.
 */

/**
 * No app (Vite) `import.meta.env` sempre existe. Fora do Vite — scripts `tsx` de `scripts/test-*` —
 * ele não existe, e os testes podem injetar valores em `globalThis.__NINHO_TEST_ENV__` (ignorado no app).
 */
const env: Record<string, unknown> =
  (import.meta.env as Record<string, unknown> | undefined) ??
  (globalThis as { __NINHO_TEST_ENV__?: Record<string, unknown> }).__NINHO_TEST_ENV__ ??
  {};

export type AppEnvironment = 'development' | 'staging' | 'production';

export function normalizeEnvironmentName(raw: unknown): AppEnvironment | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (value === 'production' || value === 'prod') return 'production';
  if (value === 'staging' || value === 'stage' || value === 'preview' || value === 'homolog') {
    return 'staging';
  }
  if (value === 'development' || value === 'dev' || value === 'local') return 'development';
  return null;
}

/**
 * Resolve o ambiente da aplicação (`'development' | 'staging' | 'production'`).
 * Precedência:
 * 1. `VITE_ENVIRONMENT` (explícito no `.env` ou painel da Vercel — sempre vence)
 * 2. `VITE_VERCEL_TARGET_ENV` / `VITE_VERCEL_ENV` (injetados automaticamente pela Vercel via `vite.config.ts`)
 * 3. `MODE` / `PROD` do Vite (`vite build --mode staging` → `'staging'`; build de produção → `'production'`)
 * 4. Padrão: `'development'`
 */
export function resolveEnvironment(sourceEnv: Record<string, unknown> = env): AppEnvironment {
  const explicit = normalizeEnvironmentName(sourceEnv.VITE_ENVIRONMENT);
  if (explicit) return explicit;

  const vercelTarget = normalizeEnvironmentName(sourceEnv.VITE_VERCEL_TARGET_ENV);
  if (vercelTarget) return vercelTarget;

  const vercelEnv = normalizeEnvironmentName(sourceEnv.VITE_VERCEL_ENV);
  if (vercelEnv) return vercelEnv;

  const modeEnv = normalizeEnvironmentName(sourceEnv.MODE);
  if (modeEnv) return modeEnv;

  if (sourceEnv.PROD === true) return 'production';

  return 'development';
}

/** Ambiente atual: 'development' | 'staging' | 'production' */
export const ENVIRONMENT: AppEnvironment = resolveEnvironment(env);

export const IS_PRODUCTION = ENVIRONMENT === 'production';
export const IS_STAGING = ENVIRONMENT === 'staging';
export const IS_DEVELOPMENT = ENVIRONMENT === 'development';

/**
 * Resolve o modo de dados (`'mock'` ou `'api'`).
 * - Quando `VITE_ENVIRONMENT === 'production'`, falha fechado para `'api'` mesmo que
 *   `VITE_DATA_MODE=mock` esteja definido por engano.
 * - Em outros builds de produção (`import.meta.env.PROD === true` ou `MODE === 'production'`,
 *   ex.: staging), um `VITE_DATA_MODE` ausente ou inválido também falha de forma segura para `'api'`.
 * - Storybook define `VITE_DATA_MODE=mock` sem `VITE_ENVIRONMENT=production`, mantendo o mock ativo.
 */
export function resolveDataMode(sourceEnv: Record<string, unknown> = env): 'mock' | 'api' {
  const envName =
    typeof sourceEnv.VITE_ENVIRONMENT === 'string'
      ? sourceEnv.VITE_ENVIRONMENT.trim().toLowerCase()
      : '';
  if (envName === 'production') {
    return 'api';
  }

  const raw =
    typeof sourceEnv.VITE_DATA_MODE === 'string'
      ? sourceEnv.VITE_DATA_MODE.trim().toLowerCase()
      : '';
  if (raw === 'mock' || raw === 'api') {
    return raw;
  }

  const isProdBuild = sourceEnv.PROD === true || sourceEnv.MODE === 'production';
  return isProdBuild ? 'api' : 'mock';
}

/** Modo de dados: 'mock' usa dados locais, 'api' usa a API externa */
export const DATA_MODE: 'mock' | 'api' = resolveDataMode(env);

/**
 * URL base da API (usada pelo httpClient).
 * Vazia por padrão — as chamadas ficam relativas à origem atual e passam pelo
 * proxy do dev server (ver `server.proxy` em vite.config.ts). Defina
 * VITE_API_URL só para apontar direto a uma API externa (staging/produção).
 */
export const API_BASE_URL = (env.VITE_API_URL as string | undefined) || '';

if (env.DEV) {
  console.info('[Ninho] config:', { ENVIRONMENT, DATA_MODE, API_BASE_URL });
}
