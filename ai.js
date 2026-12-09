// ── VineReach content agent ────────────────────────────────────────────────
//
// Two steps, both on the Anthropic Messages API, called straight from the
// browser with the user's own key:
//
//   1. researchBrief()   The agent reads the winery's website and searches the
//                        web (server-side web_fetch / web_search tools), then
//                        decides the angle: topic, audience, three benefits.
//   2. writeCarousel()   Claude writes the slides the brief plans. It answers
//                        in JSON Lines, so each slide shows up as soon as its
//                        line is complete.

const CLAUDE_MODEL   = 'claude-opus-5-5';
const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';
const MAX_RESUMES    = 4;   // cap on pause_turn continuations during research

const ALLOWED_THEMES = ['hook', 'problem', 'solution', 'feature', 'proof', 'cta', 'default'];

function redSocial(plataforma) {
  return plataforma === 'instagram' ? 'Instagram' : 'LinkedIn';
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
    buffer += decoder.decode(value, { stream: true });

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

// ── Step 1: research ───────────────────────────────────────────────────────
const RESEARCH_SYSTEM = `Eres el agente de investigación de VineReach, un sistema de ventas con IA para bodegas españolas.

Tu trabajo: entender una bodega (o un vino) y decidir el mejor ángulo para un carrusel en redes sociales que le ayude a conseguir clientes B2B: restaurantes, hoteles, vinotecas y distribuidores.

Cómo trabajar:
- Si te dan una URL, léela con web_fetch. Usa web_search para completar lo que falte (denominación de origen, variedades, premios, historia, a quién vende). Haz como mucho 4 búsquedas.
- Si solo te dan una descripción, busca la bodega por su nombre si lo hay. Si no hay nada que buscar, trabaja con la descripción.
- No inventes datos. Lo que no encuentres, déjalo fuera.
- Si el usuario fija el tema, el público o los beneficios, respétalos tal cual.
- Decide cuántos slides necesita el carrusel, entre 4 y 10: los justos para contar bien la historia con lo que has encontrado, sin relleno. El primero siempre es el gancho y el último la llamada a la acción. Si el usuario fija el número, úsalo.

Cuando termines, responde SOLO con un objeto JSON, sin texto antes ni después y sin markdown:
{
  "bodega": "nombre",
  "ubicacion": "zona o DO, o null",
  "resumen": "qué es y qué la hace distinta, máximo 40 palabras",
  "datos": ["hechos concretos y verificados que sirvan para el carrusel, máximo 6"],
  "publico": "a quién debe hablar el carrusel",
  "tema": "título del carrusel, máximo 12 palabras",
  "beneficios": ["3 razones concretas por las que un cliente B2B debería trabajar con esta bodega"],
  "angulo": "el enfoque elegido en una frase",
  "estructura": ["propósito de cada slide en orden, uno por slide, p. ej. 'gancho con el premio de 2024'"],
  "por_que": "por qué este enfoque y este número de slides funcionarán con ese público, máximo 40 palabras",
  "fuentes": ["URLs consultadas"]
}`;

function buildResearchPrompt({ fuente, plataforma, tema, publico, b1, b2, b3, numSlides }) {
  const fijados = [
    numSlides && `Número de slides fijado: ${numSlides}`,
    tema    && `Tema fijado: ${tema}`,
    publico && `Público fijado: ${publico}`,
    (b1 || b2 || b3) && `Beneficios fijados: ${[b1, b2, b3].filter(Boolean).join(' | ')}`,
  ].filter(Boolean);

  return `Bodega o vino: ${fuente}
Red social del carrusel: ${redSocial(plataforma)}
${fijados.length ? fijados.join('\n') : 'Nada fijado: decide tú tema, público y beneficios.'}`;
}

/**
 * Researches the winery and returns a brief. onStep(text) reports progress.
 */
async function researchBrief(input, apiKey, { onStep } = {}) {
  const messages = [{ role: 'user', content: buildResearchPrompt(input) }];
  const body = {
    max_tokens: 16000,
    output_config: { effort: 'medium' },
    system: RESEARCH_SYSTEM,
    tools: [
      { type: 'web_fetch_20260318',  name: 'web_fetch',  max_uses: 3 },
      { type: 'web_search_20260318', name: 'web_search', max_uses: 4 },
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
    throw new Error('La investigación se alargó demasiado. Prueba con la URL de la página principal de la bodega.');
  }
  if (message.stop_reason === 'refusal') {
    throw new Error('Claude no ha querido investigar esta fuente. Prueba con otra URL o una descripción.');
  }

  const text = message.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const brief = extractJsonObject(text);
  if (!brief || !brief.tema) {
    throw new Error('El agente no devolvió un brief válido. Vuelve a intentarlo.');
  }
  brief.beneficios = Array.isArray(brief.beneficios) ? brief.beneficios.slice(0, 3) : [];
  brief.datos      = Array.isArray(brief.datos)      ? brief.datos.slice(0, 6)      : [];
  brief.fuentes    = Array.isArray(brief.fuentes)    ? brief.fuentes.slice(0, 6)    : [];
  brief.estructura = Array.isArray(brief.estructura) ? brief.estructura.slice(0, 10) : [];
  if (input.numSlides) brief.estructura = fitStructure(brief.estructura, input.numSlides);
  if (brief.estructura.length < 4) brief.estructura = fitStructure(brief.estructura, 6);
  return brief;
}

// ── Step 2: writing ────────────────────────────────────────────────────────
const WRITER_SYSTEM = `Eres un copywriter B2B especializado en el sector del vino en España. Escribes carruseles para que bodegas consigan clientes en hostelería, vinotecas y distribución.

Estilo:
- Español de España, frases cortas, concretas y con imágenes del día a día de un restaurante o una bodega (la carta de vinos, el servicio del sábado, la visita del comercial, la vendimia, una cata).
- Nada de clichés de marketing ("revoluciona", "lleva al siguiente nivel", "experiencia única").
- Usa los datos reales del brief. Si das cifras que no están en el brief, preséntalas como orientativas ("unos", "hasta"). No inventes premios, puntuaciones ni fuentes.

Formato de respuesta, obligatorio:
- Responde SOLO con JSON Lines: un objeto JSON completo por línea, sin texto adicional, sin markdown y sin bloques de código.
- Una línea por slide, exactamente tantas como pida el brief, y después 1 línea final con el caption.
- Cada slide: {"theme": "...", "tag": "...", "headline": "...", "body": "..." o null, "bullets": ["...", "..."] o null, "cta": "..." o null, "visual": "..."}
- La línea final: {"caption": "..."} (usa \\n para los saltos de línea dentro del caption).

Reglas de los slides:
- theme: uno de hook, problem, solution, feature, proof, cta.
- tag: 1 a 3 palabras.
- headline: máximo 16 palabras. Puedes envolver UNA expresión clave en <em>…</em> para resaltarla. Ningún otro HTML.
- body y bullets son excluyentes: uno de los dos es null. body máximo 35 palabras. bullets: 2 o 3, máximo 12 palabras cada uno.
- cta: solo en el último slide, máximo 5 palabras (texto del botón).
- visual: una frase describiendo la composición visual del slide para un diseñador.

Estructura: sigue la del brief, un slide por punto y en ese orden.
- El primero es un hook: un gancho fuerte que haga parar el scroll, ligado al tema.
- El último es un cta: pregunta directa al lector y llamada a la acción concreta (pedir muestras, una cata, la tarifa para hostelería…).
- En medio, elige el theme que encaje: problem para el problema del público o lo que le cuesta, solution para presentar la bodega o el vino (con su nombre en <em>), feature para un beneficio convertido en resultado concreto, proof para un dato verificable.`;

function buildWriterPrompt(brief, plataforma) {
  const captionRules = plataforma === 'instagram'
    ? 'Caption para Instagram: máximo 60 palabras, cercano, invita a deslizar y a comentar, termina con 5 a 8 hashtags del sector del vino y la hostelería en español.'
    : 'Caption para LinkedIn: entre 80 y 150 palabras, tono profesional pero humano, primera línea que funcione como gancho, lista breve de lo que verá el lector, pregunta final para comentarios y 4 a 6 hashtags.';

  return `Escribe un carrusel de ${brief.estructura.length} slides para ${redSocial(plataforma)} con este brief:

Bodega: ${brief.bodega}${brief.ubicacion ? ` (${brief.ubicacion})` : ''}
Resumen: ${brief.resumen || ''}
Tema: ${brief.tema}
Público: ${brief.publico || 'restaurantes, hoteles y distribuidores'}
Ángulo: ${brief.angulo || ''}
Beneficios:
${brief.beneficios.map((b, i) => `${i + 1}. ${b}`).join('\n')}
Estructura (un slide por línea):
${brief.estructura.map((e, i) => `${i + 1}. ${e}`).join('\n')}
Datos reales que puedes usar:
${brief.datos.length ? brief.datos.map(d => `- ${d}`).join('\n') : '- (ninguno verificado)'}

${captionRules}`;
}

/**
 * Writes the carousel from a brief, calling onSlide(slide) as each slide arrives.
 * Resolves to { slides, caption }.
 */
async function writeCarousel(brief, plataforma, apiKey, { onSlide } = {}) {
  const response = await callClaude({
    max_tokens: 8000,
    output_config: { effort: 'low' },
    system: WRITER_SYSTEM,
    messages: [{ role: 'user', content: buildWriterPrompt(brief, plataforma) }],
  }, apiKey);

  const slides = [];
  let caption  = '';
  let pending  = '';     // model text not yet split into complete lines
  let stopReason = null;

  const handleLine = (line) => {
    const obj = parseJsonLine(line);
    if (!obj) return;
    if (typeof obj.caption === 'string') {
      caption = obj.caption;
    } else if (obj.headline) {
      const slide = sanitizeSlide(obj);
      slides.push(slide);
      onSlide && onSlide(slide);
    }
  };

  await readSSE(response, (event) => {
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
      pending += event.delta.text;
      let nl;
      while ((nl = pending.indexOf('\n')) !== -1) {
        handleLine(pending.slice(0, nl));
        pending = pending.slice(nl + 1);
      }
    } else if (event.type === 'message_delta' && event.delta?.stop_reason) {
      stopReason = event.delta.stop_reason;
    }
  });
  if (pending.trim()) handleLine(pending);

  if (stopReason === 'refusal') {
    throw new Error('Claude no ha querido generar este contenido. Prueba con otra fuente.');
  }
  if (!slides.length) {
    throw new Error('La respuesta de Claude no tenía el formato esperado. Vuelve a intentarlo.');
  }
  slides.forEach((s, i) => {          // the CTA button only belongs on the last slide
    if (i < slides.length - 1) s.cta = null;
  });
  return { slides, caption };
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
  const start = text.indexOf('{');
  const end   = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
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
    visual:   typeof raw.visual === 'string' ? raw.visual : '',
  };
}

// Makes the slide plan exactly n long, keeping the hook first and the CTA last.
function fitStructure(plan, n) {
  const middle = plan.slice(1, -1);
  const filler = ['problema del público', 'presentación de la bodega', 'beneficio concreto', 'dato que lo demuestra'];
  while (middle.length < n - 2) middle.push(filler[middle.length % filler.length]);
  return [plan[0] || 'gancho', ...middle.slice(0, n - 2), plan.length > 1 ? plan[plan.length - 1] : 'llamada a la acción'];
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
