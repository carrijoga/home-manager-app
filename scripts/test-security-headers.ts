/**
 * Cabeçalhos de segurança e política CSP em `vercel.json` (T-10).
 *
 * Faz o parse de `vercel.json` e valida:
 * - cabeçalhos obrigatórios na regra catch-all `/(.*)` (nosniff, DENY, Referrer-Policy,
 *   Permissions-Policy, HSTS >= 1 ano);
 * - ausência de `X-XSS-Protection` (obsoleto);
 * - diretivas obrigatórias e restrições da CSP (sem `'unsafe-eval'`, sem `'unsafe-inline'` em
 *   `script-src`, sem wildcard `*`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`,
 *   `form-action 'self'`, `media-src 'self' blob:`, Turnstile, Google Fonts, API HTTPS+WSS);
 * - Cloudflare Web Analytics restrito aos caminhos do beacon e do endpoint RUM;
 * - Zod em modo `jitless`, configurado no primeiro import de `main.tsx` (sem `new Function`);
 * - `Cache-Control` sem cache persistente para `/sw.js`.
 *
 * Roda com `npm run test:headers`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vercelPath = path.join(rootDir, 'vercel.json');

interface VercelHeader {
  key: string;
  value: string;
}

interface VercelHeaderRule {
  source: string;
  headers: VercelHeader[];
}

interface VercelConfig {
  headers?: VercelHeaderRule[];
}

function parseCsp(cspValue: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const rawPart of cspValue.split(';')) {
    const part = rawPart.trim();
    if (!part) continue;
    const tokens = part.split(/\s+/);
    const name = tokens[0].toLowerCase();
    assert.ok(!directives.has(name), `duplicate CSP directive: ${name}`);
    directives.set(name, tokens.slice(1));
  }
  return directives;
}

const config = JSON.parse(fs.readFileSync(vercelPath, 'utf8')) as VercelConfig;
const rules = config.headers ?? [];
const catchAllRule = rules.find((r) => r.source === '/(.*)');

let failures = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`[PASS] ${name}`);
  } catch (err) {
    failures++;
    console.error(`[FAIL] ${name}`, err);
  }
}

check('vercel.json defines a catch-all /(.*) header rule', () => {
  assert.ok(catchAllRule, 'missing /(.*) rule in vercel.json');
  assert.ok(catchAllRule.headers.length > 0);
});

const catchAllHeaders = new Map<string, string>(
  (catchAllRule?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value])
);

check('X-XSS-Protection is absent from all vercel.json header rules', () => {
  for (const rule of rules) {
    for (const header of rule.headers) {
      assert.notEqual(
        header.key.toLowerCase(),
        'x-xss-protection',
        `X-XSS-Protection must not be present in rule ${rule.source}`
      );
    }
  }
});

check('required baseline security headers are present on /(.*)', () => {
  assert.equal(catchAllHeaders.get('x-content-type-options'), 'nosniff');
  assert.equal(catchAllHeaders.get('x-frame-options'), 'DENY');
  assert.equal(catchAllHeaders.get('referrer-policy'), 'strict-origin-when-cross-origin');

  const hsts = catchAllHeaders.get('strict-transport-security') ?? '';
  const maxAgeMatch = hsts.match(/max-age=(\d+)/i);
  assert.ok(maxAgeMatch, `HSTS missing max-age: "${hsts}"`);
  assert.ok(Number(maxAgeMatch[1]) >= 31536000, `HSTS max-age must be >= 31536000, got ${hsts}`);

  const permissions = catchAllHeaders.get('permissions-policy') ?? '';
  for (const feature of ['camera=()', 'microphone=()', 'payment=()', 'usb=()', 'display-capture=()']) {
    assert.ok(permissions.includes(feature), `Permissions-Policy missing ${feature}`);
  }
});

check('CSP header (Report-Only or Enforce) is present and strictly configured', () => {
  const reportOnly = catchAllHeaders.get('content-security-policy-report-only');
  const enforce = catchAllHeaders.get('content-security-policy');
  assert.ok(
    Boolean(reportOnly) !== Boolean(enforce),
    'expected exactly one of Content-Security-Policy-Report-Only or Content-Security-Policy'
  );
  const rawCsp = (enforce ?? reportOnly)!;
  const csp = parseCsp(rawCsp);

  // Core lockdown directives
  assert.deepEqual(csp.get('default-src'), ["'self'"]);
  assert.deepEqual(csp.get('object-src'), ["'none'"]);
  assert.deepEqual(csp.get('frame-ancestors'), ["'none'"]);
  assert.deepEqual(csp.get('base-uri'), ["'self'"]);
  assert.deepEqual(csp.get('form-action'), ["'self'"]);
  assert.deepEqual(csp.get('worker-src'), ["'self'"]);
  assert.deepEqual(csp.get('manifest-src'), ["'self'"]);

  // script-src: never allow unsafe-eval, unsafe-inline, or wildcard *
  const scriptSrc = csp.get('script-src') ?? [];
  assert.ok(scriptSrc.includes("'self'"), 'script-src must include self');
  assert.ok(
    scriptSrc.includes('https://challenges.cloudflare.com'),
    'script-src must allow Cloudflare Turnstile'
  );
  for (const forbidden of ["'unsafe-eval'", "'unsafe-inline'", '*', 'http:', 'data:']) {
    assert.ok(!scriptSrc.includes(forbidden), `script-src must not allow ${forbidden}`);
  }

  // No directive anywhere may include 'unsafe-eval' or bare '*'
  for (const [directive, values] of csp.entries()) {
    assert.ok(!values.includes("'unsafe-eval'"), `${directive} must not allow 'unsafe-eval'`);
    assert.ok(!values.includes('*'), `${directive} must not allow wildcard '*'`);
  }

  // Cloudflare Web Analytics: só os caminhos do beacon e do RUM, nunca o host inteiro ou subdomínios
  assert.deepEqual(
    scriptSrc.filter((v) => v.includes('cloudflareinsights')),
    [
      'https://static.cloudflareinsights.com/beacon.min.js',
      'https://static.cloudflareinsights.com/beacon.min.js/',
    ]
  );

  // style-src & font-src (Google Fonts)
  const styleSrc = csp.get('style-src') ?? [];
  assert.ok(styleSrc.includes("'self'") && styleSrc.includes('https://fonts.googleapis.com'));
  const fontSrc = csp.get('font-src') ?? [];
  assert.ok(fontSrc.includes("'self'") && fontSrc.includes('https://fonts.gstatic.com'));

  // media-src (toast WAV blob audio)
  const mediaSrc = csp.get('media-src') ?? [];
  assert.ok(mediaSrc.includes("'self'") && mediaSrc.includes('blob:'), 'media-src must allow self and blob:');

  // img-src (self, data/blob previews, Unsplash login slides)
  const imgSrc = csp.get('img-src') ?? [];
  assert.ok(
    imgSrc.includes("'self'") &&
      imgSrc.includes('data:') &&
      imgSrc.includes('blob:') &&
      imgSrc.includes('https://images.unsplash.com')
  );

  // connect-src (self, HTTPS API, WSS SignalR, Turnstile)
  const connectSrc = csp.get('connect-src') ?? [];
  assert.ok(connectSrc.includes("'self'"));
  assert.ok(connectSrc.includes('https://challenges.cloudflare.com'));
  assert.ok(
    connectSrc.some((v) => v.startsWith('https://') && v !== 'https://challenges.cloudflare.com'),
    'connect-src must include an HTTPS API origin'
  );
  assert.ok(
    connectSrc.some((v) => v.startsWith('wss://')),
    'connect-src must include a WSS origin for SignalR'
  );

  assert.deepEqual(
    connectSrc.filter((v) => v.includes('cloudflareinsights')),
    ['https://cloudflareinsights.com/cdn-cgi/rum']
  );

  // frame-src (Turnstile only)
  const frameSrc = csp.get('frame-src') ?? [];
  assert.deepEqual(frameSrc, ['https://challenges.cloudflare.com']);

  // Report-Only must not contain upgrade-insecure-requests (browsers warn & ignore it in Report-Only)
  if (reportOnly && !enforce) {
    assert.ok(
      !csp.has('upgrade-insecure-requests'),
      'Content-Security-Policy-Report-Only must not include upgrade-insecure-requests'
    );
  }
});

check('Zod runs jitless, configured before any other module import in main.tsx', () => {
  const read = (file: string) => fs.readFileSync(path.join(rootDir, file), 'utf8');
  const firstImport = read('src/main.tsx').match(/^import\s.*$/m)?.[0].trim();
  assert.equal(firstImport, "import './lib/zodConfig';");
  assert.match(read('src/lib/zodConfig.ts'), /config\(\{\s*jitless:\s*true\s*\}\)/);
});

check('/sw.js disables immutable caching (max-age=0, must-revalidate)', () => {
  const swRule = rules.find((r) => r.source === '/sw.js');
  assert.ok(swRule, 'missing /sw.js rule in vercel.json');
  const swHeaders = new Map(swRule.headers.map((h) => [h.key.toLowerCase(), h.value]));
  const cc = swHeaders.get('cache-control') ?? '';
  assert.ok(cc.includes('max-age=0') && cc.includes('must-revalidate'), `unexpected sw Cache-Control: ${cc}`);
});

if (failures > 0) {
  console.error(`\n[ERRO] ${failures} teste(s) de cabeçalhos/CSP falharam.`);
  process.exit(1);
}
console.log('\nTodos os testes de cabeçalhos de segurança e CSP passaram.');
