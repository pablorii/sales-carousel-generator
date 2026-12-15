// VineReach Studio · demo proxy (Cloudflare Worker, free plan)
//
// Lets visitors try the Studio without a key of their own. It holds the
// owner's Gemini key as a secret and caps use per day:
//   COMPANIES    companies a visitor (IP) can create (default 1, for 30 days)
//   PER_IP_DAY   requests per visitor (IP) per day   (default 30)
//   GLOBAL_DAY   requests for everyone together      (default 400)
// Only the Studio's own site may call it, and only the models it uses.
//
// Bindings (see proxy/README.md):
//   GEMINI_KEY      secret: the Gemini API key
//   LIMITS          KV namespace for the daily counters
//   ALLOWED_ORIGIN  optional, default https://pablorii.github.io
//   BACKUP_BASE, BACKUP_KEY, BACKUP_MODEL  optional: an OpenAI-compatible API
//                   (Groq, OpenRouter…) that answers when Gemini is saturated,
//                   at /openai/v1/chat/completions. Same limits.

const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const MAX_BODY = 300000; // bytes

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = [env.ALLOWED_ORIGIN || 'https://pablorii.github.io', 'http://localhost:8765', 'http://localhost:8080'];
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type, x-demo-step',
      'Access-Control-Max-Age': '86400',
      'Access-Control-Expose-Headers': 'X-Demo-Remaining',
      'Vary': 'Origin',
    };
    const fail = (status, message) => new Response(JSON.stringify({ error: { code: status, message } }), {
      status, headers: { ...cors, 'content-type': 'application/json' },
    });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!allowed.includes(origin)) return fail(403, 'Este modo demo solo funciona desde VineReach Studio.');
    if (request.method !== 'POST') return fail(405, 'Solo POST.');

    const url = new URL(request.url);
    const backup = url.pathname === '/openai/v1/chat/completions';
    const m = url.pathname.match(/^\/v1beta\/models\/([\w.-]+):(streamGenerateContent|generateContent)$/);
    if (backup) {
      if (!env.BACKUP_BASE || !env.BACKUP_MODEL) return fail(503, 'El modo demo no tiene modelo de respaldo.');
    } else if (!m || !MODELS.includes(m[1])) return fail(404, 'Modelo no disponible en el modo demo.');
    if ((!backup && !env.GEMINI_KEY) || !env.LIMITS) return fail(500, 'El modo demo no está configurado.');

    const body = await request.text();
    if (body.length > MAX_BODY) return fail(413, 'Petición demasiado grande para el modo demo.');

    // Daily counters (UTC day). KV is eventually consistent, so the caps are
    // approximate, which is fine for a demo.
    const day = new Date().toISOString().slice(0, 10);
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const ipKey = `ip:${day}:${ip}`;
    const allKey = `all:${day}`;
    const [ipCount, allCount] = await Promise.all([env.LIMITS.get(ipKey), env.LIMITS.get(allKey)]).then(v => v.map(n => Number(n) || 0));
    const perIp = Number(env.PER_IP_DAY) || 30;
    const global = Number(env.GLOBAL_DAY) || 400;
    if (ipCount >= perIp) return fail(429, 'Has usado todo el modo demo de hoy. Vuelve mañana o pega tu propia API key gratis de Gemini.');
    if (allCount >= global) return fail(429, 'El modo demo ha llegado a su límite de hoy. Vuelve mañana o pega tu propia API key gratis de Gemini.');
    // One company per visitor: counted only when its research call succeeds.
    const coKey = `co:${ip}`;
    const isCompany = request.headers.get('x-demo-step') === 'empresa';
    const companies = isCompany ? Number(await env.LIMITS.get(coKey)) || 0 : 0;
    if (isCompany && companies >= (Number(env.COMPANIES) || 1)) return fail(429, 'En el modo demo puedes crear una sola empresa. Para crear más, pega tu propia API key gratis de Gemini.');
    await Promise.all([
      env.LIMITS.put(ipKey, String(ipCount + 1), { expirationTtl: 172800 }),
      env.LIMITS.put(allKey, String(allCount + 1), { expirationTtl: 172800 }),
    ]);

    let upstream;
    if (backup) {
      // The visitor can't choose the model or the key: both are the owner's.
      let payload;
      try { payload = JSON.parse(body); } catch { return fail(400, 'Petición no válida.'); }
      payload.model = env.BACKUP_MODEL;
      upstream = await fetch(`${env.BACKUP_BASE.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(env.BACKUP_KEY ? { authorization: `Bearer ${env.BACKUP_KEY}` } : {}) },
        body: JSON.stringify(payload),
      });
    } else {
      upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m[1]}:${m[2]}${url.search}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
        body,
      });
    }
    if (isCompany && upstream.ok) await env.LIMITS.put(coKey, String(companies + 1), { expirationTtl: 30 * 86400 });
    const headers = new Headers(cors);
    headers.set('content-type', upstream.headers.get('content-type') || 'application/json');
    headers.set('X-Demo-Remaining', String(Math.max(0, perIp - ipCount - 1)));
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
