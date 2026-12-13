/**
 * Configuração global do Zod. Precisa ser o primeiro import de `main.tsx`, antes de qualquer
 * módulo que crie schemas.
 *
 * Sem `jitless`, o Zod usa `new Function` (sondagem e compilação de parsers de objeto), o que a
 * CSP sem `'unsafe-eval'` reporta como violação, mesmo com a exceção capturada.
 */
import { config } from 'zod';

config({ jitless: true });
