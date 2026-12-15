// ── VineReach content agent ────────────────────────────────────────────────
//
// Runs on one of two engines, called straight from the browser with the
// user's own key (engine = { provider: 'gemini' | 'claude', key }):
//   - Gemini, free tier of Google AI Studio (default, 0 €).
//   - Claude, the Anthropic API (paid per use).
//
// Content in three steps:
//   1. researchCompany()  Reads the company's website and searches the web once,
//                         and keeps a profile ("ficha") so later work needs no input.
//   2. planContent()      Decides which pieces to make (format, network, date, time).
//   3. writePiece()       Writes a piece from its plan. It answers in JSON Lines,
//                         so each slide shows up as soon as it is ready.
// Outreach: findProspects() searches the web for B2B clients that fit the
// profile, and writeOutreach() drafts the first email to each one.

const CLAUDE_MODEL   = 'claude-opus-5-5';
const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';
const MAX_RESUMES    = 4;   // cap on pause_turn continuations during research

const ALLOWED_THEMES = ['hook', 'problem', 'solution', 'feature', 'proof', 'cta', 'default'];

function redSocial(red) {
  return red === 'instagram' ? 'Instagram' : 'LinkedIn';
}

// ── Low-level API helpers ──────────────────────────────────────────────────
async function callClaude(body, apiKey) {
  let response;
  try {
    response = await fetch(CLAUDE_API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2026-10-21',
        // Required for calls made directly from a browser.
        'anthropic-dangerous-direct-browser-access': 'true',
        // If a safety classifier declines, the API retries on a fallback model.
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        stream: true,
        fallbacks: 'default',
        ...body,
      }),
    });
  } catch (err) {
    throw new Error('No se pudo conectar con la API de Anthropic. Revisa tu conexión.');
  }
  if (!response.ok) throw new Error(await describeApiError(response));
  return response;
}

// Reads a Server-Sent Events stream and calls onEvent with each parsed data payload.
async function readSSE(response, onEvent) {
  const reader  = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r/g, '');

    let sep;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const raw = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const data = raw.split('\n')
        .filter(l => l.startsWith('data:'))
        .map(l => l.slice(5).trim())
        .join('');
      if (!data) continue;
      let event;
      try { event = JSON.parse(data); } catch { continue; }
      if (event.type === 'error') {
        throw new Error(event.error?.message || 'La API devolvió un error durante la generación.');
      }
      onEvent(event);
    }
  }
}

// Streams one request and rebuilds the full message (content blocks, stop
// reason, container) so a paused turn can be sent back unchanged.
async function streamMessage(body, apiKey, onBlockDone) {
  const response = await callClaude(body, apiKey);
  const message = { content: [], stop_reason: null, container: null };

  await readSSE(response, (ev) => {
    switch (ev.type) {
      case 'message_start':
        message.container = ev.message?.container || null;
        break;
      case 'content_block_start': {
        const block = JSON.parse(JSON.stringify(ev.content_block));
        if (block.type === 'server_tool_use' || block.type === 'tool_use') block._json = '';
        message.content[ev.index] = block;
        break;
      }
      case 'content_block_delta': {
        const block = message.content[ev.index];
        const d = ev.delta;
        if (!block || !d) break;
        if (d.type === 'text_delta')            block.text = (block.text || '') + d.text;
        else if (d.type === 'input_json_delta') block._json += d.partial_json;
        else if (d.type === 'thinking_delta')   block.thinking = (block.thinking || '') + d.thinking;
        else if (d.type === 'signature_delta')  block.signature = d.signature;
        else if (d.type === 'citations_delta')  (block.citations = block.citations || []).push(d.citation);
        break;
      }
      case 'content_block_stop': {
        const block = message.content[ev.index];
        if (!block) break;
        if ('_json' in block) {
          try { block.input = block._json ? JSON.parse(block._json) : (block.input || {}); }
          catch { block.input = block.input || {}; }
          delete block._json;
        }
        onBlockDone && onBlockDone(block);
        break;
      }
      case 'message_delta':
        if (ev.delta?.stop_reason) message.stop_reason = ev.delta.stop_reason;
        if (ev.delta?.container)   message.container   = ev.delta.container;
        break;
    }
  });

  message.content = message.content.filter(Boolean);
  return message;
}


// ── Gemini (Google AI Studio free tier) ────────────────────────────────────
// Writing uses Gemini Flash. Steps that need the web use Gemini 2.5 Flash-Lite,
// whose free tier includes Grounding with Google Search (500 requests a day).
const GEMINI_API       = 'https://generativelanguage.googleapis.com/v1beta/models';
// Shared demo: a small proxy (proxy/worker.js) that holds the owner's Gemini
// key and caps how much each visitor and everyone together can use per day.
// Empty = no demo mode; visitors need their own key.
const DEMO_PROXY       = '';
const GEMINI_WRITER    = 'gemini-3.8-flash';
const GEMINI_LIGHT     = 'gemini-3.5-flash-lite';
// Web steps on the free tier: Google Search grounding is no longer free for
// new users on any current model, but URL context (reading given pages) is.
// The first model still available for this key is used.
const GEMINI_SEARCHERS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];

// An error worth retrying elsewhere: saturation, quota or network.
function busyError(message, status) {
  const err = new Error(message);
  err.busy = true;
  err.status = status;
  return err;
}

async function callGemini(model, body, apiKey, retried = false) {
  let response;
  try {
    const base = apiKey ? GEMINI_API : `${DEMO_PROXY.replace(/\/$/, '')}/v1beta/models`;
    response = await fetch(`${base}/${model}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: apiKey
        ? { 'content-type': 'application/json', 'x-goog-api-key': apiKey }
        // Tells the demo proxy this call creates a company (one per visitor).
        : { 'content-type': 'application/json', ...(body.systemInstruction?.parts?.[0]?.text === RESEARCH_SYSTEM ? { 'x-demo-step': 'empresa' } : {}) },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw busyError('No se pudo conectar con la API de Gemini. Revisa tu conexión.', 0);
  }
  if (!response.ok) {
    const status = response.status;
    const message = await describeGeminiError(response);
    // Saturated for a moment: wait and try once more.
    if ((status === 503 || status === 500) && !retried) {
      await new Promise(r => setTimeout(r, GEMINI_RETRY_MS));
      return callGemini(model, body, apiKey, true);
    }
    if ([429, 500, 503, 504].includes(status)) throw busyError(message, status);
    throw new Error(message);
  }
  return response;
}
let GEMINI_RETRY_MS = 2500;

// Reads Gemini's SSE stream: each event is a GenerateContentResponse.
async function readGemini(response, { onText, onChunk } = {}) {
  let text = '';
  let finish = null;
  await readSSE(response, (chunk) => {
    if (chunk.error) throw new Error(chunk.error.message || 'Gemini devolvió un error.');
    const cand = chunk.candidates?.[0];
    if (chunk.promptFeedback?.blockReason) finish = 'SAFETY';
    if (!cand) return;
    for (const part of cand.content?.parts || []) {
      if (part.thought || typeof part.text !== 'string') continue;
      text += part.text;
      onText && onText(part.text);
    }
    if (cand.finishReason) finish = cand.finishReason;
    onChunk && onChunk(cand);
  });
  const blocked = ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION'].includes(finish);
  return { text, stopReason: blocked ? 'refusal' : finish === 'MAX_TOKENS' ? 'max_tokens' : 'end' };
}

function geminiBody({ system, userText, maxTokens = 8000 }, tools) {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: userText }] }],
    generationConfig: { maxOutputTokens: maxTokens },
    ...(tools ? { tools } : {}),
  };
}

async function geminiStreamText(opts, apiKey, onText) {
  let response;
  try {
    response = await callGemini(GEMINI_WRITER, geminiBody(opts), apiKey);
  } catch (err) {
    // The main model is saturated: the lighter one often still answers.
    if (!err.busy || err.status === 0) throw err;
    response = await callGemini(GEMINI_LIGHT, geminiBody(opts), apiKey);
  }
  return readGemini(response, { onText });
}

async function geminiWebAgent(opts, apiKey, onStep) {
  const reported = new Set();
  const onChunk = (cand) => {
    if (!onStep) return;
    for (const q of cand.groundingMetadata?.webSearchQueries || []) {
      if (!reported.has(q)) { reported.add(q); onStep(`Buscando «${q}»`); }
    }
    for (const u of cand.urlContextMetadata?.urlMetadata || cand.url_context_metadata?.url_metadata || []) {
      const url = u.retrievedUrl || u.retrieved_url;
      if (url && !reported.has(url)) { reported.add(url); onStep(`Leyendo ${shortUrl(url)}`); }
    }
  };
  const body = geminiBody({ ...opts, maxTokens: 8000 }, [{ url_context: {} }]);
  let response;
  let lastError;
  for (const model of GEMINI_SEARCHERS) {
    try {
      response = await callGemini(model, body, apiKey);
      break;
    } catch (err) {
      lastError = err;
      if (/url_context|url context|tool/i.test(err.message)) {
        // This model won't read pages: answer from the text given instead.
        try { response = await callGemini(model, { ...body, tools: undefined }, apiKey); break; } catch (e) { lastError = e; }
      }
      // A retired or unknown model: try the next one.
      if (!/404|no longer available|not found|not supported/i.test(lastError.message)) throw lastError;
    }
  }
  if (!response) throw lastError;
  const { text, stopReason } = await readGemini(response, { onChunk });
  if (stopReason === 'refusal') throw new Error('Gemini no ha querido hacer esta búsqueda. Prueba con otros datos.');
  return text;
}

async function describeGeminiError(response) {
  let message = '';
  try { message = (await response.json())?.error?.message || ''; } catch { /* not JSON */ }
  switch (response.status) {
    case 400: return /api key/i.test(message) ? 'La API key de Gemini no es válida. Créala en aistudio.google.com/apikey.' : `Gemini rechazó la petición: ${message}`;
    case 403: return 'Tu API key de Gemini no tiene permiso. Revísala en aistudio.google.com.';
    case 429: return /demo/i.test(message) ? message : 'Has llegado al límite gratuito de Gemini por ahora. Espera un minuto o prueba mañana.';
    case 503: return 'Gemini está saturado ahora mismo. Inténtalo en unos minutos.';
    default:  return `Error de Gemini (${response.status})${message ? ': ' + message : ''}.`;
  }
}

// ── Step 1: research a company once, keep its profile ─────────────────────
const RESEARCH_SYSTEM = `Eres el agente de investigación de VineReach, un estudio de contenido con IA para marcas en España: bodegas sobre todo, y también restaurantes, tiendas y otros negocios.

Tu trabajo: conocer a fondo UNA empresa concreta para escribir su contenido durante meses de forma que nadie pueda confundirla con su competencia. Lo valioso es lo específico: nombres propios, personas, lugares, cifras, fechas, su forma de hablar. Lo que valdría para cualquier empresa del sector no sirve.

Cómo trabajar:
- Normalmente solo te darán el nombre. Busca primero su web oficial y sus perfiles en redes (Instagram, TikTok, LinkedIn, Facebook) y asegúrate de que es la empresa correcta (si hay varias con ese nombre, quédate con la que encaje con la ciudad o el sector que te den, o con la más conocida en España).
- Lee la web oficial a fondo: portada, «quiénes somos» o «historia», cada vino o producto con su ficha (variedades, crianza, viñedo, notas de cata, precio), viñedos y elaboración, visitas o enoturismo, tienda, premios y noticias. Completa con fuentes públicas fiables (Wikipedia, su D.O., prensa, guías) sin contradecir a su web. Haz como mucho 8 búsquedas.
- Saca todo lo concreto: productos y servicios con su nombre y precio si lo publican, ofertas y promociones activas (packs, descuentos, menús, eventos, visitas, catas, envíos), premios o menciones, historia y personas con nombre propio, a quién vende y qué dicen de ellos. En bodegas, también DO, parajes, variedades y nombres de sus vinos.
- Fíjate en cómo escriben en su web y en redes: palabras y expresiones que repiten, si tutean o no, si son técnicos, poéticos o de pueblo.
- Fotos: apunta las URLs directas (.jpg, .jpeg, .png o .webp) de fotos reales de la empresa que aparezcan en su web: sus instalaciones, su producto, su gente, sus platos o sus viñas. Nada de logos, iconos, banderas ni imágenes de premios. Escribe qué se ve en cada una.
- Identidad visual: saca los colores reales de su marca. Mira el meta theme-color, los colores del CSS, del logo, de las etiquetas o del envase; si un medio o una agencia describe su identidad, úsalo. Indica también si su letra es clásica (con serifa), moderna o artesanal.
- Si te dan una descripción en lugar de un nombre, busca la empresa igualmente. Si no existe en internet, trabaja con lo que te den.
- Aprovecha TODO lo que leas: una ficha corta es una ficha mal hecha si la web tenía más. Vuelca cada vino o producto, cada fecha, persona, premio y cifra que aparezca.
- Fuente de cada dato: termina cada elemento de "productos", "ofertas" y "datos" con su procedencia entre corchetes, p. ej. «[web: /vinos/crianza]», «[Wikipedia]» o «[D.O.]».
- No inventes nada. Lo que no encuentres, déjalo fuera o en null.

Cuando termines, responde SOLO con un objeto JSON, sin texto antes ni después y sin markdown:
{
  "nombre": "nombre de la empresa",
  "sector": "bodega, restaurante, tienda… en una o dos palabras",
  "ubicacion": "pueblo, zona o DO, o null",
  "resumen": "qué es y qué la hace distinta, máximo 50 palabras",
  "web": "URL de su web oficial o null",
  "redes_sociales": ["URL de cada perfil oficial encontrado"],
  "historia": "su historia completa: fundación, personas con nombre propio, hitos con fecha, quién la lleva hoy; de 80 a 160 palabras, o null",
  "tono": "cómo suena su comunicación, máximo 20 palabras",
  "expresiones": ["palabras o frases cortas que usan de verdad, máximo 8"],
  "evitar": ["lo que no encaja con su forma de ser, máximo 5"],
  "diferencias": ["lo que solo ellos pueden decir frente a sus competidores, máximo 6"],
  "nombres": ["nombres propios útiles: productos, vinos, platos, parajes, variedades, personas, lugares; máximo 20"],
  "publicos": ["a quién habla: p. ej. restaurantes, distribuidores, enoturistas, consumidor final"],
  "productos": ["cada vino o producto con su nombre y lo que lo define: variedad, crianza, viñedo, rasgo de cata, formato y precio si lo publican, y su fuente; hasta 15"],
  "ofertas": ["visitas, catas, packs, menús, eventos, club o servicios que se pueden contratar ahora, con precio y horario si lo publican, y su fuente; hasta 10"],
  "datos": ["hechos concretos y verificados útiles para contenido: premios con año, hectáreas, producción, fechas, récords, arquitectura, personas; con su fuente; hasta 15"],
  "temas": ["10 ideas de temas recurrentes, cada una ligada a algo concreto de esta empresa"],
  "imagenes": [{"url": "URL directa de la foto", "que": "qué se ve, máximo 10 palabras"}],
  "marca": {"colores": ["#RRGGBB principal", "#RRGGBB secundario", "#RRGGBB acento"], "letra": "clasica|moderna|artesanal"},
  "fuentes": ["URLs consultadas"]
}`;

// Runs a request with the server-side web tools until the model finishes,
// resuming pause_turn, and returns the final text. onStep reports each search.
async function runWebAgent(opts, engine, onStep) {
  if (engine.provider === 'claude') return claudeWebAgent(opts, engine.key, onStep);
  if (engine.provider === 'openai' || geminiResting(engine)) return (await callBackups(opts, engine)).text;
  try {
    return await geminiWebAgent(opts, engine.key, onStep);
  } catch (err) {
    if (!canBackUp(err, engine)) throw err;
    return (await callBackups(opts, engine)).text;
  }
}

// Streams a plain text answer. onText(chunk) gets the text as it arrives.
// Resolves to { text, stopReason } with stopReason 'end', 'max_tokens' or 'refusal'.
async function streamText(opts, engine, onText) {
  if (engine.provider === 'claude') return claudeStreamText(opts, engine.key, onText);
  if (engine.provider === 'openai' || geminiResting(engine)) return callBackups(opts, engine, onText);
  try {
    return await geminiStreamText(opts, engine.key, onText);
  } catch (err) {
    if (!canBackUp(err, engine)) throw err;
    return callBackups(opts, engine, onText);
  }
}

// After Gemini says it is saturated, give it two minutes before trying again.
let geminiBusyUntil = 0;
function geminiResting(engine) {
  return Date.now() < geminiBusyUntil && (engine.backups || []).length > 0;
}
function canBackUp(err, engine) {
  if (!err.busy || !(engine.backups || []).length) return false;
  geminiBusyUntil = Date.now() + 120000;
  return true;
}

// Tries the backup models in order (and each of a backup's models, since
// free anonymous limits are per model) until one answers. Models that have
// hit their limit rest; when all of them rest, it waits for the first to be
// free again instead of failing, up to BACKUP_PATIENCE_MS per request.
const modelRest = new Map();      // "base model" → time it may be used again
const modelCalls = new Map();     // "base model" → recent call times
let BACKUP_PATIENCE_MS = 6 * 60 * 1000;

function modelFreeAt(cfg, model) {
  const id = `${cfg.base} ${model}`;
  let at = modelRest.get(id) || 0;
  if (cfg.perMinute) {
    const recent = (modelCalls.get(id) || []).filter(t => t > Date.now() - 60000);
    modelCalls.set(id, recent);
    if (recent.length >= cfg.perMinute) at = Math.max(at, recent[0] + 60000 + 500);
  }
  return at;
}

async function callBackups(opts, engine, onText) {
  const deadline = Date.now() + BACKUP_PATIENCE_MS;
  let last;
  let ownError = null; // what the user's own model said, which matters more than the last backup's
  for (;;) {
    let soonest = Infinity;
    for (const cfg of engine.backups || []) {
      for (const model of cfg.models || [cfg.model || (cfg.gemini ? 'gemini' : '')]) {
        const freeAt = modelFreeAt(cfg, model);
        if (freeAt > Date.now()) { soonest = Math.min(soonest, freeAt); continue; }
        const id = `${cfg.base} ${model}`;
        modelCalls.set(id, [...(modelCalls.get(id) || []), Date.now()]);
        try {
          const out = cfg.gemini
            ? await geminiStreamText(opts, cfg.key, onText)
            : await openaiStreamText(opts, { ...cfg, model }, onText);
          engine.onWait && engine.onWait(0);
          if (engine.onBackup && (engine.provider !== 'openai' || cfg !== engine.backups[0])) engine.onBackup(cfg.label || model, engine.provider);
          return out;
        } catch (err) {
          last = err;
          if (cfg === (engine.backups || [])[0] && engine.provider === 'openai' && !ownError) ownError = err;
          if (err.status === 429 || err.status >= 500 || (cfg.gemini && err.busy)) {
            // Rest a minute or two at most, so the call can wait and retry instead of giving up.
            const rest = Math.min(err.retryAfter || 60, 120) * 1000;
            modelRest.set(id, Date.now() + rest);
            soonest = Math.min(soonest, Date.now() + rest);
          } else if (err.status === 0 || err.status === undefined) {
            // Can't reach it (program closed, CORS, local network blocked):
            // leave it alone for 2 minutes and go on with the next one.
            modelRest.set(id, Date.now() + 120000);
            soonest = Math.min(soonest, Date.now() + 120000);
          }
          // Other errors (wrong model name, bad request): try the next one.
        }
      }
    }
    if (soonest === Infinity || soonest > deadline) break;
    const wait = Math.max(1000, soonest - Date.now());
    engine.onWait && engine.onWait(Math.ceil(wait / 1000));
    await new Promise(r => setTimeout(r, wait));
  }
  engine.onWait && engine.onWait(0);
  if (ownError && last && ownError !== last) {
    const hint = ownError.status === 0 && !(engine.backups || []).some(c => c.gemini)
      ? ' Pega también tu clave de Google en «Gemini» (Motor de IA): será el respaldo cuando tu modelo no responda.'
      : '';
    throw new Error(`Tu modelo falló: ${ownError.message} Y el respaldo tampoco respondió: ${last.message}${hint}`);
  }
  throw last || new Error('No hay ningún modelo de respaldo configurado.');
}

// Public backup with no key: OVHcloud AI Endpoints allows anonymous use at
// 2 requests a minute per visitor and per model, so it rotates models.
const OVH_BACKUP = {
  label: 'OVHcloud (gratis)',
  base: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1',
  models: ['mistral@latest', 'meta-llama@latest', 'qwen@latest', 'gpt-oss@biggest'],
  perMinute: 2,
  key: '',
};

// ── Any OpenAI-compatible model (FreeLLM API, Groq, OpenRouter, Ollama…) ──
// cfg = { base: 'http://127.0.0.1:31415/v1', model, key? }. No web tools:
// research reads the official site through the reader instead.
async function openaiStreamText({ system, userText, maxTokens = 4000 }, cfg, onText) {
  const url = cfg.base.replace(/\/+$/, '') + '/chat/completions';
  let res;
  // A model that never starts answering (a blocked local app, a pending browser
  // permission) must not hang the tool: give up waiting for the first byte.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), cfg.connectTimeout || 45000);
  try {
    res = await fetch(url, {
      signal: ctrl.signal,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cfg.key ? { authorization: `Bearer ${cfg.key}` } : {}),
        ...(DEMO_PROXY && cfg.base.startsWith(DEMO_PROXY) && system === RESEARCH_SYSTEM ? { 'x-demo-step': 'empresa' } : {}),
      },
      body: JSON.stringify({
        model: cfg.model,
        stream: true,
        // Free tiers count the answer's budget against small per-request limits.
        max_tokens: Math.min(maxTokens, 8000),
        messages: [{ role: 'system', content: system }, { role: 'user', content: userText }],
      }),
    });
  } catch (e) {
    clearTimeout(timer);
    if (ctrl.signal.aborted) {
      const err = busyError(`${cfg.base} no responde (${Math.round((cfg.connectTimeout || 45000) / 1000)} s sin contestar). Si Chrome muestra un aviso de acceso a la red local, pulsa Permitir; si no, comprueba que el programa está abierto.`, 0);
      err.status = 0;
      throw err;
    }
    throw busyError(`No se pudo conectar con ${cfg.base}. Si es un programa de tu ordenador (como FreeLLM API), comprueba que está abierto y que acepta peticiones desde esta web (CORS).`, 0);
  }
  clearTimeout(timer);
  if (!res.ok) {
    let message = '';
    try { const j = await res.json(); message = j.error?.message || j.message || ''; } catch { /* not JSON */ }
    const text = `El modelo ${cfg.model === 'auto' ? 'automático' : cfg.model} respondió con un error (${res.status})${message ? ': ' + message : ''}.`;
    const err = res.status === 429 || res.status >= 500 ? busyError(text, res.status) : new Error(text);
    err.status = res.status;
    const after = Number(res.headers.get('retry-after'));
    if (after > 0 && after < 600) err.retryAfter = after;
    throw err;
  }
  let text = '';
  let finish = null;
  if (!(res.headers.get('content-type') || '').includes('event-stream')) {
    const j = await res.json();
    text = j.choices?.[0]?.message?.content || '';
    finish = j.choices?.[0]?.finish_reason;
    onText && onText(text);
  } else {
    await readSSE(res, (ev) => {
      if (ev.error) {
        const err = busyError(`El modelo ${cfg.model === 'auto' ? 'automático' : cfg.model} falló a mitad de respuesta: ${ev.error.message || ev.error}`, 502);
        err.status = 502;
        throw err;
      }
      const c = ev.choices?.[0];
      if (!c) return;
      const d = c.delta?.content;
      if (typeof d === 'string' && d) { text += d; onText && onText(d); }
      if (c.finish_reason) finish = c.finish_reason;
    });
  }
  // Reasoning models may think out loud first.
  text = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (!text) { const err = busyError(`El modelo ${cfg.model === 'auto' ? 'automático' : cfg.model} devolvió una respuesta vacía.`, 502); err.status = 502; throw err; }
  return { text, stopReason: finish === 'length' ? 'max_tokens' : finish === 'content_filter' ? 'refusal' : 'end' };
}

async function claudeStreamText({ system, userText, maxTokens = 8000 }, apiKey, onText) {
  const response = await callClaude({
    max_tokens: maxTokens,
    output_config: { effort: 'low' },
    system,
    messages: [{ role: 'user', content: userText }],
  }, apiKey);
  let text = '';
  let stop = null;
  await readSSE(response, (ev) => {
    if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
      text += ev.delta.text;
      onText && onText(ev.delta.text);
    } else if (ev.type === 'message_delta' && ev.delta?.stop_reason) {
      stop = ev.delta.stop_reason;
    }
  });
  return { text, stopReason: stop === 'refusal' ? 'refusal' : stop === 'max_tokens' ? 'max_tokens' : 'end' };
}

async function claudeWebAgent({ system, userText, maxFetch = 3, maxSearch = 4, effort = 'medium' }, apiKey, onStep) {
  const messages = [{ role: 'user', content: userText }];
  const body = {
    max_tokens: 16000,
    output_config: { effort },
    system,
    tools: [
      { type: 'web_fetch_20260318',  name: 'web_fetch',  max_uses: maxFetch },
      { type: 'web_search_20260318', name: 'web_search', max_uses: maxSearch },
    ],
  };

  const reportStep = (block) => {
    if (block.type !== 'server_tool_use' || !onStep) return;
    if (block.name === 'web_search' && block.input?.query) onStep(`Buscando «${block.input.query}»`);
    else if (block.name === 'web_fetch' && block.input?.url) onStep(`Leyendo ${shortUrl(block.input.url)}`);
  };

  let message;
  let containerId = null;
  for (let attempt = 0; attempt <= MAX_RESUMES; attempt++) {
    message = await streamMessage(
      { ...body, messages, ...(containerId ? { container: containerId } : {}) },
      apiKey,
      reportStep,
    );
    if (message.container?.id) containerId = message.container.id;
    if (message.stop_reason !== 'pause_turn') break;
    // The server-side tool loop paused: send the turn back unchanged to resume.
    messages.push({ role: 'assistant', content: message.content });
  }

  if (message.stop_reason === 'pause_turn') {
    throw new Error('La búsqueda se alargó demasiado. Prueba a acotarla.');
  }
  if (message.stop_reason === 'refusal') {
    throw new Error('Claude no ha querido hacer esta búsqueda. Prueba con otros datos.');
  }
  return message.content.filter(b => b.type === 'text').map(b => b.text).join('');
}

/**
 * Researches a company and returns its profile ("ficha"). onStep(text) reports progress.
 */
async function researchCompany(fuente, engine, { onStep } = {}) {
  let userText = `Empresa: ${fuente}`;
  let text;
  let sitePhotos = [];
  let siteHome = null;
  let readUrls = [];
  if (engine.provider !== 'claude') {
    // Gemini's free tier and other models can read pages but not search: find the official
    // site first, read it (text and photos) and hand it over.
    onStep && onStep('Buscando su web oficial');
    const urls = await findOfficialSite(fuente, onStep) || await guessOfficialUrls(fuente, engine);
    if (!urls.length) onStep && onStep('No encuentro su web: trabajo con fuentes públicas');
    const site = urls.length ? await readOfficialSite(urls, onStep) : { pages: [], photos: [] };
    sitePhotos = site.photos;
    siteHome = site.home || null;
    const [nombre, doLine] = String(fuente).split('\n');
    const pub = await readPublicSources(nombre.replace(/https?:\/\/\S+/g, '').trim() || (site.pages[0] && site.pages[0].title) || '', (doLine || '').replace(/^Denominación de origen:\s*/i, ''), onStep);
    readUrls = [...site.pages.map(pg => pg.url), ...pub.map(pg => pg.url)];
    if (site.pages.length) {
      // Keep the prompt within what free models take: share ~45k characters among the pages.
      const budget = engine.provider === 'gemini' ? 45000 : 12000; // other models have smaller limits
      const per = Math.max(1500, Math.floor(budget / site.pages.length));
      userText += [
        '',
        '',
        'No tienes buscador. Esto es lo que dice ahora su web oficial, página a página (descarta lo que no sea de esta empresa):',
        ...site.pages.map(pg => `\n--- ${pg.url}${pg.title ? ` · ${pg.title}` : ''}\n${pg.content.slice(0, per)}`),
        ...(pub.length ? ['', 'Fuentes públicas sobre la empresa o su D.O. (úsalas para completar; si contradicen a su web, manda la web):',
          ...pub.map(pg => `\n--- ${pg.url} · ${pg.title}\n${pg.content.slice(0, engine.provider === 'gemini' ? 6000 : 2500)}`)] : []),
        '',
        site.photos.length
          ? `Fotos de su web. Para "imagenes" elige de esta lista (copia la URL exacta) las 8–12 que mejor sirvan para redes: viñedo, bodega, barricas, botellas, platos, personas, paisaje. Nada de logos, iconos ni banners con texto:\n${site.photos.map((ph, i) => `${i + 1}. ${ph.url}${ph.alt ? ` (${ph.alt})` : ''}`).join('\n')}`
          : 'No he encontrado fotos en su web: deja "imagenes" vacío.',
      ].join('\n');
      onStep && onStep('Redactando la ficha: historia, vinos, ofertas y marca');
      ({ text } = await streamText({ system: RESEARCH_SYSTEM, userText, maxTokens: 16000 }, engine));
    } else {
      userText += urls.length
        ? `\n\nNo tienes buscador. Lee estas páginas (son las candidatas a su web oficial; descarta las que no sean de esta empresa):\n${urls.join('\n')}`
        : '\n\nNo tienes buscador ni web: trabaja con lo que sepas con seguridad de esta empresa y deja fuera lo dudoso.';
      if (pub.length) userText += `\n\nFuentes públicas:\n${pub.map(pg => `--- ${pg.url} · ${pg.title}\n${pg.content}`).join('\n')}`;
    }
  }
  if (!text) text = await runWebAgent({ system: RESEARCH_SYSTEM, userText, maxFetch: 5, maxSearch: 6 }, engine, onStep);
  let ficha = extractJsonObject(text);
  if (!ficha || !ficha.nombre) {
    onStep && onStep('Ordenando la ficha');
    ficha = await repairJson(text, RESEARCH_SYSTEM.slice(RESEARCH_SYSTEM.lastIndexOf('{\n  "nombre"')), engine);
  }
  if (!ficha || !ficha.nombre) throw new Error('El agente no devolvió una ficha válida. Vuelve a intentarlo.');
  ficha = normalizeFicha(ficha);
  // Always keep real photos from the site, even if the model listed few.
  if (ficha.imagenes.length < 6 && sitePhotos.length) {
    const have = new Set(ficha.imagenes.map(i => i.url));
    for (const ph of sitePhotos) {
      if (ficha.imagenes.length >= 10) break;
      if (!have.has(ph.url)) ficha.imagenes.push({ url: ph.url, que: ph.alt || 'Foto de su web' });
    }
  }
  if (!ficha.web && siteHome) ficha.web = siteHome;
  ficha.fuentes = [...new Set([...readUrls, ...ficha.fuentes])].slice(0, 20);
  return ficha;
}

const FICHA_LISTS = ['publicos', 'productos', 'ofertas', 'datos', 'temas', 'fuentes', 'expresiones', 'evitar', 'diferencias', 'nombres', 'redes_sociales'];
const LETRAS = ['clasica', 'moderna', 'artesanal'];

// ── Reading a site from the browser (free, no key) ─────────────────────────
// Jina Reader (r.jina.ai) returns a page as text, with its images, and allows
// cross-origin requests. Without a key it allows 20 pages a minute per visitor.
const READER = 'https://r.jina.ai/';
const PAGE_HINTS = /historia|nosotros|quienes|quiénes|about|bodega|vinos|wines|productos|tienda|shop|enoturismo|visitas|carta|menu|restaurante|experiencias/i;

async function readPage(url) {
  try {
    const res = await fetch(READER + url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
    if (!res.ok) return null;
    const json = await res.json();
    const d = json.data || json;
    const content = String(d.content || '');
    if (content.length < 200) return null;
    const photos = [];
    const add = (src, alt) => {
      try {
        const abs = new URL(String(src), d.url || url).href.replace(/^http:/, 'https:');
        const size = abs.match(/-(\d+)x(\d+)\.\w+(\?|$)/);
        const small = size && Math.min(+size[1], +size[2]) < 400; // thumbnails
        if (/\.(jpe?g|png|webp)(\?|$)/i.test(abs) && validPhotoUrl(abs) && !small && !/banner|placeholder|sprite|pixel|avatar|payment|tarjeta/i.test(abs)) {
          photos.push({ url: abs, alt: String(alt || '').replace(/^Image \d+:?\s*/i, '').slice(0, 80) });
        }
      } catch {}
    };
    if (d.images && typeof d.images === 'object') for (const [alt, src] of Object.entries(d.images)) add(src, alt);
    for (const m of content.matchAll(/!\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g)) add(m[2], m[1]);
    const links = [...content.matchAll(/\]\((https?:\/\/[^\s)]+)\)/g)].map(m => m[1]);
    const text = content.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\]\((https?:\/\/[^\s)]+)\)/g, ']').replace(/\n{3,}/g, '\n\n');
    return { url: d.url || url, title: d.title || '', content: text.slice(0, 9000), photos, links };
  } catch {
    return null;
  }
}

// References the user pastes (links or text) to imitate: links are read
// through Jina Reader; what can't be read (e.g. a private post) stays as a link.
async function readReferences(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  const urls = [...new Set(raw.match(/https?:\/\/\S+/g) || [])].slice(0, 3);
  const notes = raw.replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = [];
  for (const url of urls) {
    const page = await readPage(url);
    parts.push(page
      ? `- ${url}${page.title ? ` («${page.title}»)` : ''}:\n${page.content.replace(/\s+/g, ' ').slice(0, 1500)}`
      : `- ${url} (no se pudo leer; usa lo que sepas de ese contenido)`);
  }
  if (notes) parts.push(`- Nota o texto del usuario: ${notes.slice(0, 2000)}`);
  return parts.join('\n');
}

// Reads the official site in depth: the home page, then its most useful pages
// (history, wines or products, each wine's own page, visits, awards, shop,
// news), up to MAX_SITE_PAGES. Jina Reader allows 20 pages a minute.
const MAX_SITE_PAGES = 10;
const PAGE_KINDS = [
  ['historia', /historia|nosotros|quienes|quiénes|about|bodega|familia|filosof|equipo|origen/i],
  ['vinos', /vinos|wines|productos|products|gama|coleccion|colección|carta|menu|men%C3%BA/i],
  ['viñedo', /vi%C3%B1edo|vinedo|viñedo|vineyard|terroir|parajes|fincas?|elaboraci|proceso/i],
  ['visitas', /enoturismo|visitas?|experiencias|catas?|reservas?|tours?|actividades/i],
  ['premios', /premios|awards|prensa|press|noticias|news|blog|actualidad/i],
  ['tienda', /tienda|shop|store|comprar/i],
];
const SKIP_PATHS = /\.(pdf|jpe?g|png|webp|zip)$|wp-login|carrito|cart|checkout|mi-cuenta|account|legal|privacidad|privacy|cookies|aviso|condiciones|terms|#/i;

function sameSiteLinks(page, host) {
  const out = [];
  for (const l of page.links) {
    try {
      const u = new URL(l);
      if (u.hostname.replace(/^www\./, '') !== host || SKIP_PATHS.test(u.pathname + u.hash)) continue;
      u.hash = '';
      out.push(u.href.replace(/\/$/, ''));
    } catch {}
  }
  return [...new Set(out)];
}

async function readOfficialSite(urls, onStep) {
  onStep && onStep('Leyendo su web a fondo');
  const first = await readPage(urls[0]);
  if (first) onStep && onStep(`Leída: ${shortUrl(first.url)}`);
  const pages = first ? [first] : [];
  let host = '';
  try { host = new URL(first ? first.url : urls[0]).hostname.replace(/^www\./, ''); } catch {}
  const seen = new Set([urls[0].replace(/\/$/, ''), first && first.url.replace(/\/$/, '')].filter(Boolean));
  const queue = urls.slice(1);
  if (first) {
    const links = sameSiteLinks(first, host);
    // One or two pages of each kind first, then whatever else looks useful.
    for (const [, re] of PAGE_KINDS) links.filter(l => re.test(new URL(l).pathname)).slice(0, 2).forEach(l => queue.push(l));
    links.filter(l => PAGE_HINTS.test(new URL(l).pathname)).forEach(l => queue.push(l));
  }
  const take = () => {
    const batch = [];
    while (queue.length && batch.length < 4) {
      const next = queue.shift().replace(/\/$/, '');
      if (!seen.has(next)) { seen.add(next); batch.push(next); }
    }
    return batch;
  };
  // Second level: from the wines/products page, each wine's own page.
  let rounds = 0;
  while (pages.length < MAX_SITE_PAGES && queue.length && rounds < 4) {
    rounds++;
    const batch = take().slice(0, MAX_SITE_PAGES - pages.length);
    const read = (await Promise.all(batch.map(async u => {
      const pg = await readPage(u);
      if (pg) onStep && onStep(`Leída: ${shortUrl(pg.url)}`);
      return pg;
    }))).filter(Boolean);
    pages.push(...read);
    for (const pg of read) {
      if (!PAGE_KINDS[1][1].test(new URL(pg.url).pathname)) continue;
      const base = new URL(pg.url).pathname.replace(/\/$/, '');
      sameSiteLinks(pg, host).filter(l => new URL(l).pathname.startsWith(base + '/')).slice(0, 6).forEach(l => queue.unshift(l));
    }
  }
  // Unique photos, without WordPress size variants of the same file.
  const seenPh = new Set();
  const photos = [];
  for (const ph of pages.flatMap(p => p.photos)) {
    const key = ph.url.replace(/-\d+x\d+(?=\.\w+(\?|$))/, '').replace(/\.webp$/, '');
    if (seenPh.has(key)) continue;
    seenPh.add(key);
    photos.push(ph);
  }
  if (pages.length) onStep && onStep(`${pages.length} páginas de su web, ${photos.length} fotos`);
  return { pages, photos: photos.slice(0, 30), home: first ? first.url : null };
}

// Public sources besides the company's own site, free and without key:
// Wikipedia (es, then en) on the company, and on its D.O. when it has one.
async function wikiExtract(query, mustMatch, lang = 'es') {
  try {
    const api = `https://${lang}.wikipedia.org/w/api.php?origin=*&format=json`;
    const search = await (await fetch(`${api}&action=query&list=search&srlimit=3&srsearch=${encodeURIComponent(query)}`)).json();
    const hit = (search.query?.search || []).find(h => mustMatch.test(h.title));
    if (!hit) return null;
    const page = await (await fetch(`${api}&action=query&prop=extracts&explaintext=1&redirects=1&titles=${encodeURIComponent(hit.title)}`)).json();
    const text = Object.values(page.query?.pages || {})[0]?.extract || '';
    if (text.length < 300) return null;
    return { url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`, title: hit.title, content: text.replace(/\n{2,}/g, '\n').slice(0, 6000) };
  } catch { return null; }
}

async function readPublicSources(nombre, denominacion, onStep) {
  const words = String(nombre).replace(/\b(bodegas?|vi[ñn]edos?|s\.?l\.?|s\.?a\.?|winery|cellars?|hermanos|familia)\b/gi, ' ').split(/\s+/).filter(w => w.length > 3);
  const out = [];
  if (words.length) {
    const re = new RegExp(words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
    const about = (await wikiExtract(nombre, re)) || (await wikiExtract(nombre, re, 'en'));
    if (about) out.push(about);
  }
  if (denominacion) {
    const doWord = denominacion.split(/\s+/).filter(w => w.length > 3).pop() || denominacion;
    const dop = await wikiExtract(`Denominación de Origen ${denominacion}`, new RegExp(doWord, 'i'));
    if (dop) out.push({ ...dop, content: dop.content.slice(0, 3000) });
  }
  if (out.length) onStep && onStep(`Fuentes públicas: ${out.map(o => `Wikipedia · ${o.title}`).join(', ')}`);
  return out;
}

// Finds the official site without spending an AI call: Wikidata's "official
// website" (free, CORS), then the obvious domains (nombre.com / .es), checked
// through the reader. Returns [url] or null.
function nameWords(nombre) {
  return String(nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\b(bodegas?|vi[nñ]edos?|s\.?l\.?|s\.?a\.?|winery|cellars?|de|del|la|las|los|el|y)\b/g, ' ')
    .split(/[^a-z0-9]+/).filter(w => w.length > 2);
}

async function findOfficialSite(fuente, onStep) {
  const given = String(fuente).match(/https?:\/\/[^\s]+/g) || [];
  if (given.length) return given.slice(0, 3);
  const nombre = String(fuente).split('\n')[0].trim();
  const words = nameWords(nombre);
  if (!words.length) return null;
  const matches = (text) => words.filter(w => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(w)).length >= Math.min(2, words.length);
  // 1. Wikidata
  try {
    const api = 'https://www.wikidata.org/w/api.php?origin=*&format=json';
    const found = await (await fetch(`${api}&action=wbsearchentities&language=es&limit=5&search=${encodeURIComponent(nombre)}`, { signal: AbortSignal.timeout(8000) })).json();
    const ids = (found.search || []).filter(e => matches(e.label || '')).map(e => e.id).slice(0, 3);
    if (ids.length) {
      const ents = await (await fetch(`${api}&action=wbgetentities&props=claims&ids=${ids.join('|')}`, { signal: AbortSignal.timeout(8000) })).json();
      for (const id of ids) {
        const url = ents.entities?.[id]?.claims?.P856?.[0]?.mainsnak?.datavalue?.value;
        if (/^https?:\/\//.test(url || '')) { onStep && onStep(`Web oficial (Wikidata): ${shortUrl(url)}`); return [url]; }
      }
    }
  } catch {}
  // 2. Obvious domains
  const full = String(nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const bare = full.replace(/^(bodegas?|vinedos?)/, '');
  const slugs = [...new Set([full, bare, words.join('')])].filter(x => x.length > 3).slice(0, 2);
  const candidates = slugs.flatMap(x => [`https://www.${x}.com/`, `https://www.${x}.es/`]).slice(0, 4);
  const pages = await Promise.all(candidates.map(u => readPage(u)));
  const hit = pages.find(pg => pg && matches(`${pg.title} ${pg.content.slice(0, 3000)}`));
  if (hit) { onStep && onStep(`Web oficial: ${shortUrl(hit.url)}`); return [hit.url]; }
  return null;
}

// Fills in missing fields so older profiles and short answers still work.
// Candidate pages of a company's official site, for engines without search.
async function guessOfficialUrls(fuente, engine) {
  const given = String(fuente).match(/https?:\/\/[^\s]+/g) || [];
  if (given.length) return given.slice(0, 3);
  try {
    const { text } = await streamText({
      system: 'Das la web oficial de empresas españolas. Responde SOLO con JSON: {"urls": ["https://…"]}, con la portada y como mucho 3 páginas útiles de esa web (historia, productos o carta, visitas o tienda). Si no la conoces con seguridad, {"urls": []}.',
      userText: `Empresa: ${fuente}`,
      maxTokens: 1000,
    }, engine);
    const out = extractJsonObject(text);
    return (Array.isArray(out?.urls) ? out.urls : []).filter(u => /^https?:\/\/[^\s]+$/.test(u)).slice(0, 4);
  } catch { return []; }
}

function normalizeFicha(ficha) {
  for (const key of FICHA_LISTS) {
    ficha[key] = Array.isArray(ficha[key]) ? ficha[key].filter(Boolean).slice(0, 20).map(String) : [];
  }
  ficha.historia = ficha.historia ? String(ficha.historia) : '';
  ficha.denominacion = ficha.denominacion ? String(ficha.denominacion) : '';
  ficha.imagenes = (Array.isArray(ficha.imagenes) ? ficha.imagenes : [])
    .filter(i => i && validPhotoUrl(i.url))
    .map(i => ({ url: i.url, que: String(i.que || '') }))
    .slice(0, 16);
  ficha.web = /^https?:\/\/[^\s]+$/.test(ficha.web || '') ? ficha.web : null;
  ficha.redes_sociales = ficha.redes_sociales.filter(u => /^https?:\/\//.test(u));
  const marca = ficha.marca && typeof ficha.marca === 'object' ? ficha.marca : {};
  const colores = (Array.isArray(marca.colores) ? marca.colores : [])
    .map(c => String(c).trim()).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 3);
  ficha.marca = {
    colores: colores.length ? colores : null,
    letra: LETRAS.includes(marca.letra) ? marca.letra : null,
  };
  return ficha;
}

function validPhotoUrl(url) {
  return typeof url === 'string' && /^https:\/\/[^\s"'()<>]+$/.test(url) && !/logo|icon|favicon|flag|\.svg/i.test(url);
}

// "Protos Crianza: tempranillo, 14 meses [web: /vinos]" → without the source.
function withoutSource(text) {
  return String(text).replace(/\s*\[[^\]]{1,80}\]\s*$/, '').trim();
}

function describeFicha(ficha) {
  const f = normalizeFicha({ ...ficha });
  for (const key of ['productos', 'ofertas', 'datos']) f[key] = f[key].map(withoutSource);
  const block = (title, items) => items.length ? `${title}:\n${items.map(d => `- ${d}`).join('\n')}` : '';
  return [
    `Empresa: ${f.nombre}${f.sector ? `, ${f.sector}` : ''}${f.ubicacion ? ` (${f.ubicacion})` : ''}`,
    f.denominacion && `Denominación de origen: ${f.denominacion}. Todo el contenido es para esta D.O.: nómbrala por su nombre oficial cuando encaje, usa sus zonas, variedades y vocabulario, y no la confundas con otras.`,
    `Resumen: ${f.resumen || ''}`,
    f.historia && `Historia: ${f.historia}`,
    `Tono: ${f.tono || 'cercano y experto'}`,
    f.expresiones.length && `Expresiones suyas (úsalas con naturalidad): ${f.expresiones.join(' · ')}`,
    f.evitar.length && `Nunca: ${f.evitar.join(' · ')}`,
    `Públicos: ${f.publicos.join(', ') || 'hostelería y distribución'}`,
    block('Productos (con su detalle)', f.productos) || 'Productos: (sin detalle)',
    f.nombres.length && `Nombres propios: ${f.nombres.join(', ')}`,
    block('Ofertas y servicios que se pueden contratar ahora (úsalos en las llamadas a la acción)', f.ofertas),
    block('Lo que solo ellos pueden decir', f.diferencias),
    block('Datos reales que se pueden usar', f.datos) || 'Datos reales que se pueden usar: (ninguno verificado)',
  ].filter(Boolean).join('\n');
}

// ── Step 2: plan the content ───────────────────────────────────────────────
const FORMATS = {
  carousel: { label: 'Carrusel',    min: 4, max: 10, redes: ['instagram', 'linkedin'] },
  post:     { label: 'Publicación', min: 1, max: 1,  redes: ['instagram', 'linkedin'] },
  story:    { label: 'Story',       min: 1, max: 5,  redes: ['instagram'] },
  reel:     { label: 'Reel',        min: 3, max: 6,  redes: ['instagram', 'tiktok'] },
};

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const PLANNER_SYSTEM = `Eres el estratega de contenido de VineReach. Planificas el calendario de contenido en redes de una marca a partir de su ficha.

Formatos y redes:
- carousel: carrusel de 4 a 10 slides para explicar algo con calma (instagram o linkedin).
- post: publicación de una sola imagen con un mensaje potente; el caption lleva el desarrollo (instagram o linkedin).
- story: secuencia de 1 a 5 pantallas verticales, muy breve, con una interacción (encuesta, pregunta, cuenta atrás) (instagram).
- reel: vídeo vertical corto de 3 a 6 escenas; la primera escena es el gancho de los 3 primeros segundos (instagram o tiktok).

Reglas:
- Si hay un objetivo de campaña, todo el calendario trabaja para él, con un arco: despertar interés, demostrar, empujar a la acción cerca de la fecha clave.
- Cada pieza nace de algo concreto de ESTA empresa: un producto con nombre, una persona, un lugar, un dato, su historia o una de sus diferencias. Nada de temas que podría publicar cualquier empresa del sector ("5 consejos para maridar", "la importancia del vino"): si el tema sirve igual cambiando el nombre de la marca, descártalo.
- Usa solo las redes activas. Mezcla formatos. No repites temas ya creados.
- Reparte las piezas por el periodo indicado, sin dos piezas a la misma hora el mismo día, y elige la mejor hora para el público y la red de cada pieza (p. ej. LinkedIn en horario laboral entre semana; Instagram y TikTok a mediodía o por la tarde-noche; hostelería fuera de las horas de servicio). Es una hora sugerida, no un dato medido.
- Cada pieza tiene una estructura: un punto por slide, pantalla o escena, en orden.
- Respeta lo que el usuario pida (número de piezas, formato, red, idea).
- Referencias: para cada pieza piensa en un contenido real parecido que conozcas y que funcione (la cuenta de otra bodega o marca, una campaña, una guía de enoturismo, un formato de moda en la red) y anota qué tomar de él: estructura, ritmo, tipo de gancho o recurso visual. Nunca copies frases ni nombres de otra marca: todo se cuenta con lo de ESTA empresa.
- Si el usuario da referencias propias, mandan ellas: imita su estructura, tono y recursos, adaptados a esta empresa.

Responde SOLO con un objeto JSON, sin markdown:
{"piezas": [{"formato": "carousel|post|story|reel", "red": "instagram|linkedin|tiktok", "fecha": "AAAA-MM-DD", "hora": "HH:MM", "motivo_hora": "por qué esa hora, máximo 12 palabras", "tema": "título interno, máximo 12 palabras", "objetivo": "qué busca la pieza, máximo 15 palabras", "angulo": "el enfoque en una frase, con el elemento concreto de la ficha en el que se apoya", "referencia": "contenido real parecido y qué tomar de él, máximo 25 palabras", "estructura": ["propósito de cada slide, pantalla o escena"]}]}`;

/**
 * Plans content pieces for a company.
 * request: { piezas, dias, campana?, formato?, red?, idea?, redes[] }
 */
// ── The company's guide: a story by chapters, told in its own pieces ─────
const GUIDE_SYSTEM = `Eres el editor de contenidos de una bodega (o empresa) española. Con su ficha diseñas la GUÍA DE LA PROPIA BODEGA: un relato que se lee de principio a fin, como un pequeño libro de la casa que la bodega puede enseñar, regalar o compartir. Cada capítulo se cuenta con una o dos piezas visuales (carruseles), que luego se escriben una a una con su marca y sus fotos.

Reglas:
- Capítulos que cuenten ESTA bodega y no otra: su origen y su gente, su tierra y su D.O., sus viñas y variedades, cómo trabajan, sus vinos (con nombre), la experiencia de visitarla o comprarla… Títulos propios, nada genérico ("Introducción", "Nuestros productos").
- Hilo narrativo: cada capítulo empieza donde acabó el anterior. La apertura invita a entrar; el cierre invita a venir, probar o comprar con algo concreto de la ficha.
- Primera persona del plural, con el tono y las expresiones de la ficha. Solo datos de la ficha: no inventes.
- Cada pieza: formato "carousel" (de 4 a 8 slides) o "post" (1 slide, para un dato o una cita potente). La estructura dice qué cuenta cada slide, en orden.

- Referencias: para cada pieza piensa en un contenido real parecido que conozcas y que funcione (la cuenta de otra bodega o marca, una campaña, una guía de enoturismo, un formato de moda en la red) y anota qué tomar de él: estructura, ritmo, tipo de gancho o recurso visual. Nunca copies frases ni nombres de otra marca: todo se cuenta con lo de ESTA empresa.
- Si el usuario da referencias propias, mandan ellas: imita su estructura, tono y recursos, adaptados a esta empresa.

Responde SOLO con JSON, sin markdown:
{"titulo": "título de la guía, máximo 8 palabras", "subtitulo": "máximo 14 palabras", "apertura": "2 o 3 frases de bienvenida", "capitulos": [{"titulo": "máximo 6 palabras", "intro": "2 o 3 frases que hilan con lo anterior", "piezas": [{"formato": "carousel|post", "tema": "título de la pieza", "objetivo": "qué debe sentir o saber el lector", "angulo": "cómo se cuenta", "referencia": "contenido real parecido y qué tomar de él, máximo 25 palabras", "estructura": ["qué cuenta cada slide"]}]}], "cierre": "2 frases de despedida e invitación"}`;

async function planGuideOutline(ficha, { capitulos = 5, enfoque = '', referencias = '' }, engine) {
  const userText = [
    describeFicha(ficha),
    '',
    `Guía en ${capitulos} capítulos, con 1 o 2 piezas por capítulo.`,
    enfoque && `Enfoque de la guía: ${enfoque}.`,
    referencias && `Referencias que el usuario quiere que imites (adaptadas a esta empresa):\n${referencias}`,
  ].filter(Boolean).join('\n');
  const { text } = await streamText({ system: GUIDE_SYSTEM, userText, maxTokens: 12000 }, engine);
  let guide = extractJsonObject(text);
  if (!guide || !Array.isArray(guide.capitulos)) guide = await repairJson(text, GUIDE_SYSTEM.slice(GUIDE_SYSTEM.indexOf('{"titulo"')), engine);
  if (!guide || !Array.isArray(guide.capitulos) || !guide.capitulos.length) throw new Error('El agente no devolvió una guía válida. Vuelve a intentarlo.');
  const fixPiece = (p) => {
    const formato = p.formato === 'post' ? 'post' : 'carousel';
    const [min, max] = formato === 'post' ? [1, 1] : [4, 8];
    let estructura = (Array.isArray(p.estructura) ? p.estructura : []).map(String).filter(Boolean).slice(0, max);
    while (estructura.length < min) estructura.push(estructura.length ? 'Sigue el relato con un detalle concreto' : 'Abre el capítulo');
    return { formato, red: 'instagram', tema: String(p.tema || 'Capítulo'), objetivo: String(p.objetivo || ''), angulo: String(p.angulo || ''), referencia: String(p.referencia || '').slice(0, 240), estructura };
  };
  return {
    titulo: String(guide.titulo || `La guía de ${ficha.nombre}`),
    subtitulo: String(guide.subtitulo || ''),
    apertura: String(guide.apertura || ''),
    cierre: String(guide.cierre || ''),
    capitulos: guide.capitulos.slice(0, 8).map(c => ({
      titulo: String(c.titulo || '').slice(0, 80),
      intro: String(c.intro || ''),
      piezas: (Array.isArray(c.piezas) ? c.piezas : []).slice(0, 2).map(fixPiece),
    })).filter(c => c.piezas.length),
  };
}

async function planContent(ficha, request, recentTopics, engine) {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  const dias = request.dias || 7;
  const end = new Date(start);
  end.setDate(end.getDate() + dias - 1);
  const lines = [
    describeFicha(ficha),
    '',
    `Hoy es ${WEEKDAYS[new Date().getDay()]} ${isoDate(new Date())}.`,
    `Periodo del calendario: del ${WEEKDAYS[start.getDay()]} ${isoDate(start)} al ${WEEKDAYS[end.getDay()]} ${isoDate(end)}.`,
    request.campana && `Objetivo de la campaña: ${request.campana}`,
    `Redes activas: ${(request.redes || ['instagram', 'linkedin']).join(', ')}`,
    `Número de piezas: ${request.piezas}`,
    request.formato && `Formato pedido: ${request.formato}`,
    request.red && `Red pedida: ${request.red}`,
    request.idea && `Idea del usuario: ${request.idea}`,
    request.referencias && `Referencias que el usuario quiere que imites (adaptadas a esta empresa):\n${request.referencias}`,
    recentTopics.length ? `Temas ya creados (no repetir):\n${recentTopics.map(t => `- ${t}`).join('\n')}` : '',
  ].filter(Boolean);

  const { text } = await streamText({ system: PLANNER_SYSTEM, userText: lines.join('\n'), maxTokens: 8000 }, engine);

  const plan = extractJsonObject(text);
  if (!plan || !Array.isArray(plan.piezas) || !plan.piezas.length) {
    throw new Error('El agente no devolvió un plan válido. Vuelve a intentarlo.');
  }
  return plan.piezas.slice(0, request.piezas).map(p => normalizePlanItem(p, request, start, end));
}

function normalizePlanItem(p, request, start, end) {
  const formato = FORMATS[request.formato || p.formato] ? (request.formato || p.formato) : 'carousel';
  let red = request.red || p.red;
  if (!FORMATS[formato].redes.includes(red)) red = FORMATS[formato].redes[0];
  let fecha = /^\d{4}-\d{2}-\d{2}$/.test(p.fecha || '') ? p.fecha : null;
  if (fecha && (fecha < isoDate(start) || fecha > isoDate(end))) fecha = null;
  const hora = /^\d{1,2}:\d{2}$/.test(p.hora || '') ? p.hora.padStart(5, '0') : null;
  const { min, max } = FORMATS[formato];
  let estructura = Array.isArray(p.estructura) ? p.estructura.map(String) : [];
  if (estructura.length > max) estructura = [...estructura.slice(0, max - 1), estructura[estructura.length - 1]];
  while (estructura.length < min) estructura.push(estructura.length === 0 ? 'gancho' : 'desarrollo');
  return {
    formato,
    red,
    fecha:    fecha || isoDate(start),
    hora:     hora || '13:00',
    motivoHora: String(p.motivo_hora || ''),
    campana:  request.campana || '',
    tema:     String(p.tema || 'Sin título'),
    objetivo: String(p.objetivo || ''),
    angulo:   String(p.angulo || ''),
    referencia: String(p.referencia || '').slice(0, 240),
    referenciasUsuario: request.referencias || '',
    estructura,
  };
}

// ── Step 3: write a piece ──────────────────────────────────────────────────
const WRITER_SYSTEM = `Eres la persona que lleva las redes de la empresa de la ficha desde hace años: conoces sus productos por su nombre, a su gente y su forma de hablar. Escribes en español de España.

Lo más importante: que no sea genérico.
- Prueba del competidor: si una frase serviría igual para otra empresa del sector cambiando solo el nombre, reescríbela con algo que solo tenga esta: un nombre propio, un lugar, una persona, una cifra, una de sus diferencias o una de sus expresiones.
- Cada slide, pantalla o escena lleva al menos un elemento concreto de la ficha. El primero, sobre todo: el gancho tiene que ser de esta marca y no de su sector.
- Habla como ellos: su tono, sus expresiones (sin abusar) y su forma de tratar al público. Respeta lo que la ficha dice que nunca hagan.
- El campo visual describe una foto o un plano de SU realidad (sus viñas, su sala, su producto con nombre, su gente), no una imagen de banco.

Estilo:
- Frases cortas, concretas y con imágenes reales.
- Nada de clichés de marketing ("revoluciona", "lleva al siguiente nivel", "experiencia única", "pasión por", "calidad excepcional", "descubre el sabor").
- Usa los datos reales de la ficha. Si das cifras que no están en ella, preséntalas como orientativas ("unos", "hasta"). No inventes premios, puntuaciones ni fuentes.

Formato de respuesta, obligatorio:
- Responde SOLO con JSON Lines: un objeto JSON completo por línea, sin texto adicional, sin markdown y sin bloques de código.
- Una línea por slide o pantalla, exactamente tantas como tenga la estructura, y después 1 línea final con el caption.
- Cada slide: {"theme": "...", "tag": "...", "headline": "...", "body": "..." o null, "bullets": ["...", "..."] o null, "cta": "..." o null, "sticker": "..." o null, "layout": "...", "foto": número o null, "visual": "..."}
- La línea final: {"caption": "...", "hashtags": ["#..."]} (usa \\n para los saltos de línea; los hashtags van solo en su lista, no dentro del caption).

Reglas de cada slide:
- theme: uno de hook, problem, solution, feature, proof, cta.
- tag: 1 a 3 palabras.
- headline: puedes envolver UNA expresión clave en <em>…</em>. Ningún otro HTML.
- body y bullets son excluyentes: uno de los dos es null.
- cta: solo en el último slide, máximo 5 palabras (texto del botón).
- sticker: solo en stories, la interacción de esa pantalla (p. ej. "Encuesta: ¿Tinto o blanco con el cordero? · Tinto / Blanco"), o null.
- layout: el diseño del slide, como lo haría un diseñador de la marca:
  · portada: foto a sangre y titular grande abajo. Para el gancho y el cierre.
  · foto: manda la foto; solo una línea corta (máximo 8 palabras), body y bullets null.
  · producto: foto arriba y panel con el nombre, el precio o la oferta, y 2 o 3 bullets.
  · dato: una cifra real de la ficha como titular (por ejemplo «254.000») y una frase que la explica.
  · cita: una frase real de la ficha (de la marca, de un cliente o de la prensa) como titular y su autor en body. Nunca inventes una cita.
  · texto: solo texto, para explicar algo que no tiene foto.
  Varía los diseños dentro de la pieza. Si hay fotos, la mayoría de slides llevan foto y como mucho 2 son «texto».
- foto: si te doy fotos reales de la empresa, el número de la que mejor encaje con ese slide (puedes repetir alguna, pero varía); si ninguna encaja o no hay fotos, null. Con foto, el texto va encima: sé aún más breve.
- visual: una frase describiendo la imagen o composición para un diseñador.

Según el formato:
- carousel: headline máximo 16 palabras, body máximo 35, bullets 2 o 3 de máximo 12 palabras. Primer slide hook, último cta.
- post: un único slide con un headline potente de máximo 14 palabras y body corto o null. El caption desarrolla el mensaje.
- story: headline máximo 10 palabras, body máximo 15 o null, sin bullets. Al menos una pantalla con sticker. El caption es una nota breve para quien publica (qué música o sticker añadir), no un texto para el público; hashtags vacío.
- reel: cada línea es una escena. tag = tiempo (p. ej. "0–3 s"), headline = texto en pantalla (máximo 8 palabras), body = qué se dice en voz o qué pasa (máximo 25 palabras), visual = el plano que hay que grabar, sin bullets. La primera escena es el gancho: tiene que frenar el scroll en 3 segundos. La última incluye cta.

Captions:
- Instagram: máximo 60 palabras, cercano, invita a comentar o guardar; 5 a 8 hashtags.
- TikTok: máximo 30 palabras, directo y con humor si encaja con el tono; 3 a 5 hashtags.
- LinkedIn: 80 a 150 palabras, profesional pero humano, primera línea gancho, pregunta final; 3 a 5 hashtags.`;

/**
 * Writes one piece from its plan, calling onSlide(slide) as each slide arrives.
 * revision: { instrucciones, anterior } to rewrite an existing draft.
 * Resolves to { slides, caption }.
 */
async function writePiece(ficha, item, engine, { onSlide, revision } = {}) {
  const prompt = [
    describeFicha(ficha),
    '',
    `Formato: ${item.formato}`,
    `Red: ${item.red}`,
    item.campana && `Campaña: ${item.campana}`,
    `Tema: ${item.tema}`,
    `Objetivo: ${item.objetivo}`,
    `Enfoque: ${item.angulo}`,
    item.referencia && `Referencia a seguir (toma su estructura, ritmo o recurso, nunca sus frases): ${item.referencia}`,
    item.referenciasUsuario && `Contenidos que el cliente quiere que imites, adaptados a esta empresa (estructura, tono y recursos; nunca copies frases ni nombres de otras marcas):\n${item.referenciasUsuario}`,
    ficha.imagenes && ficha.imagenes.length
      ? `Fotos reales de la empresa (usa su número en "foto"):\n${ficha.imagenes.map((im, i) => `${i + 1}. ${im.que || 'foto'}`).join('\n')}`
      : 'No hay fotos reales: "foto" siempre null.',
    `Estructura (${item.estructura.length} ${{ story: 'pantallas', reel: 'escenas' }[item.formato] || 'slides'}, uno por línea):`,
    ...item.estructura.map((e, i) => `${i + 1}. ${e}`),
  ].filter(Boolean);
  if (revision) {
    prompt.push('', 'Versión anterior:', revision.anterior, '', `Cambios que pide el cliente: ${revision.instrucciones}`,
      'Reescribe la pieza aplicando esos cambios y mantén lo que no se pide cambiar.');
  }

  const slides = [];
  let caption  = '';
  let hashtags = [];
  let pending  = '';     // model text not yet split into complete lines
  let full     = '';     // everything, to rescue answers not one-per-line
  let stopReason = null;

  const handleLine = (line) => {
    const obj = parseJsonLine(line);
    if (!obj) return;
    if (typeof obj.caption === 'string') {
      caption = obj.caption;
      if (Array.isArray(obj.hashtags)) {
        hashtags = obj.hashtags.map(h => '#' + String(h).replace(/^#+/, '').replace(/\s+/g, '')).filter(h => h.length > 1).slice(0, 10);
      }
    } else if (obj.headline) {
      const slide = sanitizeSlide(obj);
      const n = Number(obj.foto);
      const photo = Number.isInteger(n) && ficha.imagenes ? ficha.imagenes[n - 1] : null;
      slide.foto = photo ? photo.url : null;
      slides.push(slide);
      onSlide && onSlide(slide, slides);
    }
  };

  ({ stopReason } = await streamText(
    { system: WRITER_SYSTEM, userText: prompt.join('\n'), maxTokens: 8000 },
    engine,
    (chunk) => {
      full += chunk;
      pending += chunk;
      let nl;
      while ((nl = pending.indexOf('\n')) !== -1) {
        handleLine(pending.slice(0, nl));
        pending = pending.slice(nl + 1);
      }
    },
  ));
  if (pending.trim()) handleLine(pending);
  // Some models pretty-print each object over several lines, or wrap them in
  // an array or a {"slides": […]} object: pick out every JSON object instead.
  if (!slides.length) {
    for (const obj of jsonObjectsIn(full.replace(/<think>[\s\S]*?<\/think>/g, ''))) {
      if (Array.isArray(obj.slides)) obj.slides.forEach(sl => handleLine(JSON.stringify(sl)));
      if (Array.isArray(obj.escenas)) obj.escenas.forEach(sl => handleLine(JSON.stringify(sl)));
      handleLine(JSON.stringify(obj));
    }
  }

  if (stopReason === 'refusal') {
    throw new Error('La IA no ha querido generar este contenido. Prueba con otra idea.');
  }
  if (!slides.length) {
    throw new Error('La respuesta de la IA no tenía el formato esperado. Vuelve a intentarlo.');
  }
  slides.forEach((s, i) => {          // the CTA button only belongs on the last slide
    if (i < slides.length - 1) s.cta = null;
  });
  return { slides, caption, hashtags };
}

// Every top-level JSON object in a text, in order (objects inside arrays
// count as top level), skipping what doesn't parse.
function jsonObjectsIn(text) {
  const out = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { if (depth > 0) inStr = true; continue; }
    if (ch === '{') { if (depth === 0) start = i; depth++; }
    else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0) {
        const obj = parseJsonLine(text.slice(start, i + 1));
        if (obj) out.push(obj);
      }
    }
  }
  return out;
}

// Plain-text version of a piece, used as context when revising it.
function pieceToText(piece) {
  return piece.slides.map((s, i) => [
    `${i + 1}. [${s.theme}] ${s.tag ? s.tag + ' · ' : ''}${stripTags(s.headline)}`,
    s.body ? `   ${stripTags(s.body)}` : '',
    s.bullets ? s.bullets.map(b => `   • ${stripTags(b)}`).join('\n') : '',
    s.sticker ? `   Sticker: ${stripTags(s.sticker)}` : '',
    s.cta ? `   Botón: ${stripTags(s.cta)}` : '',
  ].filter(Boolean).join('\n')).join('\n') + `\nCaption: ${piece.caption || ''}\nHashtags: ${(piece.hashtags || []).join(' ')}`;
}

function stripTags(html) {
  const el = document.createElement('div');
  el.innerHTML = String(html || '');
  return el.textContent;
}

// ── Contact: find prospects and write first emails ─────────────────────────
// ── Contactar: real businesses from OpenStreetMap, chosen by the agent ────
// OpenStreetMap is free, public and callable from the browser: it gives the
// businesses in the zone with the website, email and phone they publish.
const OSM_TYPES = {
  restaurante:  ['nwr["amenity"="restaurant"]'],
  hotel:        ['nwr["tourism"~"^(hotel|guest_house)$"]'],
  vinoteca:     ['nwr["shop"="wine"]', 'nwr["amenity"~"^(bar|pub)$"]["drink:wine"]', 'nwr["amenity"="bar"]'],
  tienda:       ['nwr["shop"~"^(wine|deli|alcohol|beverages|cheese|convenience)$"]'],
  distribuidor: ['nwr["shop"~"^(wine|alcohol|beverages|wholesale)$"]', 'nwr["office"="company"]["trade"]'],
};

async function osmFetch(url, init) {
  let res;
  try {
    res = await fetch(url, { referrerPolicy: 'strict-origin-when-cross-origin', ...init });
  } catch {
    throw new Error('No se pudo conectar con OpenStreetMap. Revisa la conexión y vuelve a intentarlo.');
  }
  if (!res.ok) throw new Error(`OpenStreetMap no ha respondido (${res.status}). Prueba en un minuto.`);
  return res.json();
}

async function osmCandidates(zona, tipo, onStep) {
  const place = (await osmFetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=es&q=${encodeURIComponent(zona)}`))[0];
  if (!place) throw new Error(`No encuentro «${zona}» en el mapa. Prueba con un barrio o una ciudad.`);
  const [south, north, west, east] = place.boundingbox.map(Number);
  // Search around the centre: about the size of the place, between 1,5 and 6 km.
  const span = Math.max(north - south, (east - west) * Math.cos(place.lat * Math.PI / 180)) * 111000 / 2;
  const radius = Math.round(Math.min(6000, Math.max(1500, span)));
  onStep && onStep(`Buscando negocios en ${String(place.display_name || zona).split(',').slice(0, 2).join(',')} (OpenStreetMap)`);
  const kinds = tipo && OSM_TYPES[tipo] ? OSM_TYPES[tipo] : [...OSM_TYPES.restaurante, ...OSM_TYPES.hotel, ...OSM_TYPES.vinoteca.slice(0, 1), ...OSM_TYPES.tienda];
  const around = `(around:${radius},${place.lat},${place.lon})`;
  const query = `[out:json][timeout:25];(${kinds.map(k => `${k}["name"]${around};`).join('')});out center tags 300;`;
  const data = await osmFetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(query),
  });
  const seen = new Set();
  return (data.elements || [])
    .map(e => {
      const t = e.tags || {};
      const web = validUrl(t.website || t['contact:website'] || t.url);
      const email = t.email || t['contact:email'] || null;
      return {
        nombre:   t.name,
        tipo:     t.tourism ? 'hotel' : t.shop ? (/wine|alcohol|beverages/.test(t.shop) ? 'vinoteca' : 'tienda') : t.amenity === 'restaurant' ? 'restaurante' : t.amenity ? 'bar' : 'empresa',
        cocina:   t.cuisine || t.shop || t.amenity || t.tourism || '',
        direccion: [t['addr:street'], t['addr:housenumber'], t['addr:city']].filter(Boolean).join(' '),
        web,
        email:    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '') ? email : null,
        telefono: t.phone || t['contact:phone'] || null,
        fuente:   `https://www.openstreetmap.org/${e.type}/${e.id}`,
      };
    })
    .filter(c => c.nombre && !seen.has(normName(c.nombre)) && seen.add(normName(c.nombre)))
    // Those with a website and contact details first: they can be read and reached.
    .sort((a, b) => (!!b.web * 2 + !!b.email + !!b.telefono) - (!!a.web * 2 + !!a.email + !!a.telefono));
}

const PROSPECT_SYSTEM = `Eres el agente de prospección de VineReach. Eliges, de una lista de negocios reales de la zona, los que mejor encajan como clientes B2B de la empresa de la ficha.

Cómo trabajar:
- Lee las webs de los candidatos que la tengan (te las doy) para conocer su cocina, su nivel de precio, su carta de vinos o su estilo.
- Elige los que mejor encajan con lo que vende la empresa y explica por qué con algo concreto.
- El gancho es un detalle real y verificable del negocio (de su web o de los datos que te doy) para personalizar el email. Si no sabes nada concreto, usa su tipo de cocina o su ubicación; nunca inventes.

Cuando termines, responde SOLO con un objeto JSON, sin markdown:
{"prospectos": [{"n": número del candidato, "por_que": "por qué encaja, máximo 25 palabras", "gancho": "un detalle concreto del negocio, máximo 20 palabras"}]}`;

/**
 * Finds prospects for a company. request: { zona, tipo, cantidad, excluir[] }
 */
async function findProspects(ficha, request, engine, { onStep } = {}) {
  const zona = request.zona || ficha.ubicacion || 'Madrid';
  const excluded = new Set(request.excluir.map(normName));
  const all = (await osmCandidates(zona, request.tipo, onStep)).filter(c => !excluded.has(normName(c.nombre)));
  if (!all.length) return [];
  const candidates = all.slice(0, 30);
  onStep && onStep(`${all.length} negocios en la zona; el agente elige los que mejor encajan`);

  const userText = [
    describeFicha(ficha),
    '',
    `Elige ${request.cantidad}${request.tipo ? ` (tipo: ${request.tipo})` : ''} de estos negocios reales de ${zona}:`,
    ...candidates.map((c, i) => `${i + 1}. ${c.nombre} · ${c.tipo}${c.cocina ? ` (${c.cocina})` : ''}${c.direccion ? ` · ${c.direccion}` : ''}${c.web ? ` · ${c.web}` : ''}`),
  ].join('\n');

  const text = await runWebAgent({ system: PROSPECT_SYSTEM, userText, maxFetch: 6, maxSearch: 1 }, engine, onStep);
  const asList = (r) => {
    if (!r) return null;
    if (Array.isArray(r)) return r;
    const list = r.prospectos || r.prospects || r.clientes;
    return Array.isArray(list) ? list : null;
  };
  let picks = asList(extractJsonObject(text));
  if (!picks || !picks.length) {
    onStep && onStep('Ordenando los resultados');
    picks = asList(await repairJson(text, PROSPECT_SYSTEM.slice(PROSPECT_SYSTEM.indexOf('{"prospectos"')), engine));
  }
  // If the agent's answer can't be used, still offer the best-documented ones.
  if (!picks || !picks.length) picks = candidates.slice(0, request.cantidad).map((_, i) => ({ n: i + 1 }));

  const used = new Set();
  return picks
    .map(p => ({ p, c: candidates[Number(p.n) - 1] }))
    .filter(({ c }) => c && !used.has(c.nombre) && used.add(c.nombre))
    .slice(0, request.cantidad)
    .map(({ p, c }) => ({
      nombre:   c.nombre,
      tipo:     c.tipo,
      zona,
      web:      c.web,
      email:    c.email,
      telefono: c.telefono,
      porQue:   String(p.por_que || `${c.tipo} en ${zona}${c.cocina ? `, ${c.cocina}` : ''}`),
      gancho:   String(p.gancho || ''),
      fuente:   c.fuente,
    }));
}

function normName(name) {
  return String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function validUrl(url) {
  return /^https?:\/\/\S+$/.test(url || '') ? url : null;
}

const OUTREACH_SYSTEM = `Eres el comercial de la empresa de la ficha y escribes el primer email a un posible cliente B2B en España.

Reglas:
- Que no sea genérico: el email solo lo podría mandar esta empresa a este negocio. Nombra un producto concreto de la ficha y una de sus diferencias, y relaciónalo con el detalle del negocio. Usa su tono y sus expresiones.
- Máximo 120 palabras en el cuerpo. Trato de tú, cercano y profesional, como se habla en hostelería.
- Empieza por el detalle concreto del negocio (el gancho). Nada de «espero que estés bien» ni frases de plantilla.
- Una sola propuesta concreta y fácil de aceptar (muestras, una cata de 15 minutos, la tarifa para hostelería).
- Si te dan contenido aprobado de la empresa que encaje, menciónalo como algo que puede ver (p. ej. «te dejo el carrusel donde lo contamos»). Si no encaja ninguno, no lo menciones.
- Usa solo datos de la ficha. No inventes premios, precios ni clientes.
- Firma con «[Tu nombre]» y el nombre de la empresa.

Responde SOLO con un objeto JSON, sin markdown:
{"asunto": "máximo 8 palabras, sin mayúsculas gritonas", "cuerpo": "el email, con \\n para los saltos de línea", "contenido_referido": "tema de la pieza mencionada o null"}`;

/**
 * Writes the first email to a prospect. revision: { instrucciones, anterior }.
 */
async function writeOutreach(ficha, prospect, content, engine, { revision } = {}) {
  const lines = [
    describeFicha(ficha),
    '',
    `Cliente: ${prospect.nombre} (${prospect.tipo}${prospect.zona ? ', ' + prospect.zona : ''})`,
    `Por qué encaja: ${prospect.porQue}`,
    `Gancho: ${prospect.gancho}`,
    content.length
      ? `Contenido aprobado de la empresa:\n${content.map(c => `- ${c.formato} en ${c.red}: ${c.tema}`).join('\n')}`
      : 'Contenido aprobado: ninguno todavía.',
  ];
  if (revision) {
    lines.push('', `Versión anterior:\n${revision.anterior}`, '', `Cambios que pide el cliente: ${revision.instrucciones}`);
  }

  const { text, stopReason } = await streamText({ system: OUTREACH_SYSTEM, userText: lines.join('\n'), maxTokens: 4000 }, engine);
  if (stopReason === 'refusal') throw new Error('La IA no ha querido escribir este email.');

  const email = extractJsonObject(text);
  if (!email || !email.cuerpo) throw new Error('El agente no devolvió un email válido.');
  return {
    asunto: String(email.asunto || ''),
    cuerpo: String(email.cuerpo),
    contenidoReferido: email.contenido_referido ? String(email.contenido_referido) : null,
  };
}

// ── Parsing and safety ─────────────────────────────────────────────────────
// Tolerant parse of one JSON Lines entry: ignores blank lines, stray fences and commas.
function parseJsonLine(line) {
  let t = line.trim();
  if (!t || t.startsWith('```')) return null;
  t = t.replace(/,$/, '');
  const start = t.indexOf('{');
  const end   = t.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try { return JSON.parse(t.slice(start, end + 1)); } catch { return null; }
}

// Finds the JSON object in a reply that may carry text or fences around it.
function extractJsonObject(text) {
  if (!text) return null;
  const clean = String(text).replace(/```(?:json)?/gi, '');
  const attempt = (str) => {
    try { return JSON.parse(str); } catch { /* try a lenient pass */ }
    try {
      return JSON.parse(str
        .replace(/\[\d+(?:,\s*\d+)*\]/g, '')          // search citations like [1] or [2, 3]
        .replace(/,\s*([}\]])/g, '$1'));              // trailing commas
    } catch { return null; }
  };
  // Try each balanced {...} block, first to last, and keep the first that parses.
  for (let start = clean.indexOf('{'); start !== -1; start = clean.indexOf('{', start + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < clean.length; i++) {
      const c = clean[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        const obj = attempt(clean.slice(start, i + 1));
        if (obj && typeof obj === 'object') return obj;
        break;
      }
    }
  }
  const end = clean.lastIndexOf('}');
  return end > 0 ? attempt(clean.slice(clean.indexOf('{'), end + 1)) : null;
}

// When a web step answers in prose or broken JSON, the writing model turns
// that answer into the JSON asked for, without searching again.
async function repairJson(text, shape, engine) {
  if (!text || !text.trim()) return null;
  const { text: fixed } = await streamText({
    system: 'Conviertes respuestas a JSON válido. Usa solo la información del texto, sin inventar nada. Responde SOLO con el objeto JSON, sin markdown.',
    userText: `Formato pedido:\n${shape}\n\nTexto:\n${text.slice(0, 20000)}`,
    maxTokens: 8000,
  }, engine);
  return extractJsonObject(fixed);
}

// Model output is untrusted: escape everything, then re-allow <em> only.
function safeRich(text) {
  if (typeof text !== 'string') return '';
  return esc(text).replace(/&lt;(\/?)em&gt;/g, '<$1em>');
}

function sanitizeSlide(raw) {
  const bullets = Array.isArray(raw.bullets) && raw.bullets.length
    ? raw.bullets.slice(0, 4).map(b => esc(String(b)))
    : null;
  return {
    theme:    ALLOWED_THEMES.includes(raw.theme) ? raw.theme : 'default',
    tag:      esc(raw.tag || ''),
    headline: safeRich(raw.headline),
    body:     bullets ? null : (raw.body ? safeRich(raw.body) : null),
    bullets,
    cta:      raw.cta ? esc(raw.cta) : null,
    sticker:  raw.sticker ? esc(String(raw.sticker)) : null,
    visual:   typeof raw.visual === 'string' ? raw.visual : '',
    foto:     validPhotoUrl(raw.foto) ? raw.foto : null,
    layout:   ['portada', 'foto', 'producto', 'dato', 'cita', 'texto'].includes(raw.layout) ? raw.layout : null,
  };
}

function shortUrl(url) {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '') + (u.pathname !== '/' ? u.pathname : '');
  } catch { return url; }
}

async function describeApiError(response) {
  let message = '';
  try { message = (await response.json())?.error?.message || ''; } catch { /* not JSON */ }
  switch (response.status) {
    case 401: return 'La API key no es válida. Revísala en console.anthropic.com.';
    case 403: return 'Tu API key no tiene permiso para usar este modelo o estas herramientas.';
    case 429: return 'Has llegado al límite de uso de tu API key. Espera un momento y vuelve a probar.';
    case 529: return 'La API de Anthropic está saturada ahora mismo. Inténtalo en unos minutos.';
    default:  return `Error de la API (${response.status})${message ? ': ' + message : ''}.`;
  }
}
